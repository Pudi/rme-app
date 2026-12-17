import { wlRoute, json } from '@/lib/wl-http';
import { searchCodes, MENU_UC } from '@/lib/ucod';

/* Cari kode ICD-10 (master CTS + diagnosa klinis RS) untuk mengisi kondisi sertifikat */
export const GET = wlRoute(async req => json({ rows: await searchCodes(new URL(req.url).searchParams.get('q') || '') }), [MENU_UC.read, MENU_UC.coder, MENU_UC.rules]);
