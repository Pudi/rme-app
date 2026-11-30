import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { cleanBody, isAgent, postMessage } from '@/lib/chat';
import { notify } from '@/lib/security';

/* Daftar percakapan saya (+ antrian Helpdesk untuk petugas: ?tab=helpdesk) */
export const GET = authed(async (req, { user }) => {
  const agent = await isAgent(req, user);
  const helpdesk = req.nextUrl.searchParams.get('tab') === 'helpdesk' && agent;
  const rows = await q(`SELECT c.*, au.nama AS assigned_nama, cu.nama AS created_nama,
      (SELECT string_agg(u.nama, ', ') FROM chat_members x JOIN users u ON u.id = x.user_id WHERE x.conversation_id = c.id AND x.user_id <> $1) AS others,
      (SELECT body FROM chat_messages m WHERE m.conversation_id = c.id ORDER BY id DESC LIMIT 1) AS last_body,
      (SELECT COUNT(*)::int FROM chat_messages m JOIN chat_members me ON me.conversation_id = c.id AND me.user_id = $1
        WHERE m.conversation_id = c.id AND m.id > me.last_read_id AND m.sender_id IS DISTINCT FROM $1) AS unread
    FROM chat_conversations c LEFT JOIN users au ON au.id = c.assigned_to LEFT JOIN users cu ON cu.id = c.created_by
    WHERE ${helpdesk ? "c.kind = 'HELPDESK'" : 'EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = $1)'}
    ORDER BY ${helpdesk ? "(c.status = 'OPEN') DESC, (c.assigned_to IS NULL) DESC," : ''} c.last_message_at DESC LIMIT 100`, [user.id]);
  return json({ agent, items: rows });
});

/* Mulai percakapan:
   { kind: 'DIRECT', user_id }                  → pakai ulang percakapan 1:1 yang sudah ada
   { kind: 'HELPDESK', subject, body }          → tiket baru ke Helpdesk IT */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (b.kind === 'DIRECT') {
    const other = await one('SELECT id, nama FROM users WHERE id = $1 AND active', [Number(b.user_id)]);
    if (!other || other.id === user.id) return err('Penerima tidak valid.');
    const ex = await one(`SELECT c.id FROM chat_conversations c WHERE c.kind = 'DIRECT'
      AND EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = $1)
      AND EXISTS (SELECT 1 FROM chat_members m WHERE m.conversation_id = c.id AND m.user_id = $2)`, [user.id, other.id]);
    if (ex) return json({ ok: true, id: ex.id });
    const c = await one(`INSERT INTO chat_conversations (kind, created_by) VALUES ('DIRECT', $1) RETURNING id`, [user.id]);
    await q('INSERT INTO chat_members (conversation_id, user_id) VALUES ($1,$2), ($1,$3)', [c.id, user.id, other.id]);
    return json({ ok: true, id: c.id });
  }
  if (b.kind === 'HELPDESK') {
    const subject = String(b.subject || '').trim().slice(0, 120);
    const text = cleanBody(b.body);
    if (subject.length < 5 || text.length < 10) return err('Isi judul (min. 5 karakter) dan pertanyaan (min. 10 karakter).');
    const c = await one(`INSERT INTO chat_conversations (kind, subject, created_by) VALUES ('HELPDESK', $1, $2) RETURNING id`, [subject, user.id]);
    await q('INSERT INTO chat_members (conversation_id, user_id) VALUES ($1,$2)', [c.id, user.id]);
    await postMessage(c.id, user.id, text);
    await notify(null, 'info', `Tiket Helpdesk baru #${c.id}`, `${user.nama}: ${subject}`);
    return json({ ok: true, id: c.id });
  }
  return err('Jenis percakapan tidak valid.');
});
