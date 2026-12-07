import { wlRoute, json } from '@/lib/wl-http';
import { monitor } from '@/lib/uvs';

/* Monitor EWS unit: pasien terpantau (TTV terakhir dari repositori tunggal), alert aktif, KPI */
export const GET = wlRoute(async (req, { user }) => {
  const sp = new URL(req.url).searchParams;
  return json(await monitor(user, { unit: sp.get('unit') || '', instrument: sp.get('instrument') || '', level: sp.get('level') || '' }));
}, ['svc.ews.monitor']);
