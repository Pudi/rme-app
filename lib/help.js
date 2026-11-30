import 'server-only';
import { q } from './db';
import { can } from './access';

/* Artikel bantuan yang boleh dilihat user: published + (tanpa menu ATAU user boleh membaca menu terkait).
   Pengelola konten (hak tulis master.help.articles) juga melihat draft. */
export async function visibleArticles(access, { kind, q: text = '', slug } = {}) {
  const editor = can(access, 'master.help.articles', 'write');
  const rows = await q(`SELECT a.id, a.slug, a.kind, a.category, a.title, a.body, a.menu_code, a.since_version, a.updated_version, a.status, a.sort_order, a.updated_at,
      m.label AS menu_label, m.path AS menu_path
    FROM help_articles a LEFT JOIN menus m ON m.code = a.menu_code
    WHERE ($1::text IS NULL OR a.kind = $1) AND ($2::text IS NULL OR a.slug = $2)
      AND (a.status = 'published' OR ($3 AND a.status = 'draft'))
      AND ($4 = '' OR lower(a.title || ' ' || a.body || ' ' || a.category) LIKE '%' || $4 || '%')
    ORDER BY a.sort_order, a.id`, [kind || null, slug || null, editor, String(text).toLowerCase().trim()]);
  return rows.filter(a => !a.menu_code || can(access, a.menu_code, 'read'));
}
