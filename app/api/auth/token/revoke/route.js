import { q } from '@/lib/db';
import { open, json } from '@/lib/http';
import { currentUser } from '@/lib/auth';
import { logAuth } from '@/lib/security';

/* Logout REST: cabut sesi milik access token (header Authorization: Bearer <access_token>). Idempoten. */
export const POST = open(async req => {
  const u = await currentUser({ touch: false });
  if (u?.session_method === 'JWT') {
    await q(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'LOGOUT' WHERE token_hash = $1 AND revoked_at IS NULL`, [u.session_token_hash]);
    await logAuth(req, { userId: u.id, username: u.username, method: 'JWT', event: 'LOGOUT', status: 'SUCCESS' });
  }
  return json({ ok: true });
});
