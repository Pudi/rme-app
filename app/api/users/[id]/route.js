import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { otherActiveAdmins, setUserUnits } from '@/lib/admin';
import { revokeAllSessions } from '@/lib/auth';
import { logAuth } from '@/lib/security';
import { syncMemberships } from '@/lib/worklist';

export const PUT = authed(async (req, { user: actor, params }) => {
  const u = await one('SELECT * FROM users WHERE id = $1', [Number(params.id)]);
  if (!u) return err('User tidak ditemukan.', 404);
  const b = await body(req);
  const next = {
    nama: String(b.nama ?? u.nama).trim(), nip: String(b.nip ?? u.nip).trim(), email: String(b.email ?? u.email).trim(),
    phone: String(b.phone ?? u.phone).trim(), group_id: Number(b.group_id ?? u.group_id),
    active: b.active === undefined ? u.active : !!b.active,
    gender: b.gender === undefined ? u.gender : (['L', 'P'].includes(b.gender) ? b.gender : null),
  };
  if (!next.nama) return err('Nama wajib diisi.');
  if (next.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(next.email)) return err('Format email tidak valid.');
  const g = await one('SELECT kode, is_system FROM user_groups WHERE id = $1', [next.group_id]);
  if (!g) return err('Golongan tidak valid.');
  if ((g.kode === 'PPDS') !== (u.user_type === 'PPDS')) return err('Perpindahan dari/ke golongan PPDS dilakukan melalui menu Akses PPDS.');
  if (next.nip && (await one(`SELECT 1 FROM users WHERE id <> $1 AND nip <> '' AND lower(nip) = lower($2)`, [u.id, next.nip]))) return err('NIP sudah dipakai akun lain.');
  const staysAdmin = next.active && g.is_system;
  if (!staysAdmin && (await otherActiveAdmins(u.id)) === 0) return err('Harus tersisa minimal satu admin aktif.');
  // Kontak yang berubah harus diverifikasi ulang (blueprint: OTP tidak dikirim ke kontak yang belum terverifikasi)
  const emailChanged = next.email !== u.email, phoneChanged = next.phone !== u.phone;
  await q('UPDATE users SET gender = $2 WHERE id = $1', [u.id, next.gender]);
  await q(`UPDATE users SET nama=$1, nip=$2, email=$3, phone=$4, group_id=$5, active=$6, updated_at=now(),
    email_verified_at = CASE WHEN $8 THEN (CASE WHEN $3 <> '' THEN now() END) ELSE email_verified_at END,
    phone_verified_at = CASE WHEN $9 THEN NULL ELSE phone_verified_at END WHERE id=$7`,
    [next.nama, next.nip, next.email, next.phone, next.group_id, next.active, u.id, emailChanged, phoneChanged]);
  await setUserUnits(u.id, b.unit_ids);
  await syncMemberships(actor, u.id, b.wl_units);
  if (!next.active) await revokeAllSessions(u.id);
  await logAuth(req, { userId: u.id, username: u.username, method: 'ADMIN', event: 'USER_UPDATE', status: 'SUCCESS',
    reason: `oleh ${actor.username}${!next.active && u.active ? ', dinonaktifkan' : ''}${emailChanged || phoneChanged ? ', kontak diubah' : ''}` });
  return json({ ok: true });
}, 'master.iam.users');

export const DELETE = authed(async (req, { user, params }) => {
  const u = await one('SELECT id, username FROM users WHERE id = $1', [Number(params.id)]);
  if (!u) return err('User tidak ditemukan.', 404);
  if (u.id === user.id) return err('Tidak dapat menghapus akun sendiri.');
  if ((await otherActiveAdmins(u.id)) === 0) return err('Harus tersisa minimal satu admin aktif.');
  await q('DELETE FROM users WHERE id = $1', [u.id]);
  await logAuth(req, { username: u.username, method: 'ADMIN', event: 'USER_DELETE', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true });
}, 'master.iam.users');
