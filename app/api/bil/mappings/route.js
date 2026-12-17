import { bilRoute, json } from '@/lib/bil-http';
import { body } from '@/lib/http';
import { listMappings, saveMapping, findTariffItems } from '@/lib/bil';

/* Pemetaan pemeriksaan penunjang → tindakan di Master Tarif (sekali petakan, semua pasien terhitung) */
export const GET = bilRoute(async req => {
  const find = new URL(req.url).searchParams.get('find');
  return json(find != null ? { items: await findTariffItems(find) } : await listMappings());
}, ['master.services.tarif']);
export const POST = bilRoute(async (req, { user }) => { await saveMapping(user, await body(req)); return json({ ok: true }); }, ['master.services.tarif']);
