import { wlRoute, json } from '@/lib/wl-http';
import { configData, configAction } from '@/lib/uvs';

/* Rulebook berversi, golden test, matriks eskalasi, kebijakan lokal — perubahan diaudit */
export const GET = wlRoute(async () => json(await configData()), ['svc.ews.config']);
export const POST = wlRoute(async (req, { user }) => json(await configAction(user, await req.json().catch(() => ({})))), ['svc.ews.config']);
