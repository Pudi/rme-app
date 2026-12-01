import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { can }) => {
  const s = new URL(req.url).searchParams;
  return json(s.get('master') && can(M.formulary, 'read') ? await C.listDrugs({ q: s.get('q') || '' }) : await C.searchDrugs(s.get('q') || '', { all: !!s.get('all') }));
}, [M.worklist, M.formulary, M.farmasi]);
export const POST = wlRoute(async (req, { user }) => json(await C.saveDrug(user, await body(req))), [M.formulary]);
