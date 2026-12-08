import { strFromU8, unzipSync } from 'fflate';

/* Register ruangan RS (kode internal RTN-Gxx-Lxx-Rxxx) → Lokasi & Gedung, Unit/Instalasi, dan usulan kamar/bed.
   Dipakai di browser (pratinjau) dan di server (diolah ulang sebelum impor, hasil browser tidak dipercaya). */

/* ---------- Pembaca XLSX minimal (zip + XML lembar kerja), tanpa dependensi tambahan ---------- */
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENT[e] ?? m);
const texts = xml => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => unxml(m[1])).join('');
const colIdx = ref => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };

export function readXlsx(buf) {
  const z = unzipSync(buf instanceof Uint8Array ? buf : new Uint8Array(buf));
  const get = p => z[p] ? strFromU8(z[p]) : '';
  const shared = [...get('xl/sharedStrings.xml').matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
  const rels = Object.fromEntries([...get('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)]
    .map(m => [/Id="([^"]+)"/.exec(m[0])?.[1], /Target="([^"]+)"/.exec(m[0])?.[1]]));
  const sheets = {};
  for (const m of get('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)) {
    const name = unxml(/name="([^"]*)"/.exec(m[0])?.[1] || ''); const rid = /r:id="([^"]+)"/.exec(m[0])?.[1];
    let target = rels[rid] || ''; target = target.startsWith('/') ? target.slice(1) : `xl/${target.replace(/^\.\//, '')}`;
    const xml = get(target); const rows = [];
    for (const r of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const row = [];
      for (const c of r[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1]; const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1]; const t = /t="(\w+)"/.exec(attrs)?.[1]; const body = c[2] || '';
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        let val = t === 's' ? shared[Number(v)] : t === 'inlineStr' ? texts(body) : v != null ? unxml(v) : '';
        if (t !== 's' && t !== 'inlineStr' && t !== 'str' && val !== '' && !Number.isNaN(Number(val))) val = Number(val);
        row[ref ? colIdx(ref) : row.length] = val;
      }
      const arr = Array.from(row, x => x ?? ''); arr.r = Number(/\br="(\d+)"/.exec(r[1])?.[1]) || rows.length + 1; // nomor baris sumber
      rows.push(arr);
    }
    sheets[name] = rows;
  }
  return sheets;
}

export function readCsv(text) {
  const rows = []; let row = [], cur = '', q = false;
  const s = text.replace(/^﻿/, ''); const sep = (s.split('\n')[0].match(/;/g) || []).length > (s.split('\n')[0].match(/,/g) || []).length ? ';' : ',';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (q) { if (ch === '"' && s[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === sep) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && s[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.some(c => String(c).trim()));
}

/* ---------- Ekstraksi baris register ---------- */
const norm = v => String(v ?? '').replace(/\s+/g, ' ').trim();
const low = v => norm(v).toLowerCase();
const HEAD = { code: /^kode\s*ruang/i, building: /^nama\s*gedung|^gedung$/i, floor: /^lantai/i, name: /^nama\s*ruang|^ruang(an)?$/i, pj: /penanggung\s*jawab|^pj$/i };
export const CODE_RE = /^([A-Z]{2,5})-G(\d{2})-L(\d{2})-R(\d{3})$/;

/* sheets: { namaLembar: rows[][] } → { rows: [{row, code, building, floor, name, pj}], buildingNames: {G01: nama}, sheet } */
export function extractRegister(sheets) {
  let found = null;
  for (const [sheet, rows] of Object.entries(sheets)) {
    for (let h = 0; h < Math.min(rows.length, 10); h++) {
      const head = rows[h].map(norm); const idx = {};
      for (const [k, re] of Object.entries(HEAD)) idx[k] = head.findIndex(c => re.test(c));
      if (idx.code >= 0 && idx.name >= 0) { found = { sheet, rows, h, idx }; break; }
    }
    if (found) break;
  }
  if (!found) throw new Error('Kolom "Kode Ruangan" dan "Nama Ruangan" tidak ditemukan. Gunakan format register ruangan (Kode Ruangan, Nama Gedung, Lantai, Nama Ruangan, Penanggung Jawab).');
  const { rows, h, idx, sheet } = found;
  const out = [];
  for (let i = h + 1; i < rows.length; i++) {
    const r = rows[i]; const at = k => idx[k] >= 0 ? r[idx[k]] : '';
    if (![at('code'), at('name')].some(v => norm(v))) continue;
    out.push({ row: i + 1, code: norm(at('code')).toUpperCase(), building: norm(at('building')), floor: at('floor') === '' ? null : Number(at('floor')), name: norm(at('name')), pj: norm(at('pj')) });
  }
  // Lembar "Kode Gedung" (opsional): Gxx → nama gedung resmi
  const buildingNames = {};
  for (const rws of Object.values(sheets)) {
    const hi = rws.slice(0, 5).findIndex(r => /^kode\s*gedung/i.test(norm(r[0])));
    if (hi < 0) continue;
    for (const r of rws.slice(hi + 1)) if (/^G\d{2}$/i.test(norm(r[0])) && norm(r[1])) buildingNames[norm(r[0]).toUpperCase()] = norm(r[1]);
  }
  return { rows: out, buildingNames, sheet };
}

/* ---------- Unit/Instalasi dari jabatan penanggung jawab ---------- */
const UNIT_TYPES = [
  [/^instalasi\b/i, 'INS'], [/^sub\s*bag(ian)?\b/i, 'SBG'], [/^seksi\b/i, 'SKS'], [/^bidang\b/i, 'BID'], [/^komite\b/i, 'KOM'],
  [/^ksm\b/i, 'KSM'], [/^(klinik|poliklinik)\b/i, 'KLN'], [/^ruang(an)?\b/i, 'RNG'],
];
const ADMIN = /^(sub\s*bag|seksi|bidang|komite|akreditasi|pengawas|dewan|duty manager|manajer)|teknologi|informasi teknologi|keamanan|parkir|pemeliharaan|penyehatan lingkungan|pengadaan|penjaminan|pendidikan|pelatihan|promosi kesehatan|tata usaha/i;
const SUPPORT = /radiologi|laboratorium|farmasi|gizi|rehabilitasi|sterilisasi|laundry|rekam medis|transfusi|forensik|diagnostik|elektromedik/i;
const STOP = new Set(['dan', '&', '/', 'dan/atau', 'of', 'the']);

export function unitFromPj(pj) {
  const t = norm(pj);
  if (!t) return null;
  let nama = t.replace(/^(kepala|ketua|koordinator|kasubbag|kasie)\s+/i, '').replace(/^staf\s+/i, '');
  if (/^ruangan\s+/i.test(nama)) nama = nama.replace(/^ruangan\s+/i, 'Ruang ');
  const type = (UNIT_TYPES.find(([re]) => re.test(nama)) || [null, 'ORG'])[1];
  const jenis = ADMIN.test(nama) ? 'ADMINISTRASI' : SUPPORT.test(nama) && !/^(klinik|poliklinik|ksm)\b/i.test(nama) ? 'PENUNJANG' : 'PELAYANAN';
  const instalasi = /^ksm\b/i.test(nama) ? 'Kelompok Staf Medis'
    : /^(sub\s*bag|seksi|bidang)|pengawas|dewan|manajer|duty manager/i.test(nama) ? 'Manajemen'
    : /rawat inap|intensif|peristi/i.test(nama) ? 'Instalasi Rawat Inap'
    : /gawat darurat/i.test(nama) ? 'Instalasi Gawat Darurat'
    : /^(klinik|poliklinik)|instalasi poliklinik|medical check|home care|jantung anak|bedah tkv/i.test(nama) ? 'Instalasi Rawat Jalan'
    : jenis === 'PENUNJANG' ? 'Penunjang'
    : /^komite|akreditasi/i.test(nama) ? 'Komite' : nama;
  return { key: t, nama, type, jenis, instalasi };
}

// Alias ringkas unit untuk kode ruangan/unit: singkatan dalam kurung (IPIT) → nama tunggal (TULIP) → inisial (GDH, MMP)
export function unitAlias(nama, { stripType = false } = {}) {
  const paren = /\(([A-Z0-9]{2,8})\)/.exec(nama)?.[1];
  if (paren) return paren;
  let rest = nama.replace(/\(.*?\)/g, '').replace(/^instalasi\s+rawat\s+inap\s+/i, '').replace(/^(ruang|klinik|poliklinik|ksm|komite|sub\s*bag|seksi|bidang)\s+/i, '');
  if (stripType) rest = rest.replace(/^instalasi\s+/i, '');
  const words = rest.split(/[\s/&,-]+/).filter(w => w && !STOP.has(w.toLowerCase()));
  if (words.length === 1) return words[0].toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return words.map(w => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

/* ---------- Kategori ruang & kandidat kamar rawat ---------- */
export const CATEGORY = {
  kamar_rawat: 'Kamar rawat', kamar_operasi: 'Kamar operasi', klinik: 'Klinik / Poli', tindakan: 'Ruang tindakan / penunjang',
  kerja: 'Ruang kerja / kantor', utilitas: 'Utilitas & penyimpanan', lainnya: 'Lainnya',
};
const UTIL = /toilet|kamar mandi|\bwc\b|gudang|linen|parkir|mush?olla|masjid|\blift\b|(?<!rumah )tangga|selasar|loker|dapur|pantry|penyimpanan|janitor|spoelho[ec]k|genset|panel|ipal|tps|ruang tunggu|lobby|lobi|koridor|ganti/i;
const WORK = /kantor|seksi|sub\s*bag|bidang|kepala|admin|staf|petugas|pertemuan|rapat|kasir|nurse station|mahasiswa|dokter|perawat|sekretariat|arsip|server|konsultasi|nakes|verifikator|jaga|diskusi|kuliah|aula|pendaftaran|loket|informasi|pengaduan|direktur|wakil|ketua|koordinator/i;
const OR = /\bOK\b|kamar operasi|ruang operasi|\bIBS\b|recovery|\bRR\b|premedikasi|induksi/i;
const CLINIC = /klinik|poli\b|poliklinik/i;
const PROC = /tindakan|radiologi|\bx-?ray\b|\bct\b|\bmri\b|usg|lab|endoskop|hemodialisa|dialisis|\bhd\b|kemoterapi|fisioterapi|rehab|steril|cssd|farmasi|apotek|depo|gizi|laundry|cath|triage|resusitasi|transit|pencampuran|alat|alked|laktasi|kmc|kangaroo|mne|semes|bermain|remona|terima/i;
const WARD_PJ = /^(kepala|ketua|koordinator)\s+(instalasi\s+(rawat\s+inap|pelayanan\s+intensif|gawat\s+darurat)|ruang(an)?\s)/i;
const NOT_BED = /nurse station|kantor|tindakan|staf|mahasiswa|linen|gudang|admin|pertemuan|petugas|tunggu|kepala|dokter|alat|alked|laktasi|bermain|transit|pencampuran|penyimpanan|selasar|konsultasi|semes|nakes|kasir|triage|\bmne\b|kmc|kangaroo|remona|terima|toilet|kamar mandi|\bwc\b|spoelho[ec]k|pantry|dapur|loker|ganti|jaga|verifikator|rapat|diskusi|server|arsip/i;

export function careTypeOf(name, pj) {
  const n = name;
  if (/\bnicu\b/i.test(n)) return 'nicu';
  if (/\bpicu\b/i.test(n)) return 'picu';
  if (/\b(icu|iccu|icvcu|cvcu)\b/i.test(n)) return 'icu';
  if (/\bhcu\b/i.test(n)) return 'hcu';
  if (/isolasi/i.test(n)) return 'isolation';
  if (/\bvk\b|bersalin|nifas/i.test(n)) return 'maternity';
  if (/peristi bayi|ruang bayi|perinatolog/i.test(n)) return 'perinatology';
  if (/\bobs\b|observasi/i.test(n)) return 'observation';
  if (/gawat darurat/i.test(pj) && /zone|bedah igd|resusitasi|\bigd\b/i.test(n)) return 'igd';
  return 'inpatient';
}
export function categoryOf(name, pj) {
  if (WARD_PJ.test(pj) && !NOT_BED.test(name)) return 'kamar_rawat';
  if (OR.test(name)) return 'kamar_operasi';
  if (UTIL.test(name)) return 'utilitas';
  if (WORK.test(name)) return 'kerja';
  if (CLINIC.test(name)) return 'klinik';
  if (PROC.test(name)) return 'tindakan';
  return 'lainnya';
}
// Usulan bed per kamar (data sumber tidak memuat jumlah bed) — wajib dikonfirmasi & diverifikasi fisik
export const DEFAULT_BEDS = { inpatient: 2, isolation: 1, icu: 4, hcu: 4, nicu: 6, picu: 4, perinatology: 6, maternity: 2, igd: 6, observation: 4 };
const CARE_PFX = { icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'ISO', maternity: 'KBD', perinatology: 'PERI', igd: 'IGD', observation: 'OBS' };
const stemOf = name => name.replace(/^ruang\s+/i, '').replace(/\s*\(.*?\)\s*$/, '').replace(/(?<=[\sa-z])[A-Z]{1,2}\s?\d{1,3}[A-Z]?$|\s+\d{1,3}[A-Z]?$|\s+[A-Z]$/, '').trim();
const slug = v => v.toUpperCase().replace(/[^A-Z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const roomCode = (name, stem, single) => {
  const full = name.replace(/^ruang\s+/i, '').replace(/\s*\((.*?)\)\s*/g, ' $1 ');
  let rest = stem && full.toLowerCase().startsWith(stem.toLowerCase()) ? slug(full.slice(stem.length)) : '';
  if (single && rest.length <= 2) rest = '';
  return (rest || slug(full)).slice(0, 20);
};
const CARE_LABEL = { icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'Isolasi', maternity: 'Kebidanan', perinatology: 'Perinatologi', igd: 'IGD', observation: 'Observasi' };
const commonPrefix = list => {
  if (!list.length) return '';
  const words = list.map(s => s.split(' ')); const out = [];
  for (let i = 0; i < words[0].length; i++) { const w = words[0][i]; if (words.every(x => x[i]?.toLowerCase() === w.toLowerCase())) out.push(w); else break; }
  return out.join(' ');
};

/* ---------- Rencana impor ---------- */
export function buildRoomPlan({ rows, buildingNames = {} }, { existingUnits = [] } = {}) {
  const notes = { kode_tidak_valid: [], kode_ganda: [], lantai_tidak_cocok: [], nama_ganda: [], tanpa_pj: [], gedung_berbeda: [] };
  const seen = new Set(); const spaces = [];
  const buildings = new Map(); const floors = new Map(); const units = new Map();
  for (const r of rows) {
    const m = CODE_RE.exec(r.code);
    if (!m) { notes.kode_tidak_valid.push(`baris ${r.row}: ${r.code || '(kosong)'}`); continue; }
    if (seen.has(r.code)) { notes.kode_ganda.push(`${r.code} (baris ${r.row})`); continue; }
    seen.add(r.code);
    const g = `G${m[2]}`; const level = Number(m[3]);
    if (r.floor != null && Number(r.floor) !== level) notes.lantai_tidak_cocok.push(`${r.code}: kolom lantai ${r.floor}`);
    const bName = buildingNames[g] || r.building || g;
    if (!buildings.has(g)) buildings.set(g, { code: g, name: bName, rooms: 0, names: new Set() });
    const b = buildings.get(g); b.rooms++; if (r.building) b.names.add(r.building);
    const fk = `${g}|${level}`;
    if (!floors.has(fk)) floors.set(fk, { building: g, level, rooms: 0 });
    floors.get(fk).rooms++;
    const u = unitFromPj(r.pj);
    if (!u) notes.tanpa_pj.push(`${r.code} ${r.name}`);
    else { if (!units.has(u.key)) units.set(u.key, { ...u, rooms: 0 }); units.get(u.key).rooms++; }
    spaces.push({ code: r.code, row: r.row, building: g, level, name: r.name.slice(0, 160), pj: r.pj.slice(0, 200), unitKey: u?.key || null, category: categoryOf(r.name, r.pj), flags: [] });
  }
  for (const b of buildings.values()) { if (b.names.size > 1) notes.gedung_berbeda.push(`${b.code}: ${[...b.names].join(' / ')}`); delete b.names; }
  // nama ruang ganda pada gedung+lantai yang sama (mis. dua "Kamar mandi petugas")
  const byName = new Map();
  for (const s of spaces) { const k = `${s.building}|${s.level}|${low(s.name)}`; (byName.get(k) || byName.set(k, []).get(k)).push(s); }
  for (const list of byName.values()) if (list.length > 1) { list.forEach(s => s.flags.push('nama_ganda')); notes.nama_ganda.push(`${list[0].name} — ${list.map(s => `${s.code} (baris ${s.row})`).join(', ')}`); }
  spaces.filter(s => !s.unitKey).forEach(s => s.flags.push('tanpa_pj'));

  // Kode unit: cocokkan dengan unit yang sudah ada (nama sama), selain itu kode baru <TIPE>_<ALIAS>
  const exByName = new Map(existingUnits.map(u => [low(u.nama), u]));
  const usedCodes = new Set(existingUnits.map(u => u.kode));
  for (const u of [...units.values()].sort((a, b) => b.rooms - a.rooms)) {
    const ex = exByName.get(low(u.nama));
    if (ex) { u.existing = { id: ex.id, kode: ex.kode }; u.kode = ex.kode; continue; }
    let base = `${u.type}_${unitAlias(u.nama, { stripType: true }) || 'X'}`.slice(0, 13); let k = base, n = 2;
    while (usedCodes.has(k)) k = `${base.slice(0, 12)}${n++}`;
    usedCodes.add(k); u.kode = k;
  }

  // Ruangan usulan: kandidat kamar rawat dikelompokkan per (unit, gedung, lantai, jenis perawatan)
  const groups = new Map();
  for (const s of spaces) {
    if (s.category !== 'kamar_rawat') continue;
    const care = careTypeOf(s.name, s.pj);
    const k = `${s.unitKey}|${s.building}|${s.level}|${care}`;
    if (!groups.has(k)) groups.set(k, { key: k, unitKey: s.unitKey, building: s.building, level: s.level, care_type: care, spaces: [] });
    groups.get(k).spaces.push(s);
  }
  const wardCodes = new Set(); const wards = [];
  for (const g of groups.values()) {
    const unit = units.get(g.unitKey);
    const stems = g.spaces.map(s => stemOf(s.name));
    const stem = commonPrefix(stems);
    const alias = unit ? unitAlias(unit.nama) : 'RI';
    let label = stem && stem.length >= 3 ? stem : CARE_LABEL[g.care_type] || alias;
    const cl = CARE_LABEL[g.care_type];
    if (cl && !label.toLowerCase().includes(cl.toLowerCase()) && !label.toUpperCase().includes(CARE_PFX[g.care_type]) && !(g.care_type === 'icu' && /iccu|cvcu/i.test(label))
      && !(g.care_type === 'maternity' && /vk|bersalin|nifas/i.test(label)) && !(g.care_type === 'perinatology' && /bayi|peristi/i.test(label))) label = `${label} ${cl}`;
    const pfx = CARE_PFX[g.care_type] && CARE_PFX[g.care_type] !== alias ? `-${CARE_PFX[g.care_type]}` : '';
    let code = `${alias.slice(0, 8)}${pfx}-${g.building}L${g.level}`.slice(0, 20), n = 2;
    while (wardCodes.has(code)) code = `${code.slice(0, 18)}${n++}`;
    wardCodes.add(code);
    const roomCodes = new Set();
    const rooms = g.spaces.map(s => {
      let c = roomCode(s.name, stem, g.spaces.length === 1); let i = 2; while (roomCodes.has(c)) c = `${c.slice(0, 17)}-${i++}`; roomCodes.add(c);
      s.wardKey = g.key;
      return { space: s.code, code: c, name: s.name.slice(0, 80), class_code: /\bVVIP\b/i.test(s.name) ? 'VVIP' : /\bVIP\b/i.test(s.name) ? 'VIP' : null };
    });
    wards.push({ key: g.key, code, name: `${label} · Lt ${g.level}`.slice(0, 120), unitKey: g.unitKey, building: g.building, level: g.level,
      care_type: g.care_type, class_code: rooms.every(r => r.class_code === 'VIP') ? 'VIP' : 'NONE', include: true, beds: DEFAULT_BEDS[g.care_type] ?? 1, rooms });
  }
  wards.sort((a, b) => a.building.localeCompare(b.building) || a.level - b.level || a.code.localeCompare(b.code));
  const cats = {}; for (const s of spaces) cats[s.category] = (cats[s.category] || 0) + 1;
  return {
    buildings: [...buildings.values()].sort((a, b) => a.code.localeCompare(b.code)),
    floors: [...floors.values()].sort((a, b) => a.building.localeCompare(b.building) || a.level - b.level),
    units: [...units.values()].sort((a, b) => b.rooms - a.rooms || a.nama.localeCompare(b.nama)),
    spaces, wards, notes,
    summary: { rows: rows.length, spaces: spaces.length, buildings: buildings.size, floors: floors.size, units: units.size, wards: wards.length,
      rooms: wards.reduce((a, w) => a + w.rooms.length, 0), beds: wards.reduce((a, w) => a + w.rooms.length * w.beds, 0), categories: cats },
  };
}

/* Terapkan pilihan pengguna (ruangan dipakai/tidak, bed per kamar, kode/nama/jenis unit) pada rencana — divalidasi ulang di server */
export function applyChoices(plan, { wards = {}, units = {} } = {}) {
  for (const w of plan.wards) {
    const c = wards[w.key]; if (!c) continue;
    if (c.include === false) w.include = false;
    const n = Number(c.beds); if (Number.isInteger(n) && n >= 0 && n <= 12) w.beds = n;
  }
  for (const u of plan.units) {
    const c = units[u.key]; if (!c || u.existing) continue;
    const k = String(c.kode || '').trim().toUpperCase(); if (/^[A-Z0-9_]{2,15}$/.test(k)) u.kode = k;
    if (norm(c.nama).length >= 2) u.nama = norm(c.nama).slice(0, 120);
    if (['PELAYANAN', 'PENUNJANG', 'ADMINISTRASI'].includes(c.jenis)) u.jenis = c.jenis;
  }
  return plan;
}
