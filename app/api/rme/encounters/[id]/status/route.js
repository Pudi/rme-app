import { wlRoute, json, MENU } from '@/lib/wl-http';
import { setStatus, finishCheck } from '@/lib/worklist';

export const GET = wlRoute(async (req, { user, params }) => json(await finishCheck(user, params.id)), [MENU.status, MENU.worklist]);
export const POST = wlRoute(async (req, { user, params }) => json(await setStatus(user, params.id, await req.json())), [MENU.status]);
