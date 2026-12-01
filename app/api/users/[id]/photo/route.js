import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';

/* Foto profil pengguna. GET: semua pengguna yang login (foto pegawai, bukan data pasien).
   PUT/DELETE: hak tulis Master User. Gambar sudah dikecilkan di browser (256×256); server membatasi tipe & ukuran. */
const MAX = 300 * 1024;
export const GET = authed(async (req, { params }) => {
  const r = await one('SELECT mime, data FROM user_photos WHERE user_id = $1', [Number(params.id)]);
  if (!r) return err('Foto tidak ada.', 404);
  const buf = Buffer.isBuffer(r.data) ? r.data : Buffer.from(String(r.data).replace(/^\\x/, ''), 'hex');
  // ?v=<versi> pada URL → aman disimpan lama di cache browser; berganti otomatis saat foto diubah
  return new Response(buf, { headers: { 'content-type': r.mime, 'cache-control': 'private, max-age=604800, immutable', 'x-content-type-options': 'nosniff' } });
});
export const PUT = authed(async (req, { user, params }) => {
  const id = Number(params.id);
  if (!(await one('SELECT 1 FROM users WHERE id = $1', [id]))) return err('User tidak ditemukan.', 404);
  const { data } = await body(req);
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(data || ''));
  if (!m) return err('Format foto harus JPG, PNG, atau WEBP.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX) return err('Ukuran foto maksimal 300 KB.');
  await q(`INSERT INTO user_photos (user_id, mime, data, updated_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT (user_id) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, updated_at = now(), updated_by = EXCLUDED.updated_by`, [id, m[1], buf, user.id]);
  return json({ ok: true });
}, 'master.iam.users');
export const DELETE = authed(async (req, { params }) => {
  await q('DELETE FROM user_photos WHERE user_id = $1', [Number(params.id)]);
  return json({ ok: true });
}, 'master.iam.users');
