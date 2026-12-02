/* Parser berkas resmi terminologi (dijalankan di browser, berkas dibaca bertahap/streaming).
   Setiap parser menghasilkan batch { concepts, designations, parents } yang dikirim ke server. */

export const FORMATS = {
  'snomed-description': { label: 'SNOMED CT RF2 — sct2_Description_Snapshot (FSN & sinonim)', systems: ['SNOMED'] },
  'snomed-relationship': { label: 'SNOMED CT RF2 — sct2_Relationship_Snapshot (hierarki IS-A)', systems: ['SNOMED'] },
  'loinc-csv': { label: 'LOINC — Loinc.csv (tabel utama, 6 sumbu)', systems: ['LOINC'] },
  'icd9cm-cms': { label: 'ICD-9-CM prosedur — CMS32_DESC_LONG_SG.txt', systems: ['ICD9CM'] },
  'atc-who': { label: 'ATC WHO/WHOCC — CSV indeks ATC/DDD (atc_code, atc_name [, ddd, uom, adm_r, note]); hierarki otomatis dari kode', systems: ['ATC'] },
  'kfa-csv': { label: 'KFA SATUSEHAT — CSV ekspor KFA (kfa_code, name [, atc, dosage_form, nie, manufacturer, parent]); level BZA/POV/POA otomatis', systems: ['KFA'] },
  'csv-generic': { label: 'CSV umum — kolom code, display [, parent_code, status, synonyms, …]', systems: ['KPTL', 'KFA', 'ATC', 'ICD9CM', 'ICD10', 'LOINC', 'SNOMED', 'UCUM'] },
};

// Iterator baris dari File tanpa memuat seluruh isi ke memori
export async function* lines(file) {
  const reader = file.stream().pipeThrough(new TextDecoderStream()).getReader();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += value;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) { yield buf.slice(0, i).replace(/\r$/, ''); buf = buf.slice(i + 1); }
  }
  if (buf) yield buf.replace(/\r$/, '');
}

// Pemisah CSV dengan dukungan tanda kutip
export function splitCsv(line, sep = ',') {
  const out = []; let cur = ''; let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') quoted = false; else cur += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === sep) { out.push(cur); cur = ''; } else cur += ch;
  }
  out.push(cur);
  return out;
}

const FSN = '900000000000003001', SYN = '900000000000013009', ISA = '116680003';

/* Generator batch per format. send(batch) dipanggil setiap ~2000 baris. onPass(label) untuk progres. */
export async function parseFile(format, file, send, onPass = () => {}) {
  const B = 2000;
  let batch = { concepts: [], designations: [], parents: [] };
  const flush = async (force = false) => {
    const n = batch.concepts.length + batch.designations.length + batch.parents.length;
    if (n && (force || n >= B)) { await send(batch); batch = { concepts: [], designations: [], parents: [] }; }
  };

  if (format === 'snomed-description') {
    // Lintasan 1: FSN → konsep; lintasan 2: sinonim aktif → designation (konsep sudah ada)
    onPass('Lintasan 1/2: konsep (Fully Specified Name)');
    let header = true;
    for await (const l of lines(file)) {
      if (header) { header = false; continue; }
      const c = l.split('\t'); // id effectiveTime active moduleId conceptId languageCode typeId term caseSignificanceId
      if (c.length < 9 || c[2] !== '1' || c[6] !== FSN) continue;
      const tag = (c[7].match(/\(([^()]+)\)$/) || [])[1] || '';
      batch.concepts.push({ code: c[4], display: c[7], kind: tag, properties: { moduleId: c[3], effectiveTime: c[1], semanticTag: tag } });
      await flush();
    }
    await flush(true);
    onPass('Lintasan 2/2: sinonim');
    header = true;
    for await (const l of lines(file)) {
      if (header) { header = false; continue; }
      const c = l.split('\t');
      if (c.length < 9 || c[2] !== '1' || c[6] !== SYN) continue;
      batch.designations.push({ code: c[4], term: c[7], lang: c[5], use: 'synonym' });
      await flush();
    }
  } else if (format === 'snomed-relationship') {
    onPass('Mengumpulkan relasi IS-A aktif');
    const parents = new Map(); let header = true;
    for await (const l of lines(file)) {
      if (header) { header = false; continue; }
      const c = l.split('\t'); // id effectiveTime active moduleId sourceId destinationId group typeId charType modifier
      if (c.length < 8 || c[2] !== '1' || c[7] !== ISA) continue;
      (parents.get(c[4]) || parents.set(c[4], []).get(c[4])).push(c[5]);
    }
    onPass(`Menyimpan hierarki ${parents.size} konsep`);
    for (const [code, ps] of parents) { batch.parents.push({ code, parents: ps }); await flush(); }
  } else if (format === 'loinc-csv') {
    let cols = null;
    for await (const l of lines(file)) {
      if (!l.trim()) continue;
      const c = splitCsv(l);
      if (!cols) { cols = c.map(x => x.trim().toUpperCase()); if (!cols.includes('LOINC_NUM')) throw new Error('Bukan berkas Loinc.csv (kolom LOINC_NUM tidak ada).'); continue; }
      const v = k => c[cols.indexOf(k)] ?? '';
      const status = v('STATUS').toUpperCase();
      batch.concepts.push({
        code: v('LOINC_NUM'), display: v('LONG_COMMON_NAME') || v('COMPONENT'), kind: v('CLASS'),
        status: status === 'ACTIVE' || status === 'TRIAL' ? 'active' : 'inactive',
        properties: { COMPONENT: v('COMPONENT'), PROPERTY: v('PROPERTY'), TIME_ASPCT: v('TIME_ASPCT'), SYSTEM: v('SYSTEM'),
          SCALE_TYP: v('SCALE_TYP'), METHOD_TYP: v('METHOD_TYP'), CLASS: v('CLASS'), STATUS: status, EXAMPLE_UCUM_UNITS: v('EXAMPLE_UCUM_UNITS') },
      });
      if (v('SHORTNAME')) batch.designations.push({ code: v('LOINC_NUM'), term: v('SHORTNAME'), use: 'short-name' });
      await flush();
    }
  } else if (format === 'icd9cm-cms') {
    for await (const l of lines(file)) {
      const m = l.match(/^(\d{2,4})\s+(.+)$/);
      if (!m) continue;
      const raw = m[1];
      const code = raw.length > 2 ? `${raw.slice(0, 2)}.${raw.slice(2)}` : raw;
      const parent = raw.length === 4 ? `${raw.slice(0, 2)}.${raw[2]}` : raw.length === 3 ? raw.slice(0, 2) : null;
      batch.concepts.push({ code, display: m[2].trim(), kind: raw.length === 4 ? 'subcategory' : 'category', parent_code: parent, properties: { source: 'CMS v32' } });
      await flush();
    }
  } else if (format === 'atc-who' || format === 'kfa-csv') {
    // CSV resmi ATC (WHOCC) / KFA (SATUSEHAT): nama kolom fleksibel, pemisah , atau ;
    let cols = null; let sep = ',';
    const pick = (rec, ...k) => { for (const x of k) if (rec[x]) return rec[x]; return ''; };
    for await (const l of lines(file)) {
      if (!l.trim()) continue;
      if (!cols) { sep = l.split(';').length > l.split(',').length ? ';' : ','; cols = splitCsv(l, sep).map(x => x.trim().toLowerCase().replace(/\s+/g, '_')); continue; }
      const c = splitCsv(l, sep);
      const rec = Object.fromEntries(cols.map((k, i) => [k, (c[i] ?? '').trim()]));
      if (format === 'atc-who') {
        const code = pick(rec, 'atc_code', 'code', 'atc', 'kode').toUpperCase().replace(/\s+/g, '');
        if (!/^[A-Z](\d\d([A-Z]([A-Z](\d\d)?)?)?)?$/.test(code)) continue;
        const lvl = { 1: 1, 3: 2, 4: 3, 5: 4, 7: 5 }[code.length];
        const parent = { 2: code.slice(0, 1), 3: code.slice(0, 3), 4: code.slice(0, 4), 5: code.slice(0, 5) }[lvl] || null;
        const ddd = pick(rec, 'ddd');
        const prev = batch.concepts.find(x => x.code === code);
        const dddRow = ddd ? { ddd, uom: pick(rec, 'uom', 'unit', 'satuan'), route: pick(rec, 'adm_r', 'route', 'rute'), note: pick(rec, 'note', 'catatan') } : null;
        if (prev) { if (dddRow) prev.properties.ddd = [...(prev.properties.ddd || []), dddRow]; continue; }
        batch.concepts.push({ code, display: pick(rec, 'atc_name', 'name', 'display', 'nama') || code, parent_code: parent, kind: `level${lvl}`,
          properties: { level: lvl, ...(dddRow ? { ddd: [dddRow] } : {}) } });
      } else {
        const code = pick(rec, 'kfa_code', 'code', 'kode_kfa', 'kode');
        if (!/^\d{6,12}$/.test(code)) continue;
        const level = code.startsWith('91') ? 'BZA' : code.startsWith('92') ? 'POV' : code.startsWith('93') ? 'POA' : 'lain';
        batch.concepts.push({ code, display: pick(rec, 'name', 'display', 'nama', 'nama_produk') || code, kind: level, parent_code: pick(rec, 'parent', 'parent_code', 'pov_code', 'kode_pov') || null,
          status: /^(inactive|nonaktif|0|false)$/i.test(pick(rec, 'status', 'active')) ? 'inactive' : 'active',
          properties: { level, atc: pick(rec, 'atc', 'atc_code'), dosage_form: pick(rec, 'dosage_form', 'bentuk_sediaan', 'sediaan'), nie: pick(rec, 'nie', 'nomor_izin_edar'),
            manufacturer: pick(rec, 'manufacturer', 'produsen', 'pabrik'), brand: pick(rec, 'brand', 'nama_dagang', 'merek'), uom: pick(rec, 'uom', 'satuan') } });
      }
      await flush();
    }
  } else if (format === 'csv-generic') {
    let cols = null; let sep = ',';
    for await (const l of lines(file)) {
      if (!l.trim()) continue;
      if (!cols) {
        sep = l.split(';').length > l.split(',').length ? ';' : ',';
        cols = splitCsv(l, sep).map(x => x.trim().toLowerCase());
        if (!cols.includes('code') || !cols.includes('display')) throw new Error('CSV wajib memiliki kolom "code" dan "display".');
        continue;
      }
      const c = splitCsv(l, sep);
      const rec = Object.fromEntries(cols.map((k, i) => [k, (c[i] ?? '').trim()]));
      if (!rec.code) continue;
      const { code, display, parent_code, status, synonyms, kind, ...props } = rec;
      batch.concepts.push({ code, display: display || code, parent_code: parent_code || null, kind: kind || '',
        status: /^(inactive|nonaktif|0|false)$/i.test(status || '') ? 'inactive' : 'active', properties: props });
      for (const s of String(synonyms || '').split('|').map(x => x.trim()).filter(Boolean)) batch.designations.push({ code, term: s });
      await flush();
    }
  } else throw new Error('Format tidak dikenal.');
  await flush(true);
}

export async function sha256File(file) {
  if (file.size > 300 * 1024 * 1024) return ''; // berkas sangat besar: lewati (hindari kehabisan memori)
  const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}
