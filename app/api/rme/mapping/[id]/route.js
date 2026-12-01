import { wlRoute, json, MENU } from '@/lib/wl-http';
import { endMembership } from '@/lib/worklist';

export const DELETE = wlRoute(async (req, { user, params }) => json(await endMembership(user, params.id)), [MENU.mapping]);
