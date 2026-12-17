import { wlRoute, json } from '@/lib/wl-http';
import { codingAction, MENU_UC } from '@/lib/ucod';

/* Koder: action = rerun (jalankan ulang engine) | confirm (konfirmasi hasil) | override (ganti kode, alasan wajib) */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params, can }) => json(await codingAction(user, can, params.id, await body(req))), [MENU_UC.coder], 'write');
