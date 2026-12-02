import { q } from '@/lib/db';
import { open, json } from '@/lib/http';
import { currentUser, endSession } from '@/lib/auth';
import { logAuth } from '@/lib/security';

export const POST = open(async req => {
  const u = await currentUser({ touch: false });
  await endSession();
  if (u) await q(`DELETE FROM user_presence WHERE user_id = $1`, [u.id]).catch(() => {});
  if (u) await logAuth(req, { userId: u.id, username: u.username, method: u.session_method || '', event: 'LOGOUT', status: 'SUCCESS' });
  return json({ ok: true });
});
