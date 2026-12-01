import 'server-only';
import { authed, json, err, clientIp } from './http';
import { can, getAccess, reqCtx } from './access';
import { WlError, MENU } from './worklist';

/* Route Patient Worklist: login + hak salah satu menu. Otorisasi episode dilakukan lagi di lapisan layanan. */
export function wlRoute(handler, menus = [MENU.worklist], action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!menus.some(m => c(m, act))) return err(act === 'write' ? 'Anda tidak memiliki kewenangan untuk aksi ini.' : 'Tidak memiliki hak akses.', 403, { code: 'ACC-403' });
    try { return await handler(req, { ...ctx, can: c, ip: clientIp(req) }); }
    catch (e) { if (e instanceof WlError) return err(e.message, e.status, e.extra); throw e; }
  });
}
export { json, err, MENU };
