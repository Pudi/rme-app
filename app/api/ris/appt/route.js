import { wlRoute, json } from '@/lib/wl-http';
import * as R from '@/lib/ris';

const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Buat jadwal/antrian untuk order radiologi (atomik; konflik slot → 409 RIS-CONFLICT) */
export const POST = wlRoute(async (req, { user }) => json(await R.book(user, await body(req))), [R.MENU.rad]);
