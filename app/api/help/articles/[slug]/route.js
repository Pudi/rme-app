import { authed, json, err } from '@/lib/http';
import { q } from '@/lib/db';
import { getAccess, reqCtx } from '@/lib/access';
import { visibleArticles } from '@/lib/help';

// Satu artikel + riwayat revisi per versi
export const GET = authed(async (req, { user, params }) => {
  const access = await getAccess(user, reqCtx(req));
  const [a] = await visibleArticles(access, { slug: params.slug });
  if (!a) return err('Artikel tidak ditemukan atau tidak tersedia untuk hak akses Anda.', 404);
  const revisions = await q(`SELECT r.version, r.note, r.created_at, u.nama AS oleh FROM help_article_revisions r LEFT JOIN users u ON u.id = r.edited_by
    WHERE r.article_id = $1 ORDER BY r.id DESC LIMIT 20`, [a.id]);
  return json({ ...a, revisions });
});
