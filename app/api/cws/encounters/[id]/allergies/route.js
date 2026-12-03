import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* POST { category, substance, reaction, severity }: catat alergi pasien (atau 'nka' = tidak ada alergi) */
export const POST = wlRoute(async (req, { user, params }) => json(await C.addAllergy(user, params.id, await body(req))), [M.cppt]);
