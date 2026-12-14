import { wlRoute, json } from '@/lib/wl-http';
import * as D from '@/lib/mdc';
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
/* Master konektivitas alat medis: daftar unit alat + status koneksi */
export const GET = wlRoute(async req => json(await D.listConnections(sp(req))), [D.MENU_MDC]);
