import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { MppError } from './mpp';

export const MPP_MENUS = ['svc.mpp.dashboard', 'svc.mpp.census', 'svc.mpp.tasks', 'svc.mpp.report', 'svc.mpp.config', 'svc.mpp.census.case', 'svc.mpp.census.claim'];
/* Route MPP: login + hak salah satu menu (aksi otomatis dari method). Error domain → pesan untuk pengguna. */
export function mppRoute(handler, menus = MPP_MENUS, action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!menus.some(m => c(m, act))) return err(act === 'write' && menus.some(m => c(m)) ? 'Anda hanya memiliki akses baca untuk fitur MPP ini.' : 'Tidak memiliki hak akses ke fitur MPP ini.', 403, { code: 'ACC-403' });
    try { return await handler(req, { ...ctx, access, can: c }); }
    catch (e) { if (e instanceof MppError) return err(e.message, e.status, e.extra); throw e; }
  });
}
export const deny = (msg = 'Anda tidak memiliki kewenangan untuk aksi ini.') => err(msg, 403, { code: 'ACC-403' });
export { json, err };
