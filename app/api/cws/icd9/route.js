import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as S from '@/lib/cws-soap';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await S.searchIcd9(new URL(req.url).searchParams.get('q'))), [M.worklist, 'svc.ibs.jadwal', 'svc.ibs.jadwal.request']);
