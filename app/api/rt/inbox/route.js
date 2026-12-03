import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* Dipanggil service worker saat menerima Web Push (tanpa payload): notifikasi belum dibaca terbaru + jumlah chat belum dibaca. */
export const GET = authed(async (req, { user }) => {
  const [items, chat] = await Promise.all([
    q(`SELECT id, level, title, message FROM notifications WHERE user_id = $1 AND NOT is_read AND created_at > now() - interval '30 minutes' ORDER BY id DESC LIMIT 3`, [user.id]),
    one(`SELECT COALESCE(SUM((SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = cm.conversation_id AND m.id > cm.last_read_id AND m.sender_id IS DISTINCT FROM $1)), 0)::int AS n
      FROM chat_members cm WHERE cm.user_id = $1`, [user.id]),
  ]);
  return json({ items, chat: chat.n });
});
