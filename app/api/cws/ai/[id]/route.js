import { wlRoute, json } from '@/lib/wl-http';
import { assist, aiFeedback } from '@/lib/cws-ai';
import { MENU as M } from '@/lib/cws';
export const POST = wlRoute(async (req, { user, params }) => json(await aiFeedback(user, params.id, (await req.json()).accepted)), [M.cppt]);
