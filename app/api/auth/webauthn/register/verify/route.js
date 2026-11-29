import { verifyRegistrationResponse } from '@simplewebauthn/server';
import { authed, body, json, err, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { logAuth, notify, takeChallenge } from '@/lib/security';

export const POST = authed(async (req, { user }) => {
  const { cid, response, deviceName } = await body(req);
  const ch = await takeChallenge(cid, 'REGISTER');
  if (!ch || ch.user_id !== user.id) return err('Sesi pendaftaran kedaluwarsa, ulangi.');
  try {
    const { origin, rpID } = rpInfo(req);
    const v = await verifyRegistrationResponse({
      response, expectedChallenge: ch.challenge, expectedOrigin: origin, expectedRPID: rpID, requireUserVerification: true,
    });
    if (!v.verified) throw new Error('tidak valid');
    const { credential: c, aaguid, credentialDeviceType, credentialBackedUp } = v.registrationInfo;
    const name = String(deviceName || 'Perangkat').trim().slice(0, 150) || 'Perangkat';
    await q(`INSERT INTO credentials (user_id, cred_id, public_key, counter, transports, label, aaguid, backup_eligible, backup_state)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [user.id, c.id, Buffer.from(c.publicKey).toString('base64url'), c.counter,
        JSON.stringify(c.transports || response?.response?.transports || []), name, aaguid || null,
        credentialDeviceType === 'multiDevice', !!credentialBackedUp]);
    await logAuth(req, { userId: user.id, username: user.username, method: 'PASSKEY', event: 'PASSKEY_REGISTER', status: 'SUCCESS', reason: name });
    await notify(user.id, 'info', 'Perangkat baru didaftarkan', `Passkey "${name}" ditambahkan ke akun Anda. Jika bukan Anda, segera cabut di Keamanan Saya dan hubungi Helpdesk IT.`);
    return json({ ok: true });
  } catch (e) {
    await logAuth(req, { userId: user.id, username: user.username, method: 'PASSKEY', event: 'PASSKEY_REGISTER', status: 'FAILED', reason: e.message.slice(0, 120) });
    return err('Pendaftaran perangkat gagal. Pastikan biometrik perangkat aktif, lalu ulangi.');
  }
});
