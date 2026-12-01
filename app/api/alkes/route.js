import { wlRoute, json, err } from '@/lib/wl-http';
import * as A from '@/lib/alkes';
const M = [A.MENU_ALKES];
const body = async req => { try { return await req.json(); } catch { return {}; } };
const sp = req => Object.fromEntries(new URL(req.url).searchParams);
export const GET = wlRoute(async req => json(await A.listDevices(sp(req))), M);
export const POST = wlRoute(async (req, { user }) => json(await A.saveDevice(user, await body(req))), M);
