import 'server-only';
import crypto from 'node:crypto';
import { cookies } from 'next/headers';
import { q, one } from './db';

export const SESSION_HOURS = 8;
const COOKIE = 'rme_session';
export const sha = s => crypto.createHash('sha256').update(s).digest('hex');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt' || !hashHex) return false;
  const expect = Buffer.from(hashHex, 'hex');
  return crypto.timingSafeEqual(expect, crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expect.length));
}

export const USER_SELECT = `
  SELECT u.*, g.kode AS group_kode, g.nama AS group_nama, g.permissions,
    (SELECT COUNT(*)::int FROM credentials c WHERE c.user_id = u.id) AS fingerprints
  FROM users u JOIN user_groups g ON g.id = u.group_id`;

// Data user yang aman dikirim ke browser (tanpa hash password / descriptor wajah)
export function userView(u) {
  return {
    id: u.id, username: u.username, nama: u.nama, nip: u.nip, email: u.email, phone: u.phone,
    group_id: u.group_id, group_kode: u.group_kode, group_nama: u.group_nama,
    permissions: u.permissions || [], active: u.active, must_change: u.must_change,
    locked: !!u.locked_until && new Date(u.locked_until) > new Date(),
    has_face: !!u.face_descriptor, fingerprints: u.fingerprints ?? 0,
    last_login: u.last_login, created_at: u.created_at,
  };
}

export async function currentUser() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  return one(`${USER_SELECT} JOIN sessions s ON s.user_id = u.id
    WHERE s.token_hash = $1 AND s.expires > now() AND u.active`, [sha(token)]);
}

export async function startSession(user, method) {
  const token = crypto.randomBytes(32).toString('base64url');
  await q('DELETE FROM sessions WHERE expires < now()');
  await q(`INSERT INTO sessions (token_hash, user_id, method, expires)
    VALUES ($1, $2, $3, now() + make_interval(hours => $4))`, [sha(token), user.id, method, SESSION_HOURS]);
  await q('UPDATE users SET failed_count = 0, locked_until = NULL, last_login = now() WHERE id = $1', [user.id]);
  (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: SESSION_HOURS * 3600,
    secure: process.env.NODE_ENV === 'production',
  });
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await q('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  jar.delete(COOKIE);
}
