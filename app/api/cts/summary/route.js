import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// Dashboard CTS: jumlah konsep per sistem, versi aktif, aktivitas terbaru, status import
export const GET = authed(async () => {
  const [systems, jobs, activity, mappings, valuesets] = await Promise.all([
    q(`SELECT s.code, s.name, s.canonical_uri, s.uri_status, s.license_ref, s.menu_code,
         (SELECT COUNT(*)::int FROM cts_concepts c WHERE c.system_code = s.code) AS concepts,
         (SELECT COUNT(*)::int FROM cts_designations d WHERE d.system_code = s.code) AS synonyms,
         (SELECT row_to_json(r) FROM (SELECT version, activated_at, checksum FROM cts_releases r WHERE r.system_code = s.code AND r.status = 'ACTIVE' ORDER BY id DESC LIMIT 1) r) AS active_release
       FROM cts_systems s ORDER BY s.sort_order`),
    q(`SELECT j.id, j.system_code, j.source, j.status, j.rows_processed, j.error_summary, j.started_at, j.finished_at, u.nama AS oleh
       FROM cts_import_jobs j LEFT JOIN users u ON u.id = j.created_by ORDER BY j.id DESC LIMIT 8`),
    q(`SELECT a.action, a.entity, a.entity_id, a.detail, a.created_at, u.nama AS oleh FROM cts_audit a LEFT JOIN users u ON u.id = a.actor_id ORDER BY a.id DESC LIMIT 10`),
    q(`SELECT status, COUNT(*)::int AS n FROM cts_mappings GROUP BY status`),
    q(`SELECT status, COUNT(*)::int AS n FROM cts_valuesets GROUP BY status`),
  ]);
  return json({ systems, jobs, activity, mappings, valuesets });
}, 'master.cts.dashboard');
