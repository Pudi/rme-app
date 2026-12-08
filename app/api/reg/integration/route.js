import { regRoute, json, err } from '@/lib/reg-http';
import { q, one } from '@/lib/db';
import { processOutbox, ssConfig } from '@/lib/satusehat';
import { audit } from '@/lib/registration';

const PER = 25;
const STATUSES = ['queued', 'processing', 'succeeded', 'retry', 'failed', 'dead_letter'];
const ACTION = ['retry', 'failed', 'dead_letter'];

// Monitor outbox SATUSEHAT: ringkasan, tren 7 hari, per resource, daftar job (filter + halaman), detail payload tersamarkan
export const GET = regRoute(async req => {
  const sp = req.nextUrl.searchParams;
  const id = sp.get('id');
  if (id) {
    const r = await one(`SELECT l.*, COALESCE(p.full_name, p2.full_name) AS patient_name, COALESCE(p.mrn, p2.mrn) AS mrn, e.encounter_number
      FROM integ.satusehat_integration_log l
      LEFT JOIN reg.patient p ON l.local_resource_type = 'patient' AND p.patient_id = l.local_resource_id
      LEFT JOIN reg.encounter e ON l.local_resource_type = 'encounter' AND e.encounter_id = l.local_resource_id
      LEFT JOIN reg.patient p2 ON p2.patient_id = e.patient_id
      WHERE l.integration_id = $1`, [id]).catch(() => null);
    if (!r) return err('Job tidak ditemukan.', 404);
    delete r.idempotency_key;
    return json(r);
  }
  const status = sp.get('status') || '';
  const st = status === 'action' ? ACTION : STATUSES.includes(status) ? [status] : [];
  const resource = String(sp.get('resource') || '').slice(0, 30);
  const term = String(sp.get('q') || '').trim().slice(0, 60);
  const page = Math.max(1, Math.min(400, Number(sp.get('page')) || 1));
  const where = `($1::text[] = '{}' OR l.status = ANY($1)) AND ($2 = '' OR l.resource_type = $2)
    AND ($3 = '' OR l.resource_type ILIKE $4 OR l.endpoint_code ILIKE $4 OR l.last_error_code ILIKE $4 OR l.last_error_message ILIKE $4
      OR l.correlation_id::text ILIKE $4 OR COALESCE(p.full_name, p2.full_name) ILIKE $4 OR COALESCE(p.mrn, p2.mrn) ILIKE $4 OR e.encounter_number ILIKE $4)`;
  const from = `FROM integ.satusehat_integration_log l
      LEFT JOIN reg.patient p ON l.local_resource_type = 'patient' AND p.patient_id = l.local_resource_id
      LEFT JOIN reg.encounter e ON l.local_resource_type = 'encounter' AND e.encounter_id = l.local_resource_id
      LEFT JOIN reg.patient p2 ON p2.patient_id = e.patient_id`;
  const args = [st, resource, term, `%${term}%`];
  const [counts, byRes, trend, meta, total, rows] = await Promise.all([
    q(`SELECT status, COUNT(*)::int AS n FROM integ.satusehat_integration_log GROUP BY status`),
    q(`SELECT resource_type AS k, COUNT(*)::int AS n, COUNT(*) FILTER (WHERE status = 'succeeded')::int AS ok,
         COUNT(*) FILTER (WHERE status IN ('retry','failed','dead_letter'))::int AS bad FROM integ.satusehat_integration_log GROUP BY 1 ORDER BY 2 DESC`),
    q(`SELECT d::date AS day,
         (SELECT COUNT(*)::int FROM integ.satusehat_integration_log WHERE (created_at AT TIME ZONE 'Asia/Jakarta')::date = d::date) AS created,
         (SELECT COUNT(*)::int FROM integ.satusehat_integration_log WHERE status = 'succeeded' AND (processed_at AT TIME ZONE 'Asia/Jakarta')::date = d::date) AS sent,
         (SELECT COUNT(*)::int FROM integ.satusehat_integration_log WHERE status IN ('failed','dead_letter') AND (COALESCE(processed_at, created_at) AT TIME ZONE 'Asia/Jakarta')::date = d::date) AS failed
       FROM generate_series((now() AT TIME ZONE 'Asia/Jakarta')::date - 6, (now() AT TIME ZONE 'Asia/Jakarta')::date, interval '1 day') d ORDER BY d`),
    one(`SELECT MAX(processed_at) FILTER (WHERE status = 'succeeded') AS last_ok, MAX(processed_at) AS last_run,
         MIN(created_at) FILTER (WHERE status IN ('queued','retry')) AS oldest_wait FROM integ.satusehat_integration_log`),
    one(`SELECT COUNT(*)::int AS n ${from} WHERE ${where}`, args),
    q(`SELECT l.integration_id, l.resource_type, l.local_resource_type, l.operation, l.endpoint_code, l.status, l.attempt_count,
        l.next_retry_at, l.last_error_code, l.last_error_message, l.response_status, l.external_resource_id, l.correlation_id, l.created_at, l.processed_at,
        COALESCE(p.full_name, p2.full_name) AS patient_name, COALESCE(p.mrn, p2.mrn) AS mrn, e.encounter_number
      ${from} WHERE ${where} ORDER BY (l.status IN ('failed','dead_letter','retry')) DESC, l.created_at DESC LIMIT ${PER} OFFSET ${(page - 1) * PER}`, args),
  ]);
  const cfg = ssConfig();
  return json({ config: { configured: cfg.configured, env: cfg.env }, counts: Object.fromEntries(counts.map(c => [c.status, c.n])), byRes, trend, meta,
    total: total.n, page, per: PER, rows });
}, ['master.mdi.satusehat']);

export const POST = regRoute(async (req, { user }) => {
  const b = await req.json();
  if (b.action === 'process') {
    const r = await processOutbox(20);
    if (!r.configured) return err('Kredensial SATUSEHAT belum dikonfigurasi. Antrean tetap tersimpan dan akan diproses setelah konfigurasi.', 409, { code: 'NOT_CONFIGURED' });
    await audit(user.id, 'INTEGRATION_PROCESS', { resourceType: 'integration', detail: { processed: r.processed } });
    return json(r);
  }
  if (b.action === 'requeue' && b.id) {
    const r = await q(`UPDATE integ.satusehat_integration_log SET status = 'queued', next_retry_at = NULL, attempt_count = 0
      WHERE integration_id = $1 AND status IN ('failed','dead_letter','retry') RETURNING integration_id`, [b.id]);
    if (!r.length) return err('Job tidak dapat diantre ulang.', 409);
    await audit(user.id, 'INTEGRATION_REQUEUE', { resourceType: 'integration', resourceId: b.id });
    return json({ ok: true });
  }
  if (b.action === 'requeue_all') {
    const resource = String(b.resource || '').slice(0, 30);
    const r = await q(`UPDATE integ.satusehat_integration_log SET status = 'queued', next_retry_at = NULL, attempt_count = 0
      WHERE status IN ('failed','dead_letter') AND ($1 = '' OR resource_type = $1) RETURNING integration_id`, [resource]);
    await audit(user.id, 'INTEGRATION_REQUEUE', { resourceType: 'integration', detail: { bulk: true, resource: resource || null, count: r.length } });
    return json({ ok: true, count: r.length });
  }
  return err('Aksi tidak dikenal.');
}, ['master.mdi.satusehat']);
