import 'server-only';
import crypto from 'node:crypto';
import { q, one } from './db';
import { json, clientIp } from './http';
import { AUTH } from './codes';

export const MAX_FAILED = 5;              // gagal beruntun sebelum pembatasan
const LOCK_STEPS = [5, 15, 30, 60];        // jeda progresif (menit), bukan kunci permanen
const RATE_PER_MINUTE = 20;               // permintaan autentikasi per IP per menit

/* ---------- respons bernotifikasi (title, message, code) ---------- */
export function authError(def, status = 401, vars = {}) {
  const message = def.message.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');
  return json({ error: message, title: def.title, code: def.code, type: def.type, notify: true }, status);
}

/* ---------- audit (tidak pernah mencatat password/OTP/biometrik) ---------- */
export function logAuth(req, { userId = null, username = '', method = '', event = 'LOGIN', status, code = '', reason = '' }) {
  return q(`INSERT INTO login_log (user_id, username, method, success, reason, ip, ua, event_type, status, failure_code)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [userId, String(username).slice(0, 100), method, status === 'SUCCESS', reason, clientIp(req),
      (req.headers.get('user-agent') || '').slice(0, 300), event, status, code]);
}

export const notify = (userId, level, title, message) =>
  q('INSERT INTO notifications (user_id, level, title, message) VALUES ($1, $2, $3, $4)', [userId, level, title, message]);

export async function rateLimited(req) {
  const r = await one(`SELECT COUNT(*)::int AS n FROM login_log WHERE ip = $1 AND created_at > now() - interval '1 minute'`, [clientIp(req)]);
  return r.n >= RATE_PER_MINUTE ? authError(AUTH.RATE, 429) : null;
}

/* Cari akun berdasarkan username ATAU NIP (FR-001) */
export const findUser = identifier => {
  const id = String(identifier || '').trim();
  if (!id) return null;
  return one(`SELECT * FROM users WHERE lower(username) = lower($1) OR (nip <> '' AND lower(nip) = lower($1))
    ORDER BY (lower(username) = lower($1)) DESC LIMIT 1`, [id]);
};

/* ---------- pembatasan percobaan per identitas ---------- */
export const throttleKey = (user, identifier) => (user ? `u:${user.id}` : `n:${String(identifier || '').trim().toLowerCase()}`);

export async function throttleBlocked(key) {
  const t = await one('SELECT locked_until FROM auth_throttle WHERE key = $1 AND locked_until > now()', [key]);
  return t ? Math.ceil((new Date(t.locked_until) - Date.now()) / 60000) : 0;
}

// Catat kegagalan. Mengembalikan menit pembatasan jika batas tercapai.
export async function registerFailure(req, { user, identifier, method, code = AUTH.INVALID.code, reason }) {
  await logAuth(req, { userId: user?.id, username: identifier, method, status: 'FAILED', code, reason });
  const key = throttleKey(user, identifier);
  const t = await one(`INSERT INTO auth_throttle (key, failed_count) VALUES ($1, 1)
    ON CONFLICT (key) DO UPDATE SET failed_count = auth_throttle.failed_count + 1, updated_at = now()
    RETURNING failed_count, lock_level`, [key]);
  const ip = clientIp(req) || 'tidak diketahui';
  if (t.failed_count >= MAX_FAILED) {
    const mins = LOCK_STEPS[Math.min(t.lock_level, LOCK_STEPS.length - 1)];
    await q(`UPDATE auth_throttle SET failed_count = 0, lock_level = lock_level + 1,
      locked_until = now() + make_interval(mins => $2) WHERE key = $1`, [key, mins]);
    await logAuth(req, { userId: user?.id, username: identifier, method, event: 'LOCKOUT', status: 'BLOCKED', code: AUTH.LIMITED.code, reason: `Dibatasi ${mins} menit` });
    if (user) await notify(user.id, 'danger', 'Login akun Anda dibatasi sementara', `${MAX_FAILED} kali percobaan gagal (terakhir via ${method}, IP ${ip}). Dibatasi ${mins} menit. Jika bukan Anda, segera hubungi Helpdesk IT.`);
    await notify(null, 'danger', `Pembatasan login: ${String(identifier).slice(0, 60)}`, `${MAX_FAILED} kali gagal via ${method} dari IP ${ip}${user ? '' : ' (akun tidak terdaftar)'}. Dibatasi ${mins} menit.`);
    return mins;
  }
  if (user) await notify(user.id, 'warning', 'Percobaan login gagal pada akun Anda', `Via ${method} dari IP ${ip}. Jika bukan Anda, segera hubungi Helpdesk IT.`);
  if (user && t.failed_count >= 3) await notify(null, 'warning', `Login gagal berulang: ${user.username}`, `${t.failed_count}x gagal via ${method} dari IP ${ip}.`);
  return 0;
}
export const clearThrottle = user => q('DELETE FROM auth_throttle WHERE key = $1', [`u:${user.id}`]);

// Respons kegagalan standar: selalu AUTH-001, kecuali baru saja dibatasi (AUTH-002)
export const failureResponse = mins => (mins ? authError(AUTH.LIMITED, 423, { menit: mins }) : authError(AUTH.INVALID));

/* ---------- challenge WebAuthn: acak, sekali pakai, 5 menit, terikat tujuan ---------- */
export async function putChallenge(challenge, purpose, userId = null, username = '') {
  const id = crypto.randomUUID();
  await q(`DELETE FROM challenges WHERE expires < now()`);
  await q(`INSERT INTO challenges (id, challenge, purpose, user_id, username, expires) VALUES ($1,$2,$3,$4,$5, now() + interval '5 minutes')`,
    [id, challenge, purpose, userId, username]);
  return id;
}
export const takeChallenge = (id, purpose) =>
  one(`DELETE FROM challenges WHERE id = $1 AND purpose = $2 AND expires > now() RETURNING *`, [String(id || ''), purpose]);
