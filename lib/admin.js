import 'server-only';
import { one } from './db';

// Jumlah admin aktif (pemegang hak master_user) selain user tertentu
export async function otherActiveAdmins(userId) {
  const r = await one(`SELECT COUNT(*)::int AS n FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE u.active AND u.id <> $1 AND g.permissions ? 'master_user'`, [userId]);
  return r.n;
}
