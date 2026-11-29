import { authed, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { hashPassword, revokeAllSessions } from '@/lib/auth';
import { can, getAccess, reqCtx } from '@/lib/access';
import { logAuth, notify } from '@/lib/security';

const VALID_DAYS = 7;

/* Aktivasi / reset ke password default (nilai dari env DEFAULT_PASSWORD, tidak ditulis di kode).
   User wajib mengganti password saat login pertama; password default kedaluwarsa setelah 7 hari.
   Boleh dilakukan oleh pemegang hak tulis Pengguna, atau hak tulis Akses PPDS untuk akun PPDS. */
export const POST = authed(async (req, { user, params }) => {
  const pw = process.env.DEFAULT_PASSWORD || '';
  if (pw.length < 6) return err('Password default belum dikonfigurasi di server (DEFAULT_PASSWORD).', 500);
  const target = await one('SELECT id, username, nama, user_type, active FROM users WHERE id = $1', [Number(params.id)]);
  if (!target) return err('User tidak ditemukan.', 404);
  const access = await getAccess(user, reqCtx(req));
  const allowed = can(access, 'master.iam.users', 'write') || (target.user_type === 'PPDS' && can(access, 'master.iam.ppds', 'write'));
  if (!allowed) return err('Anda tidak memiliki hak mengaktivasi user ini.', 403, { code: 'ACC-403' });
  if (target.id === user.id) return err('Tidak dapat mereset password akun sendiri. Gunakan Keamanan Saya.');
  if (!target.active) return err('Akun nonaktif. Aktifkan akun terlebih dahulu.');

  const before = await one('SELECT password_hash IS NOT NULL AS had FROM users WHERE id = $1', [target.id]);
  await q(`UPDATE users SET password_hash = $2, must_change = true, temp_password_expires = now() + make_interval(days => $3), updated_at = now() WHERE id = $1`,
    [target.id, hashPassword(pw), VALID_DAYS]);
  await q('DELETE FROM auth_throttle WHERE key = $1', [`u:${target.id}`]);
  await revokeAllSessions(target.id);
  const kind = before.had ? 'reset ke password default' : 'aktivasi dengan password default';
  await logAuth(req, { userId: target.id, username: target.username, method: 'ADMIN', event: before.had ? 'ADMIN_RESET_DEFAULT' : 'ACCOUNT_ACTIVATED_DEFAULT', status: 'SUCCESS', reason: `${kind} oleh ${user.username}` });
  await notify(target.id, 'warning', before.had ? 'Password direset oleh administrator' : 'Akun diaktivasi',
    `Akun Anda di-${kind} oleh ${user.nama}. Segera login dan ganti password (berlaku ${VALID_DAYS} hari).`);
  return json({ ok: true, activation: !before.had, validDays: VALID_DAYS });
});
