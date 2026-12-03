import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { acknowledgeSbar } from '@/lib/cws-sbar';
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params }) => json(await acknowledgeSbar(user, params.id, params.documentId, (await body(req)).response)), [MENU.cppt]);
