import { generateAuthenticationOptions } from '@simplewebauthn/server';
import { open, body, json, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { AUTH } from '@/lib/codes';
import { authError, findUser, putChallenge, rateLimited, throttleBlocked, throttleKey } from '@/lib/security';

/* Memulai login passkey. Username/NIP opsional:
   - kosong  -> passkey yang tersimpan di perangkat (discoverable credential)
   - terisi  -> passkey milik akun tsb. Untuk akun tidak terdaftar tetap dikirim opsi
               tanpa daftar kredensial agar respons tidak membedakan akun ada/tidak. */
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const identifier = String((await body(req)).username || '').trim().slice(0, 100);
  let allowCredentials, userId = null;
  if (identifier) {
    const user = await findUser(identifier);
    const wait = await throttleBlocked(throttleKey(user, identifier));
    if (wait) return authError(AUTH.LIMITED, 423, { menit: wait });
    if (user) {
      const creds = await q('SELECT cred_id, transports FROM credentials WHERE user_id = $1 AND is_active', [user.id]);
      if (creds.length) {
        userId = user.id;
        allowCredentials = creds.map(c => ({ id: c.cred_id, transports: c.transports }));
      }
    }
  }
  const options = await generateAuthenticationOptions({ rpID: rpInfo(req).rpID, allowCredentials, userVerification: 'required' });
  return json({ options, cid: await putChallenge(options.challenge, 'LOGIN', userId, identifier) });
});
