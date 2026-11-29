import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Pencarian user ringkas untuk halaman Hak Akses Menu / simulator
export const GET = authed(async req => {
  const s = `%${(req.nextUrl.searchParams.get('q') || '').toLowerCase()}%`;
  return json(await q(`SELECT u.id, u.username, u.nama, g.nama AS group_nama,
      (SELECT COUNT(*)::int FROM user_menu_overrides o WHERE o.user_id = u.id) AS overrides
    FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE lower(u.username || ' ' || u.nama || ' ' || u.nip) LIKE $1 ORDER BY u.nama LIMIT 50`, [s]));
}, { menu: 'master.iam.access', action: 'read' });
