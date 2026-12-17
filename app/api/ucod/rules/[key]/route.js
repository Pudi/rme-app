import { wlRoute, json } from '@/lib/wl-http';
import { updateRule, deleteRule, MENU_UC } from '@/lib/ucod';

/* PATCH: aktif/nonaktif, catatan, isi aturan. DELETE: hanya aturan buatan admin (aturan bawaan cukup dinonaktifkan). */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const PATCH = wlRoute(async (req, { user, params }) => json(await updateRule(user, decodeURIComponent(params.key), await body(req))), [MENU_UC.rules], 'write');
export const DELETE = wlRoute(async (_req, { user, params }) => json(await deleteRule(user, decodeURIComponent(params.key))), [MENU_UC.rules], 'write');
