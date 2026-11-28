import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { validPerms } from '@/lib/modules';


export const GET = authed(async () =>
  json(await q(`SELECT g.*, (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS jumlah_user
    FROM user_groups g ORDER BY g.id`)), 'master_user');

export const POST = authed(async req => {
  const { kode = '', nama = '', deskripsi = '', permissions } = await body(req);
  const k = String(kode).trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,20}$/.test(k)) return err('Kode 2-20 karakter (huruf, angka, garis bawah).');
  if (!String(nama).trim()) return err('Nama golongan wajib diisi.');
  const r = await one(`INSERT INTO user_groups (kode, nama, deskripsi, permissions) VALUES ($1,$2,$3,$4)
    ON CONFLICT (kode) DO NOTHING RETURNING id`, [k, String(nama).trim(), String(deskripsi), JSON.stringify(validPerms(permissions))]);
  return r ? json({ ok: true, id: r.id }) : err('Kode golongan sudah dipakai.');
}, 'master_user');
