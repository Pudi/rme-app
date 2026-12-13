import { wlRoute, json } from '@/lib/wl-http';
import { config, saveConfig, MENU } from '@/lib/dps';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async () => json(await config()), [MENU.config]);
export const POST = wlRoute(async (req, { user }) => json(await saveConfig(user, await body(req))), [MENU.config], 'write');
