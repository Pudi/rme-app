import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json(await C.resultTrend(user, params.id, new URL(req.url).searchParams.get('code'))), [M.worklist, M.breakglass]);
