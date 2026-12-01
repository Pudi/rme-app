import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { can }) => { const s = new URL(req.url).searchParams;
  return json(await C.catalog({ category: s.get('category') || '', q: s.get('q') || '', all: !!s.get('all') && can(M.catalog, 'read') })); }, [M.worklist, M.catalog, M.lab, M.rad, M.other]);
export const POST = wlRoute(async (req, { user }) => json(await C.saveService(user, await body(req))), [M.catalog]);
