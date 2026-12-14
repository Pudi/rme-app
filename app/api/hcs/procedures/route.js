import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TINDAKAN, MENU_TARIF, MENU_LAYANAN } from '@/scripts/hcs-const.mjs';

const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => json(await H.listProcedures(sp(req))), [MENU_TINDAKAN, MENU_TARIF, MENU_LAYANAN]);
export const POST = wlRoute(async (req, { user }) => json(await H.saveProcedure(user, await body(req))), [MENU_TINDAKAN]);
