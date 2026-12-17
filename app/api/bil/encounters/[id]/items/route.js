import { bilRoute, json } from '@/lib/bil-http';
import { authorize, searchCatalog } from '@/lib/bil';

/* Pencarian item untuk entri biaya: Master Tarif + harga obat/BMHP + formularium, dengan harga untuk pasien ini */
export const GET = bilRoute(async (req, { user, access, params }) => {
  await authorize(user, access, params.id, { write: true });
  return json({ items: await searchCatalog(params.id, new URL(req.url).searchParams.get('q') || '') });
});
