import { wlRoute, json } from '@/lib/wl-http';
import * as R from '@/lib/ris';

/* Papan jadwal & antrian radiologi per tanggal (WIB): modalitas, jadwal, belum dijadwalkan, menunggu ekspertise */
export const GET = wlRoute(async req => json(await R.board(new URL(req.url).searchParams.get('date'))), [R.MENU.rad]);
