import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as D from '@/lib/cws-dx';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Salin diagnosa/tindakan kunjungan sebelumnya: { ids: [id baris riwayat], confirm_edit?, edit_reason? } → { added, skipped, confirm } */
export const POST = wlRoute(async (req, { user, params }) => json(await D.copyDx(user, params.id, await body(req))), [M.cppt]);
