import { wlRoute, json, MENU } from '@/lib/wl-http';
import { breakGlassSearch } from '@/lib/worklist';

export const GET = wlRoute(async (req, { user }) => json(await breakGlassSearch(user, new URL(req.url).searchParams.get('q'))), [MENU.breakglass], 'write');
