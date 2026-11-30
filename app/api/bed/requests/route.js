import { bedRoute, json } from '@/lib/rwm-http';
import { listRequests, createRequest, MENU } from '@/lib/rwm';

export const GET = bedRoute(async req => json(await listRequests({ open: req.nextUrl.searchParams.get('open') === '1' })), [MENU.request, MENU.dashboard, MENU.ward]);
export const POST = bedRoute(async (req, { user }) => json({ ok: true, ...(await createRequest(await req.json(), user)) }), [MENU.request]);
