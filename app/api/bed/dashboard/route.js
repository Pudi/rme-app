import { bedRoute, json } from '@/lib/rwm-http';
import { dashboard, MENU } from '@/lib/rwm';

export const GET = bedRoute(async (req, { showPatient, can }) => {
  const d = await dashboard();
  if (!showPatient) { d.igdQueue = d.igdQueue.map(x => ({ ...x, full_name: x.full_name.split(' ')[0], mrn: null })); d.requests = d.requests.map(x => ({ ...x, full_name: x.full_name.split(' ')[0], mrn: null, clinical_notes: '' })); }
  return json({ ...d, can: { request: can(MENU.request, 'write'), allocate: can(MENU.allocate, 'write'), ward: can(MENU.ward, 'write'), ops: can(MENU.ops, 'write'), master: can(MENU.master, 'write') } });
});
