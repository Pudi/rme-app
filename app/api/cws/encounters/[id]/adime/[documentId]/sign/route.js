import { wlRoute, json } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import { signAdime } from '@/lib/cws-sbar';
export const POST = wlRoute(async (req, { user, params }) => json(await signAdime(user, params.id, params.documentId)), [MENU.cppt]);
