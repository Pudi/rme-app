import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { WlError } from './worklist';

/* Route Biaya Pasien. menus (opsional): daftar menu yang boleh membuka rute; tanpa menus, otorisasi dilakukan per episode di lib/bil.js (authorize). */
export function bilRoute(handler, menus = null) {
  return authed(async (req, ctx) => {
    const act = ['GET', 'HEAD'].includes(req.method) ? 'read' : 'write';
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (menus && !menus.some(m => c(m, act))) return err(act === 'write' && menus.some(m => c(m)) ? 'Anda hanya memiliki akses baca untuk fitur ini.' : 'Tidak memiliki hak akses.', 403, { code: 'ACC-403' });
    try { return await handler(req, { ...ctx, access, can: c }); }
    catch (e) { if (e instanceof WlError) return err(e.message, e.status, e.extra); throw e; }
  });
}
export { json, err };
