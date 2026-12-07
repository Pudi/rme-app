import { wlRoute, json, err } from '@/lib/wl-http';
import { analytics } from '@/lib/uvs';

const D = /^\d{4}-\d{2}-\d{2}$/;
export const GET = wlRoute(async (req, { user }) => {
  const sp = new URL(req.url).searchParams;
  const from = sp.get('from'), to = sp.get('to');
  if (!D.test(from || '') || !D.test(to || '') || from > to) return err('Periode tidak valid.', 400);
  return json(await analytics(user, { from, to }));
}, ['svc.ews.analytics']);
