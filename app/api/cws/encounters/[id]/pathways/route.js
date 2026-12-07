import { wlRoute, json } from '@/lib/wl-http';
import * as CP from '@/lib/cp';
import { MENU as M } from '@/lib/cws';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { user, params }) => json(new URL(req.url).searchParams.get('candidates') ? await CP.candidates(user, params.id) : await CP.encounterCp(user, params.id)), [M.worklist]);
export const POST = wlRoute(async (req, { user, params }) => json(await CP.activate(user, params.id, await body(req))), [M.cppt]);
