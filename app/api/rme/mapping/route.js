import { wlRoute, json, MENU } from '@/lib/wl-http';
import { mappingList, addMembership } from '@/lib/worklist';

export const GET = wlRoute(async () => json(await mappingList()), [MENU.mapping]);
export const POST = wlRoute(async (req, { user }) => json(await addMembership(user, await req.json())), [MENU.mapping]);
