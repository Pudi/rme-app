import { open, body, json } from '@/lib/http';
import { hashPassword, verifyPassword, startSession, userView, USER_SELECT } from '@/lib/auth';
import { one } from '@/lib/db';
import { rateLimited, findUser, accountBlocked, registerFailure, failResponse, logLogin } from '@/lib/security';

const DUMMY_HASH = hashPassword('dummy-untuk-waktu-respon-seragam');

export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { username = '', password = '' } = await body(req);
  const user = await findUser(username);
  const blocked = await accountBlocked(req, user, username, 'password');
  if (blocked) return blocked;
  // Selalu hitung hash agar waktu respon sama untuk username ada / tidak ada
  const ok = verifyPassword(String(password), user ? user.password_hash : DUMMY_HASH) && !!user;
  if (!ok) return failResponse(await registerFailure(req, user, username, 'password', 'Password salah'));
  await startSession(user, 'password');
  await logLogin(req, { userId: user.id, username: user.username, method: 'password', success: true });
  return json({ ok: true, user: userView(await one(`${USER_SELECT} WHERE u.id = $1`, [user.id])) });
});
