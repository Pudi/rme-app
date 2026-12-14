import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_LAYANAN, MENU_TINDAKAN, MENU_TARIF } from '@/scripts/hcs-const.mjs';

const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => { const p = sp(req); return json(p.refs ? await H.serviceRefs() : await H.listServices(p)); }, [MENU_LAYANAN, MENU_TINDAKAN, MENU_TARIF]);
export const POST = wlRoute(async (req, { user }) => json(await H.saveService(user, await body(req))), [MENU_LAYANAN]);
