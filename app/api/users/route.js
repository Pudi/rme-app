import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { userView, USER_SELECT } from '@/lib/auth';
import { logAuth } from '@/lib/security';
import { syncMemberships } from '@/lib/worklist';
import { setUserUnits } from '@/lib/admin';

export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const search = `%${(sp.get('q') || '').toLowerCase()}%`;
  const groupId = Number(sp.get('group_id')) || null;
  const rows = await q(`${USER_SELECT}
    WHERE ($1::int IS NULL OR u.group_id = $1)
      AND lower(u.username || ' ' || u.nama || ' ' || u.nip || ' ' || COALESCE(u.sdm_pegawai_id::text, '') || ' ' || COALESCE(u.billing_pegawai_id::text, '')) LIKE $2
    ORDER BY u.nama`, [groupId, search]);
  return json(rows.map(userView));
}, 'master.iam.users');

/* Akun baru dibuat TANPA password. Aktivasi dilakukan lewat Pemulihan Akun (Helpdesk):
   user membuat password sendiri. Email yang didaftarkan admin otomatis terverifikasi (kebijakan RS);
   contact_verified = nomor HP sudah dicocokkan dengan data kepegawaian. */
export const POST = authed(async (req, { user }) => {
  const { username = '', nama = '', nip = '', email = '', phone = '', group_id, contact_verified = false, unit_ids, gender, wl_units } = await body(req);
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) return err('Username 3-30 karakter (huruf, angka, . _ -).');
  if (!String(nama).trim()) return err('Nama wajib diisi.');
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return err('Format email tidak valid.');
  if (phone && !/^\+?[0-9 -]{9,16}$/.test(phone)) return err('Format nomor HP tidak valid.');
  const g = await one('SELECT kode FROM user_groups WHERE id = $1', [Number(group_id)]);
  if (!g) return err('Golongan tidak valid.');
  if (g.kode === 'PPDS') return err('Akun PPDS dibuat melalui menu Akses PPDS.');
  if (nip && (await one(`SELECT 1 FROM users WHERE nip <> '' AND lower(nip) = lower($1)`, [nip]))) return err('NIP sudah dipakai akun lain.');
  const r = await one(`INSERT INTO users (username, nama, nip, email, phone, group_id, password_hash, email_verified_at, phone_verified_at)
    VALUES ($1,$2,$3,$4,$5,$6,NULL, CASE WHEN $4 <> '' THEN now() END, CASE WHEN $7 AND $5 <> '' THEN now() END)
    ON CONFLICT DO NOTHING RETURNING id`,
    [username, String(nama).trim(), String(nip).trim(), String(email).trim(), String(phone).trim(), Number(group_id), !!contact_verified]);
  if (!r) return err('Username sudah dipakai.');
  await setUserUnits(r.id, unit_ids);
  await syncMemberships(user, r.id, wl_units);
  if (['L', 'P'].includes(gender)) await q('UPDATE users SET gender = $2 WHERE id = $1', [r.id, gender]);
  await logAuth(req, { userId: r.id, username, method: 'ADMIN', event: 'USER_CREATE', status: 'SUCCESS', reason: `oleh ${user.username}${contact_verified ? ', kontak terverifikasi data kepegawaian' : ''}` });
  return json({ ok: true, id: r.id });
}, 'master.iam.users');
