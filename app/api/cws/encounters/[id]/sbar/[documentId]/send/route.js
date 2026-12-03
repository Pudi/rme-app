import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { sendSbar } from '@/lib/cws-sbar';
export const POST = wlRoute(async (req, { user, params }) => json(await sendSbar(user, params.id, params.documentId)), [MENU.cppt]);
