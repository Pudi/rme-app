import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdi';
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => json(await D.facilities(sp(req))), [D.MENU.msi]);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req); if (b.action === 'import') return json(await D.importFacilities(user, b)); return json(await D.saveFacility(user, b)); }, [D.MENU.msi]);
