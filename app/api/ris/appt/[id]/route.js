import { wlRoute, json } from '@/lib/wl-http';
import * as R from '@/lib/ris';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params }) => json(await R.detail(params.id)), [R.MENU.rad]);
/* Aksi: checkin · call · screen · override · start · complete · noshow · cancel · discontinue · reschedule */
export const POST = wlRoute(async (req, { params, user, can }) => {
  const b = await body(req);
  if (b.action === 'reschedule') return json(await R.reschedule(user, params.id, b));
  return json(await R.act(user, params.id, b, { canOverride: can(R.MENU.override, 'write') }));
}, [R.MENU.rad]);
