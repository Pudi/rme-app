import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { open, body, json, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { rateLimited, findUser, accountBlocked, registerFailure, failResponse, putChallenge } from '@/lib/security';

// Opsi login sidik jari. Username opsional: kosong = pakai passkey yang tersimpan di perangkat.
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const username = String((await body(req)).username || '').trim();
  let allowCredentials, userId = null;
  if (username) {
    const user = await findUser(username);
    const blocked = await accountBlocked(req, user, username, 'sidik jari');
    if (blocked) return blocked;
    const creds = user ? await q('SELECT cred_id, transports FROM credentials WHERE user_id = $1', [user.id]) : [];
    if (!creds.length) {
      return failResponse(await registerFailure(req, user, username, 'sidik jari', 'Sidik jari belum terdaftar untuk akun ini'));
    }
    userId = user.id;
    allowCredentials = creds.map(c => ({ id: c.cred_id, transports: c.transports }));
  }
  const options = await generateAuthenticationOptions({ rpID: rpInfo(req).rpID, allowCredentials, userVerification: 'required' });
  return json({ options, cid: await putChallenge(options.challenge, userId, username) });
});
