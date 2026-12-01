import { wlRoute, json, err } from '@/lib/wl-http';
import * as D from '@/lib/mdi';
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => { const s = sp(req); if (s.path) return json(await D.regionPath(s.path)); if (s.stats) return json({ stats: await D.regionStats(), status: D.integrationStatus() }); return json(await D.regions(s)); }, [D.MENU.wilayah, D.MENU.msi]);
export const POST = wlRoute(async (req, { user }) => { const b = await body(req); if (b.action === 'sync') return json(await D.syncRegionChildren(user, b.parent || '')); return json(await D.importRegions(user, b)); }, [D.MENU.wilayah]);
