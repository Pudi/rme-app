import { wlRoute, json } from '@/lib/wl-http';
import { patients } from '@/lib/ppi';

export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  return json({ rows: await patients({ type: s.get('type') || '', status: s.get('status') || 'ACTIVE', search: s.get('q') || '', unit: s.get('unit') || '', attention: s.get('attention') === '1' }) });
}, ['svc.ppi.patients', 'svc.ppi.dashboard']);
