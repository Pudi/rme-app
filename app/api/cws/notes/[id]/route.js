import { wlRoute, json, err } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await body(req);
  if (b.action === 'amend') return json(await C.amendNote(user, params.id, b));
  if (b.action === 'verify') return json(await C.verifyNote(user, params.id)); // validasi opsional oleh dokter/PPA lain (bukan penulis)
  if (b.action === 'delete') return json(await C.deleteDraft(user, params.id));
  return err('Aksi tidak dikenal.');
}, [M.cppt]);
