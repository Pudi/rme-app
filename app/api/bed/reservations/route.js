import { bedRoute, json } from '@/lib/rwm-http';
import { reserve, MENU } from '@/lib/rwm';

// Reservasi ber-TTL (atomik; bentrok = 409). Memilih selain rekomendasi teratas = override beralasan.
export const POST = bedRoute(async (req, { user }) => json({ ok: true, ...(await reserve(await req.json(), user)) }), [MENU.allocate]);
