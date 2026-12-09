import { wlRoute, json } from '@/lib/wl-http';
import { workbench, distribution, dashboard, pharmacyAction } from '@/lib/imms';

/* IMMS sisi Instalasi Farmasi: workbench farmasi klinik, distribusi & retur, dashboard indikator */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  const view = s.get('view');
  if (view === 'dashboard') return json(await dashboard({ days: s.get('days') }));
  if (view === 'distribution') return json(await distribution());
  return json(await workbench());
}, ['svc.resep']);
export const POST = wlRoute(async (req, { user }) => json(await pharmacyAction(user, await body(req))), ['svc.resep']);
