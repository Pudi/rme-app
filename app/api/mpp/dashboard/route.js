import { mppRoute, json } from '@/lib/mpp-http';
import { dashboard } from '@/lib/mpp';

export const GET = mppRoute(async (req, { user, access }) => {
  const sp = new URL(req.url).searchParams;
  return json(await dashboard(user, access, { building: sp.get('building') || '', ward: sp.get('ward') || '', payer: sp.get('payer') || '' }));
}, ['svc.mpp.dashboard']);
