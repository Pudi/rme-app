import { wlRoute, json, err } from '@/lib/wl-http';
import { MENU } from '@/lib/cws';
import * as B from '@/lib/bg';

const body = async req => { try { return await req.json(); } catch { return {}; } };
const BANK = ['receive', 'reject', 'crossmatch', 'issue', 'return'];
/* Aksi Bank Darah (TTD) atau aksi ruangan (sampel, monitoring transfusi, reaksi) */
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await body(req);
  if (BANK.includes(b.action)) {
    if (!can(B.MENU_BG.darah, 'write')) return err('Aksi ini hanya untuk petugas Bank Darah.', 403);
    return json(await B.bloodBankAction(user, params.id, b));
  }
  if (!can(MENU.cppt, 'write') && !can(MENU.order, 'write')) return err('Anda tidak memiliki kewenangan untuk aksi ini.', 403);
  return json(await B.wardBloodAction(user, params.id, b));
}, [B.MENU_BG.darah, MENU.cppt, MENU.order]);
