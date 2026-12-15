import { wlRoute, json } from '@/lib/wl-http';
import * as R from '@/lib/ris';

/* Kelompok pemeriksaan per jenis modalitas untuk penjadwalan sebuah order radiologi */
export const GET = wlRoute(async (req, { params }) => json(await R.orderInfo(params.id)), [R.MENU.rad]);
