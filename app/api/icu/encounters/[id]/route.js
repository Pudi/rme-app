import { wlRoute, json } from '@/lib/wl-http';
import { journey, act, MENU_ICU } from '@/lib/icu';

/* Tab EHR "Observasi Intensif". Baca: tim/unit perawatan (otorisasi episode) atau petugas Monitor Intensif (lintas ruangan).
   Tulis: hak svc.icu.monitor.chart; validasi & TTD dokter: svc.icu.monitor.validate (golongan dokter). */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params, can }) => {
  const date = new URL(req.url).searchParams.get('date');
  return json(await journey(user, params.id, { date, crossUnit: can(MENU_ICU.monitor), canWrite: can(MENU_ICU.chart, 'write'), canValidate: can(MENU_ICU.validate, 'write') }));
}, ['svc.rekam_medis.worklist', MENU_ICU.monitor, MENU_ICU.chart]);
export const POST = wlRoute(async (req, { user, params, can }) => json(await act(user, params.id, await body(req), { canValidate: can(MENU_ICU.validate, 'write') })),
  [MENU_ICU.chart], 'write');
