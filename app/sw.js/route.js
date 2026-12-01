import { APP_VERSION, BUILD_ID } from '@/lib/build';

export const dynamic = 'force-dynamic';
/* Service worker dibangkitkan per build: isinya berbeda tiap deploy → browser mendeteksi versi baru.
   Kebijakan cache (privasi data pasien): API & halaman TIDAK disimpan; hanya aset statis ber-hash, ikon, dan halaman offline. */
const SW = `/* RME Notopuro service worker — v${APP_VERSION} (${BUILD_ID}) */
const VERSION = ${JSON.stringify(APP_VERSION)};
const BUILD = ${JSON.stringify(BUILD_ID)};
const STATIC = 'rme-static-' + BUILD;
const SHELL = 'rme-shell-' + BUILD;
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
    await Promise.all(keys.filter(k => k.startsWith('rme-') && k !== STATIC && k !== SHELL).map(k => caches.delete(k)));
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable().catch(() => {});
    await self.clients.claim();
  })());
});
self.addEventListener('message', e => {
  if (e.data === 'SKIP_WAITING' || e.data?.type === 'SKIP_WAITING') self.skipWaiting();
  if (e.data?.type === 'GET_VERSION') e.ports[0]?.postMessage({ version: VERSION, build: BUILD });
});
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return; // data selalu dari jaringan
  if (req.mode === 'navigate') {
    // Halaman tidak di-cache (bisa memuat data pasien); bila offline tampilkan halaman offline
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
/* Siap untuk Web Push (bila kunci VAPID dikonfigurasi di kemudian hari) */
self.addEventListener('push', e => {
  let d = {}; try { d = e.data?.json() || {}; } catch { d = { title: 'RME Notopuro', body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'RME Notopuro', { body: d.body || '', icon: '/icons/icon-192.png', badge: '/icons/badge-72.png', tag: d.tag, data: { url: d.url || '/dashboard' } }));
});
`;
export function GET() {
  return new Response(SW, { headers: { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-cache, no-store, must-revalidate', 'service-worker-allowed': '/' } });
}
