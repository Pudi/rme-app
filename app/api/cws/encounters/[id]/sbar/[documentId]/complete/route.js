import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { completeSbar } from '@/lib/cws-sbar';
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params }) => json(await completeSbar(user, params.id, params.documentId, (await body(req)).outcome)), [MENU.cppt]);
