import { wlRoute, json, MENU } from '@/lib/wl-http';
import { revokeBreakGlass, reviewBreakGlass, breakGlassActions } from '@/lib/worklist';

export const GET = wlRoute(async (req, { params }) => json(await breakGlassActions(params.id)), [MENU.review]);
/* POST { action: 'revoke' } (pemilik/reviewer) | { action: 'review', review_status, note } (reviewer, bukan pemilik) */
export const POST = wlRoute(async (req, { user, params, can }) => {
  const b = await req.json();
  if (b.action === 'review') { if (!can(MENU.review, 'write')) return json({ error: 'Tidak memiliki kewenangan review.' }, 403); return json(await reviewBreakGlass(user, params.id, b)); }
  return json(await revokeBreakGlass(user, params.id, can(MENU.review, 'write')));
}, [MENU.breakglass, MENU.review]);
