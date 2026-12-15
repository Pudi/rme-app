import { wlRoute, json } from '@/lib/wl-http';
import * as R from '@/lib/ris';

/* Slot kosong per modalitas: ?modality=<id>&date=YYYY-MM-DD&days=1..14&duration=<menit>&priority=routine|urgent|stat */
export const GET = wlRoute(async req => {
  const s = new URL(req.url).searchParams;
  return json(await R.slots({ modalityId: s.get('modality'), date: s.get('date'), days: s.get('days'), durationMin: Number(s.get('duration')) || null, priority: s.get('priority') || 'routine' }));
}, [R.MENU.rad]);
