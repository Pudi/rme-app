import { wlRoute, json } from '@/lib/wl-http';
import { preview, MENU_UC } from '@/lib/ucod';

/* Jalankan engine UCoD TANPA menyimpan (pratinjau di form sertifikat & Simulator). Hanya membaca → hak baca cukup. */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, can }) => json(await preview(user, can, await body(req))), [MENU_UC.read, MENU_UC.coder, MENU_UC.rules], 'read');
