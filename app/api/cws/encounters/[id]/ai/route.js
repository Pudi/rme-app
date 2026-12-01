import { wlRoute, json } from '@/lib/wl-http';
import { assist, aiFeedback } from '@/lib/cws-ai';
import { MENU as M } from '@/lib/cws';
export const POST = wlRoute(async (req, { user, params }) => json(await assist(user, params.id, (await req.json()).kind)), [M.cppt]);
