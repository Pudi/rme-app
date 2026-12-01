import { wlRoute, json, MENU } from '@/lib/wl-http';
import { setStatus } from '@/lib/worklist';

export const POST = wlRoute(async (req, { user, params }) => json(await setStatus(user, params.id, await req.json())), [MENU.status]);
