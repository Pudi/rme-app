import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';
import { receivesSecurityAlerts } from '@/lib/admin';

export const POST = authed(async (req, { user }) => {
  await q(`UPDATE notifications SET is_read = true WHERE user_id = $1 OR ($2 AND user_id IS NULL)`,
    [user.id, await receivesSecurityAlerts(user)]);
  return json({ ok: true });
});
