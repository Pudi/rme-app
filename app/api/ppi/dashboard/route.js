import { wlRoute, json } from '@/lib/wl-http';
import { dashboard } from '@/lib/ppi';

export const GET = wlRoute(async () => json(await dashboard()), ['svc.ppi.dashboard']);
