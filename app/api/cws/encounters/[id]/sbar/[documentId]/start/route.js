import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { startSbar } from '@/lib/cws-sbar';
export const POST = wlRoute(async (req, { user, params }) => json(await startSbar(user, params.id, params.documentId)), [MENU.cppt]);
