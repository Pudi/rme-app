import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { hashPassword } from '@/lib/auth';

// Aksi admin: reset-password | unlock | reset-biometric
export const POST = authed(async (req, { params }) => {
  const id = Number(params.id);
  if (!(await one('SELECT 1 FROM users WHERE id = $1', [id]))) return err('User tidak ditemukan.', 404);
  switch (params.action) {
    case 'reset-password': {
      const pw = String((await body(req)).password || '');
      if (pw.length < 8) return err('Password minimal 8 karakter.');
      await q('UPDATE users SET password_hash=$1, must_change=true, failed_count=0, locked_until=NULL WHERE id=$2', [hashPassword(pw), id]);
      await q('DELETE FROM sessions WHERE user_id = $1', [id]);
      break;
    }
    case 'unlock':
      await q('UPDATE users SET failed_count = 0, locked_until = NULL WHERE id = $1', [id]);
      break;
    case 'reset-biometric':
      await q('UPDATE users SET face_descriptor = NULL WHERE id = $1', [id]);
      await q('DELETE FROM credentials WHERE user_id = $1', [id]);
      break;
    default:
      return err('Aksi tidak dikenal.', 404);
  }
  return json({ ok: true });
}, 'master_user');
