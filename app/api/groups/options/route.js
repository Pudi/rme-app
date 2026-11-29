import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Pilihan golongan untuk form Pengguna (cukup hak baca Pengguna)
export const GET = authed(async () => json(await q(`SELECT id, kode, nama, is_system FROM user_groups ORDER BY is_system DESC, nama`)),
  { menu: 'master.iam.users', action: 'read' });
