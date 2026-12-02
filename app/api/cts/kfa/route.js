import { authed, body, json, err } from '@/lib/http';
import { q, one } from '@/lib/db';
import { clearDemo, DEMO_VERSION } from '../../../../scripts/demo-farmasi.mjs';
import { kfaSearch, ssCredentialed, ssConfig } from '@/lib/satusehat';

/* KFA (Kamus Farmasi & Alat Kesehatan) SATUSEHAT — produk farmasi.
   Level dari prefiks kode resmi: 91… BZA (Bahan Zat Aktif) · 92… POV (Produk Obat Virtual) · 93… POA (Produk Obat Aktual).
   GET  ?view=summary | list&q=&level=&page= | live&q=&page=
   POST { action: 'save', item } | { action: 'sync', page } — sinkron bertahap dari API KFA SATUSEHAT (butuh kredensial di server) */
const SIZE = 25, SYNC_PAGES = 4, SYNC_SIZE = 100;
const MENU = 'master.pharmacy.kfa';
const levelOf = c => (String(c).startsWith('91') ? 'BZA' : String(c).startsWith('92') ? 'POV' : String(c).startsWith('93') ? 'POA' : 'lain');
const pick = (x, ...k) => { for (const key of k) { const v = key.split('.').reduce((o, p) => (o == null ? o : o[p]), x); if (v != null && v !== '' && typeof v !== 'object') return String(v); } return ''; };
const props = it => {
  const r = it.raw || {};
  return { level: levelOf(it.kfa_code), atc: pick(r, 'atc.code', 'atc_code', 'atc'), dosage_form: pick(r, 'dosage_form.name', 'sediaan.name', 'dosage_form'),
    nie: it.nie || '', manufacturer: it.manufacturer || '', brand: it.brand || '', uom: it.uom || '', sumber: 'API KFA SATUSEHAT',
    active_ingredients: (Array.isArray(r.active_ingredients) ? r.active_ingredients : []).map(a => [a.zat_aktif || a.name, a.kekuatan_zat_aktif || a.strength].filter(Boolean).join(' ')).filter(Boolean).slice(0, 6) };
};
async function upsert(items, relId) {
  const rows = items.filter(i => /^\d{6,12}$/.test(i.kfa_code));
  if (!rows.length) return 0;
  await q(`INSERT INTO cts_concepts (system_code, code, display, status, kind, properties, release_id, updated_at)
    SELECT 'KFA', c, d, s, k, p::jsonb, $1, now() FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS t(c, d, s, k, p)
    ON CONFLICT (system_code, code) DO UPDATE SET display = EXCLUDED.display, status = EXCLUDED.status, kind = EXCLUDED.kind,
      properties = cts_concepts.properties || EXCLUDED.properties, release_id = COALESCE(EXCLUDED.release_id, cts_concepts.release_id), updated_at = now()`,
    [relId, rows.map(i => i.kfa_code), rows.map(i => (i.name || i.kfa_code).slice(0, 2000)), rows.map(i => (i.active ? 'active' : 'inactive')),
      rows.map(i => levelOf(i.kfa_code)), rows.map(i => JSON.stringify(props(i)))]);
  return rows.length;
}

export const GET = authed(async req => {
  const sp = req.nextUrl.searchParams;
  const view = sp.get('view') || 'list';
  const t = (sp.get('q') || '').trim().toLowerCase(), like = `%${t}%`;
  const page = Math.max(1, Number(sp.get('page')) || 1);
  if (view === 'summary') {
    const [lv, rel] = await Promise.all([
      q(`SELECT kind, COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KFA' GROUP BY 1`),
      one(`SELECT version, activated_at, concept_count FROM cts_releases WHERE system_code = 'KFA' AND status IN ('ACTIVE', 'IMPORTING') ORDER BY id DESC LIMIT 1`),
    ]);
    const demo = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KFA' AND properties->>'contoh' = 'true'`)).n;
    return json({ levels: Object.fromEntries(lv.map(x => [x.kind || 'lain', x.n])), total: lv.reduce((a, x) => a + x.n, 0), release: rel, demo, demoVersion: DEMO_VERSION, credentialed: ssCredentialed(), env: ssConfig().env });
  }
  if (view === 'list') {
    const level = sp.get('level') || '';
    const where = `c.system_code = 'KFA' AND ($1 = '' OR lower(c.code) LIKE $2 OR lower(c.display) LIKE $2 OR lower(coalesce(c.properties->>'atc', '')) LIKE $2
      OR lower(coalesce(c.properties->>'manufacturer', '')) LIKE $2) AND ($3 = '' OR c.kind = $3)`;
    const params = [t, like, level];
    const total = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts c WHERE ${where}`, params)).n;
    const rows = await q(`SELECT c.code, c.display, c.kind, c.status, c.parent_code, c.properties AS p,
        (SELECT display FROM cts_concepts a WHERE a.system_code = 'ATC' AND a.code = c.properties->>'atc') AS atc_name
      FROM cts_concepts c WHERE ${where} ORDER BY CASE WHEN lower(c.code) = $1 THEN 0 ELSE 1 END, c.display LIMIT ${SIZE} OFFSET ${(page - 1) * SIZE}`, params);
    return json({ rows, total, page, size: SIZE });
  }
  if (view === 'live') {
    try {
      const r = await kfaSearch({ keyword: sp.get('q') || '', page, size: 20, productType: 'farmasi' });
      if (!r.configured) return json({ configured: false, env: r.env, rows: [], total: 0 });
      const have = new Set((await q(`SELECT code FROM cts_concepts WHERE system_code = 'KFA' AND code = ANY($1::text[])`, [r.items.map(i => i.kfa_code)])).map(x => x.code));
      return json({ configured: true, env: r.env, total: r.total, page, size: 20, rows: r.items.map(i => ({ ...i, raw: undefined, level: levelOf(i.kfa_code), saved: have.has(i.kfa_code), p: props(i) })) });
    } catch (e) { return err(e.message, 502); }
  }
  return err('Tampilan tidak dikenal.', 400);
}, MENU);

export const POST = authed(async (req, { user }) => {
  const b = await body(req);
  if (b.action === 'save') {
    const it = b.item || {};
    if (!/^\d{6,12}$/.test(String(it.kfa_code || ''))) return err('Kode KFA tidak valid.');
    await upsert([{ ...it, raw: { ...(it.p || {}) }, active: it.active !== false }], null);
    return json({ ok: true });
  }
  if (b.action === 'sync') {
    if (!ssCredentialed()) return err('Kredensial SATUSEHAT belum diset di server (SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET).', 409);
    const start = Math.max(1, Number(b.page) || 1);
    if (start === 1) await clearDemo((sql, p) => q(sql, p).then(rows => ({ rows })), 'KFA');
    let rel = start === 1 ? null : await one(`SELECT id FROM cts_releases WHERE system_code = 'KFA' AND status = 'IMPORTING' ORDER BY id DESC LIMIT 1`);
    if (!rel) rel = await one(`INSERT INTO cts_releases (system_code, version, source, status, imported_by) VALUES ('KFA', $1, 'API KFA SATUSEHAT (kfa-v2/products/all, farmasi)', 'IMPORTING', $2) RETURNING id`,
      [`SATUSEHAT ${ssConfig().env} ${new Date().toISOString().slice(0, 10)}`, user.id]);
    let saved = 0, total = 0, pg = start;
    for (; pg < start + SYNC_PAGES; pg++) {
      const r = await kfaSearch({ page: pg, size: SYNC_SIZE, productType: 'farmasi' });
      total = Number(r.total) || total;
      saved += await upsert(r.items, rel.id);
      if (r.items.length < SYNC_SIZE) { pg++; break; }
    }
    const done = !total || (pg - 1) * SYNC_SIZE >= total;
    if (done) {
      const n = (await one(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KFA' AND release_id = $1`, [rel.id])).n;
      await q(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = 'KFA' AND status = 'ACTIVE' AND id <> $1`, [rel.id]);
      await q(`UPDATE cts_releases SET status = 'ACTIVE', concept_count = $2, activated_at = now() WHERE id = $1`, [rel.id, n]);
      await q(`INSERT INTO cts_audit (actor_id, action, entity, entity_id, detail) VALUES ($1, 'IMPORT_DONE', 'release', $2, $3)`, [user.id, String(rel.id), `KFA SATUSEHAT: ${n} produk farmasi`]);
    }
    return json({ ok: true, saved, total, next: done ? null : pg, done });
  }
  return err('Aksi tidak dikenal.');
}, { menu: MENU, action: 'write' });
