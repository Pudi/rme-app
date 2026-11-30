import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { logAuth } from '@/lib/security';

const MENU = 'master.help.articles';

/* Sunting artikel: bila judul/isi berubah → revisi baru bertanda versi aplikasi saat ini,
   updated_version ikut naik, dan konten bawaan tidak lagi ditimpa saat rilis berikutnya. */
export const PUT = authed(async (req, { user, params }) => {
  const a = await one('SELECT * FROM help_articles WHERE id = $1', [Number(params.id)]);
  if (!a) return err('Artikel tidak ditemukan.', 404);
  const b = await body(req);
  const title = String(b.title ?? a.title).trim(), text = String(b.body ?? a.body);
  if (!title || !text.trim()) return err('Judul dan isi wajib diisi.');
  if (b.menu_code && !(await one('SELECT 1 FROM menus WHERE code = $1', [b.menu_code]))) return err('Menu terkait tidak ditemukan.');
  const status = ['draft', 'published', 'archived'].includes(b.status) ? b.status : a.status;
  const contentChanged = title !== a.title || text !== a.body;
  await q(`UPDATE help_articles SET title=$2, body=$3, category=$4, menu_code=$5, status=$6, sort_order=$7,
      updated_version = CASE WHEN $8 THEN $9 ELSE updated_version END, edited_by = $10, updated_at = now() WHERE id = $1`,
    [a.id, title, text, String(b.category ?? a.category).trim(), b.menu_code === undefined ? a.menu_code : (b.menu_code || null), status,
      Number.isFinite(Number(b.sort_order)) ? Number(b.sort_order) : a.sort_order, contentChanged, APP_VERSION, user.id]);
  if (contentChanged) {
    await q(`INSERT INTO help_article_revisions (article_id, version, title, body, note, edited_by) VALUES ($1,$2,$3,$4,$5,$6)`,
      [a.id, APP_VERSION, title, text, String(b.note || 'Disunting').slice(0, 200), user.id]);
  }
  await logAuth(req, { userId: user.id, username: a.slug, method: 'ADMIN', event: 'HELP_UPDATE', status: 'SUCCESS', reason: `${status}${contentChanged ? `, revisi v${APP_VERSION}` : ''}` });
  return json({ ok: true });
}, MENU);

export const DELETE = authed(async (req, { user, params }) => {
  const a = await one('DELETE FROM help_articles WHERE id = $1 AND NOT is_builtin RETURNING slug', [Number(params.id)]);
  if (!a) return err('Artikel bawaan tidak dapat dihapus — ubah status menjadi Arsip.', 400);
  await logAuth(req, { userId: user.id, username: a.slug, method: 'ADMIN', event: 'HELP_DELETE', status: 'SUCCESS' });
  return json({ ok: true });
}, MENU);
