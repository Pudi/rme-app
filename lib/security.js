import 'server-only';
import { q, one } from './db';
import { err, clientIp } from './http';

export const MAX_FAILED = 5;     // gagal berturut-turut sebelum akun dikunci
export const LOCK_MINUTES = 15;
const RATE_PER_MINUTE = 20;      // percobaan login per IP per menit

export const notify = (userId, level, title, message) =>
  q('INSERT INTO notifications (user_id, level, title, message) VALUES ($1, $2, $3, $4)', [userId, level, title, message]);

export const logLogin = (req, { userId = null, username = '', method, success, reason = '' }) =>
  q(`INSERT INTO login_log (user_id, username, method, success, reason, ip, ua) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [userId, String(username).slice(0, 60), method, success, reason, clientIp(req), (req.headers.get('user-agent') || '').slice(0, 200)]);

// Batas percobaan per IP. Dihitung dari log di database agar konsisten antar-instance serverless.
export async function rateLimited(req) {
  const r = await one(`SELECT COUNT(*)::int AS n FROM login_log WHERE ip = $1 AND created_at > now() - interval '1 minute'`, [clientIp(req)]);
  return r.n >= RATE_PER_MINUTE ? err('Terlalu banyak percobaan. Coba lagi sebentar.', 429) : null;
}

export const findUser = username =>
  one('SELECT * FROM users WHERE lower(username) = lower($1)', [String(username || '').trim()]);

// Cek akun nonaktif/terkunci sebelum kredensial diperiksa. Mengembalikan Response bila ditolak.
export async function accountBlocked(req, user, username, method) {
  if (user && !user.active) {
    await registerFailure(req, user, username, method, 'Akun nonaktif');
    return err('Akun nonaktif. Hubungi administrator.', 403, { notify: true });
  }
  if (user?.locked_until && new Date(user.locked_until) > new Date()) {
    const min = Math.ceil((new Date(user.locked_until) - Date.now()) / 60000);
    await logLogin(req, { userId: user.id, username, method, success: false, reason: 'Akun terkunci' });
    return err(`Akun terkunci. Coba lagi dalam ${min} menit atau hubungi admin.`, 423, { notify: true });
  }
  return null;
}

// Catat login gagal, kirim notifikasi ke pemilik akun & admin, kunci akun bila perlu.
export async function registerFailure(req, user, username, method, reason) {
  await logLogin(req, { userId: user?.id, username, method, success: false, reason });
  const ip = clientIp(req) || 'tidak diketahui';
  if (!user) {
    await notify(null, 'warning', 'Login gagal: pengguna tidak dikenal', `Username "${String(username).slice(0, 60)}" dicoba via ${method} dari IP ${ip}.`);
    return { message: 'Username atau kredensial salah.' };
  }
  const r = await one('UPDATE users SET failed_count = failed_count + 1 WHERE id = $1 RETURNING failed_count', [user.id]);
  const count = r.failed_count;
  if (count >= MAX_FAILED) {
    await q(`UPDATE users SET failed_count = 0, locked_until = now() + make_interval(mins => $2) WHERE id = $1`, [user.id, LOCK_MINUTES]);
    await notify(user.id, 'danger', 'Akun Anda dikunci sementara', `${MAX_FAILED} kali percobaan login gagal (terakhir via ${method}, IP ${ip}). Akun dikunci ${LOCK_MINUTES} menit.`);
    await notify(null, 'danger', `Akun dikunci: ${user.username}`, `${MAX_FAILED} kali gagal login via ${method}, IP ${ip}. Dapat dibuka manual di Master User.`);
    return { message: `Terlalu banyak percobaan gagal. Akun dikunci ${LOCK_MINUTES} menit.`, locked: true };
  }
  await notify(user.id, 'warning', 'Percobaan login gagal pada akun Anda', `Via ${method} dari IP ${ip}. Alasan: ${reason}. Jika bukan Anda, segera hubungi admin.`);
  if (count >= 3) await notify(null, 'warning', `Login gagal berulang: ${user.username}`, `${count}x gagal via ${method} dari IP ${ip}.`);
  return { message: `${reason}. Sisa percobaan: ${MAX_FAILED - count}.`, remaining: MAX_FAILED - count };
}
export const failResponse = f => err(f.message, 401, { remaining: f.remaining, locked: f.locked, notify: true });

// Challenge WebAuthn disimpan di DB (instance serverless tidak berbagi memori)
export async function putChallenge(challenge, userId = null, username = '') {
  const id = crypto.randomUUID();
  await q(`DELETE FROM challenges WHERE expires < now()`);
  await q(`INSERT INTO challenges (id, challenge, user_id, username, expires) VALUES ($1,$2,$3,$4, now() + interval '5 minutes')`,
    [id, challenge, userId, username]);
  return id;
}
export const takeChallenge = id =>
  one(`DELETE FROM challenges WHERE id = $1 AND expires > now() RETURNING *`, [String(id || '')]);
