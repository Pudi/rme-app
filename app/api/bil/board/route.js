import { bilRoute, json } from '@/lib/bil-http';
import { mppBoard } from '@/lib/bil';

/* Dashboard biaya riil MPP (pasien rawat inap aktif & pulang) — hanya membaca */
export const GET = bilRoute(async (req, { user, access }) => {
  const sp = new URL(req.url).searchParams, g = k => sp.get(k) || '';
  return json(await mppBoard(user, access, { status: g('status') || 'active', from: g('from'), to: g('to'), ward: g('ward'), building: g('building'), payer: g('payer'), q: g('q'), sort: g('sort') || 'cost', page: Number(g('page')) || 1, limit: Number(g('limit')) || 15 }));
}, ['svc.mpp.cost']);
