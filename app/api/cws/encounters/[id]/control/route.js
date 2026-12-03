import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as S from '@/lib/cws-soap';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json(await S.controlLetters(user, params.id)), [M.worklist]);
export const POST = wlRoute(async (req, { user, params }) => json(await S.scheduleControl(user, params.id, await body(req))), [M.cppt]);
