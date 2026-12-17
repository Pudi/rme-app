import { bilRoute, json } from '@/lib/bil-http';
import { patientList, priceBasis, MENU } from '@/lib/bil';

export const GET = bilRoute(async (req, { can }) => {
  const sp = new URL(req.url).searchParams, g = k => sp.get(k) || '';
  const [list, basis] = await Promise.all([patientList({ q: g('q'), status: g('status') || 'active', type: g('type'), payer: g('payer'), page: Number(g('page')) || 1, limit: Number(g('limit')) || 15 }), priceBasis()]);
  return json({ ...list, price_basis: basis, can: { write: can(MENU.kasir, 'write') } });
}, ['svc.kasir.biaya']);
