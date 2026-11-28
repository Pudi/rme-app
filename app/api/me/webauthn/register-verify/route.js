import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { authed, body, json, err, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { takeChallenge } from '@/lib/security';

export const POST = authed(async (req, { user }) => {
  const { cid, response, label } = await body(req);
  const ch = await takeChallenge(cid);
  if (!ch || ch.user_id !== user.id) return err('Sesi pendaftaran kedaluwarsa, ulangi.');
  try {
    const { origin, rpID } = rpInfo(req);
    const v = await verifyRegistrationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
    if (!v.verified) throw new Error('tidak valid');
    const c = v.registrationInfo.credential;
    await q(
      `INSERT INTO credentials (user_id, cred_id, public_key, counter, transports, label) VALUES ($1,$2,$3,$4,$5,$6)`,
      [user.id, c.id, Buffer.from(c.publicKey).toString('base64url'), c.counter,
        JSON.stringify(c.transports || response?.response?.transports || []),
        String(label || 'Sidik jari / biometrik perangkat').slice(0, 60)],
    );
    return json({ ok: true });
  } catch (e) {
    return err('Pendaftaran sidik jari gagal: ' + e.message);
  }
});
