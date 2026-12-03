import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Pencarian user ringkas untuk halaman Hak Akses Menu / simulator
export const GET = authed(async req => {
  const s = `%${(req.nextUrl.searchParams.get('q') || '').toLowerCase()}%`;
  return json(await q(`SELECT u.id, u.username, u.nama, u.nip, g.nama AS group_nama, g.kode AS group_kode, g.is_system,
      COALESCE(u.gender, CASE WHEN u.nip ~ '^[0-9]{18}$' THEN CASE substr(u.nip, 15, 1) WHEN '1' THEN 'L' WHEN '2' THEN 'P' END END) AS gender,
      (EXTRACT(EPOCH FROM ph.updated_at) * 1000)::bigint AS photo_v,
      (SELECT COUNT(*)::int FROM user_menu_overrides o WHERE o.user_id = u.id) AS overrides
    FROM users u JOIN user_groups g ON g.id = u.group_id LEFT JOIN user_photos ph ON ph.user_id = u.id
    WHERE lower(u.username || ' ' || u.nama || ' ' || COALESCE(u.nip, '')) LIKE $1 ORDER BY u.nama LIMIT 50`, [s]));
}, { menu: 'master.iam.access', action: 'read' });
