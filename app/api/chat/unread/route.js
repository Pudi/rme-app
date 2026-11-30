import { authed, json } from '@/lib/http';
import { one } from '@/lib/db';
import { isAgent } from '@/lib/chat';

// Jumlah pesan belum dibaca (+ tiket Helpdesk terbuka tanpa petugas, untuk agen)
export const GET = authed(async (req, { user }) => {
  const r = await one(`SELECT COALESCE(SUM((SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = cm.conversation_id
      AND m.id > cm.last_read_id AND m.sender_id IS DISTINCT FROM $1)), 0)::int AS n FROM chat_members cm WHERE cm.user_id = $1`, [user.id]);
  const queue = (await isAgent(req, user))
    ? (await one(`SELECT COUNT(*)::int AS n FROM chat_conversations WHERE kind = 'HELPDESK' AND status = 'OPEN' AND assigned_to IS NULL`)).n : 0;
  return json({ unread: r.n + queue, messages: r.n, queue });
});
