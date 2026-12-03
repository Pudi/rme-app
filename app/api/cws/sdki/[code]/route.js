import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as S from '@/lib/cws-soap';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Rencana dari mapping terbit: SLKI (luaran + indikator) & SIKI (intervensi + aktivitas) */
export const GET = wlRoute(async (req, { params }) => {
  try { return json(await S.sdkiPlan(params.code)); } catch (e) { return json({ error: e.message }, e.status || 404); }
}, [M.worklist]);
