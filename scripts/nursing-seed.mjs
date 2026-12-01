/* Impor paket Master Asuhan Keperawatan (SDKI–SLKI–SIKI, mapping, template CTS) saat build.
   - Paket terenkripsi: data/nursing-seed.enc; kunci NURSING_SEED_KEY (env sensitif Vercel). Tanpa kunci → dilewati.
   - Sekali per paket (nursing_import_log.payload_hash); seluruh impor dalam SATU transaksi (semua atau tidak sama sekali).
   - Tidak menimpa entri yang sudah ada (kode yang sudah ada pada versi standar dilewati & dilaporkan).
   - Data operasional RS → status Terbit; entri dengan kode bermasalah → Review klinis + catatan untuk Komite.
   - Kueri massal (jsonb_to_recordset) agar cepat walau build jauh dari database. */
import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { existsSync, readFileSync } from 'node:fs';
import { pool } from './_db.mjs';

const FILE = new URL('../data/nursing-seed.enc', import.meta.url);
const log = (...a) => console.log('[nursing-seed]', ...a);
const db = pool();
if (!db) { log('DATABASE_URL belum diset, dilewati.'); process.exit(0); }
if (!existsSync(FILE)) { log('paket tidak ada, dilewati.'); process.exit(0); }
const key = Buffer.from(process.env.DATA_SEED_KEY || process.env.NURSING_SEED_KEY || '', 'hex');
if (key.length !== 32) { log('DATA_SEED_KEY belum diset, impor dilewati.'); process.exit(0); }

const pkg = JSON.parse(readFileSync(FILE, 'utf8'));
let P;
try {
  const d = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(pkg.iv, 'base64'));
  d.setAuthTag(Buffer.from(pkg.tag, 'base64'));
  P = JSON.parse(gunzipSync(Buffer.concat([d.update(Buffer.from(pkg.data, 'base64')), d.final()])).toString('utf8'));
} catch { log('kunci tidak cocok / paket rusak, dilewati.'); process.exit(0); }
if (P.format !== 'rme-nursing-seed/1') { log('format paket tidak dikenal, dilewati.'); process.exit(0); }

const c = await db.connect();
const Q = (sql, params = []) => c.query(sql, params).then(r => r.rows);
const J = v => JSON.stringify(v);
try {
  if ((await Q('SELECT 1 FROM nursing_import_log WHERE payload_hash = $1', [pkg.hash])).length) { log(`paket ${pkg.hash.slice(0, 12)} sudah diimpor sebelumnya.`); process.exit(0); }
  const t0 = Date.now();
  await Q('BEGIN');
  const [src] = await Q(`INSERT INTO nursing_reference_source (title, publisher, edition, year, license_note)
    VALUES ($1, 'RSUD R.T. Notopuro Sidoarjo', 'Ekspor ' || $2, 2026, 'Konten mengacu SDKI, SLKI, SIKI (PPNI) edisi yang dipakai RS; untuk penggunaan internal. Diimpor dari master askep SIMRS lama.') RETURNING id`, [P.source.title, P.source.exported]);
  const ver = {};
  for (const k of ['SDKI', 'SLKI', 'SIKI']) {
    let v = (await Q(`SELECT id FROM nursing_standard_version WHERE terminology = $1 AND status = 'active'`, [k]))[0];
    if (!v) v = (await Q(`INSERT INTO nursing_standard_version (terminology, label, edition, year, source_id, status, effective_date, notes)
        VALUES ($1, $2, $3, 2017, $4, 'active', current_date, 'Dibuat otomatis saat impor master askep RS') ON CONFLICT (terminology, label) DO UPDATE SET status = 'active' RETURNING id`,
      [k, `${k} — Master RSUD R.T. Notopuro`, `${k} Edisi 1 (PPNI)`, src.id]))[0];
    ver[k] = Number(v.id);
  }
  // klasifikasi: cocokkan nama → tandai terverifikasi
  const cats = new Map((await Q('SELECT id, lower(name) AS n FROM nursing_category')).map(r => [r.n, Number(r.id)]));
  const subs = new Map((await Q('SELECT id, category_id, lower(name) AS n FROM nursing_subcategory')).map(r => [r.n, r]));
  const usedSub = new Set();
  const sum = { dilewati: {} };
  const fresh = async (k, table, rows) => {
    const have = new Set((await Q(`SELECT code FROM ${table} WHERE version_id = $1`, [ver[k]])).map(r => r.code));
    const skip = rows.filter(r => have.has(r.code)).map(r => r.code);
    if (skip.length) sum.dilewati[k] = skip;
    return rows.filter(r => !have.has(r.code));
  };
  const statusOf = r => (r.review ? 'review' : 'published');
  const revNote = r => (r.review ? 'Kode tidak sesuai format baku; koreksi kode sesuai buku resmi lalu ajukan ulang (impor master askep).' : null);
  const GOVCOLS = `status, revision_no, source_id, effective_date, review_note, approved_at, published_at`;
  const govSel = `x.status, 1, $2, current_date, x.review_note, CASE WHEN x.status = 'published' THEN now() END, CASE WHEN x.status = 'published' THEN now() END`;

  // ---- SDKI ----
  const sdki = (await fresh('SDKI', 'nursing_sdki', P.sdki)).map(r => {
    const s = subs.get(String(r.subcategory || '').toLowerCase()); if (s) usedSub.add(Number(s.id));
    return { ...r, status: statusOf(r), review_note: revNote(r), subcategory_id: s ? Number(s.id) : null, category_id: s ? Number(s.category_id) : (cats.get(String(r.category || '').toLowerCase()) || null) };
  });
  await Q(`INSERT INTO nursing_sdki (version_id, code, name, definition, notes, diagnosis_type, category_id, subcategory_id, ${GOVCOLS})
    SELECT $3, x.code, x.name, x.definition, x.notes, x.diagnosis_type, x.category_id, x.subcategory_id, ${govSel}
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, definition text, notes text, diagnosis_type text, category_id bigint, subcategory_id bigint, status text, review_note text)`,
    [J(sdki), src.id, ver.SDKI]);
  const comp = (table, cols, rows) => rows.length && Q(`INSERT INTO ${table} (sdki_id, ${cols.map(c => c[0]).join(', ')}, sequence_no)
    SELECT t.id, ${cols.map(c => `x.${c[0]}`).join(', ')}, x.seq FROM jsonb_to_recordset($1::jsonb) AS x(code text, ${cols.map(c => `${c[0]} ${c[1]}`).join(', ')}, seq int)
    JOIN nursing_sdki t ON t.version_id = $2 AND t.code = x.code AND t.source_id = $3`, [J(rows), ver.SDKI, src.id]);
  const flat = (key, map) => sdki.flatMap(r => r[key].map((v, i) => ({ code: r.code, seq: i + 1, ...map(v) })));
  await comp('nursing_sdki_etiology', [['etiology_group', 'text'], ['description', 'text']], flat('etiologies', v => ({ etiology_group: '', description: v })));
  await comp('nursing_sdki_symptom', [['level', 'text'], ['data_type', 'text'], ['description', 'text']], flat('symptoms', v => v));
  await comp('nursing_sdki_risk_factor', [['description', 'text']], flat('risk_factors', v => ({ description: v })));
  await comp('nursing_sdki_clinical_condition', [['description', 'text']], flat('conditions', v => ({ description: v })));
  if (usedSub.size) await Q('UPDATE nursing_subcategory SET verified = true WHERE id = ANY($1::bigint[])', [[...usedSub]]);
  if (usedSub.size) await Q(`UPDATE nursing_category SET verified = true, source_id = COALESCE(source_id, $2) WHERE id IN (SELECT category_id FROM nursing_subcategory WHERE id = ANY($1::bigint[]))`, [[...usedSub], src.id]);

  // ---- SLKI (+ indikator & skala 1–5 sesuai arah) ----
  const slki = (await fresh('SLKI', 'nursing_slki', P.slki)).map(r => ({ ...r, status: statusOf(r), review_note: revNote(r) }));
  await Q(`INSERT INTO nursing_slki (version_id, code, name, definition, notes, expectation, ${GOVCOLS})
    SELECT $3, x.code, x.name, x.definition, x.notes, x.expectation, ${govSel}
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, definition text, notes text, expectation text, status text, review_note text)`, [J(slki), src.id, ver.SLKI]);
  const inds = slki.flatMap(r => r.indicators.map((v, i) => ({ code: r.code, seq: i + 1, name: v.name, direction: ['meningkat', 'menurun', 'membaik'].includes(v.direction) ? v.direction : r.expectation })));
  if (inds.length) {
    await Q(`INSERT INTO nursing_slki_indicator (slki_id, name, measurement_type, sequence_no)
      SELECT t.id, x.name, x.direction, x.seq FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, direction text, seq int)
      JOIN nursing_slki t ON t.version_id = $2 AND t.code = x.code AND t.source_id = $3`, [J(inds), ver.SLKI, src.id]);
    // Skala SLKI 1–5: skor 5 = sesuai arah yang diharapkan
    await Q(`INSERT INTO nursing_slki_scale (indicator_id, score, description)
      SELECT i.id, s.n, (CASE i.measurement_type
          WHEN 'menurun' THEN ARRAY['Meningkat','Cukup Meningkat','Sedang','Cukup Menurun','Menurun']
          WHEN 'meningkat' THEN ARRAY['Menurun','Cukup Menurun','Sedang','Cukup Meningkat','Meningkat']
          ELSE ARRAY['Memburuk','Cukup Memburuk','Sedang','Cukup Membaik','Membaik'] END)[s.n]
      FROM nursing_slki_indicator i JOIN nursing_slki t ON t.id = i.slki_id AND t.source_id = $1 CROSS JOIN generate_series(1, 5) AS s(n)`, [src.id]);
  }

  // ---- SIKI (+ aktivitas & teks implementasi) ----
  const siki = (await fresh('SIKI', 'nursing_siki', P.siki)).map(r => ({ ...r, status: statusOf(r), review_note: revNote(r) }));
  await Q(`INSERT INTO nursing_siki (version_id, code, name, definition, notes, ${GOVCOLS})
    SELECT $3, x.code, x.name, x.definition, x.notes, ${govSel}
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, definition text, notes text, status text, review_note text)`, [J(siki), src.id, ver.SIKI]);
  const acts = siki.flatMap(r => r.activities.map((v, i) => ({ code: r.code, seq: i + 1, ...v })));
  if (acts.length) await Q(`INSERT INTO nursing_siki_activity (siki_id, activity_type, description, implementation_text, sequence_no)
    SELECT t.id, x.activity_type, x.description, COALESCE(x.implementation, ''), x.seq FROM jsonb_to_recordset($1::jsonb) AS x(code text, activity_type text, description text, implementation text, seq int)
    JOIN nursing_siki t ON t.version_id = $2 AND t.code = x.code AND t.source_id = $3`, [J(acts), ver.SIKI, src.id]);

  // ---- Mapping (terbit bila kedua ujungnya terbit) ----
  const mp = await Q(`INSERT INTO nursing_mapping (target_kind, sdki_version_id, sdki_code, target_version_id, target_code, priority, clinical_rationale, reference_note, ${GOVCOLS})
    SELECT x.kind, $2, x.sdki, CASE x.kind WHEN 'SLKI' THEN $3 ELSE $4 END, x.target, x.priority,
      CASE WHEN x.priority = 1 THEN 'Luaran/intervensi utama pada master askep RS (SIMRS lama).' ELSE 'Luaran/intervensi pendukung pada master askep RS (SIMRS lama).' END,
      $6, st.status, 1, $5, current_date, CASE WHEN st.status = 'review' THEN 'Salah satu terminologi masih Review klinis (impor).' END,
      CASE WHEN st.status = 'published' THEN now() END, CASE WHEN st.status = 'published' THEN now() END
    FROM jsonb_to_recordset($1::jsonb) AS x(kind text, sdki text, target text, priority int)
    CROSS JOIN LATERAL (SELECT CASE WHEN EXISTS (SELECT 1 FROM nursing_sdki d WHERE d.version_id = $2 AND d.code = x.sdki AND d.status = 'published')
        AND (EXISTS (SELECT 1 FROM nursing_slki l WHERE x.kind = 'SLKI' AND l.version_id = $3 AND l.code = x.target AND l.status = 'published')
          OR EXISTS (SELECT 1 FROM nursing_siki s WHERE x.kind = 'SIKI' AND s.version_id = $4 AND s.code = x.target AND s.status = 'published'))
        THEN 'published' ELSE 'review' END AS status) st
    WHERE NOT EXISTS (SELECT 1 FROM nursing_mapping m WHERE m.target_kind = x.kind AND m.sdki_version_id = $2 AND m.sdki_code = x.sdki AND m.target_code = x.target)
      AND EXISTS (SELECT 1 FROM nursing_sdki d WHERE d.version_id = $2 AND d.code = x.sdki)
    RETURNING id, status`, [J(P.mappings), ver.SDKI, ver.SLKI, ver.SIKI, src.id, P.source.title]);

  // ---- Template CTS awal: satu per diagnosis yang punya luaran & intervensi terbit ----
  const tpl = await Q(`INSERT INTO nursing_care_template (code, name, context, sdki_version_id, sdki_code, description, ${GOVCOLS})
    SELECT 'CTS-' || replace(d.code, '.', ''), 'Asuhan ' || d.name, 'umum', d.version_id, d.code,
      'Template awal dari mapping master askep RS. Luaran/intervensi utama terpilih otomatis; sesuaikan dengan kondisi pasien.',
      'published', 1, $1, current_date, NULL, now(), now()
    FROM nursing_sdki d
    WHERE d.version_id = $2 AND d.status = 'published' AND d.source_id = $1
      AND EXISTS (SELECT 1 FROM nursing_mapping m WHERE m.sdki_version_id = d.version_id AND m.sdki_code = d.code AND m.status = 'published' AND m.target_kind = 'SLKI')
      AND EXISTS (SELECT 1 FROM nursing_mapping m WHERE m.sdki_version_id = d.version_id AND m.sdki_code = d.code AND m.status = 'published' AND m.target_kind = 'SIKI')
      AND NOT EXISTS (SELECT 1 FROM nursing_care_template t WHERE t.code = 'CTS-' || replace(d.code, '.', ''))
    RETURNING id, sdki_code`, [src.id, ver.SDKI]);
  if (tpl.length) await Q(`INSERT INTO nursing_care_template_item (template_id, item_kind, target_version_id, target_code, is_default, sequence_no, indicators, activities)
    SELECT t.id, m.target_kind, m.target_version_id, m.target_code, m.priority = 1,
      row_number() OVER (PARTITION BY t.id, m.target_kind ORDER BY m.priority, m.id),
      CASE WHEN m.target_kind = 'SLKI' THEN COALESCE((SELECT jsonb_agg(i.name ORDER BY i.sequence_no) FROM nursing_slki l JOIN nursing_slki_indicator i ON i.slki_id = l.id
        WHERE l.version_id = m.target_version_id AND l.code = m.target_code AND l.status = 'published'), '[]') ELSE '[]' END,
      CASE WHEN m.target_kind = 'SIKI' THEN COALESCE((SELECT jsonb_agg(jsonb_build_object('activity_type', a.activity_type, 'description', a.description) ORDER BY a.sequence_no)
        FROM nursing_siki s JOIN nursing_siki_activity a ON a.siki_id = s.id WHERE s.version_id = m.target_version_id AND s.code = m.target_code AND s.status = 'published'), '[]') ELSE '[]' END
    FROM nursing_care_template t JOIN nursing_mapping m ON m.sdki_version_id = t.sdki_version_id AND m.sdki_code = t.sdki_code AND m.status = 'published'
    WHERE t.id = ANY($1::bigint[])`, [tpl.map(r => r.id)]);

  // ---- Audit & log ----
  const cnt = async (table, extra = '') => Number((await Q(`SELECT count(*) AS n FROM ${table} WHERE source_id = $1 ${extra}`, [src.id]))[0].n);
  Object.assign(sum, {
    sdki: await cnt('nursing_sdki'), slki: await cnt('nursing_slki'), siki: await cnt('nursing_siki'),
    review_klinis: (await cnt('nursing_sdki', "AND status = 'review'")) + (await cnt('nursing_slki', "AND status = 'review'")) + (await cnt('nursing_siki', "AND status = 'review'")),
    mapping: mp.length, mapping_review: mp.filter(m => m.status === 'review').length, template: tpl.length,
    indikator: inds.length, aktivitas: acts.length,
    komponen_sdki: sdki.reduce((a, r) => a + r.etiologies.length + r.symptoms.length + r.risk_factors.length + r.conditions.length, 0),
  });
  await Q(`INSERT INTO nursing_master_audit (actor_id, action, entity_type, entity_id, to_status, reason, detail)
    SELECT NULL, 'IMPORT', x.kind, t.id, t.status, $2, jsonb_build_object('code', t.code, 'source', 'master askep RS')
    FROM (SELECT 'SDKI' AS kind, id, code, status FROM nursing_sdki WHERE source_id = $1 UNION ALL SELECT 'SLKI', id, code, status FROM nursing_slki WHERE source_id = $1
      UNION ALL SELECT 'SIKI', id, code, status FROM nursing_siki WHERE source_id = $1) t JOIN LATERAL (SELECT t.kind) x ON true`, [src.id, `Impor ${P.source.title}`]);
  await Q(`INSERT INTO nursing_master_audit (actor_id, action, entity_type, entity_id, to_status, reason, detail) SELECT NULL, 'IMPORT', 'MAPPING', id, status, $2, NULL FROM nursing_mapping WHERE source_id = $1`, [src.id, `Impor ${P.source.title}`]);
  await Q(`INSERT INTO nursing_master_audit (actor_id, action, entity_type, entity_id, to_status, reason, detail) SELECT NULL, 'IMPORT', 'TEMPLATE', id, status, 'Template awal dibangkitkan dari mapping utama', jsonb_build_object('code', code) FROM nursing_care_template WHERE source_id = $1`, [src.id]);
  await Q('INSERT INTO nursing_import_log (payload_hash, source_title, summary) VALUES ($1,$2,$3)', [pkg.hash, P.source.title, J(sum)]);
  await Q('COMMIT');
  const skipped = Object.entries(sum.dilewati).map(([k, v]) => `${k} ${v.length}`).join(', ');
  log(`selesai ${Math.round((Date.now() - t0) / 100) / 10} dtk: SDKI ${sum.sdki}, SLKI ${sum.slki}, SIKI ${sum.siki} (review klinis ${sum.review_klinis}), mapping ${sum.mapping} (review ${sum.mapping_review}), template CTS ${sum.template}, indikator ${sum.indikator}, aktivitas ${sum.aktivitas}, komponen SDKI ${sum.komponen_sdki}${skipped ? `; dilewati karena sudah ada: ${skipped}` : ''}`);
} catch (e) {
  await c.query('ROLLBACK').catch(() => {});
  // Deploy tetap berjalan; impor dibatalkan utuh dan dicoba lagi pada deploy berikutnya
  console.error('[nursing-seed] GAGAL, seluruh impor dibatalkan (tidak ada perubahan):', e.message);
} finally { c.release(); await db.end(); }
