import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
// Hak per tahap TRES (telaah/racik/etiket/serah) diperiksa di lapisan layanan lewat opts.perm
export const POST = wlRoute(async (req, { user, params, can }) => json(await C.pharmacyAction(user, params.id, await body(req), { perm: m => can(m, 'write') })),
  [M.farmasi, ...Object.values(C.TRES_MENU)]);
