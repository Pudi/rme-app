import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as D from '@/lib/cws-dx';
const M = C.MENU;
/* Diagnosa & tindakan yang paling sering dicatat oleh pengguna yang sedang login */
export const GET = wlRoute(async (req, { user }) => json(await D.frequentDx(user, new URL(req.url).searchParams.get('limit'))), [M.worklist]);
