import { wlRoute, json } from '@/lib/wl-http';
import { chemoView, chemoAction } from '@/lib/onko';

/* Kemoterapi per pasien (Protokol & Jadwal Terapi). Hak menu worklist/CPPT/farmasi; kewenangan DPJP/perawat dicek di lapisan layanan. */
const MENUS = ['svc.rekam_medis.worklist', 'svc.rekam_medis.worklist.cppt', 'svc.resep'];
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json(await chemoView(user, params.id)), MENUS);
export const POST = wlRoute(async (req, { user, params }) => json(await chemoAction(user, params.id, await body(req))), ['svc.rekam_medis.worklist.cppt', 'svc.resep']);
