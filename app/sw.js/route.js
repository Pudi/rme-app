import { APP_VERSION, BUILD_ID } from '@/lib/build';

export const dynamic = 'force-dynamic';
/* Service worker dibangkitkan per build: isinya berbeda tiap deploy → browser mendeteksi versi baru.
   Kebijakan cache (privasi data pasien): API tidak pernah di-cache oleh SW. Kerangka halaman klinis (/rme, /rme/worklist, /rme/ehr/*) di-cache
   network-first agar bisa dibuka saat offline — halaman ini hanya kerangka; data pasien dimuat terpisah dari cache terenkripsi lib/offline.js.
   Cache halaman dihapus saat logout (pesan CLEAR_PAGES). */
const SW = `/* RME Notopuro service worker — v${APP_VERSION} (${BUILD_ID}) */
const VERSION = ${JSON.stringify(APP_VERSION)};
const BUILD = ${JSON.stringify(BUILD_ID)};
const STATIC = 'rme-static-' + BUILD;
const SHELL = 'rme-shell-' + BUILD;
const PAGES = 'rme-pages-' + BUILD;
const OFFLINE_PAGE = p => p === '/rme' || p === '/rme/worklist' || p.startsWith('/rme/ehr/');
const PRECACHE = ['/offline', '/icons/icon-192.png', '/icons/icon-512.png', '/icons/badge-72.png', '/manifest.webmanifest'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(SHELL);
    await Promise.all(PRECACHE.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    // Pemasangan pertama langsung aktif; pembaruan menunggu persetujuan pengguna (tombol "Perbarui")
    if (!self.registration.active) await self.skipWaiting();
  })());
});
self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k.startsWith('rme-') && k !== STATIC && k !== SHELL && k !== PAGES).map(k => caches.delete(k)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING' || e.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data?.type === 'GET_VERSION') e.ports[0]?.postMessage({ version: VERSION, build: BUILD });
  if (e.data?.type === 'CLEAR_PAGES') e.waitUntil(caches.delete(PAGES));
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return; // data selalu dari jaringan
  const rsc = req.headers.get('RSC') === '1';
  if ((req.mode === 'navigate' || rsc) && OFFLINE_PAGE(url.pathname)) {
    // Kerangka halaman klinis: network-first, simpan salinan; offline → salinan halaman yang sama, atau kerangka EHR lain (id dibaca dari URL)
    e.respondWith((async () => {
      const key = url.pathname + (rsc ? '?__rsc' : '');
      try {
        const res = (req.mode === 'navigate' && await e.preloadResponse) || await fetch(req);
        if (res.ok && !res.redirected) (await caches.open(PAGES)).put(key, res.clone()).catch(() => {});
        return res;
      } catch {
        const c = await caches.open(PAGES);
        let hit = await c.match(key);
        if (!hit && url.pathname.startsWith('/rme/ehr/')) { const ks = await c.keys(); const any = ks.find(k => new URL(k.url).pathname.startsWith('/rme/ehr/') && new URL(k.url).search === (rsc ? '?__rsc' : '')); if (any) hit = await c.match(any); }
        if (hit) return hit;
        if (rsc) return new Response('', { status: 503 });
        return (await caches.match('/offline', { cacheName: SHELL })) || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } });
      }
    })());
    return;
  }
  if (req.mode === 'navigate') {
    // Halaman lain tidak di-cache; bila offline tampilkan halaman offline
    e.respondWith((async () => {
      try { return (await e.preloadResponse) || await fetch(req); }
      catch { return (await caches.match('/offline', { cacheName: SHELL })) || new Response('Offline', { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8' } }); }
    })());
    return;
  }
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    // aset ber-hash/ikon: cache-first
    e.respondWith((async () => {
      const hit = await caches.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (res.ok) (await caches.open(STATIC)).put(req, res.clone()).catch(() => {});
      return res;
    })());
  }
});
/* Notifikasi: klik membuka/memfokuskan aplikasi */
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const target = e.notification.data?.url || '/dashboard';
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const c = all.find(w => new URL(w.url).origin === self.location.origin);
    if (c) { await c.focus(); if (e.notification.data?.reload) c.postMessage({ type: 'APPLY_UPDATE' }); return; }
    await self.clients.openWindow(target);
  })());
});
/* Web Push tanpa payload: isi diambil dari server (/api/rt/inbox) dengan cookie sesi — tidak ada data yang melewati server push pihak ketiga.
   Bila aplikasi sedang terbuka & terlihat, cukup kabari halaman (toast di aplikasi), tanpa notifikasi OS ganda. */
self.addEventListener('push', e => {
  e.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const vis = all.filter(w => w.visibilityState === 'visible');
    if (vis.length) { vis.forEach(w => w.postMessage({ type: 'RT_PUSH' })); return; }
    const opt = { icon: '/icons/icon-192.png', badge: '/icons/badge-72.png' };
    try {
      const r = await fetch('/api/rt/inbox', { credentials: 'same-origin', cache: 'no-store', headers: { 'x-rme-background': '1' } });
      if (r.ok) {
        const d = await r.json();
        const shown = [];
        for (const n of (d.items || [])) shown.push(self.registration.showNotification(n.title || 'RME Notopuro', { ...opt, body: n.message || '', tag: 'notif-' + n.id, data: { url: '/dashboard' } }));
        if (d.chat > 0) shown.push(self.registration.showNotification('Pesan baru', { ...opt, body: d.chat + ' pesan belum dibaca', tag: 'chat', renotify: true, data: { url: '/chat' } }));
        if (shown.length) { await Promise.all(shown); return; }
        return; // sudah dibaca di perangkat lain / tidak ada yang baru
      }
    } catch { /* jaringan gagal: tampilkan notifikasi umum */ }
    await self.registration.showNotification('RME Notopuro', { ...opt, body: 'Ada informasi baru. Ketuk untuk membuka.', tag: 'rt-generic', data: { url: '/dashboard' } });
  })());
});
`;
export function GET() {
  return new Response(SW, { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache, no-store, must-revalidate', 'service-worker-allowed': '/' } });
}
