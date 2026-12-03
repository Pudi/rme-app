import { authed, json, err, body } from '@/lib/http';
import { q } from '@/lib/db';
import { vapidPublic, validEndpoint } from '@/lib/webpush';

/* Langganan Web Push perangkat ini. GET: kunci publik VAPID (null = push belum dikonfigurasi).
   POST { endpoint, keys }: simpan langganan; kebijakan 1 akun 1 perangkat → langganan perangkat lain milik user ini dihapus.
   DELETE { endpoint }: hapus (dipanggil saat keluar). */
export const GET = authed(async () => json({ publicKey: vapidPublic() }));
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (!vapidPublic()) return err('Push belum dikonfigurasi di server.', 409, { code: 'PUSH-OFF' });
  if (!validEndpoint(b.endpoint) || !b.keys?.p256dh || !b.keys?.auth) return err('Langganan push tidak valid.', 400);
  const ua = String(req.headers.get('user-agent') || '').slice(0, 300);
  await q(`DELETE FROM rt.push_subscription WHERE user_id = $1 AND endpoint <> $2`, [user.id, b.endpoint]);
  await q(`INSERT INTO rt.push_subscription (user_id, endpoint, p256dh, auth, user_agent) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (endpoint) DO UPDATE SET user_id = EXCLUDED.user_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth, user_agent = EXCLUDED.user_agent, fail_count = 0`,
  [user.id, b.endpoint, String(b.keys.p256dh).slice(0, 200), String(b.keys.auth).slice(0, 100), ua]);
  return json({ ok: true });
});
export const DELETE = authed(async (req, { user }) => {
  const b = await body(req);
  await q(`DELETE FROM rt.push_subscription WHERE user_id = $1 AND endpoint = $2`, [user.id, String(b.endpoint || '')]);
  return json({ ok: true });
});
