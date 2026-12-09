import { wlRoute, json } from '@/lib/wl-http';
import { medProfile, encounterAction } from '@/lib/imms';

/* IMMS per episode (Patient Medication 360). Hak menu: worklist/CPPT/farmasi; otorisasi episode & kewenangan peran di lapisan layanan. */
const MENUS = ['svc.rekam_medis.worklist', 'svc.rekam_medis.worklist.cppt', 'svc.resep'];
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json(await medProfile(user, params.id)), MENUS);
export const POST = wlRoute(async (req, { user, params }) => json(await encounterAction(user, params.id, await body(req))), ['svc.rekam_medis.worklist.cppt', 'svc.resep']);
