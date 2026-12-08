import 'server-only';
import { json } from './http';
import { q, one } from './db';
import { AUTH } from './codes';
import { loadUser, ppdsAllowed, startSession, userView, TODAY_WIB } from './auth';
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
    const detail = await ppdsBlockReason(u);
    await notify(null, 'warning', `Login PPDS ditolak: ${u.username}`, detail);
    return authError(AUTH.PPDS_INACTIVE, 403, { detail });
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

/* Alasan spesifik penolakan PPDS (hanya ditampilkan setelah password terbukti benar) */
const PPDS_LABEL = { PENDING: 'menunggu aktivasi (Pending)', SUSPENDED: 'ditangguhkan', EXPIRED: 'sudah berakhir', REVOKED: 'dicabut' };
const tgl = d => new Date(`${d}T00:00:00+07:00`).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
export async function ppdsBlockReason(u) {
  if (!u.ppds_status) return 'Data peserta PPDS untuk akun ini belum terdaftar.';
  if (u.ppds_status !== 'ACTIVE') return `Status peserta PPDS Anda ${PPDS_LABEL[u.ppds_status] || u.ppds_status}.`;
  const next = await one(`SELECT start_date::text AS d FROM rotations WHERE user_id = $1 AND status = 'ACTIVE' AND start_date > ${TODAY_WIB} ORDER BY start_date LIMIT 1`, [u.id]);
  if (next) return `Rotasi Anda baru berlaku mulai ${tgl(next.d)}; login dapat dilakukan sejak tanggal tersebut.`;
  const last = await one(`SELECT end_date::text AS d FROM rotations WHERE user_id = $1 AND status = 'ACTIVE' ORDER BY end_date DESC LIMIT 1`, [u.id]);
  return last ? `Rotasi Anda telah berakhir pada ${tgl(last.d)} dan belum ada rotasi baru.` : 'Belum ada rotasi (unit & supervisor) yang ditetapkan untuk Anda.';
}
