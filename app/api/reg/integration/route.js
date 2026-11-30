import { regRoute, json, err } from '@/lib/reg-http';
import { q } from '@/lib/db';
import { processOutbox, ssConfig } from '@/lib/satusehat';
import { audit } from '@/lib/registration';

// Monitor outbox SATUSEHAT: ringkasan status, daftar job, proses manual, antre ulang
export const GET = regRoute(async req => {
  const sp = req.nextUrl.searchParams;
  const status = sp.get('status') || '';
  const [counts, rows] = await Promise.all([
    q(`SELECT status, COUNT(*)::int AS n FROM integ.satusehat_integration_log GROUP BY status`),
    q(`SELECT l.integration_id, l.resource_type, l.local_resource_type, l.local_resource_id, l.operation, l.endpoint_code, l.status, l.attempt_count,
        l.next_retry_at, l.last_error_code, l.last_error_message, l.response_status, l.external_resource_id, l.correlation_id, l.created_at, l.processed_at,
        COALESCE(p.full_name, p2.full_name) AS patient_name, COALESCE(p.mrn, p2.mrn) AS mrn, e.encounter_number
      FROM integ.satusehat_integration_log l
      LEFT JOIN reg.patient p ON l.local_resource_type = 'patient' AND p.patient_id = l.local_resource_id
      LEFT JOIN reg.encounter e ON l.local_resource_type = 'encounter' AND e.encounter_id = l.local_resource_id
      LEFT JOIN reg.patient p2 ON p2.patient_id = e.patient_id
      WHERE ($1 = '' OR l.status = $1) ORDER BY l.created_at DESC LIMIT 200`, [status]),
  ]);
  const cfg = ssConfig();
  return json({ config: { configured: cfg.configured, env: cfg.env }, counts: Object.fromEntries(counts.map(c => [c.status, c.n])), rows });
}, ['svc.pendaftaran.integrasi']);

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
  return err('Aksi tidak dikenal.');
}, ['svc.pendaftaran.integrasi']);
