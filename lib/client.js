// Utilitas sisi browser: panggilan API & WebAuthn (passkey)
import { startAuthentication, startRegistration, browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from '@simplewebauthn/browser';

/* Panggilan API dengan dukungan offline (lib/offline.js):
   GET yang diizinkan disimpan terenkripsi & dipakai saat jaringan putus; tulis klinis saat offline masuk antrean sinkron. */
export async function api(url, method = 'GET', body, { background = false, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (body) headers['Content-Type'] = 'application/json';
  if (background) headers['x-rme-background'] = '1';
  const off = typeof window !== 'undefined' ? await import('./offline') : null;
  let r;
  try {
    r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  } catch (netErr) {
    if (off && method === 'GET' && off.cacheable(url)) {
      const hit = await off.cacheGet(url);
      if (hit) return Array.isArray(hit.data) ? Object.assign(hit.data, { _offline: true, _cachedAt: hit.at }) : { ...hit.data, _offline: true, _cachedAt: hit.at };
      throw Object.assign(new Error('Anda sedang offline dan data ini belum tersimpan di perangkat. Buka data saat online agar bisa dipakai offline.'), { code: 'OFFLINE', status: 0 });
    }
    if (off && method !== 'GET' && off.queueable(url)) {
      const it = await off.enqueue(url, method, body);
      return { queued: true, offline: true, id: it.id, number: 'menunggu sinkron', orders: [], ews: null };
    }
    throw Object.assign(new Error(navigator.onLine === false ? 'Anda sedang offline. Aksi ini membutuhkan koneksi ke server.' : 'Tidak dapat terhubung ke server.'), { code: 'OFFLINE', status: 0 });
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'Terjadi kesalahan');
    Object.assign(e, { status: r.status, data, code: data.code });
    if (r.status === 401 && data.code === 'AUTH-008' && typeof window !== 'undefined') sessionReplaced(data, off);
    throw e;
  }
  if (off && method === 'GET' && off.cacheable(url)) off.cachePut(url, data);
  return data;
}

/* Kebijakan 1 akun 1 perangkat: akun masuk di perangkat lain → perangkat ini keluar otomatis + pemberitahuan */
let replacedHandled = false;
export async function sessionReplaced(data = {}, off) {
  if (replacedHandled) return;
  replacedHandled = true;
  const info = { device: data.device || 'perangkat lain', at: data.at || new Date().toISOString() };
  try { sessionStorage.setItem('rme.replaced', JSON.stringify(info)); } catch {}
  try { await (off || await import('./offline')).clearCache(); } catch {}
  try { navigator.vibrate?.([200, 100, 200]); } catch {}
  try {
    const { notify } = await import('./pwa-client');
    await notify('Anda telah keluar otomatis', `Akun Anda baru saja masuk di ${info.device}. Jika bukan Anda, segera ganti password.`, { tag: 'session-replaced', url: '/login?reason=replaced' });
  } catch {}
  window.location.replace(`/login?reason=replaced&device=${encodeURIComponent(info.device)}`);
}

export const fmtTime = s => (s ? new Date(s).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' }) : '-');
export const fmtDate = s => (s ? new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-');

/* Sinyal tambahan saat login gagal: getaran + notifikasi browser (bila diizinkan) */
export function failedLoginSignal(title, message) {
  try { navigator.vibrate?.([180, 80, 180]); } catch {}
  if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.hidden) {
    new Notification(`RME: ${title}`, { body: message });
  }
}

/* ---------- WebAuthn / Passkey ---------- */
export async function passkeySupport() {
  if (typeof window === 'undefined' || !window.isSecureContext || !browserSupportsWebAuthn()) return { supported: false, platform: false };
  let platform = false;
  try { platform = await platformAuthenticatorIsAvailable(); } catch {}
  return { supported: true, platform };
}

export async function passkeyLogin(username) {
  const { options, cid } = await api('/api/auth/webauthn/login/options', 'POST', { username });
  const response = await startAuthentication({ optionsJSON: options });
  return api('/api/auth/webauthn/login/verify', 'POST', { cid, response });
}

export async function passkeyRegister(deviceName) {
  const { options, cid } = await api('/api/auth/webauthn/register/options', 'POST');
  const response = await startRegistration({ optionsJSON: options });
  return api('/api/auth/webauthn/register/verify', 'POST', { cid, response, deviceName });
}

// Nama perangkat default dari user agent (bisa diubah user)
export function guessDeviceName() {
  if (typeof navigator === 'undefined') return 'Perangkat';
  const ua = navigator.userAgent;
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone/iPad' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'Mac' : 'Perangkat';
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : '';
  return `${os}${br ? ' · ' + br : ''}`;
}
