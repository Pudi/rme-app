import { wlRoute, json, MENU } from '@/lib/wl-http';
import { encounterDetail } from '@/lib/worklist';

/* GET detail episode: otorisasi unit ∪ care team ∪ Break Glass; setiap akses diaudit */
export const GET = wlRoute(async (req, { user, params, can, prefetch }) => json({ ...(await encounterDetail(user, params.id, { prefetch })),
  can: { status: can(MENU.status, 'write'), assign: can(MENU.assign, 'write') } }), [MENU.worklist, MENU.breakglass]);
