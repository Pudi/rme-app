import { wlRoute, json } from '@/lib/wl-http';
import { candidateDetail, decide } from '@/lib/ppi';

const body = async req => { try { return await req.json(); } catch { return {}; } };
export const GET = wlRoute(async (req, { params }) => json(await candidateDetail(params.id)), ['svc.ppi.validation']);
export const POST = wlRoute(async (req, { user, params }) => json(await decide(user, params.id, await body(req))), ['svc.ppi.validation.decide'], 'write');
