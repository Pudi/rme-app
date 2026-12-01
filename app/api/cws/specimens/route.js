import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async () => json(await C.specimenTypes()), [M.worklist, M.catalog, ...C.PM_MENUS]);
export const POST = wlRoute(async req => json(await C.saveSpecimen(await body(req))), [M.catalog]);
