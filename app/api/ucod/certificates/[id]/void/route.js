import { wlRoute, json } from '@/lib/wl-http';
import { voidCertificate, MENU_UC } from '@/lib/ucod';

/* Batalkan sertifikat (alasan wajib). amend: true = sekaligus membuat draf revisi dari isi lama */
const body = async req => { try { return await req.json(); } catch { return {}; } };
export const POST = wlRoute(async (req, { user, params, can }) => { const b = await body(req); return json(await voidCertificate(user, can, params.id, b.reason, { amend: !!b.amend })); }, [MENU_UC.issue], 'write');
