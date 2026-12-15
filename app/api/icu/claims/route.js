import { authed, json } from '@/lib/http';
import { claims, MENU_ICU } from '@/lib/icu';

/* Rekap klaim ICU & ventilator (casemix): LOS intensif, jam ventilator, usulan kode & kelengkapan dokumentasi */
export const GET = authed(async req => {
  const s = new URL(req.url).searchParams;
  return json(await claims({ from: s.get('from'), to: s.get('to'), unit: s.get('unit') || '' }));
}, MENU_ICU.claim);
