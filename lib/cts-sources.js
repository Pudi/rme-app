import 'server-only';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { loadKptlSatusehat } from '../scripts/kptl-source.mjs';
import { loadSatusehatTerms } from '../scripts/satusehat-terms.mjs';
import { q } from './db';
import { audit, failRelease, finishRelease, replaceDesignations, startRelease, upsertConcepts } from './cts';

const sha256 = buf => crypto.createHash('sha256').update(buf).digest('hex');

/* Sumber data aktual yang dapat dimuat langsung oleh server (tanpa upload file):
   - UCUM : definisi unit resmi dari paket NLM @lhncbc/ucum-lhc (dibundel di aplikasi)
   - ICD10: data WHO ICD-10 versi 2019 dari paket PyPI simple-icd-10 (diunduh saat import, diverifikasi SHA-256 PyPI) */
export const BUILTIN_SOURCES = {
  'ucum-nlm': { system: 'UCUM', label: 'UCUM — definisi unit resmi NLM (@lhncbc/ucum-lhc 8.0.1)', run: importUcum },
  'icd10-who-2019': { system: 'ICD10', label: 'ICD-10 WHO versi 2019 (bab, blok, kategori, subkategori)', run: importIcd10Who },
  'kptl-satusehat': { system: 'KPTL', label: 'KPTL SATUSEHAT Kemenkes — nomenklatur, layanan kamar, modifier, perubahan kode + mapping ICD-9-CM → KPTL',
    run: async userId => loadKptlSatusehat(async (sql, p) => ({ rows: await q(sql, p) }), { userId }) },
  'loinc-satusehat': { system: 'LOINC', label: 'LOINC SATUSEHAT — lampiran laboratorium (PK, PA, mikrobiologi, parasitologi), radiologi, kedokteran nuklir + answer list',
    run: async userId => loadSatusehatTerms(async (sql, p) => ({ rows: await q(sql, p) }), { userId, only: 'LOINC' }) },
  'snomed-satusehat': { system: 'SNOMED', label: 'SNOMED CT subset SATUSEHAT + Terminologi Klinis Kemkes — dari Lampiran Terminologi per use case',
    run: async userId => loadSatusehatTerms(async (sql, p) => ({ rows: await q(sql, p) }), { userId, only: 'SNOMED' }) },
};

export async function runBuiltin(key, userId) {
  const src = BUILTIN_SOURCES[key];
  if (!src) throw new Error('Sumber tidak dikenal.');
  return src.run(userId);
}

async function importUcum(userId) {
  const file = path.join(process.cwd(), 'node_modules', '@lhncbc', 'ucum-lhc', 'data', 'ucumDefs.min.json');
  const raw = readFileSync(file);
  const defs = JSON.parse(raw.toString('utf8'));
  const cols = defs.units.config.map(c => (Array.isArray(c) ? c[0] : c));
  const col = (row, name) => row[cols.indexOf(name)];
  const { release, job } = await startRelease({ system: 'UCUM', version: 'ucum-lhc 8.0.1', source: 'npm:@lhncbc/ucum-lhc@8.0.1/data/ucumDefs.min.json', format: 'ucum-json', userId });
  try {
    const concepts = [], syns = [];
    for (const row of defs.units.data) {
      const code = col(row, 'csCode_');
      if (!code) continue;
      concepts.push({
        code, display: col(row, 'name_') || code, kind: col(row, 'isBase_') ? 'base-unit' : 'unit',
        properties: {
          printSymbol: col(row, 'printSymbol_') || '', property: col(row, 'property_') || '', class: col(row, 'class_') || '',
          isMetric: !!col(row, 'isMetric_'), ciCode: col(row, 'ciCode_') || '', category: col(row, 'category_') || '',
          guidance: col(row, 'guidance_') || '', loincProperty: col(row, 'loincProperty_') || '', baseUnit: col(row, 'csUnitString_') || '',
        },
      });
      for (const s of String(col(row, 'synonyms_') || '').split(';').map(x => x.trim()).filter(Boolean)) syns.push({ code, term: s, use: 'synonym' });
    }
    await upsertConcepts('UCUM', release.id, concepts);
    await replaceDesignations('UCUM', syns);
    const n = await finishRelease(release.id, job.id, { checksum: sha256(raw), rows: concepts.length, actorId: userId });
    return { release: release.id, concepts: n, synonyms: syns.length };
  } catch (e) { await failRelease(release.id, job.id, e.message, userId); throw e; }
}

const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');

// Parser XML sederhana untuk struktur <item type><name/><description/> bersarang
export function parseIcd10Xml(xml) {
  const out = [];
  const stack = [];
  const re = /<item type="([a-z]+)">|<\/item>|<name>([\s\S]*?)<\/name>|<description>([\s\S]*?)<\/description>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[1]) stack.push({ kind: m[1], code: '', display: '' });
    else if (m[0] === '</item>') {
      const it = stack.pop();
      out.push({ code: it.code, display: it.display, kind: it.kind, parent_code: stack.length ? stack[stack.length - 1].code : null });
    } else if (m[2] !== undefined && stack.length) stack[stack.length - 1].code = decode(m[2].trim());
    else if (m[3] !== undefined && stack.length) stack[stack.length - 1].display = decode(m[3].trim());
  }
  return out;
}

async function importIcd10Who(userId) {
  const meta = await (await fetch('https://pypi.org/pypi/simple-icd-10/2.1.1/json')).json();
  const wheel = meta.urls.find(u => u.filename.endsWith('.whl'));
  if (!wheel) throw new Error('Berkas sumber ICD-10 tidak ditemukan di PyPI.');
  const { release, job } = await startRelease({ system: 'ICD10', version: 'WHO 2019', source: wheel.url, format: 'who-icd10-xml', effectiveDate: '2019-01-01', userId });
  try {
    const buf = Buffer.from(await (await fetch(wheel.url)).arrayBuffer());
    const digest = sha256(buf);
    if (digest !== wheel.digests.sha256) throw new Error('Checksum SHA-256 tidak cocok dengan PyPI — import dibatalkan.');
    const files = unzipSync(new Uint8Array(buf), { filter: f => f.name.endsWith('icd_10_v2019.xml') });
    const xml = strFromU8(Object.values(files)[0]).replace(/^﻿/, '');
    const rows = parseIcd10Xml(xml).filter(r => r.code);
    if (rows.length < 10000) throw new Error(`Jumlah kode tidak wajar (${rows.length}).`);
    await upsertConcepts('ICD10', release.id, rows.map(r => ({ ...r, properties: { edition: 'WHO 2019' } })));
    const n = await finishRelease(release.id, job.id, { checksum: digest, rows: rows.length, actorId: userId });
    await audit(userId, 'IMPORT_NOTE', 'release', release.id, 'Edisi WHO 2019. Validasi terhadap edisi ICD-10 nasional (Kemenkes/INA-CBG) sebelum dipakai untuk koding klaim.');
    return { release: release.id, concepts: n };
  } catch (e) { await failRelease(release.id, job.id, e.message, userId); throw e; }
}
