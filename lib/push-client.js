'use client';
/* Langganan Web Push (VAPID). Dipanggil setelah izin notifikasi diberikan. Diam-diam dilewati bila
   browser tidak mendukung atau server belum dikonfigurasi (kunci VAPID kosong). */
const b64u = s => { const p = '='.repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(r, c => c.charCodeAt(0)); };
const ok = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof Notification !== 'undefined';

export async function ensurePush() {
  try {
    if (!ok() || Notification.permission !== 'granted') return false;
    const r = await fetch('/api/rt/push', { credentials: 'same-origin', headers: { 'x-rme-background': '1' } });
    if (!r.ok) return false;
    const { publicKey } = await r.json();
    if (!publicKey) return false;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    const key = b64u(publicKey);
    if (sub) { // kunci server berganti → langganan lama tidak berlaku
      const cur = sub.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (cur && (cur.length !== key.length || cur.some((v, i) => v !== key[i]))) { await sub.unsubscribe().catch(() => {}); sub = null; }
    }
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const j = sub.toJSON();
    const s = await fetch('/api/rt/push', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', 'x-rme-background': '1' }, body: JSON.stringify({ endpoint: j.endpoint, keys: j.keys }) });
    return s.ok;
  } catch { return false; }
}
/* Saat keluar: hapus langganan perangkat ini agar notifikasi tidak lagi masuk ke perangkat yang sudah logout. */
export async function unsubscribePush() {
  try {
    if (!ok()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await fetch('/api/rt/push', { method: 'DELETE', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint: sub.endpoint }) }).catch(() => {});
    await sub.unsubscribe().catch(() => {});
  } catch {}
}
