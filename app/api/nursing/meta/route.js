import { ncRoute, json } from '@/lib/nursing-http';
import { q } from '@/lib/db';
import { MENU } from '@/lib/nursing';

// Data acuan UI: versi standar, sumber, klasifikasi, ringkasan status, dan kemampuan user
export const GET = ncRoute(async (req, { user, can, editor }) => {
  const [versions, sources, categories, subcategories, counts] = await Promise.all([
    q(`SELECT v.*, s.title AS source_title,
        (SELECT COUNT(DISTINCT code)::int FROM nursing_sdki t WHERE v.terminology = 'SDKI' AND t.version_id = v.id) +
        (SELECT COUNT(DISTINCT code)::int FROM nursing_slki t WHERE v.terminology = 'SLKI' AND t.version_id = v.id) +
        (SELECT COUNT(DISTINCT code)::int FROM nursing_siki t WHERE v.terminology = 'SIKI' AND t.version_id = v.id) AS n_terms
      FROM nursing_standard_version v LEFT JOIN nursing_reference_source s ON s.id = v.source_id ORDER BY v.terminology, (v.status = 'active') DESC, v.created_at DESC`),
    q(`SELECT * FROM nursing_reference_source ORDER BY is_active DESC, title`),
    q(`SELECT c.*, (SELECT COUNT(*)::int FROM nursing_sdki t WHERE t.category_id = c.id) AS n_used FROM nursing_category c ORDER BY sort_order, name`),
    q(`SELECT s.*, (SELECT COUNT(*)::int FROM nursing_sdki t WHERE t.subcategory_id = s.id) AS n_used FROM nursing_subcategory s ORDER BY category_id, sort_order, name`),
    q(`SELECT 'SDKI' AS kind, status, COUNT(DISTINCT (version_id, code))::int AS n FROM nursing_sdki GROUP BY status
       UNION ALL SELECT 'SLKI', status, COUNT(DISTINCT (version_id, code))::int FROM nursing_slki GROUP BY status
       UNION ALL SELECT 'SIKI', status, COUNT(DISTINCT (version_id, code))::int FROM nursing_siki GROUP BY status
       UNION ALL SELECT 'MAPPING', status, COUNT(*)::int FROM nursing_mapping GROUP BY status`),
  ]);
  return json({
    versions, sources, categories, subcategories, counts, user_id: user.id,
    can: { author: can(MENU.terms, 'write'), map: can(MENU.mapping, 'write'), review: can(MENU.review, 'write'), seeReview: can(MENU.review),
      approve: can(MENU.approve, 'write'), publish: can(MENU.publish, 'write'), audit: can(MENU.audit), editor, cts: can(MENU.cts, 'write'), seeCts: can(MENU.cts) },
  });
});
