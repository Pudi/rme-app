import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { sha } from '@/lib/auth';
import { logAuth } from '@/lib/security';

export const POST = authed(async (req, { user }) => {
  const { id, otp } = await body(req);
  const v = await one(`SELECT * FROM contact_verifications WHERE id = $1 AND user_id = $2 AND verified_at IS NULL AND expires > now()`, [String(id), user.id]);
  if (!v) return err('Kode kedaluwarsa. Minta kode baru.');
  if (v.attempts >= 5) return err('Terlalu banyak percobaan. Minta kode baru.');
  await q('UPDATE contact_verifications SET attempts = attempts + 1 WHERE id = $1', [v.id]);
  if (sha(`${v.id}:${String(otp || '').trim()}`) !== v.otp_hash) return err('Kode tidak sesuai.');
  // Pastikan kontak tidak berubah sejak kode dikirim
  const current = v.channel === 'email' ? user.email : user.phone;
  if (current !== v.destination) return err('Data kontak berubah. Ulangi verifikasi.');
  await q('UPDATE contact_verifications SET verified_at = now() WHERE id = $1', [v.id]);
  await q(`UPDATE users SET ${v.channel === 'email' ? 'email_verified_at' : 'phone_verified_at'} = now() WHERE id = $1`, [user.id]);
  await logAuth(req, { userId: user.id, username: user.username, method: 'OTP', event: 'CONTACT_VERIFY', status: 'SUCCESS', reason: v.channel });
  return json({ ok: true });
});
