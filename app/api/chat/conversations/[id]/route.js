import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { cleanBody, loadConversation, postMessage } from '@/lib/chat';
import { notify } from '@/lib/security';

// Pesan percakapan (?after=<id> untuk polling pesan baru); menandai sudah dibaca
export const GET = authed(async (req, { user, params }) => {
  const x = await loadConversation(req, user, params.id);
  if (!x) return err('Percakapan tidak ditemukan.', 404);
  const after = Number(req.nextUrl.searchParams.get('after')) || 0;
  const messages = await q(`SELECT m.id, m.body, m.is_system, m.created_at, m.sender_id, u.nama AS sender_nama, g.nama AS sender_group
    FROM chat_messages m LEFT JOIN users u ON u.id = m.sender_id LEFT JOIN user_groups g ON g.id = u.group_id
    WHERE m.conversation_id = $1 AND m.id > $2 ORDER BY m.id LIMIT 300`, [x.c.id, after]);
  if (x.member && messages.length) await q('UPDATE chat_members SET last_read_id = GREATEST(last_read_id, $3) WHERE conversation_id = $1 AND user_id = $2', [x.c.id, user.id, messages[messages.length - 1].id]);
  const members = await q(`SELECT u.id, u.nama, g.nama AS group_nama FROM chat_members m JOIN users u ON u.id = m.user_id JOIN user_groups g ON g.id = u.group_id WHERE m.conversation_id = $1`, [x.c.id]);
  const assigned = x.c.assigned_to ? await one('SELECT nama FROM users WHERE id = $1', [x.c.assigned_to]) : null;
  return json({ conversation: { ...x.c, assigned_nama: assigned?.nama || null }, members, messages, agent: x.agent });
});

// Kirim pesan. Petugas Helpdesk yang membalas otomatis menjadi anggota & penanggung jawab tiket.
export const POST = authed(async (req, { user, params }) => {
  const x = await loadConversation(req, user, params.id);
  if (!x) return err('Percakapan tidak ditemukan.', 404);
  if (x.c.status === 'CLOSED') return err('Tiket sudah ditutup. Buka kembali atau buat tiket baru.');
  const text = cleanBody((await body(req)).body);
  if (!text) return err('Pesan kosong.');
  if (!x.member && x.agent) {
    await q('INSERT INTO chat_members (conversation_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [x.c.id, user.id]);
    if (!x.c.assigned_to) await q('UPDATE chat_conversations SET assigned_to = $2 WHERE id = $1', [x.c.id, user.id]);
  }
  const m = await postMessage(x.c.id, user.id, text);
  if (x.c.kind === 'HELPDESK' && x.agent && x.c.created_by !== user.id) await notify(x.c.created_by, 'info', `Balasan Helpdesk #${x.c.id}`, `${user.nama}: ${text.slice(0, 120)}`);
  return json({ ok: true, id: m.id });
});

// Tiket Helpdesk: ambil (assign ke saya), tutup, buka kembali
export const PUT = authed(async (req, { user, params }) => {
  const x = await loadConversation(req, user, params.id);
  if (!x || x.c.kind !== 'HELPDESK') return err('Tiket tidak ditemukan.', 404);
  const { action } = await body(req);
  const isOwner = x.c.created_by === user.id;
  if (action === 'assign' && x.agent) {
    await q('INSERT INTO chat_members (conversation_id, user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [x.c.id, user.id]);
    await q('UPDATE chat_conversations SET assigned_to = $2 WHERE id = $1', [x.c.id, user.id]);
    await postMessage(x.c.id, null, `${user.nama} menangani tiket ini.`, true);
  } else if (action === 'close' && (x.agent || isOwner)) {
    await q(`UPDATE chat_conversations SET status = 'CLOSED' WHERE id = $1`, [x.c.id]);
    await postMessage(x.c.id, null, `Tiket ditutup oleh ${user.nama}.`, true);
  } else if (action === 'reopen' && (x.agent || isOwner)) {
    await q(`UPDATE chat_conversations SET status = 'OPEN' WHERE id = $1`, [x.c.id]);
    await postMessage(x.c.id, null, `Tiket dibuka kembali oleh ${user.nama}.`, true);
  } else return err('Aksi tidak diizinkan.', 403);
  return json({ ok: true });
});
