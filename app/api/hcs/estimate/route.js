import { wlRoute, json } from '@/lib/wl-http';
import * as H from '@/lib/hcs';
import { MENU_LAYANAN, MENU_TINDAKAN, MENU_TARIF } from '@/scripts/hcs-const.mjs';

/* Estimasi biaya untuk informasi pasien (STARKES bab HPK): cari item (GET ?q=) & hitung (POST). Hanya membaca tarif — dibuka juga untuk Loket Admisi. */
const M = [MENU_TARIF, MENU_TINDAKAN, MENU_LAYANAN, 'svc.pendaftaran.loket'];
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json(await H.searchItems({ q: new URL(req.url).searchParams.get('q') || '' })), M);
export const POST = wlRoute(async req => json(await H.resolveTariffs(await body(req))), M, 'read');
