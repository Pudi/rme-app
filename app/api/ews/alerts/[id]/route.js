import { wlRoute, json, err } from '@/lib/wl-http';
import { alertDetail, alertAction } from '@/lib/uvs';

const UUID = /^[0-9a-f-]{36}$/i;
const MENUS = ['svc.ews.monitor', 'svc.rekam_medis.worklist.cppt'];
export const GET = wlRoute(async (req, { user, params }) => (UUID.test(params.id) ? json(await alertDetail(user, params.id)) : err('ID alert tidak valid.', 400)), MENUS);
/* Aksi: ack | review | respond | escalate | close | cancel (semua tercatat di jejak alert & Timeline EHR) */
export const POST = wlRoute(async (req, { user, params }) => {
  if (!UUID.test(params.id)) return err('ID alert tidak valid.', 400);
  const b = await req.json().catch(() => ({}));
  return json(await alertAction(user, params.id, b));
}, MENUS);
