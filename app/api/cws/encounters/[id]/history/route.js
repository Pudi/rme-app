import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as S from '@/lib/cws-soap';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Riwayat lintas kunjungan untuk SOAP: SOAP terakhir, CPPT, diagnosa & diagnosa keperawatan terdahulu */
export const GET = wlRoute(async (req, { user, params }) => json(await S.history(user, params.id)), [M.worklist]);
