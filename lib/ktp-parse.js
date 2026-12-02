import { parseNik } from './nik';

/* Ekstraksi data e-KTP dari teks OCR (Blueprint FR-002): NIK, nama, tempat/tgl lahir, jenis kelamin, alamat, kab/kota.
   Hasil = kandidat + confidence; WAJIB dikonfirmasi petugas/pasien (UAT-03). */

// Koreksi salah-baca OCR umum, hanya untuk token yang seharusnya angka
const DIGIT_FIX = { O: '0', o: '0', D: '0', Q: '0', U: '0', I: '1', l: '1', i: '1', '|': '1', '!': '1', L: '1', T: '7', Z: '2', z: '2', S: '5', s: '5', B: '8', G: '6', b: '6', g: '9', q: '9', A: '4', '?': '7' };
export const fixDigits = s => String(s).split('').map(c => DIGIT_FIX[c] ?? c).join('');

const LABELS = {
  nik: ['NIK'],
  nama: ['NAMA'],
  ttl: ['TEMPATTGLLAHIR', 'TEMPATTGLLAHR', 'TEMPATLAHIR', 'TGLLAHIR', 'TEMPAT'],
  jk: ['JENISKELAMIN', 'JENISKELAMN', 'KELAMIN'],
  alamat: ['ALAMAT'],
  rtrw: ['RTRW', 'RT'],
  desa: ['KELDESA', 'DESA', 'KELURAHAN', 'KEL'],
  kec: ['KECAMATAN', 'KEC'],
  agama: ['AGAMA'],
  status: ['STATUSPERKAWINAN', 'STATUS'],
  kerja: ['PEKERJAAN'],
  wn: ['KEWARGANEGARAAN'],
  berlaku: ['BERLAKUHINGGA', 'BERLAKU'],
  darah: ['GOLDARAH'],
};
// Nama provinsi di kepala KTP → kode 2 digit awal NIK (koreksi silang digit provinsi yang salah baca)
const PROV = { ACEH: 11, SUMATERAUTARA: 12, SUMATERABARAT: 13, RIAU: 14, JAMBI: 15, SUMATERASELATAN: 16, BENGKULU: 17, LAMPUNG: 18, KEPULAUANBANGKABELITUNG: 19, KEPULAUANRIAU: 21,
  DKIJAKARTA: 31, JAWABARAT: 32, JAWATENGAH: 33, DAERAHISTIMEWAYOGYAKARTA: 34, DIYOGYAKARTA: 34, JAWATIMUR: 35, BANTEN: 36, BALI: 51, NUSATENGGARABARAT: 52, NUSATENGGARATIMUR: 53,
  KALIMANTANBARAT: 61, KALIMANTANTENGAH: 62, KALIMANTANSELATAN: 63, KALIMANTANTIMUR: 64, KALIMANTANUTARA: 65, SULAWESIUTARA: 71, SULAWESITENGAH: 72, SULAWESISELATAN: 73,
  SULAWESITENGGARA: 74, GORONTALO: 75, SULAWESIBARAT: 76, MALUKU: 81, MALUKUUTARA: 82, PAPUA: 91, PAPUABARAT: 92, PAPUASELATAN: 93, PAPUATENGAH: 94, PAPUAPEGUNUNGAN: 95, PAPUABARATDAYA: 96 };
export function provinceCode(name) {
  const k = String(name || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (k.length < 4) return null;
  let best = null;
  for (const [n, c] of Object.entries(PROV)) { const d = dist(k, n); if (d <= Math.max(1, Math.floor(n.length / 5)) && (!best || d < best.d)) best = { c, d }; }
  return best ? String(best.c) : null;
}
const keyOf = s => String(s).toUpperCase().replace(/[^A-Z]/g, '');

// jarak edit sederhana untuk mencocokkan label yang terbaca tidak sempurna
function dist(a, b) {
  const m = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) m[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return m[a.length][b.length];
}
function matchLabel(rawKey) {
  const k = keyOf(rawKey);
  if (k.length < 2) return null;
  let best = null;
  for (const [field, names] of Object.entries(LABELS)) for (const n of names) {
    const cand = k.slice(0, n.length + 1);
    const d = Math.min(dist(k.slice(0, n.length), n), dist(cand, n));
    const tol = n.length <= 3 ? 0 : n.length <= 6 ? 1 : 2;
    if (d <= tol && (!best || d < best.d || (d === best.d && n.length > best.len))) best = { field, d, len: n.length };
  }
  return best?.field || null;
}

const clean = v => String(v || '').replace(/^[\s:;.,=\-_~'"|]+/, '').replace(/[|_~]+/g, ' ').replace(/\s+/g, ' ').trim();
// Field huruf (nama/tempat/desa): koreksi angka/huruf kecil yang terbaca di tengah kata kapital (SlDOARJO → SIDOARJO)
const LETTER_FIX = { l: 'I', '1': 'I', '|': 'I', '0': 'O', '5': 'S', '8': 'B', '4': 'A' };
const lettersOnly = v => clean(v).split(' ').map(w => (/[A-Z]{2,}/.test(w) ? w.replace(/[l1|0584]/g, c => LETTER_FIX[c]) : w)).join(' ')
  .replace(/[^A-Za-z.' ,-]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase();

function parseDate(v) {
  const t = fixDigits(String(v).replace(/[^0-9A-Za-z/.\- ]/g, ' '));
  const m = t.match(/(\d{1,2})\s*[-/.]\s*(\d{1,2})\s*[-/.]\s*(\d{4})/) || t.match(/(\d{2})(\d{2})(\d{4})/);
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (y < 1900 || dt > new Date() || dt.getUTCDate() !== d || dt.getUTCMonth() !== mo - 1) return null;
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function findNik(text) {
  // token panjang yang (setelah koreksi) berisi 16 digit
  const tokens = String(text).split(/[\s:]+/).map(t => fixDigits(t.replace(/[^0-9A-Za-z|!?]/g, ''))).filter(t => /^\d{16,17}$/.test(t));
  for (const t of tokens) { const n = t.slice(0, 16); if (parseNik(n).valid) return n; }
  const all = fixDigits(String(text).replace(/[^0-9A-Za-z|!?]/g, '')).match(/\d{16}/g) || [];
  return all.find(n => parseNik(n).valid) || tokens[0]?.slice(0, 16) || all[0] || '';
}

// Cocokkan SELURUH kunci dengan label (bukan awalan) — untuk memisahkan label multi-kata dari isinya
function matchWhole(rawKey) {
  const k = keyOf(rawKey);
  if (k.length < 2) return null;
  let best = null;
  for (const [field, names] of Object.entries(LABELS)) for (const n of names) {
    const d = dist(k, n); const tol = n.length <= 3 ? 0 : n.length <= 6 ? 1 : n.length < 12 ? 2 : 3;
    if (d <= tol && (!best || d < best.d || (d === best.d && n.length > best.len))) best = { field, d, len: n.length };
  }
  return best?.field || null;
}
const COLONISH = /^[\s:;=|.,'"`~_\u2016-]+/;
/* Pisahkan "Label : isi". Titik dua sering salah baca / hilang → coba 1–4 kata pertama sebagai label (terpanjang menang). */
function splitLine(t) {
  const ci = t.search(/[:;=]/);
  if (ci > 0 && ci < 45) { const f = matchLabel(t.slice(0, ci)) || matchWhole(t.slice(0, ci)); if (f) return { field: f, val: t.slice(ci + 1) }; }
  const tok = t.split(/\s+/);
  for (let k = Math.min(4, tok.length); k >= 1; k--) {
    const f = matchWhole(tok.slice(0, k).join(''));
    if (f) return { field: f, val: tok.slice(k).join(' ') };
  }
  // label menempel dengan isinya (NamaSITI) atau terbaca sebagian
  const f = matchLabel(tok[0]);
  if (f && keyOf(tok[0]).length <= 8) return { field: f, val: tok.slice(1).join(' ') };
  return { field: null, val: t };
}

/* lines: [{ text, confidence }] (urut atas→bawah). Mengembalikan { fields, confidence, warnings, province, regency, raw } */
export function parseKtp(lines) {
  const L = lines.map(l => (typeof l === 'string' ? { text: l, confidence: 80 } : l)).filter(l => clean(l.text));
  const got = {}; const conf = {};
  let province = ''; let regency = ''; let nikRow = -1;
  for (const [i, line] of L.entries()) {
    const t = clean(line.text.replace(/\s{3,}/g, ' \u2016 ')); // ‖ = jeda lebar antar-kata (dipakai untuk memotong sampah di ekor nama)
    const up = t.replace(/\u2016/g, ' ').toUpperCase();
    if (!province && /PROV[I1l]NS[I1l]/.test(up)) { province = lettersOnly(up.replace(/.*PROV[I1l]NS[I1l]/, '')); continue; }
    if (!regency && /^(KABUPATEN|KOTA|KAB\.?)\s/.test(up)) { regency = lettersOnly(up).replace(/^KAB\.?\s/, 'KABUPATEN '); conf.city = line.confidence; continue; }
    let { field, val } = splitLine(t);
    if (!field && fixDigits(t.replace(/\s/g, '')).match(/\d{14,}/)) { field = 'nik'; val = t; }
    if (field === 'nik') nikRow = i;
    if (!field || got[field]) continue;
    if (field === 'jk') val = val.replace(/G[O0]L.*$/i, '');
    if (field === 'ttl') { // sisa label "Tgl Lahir" yang salah baca (TG, TGI, LAHU, LANG…) di depan nama kota
      const tk = clean(val).split(' '); let k = 0;
      while (k < 2 && tk[k + 1] && (/^T[GC][LI1]?\W*$/i.test(tk[k]) || (keyOf(tk[k]).length >= 3 && keyOf(tk[k]).length <= 6 && dist(keyOf(tk[k]), 'LAHIR') <= 2))) k++;
      val = tk.slice(k).join(' ');
    }
    val = val.replace(/^[\s\u2016]+/, '').replace(COLONISH, '').replace(/^[\s\u2016]+/, '');
    if (field !== 'nama') val = val.replace(/\u2016/g, ' ');
    // nilai kosong → kadang terbaca di baris berikutnya
    if (!clean(val) && L[i + 1] && !splitLine(clean(L[i + 1].text)).field) val = L[i + 1].text;
    got[field] = clean(val); conf[field] = line.confidence;
  }
  // Nama tanpa label terbaca: baris tepat setelah NIK (tata letak baku e-KTP)
  if (!got.nama && nikRow >= 0 && L[nikRow + 1]) {
    const { field, val } = splitLine(clean(L[nikRow + 1].text));
    const raw = clean(L[nikRow + 1].text); const first = raw.split(' ')[0];
    const v = clean((field ? val : (dist(keyOf(first), 'NAMA') <= 2 && raw.includes(' ') ? raw.slice(first.length) : raw)).replace(COLONISH, ''));
    if ((!field || field === 'nama') && /^[A-Za-z.' ,-]{3,}$/.test(v)) { got.nama = v; conf.nama = Math.min(60, L[nikRow + 1].confidence); }
  }
  const allText = L.map(l => l.text).join('\n');
  const nik = findNik(got.nik || '') || findNik(allText);
  if (!conf.nik) conf.nik = nik ? Math.min(...L.filter(l => findNik(l.text) === nik).map(l => l.confidence), 100) : 0;

  let birthPlace = ''; let birthDate = null;
  if (got.ttl) {
    const parts = got.ttl.split(/[,.](?=\s*[\dOoIlSB]{1,2}\s*[-/.])/);
    birthPlace = lettersOnly(parts.length > 1 ? parts[0] : got.ttl.replace(/[\dOIl\-/.]{6,}.*/, '')).replace(/[,.]$/, '').trim();
    birthDate = parseDate(parts.length > 1 ? parts.slice(1).join(',') : got.ttl);
  }
  const jkU = keyOf(got.jk || '');
  const gender = /PEREM|EREMP|REMPU|WANITA/.test(jkU) ? 'female' : /LAKI|AKIL|AKI-?L/.test(jkU) ? 'male' : '';
  // nama: buang ekor sampah setelah jeda lebar (mis. "SITI NURHALIZA   ls") atau token huruf kecil pendek
  const nameRaw = String(got.nama || '').split('\u2016').map(x => x.trim()).filter(Boolean).filter((part, i) => i === 0 || /^[A-Z][A-Z.' -]{2,}$/.test(part)).join(' ').replace(/\s+[a-z]{1,3}$/, '');
  const name = lettersOnly(nameRaw).replace(/^NAMA\s/, '');
  const addr = [lettersOnlyKeepNum(got.alamat), got.rtrw && `RT/RW ${fixDigits(got.rtrw).replace(/[^\d/]/g, '')}`, got.desa && `KEL/DESA ${lettersOnly(got.desa)}`, got.kec && `KEC. ${lettersOnly(got.kec)}`].filter(Boolean).join(', ');
  const city = regency ? regency.replace(/^KABUPATEN\s+/, '').replace(/^KOTA\s+/, 'KOTA ') : '';

  const fields = { nik, full_name: name, birth_place: birthPlace, birth_date: birthDate || '', gender_code: gender, address: addr, city: titleCase(city) };
  const confidence = { nik: conf.nik ?? 0, full_name: conf.nama ?? 0, birth_place: conf.ttl ?? 0, birth_date: birthDate ? conf.ttl ?? 0 : 0, gender_code: gender ? conf.jk ?? 0 : 0, address: conf.alamat ?? 0, city: conf.city ?? 0 };
  return finalize({ fields, confidence, province, regency, raw: allText });
}

/* Validasi silang dengan struktur NIK + isian dari NIK bila tidak terbaca (dipakai juga setelah penggabungan beberapa pass OCR) */
function finalize(r) {
  const fields = { ...r.fields }; const confidence = { ...r.confidence };
  const warnings = [];
  const pn = parseNik(fields.nik);
  if (!fields.nik) warnings.push('NIK tidak terbaca. Ketik manual dari KTP.');
  else if (!pn.valid) warnings.push(`NIK terbaca "${fields.nik}" tetapi strukturnya tidak valid — periksa setiap digit.`);
  if (pn.valid) {
    if (!fields.birth_date || confidence.birth_date <= 50) { fields.birth_date = pn.birthDate; confidence.birth_date = 50; warnings.push('Tanggal lahir tidak terbaca; diisi dari struktur NIK — cocokkan dengan KTP.'); }
    else if (pn.birthDate !== fields.birth_date) warnings.push('Tanggal lahir hasil OCR berbeda dengan struktur NIK — salah satunya keliru terbaca.');
    if (!fields.gender_code || confidence.gender_code <= 50) { fields.gender_code = pn.gender; confidence.gender_code = 50; }
    else if (pn.gender !== fields.gender_code) warnings.push('Jenis kelamin hasil OCR berbeda dengan struktur NIK.');
  }
  if (!fields.full_name) warnings.push('Nama tidak terbaca. Ketik manual dari KTP.');
  return { ...r, fields, confidence, warnings };
}
parseKtp.finalize = finalize;
function lettersOnlyKeepNum(v) { return clean(v).replace(/[^A-Za-z0-9.' ,/-]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); }
const titleCase = s => String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export const LOW_CONF = 70;
