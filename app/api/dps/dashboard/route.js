import { wlRoute, json } from '@/lib/wl-http';
import { getAccess, reqCtx } from '@/lib/access';
import { dashboard, MENU } from '@/lib/dps';

const day = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
export const GET = wlRoute(async (req, { user }) => {
  const sp = new URL(req.url).searchParams;
  const today = new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const from = day(sp.get('from')) || new Date(Date.now() - 29 * 864e5).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
  const access = await getAccess(user, reqCtx(req));
  return json(await dashboard(user, access, { from, to: day(sp.get('to')) || today, ward: sp.get('ward') || '', filter: sp.get('filter') || '' }));
}, [MENU.dash]);
