import { bilRoute, json, err } from '@/lib/bil-http';
import { body } from '@/lib/http';
import { listPrices, savePrice, importPrices, deactivatePrice } from '@/lib/bil';

/* Harga obat / alkes / BMHP — dikelola di Master Tarif (hak menu Tarif) */
export const GET = bilRoute(async req => {
  const sp = new URL(req.url).searchParams;
  return json(await listPrices({ q: sp.get('q') || '', kind: sp.get('kind') || '', missing: sp.get('missing') || '' }));
}, ['master.services.tarif']);
export const POST = bilRoute(async (req, { user }) => {
  const b = await body(req);
  if (b.action === 'import') return json({ ok: true, ...(await importPrices(user, b.text)) });
  if (b.action === 'deactivate') { await deactivatePrice(user, Number(b.id)); return json({ ok: true }); }
  if (b.action && b.action !== 'save') return err('Aksi tidak dikenal.', 400);
  await savePrice(user, b);
  return json({ ok: true });
}, ['master.services.tarif']);
