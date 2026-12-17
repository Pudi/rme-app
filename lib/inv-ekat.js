import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { getSettings, auditQ, bad, txt, isUuid } from './inv';
import { parseEkatalog, referencePrice, comparePrice } from './inv-ekat-calc';

/* e-Katalog LKPP (v0.107.0): harga acuan per kode e-Katalog (Formularium › atribut obat `ekatalog_code`). Jalur utama = impor berkas CSV/JSON; jalur API = adaptor opsional
   yang membaca env EKATALOG_API_URL / EKATALOG_API_KEY (tidak pernah di repo; diisi pemilik di Vercel) dan memakai pengurai yang sama. Format/endpoint API resmi belum
   diverifikasi (container pengembangan tidak dapat menjangkau e-Katalog) — gunakan impor berkas sampai adaptor diuji pada layanan nyata. Tidak menggantikan PO: hanya pembanding. */
const CHUNK = 400;
const envv = k => String(process.env[k] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
export const ekatApiConfigured = () => /^https:\/\//i.test(envv('EKATALOG_API_URL'));

export async function ekatStatus() {
  const [tot, imports, cov, miss] = await Promise.all([
    one(`SELECT count(*)::int AS rows, count(DISTINCT ekatalog_code)::int AS codes, max(imported_at) AS last_at,
        count(*) FILTER (WHERE (valid_from IS NULL OR valid_from <= current_date) AND (valid_to IS NULL OR valid_to >= current_date))::int AS active FROM inv.ekat_price`),
    q(`SELECT i.id, i.at, i.source, i.file_name, i.rows_total, i.rows_ok, i.rows_bad, i.note, u.nama AS by_name FROM inv.ekat_import i LEFT JOIN users u ON u.id = i.by ORDER BY i.at DESC LIMIT 8`),
    one(`SELECT count(*) FILTER (WHERE a.ekatalog_code <> '')::int AS with_code,
        count(*) FILTER (WHERE a.ekatalog_code <> '' AND EXISTS (SELECT 1 FROM inv.ekat_price p WHERE p.ekatalog_code = a.ekatalog_code))::int AS with_price
      FROM inv.item_attr a JOIN inv.v_item i ON i.item_id = a.item_id WHERE i.is_active AND i.kind = 'OBAT'`),
    q(`SELECT i.code, i.name, a.ekatalog_code FROM inv.item_attr a JOIN inv.v_item i ON i.item_id = a.item_id WHERE i.is_active AND i.kind = 'OBAT' AND a.ekatalog_code <> ''
        AND NOT EXISTS (SELECT 1 FROM inv.ekat_price p WHERE p.ekatalog_code = a.ekatalog_code) ORDER BY i.name LIMIT 15`),
  ]);
  return { total: tot, imports, coverage: cov, missing: miss, api: { configured: ekatApiConfigured() } };
}

/* Simpan baris hasil urai (chunk). Baris identik (kode, pemasok, harga, tanggal mulai) tidak digandakan → impor ulang berkas yang sama aman. */
async function persist(user, ip, parsed, { source, file_name, note }) {
  const batch = randomUUID(), rows = parsed.rows;
  const qs = [];
  for (let i = 0; i < rows.length; i += CHUNK) {
    const c = rows.slice(i, i + CHUNK);
    qs.push([`INSERT INTO inv.ekat_price (ekatalog_code, product_name, manufacturer, supplier, price, unit, valid_from, valid_to, source, batch_id, imported_by)
      SELECT t.code, t.pname, t.mf, t.sp, t.price, t.unit, t.vf, t.vt, $9, $10::uuid, $11::int
      FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::numeric[], $6::text[], $7::date[], $8::date[]) AS t(code, pname, mf, sp, price, unit, vf, vt)
      WHERE NOT EXISTS (SELECT 1 FROM inv.ekat_price e WHERE e.ekatalog_code = t.code AND e.supplier = t.sp AND e.price = t.price AND e.valid_from IS NOT DISTINCT FROM t.vf)`,
    [c.map(r => r.ekatalog_code), c.map(r => r.product_name), c.map(r => r.manufacturer), c.map(r => r.supplier), c.map(r => r.price), c.map(r => r.unit), c.map(r => r.valid_from), c.map(r => r.valid_to), source, batch, user.id]]);
  }
  qs.push([`INSERT INTO inv.ekat_import (id, by, source, file_name, rows_total, rows_ok, rows_bad, note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [batch, user.id, source, txt(file_name, 160), rows.length + parsed.bad.length, rows.length, parsed.bad.length, txt(note, 300)]]);
  qs.push(auditQ(user, ip, 'EKAT_IMPORT', 'ekat', batch, null, { source, file: txt(file_name, 160), ok: rows.length, bad: parsed.bad.length }));
  await tx(qs);
  return batch;
}
const summary = p => ({ rows: p.rows.length, bad: p.bad.slice(0, 20), bad_total: p.bad.length, columns: p.columns, missing: p.missing,
  sample: p.rows.slice(0, 5), codes: new Set(p.rows.map(r => r.ekatalog_code)).size });

/* b: { text, file_name, dry_run } — dry_run = pratinjau hasil urai tanpa menyimpan */
export async function ekatImport(user, ip, b) {
  const text = String(b.text ?? '');
  if (text.trim().length < 10) throw bad('Isi atau unggah berkas harga e-Katalog (CSV atau JSON).', 'text');
  if (text.length > 5_000_000) throw bad('Berkas terlalu besar (maks. ±5 MB). Pecah per bagian.', 'text');
  const parsed = parseEkatalog(text);
  if (parsed.missing.length) throw bad(`Kolom wajib tidak ditemukan: ${parsed.missing.map(m => (m === 'price' ? 'harga' : 'kode produk')).join(', ')}. Kolom terbaca: ${Object.values(parsed.columns).join(', ') || '(tidak ada)'}.`, 'text');
  if (!parsed.rows.length) throw bad(`Tidak ada baris valid. ${parsed.bad[0] ? `Contoh: baris ${parsed.bad[0].line} — ${parsed.bad[0].reason}.` : ''}`, 'text');
  if (b.dry_run) return { dry_run: true, ...summary(parsed) };
  const batch = await persist(user, ip, parsed, { source: 'IMPORT', file_name: b.file_name });
  return { dry_run: false, batch, ...summary(parsed) };
}

/* Sinkron API (opsional): GET EKATALOG_API_URL dengan kunci dari env; respons JSON dibaca oleh pengurai yang sama. */
export async function ekatSync(user, ip) {
  if (!ekatApiConfigured()) throw bad('Sinkron API e-Katalog belum dikonfigurasi (env EKATALOG_API_URL / EKATALOG_API_KEY diisi pemilik di Vercel). Gunakan impor berkas.', 'api', 409, 'EKAT-NOCONF');
  let r;
  try {
    r = await fetch(envv('EKATALOG_API_URL'), { headers: { accept: 'application/json', ...(envv('EKATALOG_API_KEY') ? { authorization: `Bearer ${envv('EKATALOG_API_KEY')}` } : {}) }, signal: AbortSignal.timeout(30_000) });
  } catch (e) { throw bad(`e-Katalog tidak dapat dihubungi: ${e.name === 'TimeoutError' ? 'waktu habis' : 'koneksi gagal'}.`, 'api', 502, 'EKAT-NET'); }
  if (!r.ok) throw bad(`e-Katalog menolak permintaan (HTTP ${r.status}).`, 'api', 502, 'EKAT-HTTP');
  const text = await r.text();
  const parsed = parseEkatalog(text);
  if (parsed.missing.length || !parsed.rows.length) throw bad('Respons e-Katalog tidak dikenali (kolom kode produk/harga tidak ditemukan). Gunakan impor berkas.', 'api', 502, 'EKAT-FORMAT');
  const batch = await persist(user, ip, parsed, { source: 'API', file_name: '', note: 'Sinkron API' });
  return { batch, ...summary(parsed) };
}

export async function ekatSearch({ q: s = '', limit = 40 } = {}) {
  const t = txt(s, 60);
  const lim = Math.min(200, Math.max(1, Math.round(Number(limit) || 40)));
  return q(`SELECT p.ekatalog_code, p.product_name, p.manufacturer, p.supplier, p.price::float8 AS price, p.unit, p.valid_from::text AS valid_from, p.valid_to::text AS valid_to, p.source
    FROM inv.ekat_price p WHERE ($1 = '' OR p.ekatalog_code ILIKE $2 OR p.product_name ILIKE $2 OR p.supplier ILIKE $2) ORDER BY p.ekatalog_code, p.price LIMIT ${lim}`, [t, `%${t}%`]);
}

/* Harga acuan + pembanding untuk sekumpulan item (id inv.v_item). → Map<item_id, { code, ...comparePrice }> ; unit_price opsional per item */
export async function ekatForItems(items, tolPct = null) {
  const list = (items || []).filter(i => isUuid(i.item_id));
  if (!list.length) return new Map();
  const tol = tolPct == null ? Number((await getSettings()).ekat_tol_pct) || 0 : tolPct;
  const attrs = await q(`SELECT item_id, ekatalog_code FROM inv.item_attr WHERE item_id = ANY($1::uuid[]) AND ekatalog_code <> ''`, [list.map(i => i.item_id)]);
  const codeOf = new Map(attrs.map(a => [a.item_id, a.ekatalog_code]));
  const codes = [...new Set(codeOf.values())];
  const prices = codes.length ? await q(`SELECT ekatalog_code, supplier, price::float8 AS price, valid_from::text AS valid_from, valid_to::text AS valid_to FROM inv.ekat_price WHERE ekatalog_code = ANY($1::text[])`, [codes]) : [];
  const by = new Map();
  for (const p of prices) (by.get(p.ekatalog_code) || by.set(p.ekatalog_code, []).get(p.ekatalog_code)).push(p);
  const out = new Map();
  for (const it of list) {
    const code = codeOf.get(it.item_id);
    if (!code) { out.set(it.item_id, { code: '', level: 'nocode', diff_pct: null }); continue; }
    const ref = referencePrice(by.get(code) || []);
    out.set(it.item_id, { code, ...(ref ? comparePrice(it.unit_price ?? null, ref, tol) : { level: 'noprice', diff_pct: null }), ...(ref ? { ref_price: ref.price, supplier: ref.supplier, state: ref.state } : {}) });
  }
  return out;
}
