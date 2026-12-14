// Muat data terminologi aktual saat build bila sistem masih kosong (idempoten).
// - UCUM  : definisi resmi NLM @lhncbc/ucum-lhc (dibundel)
// - ICD-10: WHO 2019 dari PyPI simple-icd-10 (verifikasi SHA-256 PyPI)
// Import ulang/pembaruan dilakukan dari menu CTS › Import & Versi Rilis.
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import { unzipSync, strFromU8 } from 'fflate';
import { pool } from './_db.mjs';
import { loadKptlSatusehat } from './kptl-source.mjs';
import { loadSatusehatTerms } from './satusehat-terms.mjs';
import { loadDemo } from './demo-farmasi.mjs';

const db = pool();
if (!db) { console.warn('[cts-seed] DATABASE_URL belum diset, dilewati.'); process.exit(0); }
const sha256 = b => crypto.createHash('sha256').update(b).digest('hex');
const count = async s => (await db.query('SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = $1', [s])).rows[0].n;

async function load(system, version, source, format, checksum, rows, syns = [], effective = null) {
  const r = (await db.query(`INSERT INTO cts_releases (system_code, version, effective_date, source, checksum, status) VALUES ($1,$2,$3,$4,$5,'IMPORTING') RETURNING id`,
    [system, version, effective, source, checksum])).rows[0];
  const j = (await db.query(`INSERT INTO cts_import_jobs (release_id, system_code, source, format) VALUES ($1,$2,$3,$4) RETURNING id`, [r.id, system, source, format])).rows[0];
  for (let i = 0; i < rows.length; i += 2000) {
    const b = rows.slice(i, i + 2000);
    await db.query(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id)
      SELECT $1, c, d, 'active', k, NULLIF(p, ''), pr::jsonb, $2 FROM unnest($3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS t(c, d, k, p, pr)
      ON CONFLICT (system_code, code) DO NOTHING`,
      [system, r.id, b.map(x => x.code), b.map(x => x.display), b.map(x => x.kind || ''), b.map(x => x.parent_code || ''), b.map(x => JSON.stringify(x.properties || {}))]);
  }
  for (let i = 0; i < syns.length; i += 4000) {
    const b = syns.slice(i, i + 4000);
    await db.query(`INSERT INTO cts_designations (system_code, code, term) SELECT $1, c, t FROM unnest($2::text[], $3::text[]) AS x(c, t)`,
      [system, b.map(x => x.code), b.map(x => x.term)]);
  }
  await db.query(`UPDATE cts_releases SET status = 'ACTIVE', concept_count = $2, activated_at = now() WHERE id = $1`, [r.id, rows.length]);
  await db.query(`UPDATE cts_import_jobs SET status = 'DONE', rows_processed = $2, finished_at = now() WHERE id = $1`, [j.id, rows.length + syns.length]);
  await db.query(`INSERT INTO cts_audit (action, entity, entity_id, detail) VALUES ('IMPORT_DONE', 'release', $1, $2)`,
    [String(r.id), `${system} ${version}: ${rows.length} konsep (otomatis saat build), sha256 ${checksum.slice(0, 16)}…`]);
  console.log(`[cts-seed] ${system} ${version}: ${rows.length} konsep, ${syns.length} sinonim.`);
}

try {
  if (!(await count('UCUM'))) {
    const raw = readFileSync('node_modules/@lhncbc/ucum-lhc/data/ucumDefs.min.json');
    const defs = JSON.parse(raw.toString('utf8'));
    const cols = defs.units.config.map(c => (Array.isArray(c) ? c[0] : c));
    const v = (row, k) => row[cols.indexOf(k)];
    const rows = [], syns = [], seen = new Set();
    for (const row of defs.units.data) {
      const code = v(row, 'csCode_');
      if (!code || seen.has(code)) continue;
      seen.add(code);
      rows.push({ code, display: v(row, 'name_') || code, kind: v(row, 'isBase_') ? 'base-unit' : 'unit', properties: {
        printSymbol: v(row, 'printSymbol_') || '', property: v(row, 'property_') || '', class: v(row, 'class_') || '', isMetric: !!v(row, 'isMetric_'),
        ciCode: v(row, 'ciCode_') || '', category: v(row, 'category_') || '', guidance: v(row, 'guidance_') || '',
        loincProperty: v(row, 'loincProperty_') || '', baseUnit: v(row, 'csUnitString_') || '' } });
      for (const s of String(v(row, 'synonyms_') || '').split(';').map(x => x.trim()).filter(Boolean)) syns.push({ code, term: s });
    }
    await load('UCUM', 'ucum-lhc 8.0.1', 'npm:@lhncbc/ucum-lhc@8.0.1/data/ucumDefs.min.json', 'ucum-json', sha256(raw), rows, syns);
  }
  if (!(await count('ICD10'))) {
    try {
      const meta = await (await fetch('https://pypi.org/pypi/simple-icd-10/2.1.1/json')).json();
      const wheel = meta.urls.find(u => u.filename.endsWith('.whl'));
      const buf = Buffer.from(await (await fetch(wheel.url)).arrayBuffer());
      const digest = sha256(buf);
      if (digest !== wheel.digests.sha256) throw new Error('checksum tidak cocok');
      const xml = strFromU8(Object.values(unzipSync(new Uint8Array(buf), { filter: f => f.name.endsWith('icd_10_v2019.xml') }))[0]).replace(/^﻿/, '');
      const dec = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
      const out = [], st = [];
      const re = /<item type="([a-z]+)">|<\/item>|<name>([\s\S]*?)<\/name>|<description>([\s\S]*?)<\/description>/g;
      let m;
      while ((m = re.exec(xml))) {
        if (m[1]) st.push({ kind: m[1], code: '', display: '' });
        else if (m[0] === '</item>') { const it = st.pop(); out.push({ ...it, parent_code: st.length ? st[st.length - 1].code : null, properties: { edition: 'WHO 2019' } }); }
        else if (m[2] !== undefined && st.length) st[st.length - 1].code = dec(m[2].trim());
        else if (m[3] !== undefined && st.length) st[st.length - 1].display = dec(m[3].trim());
      }
      const rows = out.filter(r => r.code);
      if (rows.length < 10000) throw new Error(`jumlah kode tidak wajar (${rows.length})`);
      await load('ICD10', 'WHO 2019', wheel.url, 'who-icd10-xml', digest, rows, [], '2019-01-01');
    } catch (e) { console.warn('[cts-seed] ICD-10 dilewati:', e.message); }
  }
  // KPTL + mapping ICD-9-CM → KPTL dari dokumentasi resmi SATUSEHAT (sekali, bila belum dimuat).
  // T21: ICD-9-CM ikut dimuat dari lampiran mapping yang sama — dulu hanya dicoba saat KPTL kosong, sehingga bila
  // KPTL sudah ada tetapi ICD-9-CM kosong (unduhan sebelumnya gagal sebagian), tindakan operasi tak pernah bisa dikodekan.
  if ((await count('KPTL')) < 5000 || (await count('ICD9CM')) < 1000) {
    try {
      const r = await loadKptlSatusehat((sql, p) => db.query(sql, p));
      console.log(`[cts-seed] KPTL ${r.version}: ${r.concepts} kode, ${r.modifiers} modifier, ${r.changes} perubahan kode, ${r.mappings} padanan ICD-9-CM (${r.mappingVersion})${r.icd9 ? `, ${r.icd9} kode ICD-9-CM` : ''}.`);
    } catch (e) { console.warn('[cts-seed] KPTL dilewati:', e.message); }
  }
  // LOINC (lampiran lab & radiologi) + SNOMED CT/Terminologi Klinis Kemkes (lampiran per use case) dari SATUSEHAT
  // Ukuran: jumlah konsep yang berasal dari lampiran SATUSEHAT (bukan total kode, yang bisa berisi hasil import berkas Loinc.csv/RF2)
  const satusehatCount = async only => (await db.query(only === 'LOINC'
    ? `SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code IN ('LOINC', 'KEMKES') AND properties ? 'domain'`
    : `SELECT COUNT(*)::int AS n FROM cts_term_usage WHERE system_code = 'SNOMED'`)).rows[0].n;
  for (const [only, min] of [['LOINC', 1000], ['SNOMED', 200]]) {
    if ((await satusehatCount(only)) >= min) continue;
    try { console.log(`[cts-seed] SATUSEHAT ${only}:`, JSON.stringify(await loadSatusehatTerms((sql, p) => db.query(sql, p), { only }))); }
    catch (e) { console.warn(`[cts-seed] ${only} SATUSEHAT dilewati:`, e.message); }
  }
  // Data contoh KFA/ATC untuk uji coba, hanya bila menu masih kosong (dihapus otomatis saat data resmi masuk)
  for (const sys of ['ATC', 'KFA']) {
    if (await count(sys)) continue;
    try { console.log(`[cts-seed] ${sys}: ${await loadDemo((sql, p) => db.query(sql, p), sys)} konsep DATA CONTOH dimuat.`); }
    catch (e) { console.warn(`[cts-seed] Data contoh ${sys} dilewati:`, e.message); }
  }
  console.log('[cts-seed] Selesai.');
} finally { await db.end(); }
