import { mppRoute, json } from '@/lib/mpp-http';
import { census } from '@/lib/mpp';

export const GET = mppRoute(async (req, { user, access }) => {
  const sp = new URL(req.url).searchParams;
  const g = k => sp.get(k) || '';
  return json(await census(user, access, { q: g('q'), ward: g('ward'), building: g('building'), payer: g('payer'), status: g('status'), los: g('los'),
    mine: sp.get('mine') === '1', page: Number(g('page')) || 1, limit: Number(g('limit')) || 15, sort: g('sort') || 'variance' }));
}, ['svc.mpp.census']);
