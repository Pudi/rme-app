import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';

// Tandai "Apa yang baru" versi ini sudah dilihat
export const POST = authed(async (req, { user }) => {
  await q('UPDATE users SET last_seen_version = $2 WHERE id = $1', [user.id, APP_VERSION]);
  return json({ ok: true });
});
