import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';

// FR-001: daftar sistem terminologi + rilis
export const GET = authed(async () => json({
  systems: await q(`SELECT s.*, (SELECT COUNT(*)::int FROM cts_concepts c WHERE c.system_code = s.code) AS concepts FROM cts_systems s ORDER BY sort_order`),
  releases: await q(`SELECT r.*, u.nama AS oleh FROM cts_releases r LEFT JOIN users u ON u.id = r.imported_by ORDER BY r.id DESC LIMIT 100`),
}), 'master.cts.search.systems');
