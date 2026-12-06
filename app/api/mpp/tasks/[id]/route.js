import { mppRoute, json, err, deny } from '@/lib/mpp-http';
import { body } from '@/lib/http';
import { one, tx } from '@/lib/db';
import { scopeOf, auditQ } from '@/lib/mpp';

const intOrNull = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const NEXT = { OPEN: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED'], IN_PROGRESS: ['OPEN', 'COMPLETED', 'CANCELLED'], COMPLETED: ['IN_PROGRESS'], CANCELLED: ['OPEN'] };

/* Perbarui tugas: status (Open/In Progress/Completed/Cancelled), hasil & bukti, alihkan PIC, eskalasi (FR-007) */
export const PATCH = mppRoute(async (req, { user, access, params }) => {
  if (!/^[0-9a-f-]{36}$/i.test(params.id)) return err('ID tugas tidak valid.', 400);
  const t = await one('SELECT * FROM mpp.task WHERE task_id = $1', [params.id]);
  if (!t) return err('Tugas tidak ditemukan.', 404);
  const scope = await scopeOf(user, access);
  const mine = t.assignee_id === user.id || t.created_by === user.id || (t.unit_id && scope.units.includes(t.unit_id));
  if (!scope.full && !mine) return deny('Tugas ini bukan milik Anda atau unit Anda.');
  const b = await body(req);
  if (b.action === 'escalate') {
    const mpp = await one(`SELECT assigned_mpp_id FROM mpp.case WHERE case_id = $1`, [t.case_id]);
    await tx([[`UPDATE mpp.task SET escalated_at = now(), escalation_level = escalation_level + 1,
        priority = CASE priority WHEN 'RENDAH' THEN 'SEDANG' WHEN 'SEDANG' THEN 'TINGGI' ELSE 'KRITIS' END, updated_at = now() WHERE task_id = $1`, [t.task_id]],
      ['INSERT INTO notifications (user_id, level, title, message) SELECT x, $2, $3, $4 FROM unnest($1::int[]) x WHERE x IS NOT NULL AND x <> $5',
        [[t.assignee_id, mpp?.assigned_mpp_id, t.created_by].filter(Boolean), 'warning', 'MPP: tugas dieskalasi', `${t.title}${b.note ? ` — ${String(b.note).slice(0, 200)}` : ''}`, user.id]],
      auditQ(user.id, 'TASK_ESCALATE', 'task', t.task_id, t.encounter_id, { priority: t.priority, level: t.escalation_level }, { note: b.note || null })]);
    return json({ ok: true });
  }
  const st = b.status && b.status !== t.status ? b.status : null;
  if (st && !(NEXT[t.status] || []).includes(st)) return err('Perubahan status tugas tidak valid.', 409);
  const result = String(b.result ?? '').trim().slice(0, 2000);
  if (st === 'COMPLETED' && !result && !t.result) return err('Tuliskan hasil tindak lanjut sebelum menyelesaikan tugas.', 400, { code: 'MPP-REQ', field: 'result' });
  if (st === 'CANCELLED' && !result) return err('Tuliskan alasan pembatalan.', 400, { code: 'MPP-REQ', field: 'result' });
  const newPic = intOrNull(b.assignee_id);
  const due = b.due_at && !Number.isNaN(new Date(b.due_at).getTime()) ? new Date(b.due_at).toISOString() : null;
  await tx([[`UPDATE mpp.task SET status = COALESCE($2, status), result = COALESCE(NULLIF($3,''), result), evidence = COALESCE(NULLIF($4,''), evidence),
      assignee_id = COALESCE($5, assignee_id), due_at = COALESCE($6, due_at),
      completed_by = CASE WHEN COALESCE($2, status) = 'COMPLETED' THEN COALESCE(completed_by, $7::int) ELSE NULL END,
      completed_at = CASE WHEN COALESCE($2, status) = 'COMPLETED' THEN COALESCE(completed_at, now()) ELSE NULL END, updated_at = now() WHERE task_id = $1`,
    [t.task_id, st, result, String(b.evidence ?? '').trim().slice(0, 500), newPic, due, user.id]],
    ['INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL AND $1::int <> $5', [newPic && newPic !== t.assignee_id ? newPic : null, 'info', 'MPP: tugas dialihkan kepada Anda', t.title, user.id]],
    auditQ(user.id, 'TASK_UPDATE', 'task', t.task_id, t.encounter_id, { status: t.status, assignee_id: t.assignee_id }, { status: st || t.status, assignee_id: newPic || t.assignee_id, result: result || null })]);
  // Tugas dari hambatan: selesai → hambatan ikut terselesaikan bila belum
  if (st === 'COMPLETED' && t.barrier_id) await tx([[`UPDATE mpp.barrier SET status = 'RESOLVED', resolution = COALESCE(resolution, $2), resolved_by = $3, resolved_at = now(), updated_at = now()
    WHERE barrier_id = $1 AND status IN ('OPEN','IN_PROGRESS')`, [t.barrier_id, result || 'Diselesaikan melalui tugas', user.id]]]);
  return json({ ok: true });
}, ['svc.mpp.tasks', 'svc.mpp.census']);
