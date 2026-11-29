import { open, body } from '@/lib/http';
import { DUMMY_HASH, verifyPassword } from '@/lib/auth';
import { AUTH } from '@/lib/codes';
import { completeLogin } from '@/lib/login';
import { authError, failureResponse, findUser, rateLimited, registerFailure, throttleBlocked, throttleKey, logAuth } from '@/lib/security';

// FR-001: login dengan username atau NIP + password
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { username = '', password = '' } = await body(req);
  const identifier = String(username).trim().slice(0, 100);
  if (!identifier || !password) return authError(AUTH.INVALID, 400);

  const user = await findUser(identifier);
  const key = throttleKey(user, identifier);
  const wait = await throttleBlocked(key);
  if (wait) {
    await logAuth(req, { userId: user?.id, username: identifier, method: 'PASSWORD', status: 'BLOCKED', code: AUTH.LIMITED.code, reason: 'Sedang dibatasi' });
    return authError(AUTH.LIMITED, 423, { menit: wait });
  }
  // Selalu hitung hash agar waktu respons sama untuk akun ada / tidak ada / belum aktivasi
  const ok = verifyPassword(String(password), user?.password_hash || DUMMY_HASH) && !!user?.password_hash;
  if (!ok) {
    const mins = await registerFailure(req, { user, identifier, method: 'PASSWORD', reason: 'Kredensial tidak sesuai' });
    return failureResponse(mins);
  }
  return completeLogin(req, user, 'PASSWORD', identifier);
});
