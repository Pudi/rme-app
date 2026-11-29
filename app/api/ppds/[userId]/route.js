import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { revokeAllSessions } from '@/lib/auth';
import { logAuth, notify } from '@/lib/security';

const STATUSES = ['PENDING', 'ACTIVE', 'SUSPENDED', 'EXPIRED', 'REVOKED'];

// Ubah status siklus hidup akun PPDS / data program
export const PUT = authed(async (req, { user, params }) => {
  const t = await one(`SELECT t.*, u.username FROM trainees t JOIN users u ON u.id = t.user_id WHERE t.user_id = $1`, [Number(params.userId)]);
  if (!t) return err('Peserta tidak ditemukan.', 404);
  const b = await body(req);
  const status = b.status ?? t.status;
  if (!STATUSES.includes(status)) return err('Status tidak valid.');
  const note = String(b.status_note ?? '').trim();
  if (status !== t.status && status !== 'ACTIVE' && note.length < 5) return err('Alasan perubahan status wajib diisi.');
  if (status === 'ACTIVE' && t.status !== 'ACTIVE') {
    const r = await one(`SELECT 1 FROM rotations WHERE user_id = $1 AND status = 'ACTIVE' AND end_date >= current_date`, [t.user_id]);
    if (!r) return err('Tambahkan rotasi (unit, supervisor, periode) sebelum mengaktifkan peserta.');
  }
  await q(`UPDATE trainees SET status = $2, status_note = $3, program = $4, tingkat = $5, updated_at = now() WHERE user_id = $1`,
    [t.user_id, status, status !== t.status ? note : t.status_note, String(b.program ?? t.program).trim(), String(b.tingkat ?? t.tingkat).trim()]);
  if (['SUSPENDED', 'EXPIRED', 'REVOKED'].includes(status)) await revokeAllSessions(t.user_id);
  if (status !== t.status) {
    await logAuth(req, { userId: t.user_id, username: t.username, method: 'ADMIN', event: 'PPDS_STATUS', status: 'SUCCESS', reason: `${t.status} → ${status} oleh ${user.username}${note ? ': ' + note : ''}` });
    await notify(t.user_id, status === 'ACTIVE' ? 'info' : 'warning', 'Status akses PPDS berubah', `Status akun PPDS Anda sekarang: ${status}.`);
  }
  return json({ ok: true });
}, 'master.iam.ppds');
