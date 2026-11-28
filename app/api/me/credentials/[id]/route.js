import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

export const DELETE = authed(async (req, { user, params }) => {
  await q('DELETE FROM credentials WHERE id = $1 AND user_id = $2', [Number(params.id), user.id]);
  return json({ ok: true });
});
