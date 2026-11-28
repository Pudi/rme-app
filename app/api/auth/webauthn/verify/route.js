import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { open, body, json, err, rpInfo } from '@/lib/http';
import { q, one } from '@/lib/db';
import { startSession, userView, USER_SELECT } from '@/lib/auth';
import { rateLimited, accountBlocked, registerFailure, failResponse, takeChallenge, logLogin } from '@/lib/security';

export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { cid, response } = await body(req);
  const ch = await takeChallenge(cid);
  if (!ch || !response?.id) return err('Sesi verifikasi kedaluwarsa, ulangi.');

  const cred = await one('SELECT * FROM credentials WHERE cred_id = $1', [String(response.id)]);
  const user = cred ? await one('SELECT * FROM users WHERE id = $1', [cred.user_id]) : null;
  const uname = user?.username || ch.username || '(tidak diketahui)';

  if (ch.user_id && (!user || user.id !== ch.user_id)) {
    const target = await one('SELECT * FROM users WHERE id = $1', [ch.user_id]);
    return failResponse(await registerFailure(req, target, uname, 'sidik jari', 'Sidik jari bukan milik akun ini'));
  }
  if (!user) return failResponse(await registerFailure(req, null, uname, 'sidik jari', 'Kredensial tidak dikenal'));
  const blocked = await accountBlocked(req, user, uname, 'sidik jari');
  if (blocked) return blocked;

  try {
    const { origin, rpID } = rpInfo(req);
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID,
      requireUserVerification: true,
      credential: {
        id: cred.cred_id, publicKey: Buffer.from(cred.public_key, 'base64url'),
        counter: Number(cred.counter), transports: cred.transports,
      },
    });
    if (!v.verified) throw new Error('tidak valid');
    await q('UPDATE credentials SET counter = $1 WHERE id = $2', [v.authenticationInfo.newCounter, cred.id]);
  } catch {
    return failResponse(await registerFailure(req, user, uname, 'sidik jari', 'Verifikasi sidik jari gagal'));
  }

  await startSession(user, 'sidik jari');
  await logLogin(req, { userId: user.id, username: user.username, method: 'sidik jari', success: true });
  return json({ ok: true, user: userView(await one(`${USER_SELECT} WHERE u.id = $1`, [user.id])) });
});
