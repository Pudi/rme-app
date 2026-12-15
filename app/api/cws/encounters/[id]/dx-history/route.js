import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as D from '@/lib/cws-dx';
const M = C.MENU;
/* Riwayat diagnosa & tindakan kunjungan sebelumnya (per kunjungan) untuk disalin ke kunjungan aktif */
export const GET = wlRoute(async (req, { user, params }) => json(await D.dxHistory(user, params.id)), [M.worklist]);
