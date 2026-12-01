import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user }) => json(await C.listTemplates(user, new URL(req.url).searchParams.get('kind'))), [M.order]);
export const POST = wlRoute(async (req, { user }) => json(await C.saveTemplate(user, await body(req))), [M.order]);
