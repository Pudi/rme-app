import { authed, json } from '@/lib/http';
import { one, q } from '@/lib/db';
import { isAgent } from '@/lib/chat';

// Jumlah pesan belum dibaca (+ tiket Helpdesk terbuka tanpa petugas, untuk agen)
export const GET = authed(async (req, { user }) => {
  // Kehadiran: dipanggil tiap 15 dtk oleh aplikasi yang sedang terbuka (jeda saat tab tersembunyi) → status online
  q(`INSERT INTO user_presence (user_id, seen_at) VALUES ($1, now()) ON CONFLICT (user_id) DO UPDATE SET seen_at = now() WHERE user_presence.seen_at < now() - interval '20 seconds'`, [user.id]).catch(() => {});
  const r = await one(`SELECT COALESCE(SUM((SELECT COUNT(*) FROM chat_messages m WHERE m.conversation_id = cm.conversation_id
      AND m.id > cm.last_read_id AND m.sender_id IS DISTINCT FROM $1)), 0)::int AS n FROM chat_members cm WHERE cm.user_id = $1`, [user.id]);
  const queue = (await isAgent(req, user))
    ? (await one(`SELECT COUNT(*)::int AS n FROM chat_conversations WHERE kind = 'HELPDESK' AND status = 'OPEN' AND assigned_to IS NULL`)).n : 0;
  return json({ unread: r.n + queue, messages: r.n, queue });
});
