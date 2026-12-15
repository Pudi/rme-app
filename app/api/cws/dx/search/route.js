import { wlRoute, json } from '@/lib/wl-http';
import * as C from '@/lib/cws';
import * as D from '@/lib/cws-dx';
const M = C.MENU;
/* Pencarian gabungan Diagnosa (ICD-10) & Tindakan (ICD-9-CM, termasuk nama di Master Tindakan). ?q=…&type=all|icd10|icd9 */
export const GET = wlRoute(async req => {
  const u = new URL(req.url), type = u.searchParams.get('type');
  return json(await D.searchDx(u.searchParams.get('q'), type === 'icd10' || type === 'icd9' ? type : 'all'));
}, [M.worklist, M.cp, 'svc.ibs.jadwal', 'svc.ibs.jadwal.request']);
