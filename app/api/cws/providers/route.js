import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { providers } from '@/lib/worklist';

export const GET = wlRoute(async (req) => {
  const search = new URL(req.url).searchParams.get('q') || '';
  const items = await providers(search, 'ppa');
  return json({ items });
}, [MENU.worklist]);
