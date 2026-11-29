import 'server-only';
import { q } from './db';
import { evaluate, visibleTree } from './abac';

const PUBLIC_FIELDS = 'code, parent_code, label, kind, status, path, icon, description, doc_ref, sort_order, is_public, is_system';
export const loadMenus = (includeHidden = false) =>
  q(`SELECT ${PUBLIC_FIELDS} FROM menus ${includeHidden ? '' : "WHERE status <> 'HIDDEN'"} ORDER BY sort_order, code`);

// Atribut ABAC dari user + konteks permintaan
export async function buildAttrs(user, ctx = {}) {
  const units = await q(`SELECT un.kode FROM user_units uu JOIN units un ON un.id = uu.unit_id WHERE uu.user_id = $1`, [user.id]);
  const now = ctx.now ? new Date(ctx.now) : new Date();
  const wib = new Date(now.getTime() + 7 * 3600 * 1000); // Asia/Jakarta (UTC+7, tanpa DST)
  const unitCodes = units.map(u => u.kode);
  if (user.rotation_unit_kode) unitCodes.push(user.rotation_unit_kode); // PPDS: unit rotasi aktif ikut dihitung
  return {
    'user.user_type': user.user_type, 'user.group': user.group_kode, 'user.units': unitCodes,
    'user.rotation_unit': user.rotation_unit_kode || '',
    'session.method': ctx.method ?? user.session_method ?? '',
    'env.hour': wib.getUTCHours(), 'env.weekday': ((wib.getUTCDay() + 6) % 7) + 1,
    'env.ip': ctx.ip ?? '',
  };
}

/* Hitung hak efektif user. ctx: { method, ip, now } (dari sesi/permintaan, atau dari simulator) */
export async function getAccess(user, ctx = {}, { includeHidden = false } = {}) {
  const [menus, rp, overrides, policies, attrs, sys] = await Promise.all([
    loadMenus(includeHidden),
    q('SELECT menu_code, can_read, can_write FROM role_menu_permissions WHERE group_id = $1', [user.group_id]),
    q(`SELECT * FROM user_menu_overrides WHERE user_id = $1
        AND (valid_from IS NULL OR valid_from <= current_date) AND (valid_until IS NULL OR valid_until >= current_date)`, [user.id]),
    q('SELECT * FROM access_policies WHERE is_active ORDER BY id'),
    buildAttrs(user, ctx),
    q('SELECT is_system FROM user_groups WHERE id = $1', [user.group_id]),
  ]);
  const rolePerms = Object.fromEntries(rp.map(r => [r.menu_code, r]));
  const perms = evaluate({ menus, rolePerms, overrides, policies, isSystem: !!sys[0]?.is_system, attrs });
  return { perms, attrs, menus, tree: visibleTree(menus, perms) };
}

export const can = (access, code, action = 'read') => !!access?.perms?.[code]?.[action];

// Ringkasan hak untuk dikirim ke browser: { code: 'R' | 'RW' }
export const permMap = access => Object.fromEntries(Object.entries(access.perms).filter(([, p]) => p.read).map(([c, p]) => [c, p.write ? 'RW' : 'R']));

export const reqCtx = req => ({ ip: (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '' });
