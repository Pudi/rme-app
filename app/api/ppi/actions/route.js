import { wlRoute, json } from '@/lib/wl-http';
import { actions, saveAction } from '@/lib/ppi';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async req => json({ rows: await actions({ status: new URL(req.url).searchParams.get('status') || '' }) }), ['svc.ppi.action']);
export const POST = wlRoute(async (req, { user, can }) => { const b = await body(req); return json(await saveAction(user, b.id || null, b, can('svc.ppi.validation.decide', 'write'))); }, ['svc.ppi.action'], 'write');
