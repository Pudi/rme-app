import { wlRoute, json } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as dc from '@/lib/dcms';

/* Review pascakejadian pengecualian gawat darurat + jejak audit consent */
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  if (s.get('view') === 'events') return json({ rows: await dc.events({ consentId: s.get('consent') || '', type: s.get('type') || '', page: s.get('page') || 1 }) });
  return json({ rows: await dc.exceptionsList({ status: s.get('status') || 'PENDING' }) });
}, [dc.MENU.review], 'read');

export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  return json(await dc.reviewException(user, b.exception_id, b));
}, [dc.MENU.review], 'write');
