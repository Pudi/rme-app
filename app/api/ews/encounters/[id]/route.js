import { wlRoute, json, err } from '@/lib/wl-http';
import { raiseConcern, saveContext, CONCERNS } from '@/lib/uvs';

const UUID = /^[0-9a-f-]{36}$/i;
export const GET = wlRoute(async () => json({ concerns: CONCERNS }), ['svc.rekam_medis.worklist.cppt', 'svc.ews.monitor']);
/* action=concern → alert clinical concern; action=context → fase maternal / SpO2 skala / konfirmasi instrumen */
export const POST = wlRoute(async (req, { user, params }) => {
  if (!UUID.test(params.id)) return err('ID episode tidak valid.', 400);
  const b = await req.json().catch(() => ({}));
  if (b.action === 'concern') return json(await raiseConcern(user, params.id, b));
  if (b.action === 'context') return json(await saveContext(user, params.id, b, { isDoctor: /^DOKTER|^PPDS/.test(user.group_kode || '') }));
  return err('Aksi tidak dikenal.', 400);
}, ['svc.rekam_medis.worklist.cppt', 'svc.ews.monitor']);
