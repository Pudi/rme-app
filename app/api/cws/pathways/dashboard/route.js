import { wlRoute, json } from '@/lib/wl-http';
import * as CP from '@/lib/cp';
import { MENU as M } from '@/lib/cws';

export const GET = wlRoute(async req => { const s = new URL(req.url).searchParams; return json(await CP.dashboard({ from: s.get('from') || '', to: s.get('to') || '', pathway: s.get('pathway') || '' })); }, [M.cp]);
