import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

/* Aksi admin:
   - unlock             : buka pembatasan login
   - revoke-passkeys    : cabut semua perangkat (mis. perangkat hilang / pindah unit)
   - verify-contact     : tandai email/HP terverifikasi berdasarkan verifikasi identitas sesuai SOP (wajib catatan)
   Reset password oleh admin TIDAK tersedia: gunakan Pemulihan Akun (user membuat password sendiri). */
export const POST = authed(async (req, { user, params }) => {
  const id = Number(params.id);
  const u = await one('SELECT * FROM users WHERE id = $1', [id]);
  if (!u) return err('User tidak ditemukan.', 404);
  let reason = `oleh ${user.username}`;
  switch (params.action) {
    case 'unlock':
      await q('DELETE FROM auth_throttle WHERE key = $1', [`u:${id}`]);
      break;
    case 'revoke-passkeys':
      await q(`UPDATE credentials SET is_active = false, revoked_at = now() WHERE user_id = $1 AND is_active`, [id]);
      break;
    case 'verify-contact': {
      const { channel, note = '' } = await body(req);
      if (!['email', 'phone'].includes(channel)) return err('Kanal tidak valid.');
      if (!(channel === 'email' ? u.email : u.phone)) return err('Data kontak kosong.');
      if (String(note).trim().length < 15) return err('Catatan verifikasi wajib diisi (min. 15 karakter).');
      await q(`UPDATE users SET ${channel === 'email' ? 'email_verified_at' : 'phone_verified_at'} = now() WHERE id = $1`, [id]);
      reason += `, ${channel}: ${String(note).trim().slice(0, 200)}`;
      break;
    }
    default:
      return err('Aksi tidak dikenal.', 404);
  }
  await logAuth(req, { userId: id, username: u.username, method: 'ADMIN', event: `ADMIN_${params.action.toUpperCase().replace(/-/g, '_')}`, status: 'SUCCESS', reason });
  return json({ ok: true });
}, 'master.iam.users');
