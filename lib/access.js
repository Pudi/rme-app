import 'server-only';
import { q } from './db';
import { cache } from 'react';
import { evaluate, visibleTree } from './abac';

/* Data hak yang jarang berubah (menu, kebijakan, hak per golongan) disimpan di memori instance selama 30 detik.
   Perubahan dari layar admin membersihkan cache instance tersebut seketika (invalidateAccessCache). */
const TTL = 30_000;
let staticCache = null;
async function staticAccess(includeHidden) {
  const now = Date.now();
  if (!staticCache || now - staticCache.at > TTL) {
    staticCache = { at: now, data: (async () => {
      const [menusAll, policies, rp, groups] = await Promise.all([
        q(`SELECT ${PUBLIC_FIELDS} FROM menus ORDER BY sort_order, code`),
        q('SELECT * FROM access_policies WHERE is_active ORDER BY id'),
        q('SELECT group_id, menu_code, can_read, can_write FROM role_menu_permissions'),
        q('SELECT id, is_system FROM user_groups'),
      ]);
      const byGroup = new Map();
      for (const r of rp) { if (!byGroup.has(r.group_id)) byGroup.set(r.group_id, {}); byGroup.get(r.group_id)[r.menu_code] = r; }
      return { menusAll, menusVisible: menusAll.filter(m => m.status !== 'HIDDEN'), policies, byGroup, sys: new Map(groups.map(g => [g.id, g.is_system])) };
    })().catch(e => { staticCache = null; throw e; }) };
  }
  const d = await staticCache.data;
  return { ...d, menus: includeHidden ? d.menusAll : d.menusVisible };
}
export const invalidateAccessCache = () => { staticCache = null; };

const PUBLIC_FIELDS = 'code, parent_code, label, kind, status, path, icon, description, doc_ref, sort_order, is_public, is_system';
export const loadMenus = (includeHidden = false) =>
  q(`SELECT ${PUBLIC_FIELDS} FROM menus ${includeHidden ? '' : "WHERE status <> 'HIDDEN'"} ORDER BY sort_order, code`);

// Atribut ABAC dari user + konteks permintaan
export async function buildAttrs(user, ctx = {}) {
  // unit kerja sudah ikut dimuat bersama sesi (USER_SELECT); kueri hanya untuk pemanggil lain (mis. simulator)
  const units = Array.isArray(user.units) ? user.units : await q(`SELECT un.kode FROM user_units uu JOIN units un ON un.id = uu.unit_id WHERE uu.user_id = $1`, [user.id]);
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
  const [st, overrides, attrs] = await Promise.all([
    staticAccess(includeHidden),
    Array.isArray(user.access_overrides) ? user.access_overrides
      : q(`SELECT * FROM user_menu_overrides WHERE user_id = $1
        AND (valid_from IS NULL OR valid_from <= current_date) AND (valid_until IS NULL OR valid_until >= current_date)`, [user.id]),
    buildAttrs(user, ctx),
  ]);
  const rolePerms = st.byGroup.get(user.group_id) || {};
  const perms = evaluate({ menus: st.menus, rolePerms, overrides, policies: st.policies, isSystem: !!st.sys.get(user.group_id), attrs });
  return { perms, attrs, menus: st.menus, tree: visibleTree(st.menus, perms) };
}
/* Komponen server: layout & halaman dalam satu request berbagi hasil yang sama */
export const getAccessCached = cache((userId, ip, user) => getAccess(user, { ip }));

export const can = (access, code, action = 'read') => !!access?.perms?.[code]?.[action];

// Ringkasan hak untuk dikirim ke browser: { code: 'R' | 'RW' }
export const permMap = access => Object.fromEntries(Object.entries(access.perms).filter(([, p]) => p.read).map(([c, p]) => [c, p.write ? 'RW' : 'R']));

export const reqCtx = req => ({ ip: (req.headers.get('x-forwarded-for') || '').split(',')[0].trim() || req.headers.get('x-real-ip') || '' });
