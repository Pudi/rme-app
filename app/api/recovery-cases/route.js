import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { channelAvailable } from '@/lib/delivery';
import { issueHelpdeskRecovery, verifiedDest } from '@/lib/recovery';
import { logAuth, notify } from '@/lib/security';

const PERM = 'master_user';

export const GET = authed(async () => json(await q(`
  SELECT c.*, u.username, u.nama, rq.nama AS requested_by_nama, ap.nama AS approved_by_nama
  FROM account_recovery_cases c JOIN users u ON u.id = c.user_id
  LEFT JOIN users rq ON rq.id = c.requested_by LEFT JOIN users ap ON ap.id = c.approved_by
  ORDER BY c.id DESC LIMIT 100`)), PERM);

/* FR-REC-011: pemulihan/aktivasi melalui Helpdesk setelah verifikasi identitas sesuai SOP.
   Petugas tidak menentukan password; user membuat password sendiri melalui tautan/kode. */
export const POST = authed(async (req, { user }) => {
  const { user_id, delivery, verification_note = '' } = await body(req);
  const target = await one(`SELECT u.*, g.permissions FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = $1`, [Number(user_id)]);
  if (!target) return err('User tidak ditemukan.', 404);
  if (target.id === user.id) return err('Tidak dapat memproses pemulihan akun sendiri. Gunakan menu Lupa Password.');
  if (!target.active) return err('Akun nonaktif. Aktifkan akun terlebih dahulu.');
  if (String(verification_note).trim().length < 15) return err('Catatan verifikasi identitas wajib diisi (min. 15 karakter): dokumen/cara verifikasi sesuai SOP.');
  if (!['email', 'phone', 'in_person'].includes(delivery)) return err('Metode penyampaian tidak valid.');
  if (delivery !== 'in_person') {
    if (!verifiedDest(target, delivery)) return err(`${delivery === 'email' ? 'Email' : 'Nomor HP'} user belum terverifikasi.`);
    if (!channelAvailable(delivery)) return err('Layanan pengiriman untuk kanal ini belum dikonfigurasi. Gunakan serah langsung.');
  }
  const kind = target.password_hash ? 'RESET' : 'ACTIVATION';
  const needsApproval = (target.permissions || []).includes(PERM); // akun hak istimewa: persetujuan petugas kedua
  const c = await one(`INSERT INTO account_recovery_cases (user_id, kind, delivery, verification_note, status, requested_by)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [target.id, kind, delivery, String(verification_note).trim().slice(0, 1000), needsApproval ? 'PENDING_APPROVAL' : 'ISSUED', user.id]);
  await logAuth(req, { userId: target.id, username: target.username, method: 'HELPDESK', event: 'RECOVERY_CASE', status: 'SUCCESS', reason: `kasus #${c.id} oleh ${user.username}` });
  if (needsApproval) {
    await notify(null, 'warning', `Persetujuan pemulihan akun admin: ${target.username}`, `Kasus #${c.id} diajukan oleh ${user.nama}. Perlu persetujuan petugas lain.`);
    return json({ ok: true, case: c, pendingApproval: true });
  }
  return json({ ok: true, case: c, ...(await issueHelpdeskRecovery(req, c)) });
}, PERM);
