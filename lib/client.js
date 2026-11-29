// Utilitas sisi browser: panggilan API & WebAuthn (passkey)
import { startAuthentication, startRegistration, browserSupportsWebAuthn, platformAuthenticatorIsAvailable } from '@simplewebauthn/browser';

export async function api(url, method = 'GET', body, { background = false } = {}) {
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (background) headers['x-rme-background'] = '1';
  const r = await fetch(url, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(data.error || 'Terjadi kesalahan');
    Object.assign(e, { status: r.status, data, code: data.code });
    throw e;
  }
  return data;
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
