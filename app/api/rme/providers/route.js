import { wlRoute, json, MENU } from '@/lib/wl-http';
import { providers } from '@/lib/worklist';

export const GET = wlRoute(async req => { const sp = new URL(req.url).searchParams; return json(await providers(sp.get('q') || '', sp.get('kind') || 'doctor')); }, [MENU.assign], 'write');
