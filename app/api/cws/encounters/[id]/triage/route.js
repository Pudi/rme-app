import { wlRoute, json } from '@/lib/wl-http';
import { MENU as M } from '@/lib/cws';
import { getTriage, saveTriage } from '@/lib/triage-server';
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Triase & Retriage IGD (v0.87.0): GET riwayat + aturan aktif, POST triase awal / retriage / verifikasi dokter */
export const GET = wlRoute(async (req, { user, params }) => json(await getTriage(user, params.id)), [M.worklist, M.breakglass]);
export const POST = wlRoute(async (req, { user, params }) => json(await saveTriage(user, params.id, await body(req))), [M.cppt]);
