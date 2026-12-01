import { wlRoute, json, err } from '@/lib/wl-http';
import * as A from '@/lib/alkes';
const M = [A.MENU_ALKES];
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async (req, { params }) => json(await A.deviceHistory(params.id)), M);
export const POST = wlRoute(async (req, { user, params }) => { const b = await body(req); if (b.action === 'kfa_refresh') return json(await A.refreshFromKfa(user, params.id)); return err('Aksi tidak dikenal.'); }, M);
