import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Daftar golongan untuk pemilih di halaman Hak Akses Menu
export const GET = authed(async () => json(await q(`SELECT g.id, g.kode, g.nama, g.is_system,
  (SELECT COUNT(*)::int FROM users u WHERE u.group_id = g.id) AS jumlah_user FROM user_groups g ORDER BY g.is_system DESC, g.nama`)), 'master.iam.access');
