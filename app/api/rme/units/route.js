import { wlRoute, json, MENU } from '@/lib/wl-http';
import { unitCards, myBreakGlass } from '@/lib/worklist';

/* GET: kartu unit sesuai mapping pengguna + ringkasan status (FR-002/003) */
export const GET = wlRoute(async (req, { user, can }) => {
  const [d, bg] = await Promise.all([unitCards(user), myBreakGlass(user)]);
  return json({ ...d, breakGlass: bg, can: { breakglass: can(MENU.breakglass, 'write'), review: can(MENU.review), mapping: can(MENU.mapping) } });
}, [MENU.layanan, MENU.worklist]);
