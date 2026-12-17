import { wlRoute, json } from '@/lib/wl-http';
import { listRules, createRule, MENU_UC } from '@/lib/ucod';

/* Master aturan engine UCoD: baca = hak baca; tambah aturan = hak tulis (Administrator) */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async () => json(await listRules()), [MENU_UC.rules]);
export const POST = wlRoute(async (req, { user }) => json(await createRule(user, await body(req))), [MENU_UC.rules], 'write');
