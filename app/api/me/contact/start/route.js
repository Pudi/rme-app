import crypto from 'node:crypto';
import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { sha } from '@/lib/auth';
import { channelAvailable, normalizePhone, sendMessage } from '@/lib/delivery';

// Verifikasi kanal pemulihan milik sendiri (email / HP) dengan OTP
export const POST = authed(async (req, { user }) => {
  const { channel } = await body(req);
  const dest = channel === 'email' ? user.email : channel === 'phone' ? user.phone : null;
  if (!dest) return err('Data kontak belum diisi. Hubungi admin untuk memperbarui data kepegawaian.');
  if (!channelAvailable(channel)) return err('Layanan pengiriman kode untuk kanal ini belum tersedia.');
  const recent = await one(`SELECT COUNT(*)::int AS n FROM contact_verifications WHERE user_id = $1 AND expires > now() - interval '1 hour'`, [user.id]);
  if (recent.n >= 5) return err('Terlalu banyak permintaan kode. Coba lagi nanti.');
  const id = crypto.randomUUID();
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await q(`INSERT INTO contact_verifications (id, user_id, channel, destination, otp_hash, expires) VALUES ($1,$2,$3,$4,$5, now() + interval '5 minutes')`,
    [id, user.id, channel, dest, sha(`${id}:${otp}`)]);
  const r = await sendMessage(channel, channel === 'phone' ? normalizePhone(dest) : dest, 'Verifikasi kontak RME NOTOPURO',
    `Kode verifikasi kontak RME Anda: ${otp}\nBerlaku 5 menit. Jangan berikan kepada siapa pun.`);
  if (!r.ok) return err('Kode gagal dikirim. Coba lagi.');
  return json({ ok: true, id, ...(r.echo ? { devEcho: r.echo } : {}) });
});
