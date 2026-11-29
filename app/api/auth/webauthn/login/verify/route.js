import { verifyAuthenticationResponse } from '@simplewebauthn/server';
import { open, body, rpInfo } from '@/lib/http';
import { q, one } from '@/lib/db';
import { AUTH } from '@/lib/codes';
import { completeLogin } from '@/lib/login';
import { authError, rateLimited, registerFailure, takeChallenge, throttleBlocked, throttleKey } from '@/lib/security';

// Verifikasi challenge, origin, RP ID, signature, counter, dan user verification
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const { cid, response } = await body(req);
  const ch = await takeChallenge(cid, 'LOGIN');
  if (!ch || !response?.id) return authError({ ...AUTH.BIO_CANCELLED, message: 'Sesi verifikasi kedaluwarsa. Ulangi login biometrik.' }, 400);

  const cred = await one('SELECT * FROM credentials WHERE cred_id = $1 AND is_active', [String(response.id)]);
  const owner = cred ? await one('SELECT * FROM users WHERE id = $1', [cred.user_id]) : null;
  const identifier = owner?.username || ch.username || '(passkey)';
  const fail = async reason => {
    const mins = await registerFailure(req, { user: owner, identifier, method: 'PASSKEY', code: AUTH.BIO_FAILED.code, reason });
    return mins ? authError(AUTH.LIMITED, 423, { menit: mins }) : authError(AUTH.BIO_FAILED);
  };

  if (!cred || !owner) return fail('Kredensial tidak dikenal');
  if (ch.user_id && owner.id !== ch.user_id) return fail('Passkey bukan milik akun yang diminta');
  const wait = await throttleBlocked(throttleKey(owner));
  if (wait) return authError(AUTH.LIMITED, 423, { menit: wait });

  try {
    const { origin, rpID } = rpInfo(req);
    const v = await verifyAuthenticationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
      credential: { id: cred.cred_id, publicKey: Buffer.from(cred.public_key, 'base64url'), counter: Number(cred.counter), transports: cred.transports },
    });
    if (!v.verified) throw new Error('tidak valid');
    await q('UPDATE credentials SET counter = $1, last_used_at = now(), backup_state = $2 WHERE id = $3',
      [v.authenticationInfo.newCounter, !!v.authenticationInfo.credentialBackedUp, cred.id]);
  } catch {
    return fail('Verifikasi signature/challenge gagal');
  }
  return completeLogin(req, owner, 'PASSKEY', identifier);
});
