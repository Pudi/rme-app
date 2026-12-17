import { bilRoute, json, err } from '@/lib/bil-http';
import { body } from '@/lib/http';
import * as B from '@/lib/bil';
import { ledgers, authorize, detail, brief } from '@/lib/bil';

/* GET  → rincian biaya berjalan satu episode (?brief=1 = ringkas untuk chip header).
   POST → aksi entri: add | void | exclude | include | cap  (hak tulis Kasir/Billing; plafon juga boleh casemix/MPP) */
export const GET = bilRoute(async (req, { user, access, params }) => {
  if (new URL(req.url).searchParams.get('brief') === '1') {
    await authorize(user, access, params.id);
    const L = (await ledgers([params.id])).get(params.id);
    return L ? json(brief(L)) : err('Episode tidak ditemukan.', 404);
  }
  return json(await detail(user, access, params.id));
});

export const POST = bilRoute(async (req, { user, access, params, can }) => {
  const b = await body(req);
  const id = params.id;
  if (b.action === 'cap') {
    if (!can('svc.kasir.biaya', 'write') && !can('svc.mpp.census.claim', 'write')) return err('Anda tidak memiliki kewenangan mengisi plafon INA-CBG.', 403, { code: 'ACC-403' });
    await authorize(user, access, id);
    await B.setCap(user, id, b);
  } else {
    await authorize(user, access, id, { write: true });
    if (b.action === 'add') { const r = await B.addCharge(user, id, b); return json({ ok: true, ...r, ...(await detail(user, access, id)) }, 201); }
    else if (b.action === 'void') await B.voidCharge(user, id, b.id, b.reason);
    else if (b.action === 'exclude') await B.setExclusion(user, id, b.key, b.reason, true);
    else if (b.action === 'include') await B.setExclusion(user, id, b.key, '', false);
    else return err('Aksi tidak dikenal.', 400);
  }
  return json({ ok: true, ...(await detail(user, access, id)) });
});
