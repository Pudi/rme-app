import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { verifyPassword } from '@/lib/auth';
import { logAuth } from '@/lib/security';

// Pencabutan perangkat wajib autentikasi ulang (password saat ini)
export const POST = authed(async (req, { user }) => {
  const { id, password = '' } = await body(req);
  if (!verifyPassword(String(password), user.password_hash)) {
    await logAuth(req, { userId: user.id, username: user.username, method: 'PASSWORD', event: 'REAUTH', status: 'FAILED', reason: 'Cabut perangkat' });
    return err('Password tidak sesuai. Perangkat tidak dicabut.', 400);
  }
  const c = await one(`UPDATE credentials SET is_active = false, revoked_at = now() WHERE id = $1 AND user_id = $2 AND is_active RETURNING label`,
    [Number(id), user.id]);
  if (!c) return err('Perangkat tidak ditemukan.', 404);
  await logAuth(req, { userId: user.id, username: user.username, method: 'PASSKEY', event: 'PASSKEY_REVOKE', status: 'SUCCESS', reason: c.label });
  return json({ ok: true });
});
