import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user }) => json(await C.importServices(user, await body(req))), [M.catalog]);
