import { bedRoute, json } from '@/lib/rwm-http';
import { wardOptions, MENU } from '@/lib/rwm';

// Ruangan tujuan yang kompatibel dengan jenis unit (untuk form permintaan bed)
export const GET = bedRoute(async req => json(await wardOptions(req.nextUrl.searchParams.get('care') || 'inpatient')), [MENU.request, MENU.allocate]);
