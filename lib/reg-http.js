import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { RegError } from './registration';

export const REG_MENUS = ['svc.pendaftaran.loket', 'svc.pendaftaran.igd', 'svc.pendaftaran.mandiri', 'svc.pendaftaran.antrean', 'svc.pendaftaran.pasien', 'svc.pendaftaran.merge', 'svc.pendaftaran.integrasi'];
export const STAFF_MENUS = ['svc.pendaftaran.loket', 'svc.pendaftaran.igd', 'svc.pendaftaran.pasien', 'svc.pendaftaran.merge'];

/* Route modul pendaftaran: wajib login + hak salah satu menu (read/write). RegError → respons terstruktur. */
export function regRoute(handler, menus = REG_MENUS, action = null) {
  return authed(async (req, ctx) => {
    const act = action || (['GET', 'HEAD'].includes(req.method) ? 'read' : 'write');
    const access = await getAccess(ctx.user, reqCtx(req));
    const allowed = menus.filter(m => can(access, m, act));
    if (!allowed.length) return err(act === 'write' ? 'Anda hanya memiliki akses baca untuk fitur ini.' : 'Tidak memiliki hak akses ke fitur ini.', 403, { code: 'ACC-403', action: act });
    try { return await handler(req, { ...ctx, access, allowed, can: (m, a = 'read') => can(access, m, a) }); }
    catch (e) {
      if (e instanceof RegError) return err(e.message, e.status, e.extra);
      throw e;
    }
  });
}
export { json, err };
