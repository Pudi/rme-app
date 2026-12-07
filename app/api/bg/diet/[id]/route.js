import { wlRoute, json, err } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import * as B from '@/lib/bg';

const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Verifikasi/henti order diet & catat distribusi/asupan — dari Instalasi Gizi atau EHR */
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await body(req);
  const gizi = can(B.MENU_BG.gizi, 'write');
  if (!gizi && !can(MENU.cppt, 'write') && !can(MENU.order, 'write')) return err('Anda tidak memiliki kewenangan untuk aksi ini.', 403);
  return json(await B.dietAction(user, params.id, b, { fromGizi: gizi && b.from === 'gizi' }));
}, [B.MENU_BG.gizi, MENU.cppt, MENU.order]);
