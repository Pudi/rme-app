/* Port JavaScript dari scripts/tools/askep-build.py — mengolah 5 berkas ekspor master askep SIMRS
   (kategori, sdki, slki_siki, sdki_slki_siki_ket, mapping) menjadi paket "rme-nursing-seed/1".
   Dipakai di browser (pratinjau + laporan mutu) sebelum dikirim ke server. Nama/ID staf TIDAK ikut ke paket.
   Hasilnya identik dengan versi Python (hash sha256 kanonik sama). */

// CSV RFC 4180 → array objek (baris pertama = header). BOM UTF-8 dibuang.
export function readCsv(text) {
  const rows = []; let row = [], cell = '', q = false;
  const s = String(text).replace(/^﻿/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && s[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [hdr, ...body] = rows.filter(r => r.length > 1 || r[0]);
  return body.map(r => Object.fromEntries(hdr.map((h, i) => [h, r[i] ?? ''])));
}

// Kenali jenis berkas dari kolomnya
export const FILE_KINDS = {
  kategori: { label: 'Kategori & subkategori', cols: ['id_parent', 'is_parent', 'nama'] },
  sdki: { label: 'SDKI (diagnosis)', cols: ['aktual_resiko', 'definisi', 'kode'] },
  slki_siki: { label: 'SLKI & SIKI', cols: ['is_slki_siki', 'ekspektasi', 'kode'] },
  sdki_slki_siki_ket: { label: 'Komponen (penyebab, gejala, indikator, aktivitas)', cols: ['status_sdki_slki_siki', 'status_parent', 'implementasi'] },
  mapping: { label: 'Mapping SDKI → SLKI/SIKI', cols: ['kode_sdki', 'kode_slki_siki', 'is_utama'] },
};
export function detectKind(text) {
  const head = String(text).replace(/^﻿/, '').split(/\r?\n/, 1)[0].toLowerCase();
  return Object.entries(FILE_KINDS).find(([, v]) => v.cols.every(c => head.includes(`"${c}"`) || head.split(',').includes(c)))?.[0] || null;
}

const sp = s => String(s || '').replace(/ /g, ' ').replace(/\s+/g, ' ').trim().replace(/^"+|"+$/g, '').trim();
const SMALL = new Set(['dan', 'atau', 'pada', 'di', 'ke', 'dari', 'yang', 'untuk', 'dengan']);
const isUpper = x => x !== x.toLowerCase() && x === x.toUpperCase();
const title = s => sp(s).split(' ').map((x, i) => (isUpper(x) && x.length > 1 ? x : (i && SMALL.has(x.toLowerCase()) ? x.toLowerCase() : x.slice(0, 1).toUpperCase() + x.slice(1).toLowerCase()))).join(' ');
function fixCode(c) {
  const c0 = sp(c).toUpperCase().replace(/\.+$/, '');
  const m = c0.replace('D.D.', 'D.').match(/^([DLI])\.?(\d+)$/);
  if (!m) return [c0, 'format'];
  const [, p, n] = m;
  return [`${p}.${n}`, n.length === (p === 'D' ? 4 : 5) ? null : 'format'];
}
const CANON = { Respirasi: 'Fisiologis', Sirkulasi: 'Fisiologis', 'Nutrisi dan Cairan': 'Fisiologis', Eliminasi: 'Fisiologis', 'Aktivitas dan Istirahat': 'Fisiologis',
  Neurosensori: 'Fisiologis', 'Reproduksi dan Seksualitas': 'Fisiologis', 'Nyeri dan Kenyamanan': 'Psikologis', 'Integritas Ego': 'Psikologis',
  'Pertumbuhan dan Pengembangan': 'Psikologis', 'Kebersihan Diri': 'Perilaku', 'Penyuluhan dan Pembelajaran': 'Perilaku', 'Interaksi Sosial': 'Relasional', 'Keamanan dan Proteksi': 'Lingkungan' };
const SUBNAME = { 'Pertumbuhan dan Pengembangan': 'Pertumbuhan dan Perkembangan' };
const RANGE = [[1, 6, 'Respirasi'], [7, 17, 'Sirkulasi'], [18, 39, 'Nutrisi dan Cairan'], [40, 53, 'Eliminasi'], [54, 61, 'Aktivitas dan Istirahat'], [62, 68, 'Neurosensori'],
  [69, 73, 'Reproduksi dan Seksualitas'], [74, 79, 'Nyeri dan Kenyamanan'], [80, 105, 'Integritas Ego'], [106, 108, 'Pertumbuhan dan Pengembangan'], [109, 110, 'Kebersihan Diri'],
  [111, 117, 'Penyuluhan dan Pembelajaran'], [118, 127, 'Interaksi Sosial'], [128, 149, 'Keamanan dan Proteksi']];
const TYPE = { aktual: 'aktual', risiko: 'risiko', 'promosi kesehatan': 'promosi' };
const ACT = ['observasi', 'terapeutik', 'edukasi', 'kolaborasi'];

// JSON kanonik setara json.dumps(sort_keys=True, ensure_ascii=False) Python
export function canonicalJson(v) {
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(', ')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}: ${canonicalJson(v[k])}`).join(', ')}}`;
  return JSON.stringify(v);
}

// files: { kategori, sdki, slki_siki, sdki_slki_siki_ket, mapping } berisi teks CSV
export function buildAskepPayload(files) {
  const notes = {}; const note = (k, v) => (notes[k] ||= []).push(v);
  const rd = n => readCsv(files[n] || '');
  const alive = rows => rows.filter(r => !r.deleted_at).sort((a, b) => Number(a.id) - Number(b.id));

  const kat = Object.fromEntries(rd('kategori').filter(r => !r.deleted_at).map(r => [r.id, sp(r.nama)]));
  const sdki = new Map();
  for (const r of alive(rd('sdki'))) {
    const [code, bad] = fixCode(r.kode);
    let t = TYPE[sp(r.aktual_resiko).toLowerCase()];
    if (!t) { t = sp(r.nama).toLowerCase().startsWith('risiko') ? 'risiko' : 'aktual'; note('sdki_jenis_ditebak', `${code} → ${t}`); }
    const cat = kat[r.id_kategori]; let sub = kat[r.id_sub_kategori];
    const rsub = bad ? null : RANGE.find(x => x[0] <= Number(code.slice(2)) && Number(code.slice(2)) <= x[1])?.[2] || null;
    if (rsub && rsub !== sub) { note('sdki_kategori_dikoreksi', `${code}: ${cat} / ${SUBNAME[sub] || sub} → ${CANON[rsub]} / ${SUBNAME[rsub] || rsub} (sesuai rentang kode SDKI)`); sub = rsub; }
    else if (sub && CANON[sub] && cat !== CANON[sub]) note('sdki_kategori_dikoreksi', `${code}: ${cat} / ${sub} → ${CANON[sub]} / ${sub}`);
    if (sdki.has(code)) { note('sdki_ganda', code); continue; }
    sdki.set(code, { code, name: title(r.nama), diagnosis_type: t, category: CANON[sub] || cat, subcategory: SUBNAME[sub] || sub,
      definition: sp(r.definisi), notes: sp(r.keterangan), review: !!bad, etiologies: [], symptoms: [], risk_factors: [], conditions: [] });
    if (bad) note('kode_bermasalah', `SDKI ${r.kode}`);
  }

  const slki = new Map(), siki = new Map(), ren = new Map();
  for (const r of alive(rd('slki_siki'))) {
    const kind = r.is_slki_siki; const [code, bad] = fixCode(r.kode);
    if (code !== sp(r.kode)) { ren.set(`${kind}|${sp(r.kode)}`, code); note('kode_dinormalkan', `${kind} ${r.kode} → ${code}`); }
    if (bad) note('kode_bermasalah', `${kind} ${code} (format tidak sesuai ${kind === 'SLKI' ? 'L' : 'I'}.xxxxx — diimpor sebagai Review klinis)`);
    const base = { code, name: title(r.nama), definition: sp(r.definisi), notes: sp(r.keterangan), review: !!bad };
    if (kind === 'SLKI') slki.set(code, { ...base, expectation: sp(r.ekspektasi).toLowerCase() || 'membaik', indicators: [] });
    else siki.set(code, { ...base, activities: [] });
  }
  const normLs = (kind, c) => ren.get(`${kind}|${sp(c)}`) || fixCode(c)[0];

  const seen = new Set(); let dup = 0; const orphan = {};
  for (const r of alive(rd('sdki_slki_siki_ket'))) {
    const kind = r.status_sdki_slki_siki, par = r.status_parent, name = sp(r.nama);
    if (!name) continue;
    const code = kind === 'SDKI' ? fixCode(r.kode)[0] : normLs(kind, r.kode);
    const key = [kind, code, par, r.subjektif, r.objektif, name.toLowerCase()].join('\u0001');
    if (seen.has(key)) { dup++; continue; }
    seen.add(key);
    const tgt = ({ SDKI: sdki, SLKI: slki, SIKI: siki })[kind]?.get(code);
    if (!tgt) { orphan[kind] = (orphan[kind] || 0) + 1; continue; }
    if (kind === 'SDKI') {
      if (par === 'PENYEBAB') tgt.etiologies.push(name);
      else if (par === 'FAKTOR RISIKO') tgt.risk_factors.push(name);
      else if (par === 'KONDISI_KLINIS_TERKAIT') tgt.conditions.push(name);
      else if (par === 'GEJALA') tgt.symptoms.push({ level: sp(r.objektif).toLowerCase(), data_type: sp(r.subjektif).toLowerCase(), description: name });
    } else if (kind === 'SLKI') tgt.indicators.push({ name, direction: sp(r.meningkat_menurun).toLowerCase() || tgt.expectation });
    else {
      let typ = sp(r.tambahan).toLowerCase();
      if (!ACT.includes(typ)) { note('aktivitas_tipe_kosong', code); typ = 'terapeutik'; }
      tgt.activities.push({ activity_type: typ, description: name, implementation: sp(r.implementasi) });
    }
  }
  notes.komponen_ganda_dibuang = [String(dup)];
  notes.komponen_tanpa_induk = Object.entries(orphan).map(([k, v]) => `${k}: ${v}`);

  const maps = [], mseen = new Set();
  for (const r of alive(rd('mapping'))) {
    const s = sp(r.kode_sdki) ? fixCode(r.kode_sdki)[0] : '';
    const kind = r.is_slki_siki, t = normLs(kind, r.kode_slki_siki);
    if (!s) { note('mapping_tanpa_sdki', `${kind} ${t}`); continue; }
    if (!sdki.has(s) || !(kind === 'SLKI' ? slki : siki).has(t)) { note('mapping_referensi_hilang', `${s} → ${kind} ${t}`); continue; }
    const k = `${kind}|${s}|${t}`;
    if (mseen.has(k)) {
      if (r.is_utama === 'true') maps.filter(m => m.kind === kind && m.sdki === s && m.target === t).forEach(m => { m.priority = 1; });
      note('mapping_ganda', `${s} → ${kind} ${t}`); continue;
    }
    mseen.add(k); maps.push({ kind, sdki: s, target: t, priority: r.is_utama === 'true' ? 1 : 2 });
  }

  for (const [c, d] of sdki) {
    if (d.diagnosis_type === 'aktual' && (!d.etiologies.length || !d.symptoms.some(x => x.level === 'mayor'))) note('sdki_aktual_belum_lengkap', c);
    if (d.diagnosis_type === 'risiko' && !d.risk_factors.length) note('sdki_risiko_tanpa_faktor', c);
  }
  for (const [c, d] of slki) if (!d.indicators.length) note('slki_tanpa_indikator', c);
  for (const [c, d] of siki) if (!d.activities.length) note('siki_tanpa_aktivitas', c);
  const mapped = new Set(maps.map(m => m.sdki)); notes.sdki_tanpa_mapping = [...sdki.keys()].filter(c => !mapped.has(c)).sort();

  const payload = { format: 'rme-nursing-seed/1', source: { title: 'Master Asuhan Keperawatan RSUD R.T. Notopuro (ekspor SIMRS)', exported: '2026-12-01' },
    sdki: [...sdki.values()], slki: [...slki.values()], siki: [...siki.values()], mappings: maps };
  const sum = (m, k) => [...m.values()].reduce((a, d) => a + d[k].length, 0);
  const summary = { sdki: sdki.size, slki: slki.size, siki: siki.size, mapping: maps.length, etiologi: sum(sdki, 'etiologies'), gejala: sum(sdki, 'symptoms'),
    faktor_risiko: sum(sdki, 'risk_factors'), kondisi_klinis: sum(sdki, 'conditions'), indikator: sum(slki, 'indicators'), aktivitas: sum(siki, 'activities') };
  // Pengaman privasi: pastikan tidak ada nama staf yang terbawa ke paket
  const raw = canonicalJson(payload);
  const staff = new Set([...['sdki', 'slki_siki', 'kategori'].flatMap(f => rd(f).map(r => sp(r.nama_act).replace(/^['\- ]+/, '').trim())),
    ...['mapping', 'sdki_slki_siki_ket'].flatMap(f => rd(f).map(r => sp(r.created_nama)))]);
  const leak = [...staff].filter(s => s.length > 6 && raw.toLowerCase().includes(s.toLowerCase()));
  return { payload, raw, summary, notes, leak };
}
