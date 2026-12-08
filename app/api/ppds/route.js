import { SUPERVISOR_GROUPS } from '@/lib/ppds-groups';
import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

const PERM = 'master.iam.ppds';

// Daftar peserta PPDS + master data untuk form
export const GET = authed(async () => {
  const [trainees, institutions, units, supervisors] = await Promise.all([
    q(`SELECT u.id, u.username, u.nama, u.nip, u.email, u.phone, u.active, u.password_hash IS NOT NULL AS activated,
         u.email_verified_at IS NOT NULL AS email_verified, u.phone_verified_at IS NOT NULL AS phone_verified, u.last_login,
         t.program, t.tingkat, t.status, t.status_note, u.must_change, u.temp_password_expires,
         (SELECT locked_until FROM auth_throttle WHERE key = 'u:' || u.id AND locked_until > now()) AS locked_until,
         ((now() AT TIME ZONE 'Asia/Jakarta')::date)::text AS today, i.nama AS institusi, t.institution_id,
         (SELECT json_agg(json_build_object('id', r.id, 'unit', un.nama, 'unit_id', r.unit_id, 'supervisor', s.nama,
            'supervisor_user_id', r.supervisor_user_id, 'start_date', r.start_date, 'end_date', r.end_date, 'status', r.status,
            'berlaku', r.status = 'ACTIVE' AND (now() AT TIME ZONE 'Asia/Jakarta')::date BETWEEN r.start_date AND r.end_date) ORDER BY r.start_date DESC)
          FROM rotations r JOIN units un ON un.id = r.unit_id JOIN users s ON s.id = r.supervisor_user_id WHERE r.user_id = u.id) AS rotations
       FROM trainees t JOIN users u ON u.id = t.user_id JOIN institutions i ON i.id = t.institution_id ORDER BY u.nama`),
    q('SELECT id, kode, nama FROM institutions WHERE is_active ORDER BY nama'),
    q('SELECT id, kode, nama FROM units WHERE is_active ORDER BY nama'),
    // Supervisor PPDS: DPJP — dokter spesialis didahulukan, lalu dokter umum
    q(`SELECT u.id, u.nama || ' (' || g.nama || ')' AS nama FROM users u JOIN user_groups g ON g.id = u.group_id
       WHERE u.active AND u.user_type = 'STAFF' AND g.kode = ANY($1)
       ORDER BY g.kode = 'DOKTER', u.nama`, [SUPERVISOR_GROUPS]),
  ]);
  return json({ trainees, institutions, units, supervisors });
}, PERM);

/* Registrasi peserta (status awal PENDING). Akun tanpa password; aktivasi lewat Pemulihan Akun. */
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const username = String(b.username || '').trim();
  if (!/^[a-zA-Z0-9._-]{3,30}$/.test(username)) return err('Username 3-30 karakter (huruf, angka, . _ -).');
  if (!String(b.nama || '').trim()) return err('Nama wajib diisi.');
  if (!String(b.program || '').trim()) return err('Program/spesialisasi wajib diisi.');
  if (!(await one('SELECT 1 FROM institutions WHERE id = $1 AND is_active', [Number(b.institution_id)]))) return err('Institusi pendidikan tidak valid.');
  const g = await one(`SELECT id FROM user_groups WHERE kode = 'PPDS'`);
  if (b.nip && (await one(`SELECT 1 FROM users WHERE nip <> '' AND lower(nip) = lower($1)`, [b.nip]))) return err('Nomor identitas sudah dipakai akun lain.');
  const u = await one(`INSERT INTO users (username, nama, nip, email, phone, group_id, password_hash, user_type, email_verified_at, phone_verified_at)
    VALUES ($1,$2,$3,$4,$5,$6,NULL,'PPDS', CASE WHEN $4 <> '' THEN now() END, CASE WHEN $7 AND $5 <> '' THEN now() END)
    ON CONFLICT DO NOTHING RETURNING id`,
    [username, String(b.nama).trim(), String(b.nip || '').trim(), String(b.email || '').trim(), String(b.phone || '').trim(), g.id, !!b.contact_verified]);
  if (!u) return err('Username sudah dipakai.');
  await q(`INSERT INTO trainees (user_id, institution_id, program, tingkat, validated_by) VALUES ($1,$2,$3,$4,$5)`,
    [u.id, Number(b.institution_id), String(b.program).trim(), String(b.tingkat || '').trim(), user.id]);
  await logAuth(req, { userId: u.id, username, method: 'ADMIN', event: 'PPDS_REGISTER', status: 'SUCCESS', reason: `oleh ${user.username}` });
  return json({ ok: true, id: u.id });
}, PERM);
