import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { MODULES, validPerms } from '@/lib/modules';

export const PUT = authed(async (req, { params }) => {
  const g = await one('SELECT * FROM user_groups WHERE id = $1', [Number(params.id)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  const b = await body(req);
  const nama = String(b.nama ?? g.nama).trim();
  if (!nama) return err('Nama golongan wajib diisi.');
  // Golongan sistem (ADMIN) selalu memegang seluruh hak akses
  const perms = g.is_system ? MODULES.map(m => m[0]) : validPerms(b.permissions ?? g.permissions);
  if (!g.is_system && !perms.includes('master_user')) {
    const others = await one(`SELECT COUNT(*)::int AS n FROM users u JOIN user_groups x ON x.id = u.group_id
      WHERE u.active AND x.id <> $1 AND x.permissions ? 'master_user'`, [g.id]);
    if (others.n === 0) return err('Harus tersisa minimal satu admin aktif.');
  }
  await q('UPDATE user_groups SET nama = $1, deskripsi = $2, permissions = $3 WHERE id = $4',
    [nama, String(b.deskripsi ?? g.deskripsi), JSON.stringify(perms), g.id]);
  return json({ ok: true });
}, 'master_user');

export const DELETE = authed(async (req, { params }) => {
  const g = await one(`SELECT g.*, (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS n
    FROM user_groups g WHERE id = $1`, [Number(params.id)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  if (g.is_system) return err('Golongan sistem tidak dapat dihapus.');
  if (g.n) return err('Masih ada user di golongan ini. Pindahkan dulu.');
  await q('DELETE FROM user_groups WHERE id = $1', [g.id]);
  return json({ ok: true });
}, 'master_user');
