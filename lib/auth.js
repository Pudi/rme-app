import 'server-only';
import crypto from 'node:crypto';
import { cookies, headers } from 'next/headers';
import { after } from 'next/server';
import { cache } from 'react';
import { q, one } from './db';
import { bearerOf, verifyJwt } from './jwt';

export const SESSION_HOURS = 8;
// Timeout tidak aktif (penting untuk perangkat bersama di nurse station)
export const IDLE_MINUTES = Number(process.env.SESSION_IDLE_MINUTES || 30);
const COOKIE = 'rme_session';
export const sha = s => crypto.createHash('sha256').update(String(s)).digest('hex');
export const randomToken = (bytes = 32) => crypto.randomBytes(bytes).toString('base64url');

export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return `scrypt$${salt.toString('hex')}$${crypto.scryptSync(pw, salt, 64).toString('hex')}`;
}
export function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !hashHex) return false;
  const expect = Buffer.from(hashHex, 'hex');
  return crypto.timingSafeEqual(expect, crypto.scryptSync(String(pw), Buffer.from(saltHex, 'hex'), expect.length));
}
export const DUMMY_HASH = hashPassword('dummy-agar-waktu-respon-seragam');

/* Data user + golongan + status pembatasan + konteks PPDS (rotasi yang berlaku hari ini) */
export const USER_SELECT = `
  SELECT u.*, g.kode AS group_kode, g.nama AS group_nama, g.permissions, g.is_system AS group_is_system, ph.updated_at AS photo_at,
    (SELECT COUNT(*)::int FROM credentials c WHERE c.user_id = u.id AND c.is_active) AS fingerprints,
    (SELECT COALESCE(json_agg(json_build_object('id', x.id, 'kode', x.kode, 'nama', x.nama) ORDER BY x.nama), '[]')
       FROM user_units uu JOIN units x ON x.id = uu.unit_id WHERE uu.user_id = u.id) AS units,
    t.locked_until AS throttle_until,
    tr.status AS ppds_status, tr.program AS ppds_program, tr.tingkat AS ppds_tingkat, i.nama AS ppds_institusi,
    r.id AS rotation_id, r.start_date::text AS rotation_start, r.end_date::text AS rotation_end,
    un.nama AS rotation_unit, un.kode AS rotation_unit_kode, sv.nama AS supervisor_nama
  FROM users u
  JOIN user_groups g ON g.id = u.group_id
  LEFT JOIN auth_throttle t ON t.key = 'u:' || u.id
  LEFT JOIN trainees tr ON tr.user_id = u.id
  LEFT JOIN institutions i ON i.id = tr.institution_id
  LEFT JOIN LATERAL (
    SELECT * FROM rotations r WHERE r.user_id = u.id AND r.status = 'ACTIVE'
      AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN r.start_date AND r.end_date ORDER BY r.start_date DESC LIMIT 1
  ) r ON true
  LEFT JOIN units un ON un.id = r.unit_id
  LEFT JOIN users sv ON sv.id = r.supervisor_user_id
  LEFT JOIN user_photos ph ON ph.user_id = u.id`;

// Tanggal "hari ini" mengikuti WIB (server DB memakai UTC; tanpa ini rotasi yang mulai hari ini baru berlaku pukul 07.00 WIB)
export const TODAY_WIB = "(now() AT TIME ZONE 'Asia/Jakarta')::date";

export const loadUser = id => one(`${USER_SELECT} WHERE u.id = $1`, [id]);

// PPDS hanya boleh masuk bila status peserta ACTIVE dan ada rotasi yang berlaku hari ini (fail-safe)
export const ppdsAllowed = u => u.user_type !== 'PPDS' || (u.ppds_status === 'ACTIVE' && !!u.rotation_id);

// Data user yang aman dikirim ke browser
/* NIP ASN 18 digit: digit ke-15 = jenis kelamin (1 = L, 2 = P) */
export const genderFromNip = nip => (/^\d{18}$/.test(nip || '') ? ({ 1: 'L', 2: 'P' })[nip[14]] || null : null);
export function userView(u) {
  return {
    gender: u.gender || genderFromNip(u.nip), gender_from_nip: !u.gender && !!genderFromNip(u.nip),
    photo_v: u.photo_at ? new Date(u.photo_at).getTime() : null,
    sdm_pegawai_id: u.sdm_pegawai_id ?? null, billing_pegawai_id: u.billing_pegawai_id ?? null, simrs_roles: u.simrs_roles || [],
    id: u.id, username: u.username, nama: u.nama, nip: u.nip, email: u.email, phone: u.phone,
    email_verified: !!u.email_verified_at, phone_verified: !!u.phone_verified_at,
    group_id: u.group_id, group_kode: u.group_kode, group_nama: u.group_nama,
    permissions: u.permissions || [], active: u.active, must_change: u.must_change,
    activated: !!u.password_hash, user_type: u.user_type,
    locked: !!u.throttle_until && new Date(u.throttle_until) > new Date(),
    fingerprints: u.fingerprints ?? 0, last_login: u.last_login, created_at: u.created_at, units: u.units || [],
    ppds: u.user_type === 'PPDS' ? {
      status: u.ppds_status, program: u.ppds_program, tingkat: u.ppds_tingkat, institusi: u.ppds_institusi,
      rotation: u.rotation_id ? { unit: u.rotation_unit, start: u.rotation_start, end: u.rotation_end, supervisor: u.supervisor_nama } : null,
    } : null,
  };
}

/* Sesi aktif. touch=false untuk permintaan latar belakang (polling notifikasi)
   agar tidak memperpanjang timeout tidak aktif. */
/* Satu perjalanan ke database: sesi + data user + override hak (dipakai getAccess).
   last_seen_at diperbarui maks. sekali per menit dan dijalankan setelah respons dikirim (idle timeout tetap akurat ±1 menit). */
const SESSION_USER_SQL = USER_SELECT.replace('\n  FROM users u', `,
    s.method AS session_method, s.token_hash AS session_token_hash, (s.last_seen_at < now() - interval '60 seconds') AS session_stale,
    (SELECT COALESCE(json_agg(o), '[]') FROM user_menu_overrides o WHERE o.user_id = u.id
       AND (o.valid_from IS NULL OR o.valid_from <= current_date) AND (o.valid_until IS NULL OR o.valid_until >= current_date)) AS access_overrides
  FROM sessions s JOIN users u ON u.id = s.user_id`) + `
  WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires > now() AND s.last_seen_at > now() - make_interval(mins => $2)
    AND (COALESCE(s.method, '') = 'JWT') = $3`;
// jwt=true: sesi REST (Bearer) — tidak dapat dipakai sebagai cookie, dan sebaliknya
const sessionLookup = cache(async (tokenHash, touch, jwt = false) => {
  const u = await one(SESSION_USER_SQL, [tokenHash, IDLE_MINUTES, jwt]);
  if (!u || !u.active || !ppdsAllowed(u)) return null;
  if (touch && u.session_stale) {
    const doTouch = () => q('UPDATE sessions SET last_seen_at = now() WHERE token_hash = $1', [tokenHash]).catch(() => {});
    try { after(doTouch); } catch { await doTouch(); }
  }
  return u;
});
export async function currentUser({ touch = true } = {}) {
  const token = (await cookies()).get(COOKIE)?.value;
  let u = token ? await sessionLookup(sha(token), touch) : null;
  if (!u) {
    // REST: Authorization: Bearer <JWT>; klaim sid = hash sesi di tabel sessions (bisa dicabut kapan saja)
    const p = verifyJwt(bearerOf((await headers()).get('authorization')));
    if (p) { u = await sessionLookup(p.sid, touch, true); if (u && String(u.id) !== String(p.sub)) u = null; }
  }
  return u ? { ...u, units: u.units, access_overrides: u.access_overrides } : null;
}
export const hasBearer = async () => !!bearerOf((await headers()).get('authorization'));

/* cookie=false: sesi REST/JWT — token mentah dikembalikan (dipakai sebagai refresh token), tidak dipasang sebagai cookie */
export async function startSession(user, method, req, { cookie = true } = {}) {
  const token = randomToken();
  const h = req?.headers || (await headers());
  await q(`DELETE FROM sessions WHERE expires < now() - interval '7 days'`);
  await q(`INSERT INTO sessions (token_hash, user_id, method, expires, ip, user_agent)
    VALUES ($1, $2, $3, now() + make_interval(hours => $4), $5, $6)`,
    [sha(token), user.id, method, SESSION_HOURS, (h.get('x-forwarded-for') || '').split(',')[0].trim(), (h.get('user-agent') || '').slice(0, 300)]);
  await q('UPDATE users SET last_login = now() WHERE id = $1', [user.id]);
  // Kebijakan 1 akun = 1 perangkat aktif: sesi lain milik user ini diakhiri (perangkat lama otomatis keluar)
  const ua = (h.get('user-agent') || '').slice(0, 300), ip = (h.get('x-forwarded-for') || '').split(',')[0].trim();
  const replaced = await q(`UPDATE sessions SET revoked_at = now(), revoke_reason = 'REPLACED', replaced_by_ua = $3, replaced_by_ip = $4
    WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $2 AND expires > now() RETURNING user_agent`, [user.id, sha(token), ua, ip]);
  if (cookie) (await cookies()).set(COOKIE, token, {
    httpOnly: true, sameSite: 'strict', path: '/', maxAge: SESSION_HOURS * 3600,
    secure: process.env.NODE_ENV === 'production',
  });
  return { token, replaced: replaced.length, device: deviceName(ua), previous: replaced.map(r => deviceName(r.user_agent)) };
}

/* Nama perangkat ringkas dari user-agent (untuk notifikasi; bukan identifikasi pasti) */
export function deviceName(ua = '') {
  const os = /Android/i.test(ua) ? 'Android' : /iPhone|iPad|iPod/i.test(ua) ? 'iPhone/iPad' : /Windows/i.test(ua) ? 'Windows' : /Mac OS X|Macintosh/i.test(ua) ? 'macOS' : /Linux/i.test(ua) ? 'Linux' : 'perangkat lain';
  const br = /Edg\//.test(ua) ? 'Edge' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'browser';
  return `${br} · ${os}`;
}
/* Alasan sesi pada cookie ini berakhir (untuk pesan yang tepat di perangkat lama) */
export async function sessionEndReason() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  const s = await one(`SELECT revoke_reason, revoked_at, replaced_by_ua FROM sessions WHERE token_hash = $1`, [sha(token)]);
  if (s?.revoke_reason === 'REPLACED') return { reason: 'REPLACED', at: s.revoked_at, device: deviceName(s.replaced_by_ua || '') };
  return null;
}

export async function endSession() {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (token) await q('UPDATE sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL', [sha(token)]);
  jar.delete(COOKIE);
}

export async function revokeAllSessions(userId, exceptCurrent = false) {
  const token = exceptCurrent ? (await cookies()).get(COOKIE)?.value : null;
  await q(`UPDATE sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL AND ($2::text IS NULL OR token_hash <> $2)`,
    [userId, token ? sha(token) : null]);
}

/* Simpan password baru: cek riwayat (5 terakhir), simpan riwayat, tandai waktu perubahan */
export async function setPassword(userId, newPw) {
  const hist = await q(`(SELECT password_hash FROM users WHERE id = $1 AND password_hash IS NOT NULL)
    UNION ALL (SELECT password_hash FROM password_history WHERE user_id = $1 ORDER BY id DESC LIMIT 5)`, [userId]);
  if (hist.some(h => verifyPassword(newPw, h.password_hash))) return { reused: true };
  const cur = await one('SELECT password_hash FROM users WHERE id = $1', [userId]);
  if (cur?.password_hash) await q('INSERT INTO password_history (user_id, password_hash) VALUES ($1, $2)', [userId, cur.password_hash]);
  await q(`UPDATE users SET password_hash = $1, must_change = false, temp_password_expires = NULL, password_changed_at = now(), updated_at = now() WHERE id = $2`,
    [hashPassword(newPw), userId]);
  await q(`DELETE FROM auth_throttle WHERE key = 'u:' || $1`, [String(userId)]);
  return { ok: true };
}
