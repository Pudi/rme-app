import { wlRoute, json } from '@/lib/wl-http';
import * as CP from '@/lib/cp';
import { MENU as M } from '@/lib/cws';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params }) => json(await CP.instanceAction(user, params.id, await body(req))), [M.cppt]);
