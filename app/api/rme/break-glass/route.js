import { wlRoute, json, MENU } from '@/lib/wl-http';
import { startBreakGlass, breakGlassReviewList, myBreakGlass } from '@/lib/worklist';

/* GET ?status=pending|appropriate|flagged|all (reviewer) | ?mine=1 ; POST: mulai sesi akses darurat */
export const GET = wlRoute(async (req, { user, can }) => {
  const sp = new URL(req.url).searchParams;
  if (sp.get('mine')) return json(await myBreakGlass(user));
  if (!can(MENU.review)) return json({ error: 'Tidak memiliki hak akses.' }, 403);
  return json({ items: await breakGlassReviewList({ status: sp.get('status') || 'pending' }), can: { review: can(MENU.review, 'write') } });
}, [MENU.review, MENU.breakglass]);
export const POST = wlRoute(async (req, { user, ip }) => json(await startBreakGlass(user, await req.json(), ip)), [MENU.breakglass]);
