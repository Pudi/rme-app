import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

export const GET = authed(async (req, { user }) =>
  json(await q('SELECT id, label, created_at FROM credentials WHERE user_id = $1 ORDER BY id', [user.id])));
