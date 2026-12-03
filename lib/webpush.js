import 'server-only';
import { createPrivateKey, sign } from 'node:crypto';
import { q } from './db';

/* Web Push TANPA payload (RFC 8030 + VAPID RFC 8292), memakai crypto bawaan Node — tanpa dependensi npm.
   Push hanya "membangunkan" service worker; isi notifikasi diambil SW dari /api/rt/inbox dengan sesi login,
   sehingga tidak ada data (termasuk data pasien) yang melewati server push pihak ketiga.
   Kunci di Vercel env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY (base64url), VAPID_SUBJECT (mailto:… / https://…). */
const b64u = b => Buffer.from(b).toString('base64url');
export const vapidReady = () => !!(process.env.VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY);
export const vapidPublic = () => (vapidReady() ? process.env.VAPID_PUBLIC_KEY : null);

/* Hanya layanan push resmi browser (mencegah SSRF lewat endpoint palsu) */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^android\.googleapis\.com$/, /(^|\.)push\.services\.mozilla\.com$/, /(^|\.)push\.apple\.com$/, /(^|\.)notify\.windows\.com$/];
export function validEndpoint(u) {
  try { const x = new URL(u); return x.protocol === 'https:' && u.length <= 1000 && PUSH_HOSTS.some(r => r.test(x.hostname)); } catch { return false; }
}

let keyCache = null;
function privKey() {
  if (keyCache) return keyCache;
  const pub = Buffer.from(process.env.VAPID_PUBLIC_KEY, 'base64url');
  keyCache = createPrivateKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', d: process.env.VAPID_PRIVATE_KEY, x: b64u(pub.subarray(1, 33)), y: b64u(pub.subarray(33, 65)) } });
  return keyCache;
}
const jwtCache = new Map();
function vapidJwt(aud) {
  const hit = jwtCache.get(aud);
  if (hit && hit.exp - 600 > Date.now() / 1000) return hit.t;
  const exp = Math.floor(Date.now() / 1000) + 12 * 3600;
  const h = b64u(JSON.stringify({ typ: 'JWT', alg: 'ES256' }));
  const p = b64u(JSON.stringify({ aud, exp, sub: process.env.VAPID_SUBJECT || process.env.ORIGIN || 'mailto:it@localhost' }));
  const t = `${h}.${p}.${b64u(sign('sha256', Buffer.from(`${h}.${p}`), { key: privKey(), dsaEncoding: 'ieee-p1363' }))}`;
  jwtCache.set(aud, { t, exp });
  return t;
}
export async function sendPush(endpoint) {
  const r = await fetch(endpoint, {
    method: 'POST', signal: AbortSignal.timeout(8000),
    headers: { Authorization: `vapid t=${vapidJwt(new URL(endpoint).origin)}, k=${process.env.VAPID_PUBLIC_KEY}`, TTL: '3600', Urgency: 'high', 'Content-Length': '0' },
  });
  return r.status;
}

/* Kirim push untuk antrean (notifikasi & chat). Dipanggil setelah respons API tulis (next/server after()). */
export async function dispatchPush() {
  if (!vapidReady()) {
    if (Math.random() < 0.05) await q(`DELETE FROM rt.push_queue WHERE created_at < now() - interval '1 hour'`).catch(() => {});
    return;
  }
  const rows = await q(`DELETE FROM rt.push_queue WHERE id IN (SELECT id FROM rt.push_queue ORDER BY id LIMIT 300 FOR UPDATE SKIP LOCKED)
    RETURNING user_id, created_at > now() - interval '1 hour' AS fresh`);
  const users = [...new Set(rows.filter(r => r.fresh).map(r => Number(r.user_id)))];
  if (!users.length) return;
  const subs = await q(`SELECT id, endpoint FROM rt.push_subscription WHERE user_id = ANY($1::int[]) AND fail_count < 20`, [users]);
  await Promise.all(subs.map(async s => {
    try {
      const st = await sendPush(s.endpoint);
      if (st === 404 || st === 410) await q(`DELETE FROM rt.push_subscription WHERE id = $1`, [s.id]); // langganan kedaluwarsa
      else if (st < 300) await q(`UPDATE rt.push_subscription SET last_ok_at = now(), fail_count = 0 WHERE id = $1`, [s.id]);
      else { console.warn('[push] status', st); await q(`UPDATE rt.push_subscription SET fail_count = fail_count + 1 WHERE id = $1`, [s.id]); }
    } catch (e) { console.warn('[push]', e.message); await q(`UPDATE rt.push_subscription SET fail_count = fail_count + 1 WHERE id = $1`, [s.id]).catch(() => {}); }
  }));
}
