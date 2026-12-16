import { wlRoute, json, err } from '@/lib/wl-http';
import * as A from '@/lib/alkes';
const M = [A.MENU_ALKES];
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => { const s = sp(req); if (s.meta) return json({ stats: await A.unitStats(), units: await A.unitOptions() }); if (s.spaces) return json(await A.spaceOptions()); return json(await A.listUnits(s)); }, M);
export const POST = wlRoute(async (req, { user }) => json(await A.saveUnit(user, await body(req))), M);
