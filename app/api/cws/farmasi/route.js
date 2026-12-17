import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import { annotateQueue } from '@/lib/inv-depo';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user }) => {
  const s = new URL(req.url).searchParams;
  if (s.get('summary')) return json(await C.pharmacySummary());
  const rows = await C.pharmacyQueue({ status: s.get('status') || 'ordered', q: s.get('q') || '', origin: s.get('origin') || '' });
  return json(await annotateQueue(rows, user, s.get('depo') || '').catch(() => rows)); // depo tujuan tiap resep (aturan depo); gagal → antrean tetap tampil
}, [M.farmasi, ...Object.values(C.TRES_MENU)]);
