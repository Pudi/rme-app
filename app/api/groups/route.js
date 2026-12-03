import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.roles';

export const GET = authed(async () => json(await q(`
  SELECT g.id, g.kode, g.nama, g.deskripsi, g.is_system, g.simrs_roles,
    (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS jumlah_user,
    (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id AND u.password_hash IS NULL) AS belum_aktif,
    (SELECT COUNT(*)::int FROM role_menu_permissions p WHERE p.group_id = g.id AND p.can_read) AS menu_baca,
    (SELECT COUNT(*)::int FROM role_menu_permissions p WHERE p.group_id = g.id AND p.can_write) AS menu_tulis,
    (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id AND u.active AND u.last_login > now() - interval '7 days') AS aktif_7h,
    (SELECT COUNT(*)::int FROM menus m WHERE m.kind = 'PAGE' AND NOT m.is_public) AS total_menu
  FROM user_groups g ORDER BY g.is_system DESC, g.nama`)), MENU);

// Golongan baru; hak akses diatur di Hak Akses Menu (opsional disalin dari golongan lain)
export const POST = authed(async (req, { user }) => {
  const { kode = '', nama = '', deskripsi = '', copy_from } = await body(req);
  const k = String(kode).trim().toUpperCase();
  if (!/^[A-Z0-9_]{2,20}$/.test(k)) return err('Kode 2-20 karakter (huruf, angka, garis bawah).');
  if (!String(nama).trim()) return err('Nama golongan wajib diisi.');
  const r = await one(`INSERT INTO user_groups (kode, nama, deskripsi, permissions) VALUES ($1,$2,$3,'[]')
    ON CONFLICT (kode) DO NOTHING RETURNING id`, [k, String(nama).trim(), String(deskripsi)]);
  if (!r) {
    const ex = await one(`SELECT nama FROM user_groups WHERE kode = $1`, [k]);
    return err(`Kode ${k} sudah dipakai golongan "${ex?.nama || k}". Gunakan kode lain${/^DOKTER/.test(k) ? ' (Dokter Spesialis: DOKTER_SP)' : ''}.`, 409, { code: 'GRP-DUP' });
  }
  if (copy_from) {
    await q(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write, updated_by)
      SELECT $1, menu_code, can_read, can_write, $3 FROM role_menu_permissions WHERE group_id = $2`, [r.id, Number(copy_from), user.id]);
  }
  await logAuth(req, { username: k, method: 'ADMIN', event: 'ROLE_CREATE', status: 'SUCCESS', reason: `oleh ${user.username}${copy_from ? `, hak disalin dari golongan #${copy_from}` : ''}` });
  return json({ ok: true, id: r.id });
}, MENU);
