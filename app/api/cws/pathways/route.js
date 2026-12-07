import { wlRoute, json } from '@/lib/wl-http';
import * as CP from '@/lib/cp';
import { MENU as M } from '@/lib/cws';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await CP.listTemplates({ status: new URL(req.url).searchParams.get('status') || '' })), [M.cp, M.worklist]);
export const POST = wlRoute(async (req, { user }) => json(await CP.saveTemplate(user, await body(req))), [M.cp]);
