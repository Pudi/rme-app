import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';
import { receivesSecurityAlerts } from '@/lib/admin';
import { tick } from '@/lib/uvs';

// Notifikasi milik user + notifikasi keamanan umum (user_id NULL) untuk admin/pembaca Audit Login
export const GET = authed(async (req, { user }) => {
  await tick().catch(() => {}); // timer eskalasi EWS (maks. 1×/menit, lihat lib/uvs.js)
  const isAdmin = await receivesSecurityAlerts(user);
  const items = await q(
    `SELECT * FROM notifications WHERE user_id = $1 OR ($2 AND user_id IS NULL) ORDER BY id DESC LIMIT 50`,
    [user.id, isAdmin],
  );
  return json({ items, unread: items.filter(i => !i.is_read).length });
});
