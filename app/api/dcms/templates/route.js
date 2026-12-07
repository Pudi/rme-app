import { wlRoute, json } from '@/lib/wl-http';
import { body } from '@/lib/http';
import * as dc from '@/lib/dcms';

export const GET = wlRoute(async () => json(await dc.templateAdmin()), [dc.MENU.template], 'read');
export const POST = wlRoute(async (req, { user }) => json(await dc.templateAction(user, await body(req))), [dc.MENU.template], 'write');
