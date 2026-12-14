import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { NcError, MENU } from './nursing';

export const ALL_NC = Object.values(MENU);
/* Route Nursing Care Management: login + hak salah satu menu (read untuk GET, write selain itu). */
export function ncRoute(handler, menus = ALL_NC, action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!menus.some(m => c(m, act))) return err(act === 'write' && menus.some(m => c(m)) ? 'Anda hanya memiliki akses baca.' : 'Tidak memiliki hak akses ke fitur ini.', 403, { code: 'ACC-403' });
    // Editor/reviewer melihat draft; pengguna lain hanya konten terbit
    const editor = c(MENU.terms, 'write') || c(MENU.mapping, 'write') || c(MENU.review) || c(MENU.audit);
    try { return await handler(req, { ...ctx, can: c, editor }); }
    catch (e) { if (e instanceof NcError) return err(e.message, e.status, e.extra); if (e?.code === '23505') return err('Data sudah ada (duplikat).', 409); throw e; }
  });
}
export { json, err };
