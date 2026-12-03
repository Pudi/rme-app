import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* POST: simpan pengkajian (draft/final). Skor dihitung server. */
export const POST = wlRoute(async (req, { user, params }) => json(await C.saveAssessment(user, params.id, await body(req))), [M.cppt]);
