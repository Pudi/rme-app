import { wlRoute, json } from '@/lib/wl-http';
import * as CP from '@/lib/cp';
import { MENU as M } from '@/lib/cws';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params }) => json(await CP.getTemplate(params.id)), [M.cp, M.worklist]);
export const POST = wlRoute(async (req, { user, params }) => json(await CP.templateAction(user, params.id, await body(req))), [M.cp]);
