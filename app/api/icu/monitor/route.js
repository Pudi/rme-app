import { authed, json } from '@/lib/http';
import { monitor, MENU_ICU } from '@/lib/icu';

/* Monitor pasien intensif lintas unit (ICU/ICCU/PICU/NICU/HCU) */
export const GET = authed(async req => json(await monitor({ unit: new URL(req.url).searchParams.get('unit') || '' })), MENU_ICU.monitor);
