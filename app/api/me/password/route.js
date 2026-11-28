import { authed, body, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { hashPassword, verifyPassword } from '@/lib/auth';

export const POST = authed(async (req, { user }) => {
  const { current = '', next = '' } = await body(req);
  if (!verifyPassword(String(current), user.password_hash)) return err('Password saat ini salah.');
  if (String(next).length < 8) return err('Password baru minimal 8 karakter.');
  if (String(next) === String(current)) return err('Password baru harus berbeda dari password lama.');
  await q('UPDATE users SET password_hash = $1, must_change = false WHERE id = $2', [hashPassword(String(next)), user.id]);
  return json({ ok: true });
});
