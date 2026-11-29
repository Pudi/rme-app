import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Daftar perangkat (passkey) aktif milik pengguna
export const GET = authed(async (req, { user }) =>
  json(await q(`SELECT id, label AS device_name, created_at, last_used_at, backup_state
    FROM credentials WHERE user_id = $1 AND is_active ORDER BY created_at`, [user.id])));
