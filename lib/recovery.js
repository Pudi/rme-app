import 'server-only';
import crypto from 'node:crypto';
import { q, one } from './db';
import { randomToken, revokeAllSessions, setPassword, sha } from './auth';
import { passwordProblems } from './codes';
import { channelAvailable, decoyHints, maskEmail, maskPhone, normalizePhone, sendMessage } from './delivery';
import { findUser, logAuth, notify } from './security';
import { rpInfo } from './http';

export const OTP_MINUTES = 5;          // OTP berlaku 5 menit
export const OTP_MAX_ATTEMPTS = 5;     // maks. 5 percobaan per transaksi
const OTP_MAX_SENDS = 3;               // kirim ulang per transaksi
const REQ_MINUTES = 15;                // umur satu transaksi pemulihan mandiri
const RESET_TOKEN_MINUTES = 15;        // setelah OTP valid
const HELPDESK_TOKEN_HOURS = 24;       // tautan/kode dari Helpdesk

const otpHash = (rid, otp) => sha(`${rid}:${otp}`);
const verifiedDest = (u, ch) => (ch === 'email' ? (u?.email_verified_at && u.email) : (u?.phone_verified_at && u.phone)) || null;

/* 1) Mulai: selalu kembalikan bentuk respons yang sama (tidak membocorkan keberadaan akun) */
export async function startRecovery(req, identifier) {
  const user = await findUser(identifier);
  const id = crypto.randomUUID();
  await q(`INSERT INTO password_reset_requests (id, user_id, source, ip) VALUES ($1, $2, 'SELF', $3)`,
    [id, user?.id ?? null, (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()]);
  await logAuth(req, { userId: user?.id, username: identifier, method: 'RECOVERY', event: 'RECOVERY_START', status: 'SUCCESS' });
  const decoy = decoyHints(identifier);
  return {
    requestId: id,
    channels: [
      { id: 'email', label: 'Email terdaftar', hint: verifiedDest(user, 'email') ? maskEmail(user.email) : decoy.email, available: channelAvailable('email') },
      { id: 'phone', label: 'Nomor HP terdaftar (WhatsApp/SMS)', hint: verifiedDest(user, 'phone') ? maskPhone(user.phone) : decoy.phone, available: channelAvailable('phone') },
    ],
  };
}

/* 2) Kirim OTP ke kanal terverifikasi. Kanal tidak terverifikasi/akun tidak ada: tidak mengirim apa pun,
      namun respons tetap sama. */
export async function sendRecoveryOtp(req, requestId, channel) {
  if (!['email', 'phone'].includes(channel)) return { error: 'Kanal tidak valid.' };
  if (!channelAvailable(channel)) return { error: 'Layanan pengiriman kode untuk kanal ini belum tersedia. Hubungi Helpdesk IT.' };
  const r = await one(`SELECT * FROM password_reset_requests WHERE id = $1 AND source = 'SELF'
    AND status IN ('STARTED','OTP_SENT') AND created_at > now() - make_interval(mins => $2)`, [String(requestId), REQ_MINUTES]);
  if (!r) return { error: 'Sesi pemulihan kedaluwarsa. Mulai ulang dari awal.', expired: true };
  const sends = await one(`SELECT COUNT(*)::int AS n FROM login_log WHERE event_type = 'RECOVERY_OTP_SEND' AND reason = $1`, [r.id]);
  if (sends.n >= OTP_MAX_SENDS) return { error: 'Batas kirim ulang kode tercapai. Mulai ulang beberapa saat lagi atau hubungi Helpdesk IT.' };
  if (r.user_id) {
    const perHour = await one(`SELECT COUNT(*)::int AS n FROM login_log WHERE event_type = 'RECOVERY_OTP_SEND' AND user_id = $1 AND created_at > now() - interval '1 hour'`, [r.user_id]);
    if (perHour.n >= 5) return { error: 'Terlalu banyak permintaan kode untuk akun ini. Coba lagi dalam 1 jam.' };
  }
  const otp = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await q(`UPDATE password_reset_requests SET channel = $2, otp_hash = $3, otp_expires = now() + make_interval(mins => $4),
    otp_attempts = 0, status = 'OTP_SENT' WHERE id = $1`, [r.id, channel, otpHash(r.id, otp), OTP_MINUTES]);
  const user = r.user_id ? await one('SELECT * FROM users WHERE id = $1', [r.user_id]) : null;
  const dest = verifiedDest(user, channel);
  let echo;
  if (dest) {
    const res = await sendMessage(channel, channel === 'phone' ? normalizePhone(dest) : dest, 'Kode pemulihan akun RME NOTOPURO',
      `Kode pemulihan akun RME Anda: ${otp}\nBerlaku ${OTP_MINUTES} menit dan hanya untuk satu kali penggunaan.\nJangan berikan kode ini kepada siapa pun, termasuk petugas.`);
    echo = res.echo;
  }
  await q(`INSERT INTO login_log (user_id, username, method, success, reason, ip, event_type, status) VALUES ($1, '', $2, true, $3, $4, 'RECOVERY_OTP_SEND', 'SUCCESS')`,
    [r.user_id, channel, r.id, (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()]);
  return { ok: true, expiresInMinutes: OTP_MINUTES, ...(echo ? { devEcho: echo } : {}) };
}

/* 3) Verifikasi OTP -> token reset sekali pakai */
export async function verifyRecoveryOtp(req, requestId, otp) {
  const r = await one(`SELECT * FROM password_reset_requests WHERE id = $1 AND source = 'SELF' AND status = 'OTP_SENT'`, [String(requestId)]);
  if (!r) return { error: 'Sesi pemulihan tidak valid. Mulai ulang.', expired: true };
  if (new Date(r.otp_expires) < new Date()) {
    await q(`UPDATE password_reset_requests SET status = 'EXPIRED', otp_hash = NULL WHERE id = $1`, [r.id]);
    return { error: 'Kode sudah kedaluwarsa. Minta kode baru.', expired: true };
  }
  const attempts = r.otp_attempts + 1;
  const match = r.user_id && r.otp_hash && crypto.timingSafeEqual(Buffer.from(r.otp_hash), Buffer.from(otpHash(r.id, String(otp || '').trim())));
  if (!match) {
    const locked = attempts >= OTP_MAX_ATTEMPTS;
    await q(`UPDATE password_reset_requests SET otp_attempts = $2, status = CASE WHEN $3 THEN 'LOCKED' ELSE status END,
      otp_hash = CASE WHEN $3 THEN NULL ELSE otp_hash END WHERE id = $1`, [r.id, attempts, locked]);
    await logAuth(req, { userId: r.user_id, method: 'RECOVERY', event: 'RECOVERY_OTP_VERIFY', status: 'FAILED', reason: `percobaan ${attempts}` });
    if (locked && r.user_id) await notify(r.user_id, 'danger', 'Percobaan pemulihan akun diblokir', 'Kode pemulihan salah 5 kali. Jika bukan Anda, segera hubungi Helpdesk IT.');
    return locked ? { error: 'Kode salah 5 kali. Transaksi diblokir, mulai ulang.', expired: true } : { error: `Kode tidak sesuai. Sisa percobaan: ${OTP_MAX_ATTEMPTS - attempts}.` };
  }
  const token = randomToken();
  await q(`UPDATE password_reset_requests SET status = 'VERIFIED', otp_hash = NULL, otp_attempts = $2,
    token_hash = $3, token_expires = now() + make_interval(mins => $4) WHERE id = $1`, [r.id, attempts, sha(token), RESET_TOKEN_MINUTES]);
  await logAuth(req, { userId: r.user_id, method: 'RECOVERY', event: 'RECOVERY_OTP_VERIFY', status: 'SUCCESS' });
  return { ok: true, resetToken: token };
}

/* Cek token (tautan Helpdesk / kode aktivasi / token setelah OTP) */
export async function findValidToken(token) {
  // Kode serah langsung (12 karakter, tidak peka huruf besar/kecil) atau token tautan (base64url, peka huruf)
  const raw = String(token || '').trim();
  const t = /^[A-Za-z0-9]{4}(-?[A-Za-z0-9]{4}){2}$/.test(raw) ? raw.replace(/-/g, '').toUpperCase() : raw;
  if (t.length < 12) return null;
  return one(`SELECT r.*, u.username, u.nama, u.password_hash IS NULL AS is_activation FROM password_reset_requests r
    JOIN users u ON u.id = r.user_id
    WHERE r.token_hash = $1 AND r.status = 'VERIFIED' AND r.token_expires > now()`, [sha(t)]);
}

/* 4) Simpan password baru */
export async function completeReset(req, token, password) {
  const r = await findValidToken(token);
  if (!r) return { error: 'Tautan/kode tidak valid atau sudah kedaluwarsa. Ajukan pemulihan ulang.', expired: true };
  const problems = passwordProblems(String(password), r.username);
  if (problems.length) return { error: 'Password belum memenuhi kebijakan: ' + problems.join(', ') + '.' };
  const s = await setPassword(r.user_id, String(password));
  if (s.reused) return { error: 'Password baru tidak boleh sama dengan 5 password terakhir.' };
  // Token sekali pakai; batalkan juga permintaan pemulihan lain yang masih terbuka
  await q(`UPDATE password_reset_requests SET status = 'COMPLETED', completed_at = now(), token_hash = NULL WHERE id = $1`, [r.id]);
  await q(`UPDATE password_reset_requests SET status = 'EXPIRED', token_hash = NULL, otp_hash = NULL
    WHERE user_id = $1 AND id <> $2 AND status IN ('STARTED','OTP_SENT','VERIFIED')`, [r.user_id, r.id]);
  if (r.case_id) await q(`UPDATE account_recovery_cases SET status = 'COMPLETED', resolved_at = now() WHERE id = $1`, [r.case_id]);
  await revokeAllSessions(r.user_id);
  const event = r.is_activation ? 'ACCOUNT_ACTIVATED' : 'PASSWORD_RESET';
  await logAuth(req, { userId: r.user_id, username: r.username, method: r.source === 'HELPDESK' ? 'HELPDESK' : 'RECOVERY', event, status: 'SUCCESS' });
  const msg = r.is_activation ? 'Akun RME Anda telah diaktivasi dan password dibuat.' : 'Password akun RME Anda telah diganti melalui proses pemulihan. Semua sesi lama telah diakhiri. Jika bukan Anda, segera hubungi Helpdesk IT.';
  await notify(r.user_id, 'info', r.is_activation ? 'Akun diaktivasi' : 'Password dipulihkan', msg);
  const u = await one('SELECT * FROM users WHERE id = $1', [r.user_id]);
  for (const ch of ['email', 'phone']) {
    const dest = verifiedDest(u, ch);
    if (dest && channelAvailable(ch)) await sendMessage(ch, ch === 'phone' ? normalizePhone(dest) : dest, 'Pemberitahuan keamanan akun RME', msg);
  }
  return { ok: true, activation: r.is_activation };
}

/* Helpdesk: terbitkan tautan (email/HP) atau kode serah langsung. Petugas tidak pernah menentukan password. */
export async function issueHelpdeskRecovery(req, caseRow) {
  const u = await one('SELECT * FROM users WHERE id = $1', [caseRow.user_id]);
  const inPerson = caseRow.delivery === 'in_person';
  // Kode serah langsung: 12 karakter tanpa huruf ambigu, dikelompokkan agar mudah dibacakan
  const raw = inPerson
    ? Array.from(crypto.randomBytes(12), b => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[b % 31]).join('')
    : randomToken();
  await q(`UPDATE password_reset_requests SET status = 'EXPIRED', token_hash = NULL, otp_hash = NULL
    WHERE user_id = $1 AND status IN ('STARTED','OTP_SENT','VERIFIED')`, [u.id]);
  await q(`INSERT INTO password_reset_requests (id, user_id, source, channel, token_hash, token_expires, status, case_id, ip)
    VALUES ($1, $2, 'HELPDESK', $3, $4, now() + make_interval(hours => $5), 'VERIFIED', $6, $7)`,
    [crypto.randomUUID(), u.id, caseRow.delivery, sha(raw), HELPDESK_TOKEN_HOURS, caseRow.id, (req.headers.get('x-forwarded-for') || '').split(',')[0].trim()]);
  await q(`UPDATE account_recovery_cases SET status = 'ISSUED' WHERE id = $1`, [caseRow.id]);
  const activation = !u.password_hash;
  if (inPerson) return { code: raw.match(/.{1,4}/g).join('-'), hours: HELPDESK_TOKEN_HOURS, activation };
  const dest = verifiedDest(u, caseRow.delivery);
  const link = `${rpInfo(req).origin}/reset-password?token=${raw}`;
  const res = await sendMessage(caseRow.delivery, caseRow.delivery === 'phone' ? normalizePhone(dest) : dest,
    activation ? 'Aktivasi akun RME NOTOPURO' : 'Pemulihan akun RME NOTOPURO',
    `${activation ? 'Akun RME Anda telah dibuat.' : 'Helpdesk IT memproses pemulihan akun RME Anda.'}\nBuat password Anda sendiri melalui tautan berikut (berlaku ${HELPDESK_TOKEN_HOURS} jam, sekali pakai):\n${link}\nAbaikan pesan ini jika Anda tidak mengajukan pemulihan.`);
  return { sent: res.ok, hours: HELPDESK_TOKEN_HOURS, activation, ...(res.echo ? { devEcho: link } : {}) };
}
export { verifiedDest };
