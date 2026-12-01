import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => { const s = new URL(req.url).searchParams; return json(await C.pharmacyQueue({ status: s.get('status') || 'ordered', q: s.get('q') || '' })); }, [M.farmasi]);
