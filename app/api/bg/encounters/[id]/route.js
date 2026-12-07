import { wlRoute, json, err } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import * as B from '@/lib/bg';

const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Data darah & diet satu episode (EHR) + konteks pengisian order (prefill dari data yang sudah ada) */
export const GET = wlRoute(async (req, { user, params }) => {
  const k = new URL(req.url).searchParams.get('ctx');
  if (k === 'blood' || k === 'diet') return json(await B.context(user, params.id, k));
  return json(await B.encounterData(user, params.id));
}, [MENU.worklist, MENU.cppt, MENU.order]);
/* Buat permintaan darah / order diet (peran diperiksa di layanan: dokter; diet juga ahli gizi) */
export const POST = wlRoute(async (req, { user, params }) => {
  const b = await body(req);
  if (b.kind === 'blood') return json(await B.createBlood(user, params.id, b));
  if (b.kind === 'diet') return json(await B.createDiet(user, params.id, b));
  return err('Jenis order tidak dikenal.', 400);
}, [MENU.order, MENU.cppt]);
