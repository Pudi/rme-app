import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { APP_VERSION } from '@/lib/version';
import { logAuth } from '@/lib/security';

const MENU = 'master.help.articles';
export const GET = authed(async () => json({ version: APP_VERSION, items: await q(`SELECT a.*, u.nama AS edited_by_nama, m.label AS menu_label
  FROM help_articles a LEFT JOIN users u ON u.id = a.edited_by LEFT JOIN menus m ON m.code = a.menu_code ORDER BY a.kind DESC, a.sort_order, a.id`),
  menus: await q(`SELECT code, label, kind FROM menus WHERE kind = 'PAGE' ORDER BY sort_order`) }), MENU);

// Artikel baru — since/updated = versi aplikasi saat ini
export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  const slug = String(b.slug || '').trim().toLowerCase();
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return err('Slug 3-60 karakter: huruf kecil, angka, tanda hubung.');
  if (!['GUIDE', 'FAQ'].includes(b.kind)) return err('Jenis harus Panduan atau FAQ.');
  if (!String(b.title || '').trim() || !String(b.body || '').trim()) return err('Judul dan isi wajib diisi.');
  if (b.menu_code && !(await one('SELECT 1 FROM menus WHERE code = $1', [b.menu_code]))) return err('Menu terkait tidak ditemukan.');
  const sort = (await one('SELECT COALESCE(MAX(sort_order), 0) + 10 AS n FROM help_articles')).n;
  const r = await one(`INSERT INTO help_articles (slug, kind, category, title, body, menu_code, since_version, updated_version, status, sort_order, edited_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8,$9,$10) ON CONFLICT (slug) DO NOTHING RETURNING id`,
    [slug, b.kind, String(b.category || 'Umum').trim(), String(b.title).trim(), String(b.body), b.menu_code || null, APP_VERSION,
      ['draft', 'published'].includes(b.status) ? b.status : 'draft', sort, user.id]);
  if (!r) return err('Slug sudah dipakai.');
  await q(`INSERT INTO help_article_revisions (article_id, version, title, body, note, edited_by) VALUES ($1,$2,$3,$4,'Dibuat',$5)`, [r.id, APP_VERSION, b.title, b.body, user.id]);
  await logAuth(req, { userId: user.id, username: slug, method: 'ADMIN', event: 'HELP_CREATE', status: 'SUCCESS', reason: `${b.kind} v${APP_VERSION}` });
  return json({ ok: true, id: r.id });
}, MENU);
