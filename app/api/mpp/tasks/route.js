import { mppRoute, json, err } from '@/lib/mpp-http';
import { body } from '@/lib/http';
import { q, tx } from '@/lib/db';
import { scopeOf, auditQ, maybeEvaluate } from '@/lib/mpp';

const intOrNull = v => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);
const LEVEL = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'];

/* Alert & Task Center (MPP-011): tugas yang terlihat = milik saya, unit saya, buatan saya; MPP/Casemix = semua */
export const GET = mppRoute(async (req, { user, access }) => {
  await maybeEvaluate();
  const sp = new URL(req.url).searchParams;
  const scope = await scopeOf(user, access);
  const view = sp.get('view') || 'mine';
  const status = sp.get('status') || 'open';
  const params = [user.id, scope.units];
  let w = `(t.assignee_id = $1 OR t.created_by = $1 OR t.unit_id = ANY($2::int[]))`;
  if (scope.full && view === 'all') w = 'true';
  else if (view === 'created') w = 't.created_by = $1';
  else if (view === 'mine') w = `(t.assignee_id = $1 OR t.unit_id = ANY($2::int[]))`;
  // Postgres menolak parameter yang tidak dipakai: kirim hanya yang dirujuk klausa WHERE
  const tp = w === 'true' ? [] : w.includes('$2') ? params : [user.id];
  if (status === 'open') w += ` AND t.status IN ('OPEN','IN_PROGRESS')`;
  else if (status === 'overdue') w += ` AND t.status IN ('OPEN','IN_PROGRESS') AND t.due_at < now()`;
  else if (status === 'done') w += ` AND t.status IN ('COMPLETED','CANCELLED')`;
  const tasks = await q(`SELECT t.*, au.nama AS assignee_name, un.nama AS unit_name, cu.nama AS created_by_name, p.full_name, p.mrn, e.encounter_number,
      (SELECT w.name FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id WHERE a.encounter_id = t.encounter_id AND w.care_type <> 'igd' ORDER BY a.started_at DESC LIMIT 1) AS ward_name,
      (t.status IN ('OPEN','IN_PROGRESS') AND t.due_at < now()) AS overdue
    FROM mpp.task t LEFT JOIN users au ON au.id = t.assignee_id LEFT JOIN units un ON un.id = t.unit_id LEFT JOIN users cu ON cu.id = t.created_by
    LEFT JOIN reg.encounter e ON e.encounter_id = t.encounter_id LEFT JOIN reg.patient p ON p.patient_id = e.patient_id
    WHERE ${w} ORDER BY (t.status IN ('OPEN','IN_PROGRESS')) DESC, CASE t.priority WHEN 'KRITIS' THEN 0 WHEN 'TINGGI' THEN 1 WHEN 'SEDANG' THEN 2 ELSE 3 END, t.due_at NULLS LAST LIMIT 300`, tp);
  const alertStatus = sp.get('alert') || 'open';
  const alerts = await q(`SELECT a.*, p.full_name, p.mrn, au.nama AS assignee_name, ak.nama AS ack_name
      FROM mpp.alert a LEFT JOIN reg.encounter e ON e.encounter_id = a.encounter_id LEFT JOIN reg.patient p ON p.patient_id = e.patient_id
      LEFT JOIN users au ON au.id = a.assignee_id LEFT JOIN users ak ON ak.id = a.ack_by
      WHERE ${alertStatus === 'all' ? 'true' : alertStatus === 'resolved' ? `a.status = 'RESOLVED'` : `a.status <> 'RESOLVED'`}
        AND (${scope.full ? 'true' : 'a.assignee_id = $1'})
      ORDER BY (a.status = 'OPEN') DESC, CASE a.severity WHEN 'KRITIS' THEN 0 WHEN 'TINGGI' THEN 1 WHEN 'SEDANG' THEN 2 ELSE 3 END, a.created_at DESC LIMIT 200`, scope.full ? [] : [user.id]);
  const counts = (await q(`SELECT count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS'))::int AS open, count(*) FILTER (WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.due_at < now())::int AS overdue,
      count(*) FILTER (WHERE t.status = 'COMPLETED' AND t.completed_at > now() - interval '7 days')::int AS done7 FROM mpp.task t
    WHERE ${scope.full && view === 'all' ? 'true' : '(t.assignee_id = $1 OR t.created_by = $1 OR t.unit_id = ANY($2::int[]))'}`, scope.full && view === 'all' ? [] : params))[0];
  return json({ tasks, alerts, counts, full: scope.full, synced_at: new Date().toISOString() });
}, ['svc.mpp.tasks']);

/* Tugas umum (tanpa pasien) atau dari alert */
export const POST = mppRoute(async (req, { user }) => {
  const b = await body(req);
  const title = String(b.title || '').trim().slice(0, 300);
  if (!title) return err('Judul tugas wajib diisi.', 400, { code: 'MPP-REQ', field: 'title' });
  const pic = intOrNull(b.assignee_id), unit = intOrNull(b.unit_id);
  if (!pic && !unit) return err('Tentukan PIC atau unit penerima tugas.', 400, { code: 'MPP-REQ', field: 'assignee_id' });
  const due = b.due_at && !Number.isNaN(new Date(b.due_at).getTime()) ? new Date(b.due_at).toISOString() : new Date(Date.now() + 24 * 3600000).toISOString();
  const pr = LEVEL.includes(b.priority) ? b.priority : 'SEDANG';
  const enc = /^[0-9a-f-]{36}$/i.test(b.encounter_id || '') ? b.encounter_id : null;
  const r = await tx([[`INSERT INTO mpp.task (case_id, encounter_id, source, category, title, detail, assignee_id, unit_id, priority, due_at, created_by)
      VALUES ((SELECT case_id FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING task_id`,
    [enc, b.alert_id ? 'ALERT' : 'MANUAL', String(b.category || 'KOORDINASI').slice(0, 30), title, String(b.detail || '').slice(0, 2000), pic, unit, pr, due, user.id]],
    ['INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL AND $1::int <> $5', [pic, 'info', 'MPP: tugas baru untuk Anda', title, user.id]]]);
  const id = r[0][0].task_id;
  const more = [auditQ(user.id, 'TASK_ADD', 'task', id, enc, null, { title, pic, unit, priority: pr })];
  if (b.alert_id) more.push([`UPDATE mpp.alert SET status = 'ACK', ack_by = $2, ack_at = now() WHERE alert_id = $1 AND status = 'OPEN'`, [b.alert_id, user.id]]);
  await tx(more);
  return json({ ok: true, id });
}, ['svc.mpp.tasks', 'svc.mpp.census']);
