import 'server-only';
import { authed, json, err } from './http';
import { can, getAccess, reqCtx } from './access';
import { SakError, SAK_MENUS, scopeOf } from './sak';

/* Route Evaluasi SAK: login + hak salah satu menu SAK; lingkup unit & identitas pasien ditentukan scopeOf (BR-016). */
export function sakRoute(handler) {
  return authed(async (req, ctx) => {
    const access = await getAccess(ctx.user, reqCtx(req));
    const c = (m, a = 'read') => can(access, m, a);
    if (!SAK_MENUS.some(m => c(m))) return err('Tidak memiliki hak akses ke Evaluasi SAK.', 403, { code: 'ACC-403' });
    const sc = await scopeOf(ctx.user, c);
    try { return await handler(req, { ...ctx, access, can: c, sc }); }
    catch (e) {
      if (e instanceof SakError) return err(e.message, e.status, e.extra);
      if (e?.code === '22P02') return err('Data tidak ditemukan (ID tidak valid).', 404, { code: 'SAK-ID' });
      throw e;
    }
  });
}
export const deny = (msg = 'Anda tidak memiliki kewenangan untuk aksi ini.') => err(msg, 403, { code: 'ACC-403' });
export { json, err };
