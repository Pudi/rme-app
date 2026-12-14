import { wlRoute, json, err } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_TARIF } from '@/scripts/hcs-const.mjs';

export const GET = wlRoute(async (req, { params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return err('Daftar tarif tidak ditemukan.', 404);
  return json(await H.scheduleLog(params.id));
}, [MENU_TARIF]);
