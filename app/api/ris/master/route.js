import { wlRoute, json, err } from '@/lib/wl-http';
import * as R from '@/lib/ris';

const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Master RIS: modalitas, protokol/durasi pemeriksaan, penutupan jadwal. Hak: svc.penunjang_medis.rad.master */
export const GET = wlRoute(async () => json(await R.masterData()), [R.MENU.master]);
export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  switch (b.op) {
    case 'modality': return json(await R.saveModality(user, b));
    case 'modality_delete': return json(await R.deleteModality(user, b.id));
    case 'procedure': return json(await R.saveProcedure(user, b));
    case 'closure': return json(await R.saveClosure(user, b));
    case 'closure_delete': return json(await R.deleteClosure(user, b.id));
    default: return err('Jenis perubahan tidak dikenal.', 400);
  }
}, [R.MENU.master]);
