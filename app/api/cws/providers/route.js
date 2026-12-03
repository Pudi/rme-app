import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
export const GET = wlRoute(async (req) => {
  const search = req.nextUrl.searchParams.get('q') || '';
  const items = await C.providers(search, 'ppa');
  return json({ items });
}, [C.MENU.worklist]);
