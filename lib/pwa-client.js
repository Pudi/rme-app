'use client';
/* Utilitas PWA sisi browser */
export const isStandalone = () => typeof window !== 'undefined' && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true);
export const platform = () => {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (ios) return /CriOS|FxiOS|EdgiOS/.test(ua) ? 'ios-other' : 'ios';
  if (/Android/i.test(ua)) return 'android';
  return 'desktop';
};
export const canNotify = () => typeof window !== 'undefined' && 'Notification' in window;
/* Notifikasi perangkat: lewat service worker (wajib di Android & iOS PWA), fallback Notification biasa (desktop) */
export async function notify(title, body, { tag, url = '/dashboard', reload = false } = {}) {
  if (!canNotify() || Notification.permission !== 'granted') return false;
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, { body, tag, icon: '/icons/icon-192.png', badge: '/icons/badge-72.png', data: { url, reload } }); return true; }
    new Notification(title, { body, tag, icon: '/icons/icon-192.png' }); return true;
  } catch { return false; }
}
export const ls = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* mode privat */ } },
  del: k => { try { localStorage.removeItem(k); } catch { /* mode privat */ } },
};
