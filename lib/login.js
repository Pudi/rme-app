import 'server-only';
import { json } from './http';
import { q, one } from './db';
import { AUTH } from './codes';
import { loadUser, ppdsAllowed, startSession, userView, TODAY_WIB, DUMMY_HASH, verifyPassword, sha, randomToken, SESSION_HOURS, IDLE_MINUTES } from './auth';
import { signJwt, ACCESS_TTL } from './jwt';
import { authError, clearThrottle, failureResponse, findUser, logAuth, notify, rateLimited, registerFailure, throttleBlocked, throttleKey } from './security';

/* Langkah akhir setelah kredensial terbukti valid (password atau passkey).
   Pemeriksaan status dilakukan SETELAH kredensial valid agar tidak membocorkan keberadaan akun. */
export async function completeLogin(req, userRow, method, identifier, { jwt = false } = {}) {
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
  // REST/JWT: password default/wajib ganti harus diselesaikan lewat aplikasi web dulu
  if (jwt && u.must_change) {
    await logAuth(req, { userId: u.id, username: identifier, method, status: 'BLOCKED', code: AUTH.MUST_CHANGE.code, reason: 'Password wajib diganti (login API)' });
    return authError(AUTH.MUST_CHANGE, 403);
  }
  await clearThrottle(u);
  const sess = await startSession(u, method, req, { cookie: !jwt });
  await logAuth(req, { userId: u.id, username: u.username, method, status: 'SUCCESS', code: AUTH.OK.code });
  if (sess?.replaced) {
    await logAuth(req, { userId: u.id, username: u.username, method, event: 'SESSION_REPLACED', status: 'SUCCESS', code: 'AUTH-008',
      reason: `Kebijakan 1 perangkat: ${sess.replaced} sesi lain diakhiri (${sess.previous.join(', ')}) → ${sess.device}` });
    await q(`INSERT INTO notifications (user_id, level, title, message) VALUES ($1, 'warning', $2, $3)`, [u.id, 'Login di perangkat baru',
      `Akun Anda masuk dari ${sess.device}. Sesi di ${sess.previous.join(', ')} otomatis diakhiri (kebijakan 1 akun 1 perangkat). Jika bukan Anda, segera ganti password di Keamanan Saya.`]).catch(() => {});
  }
  if (jwt) return json({ ok: true, code: AUTH.OK.code, ...issueTokens(u, sess.token), user: userView(u) });
  return json({ ok: true, ...AUTH.OK, user: userView(u), redirect: u.must_change ? '/security' : '/dashboard' });
}

/* Login password bersama untuk web (cookie) & REST (JWT): pembatasan laju, throttle progresif,
   waktu respons seragam, dan pesan gagal identik untuk akun tidak ada / password salah. */
export async function passwordLogin(req, { username = '', password = '' } = {}, { jwt = false } = {}) {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const identifier = String(username).trim().slice(0, 100);
  if (!identifier || !password) return authError(AUTH.INVALID, 400);
  const method = jwt ? 'JWT' : 'PASSWORD';
  const user = await findUser(identifier);
  const key = throttleKey(user, identifier);
  const wait = await throttleBlocked(key);
  if (wait) {
    await logAuth(req, { userId: user?.id, username: identifier, method, status: 'BLOCKED', code: AUTH.LIMITED.code, reason: 'Sedang dibatasi' });
    return authError(AUTH.LIMITED, 423, { menit: wait });
  }
  // Selalu hitung hash agar waktu respons sama untuk akun ada / tidak ada / belum aktivasi
  const ok = verifyPassword(String(password), user?.password_hash || DUMMY_HASH) && !!user?.password_hash;
  if (!ok) {
    const mins = await registerFailure(req, { user, identifier, method, reason: 'Kredensial tidak sesuai' });
    return failureResponse(mins);
  }
  return completeLogin(req, user, method, identifier, { jwt });
}

/* Token REST: access token JWT (klaim sid = hash sesi) + refresh token opak (= token sesi mentah, disimpan sebagai hash).
   Sesi tetap tunduk pada kebijakan yang sama: 1 akun 1 perangkat, timeout tidak aktif, maks. SESSION_HOURS, bisa dicabut admin. */
export function issueTokens(u, rawSessionToken) {
  const { token, payload } = signJwt({ sub: String(u.id), sid: sha(rawSessionToken), username: u.username, grp: u.group_kode || null });
  return { token_type: 'Bearer', access_token: token, expires_in: payload.exp - payload.iat, expires_at: new Date(payload.exp * 1000).toISOString(),
    refresh_token: rawSessionToken, refresh_idle_minutes: IDLE_MINUTES, session_max_hours: SESSION_HOURS };
}

/* Rotasi refresh token. Token lama yang dipakai ulang (setelah dirotasi) dianggap bocor → sesi dicabut. */
export async function refreshTokens(req, refreshToken) {
  const limited = await rateLimited(req);
  if (limited) return limited;
  const rt = String(refreshToken || '');
  if (rt.length < 20 || rt.length > 200) return authError(AUTH.TOKEN_INVALID, 401);
  const h = sha(rt);
  const next = randomToken();
  const s = await one(`UPDATE sessions SET token_hash = $2, refresh_prev_hash = $1, last_seen_at = now()
    WHERE token_hash = $1 AND method = 'JWT' AND revoked_at IS NULL AND expires > now() AND last_seen_at > now() - make_interval(mins => $3)
    RETURNING user_id`, [h, sha(next), IDLE_MINUTES]);
  if (!s) {
    const reused = await one(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'REFRESH_REUSE' WHERE refresh_prev_hash = $1 AND revoked_at IS NULL RETURNING user_id`, [h]);
    if (reused) {
      await logAuth(req, { userId: reused.user_id, method: 'JWT', event: 'TOKEN_REUSE', status: 'BLOCKED', code: AUTH.TOKEN_INVALID.code, reason: 'Refresh token lama dipakai ulang; sesi dicabut' });
      await notify(reused.user_id, 'warning', 'Sesi API diakhiri', 'Refresh token lama dipakai ulang sehingga sesi API diakhiri demi keamanan. Jika bukan Anda, segera ganti password.').catch(() => {});
    }
    return authError(AUTH.TOKEN_INVALID, 401);
  }
  const u = await loadUser(s.user_id);
  if (!u?.active || !ppdsAllowed(u)) {
    await q(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'INACTIVE' WHERE token_hash = $1`, [sha(next)]);
    return authError(AUTH.TOKEN_INVALID, 401);
  }
  await logAuth(req, { userId: u.id, username: u.username, method: 'JWT', event: 'TOKEN_REFRESH', status: 'SUCCESS', code: AUTH.OK.code });
  return json({ ok: true, ...issueTokens(u, next) });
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
