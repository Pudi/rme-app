import { bedRoute, json } from '@/lib/rwm-http';
import { MENU } from '@/lib/rwm';
import { providers } from '@/lib/worklist';

// Daftar dokter aktif dari master pengguna untuk memilih DPJP pada permintaan bed
export const GET = bedRoute(async req => json(await providers(req.nextUrl.searchParams.get('q') || '', 'doctor')), [MENU.request, MENU.allocate]);
