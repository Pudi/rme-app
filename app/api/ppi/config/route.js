import { wlRoute, json } from '@/lib/wl-http';
import { config, saveConfig } from '@/lib/ppi';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async () => json(await config()), ['svc.ppi.config']);
export const POST = wlRoute(async (req, { user }) => json(await saveConfig(user, await body(req))), ['svc.ppi.config'], 'write');
