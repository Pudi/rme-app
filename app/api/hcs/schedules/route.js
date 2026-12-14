import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TARIF } from '@/scripts/hcs-const.mjs';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async () => json(await H.listSchedules()), [MENU_TARIF]);
export const POST = wlRoute(async (req, { user }) => json(await H.saveSchedule(user, await body(req))), [MENU_TARIF]);
