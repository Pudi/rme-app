/* KPTL (Kode Pembiayaan Tindakan dan Layanan Kesehatan) dari dokumentasi resmi SATUSEHAT Kemenkes.
   Sumber (Google Sheets publik yang disematkan di satusehat.kemkes.go.id/platform/docs/id/terminology/kptl/):
   - Daftar KPTL                       : Nomenklatur Tindakan & Pemeriksaan, Layanan Kamar, BASECODE, MODIFIER, Perubahan Kode Lama ke Baru
   - Lampiran Mapping ICD-9-CM – KPTL  : padanan kode prosedur ICD-9-CM → KPTL
   Dipakai bersama oleh build (scripts/cts-seed.mjs) dan tombol "Muat / perbarui" di Terminologi › Import & Rilis.
   query(sql, params) → { rows } */
import crypto from 'node:crypto';

export const KPTL_URI = 'http://terminology.kemkes.go.id/CodeSystem/kptl';
export const KPTL_DOCS = 'https://satusehat.kemkes.go.id/platform/docs/id/terminology/kptl/';
const DAFTAR = '1he4AVpUJx2rGiAVIYNQLssxjKUC0FrPgPPbSkUUTqRs';
const MAPPING = '1nViDXYHksDadE8H7N2j22B8Dwm5qj6PKRBV6kXpT3iM';
const SHEETS = {
  nomenklatur: [DAFTAR, 487597364], kamar: [DAFTAR, 2003464613], base: [DAFTAR, 769353784], modifier: [DAFTAR, 1530362872],
  changes: [DAFTAR, 258781683], log: [DAFTAR, 2107612879], mapping: [MAPPING, 2139408850], mapLog: [MAPPING, 0],
};
const sheetUrl = ([id, gid]) => `https://docs.google.com/spreadsheets/d/${id}/gviz/tq?tqx=out:csv&headers=1&gid=${gid}`;

// CSV (RFC 4180) → array baris
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map(r => r.map(x => x.trim()));
}

async function fetchSheet(key, fetchImpl) {
  const r = await fetchImpl(sheetUrl(SHEETS[key]), { redirect: 'follow' });
  if (!r.ok) throw new Error(`Gagal mengunduh lembar ${key} dari SATUSEHAT (HTTP ${r.status}).`);
  const text = await r.text();
  if (text.trimStart().startsWith('<')) throw new Error(`Lembar ${key} tidak dapat dibaca (bukan CSV).`);
  return text;
}

// Bab ICD-9-CM Volume 3 (prosedur) untuk pohon penjelajah
const ICD9_CHAPTERS = [
  ['00', 0, 0, 'Procedures and interventions, not elsewhere classified'], ['01-05', 1, 5, 'Operations on the nervous system'],
  ['06-07', 6, 7, 'Operations on the endocrine system'], ['08-16', 8, 16, 'Operations on the eye'],
  ['17', 17, 17, 'Other miscellaneous diagnostic and therapeutic procedures'], ['18-20', 18, 20, 'Operations on the ear'],
  ['21-29', 21, 29, 'Operations on the nose, mouth, and pharynx'], ['30-34', 30, 34, 'Operations on the respiratory system'],
  ['35-39', 35, 39, 'Operations on the cardiovascular system'], ['40-41', 40, 41, 'Operations on the hemic and lymphatic system'],
  ['42-54', 42, 54, 'Operations on the digestive system'], ['55-59', 55, 59, 'Operations on the urinary system'],
  ['60-64', 60, 64, 'Operations on the male genital organs'], ['65-71', 65, 71, 'Operations on the female genital organs'],
  ['72-75', 72, 75, 'Obstetrical procedures'], ['76-84', 76, 84, 'Operations on the musculoskeletal system'],
  ['85-86', 85, 86, 'Operations on the integumentary system'], ['87-99', 87, 99, 'Miscellaneous diagnostic and therapeutic procedures'],
];
const icd9Chapter = code => ICD9_CHAPTERS.find(([, a, b]) => { const n = Number(code.slice(0, 2)); return n >= a && n <= b; })?.[0] || '';
const lastVersion = rows => rows.map(r => r[1]).filter(v => /^v\d/.test(v || '')).pop() || '';
const baseOf = code => String(code).split('.')[0];

export async function loadKptlSatusehat(query, { userId = null, fetchImpl = fetch, log = () => {} } = {}) {
  const raw = {};
  for (const k of Object.keys(SHEETS)) raw[k] = await fetchSheet(k, fetchImpl);
  const checksum = crypto.createHash('sha256').update(Object.values(raw).join('\n')).digest('hex');
  const S = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, parseCsv(v).slice(1)]));
  const versi = lastVersion(S.log), versiMap = lastVersion(S.mapLog);

  // ---- konsep KPTL: base code (induk) + kode KPTL lengkap (anak) + layanan kamar ----
  const concepts = new Map();
  for (const [code, display, mods] of S.base) if (/^\d+$/.test(code)) concepts.set(code, { code, display, status: 'active', kind: 'base', parent_code: '', properties: { allowedModifiers: mods || '' } });
  const syn = [];
  const addCode = (r, kind) => {
    const { code, display, status, nama, baseName, mods, version } = r;
    if (!code || !display) return;
    const base = baseOf(code), prev = concepts.get(code);
    const props = { baseName, allowedModifiers: mods || '', version: (version || '').replace(',', '.'), sumber: 'SATUSEHAT' };
    // aktif menang atas tidak aktif bila kode tercantum ganda
    if (prev && prev.kind !== 'base' && prev.status === 'active' && status !== 'active') return;
    concepts.set(code, { code, display, status, kind: code === base ? (prev?.kind === 'base' ? 'base' : kind) : kind,
      parent_code: code !== base && concepts.has(base) ? base : (prev?.parent_code || ''), properties: { ...(prev?.properties || {}), ...props } });
    if (nama && nama.toLowerCase() !== display.toLowerCase()) syn.push({ code, term: nama });
  };
  for (const [st, nama, baseName, mods, code, display, , version] of S.nomenklatur)
    addCode({ code, display, status: /tidak/i.test(st) ? 'inactive' : 'active', nama, baseName, mods, version }, 'tindakan');
  for (const [nama, baseName, mods, code, display, , version] of S.kamar) addCode({ code, display, status: 'active', nama, baseName, mods, version }, 'kamar');
  // induk yang belum ada di BASECODE dibuat dari kode turunannya
  for (const c of [...concepts.values()]) {
    const b = baseOf(c.code);
    if (b !== c.code && !concepts.has(b) && /^\d+$/.test(b)) concepts.set(b, { code: b, display: c.properties.baseName || c.display.split(',')[0], status: 'active', kind: 'base', parent_code: '', properties: { sumber: 'SATUSEHAT' } });
    if (b !== c.code && !c.parent_code && concepts.has(b)) c.parent_code = b;
  }
  const rows = [...concepts.values()];
  if (rows.length < 5000) throw new Error(`Jumlah kode KPTL tidak wajar (${rows.length}). Struktur lembar SATUSEHAT mungkin berubah.`);

  // ---- rilis ----
  const source = `${KPTL_DOCS} (Daftar KPTL ${versi}; Mapping ICD-9-CM–KPTL ${versiMap})`;
  const rel = (await query(`INSERT INTO cts_releases (system_code, version, source, status, imported_by) VALUES ('KPTL', $1, $2, 'IMPORTING', $3) RETURNING id`,
    [`SATUSEHAT ${versi}`, source, userId])).rows[0];
  const job = (await query(`INSERT INTO cts_import_jobs (release_id, system_code, source, format, created_by) VALUES ($1, 'KPTL', $2, 'satusehat-gsheet', $3) RETURNING id`,
    [rel.id, source, userId])).rows[0];
  try {
    await query(`UPDATE cts_systems SET canonical_uri = $1, uri_status = 'TERVERIFIKASI', publisher = 'Kementerian Kesehatan RI (SATUSEHAT)',
      license_ref = 'Dokumentasi resmi SATUSEHAT Kemenkes', domain = 'Tindakan & layanan (pembiayaan)',
      description = 'Kode Pembiayaan Tindakan dan Layanan Kesehatan: kode dasar (base code) + modifier, dipakai pada resource Procedure/ServiceRequest SATUSEHAT.' WHERE code = 'KPTL'`, [KPTL_URI]);
    for (let i = 0; i < rows.length; i += 1000) {
      const b = rows.slice(i, i + 1000);
      await query(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id, updated_at)
        SELECT 'KPTL', c, d, s, k, NULLIF(p, ''), pr::jsonb, $1, now() FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[], $7::text[]) AS t(c, d, s, k, p, pr)
        ON CONFLICT (system_code, code) DO UPDATE SET display = EXCLUDED.display, status = EXCLUDED.status, kind = EXCLUDED.kind, parent_code = EXCLUDED.parent_code,
          properties = cts_concepts.properties || EXCLUDED.properties, release_id = EXCLUDED.release_id, updated_at = now()`,
        [rel.id, b.map(r => r.code), b.map(r => r.display.slice(0, 2000)), b.map(r => r.status), b.map(r => r.kind), b.map(r => r.parent_code || ''), b.map(r => JSON.stringify(r.properties))]);
    }
    // parent harus menunjuk induk yang ada (dua tahap agar urutan batch tidak berpengaruh)
    await query(`UPDATE cts_concepts c SET parent_code = NULL WHERE system_code = 'KPTL' AND parent_code IS NOT NULL
      AND NOT EXISTS (SELECT 1 FROM cts_concepts p WHERE p.system_code = 'KPTL' AND p.code = c.parent_code)`);
    // kode KPTL lama yang tidak ada lagi di sumber → tidak aktif (tidak dihapus, demi riwayat)
    await query(`UPDATE cts_concepts SET status = 'inactive', updated_at = now() WHERE system_code = 'KPTL' AND release_id IS DISTINCT FROM $1 AND status = 'active'`, [rel.id]);
    await query(`DELETE FROM cts_designations WHERE system_code = 'KPTL'`);
    for (let i = 0; i < syn.length; i += 2000) {
      const b = syn.slice(i, i + 2000);
      await query(`INSERT INTO cts_designations (system_code, code, term, lang, use) SELECT 'KPTL', c, t, 'id', 'synonym' FROM unnest($1::text[], $2::text[]) AS x(c, t)
        WHERE EXISTS (SELECT 1 FROM cts_concepts k WHERE k.system_code = 'KPTL' AND k.code = x.c)`, [b.map(r => r.code), b.map(r => r.term.slice(0, 2000))]);
    }

    // ---- modifier & perubahan kode ----
    const mods = S.modifier.filter(r => r[2]).map(([category, item, code]) => ({ code, category, item }));
    const uniqMods = [...new Map(mods.map(m => [m.code, m])).values()];
    await query('DELETE FROM cts_kptl_modifiers');
    for (let i = 0; i < uniqMods.length; i += 2000) {
      const b = uniqMods.slice(i, i + 2000);
      await query(`INSERT INTO cts_kptl_modifiers (code, category, item) SELECT * FROM unnest($1::text[], $2::text[], $3::text[]) ON CONFLICT (code) DO NOTHING`,
        [b.map(m => m.code), b.map(m => m.category), b.map(m => m.item)]);
    }
    const ch = S.changes.filter(r => r[0] && r[2]);
    await query('DELETE FROM cts_kptl_changes');
    for (let i = 0; i < ch.length; i += 2000) {
      const b = ch.slice(i, i + 2000);
      await query(`INSERT INTO cts_kptl_changes (code_before, display_before, code_after, display_after, version)
        SELECT * FROM unnest($1::text[], $2::text[], $3::text[], $4::text[], $5::text[]) ON CONFLICT DO NOTHING`,
        [b.map(r => r[0]), b.map(r => r[1]), b.map(r => r[2]), b.map(r => r[3]), b.map(r => (r[4] || '').replace(',', '.'))]);
    }

    // ---- ICD-9-CM (dari lampiran mapping) + padanan ICD-9-CM → KPTL ----
    const map = S.mapping.filter(r => /^\d{2}(\.\d{1,2})?$/.test(r[0]) && r[2]);
    const icd = new Map();
    for (const [code, display] of map) if (!icd.has(code)) icd.set(code, display);
    const hasIcd9 = (await query(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'ICD9CM'`)).rows[0].n;
    let icdRel = null;
    if (hasIcd9 < icd.size + ICD9_CHAPTERS.length) {
      // hanya bila ICD-9-CM belum dimuat dari sumber lain yang lebih lengkap
      icdRel = (await query(`INSERT INTO cts_releases (system_code, version, source, status, imported_by, checksum) VALUES ('ICD9CM', $1, $2, 'IMPORTING', $3, $4) RETURNING id`,
        [`SATUSEHAT mapping ${versiMap}`, `${KPTL_DOCS}icd-9-cm-kptl/`, userId, checksum])).rows[0];
      const list = [...ICD9_CHAPTERS.map(([code, , , display]) => ({ code, display, parent: '', kind: 'chapter' })),
        ...[...icd].map(([code, display]) => ({ code, display, parent: code.length === 5 && icd.has(code.slice(0, 4)) ? code.slice(0, 4) : icd9Chapter(code), kind: code.length === 5 ? 'subcategory' : 'category' }))];
      for (let i = 0; i < list.length; i += 1000) {
        const b = list.slice(i, i + 1000);
        await query(`INSERT INTO cts_concepts (system_code, code, display, status, kind, parent_code, properties, release_id, updated_at)
          SELECT 'ICD9CM', c, d, 'active', k, NULLIF(p, ''), '{"sumber":"SATUSEHAT mapping ICD-9-CM–KPTL"}'::jsonb, $1, now() FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) AS t(c, d, k, p)
          ON CONFLICT (system_code, code) DO UPDATE SET display = EXCLUDED.display, kind = EXCLUDED.kind, parent_code = EXCLUDED.parent_code, release_id = EXCLUDED.release_id, updated_at = now()`,
          [icdRel.id, b.map(r => r.code), b.map(r => r.display), b.map(r => r.kind), b.map(r => r.parent)]);
      }
      const n = (await query(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'ICD9CM' AND release_id = $1`, [icdRel.id])).rows[0].n;
      await query(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = 'ICD9CM' AND status = 'ACTIVE' AND id <> $1`, [icdRel.id]);
      await query(`UPDATE cts_releases SET status = 'ACTIVE', concept_count = $2, activated_at = now() WHERE id = $1`, [icdRel.id, n]);
      await query(`UPDATE cts_systems SET uri_status = 'TERVERIFIKASI' WHERE code = 'ICD9CM'`);
    }
    const purpose = `SATUSEHAT Lampiran Mapping ICD-9-CM – KPTL ${versiMap}`;
    await query(`DELETE FROM cts_mappings WHERE source_system = 'ICD9CM' AND target_system = 'KPTL' AND purpose LIKE 'SATUSEHAT Lampiran Mapping%'`);
    const pairs = [...new Map(map.map(r => [`${r[0]}|${r[2]}`, r])).values()];
    for (let i = 0; i < pairs.length; i += 2000) {
      const b = pairs.slice(i, i + 2000);
      await query(`INSERT INTO cts_mappings (source_system, source_code, target_system, target_code, relationship, purpose, note, status, created_by, reviewed_by, reviewed_at)
        SELECT 'ICD9CM', s, 'KPTL', t, 'related-to', $1, n, 'APPROVED', $2, $2, now() FROM unnest($3::text[], $4::text[], $5::text[]) AS x(s, t, n)
        ON CONFLICT (source_system, source_code, target_system, target_code) DO NOTHING`,
        [purpose, userId, b.map(r => r[0]), b.map(r => r[2]), b.map(r => `Padanan resmi SATUSEHAT: ${r[3]}`.slice(0, 1000))]);
    }

    const n = (await query(`SELECT COUNT(*)::int AS n FROM cts_concepts WHERE system_code = 'KPTL' AND release_id = $1`, [rel.id])).rows[0].n;
    await query(`UPDATE cts_releases SET status = 'INACTIVE' WHERE system_code = 'KPTL' AND status = 'ACTIVE' AND id <> $1`, [rel.id]);
    await query(`UPDATE cts_releases SET status = 'ACTIVE', checksum = $2, concept_count = $3, activated_at = now() WHERE id = $1`, [rel.id, checksum, n]);
    await query(`UPDATE cts_import_jobs SET status = 'DONE', rows_processed = $2, finished_at = now() WHERE id = $1`, [job.id, rows.length + map.length + mods.length]);
    await query(`INSERT INTO cts_audit (actor_id, action, entity, entity_id, detail) VALUES ($1, 'IMPORT_DONE', 'release', $2, $3)`,
      [userId, String(rel.id), `KPTL ${versi}: ${n} kode, ${uniqMods.length} modifier, ${ch.length} perubahan kode, ${pairs.length} padanan ICD-9-CM (${versiMap})`]).catch(() => {});
    const res = { release: rel.id, concepts: n, modifiers: uniqMods.length, changes: ch.length, mappings: pairs.length, icd9: icdRel ? icd.size : 0, version: versi, mappingVersion: versiMap };
    log(res);
    return res;
  } catch (e) {
    await query(`UPDATE cts_releases SET status = 'FAILED' WHERE id = $1`, [rel.id]);
    await query(`UPDATE cts_import_jobs SET status = 'FAILED', error_summary = $2, finished_at = now() WHERE id = $1`, [job.id, String(e.message).slice(0, 1000)]);
    throw e;
  }
}
