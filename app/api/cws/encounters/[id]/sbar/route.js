import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import * as S from '@/lib/cws-sbar';
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json({ items: await S.listSbar(user, params.id) }), [MENU.cppt]);
export const POST = wlRoute(async (req, { user, params }) => json(await S.saveSbarDraft(user, params.id, await body(req))), [MENU.cppt]);
