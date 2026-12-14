import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  if (s.get('summary')) return json(await C.pharmacySummary());
  return json(await C.pharmacyQueue({ status: s.get('status') || 'ordered', q: s.get('q') || '', origin: s.get('origin') || '' }));
}, [M.farmasi, ...Object.values(C.TRES_MENU)]);
