import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

const JENIS = ['PELAYANAN', 'PENUNJANG', 'ADMINISTRASI', 'OPERASIONAL'];

// Daftar unit (dipakai juga oleh form penempatan user) — cukup login
export const GET = authed(async () => json(await q(`SELECT u.*, (SELECT COUNT(*)::int FROM user_units x WHERE x.unit_id = u.id) AS jumlah_user,
  (SELECT COUNT(*)::int FROM rwm.space s WHERE s.unit_id = u.id AND s.is_active) AS jumlah_ruang
  FROM units u ORDER BY u.is_active DESC, u.nama`)));

// Master Healthcare Services: tambah unit
export const POST = authed(async (req, { user }) => {
  const { kode = '', nama = '', jenis = 'PELAYANAN', instalasi = '' } = await body(req);
  const k = String(kode).trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,15}$/.test(k)) return err('Kode 2-15 karakter (huruf, angka, _).');
  if (!String(nama).trim()) return err('Nama unit wajib diisi.');
  const r = await one(`INSERT INTO units (kode, nama, jenis, instalasi) VALUES ($1,$2,$3,$4) ON CONFLICT (kode) DO NOTHING RETURNING id`,
    [k, String(nama).trim(), JENIS.includes(jenis) ? jenis : 'PELAYANAN', String(instalasi).trim().slice(0, 120)]);
  if (!r) return err('Kode unit sudah dipakai.');
  await logAuth(req, { username: k, method: 'ADMIN', event: 'UNIT_CREATE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true, id: r.id });
}, 'master.services.units');
