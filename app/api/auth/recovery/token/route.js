import { open, body, json, err } from '@/lib/http';
import { rateLimited } from '@/lib/security';
import { findValidToken } from '@/lib/recovery';

// Periksa tautan/kode dari Helpdesk sebelum menampilkan form password baru
export const POST = open(async req => {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const r = await findValidToken((await body(req)).token);
  if (!r) return err('Tautan/kode tidak valid atau sudah kedaluwarsa.', 400, { expired: true });
  return json({ ok: true, nama: r.nama, username: r.username, activation: r.is_activation });
});
