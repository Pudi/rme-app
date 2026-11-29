import { authed, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { issueHelpdeskRecovery } from '@/lib/recovery';
import { logAuth } from '@/lib/security';

// approve | reject — hanya oleh petugas yang BERBEDA dari pengaju
export const POST = authed(async (req, { user, params }) => {
  const c = await one(`SELECT c.*, u.username FROM account_recovery_cases c JOIN users u ON u.id = c.user_id WHERE c.id = $1`, [Number(params.id)]);
  if (!c) return err('Kasus tidak ditemukan.', 404);
  if (c.status !== 'PENDING_APPROVAL') return err('Kasus tidak menunggu persetujuan.');
  if (c.requested_by === user.id) return err('Persetujuan harus oleh petugas lain (bukan pengaju).', 403);
  if (c.user_id === user.id) return err('Tidak dapat menyetujui pemulihan akun sendiri.', 403);
  if (params.action === 'reject') {
    await q(`UPDATE account_recovery_cases SET status = 'REJECTED', approved_by = $2, resolved_at = now() WHERE id = $1`, [c.id, user.id]);
    await logAuth(req, { userId: c.user_id, username: c.username, method: 'HELPDESK', event: 'RECOVERY_CASE_REJECT', status: 'SUCCESS', reason: `kasus #${c.id} oleh ${user.username}` });
    return json({ ok: true });
  }
  if (params.action !== 'approve') return err('Aksi tidak dikenal.', 404);
  await q(`UPDATE account_recovery_cases SET approved_by = $2 WHERE id = $1`, [c.id, user.id]);
  await logAuth(req, { userId: c.user_id, username: c.username, method: 'HELPDESK', event: 'RECOVERY_CASE_APPROVE', status: 'SUCCESS', reason: `kasus #${c.id} oleh ${user.username}` });
  return json({ ok: true, ...(await issueHelpdeskRecovery(req, c)) });
}, 'master.iam.recovery');
