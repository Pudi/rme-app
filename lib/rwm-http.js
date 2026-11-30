import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { RwmError, MENU } from './rwm';

export const ALL_BED = Object.values(MENU);
/* Route Room & Ward: login + hak salah satu menu. showPatient: hanya peran pelayanan melihat identitas lengkap (IPSRS tidak). */
export function bedRoute(handler, menus = ALL_BED, action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!menus.some(m => c(m, act))) return err(act === 'write' ? 'Anda tidak memiliki kewenangan untuk aksi ini.' : 'Tidak memiliki hak akses.', 403, { code: 'ACC-403' });
    const showPatient = c(MENU.request) || c(MENU.ward, 'write') || c(MENU.allocate, 'write');
    try { return await handler(req, { ...ctx, can: c, showPatient }); }
    catch (e) { if (e instanceof RwmError) return err(e.message, e.status, e.extra); throw e; }
  });
}
export { json, err };
