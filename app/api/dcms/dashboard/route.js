import { wlRoute, json } from '@/lib/wl-http';
import * as dc from '@/lib/dcms';

export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  if (s.has('episodes')) return json({ rows: await dc.episodes(s.get('episodes')) });
  return json(await dc.dashboard({ domain: s.get('domain') || '', status: s.get('status') || '', q: s.get('q') || '', from: s.get('from') || '', to: s.get('to') || '', page: s.get('page') || 1 }));
}, [dc.MENU.dashboard], 'read');
