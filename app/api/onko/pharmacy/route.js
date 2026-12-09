import { wlRoute, json } from '@/lib/wl-http';
import { compoundingQueue, compoundingDetail, regimenList, pharmacyChemoAction } from '@/lib/onko';

/* Farmasi › Sitostatika: antrean order dispensing, detail racikan, master regimen & aturan */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user }) => {
  const s = new URL(req.url).searchParams;
  if (s.get('view') === 'regimen') return json(await regimenList());
  if (s.get('session')) return json(await compoundingDetail(user, s.get('session')));
  return json(await compoundingQueue());
}, ['svc.resep']);
export const POST = wlRoute(async (req, { user }) => json(await pharmacyChemoAction(user, await body(req))), ['svc.resep']);
