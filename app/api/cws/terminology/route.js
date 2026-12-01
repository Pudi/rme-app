import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => { const s = new URL(req.url).searchParams; return json(await C.lookupTerm(s.get('system'), s.get('q'))); }, [M.catalog, M.worklist]);
