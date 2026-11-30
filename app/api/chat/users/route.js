import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Direktori ringkas untuk memulai percakapan (nama & golongan saja)
export const GET = authed(async (req, { user }) => {
  const s = `%${(req.nextUrl.searchParams.get('q') || '').toLowerCase().trim()}%`;
  return json(await q(`SELECT u.id, u.nama, g.nama AS group_nama FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE u.active AND u.id <> $1 AND u.password_hash IS NOT NULL AND lower(u.nama || ' ' || u.username) LIKE $2 ORDER BY u.nama LIMIT 20`, [user.id, s]));
});
