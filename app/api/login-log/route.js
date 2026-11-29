import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Audit autentikasi: login, logout, pembatasan, pemulihan, passkey, aksi admin
export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const failedOnly = sp.get('failed') === '1';
  const event = sp.get('event') || '';
  return json(await q(`SELECT id, username, method, event_type, status, failure_code, reason, ip, created_at FROM login_log
    WHERE (NOT $1 OR status <> 'SUCCESS') AND ($2 = '' OR event_type LIKE $2 || '%')
    ORDER BY id DESC LIMIT 300`, [failedOnly, event]));
}, 'master.iam.audit');
