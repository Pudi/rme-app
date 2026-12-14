import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_LAYANAN, MENU_TINDAKAN, MENU_TARIF } from '@/scripts/hcs-const.mjs';

export const GET = wlRoute(async () => json(await H.summary()), [MENU_LAYANAN, MENU_TINDAKAN, MENU_TARIF]);
