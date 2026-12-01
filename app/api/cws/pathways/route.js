import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await C.listPathways({ status: new URL(req.url).searchParams.get('status') || '' })), [M.cp, M.worklist]);
export const POST = wlRoute(async (req, { user }) => json(await C.savePathway(user, await body(req))), [M.cp]);
