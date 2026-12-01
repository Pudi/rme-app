import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params }) => json(await C.ackCritical(user, params.id)), [M.cppt, M.order, M.discharge]);
