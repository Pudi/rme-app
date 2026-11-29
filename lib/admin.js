import 'server-only';
import { q, one } from './db';

// Ganti penempatan unit user (many-to-many). Unit pertama dianggap unit utama.
export async function setUserUnits(userId, unitIds) {
  if (!Array.isArray(unitIds)) return;
  const ids = [...new Set(unitIds.map(Number).filter(Boolean))];
  await q('DELETE FROM user_units WHERE user_id = $1', [userId]);
  for (const [i, id] of ids.entries()) {
    await q('INSERT INTO user_units (user_id, unit_id, is_primary) SELECT $1, id, $3 FROM units WHERE id = $2 ON CONFLICT DO NOTHING', [userId, id, i === 0]);
  }
}

// Jumlah user aktif di golongan sistem (Administrator) selain user tertentu — minimal harus tersisa satu
export async function otherActiveAdmins(userId) {
  const r = await one(`SELECT COUNT(*)::int AS n FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE u.active AND u.id <> $1 AND g.is_system`, [userId]);
  return r.n;
}

/* Akun berhak istimewa: golongan sistem, atau golongannya boleh MENGUBAH pengguna / hak akses / kebijakan.
   Dipakai untuk aturan persetujuan petugas kedua pada pemulihan akun. */
export async function isPrivileged(userId) {
  const r = await one(`SELECT g.is_system OR EXISTS (
      SELECT 1 FROM role_menu_permissions p WHERE p.group_id = g.id AND p.can_write
        AND p.menu_code IN ('master.iam.users', 'master.iam.access', 'master.iam.policies', 'master.iam.roles')
    ) AS v FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = $1`, [userId]);
  return !!r?.v;
}

// Penerima notifikasi keamanan umum: golongan sistem atau yang boleh membaca Audit Login
export async function receivesSecurityAlerts(user) {
  const r = await one(`SELECT g.is_system OR EXISTS (SELECT 1 FROM role_menu_permissions p WHERE p.group_id = g.id
    AND p.menu_code = 'master.iam.audit' AND p.can_read) AS v FROM user_groups g WHERE g.id = $1`, [user.group_id]);
  return !!r?.v;
}
