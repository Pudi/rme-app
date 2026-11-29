import { generateRegistrationOptions } from '@simplewebauthn/server';
import { authed, json, rpInfo } from '@/lib/http';
import { q } from '@/lib/db';
import { putChallenge } from '@/lib/security';

const MAX_DEVICES = Number(process.env.MAX_PASSKEYS_PER_USER || 5);

// FR-004/005: registrasi passkey; satu pengguna boleh beberapa perangkat sesuai kebijakan
export const POST = authed(async (req, { user }) => {
  const existing = await q('SELECT cred_id, transports FROM credentials WHERE user_id = $1 AND is_active', [user.id]);
  if (existing.length >= MAX_DEVICES) return json({ error: `Maksimal ${MAX_DEVICES} perangkat. Cabut perangkat lama terlebih dahulu.` }, 400);
  const options = await generateRegistrationOptions({
    rpName: 'RME NOTOPURO',
    rpID: rpInfo(req).rpID,
    userName: user.username,
    userDisplayName: user.nama,
    userID: new TextEncoder().encode(String(user.id)),
    attestationType: 'none',
    excludeCredentials: existing.map(c => ({ id: c.cred_id, transports: c.transports })),
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
  });
  return json({ options, cid: await putChallenge(options.challenge, 'REGISTER', user.id) });
});
