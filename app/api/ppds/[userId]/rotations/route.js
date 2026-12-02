import { SUPERVISOR_GROUPS } from '@/lib/ppds-groups';
import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth, notify } from '@/lib/security';

const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));

// Tambah rotasi: unit, supervisor (dokter aktif), periode berlaku. Tidak boleh tumpang tindih.
export const POST = authed(async (req, { user, params }) => {
  const t = await one(`SELECT t.*, u.username FROM trainees t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1`, [Number(params.userId)]);
  if (!t) return err('Peserta tidak ditemukan.', 404);
  const { unit_id, supervisor_user_id, start_date, end_date } = await body(req);
  if (!isDate(start_date) || !isDate(end_date) || end_date < start_date) return err('Periode rotasi tidak valid.');
  if (!(await one('SELECT 1 FROM units WHERE id = $1 AND is_active', [Number(unit_id)]))) return err('Unit tidak valid.');
  const sv = await one(`SELECT u.id, u.nama, u.active, u.user_type, g.kode, g.nama AS golongan FROM users u LEFT JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = $1`, [Number(supervisor_user_id)]);
  if (!sv) return err('Pilih supervisor dari daftar.');
  if (!SUPERVISOR_GROUPS.includes(sv.kode) || sv.user_type !== 'STAFF') return err(`${sv.nama} (${sv.golongan || 'tanpa golongan'}) bukan dokter, sehingga tidak bisa menjadi supervisor PPDS.`);
  if (!sv.active) return err(`Akun ${sv.nama} belum aktif. Aktifkan akunnya di Master User terlebih dahulu.`);
  const overlap = await one(`SELECT 1 FROM rotations WHERE user_id = $1 AND status = 'ACTIVE'
    AND daterange(start_date, end_date, '[]') && daterange($2::date, $3::date, '[]')`, [t.user_id, start_date, end_date]);
  if (overlap) return err('Periode tumpang tindih dengan rotasi aktif lain.');
  const r = await one(`INSERT INTO rotations (user_id, unit_id, supervisor_user_id, start_date, end_date, approved_by)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [t.user_id, Number(unit_id), sv.id, start_date, end_date, user.id]);
  await logAuth(req, { userId: t.user_id, username: t.username, method: 'ADMIN', event: 'PPDS_ROTATION_ADD', status: 'SUCCESS', reason: `rotasi #${r.id} ${start_date} s/d ${end_date}, supervisor ${sv.nama}, oleh ${user.username}` });
  await notify(t.user_id, 'info', 'Rotasi PPDS ditetapkan', `Periode ${start_date} s/d ${end_date}, supervisor ${sv.nama}.`);
  return json({ ok: true, id: r.id });
}, 'master.iam.ppds');
