import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { loadUser } from '@/lib/auth';
import { getAccess, reqCtx } from '@/lib/access';
import { logAuth } from '@/lib/security';

const MENU = 'master.iam.access';
const isDate = s => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);

// Hak efektif user + override + penjelasan keputusan per menu
export const GET = authed(async (req, { params }) => {
  const u = await loadUser(Number(params.userId));
  if (!u) return err('User tidak ditemukan.', 404);
  const [access, overrides, rp, sys] = await Promise.all([
    getAccess(u, { ...reqCtx(req), method: 'PASSWORD' }, { includeHidden: true }),
    q(`SELECT menu_code, action, effect, valid_from::text, valid_until::text, reason FROM user_menu_overrides WHERE user_id = $1`, [u.id]),
    q('SELECT menu_code, can_read, can_write FROM role_menu_permissions WHERE group_id = $1', [u.group_id]),
    one('SELECT is_system FROM user_groups WHERE id = $1', [u.group_id]),
  ]);
  return json({
    user: { id: u.id, username: u.username, nama: u.nama, group_nama: u.group_nama, group_kode: u.group_kode, user_type: u.user_type, is_system: sys.is_system },
    menus: access.menus, effective: access.perms, attrs: access.attrs, overrides,
    rolePerms: Object.fromEntries(rp.map(r => [r.menu_code, r.can_write ? 'RW' : r.can_read ? 'R' : ''])),
  });
}, MENU);

/* Ganti seluruh override user. overrides = [{ menu_code, action: read|write, effect: ALLOW|DENY, valid_from?, valid_until?, reason }] */
export const PUT = authed(async (req, { user, params }) => {
  const u = await one('SELECT id, username FROM users WHERE id = $1', [Number(params.userId)]);
  if (!u) return err('User tidak ditemukan.', 404);
  const { overrides = [] } = await body(req);
  const pages = new Set((await q(`SELECT code FROM menus WHERE kind = 'PAGE' AND NOT is_public`)).map(r => r.code));
  const clean = [];
  for (const o of overrides) {
    if (!pages.has(o.menu_code) || !['read', 'write'].includes(o.action) || !['ALLOW', 'DENY'].includes(o.effect)) return err('Data override tidak valid.');
    if (!isDate(o.valid_from) || !isDate(o.valid_until) || (o.valid_from && o.valid_until && o.valid_until < o.valid_from)) return err('Periode override tidak valid.');
    if (String(o.reason || '').trim().length < 5) return err(`Alasan override untuk ${o.menu_code} wajib diisi.`);
    clean.push(o);
  }
  await q('DELETE FROM user_menu_overrides WHERE user_id = $1', [u.id]);
  for (const o of clean) {
    await q(`INSERT INTO user_menu_overrides (user_id, menu_code, action, effect, valid_from, valid_until, reason, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
      [u.id, o.menu_code, o.action, o.effect, o.valid_from || null, o.valid_until || null, String(o.reason).trim().slice(0, 300), user.id]);
  }
  await logAuth(req, { userId: u.id, username: u.username, method: 'ADMIN', event: 'ACCESS_USER_OVERRIDE', status: 'SUCCESS',
    reason: `oleh ${user.username}: ${clean.map(o => `${o.effect} ${o.action} ${o.menu_code}`).join(', ').slice(0, 900) || 'semua override dihapus'}` });
  return json({ ok: true });
}, MENU);
