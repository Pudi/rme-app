import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const DELETE = wlRoute(async (req, { user, params }) => json(await C.removeDiagnosis(user, params.id, (await body(req)).reason)), [M.cppt]);
