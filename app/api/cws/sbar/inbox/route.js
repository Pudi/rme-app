import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { listSbarInbox } from '@/lib/cws-sbar';

export const GET = wlRoute(async (req, { user }) => json({ items: await listSbarInbox(user) }), [MENU.cppt]);
