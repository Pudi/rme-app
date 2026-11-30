import { ncRoute, json, err } from '@/lib/nursing-http';
import { q, one } from '@/lib/db';
import { audit, MENU } from '@/lib/nursing';

const clean = b => ({ code: String(b.code || '').trim().toUpperCase().slice(0, 20), name: String(b.name || '').trim().slice(0, 200), description: String(b.description || '').trim().slice(0, 1000),
  sort_order: Number(b.sort_order) || 0, status: b.status === 'inactive' ? 'inactive' : 'active', verified: !!b.verified });

/* Kategori & subkategori (blueprint 6.4): kode, induk, status, urutan, verifikasi; tanpa hapus bila dipakai */
export const POST = ncRoute(async (req, { user }) => {
  const b = await req.json(); const d = clean(b);
  if (!/^[A-Z0-9-]{1,20}$/.test(d.code) || d.name.length < 2) return err('Kode dan nama wajib diisi.');
  if (b.type === 'sub') {
    if (!(await one('SELECT 1 FROM nursing_category WHERE id = $1', [Number(b.category_id)]))) return err('Pilih kategori induk.');
    const r = await one(`INSERT INTO nursing_subcategory (category_id, code, name, description, sort_order, status, verified, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [Number(b.category_id), d.code, d.name, d.description, d.sort_order, d.status, d.verified, user.id]);
    await audit(user.id, 'CREATE', 'SUBCATEGORY', r.id, { detail: { code: d.code } }); return json({ ok: true, id: r.id });
  }
  const r = await one(`INSERT INTO nursing_category (code, name, description, sort_order, status, verified, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [d.code, d.name, d.description, d.sort_order, d.status, d.verified, user.id]);
  await audit(user.id, 'CREATE', 'CATEGORY', r.id, { detail: { code: d.code } }); return json({ ok: true, id: r.id });
}, [MENU.terms]);

export const PUT = ncRoute(async (req, { user }) => {
  const b = await req.json(); const d = clean(b);
  if (d.name.length < 2) return err('Nama wajib diisi.');
  if (b.type === 'sub') {
    const cur = await one('SELECT * FROM nursing_subcategory WHERE id = $1', [Number(b.id)]);
    if (!cur) return err('Subkategori tidak ditemukan.', 404);
    if (Number(b.category_id) !== Number(cur.category_id) && await one('SELECT 1 FROM nursing_sdki WHERE subcategory_id = $1', [cur.id])) return err('Subkategori sudah dipakai diagnosis; induk tidak dapat dipindah.', 409);
    await q(`UPDATE nursing_subcategory SET category_id = $2, name = $3, description = $4, sort_order = $5, status = $6, verified = $7, updated_by = $8, updated_at = now() WHERE id = $1`,
      [cur.id, Number(b.category_id) || cur.category_id, d.name, d.description, d.sort_order, d.status, d.verified, user.id]);
    await audit(user.id, 'UPDATE', 'SUBCATEGORY', cur.id, { detail: { code: cur.code, status: d.status, verified: d.verified } }); return json({ ok: true });
  }
  const cur = await one('SELECT * FROM nursing_category WHERE id = $1', [Number(b.id)]);
  if (!cur) return err('Kategori tidak ditemukan.', 404);
  await q(`UPDATE nursing_category SET name = $2, description = $3, sort_order = $4, status = $5, verified = $6, updated_by = $7, updated_at = now() WHERE id = $1`,
    [cur.id, d.name, d.description, d.sort_order, d.status, d.verified, user.id]);
  await audit(user.id, 'UPDATE', 'CATEGORY', cur.id, { detail: { code: cur.code, status: d.status, verified: d.verified } }); return json({ ok: true });
}, [MENU.terms]);
