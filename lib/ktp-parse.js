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

/* lines: [{ text, confidence }] (urut atas→bawah). Mengembalikan { fields, conf, warnings, raw } */
export function parseKtp(lines) {
  const L = lines.map(l => (typeof l === 'string' ? { text: l, confidence: 80 } : l)).filter(l => clean(l.text));
  const got = {}; const conf = {};
  let province = ''; let regency = '';
  for (const [i, line] of L.entries()) {
    const t = clean(line.text);
    const up = t.toUpperCase();
    if (!province && /PROVINSI/.test(up)) { province = lettersOnly(up.replace(/.*PROVINSI/, '')); continue; }
    if (!regency && /^(KABUPATEN|KOTA|KAB\.?)\s/.test(up)) { regency = lettersOnly(up).replace(/^KAB\.?\s/, 'KABUPATEN '); conf.city = line.confidence; continue; }
    let key; let val;
    const ci = t.indexOf(':');
    if (ci > 0 && ci < 30) { key = t.slice(0, ci); val = t.slice(ci + 1); }
    else { const m = t.match(/^([A-Za-z./ ]{2,26}?)\s{1,}(.+)$/); key = m?.[1] || t; val = m?.[2] || ''; }
    let field = matchLabel(key);
    if (!field && /^\d/.test(fixDigits(t.replace(/\s/g, '')).slice(0, 4)) && fixDigits(t.replace(/\s/g, '')).match(/\d{16}/)) { field = 'nik'; val = t; }
    if (!field || got[field]) continue;
    // gol. darah sering satu baris dengan jenis kelamin
    if (field === 'jk') val = val.replace(/GOL.*$/i, '');
    // nilai kosong → kadang terbaca di baris berikutnya
    if (!clean(val) && L[i + 1] && !matchLabel(clean(L[i + 1].text).split(/[:\s]/)[0])) val = L[i + 1].text;
    got[field] = clean(val); conf[field] = line.confidence;
  }
  const allText = L.map(l => l.text).join('\n');
  const nik = findNik(got.nik || '') || findNik(allText);
  if (!conf.nik) conf.nik = Math.min(...L.filter(l => findNik(l.text) === nik).map(l => l.confidence), 100);

  let birthPlace = ''; let birthDate = null;
  if (got.ttl) {
    const parts = got.ttl.split(/[,.](?=\s*[\dOoIlSB]{1,2}\s*[-/.])/);
    birthPlace = lettersOnly(parts.length > 1 ? parts[0] : got.ttl.replace(/[\dOIl\-/.]{6,}.*/, '')).replace(/[,.]$/, '').trim();
    birthDate = parseDate(parts.length > 1 ? parts.slice(1).join(',') : got.ttl);
  }
  const jkU = keyOf(got.jk || '');
  const gender = /PEREM|EREMP|WANITA/.test(jkU) ? 'female' : /LAKI|AKIL/.test(jkU) ? 'male' : '';
  const name = lettersOnly(got.nama || '').replace(/^NAMA\s/, '');
  const addr = [lettersOnlyKeepNum(got.alamat), got.rtrw && `RT/RW ${fixDigits(got.rtrw).replace(/[^\d/]/g, '')}`, got.desa && `KEL/DESA ${lettersOnly(got.desa)}`, got.kec && `KEC. ${lettersOnly(got.kec)}`].filter(Boolean).join(', ');
  const city = regency ? regency.replace(/^KABUPATEN\s+/, '').replace(/^KOTA\s+/, 'KOTA ') : '';

  const fields = { nik, full_name: name, birth_place: birthPlace, birth_date: birthDate || '', gender_code: gender, address: addr, city: titleCase(city) };
  const confidence = { nik: conf.nik ?? 0, full_name: conf.nama ?? 0, birth_place: conf.ttl ?? 0, birth_date: conf.ttl ?? 0, gender_code: conf.jk ?? 0, address: conf.alamat ?? 0, city: conf.city ?? 0 };

  // Validasi silang dengan struktur NIK
  const warnings = [];
  const pn = parseNik(nik);
  if (!nik) warnings.push('NIK tidak terbaca. Ketik manual dari KTP.');
  else if (!pn.valid) warnings.push(`NIK terbaca "${nik}" tetapi strukturnya tidak valid — periksa setiap digit.`);
  if (pn.valid) {
    if (!fields.birth_date) { fields.birth_date = pn.birthDate; confidence.birth_date = 50; warnings.push('Tanggal lahir tidak terbaca; diisi dari struktur NIK — cocokkan dengan KTP.'); }
    else if (pn.birthDate !== fields.birth_date) warnings.push('Tanggal lahir hasil OCR berbeda dengan struktur NIK — salah satunya keliru terbaca.');
    if (!fields.gender_code) { fields.gender_code = pn.gender; confidence.gender_code = 50; }
    else if (pn.gender !== fields.gender_code) warnings.push('Jenis kelamin hasil OCR berbeda dengan struktur NIK.');
  }
  if (!fields.full_name) warnings.push('Nama tidak terbaca. Ketik manual dari KTP.');
  return { fields, confidence, warnings, province, regency, raw: allText };
}
function lettersOnlyKeepNum(v) { return clean(v).replace(/[^A-Za-z0-9.' ,/-]/g, ' ').replace(/\s+/g, ' ').trim().toUpperCase(); }
const titleCase = s => String(s).toLowerCase().replace(/\b\w/g, c => c.toUpperCase());

export const LOW_CONF = 70;
