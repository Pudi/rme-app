import { wlRoute, json } from '@/lib/wl-http';
import * as D from '@/lib/mdc';
/* Pesan mentah (audit integrasi) — hanya pengelola master alat */
export const GET = wlRoute(async (req, { params }) => json(await D.rawMessage(params.id)), [D.MENU_MDC]);
