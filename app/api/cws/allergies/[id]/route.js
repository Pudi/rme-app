import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* PATCH { status: 'inactive' | 'entered-in-error', reason }: nonaktifkan alergi (tidak dihapus) */
export const PATCH = wlRoute(async (req, { user, params }) => json(await C.endAllergy(user, params.id, await body(req))), [M.cppt]);
