import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Notifikasi milik user + notifikasi umum (user_id NULL) untuk pemegang hak master_user
export const GET = authed(async (req, { user }) => {
  const isAdmin = user.permissions.includes('master_user');
  const items = await q(
    `SELECT * FROM notifications WHERE user_id = $1 OR ($2 AND user_id IS NULL) ORDER BY id DESC LIMIT 50`,
    [user.id, isAdmin],
  );
  return json({ items, unread: items.filter(i => !i.is_read).length });
});
