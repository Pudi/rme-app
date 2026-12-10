import { wlRoute, json } from '@/lib/wl-http';
import { candidates } from '@/lib/ppi';

export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  return json({ rows: await candidates({ status: s.get('status') || 'OPEN', type: s.get('type') || '' }) });
}, ['svc.ppi.validation', 'svc.ppi.action']);
