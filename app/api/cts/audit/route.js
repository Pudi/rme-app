import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// FR-011/013: audit perubahan CTS + status import
export const GET = authed(async req => {
  const action = req.nextUrl.searchParams.get('action') || '';
  return json({
    events: await q(`SELECT a.*, u.nama AS oleh FROM cts_audit a LEFT JOIN users u ON u.id = a.actor_id
      WHERE ($1 = '' OR a.action LIKE $1 || '%') ORDER BY a.id DESC LIMIT 300`, [action]),
    jobs: await q(`SELECT status, COUNT(*)::int AS n FROM cts_import_jobs GROUP BY status`),
  });
}, 'master.cts.audit');
