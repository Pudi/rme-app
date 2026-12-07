import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
// Cek ATC/DDD saat menyusun resep (tidak menyimpan apa pun) — aksi baca
export const POST = wlRoute(async (req, { user, params }) => json(await C.checkRx(user, params.id, await body(req))), [M.order], 'read');
