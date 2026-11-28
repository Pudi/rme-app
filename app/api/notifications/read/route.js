import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

export const POST = authed(async (req, { user }) => {
  await q(`UPDATE notifications SET is_read = true WHERE user_id = $1 OR ($2 AND user_id IS NULL)`,
    [user.id, user.permissions.includes('master_user')]);
  return json({ ok: true });
});
