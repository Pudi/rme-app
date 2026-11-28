import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { otherActiveAdmins } from '@/lib/admin';

export const PUT = authed(async (req, { params }) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(params.id)]);
  if (!u) return err('User tidak ditemukan.', 404);
  const b = await body(req);
  const next = {
    nama: String(b.nama ?? u.nama).trim(), nip: String(b.nip ?? u.nip), email: String(b.email ?? u.email),
    phone: String(b.phone ?? u.phone), group_id: Number(b.group_id ?? u.group_id),
    active: b.active === undefined ? u.active : !!b.active,
  };
  if (!next.nama) return err('Nama wajib diisi.');
  const g = await one('SELECT permissions FROM user_groups WHERE id = $1', [next.group_id]);
  if (!g) return err('Golongan tidak valid.');
  const staysAdmin = next.active && g.permissions.includes('master_user');
  if (!staysAdmin && (await otherActiveAdmins(u.id)) === 0) return err('Harus tersisa minimal satu admin aktif.');
  await q('UPDATE users SET nama=$1, nip=$2, email=$3, phone=$4, group_id=$5, active=$6 WHERE id=$7',
    [next.nama, next.nip, next.email, next.phone, next.group_id, next.active, u.id]);
  if (!next.active) await q('DELETE FROM sessions WHERE user_id = $1', [u.id]);
  return json({ ok: true });
}, 'master_user');

export const DELETE = authed(async (req, { user, params }) => {
  const u = await one('SELECT id FROM users WHERE id = $1', [Number(params.id)]);
  if (!u) return err('User tidak ditemukan.', 404);
  if (u.id === user.id) return err('Tidak dapat menghapus akun sendiri.');
  if ((await otherActiveAdmins(u.id)) === 0) return err('Harus tersisa minimal satu admin aktif.');
  await q('DELETE FROM users WHERE id = $1', [u.id]);
  return json({ ok: true });
}, 'master_user');
