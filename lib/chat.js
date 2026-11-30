import 'server-only';
import { q, one } from './db';
import { can, getAccess, reqCtx } from './access';

const MAX_LEN = 2000;
export const cleanBody = s => String(s || '').replace(/\r/g, '').trim().slice(0, MAX_LEN);

// Petugas Helpdesk: hak baca menu "Antrian Helpdesk" (golongan sistem otomatis)
export async function isAgent(req, user) {
  return can(await getAccess(user, reqCtx(req)), 'master.help.helpdesk', 'read');
}

/* Akses percakapan: anggota; atau petugas Helpdesk untuk percakapan HELPDESK */
export async function loadConversation(req, user, id) {
  const c = await one('SELECT * FROM chat_conversations WHERE id = $1', [Number(id)]);
  if (!c) return null;
  const member = await one('SELECT * FROM chat_members WHERE conversation_id = $1 AND user_id = $2', [c.id, user.id]);
  if (member) return { c, member, agent: c.kind === 'HELPDESK' && (await isAgent(req, user)) };
  if (c.kind === 'HELPDESK' && (await isAgent(req, user))) return { c, member: null, agent: true };
  return null;
}

export async function postMessage(conversationId, senderId, text, isSystem = false) {
  const m = await one(`INSERT INTO chat_messages (conversation_id, sender_id, body, is_system) VALUES ($1,$2,$3,$4) RETURNING id, created_at`,
    [conversationId, senderId, text, isSystem]);
  await q('UPDATE chat_conversations SET last_message_at = now() WHERE id = $1', [conversationId]);
  if (senderId) await q('UPDATE chat_members SET last_read_id = $3 WHERE conversation_id = $1 AND user_id = $2', [conversationId, senderId, m.id]);
  return m;
}
