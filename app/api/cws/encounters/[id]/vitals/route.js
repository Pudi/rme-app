import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
import { vitalContext } from '@/lib/uvs';
/* GET: konteks UVS-EWS (instrumen eligible, rule aktif, alert aktif) untuk form TTV dinamis */
export const GET = wlRoute(async (req, { user, params }) => json(await vitalContext(user, params.id)), [M.cppt, M.worklist]);
export const POST = wlRoute(async (req, { user, params, offlineQueuedAt }) => json(await C.addVital(user, params.id, await body(req), { queuedAt: offlineQueuedAt })), [M.cppt]);
