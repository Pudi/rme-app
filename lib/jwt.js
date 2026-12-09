import 'server-only';
import crypto from 'node:crypto';

/* JWT HS256 untuk login REST (tanpa dependensi tambahan).
   Kunci: env JWT_SECRET (≥ 32 karakter) bila ada; jika tidak, diturunkan dari PII_HMAC_KEY dengan label terpisah
   (HMAC "rme-jwt-v1") sehingga tidak perlu env baru dan tidak sama dengan kunci token PII.
   Di produksi wajib salah satu tersedia; di pengembangan dipakai kunci khusus dev. */
export const JWT_ISS = 'rme-notopuro';
export const JWT_AUD = 'rme-api';
export const ACCESS_TTL = Math.min(Math.max(Number(process.env.JWT_ACCESS_MINUTES) || 15, 1), 60) * 60; // detik
const SKEW = 30;

let cached = null;
function secret() {
  if (cached) return cached;
  const own = process.env.JWT_SECRET;
  if (own && own.length >= 32) cached = Buffer.from(own, 'utf8');
  else if (process.env.PII_HMAC_KEY) cached = crypto.createHmac('sha256', Buffer.from(process.env.PII_HMAC_KEY, 'base64')).update('rme-jwt-v1').digest();
  else if (process.env.VERCEL_ENV === 'production') throw new Error('JWT_SECRET/PII_HMAC_KEY belum dikonfigurasi.');
  else cached = crypto.createHash('sha256').update('rme-dev-only:JWT').digest();
  return cached;
}

const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
const sig = data => crypto.createHmac('sha256', secret()).update(data).digest('base64url');

export function signJwt(claims, ttl = ACCESS_TTL) {
  const now = Math.floor(Date.now() / 1000);
  const payload = { iss: JWT_ISS, aud: JWT_AUD, iat: now, nbf: now, exp: now + ttl, jti: crypto.randomUUID(), ...claims };
  const data = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(payload)}`;
  return { token: `${data}.${sig(data)}`, payload };
}

/* Kembalikan payload bila valid, atau null. Hanya HS256 (menolak alg "none"/lainnya). */
export function verifyJwt(token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  let header, payload;
  try { header = JSON.parse(Buffer.from(h, 'base64url').toString()); payload = JSON.parse(Buffer.from(p, 'base64url').toString()); } catch { return null; }
  if (header?.alg !== 'HS256' || (header.typ && header.typ !== 'JWT')) return null;
  const a = Buffer.from(sig(`${h}.${p}`)), b = Buffer.from(s);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  const now = Math.floor(Date.now() / 1000);
  if (payload?.iss !== JWT_ISS || payload?.aud !== JWT_AUD) return null;
  if (typeof payload.exp !== 'number' || payload.exp + SKEW < now) return null;
  if (typeof payload.nbf === 'number' && payload.nbf - SKEW > now) return null;
  if (typeof payload.sid !== 'string' || !payload.sub) return null;
  return payload;
}

export const bearerOf = h => { const m = /^Bearer\s+(\S+)$/i.exec(String(h || '').trim()); return m ? m[1] : null; };
