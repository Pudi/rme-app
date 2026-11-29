import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.roles';

export const PUT = authed(async (req, { user, params }) => {
  const g = await one('SELECT * FROM user_groups WHERE id = $1', [Number(params.id)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  const b = await body(req);
  const nama = String(b.nama ?? g.nama).trim();
  if (!nama) return err('Nama golongan wajib diisi.');
  await q('UPDATE user_groups SET nama = $1, deskripsi = $2 WHERE id = $3', [nama, String(b.deskripsi ?? g.deskripsi), g.id]);
  await logAuth(req, { username: g.kode, method: 'ADMIN', event: 'ROLE_UPDATE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, MENU);

export const DELETE = authed(async (req, { user, params }) => {
  const g = await one(`SELECT g.*, (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS n FROM user_groups g WHERE id = $1`, [Number(params.id)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  if (g.is_system || ['PPDS', 'DOKTER'].includes(g.kode)) return err('Golongan sistem/bawaan tidak dapat dihapus.');
  if (g.n) return err('Masih ada user di golongan ini. Pindahkan dulu.');
  await q('DELETE FROM user_groups WHERE id = $1', [g.id]);
  await logAuth(req, { username: g.kode, method: 'ADMIN', event: 'ROLE_DELETE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, MENU);
