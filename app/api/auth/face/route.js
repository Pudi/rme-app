import { open, body, json, err } from '@/lib/http';
import { one } from '@/lib/db';
import { startSession, userView, USER_SELECT } from '@/lib/auth';
import { FACE_THRESHOLD, bestDistance, storedSamples, validDescriptor } from '@/lib/face';
import { rateLimited, findUser, accountBlocked, registerFailure, failResponse, logLogin } from '@/lib/security';

export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { username = '', descriptor } = await body(req);
  const user = await findUser(username);
  const blocked = await accountBlocked(req, user, username, 'wajah');
  if (blocked) return blocked;
  if (!validDescriptor(descriptor)) return err('Data wajah tidak valid. Ulangi pemindaian.');
  if (!storedSamples(user?.face_descriptor).length) {
    return failResponse(await registerFailure(req, user, username, 'wajah', 'Wajah belum terdaftar untuk akun ini'));
  }
  if (bestDistance(descriptor, user.face_descriptor) > FACE_THRESHOLD) {
    return failResponse(await registerFailure(req, user, username, 'wajah', 'Wajah tidak cocok'));
  }
  await startSession(user, 'wajah');
  await logLogin(req, { userId: user.id, username: user.username, method: 'wajah', success: true });
  return json({ ok: true, user: userView(await one(`${USER_SELECT} WHERE u.id = $1`, [user.id])) });
});
