import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { audit } from '@/lib/cts';

/* Alur review mapping (governance dokumen CTS bab 8):
   DRAFT → submit → IN_REVIEW → approve/reject (oleh reviewer BERBEDA dari pembuat) → APPROVED → retire */
const FLOW = {
  submit: { from: ['DRAFT', 'REJECTED'], to: 'IN_REVIEW' },
  approve: { from: ['IN_REVIEW'], to: 'APPROVED', reviewer: true },
  reject: { from: ['IN_REVIEW'], to: 'REJECTED', reviewer: true },
  retire: { from: ['APPROVED'], to: 'RETIRED' },
};

export const PUT = authed(async (req, { user, params }) => {
  const m = await one('SELECT * FROM cts_mappings WHERE id = $1', [Number(params.id)]);
  if (!m) return err('Mapping tidak ditemukan.', 404);
  const { action, note = '' } = await body(req);
  const f = FLOW[action];
  if (!f) return err('Aksi tidak dikenal.');
  if (!f.from.includes(m.status)) return err(`Mapping berstatus ${m.status} tidak dapat di-${action}.`);
  if (f.reviewer && m.created_by === user.id) return err('Review harus dilakukan oleh petugas selain pembuat mapping.', 403);
  if (action === 'reject' && String(note).trim().length < 5) return err('Alasan penolakan wajib diisi.');
  await q(`UPDATE cts_mappings SET status = $2,
      reviewed_by = CASE WHEN $3 THEN $4 ELSE reviewed_by END, reviewed_at = CASE WHEN $3 THEN now() ELSE reviewed_at END,
      review_note = CASE WHEN $3 THEN $5 ELSE review_note END,
      valid_from = CASE WHEN $2 = 'APPROVED' THEN current_date ELSE valid_from END,
      valid_until = CASE WHEN $2 = 'RETIRED' THEN current_date ELSE valid_until END WHERE id = $1`,
    [m.id, f.to, !!f.reviewer, user.id, String(note).trim()]);
  await audit(user.id, `MAPPING_${action.toUpperCase()}`, 'mapping', m.id, `${m.status} → ${f.to}${note ? `: ${note}` : ''}`);
  return json({ ok: true });
}, 'master.cts.mapping');
