import { wlRoute, json } from '@/lib/wl-http';
import * as B from '@/lib/bg';

export const GET = wlRoute(async (req, { can }) => {
  const s = new URL(req.url).searchParams;
  return json({ ...(await B.bloodWorklist({ status: s.get('status') || 'open', q: s.get('q') || '' })), can_write: can(B.MENU_BG.darah, 'write') });
}, [B.MENU_BG.darah]);
