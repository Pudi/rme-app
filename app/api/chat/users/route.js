import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

/* Direktori rekan kerja untuk Chat: status online (aplikasi terbuka ≤ 90 dtk terakhir), golongan, foto.
   ?q= cari nama/username/golongan · ?status=online|all · ?group=<kode> · ringkasan jumlah online per golongan */
const ONLINE = `(p.seen_at > now() - interval '90 seconds')`;
export const GET = authed(async (req, { user }) => {
  const sp = req.nextUrl.searchParams;
  const term = (sp.get('q') || '').toLowerCase().trim().slice(0, 60);
  const status = sp.get('status') === 'all' ? 'all' : sp.get('status') === 'online' ? 'online' : (term ? 'all' : 'online');
  const group = (sp.get('group') || '').slice(0, 40);
  const [rows, groups] = await Promise.all([
    q(`SELECT u.id, u.nama, u.gender, g.kode AS group_kode, g.nama AS group_nama, p.seen_at, ${ONLINE} AS online,
         CASE WHEN ph.updated_at IS NULL THEN NULL ELSE floor(extract(epoch FROM ph.updated_at))::bigint END AS photo_v
       FROM users u JOIN user_groups g ON g.id = u.group_id LEFT JOIN user_presence p ON p.user_id = u.id LEFT JOIN user_photos ph ON ph.user_id = u.id
       WHERE u.active AND u.id <> $1 AND u.password_hash IS NOT NULL
         AND ($2 = '' OR lower(u.nama || ' ' || u.username || ' ' || g.nama) LIKE '%' || $2 || '%')
         AND ($3 = 'all' OR ${ONLINE}) AND ($4 = '' OR g.kode = $4)
       ORDER BY ${ONLINE} DESC NULLS LAST, g.nama, u.nama LIMIT $5`, [user.id, term, status, group, status === 'online' ? 500 : 60]),
    q(`SELECT g.kode, g.nama, count(*) FILTER (WHERE ${ONLINE})::int AS online, count(*)::int AS total
       FROM users u JOIN user_groups g ON g.id = u.group_id LEFT JOIN user_presence p ON p.user_id = u.id
       WHERE u.active AND u.id <> $1 AND u.password_hash IS NOT NULL GROUP BY g.kode, g.nama HAVING count(*) > 0 ORDER BY count(*) FILTER (WHERE ${ONLINE}) DESC, g.nama`, [user.id]),
  ]);
  return json({ items: rows, groups, online: groups.reduce((a, g) => a + g.online, 0), status });
});
