import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await C.searchIcd(new URL(req.url).searchParams.get('q'))), [M.worklist, M.cp, 'svc.ibs.jadwal', 'svc.ibs.jadwal.request']);
