import { authed, body, json, err } from '@/lib/http';
import { revokeAllSessions, setPassword, verifyPassword } from '@/lib/auth';
import { passwordProblems } from '@/lib/codes';
import { logAuth, notify } from '@/lib/security';

// Ganti password sendiri: kebijakan kekuatan, riwayat, cabut sesi lain, notifikasi
export const POST = authed(async (req, { user }) => {
  const { current = '', next = '' } = await body(req);
  if (!verifyPassword(String(current), user.password_hash)) return err('Password saat ini salah.');
  const problems = passwordProblems(String(next), user.username);
  if (problems.length) return err('Password baru belum memenuhi kebijakan: ' + problems.join(', ') + '.');
  const r = await setPassword(user.id, String(next));
  if (r.reused) return err('Password baru tidak boleh sama dengan 5 password terakhir.');
  await revokeAllSessions(user.id, true);
  await logAuth(req, { userId: user.id, username: user.username, method: 'PASSWORD', event: 'PASSWORD_CHANGE', status: 'SUCCESS' });
  await notify(user.id, 'info', 'Password diganti', 'Password akun Anda baru saja diganti. Sesi di perangkat lain telah diakhiri.');
  return json({ ok: true });
});
