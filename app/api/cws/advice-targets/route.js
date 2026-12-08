import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
const M = C.MENU;
export const GET = wlRoute(async () => json(await C.adviceTargets()), [M.cppt]);
