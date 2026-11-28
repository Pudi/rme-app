import { generateRegistrationOptions } from '@simplewebauthn/server';
import { authed, json, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { putChallenge } from '@/lib/security';

export const POST = authed(async (req, { user }) => {
  const existing = await q('SELECT cred_id, transports FROM credentials WHERE user_id = $1', [user.id]);
  const options = await generateRegistrationOptions({
    rpName: 'RME - Rekam Medis Elektronik',
    rpID: rpInfo(req).rpID,
    userName: user.username,
    userDisplayName: user.nama,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map(c => ({ id: c.cred_id, transports: c.transports })),
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
  });
  return json({ options, cid: await putChallenge(options.challenge, user.id) });
});
