import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';

// Catatan rilis + artikel yang berubah di tiap versi; unseen = versi baru yang belum dilihat user
export const GET = authed(async (req, { user }) => {
  const releases = await q(`SELECT r.*, (SELECT COALESCE(json_agg(json_build_object('slug', a.slug, 'title', a.title, 'kind', a.kind) ORDER BY a.sort_order), '[]')
      FROM help_articles a WHERE a.updated_version = r.version AND a.status = 'published') AS articles
    FROM app_releases r ORDER BY string_to_array(r.version, '.')::int[] DESC`);
  return json({ version: APP_VERSION, releases, unseen: user.last_seen_version !== APP_VERSION, last_seen: user.last_seen_version || null });
});
