import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TINDAKAN } from '@/scripts/hcs-const.mjs';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user }) => json(await H.importProcedures(user, (await body(req)).rows)), [MENU_TINDAKAN]);
