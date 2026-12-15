import { wlRoute, json, err } from '@/lib/wl-http';
import { MENU, PM_MENUS } from '@/lib/cws';
import * as D from '@/lib/mdc';
const body = async req => { try { return await req.json(); } catch { return {}; } };
/* Alat medis terhubung di EHR: pilih alat → hasil alat masuk otomatis ke episode ini */
export const GET = wlRoute(async (req, { user, params }) => json(await D.encounterDevices(user, params.id)), [MENU.cppt, MENU.worklist, MENU.order, ...PM_MENUS]);
export const POST = wlRoute(async (req, { user, params }) => {
  const b = await body(req);
  if (b.action === 'start') return json(await D.startSession(user, params.id, b));
  if (b.action === 'end') return json(await D.endSession(user, params.id, b.session_id));
  if (b.action === 'context') return json(await D.sessionContext(user, params.id, b));
  if (b.action === 'simulate') return json(await D.simulateFor(user, params.id, b));
  if (b.action === 'apply') return json(await D.applyReviewed(user, params.id, b));
  if (b.action === 'reject') return json(await D.rejectMessage(user, b.message_id, b.reason, { encounterId: params.id }));
  return err('Aksi tidak dikenal.');
}, [MENU.cppt, MENU.order, ...PM_MENUS]);
