import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params }) => json(await C.getPathway(params.id)), [M.cp, M.worklist]);
export const POST = wlRoute(async (req, { user, params }) => json(await C.pathwayAction(user, params.id, (await body(req)).action)), [M.cp]);
