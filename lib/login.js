import 'server-only';
import { json } from './http';
import { q } from './db';
import { AUTH } from './codes';
import { loadUser, ppdsAllowed, startSession, userView } from './auth';
import { authError, clearThrottle, logAuth, notify } from './security';

/* Langkah akhir setelah kredensial terbukti valid (password atau passkey).
   Pemeriksaan status dilakukan SETELAH kredensial valid agar tidak membocorkan keberadaan akun. */
export async function completeLogin(req, userRow, method, identifier) {
  const u = await loadUser(userRow.id);
  if (!u.active) {
    await logAuth(req, { userId: u.id, username: identifier, method, status: 'BLOCKED', code: AUTH.INACTIVE.code, reason: 'Akun nonaktif' });
    return authError(AUTH.INACTIVE, 403);
  }
  // Password default (aktivasi oleh admin) hanya berlaku terbatas dan wajib diganti
  if (u.must_change && u.temp_password_expires && new Date(u.temp_password_expires) < new Date()) {
    await logAuth(req, { userId: u.id, username: identifier, method, status: 'BLOCKED', code: AUTH.DEFAULT_EXPIRED.code, reason: 'Password default kedaluwarsa' });
    return authError(AUTH.DEFAULT_EXPIRED, 403);
  }
  if (!ppdsAllowed(u)) {
    await logAuth(req, { userId: u.id, username: identifier, method, status: 'BLOCKED', code: AUTH.PPDS_INACTIVE.code, reason: `PPDS status ${u.ppds_status || '-'}, rotasi berlaku: ${u.rotation_id ? 'ada' : 'tidak ada'}` });
    await notify(null, 'warning', `Login PPDS ditolak: ${u.username}`, 'Status peserta tidak aktif atau tidak ada rotasi yang berlaku hari ini.');
    return authError(AUTH.PPDS_INACTIVE, 403);
  }
  await clearThrottle(u);
  const sess = await startSession(u, method, req);
  await logAuth(req, { userId: u.id, username: u.username, method, status: 'SUCCESS', code: AUTH.OK.code });
  if (sess?.replaced) {
    await logAuth(req, { userId: u.id, username: u.username, method, event: 'SESSION_REPLACED', status: 'SUCCESS', code: 'AUTH-008',
      reason: `Kebijakan 1 perangkat: ${sess.replaced} sesi lain diakhiri (${sess.previous.join(', ')}) → ${sess.device}` });
    await q(`INSERT INTO notifications (user_id, level, title, message) VALUES ($1, 'warning', $2, $3)`, [u.id, 'Login di perangkat baru',
      `Akun Anda masuk dari ${sess.device}. Sesi di ${sess.previous.join(', ')} otomatis diakhiri (kebijakan 1 akun 1 perangkat). Jika bukan Anda, segera ganti password di Keamanan Saya.`]).catch(() => {});
  }
  return json({ ok: true, ...AUTH.OK, user: userView(u), redirect: u.must_change ? '/security' : '/dashboard' });
}
