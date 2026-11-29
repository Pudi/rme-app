import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { loadMenus } from '@/lib/access';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.access';

// Matriks hak menu (Read/Write) satu golongan
export const GET = authed(async (req, { params }) => {
  const g = await one('SELECT id, kode, nama, deskripsi, is_system FROM user_groups WHERE id = $1', [Number(params.groupId)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  const [menus, perms] = await Promise.all([
    loadMenus(true),
    q('SELECT menu_code, can_read, can_write FROM role_menu_permissions WHERE group_id = $1', [g.id]),
  ]);
  return json({ group: g, menus, perms: Object.fromEntries(perms.map(p => [p.menu_code, { read: p.can_read, write: p.can_write }])) });
}, MENU);

/* Simpan matriks: perms = { [menu_code]: { read, write } } — hanya untuk menu PAGE yang tidak umum.
   Write otomatis menyertakan Read. Perubahan dicatat di audit (ringkasan diff). */
export const PUT = authed(async (req, { user, params }) => {
  const g = await one('SELECT * FROM user_groups WHERE id = $1', [Number(params.groupId)]);
  if (!g) return err('Golongan tidak ditemukan.', 404);
  if (g.is_system) return err('Golongan sistem selalu memiliki akses penuh dan tidak diatur di matriks.');
  const { perms = {} } = await body(req);
  const pages = new Set((await q(`SELECT code FROM menus WHERE kind = 'PAGE' AND NOT is_public`)).map(r => r.code));
  const before = Object.fromEntries((await q('SELECT menu_code, can_read, can_write FROM role_menu_permissions WHERE group_id = $1', [g.id]))
    .map(r => [r.menu_code, r.can_write ? 'RW' : r.can_read ? 'R' : '-']));
  const changes = [];
  for (const [code, p] of Object.entries(perms)) {
    if (!pages.has(code)) continue;
    const write = !!p.write, read = !!p.read || write;
    const now = write ? 'RW' : read ? 'R' : '-';
    if ((before[code] || '-') === now) continue;
    changes.push(`${code}: ${before[code] || '-'}→${now}`);
    if (!read) await q('DELETE FROM role_menu_permissions WHERE group_id = $1 AND menu_code = $2', [g.id, code]);
    else await q(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,now())
      ON CONFLICT (group_id, menu_code) DO UPDATE SET can_read=$3, can_write=$4, updated_by=$5, updated_at=now()`, [g.id, code, read, write, user.id]);
  }
  if (changes.length) await logAuth(req, { username: g.kode, method: 'ADMIN', event: 'ACCESS_ROLE_UPDATE', status: 'SUCCESS', reason: `oleh ${user.username}: ${changes.join(', ').slice(0, 900)}` });
  return json({ ok: true, changed: changes.length });
}, MENU);
