import { wlRoute, json } from '@/lib/wl-http';
import { issue, MENU_UC } from '@/lib/ucod';

/* Terbitkan sertifikat (dokter penanda tangan): engine dijalankan, nomor dibuat, isi dikunci */
export const POST = wlRoute(async (_req, { user, params, can }) => json(await issue(user, can, params.id)), [MENU_UC.issue], 'write');
