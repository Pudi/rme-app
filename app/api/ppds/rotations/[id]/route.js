import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { logAuth } from '@/lib/security';

// Akhiri (ENDED) atau cabut (REVOKED) rotasi — akses PPDS langsung tertutup bila tidak ada rotasi lain yang berlaku
export const POST = authed(async (req, { user, params }) => {
  const { action, note = '' } = await body(req);
  if (!['end', 'revoke'].includes(action)) return err('Aksi tidak valid.');
  if (String(note).trim().length < 5) return err('Alasan wajib diisi.');
  const r = await one(`SELECT r.*, u.username FROM rotations r JOIN users u ON u.id = r.user_id WHERE r.id = $1 AND r.status = 'ACTIVE'`, [Number(params.id)]);
  if (!r) return err('Rotasi tidak ditemukan atau sudah tidak aktif.', 404);
  const status = action === 'end' ? 'ENDED' : 'REVOKED';
  await q(`UPDATE rotations SET status = $2, end_date = LEAST(end_date, (now() AT TIME ZONE 'Asia/Jakarta')::date) WHERE id = $1`, [r.id, status]);
  await logAuth(req, { userId: r.user_id, username: r.username, method: 'ADMIN', event: `PPDS_ROTATION_${status}`, status: 'SUCCESS', reason: `rotasi #${r.id} oleh ${user.username}: ${String(note).trim().slice(0, 200)}` });
  return json({ ok: true });
}, 'master.iam.ppds');
