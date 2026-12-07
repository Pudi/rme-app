import { wlRoute, json, err } from '@/lib/wl-http';
import * as B from '@/lib/bg';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { can }) => {
  const s = new URL(req.url).searchParams;
  return json({ ...(await B.dietWorklist({ date: s.get('date') || '', meal: s.get('meal') || '', ward: s.get('ward') || '', q: s.get('q') || '', status: s.get('status') || '' })),
    can_write: can(B.MENU_BG.gizi, 'write') });
}, [B.MENU_BG.gizi]);
export const POST = wlRoute(async (req, { user }) => {
  const b = await body(req);
  if (b.action === 'deliver_all') return json(await B.deliverAll(user, b));
  return err('Aksi tidak dikenal.', 400);
}, [B.MENU_BG.gizi]);
