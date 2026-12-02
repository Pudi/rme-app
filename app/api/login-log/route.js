import { authed, json } from '@/lib/http';
import { q, one } from '@/lib/db';

/* Audit autentikasi: login, logout, pembatasan, pemulihan, passkey, aksi admin.
   view=summary → ringkasan periode + akun/IP dengan kegagalan terbanyak; selain itu daftar berhalaman. */
const PERIOD = { '1': '1 day', '7': '7 days', '30': '30 days' };
const CATS = {
  LOGIN: ['LOGIN', 'REAUTH', 'SESSION_REPLACED'], LOGOUT: ['LOGOUT'], LOCKOUT: ['LOCKOUT'], RECOVERY: ['RECOVERY'], PASSWORD: ['PASSWORD'],
  PASSKEY: ['PASSKEY'], PPDS: ['PPDS'], ADMIN: ['ACCESS', 'MENU', 'POLICY', 'ROLE', 'UNIT', 'HELP', 'CONTACT'], USER: ['USER'],
};

function where(sp, { withStatus = true } = {}) {
  const w = []; const p = [];
  const period = PERIOD[sp.get('period')];
  if (period) { p.push(period); w.push(`l.created_at >= now() - $${p.length}::interval`); }
  const cat = CATS[sp.get('event')];
  if (cat) { p.push(cat.map(c => `${c}%`)); w.push(`l.event_type LIKE ANY($${p.length}::text[])`); }
  const st = sp.get('status');
  if (withStatus && ['SUCCESS', 'FAILED', 'BLOCKED'].includes(st)) { p.push(st); w.push(`l.status = $${p.length}`); }
  if (withStatus && sp.get('failed') === '1') w.push(`l.status <> 'SUCCESS'`);
  const term = (sp.get('q') || '').trim();
  if (term) { p.push(`%${term}%`); w.push(`(l.username ILIKE $${p.length} OR u.username ILIKE $${p.length} OR u.nama ILIKE $${p.length} OR l.ip ILIKE $${p.length} OR l.reason ILIKE $${p.length} OR l.failure_code ILIKE $${p.length})`); }
  return { sql: w.length ? `WHERE ${w.join(' AND ')}` : '', p };
}
const FROM = 'FROM login_log l LEFT JOIN users u ON u.id = l.user_id';

export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  if (sp.get('view') === 'summary') {
    const { sql, p } = where(sp, { withStatus: false });
    const fail = `${sql ? `${sql} AND` : 'WHERE'} l.status <> 'SUCCESS'`;
    const [k, accounts, ips] = await Promise.all([
      one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE l.status = 'SUCCESS')::int AS success, count(*) FILTER (WHERE l.status = 'FAILED')::int AS failed,
          count(*) FILTER (WHERE l.status = 'BLOCKED')::int AS blocked, count(DISTINCT COALESCE(l.user_id::text, NULLIF(l.username, '')))::int AS accounts,
          count(DISTINCT NULLIF(l.ip, ''))::int AS ips, max(l.created_at) AS last_at ${FROM} ${sql}`, p),
      q(`SELECT x.username, max(x.nama) AS nama, count(*)::int AS n, max(x.created_at) AS last_at
         FROM (SELECT COALESCE(NULLIF(l.username, ''), u.username) AS username, u.nama, l.created_at ${FROM} ${fail}) x
         WHERE x.username IS NOT NULL GROUP BY 1 ORDER BY n DESC, last_at DESC LIMIT 5`, p),
      q(`SELECT l.ip, count(*)::int AS n, count(DISTINCT COALESCE(NULLIF(l.username, ''), u.username))::int AS accounts, max(l.created_at) AS last_at
         ${FROM} ${fail} AND l.ip <> '' GROUP BY 1 ORDER BY n DESC, last_at DESC LIMIT 5`, p),
    ]);
    return json({ ...k, accounts_top: accounts, ips_top: ips });
  }
  const page = Math.max(1, Number(sp.get('page')) || 1), size = 40;
  const { sql, p } = where(sp);
  const [{ total }, rows] = await Promise.all([
    one(`SELECT count(*)::int AS total ${FROM} ${sql}`, p),
    q(`SELECT l.id, COALESCE(NULLIF(l.username, ''), u.username, '') AS username, u.nama, l.user_id, l.method, l.event_type, l.status, l.failure_code, l.reason, l.ip, l.ua, l.created_at
       ${FROM} ${sql} ORDER BY l.id DESC LIMIT ${size} OFFSET ${(page - 1) * size}`, p),
  ]);
  return json({ rows, total, page, size });
}, 'master.iam.audit');
