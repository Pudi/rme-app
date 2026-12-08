import { bedRoute, json } from '@/lib/rwm-http';
import { dashboard, MENU } from '@/lib/rwm';
import { capacitySummary } from '@/lib/simkar';

export const GET = bedRoute(async (req, { showPatient, can, wards }) => {
  const [d, cap] = await Promise.all([dashboard(), can(MENU.capacity) || can(MENU.master) ? capacitySummary().catch(() => null) : null]);
  d.capacity = cap;
  if (!showPatient) { d.igdQueue = d.igdQueue.map(x => ({ ...x, full_name: x.full_name.split(' ')[0], mrn: null })); d.requests = d.requests.map(x => ({ ...x, full_name: x.full_name.split(' ')[0], mrn: null, clinical_notes: '' })); }
  const sc = can(MENU.ward, 'write') ? await wards() : { all: false, ids: [] };
  return json({ ...d, can: { wardAll: sc.all, wards: sc.ids, request: can(MENU.request, 'write'), allocate: can(MENU.allocate, 'write'), ward: can(MENU.ward, 'write'), ops: can(MENU.ops, 'write'), master: can(MENU.master, 'write') } });
});
