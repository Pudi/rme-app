import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

export const GET = authed(async req => {
  const failedOnly = req.nextUrl.searchParams.get('failed') === '1';
  return json(await q(`SELECT id, username, method, success, reason, ip, created_at FROM login_log
    WHERE NOT $1 OR NOT success ORDER BY id DESC LIMIT 200`, [failedOnly]));
}, 'master_user');
