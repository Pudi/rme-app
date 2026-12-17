import { wlRoute, json } from '@/lib/wl-http';
import { getCase, saveDraft, MENU_UC } from '@/lib/ucod';

/* Sertifikat kematian satu episode: GET = konteks + draf/sertifikat + hasil engine; PUT = simpan draf (membuat bila belum ada).
   Baca: hak Sertifikat Kematian atau koder (lintas unit); otorisasi episode tetap diperiksa untuk non-koder. */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (_req, { user, params, can }) => json(await getCase(user, can, params.id)), [MENU_UC.read, MENU_UC.coder]);
export const PUT = wlRoute(async (req, { user, params, can }) => json(await saveDraft(user, can, params.id, await body(req))), [MENU_UC.read, MENU_UC.coder], 'write');
