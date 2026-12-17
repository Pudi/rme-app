/* Pembantu kode ICD-10 untuk engine penyebab dasar kematian (UCoD) — murni, aman dipakai di server & klien (v0.103.0).
   Pola kode yang dipakai tabel aturan:
     'I10'        awalan kode (cocok I10, I10.0, I10.9 …)       'I50.1'     awalan subkategori
     'I20-I25'    rentang kategori 3 karakter (inklusif)         '*'         semua kode
     '@INFEKSI'   grup bernama (lihat GROUPS)                    '!I46'      pengecualian (di dalam satu daftar pola) */

export const normCode = c => {
  let s = String(c ?? '').toUpperCase().replace(/[†*\s]/g, '');
  if (/^[A-Z]\d{3,4}$/.test(s)) s = `${s.slice(0, 3)}.${s.slice(3)}`; // I219 → I21.9
  return s;
};
export const isIcd10 = c => /^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/.test(String(c || ''));
export const cat3 = c => String(c || '').toUpperCase().slice(0, 3);

/* Grup kode bernama — dipakai di tabel aturan agar ringkas */
export const GROUPS = {
  INFEKSI: ['A00-B99', 'G00-G05', 'I30', 'I33', 'I40', 'J00-J22', 'J85-J86', 'K35', 'K57.2', 'K65', 'K81.0', 'L00-L08', 'M00', 'M86', 'N10', 'N30', 'N39.0', 'N34', 'O85'],
  CEDERA: ['S00-T98'],
  EKSTERNAL: ['V01-Y98'],
  GEJALA: ['R00-R99'],
};

const compiled = new Map();
function compileOne(p) {
  const s = String(p).trim().toUpperCase();
  if (s === '*') return () => true;
  if (s.startsWith('@')) { const list = GROUPS[s.slice(1)] || []; const fns = list.map(compileOne); return c => fns.some(f => f(c)); }
  const r = s.match(/^([A-Z]\d{2})-([A-Z]\d{2})$/);
  if (r) return c => { const k = cat3(c); return k >= r[1] && k <= r[2]; };
  return c => c.startsWith(s);
}
const fnOf = p => { let f = compiled.get(p); if (!f) { f = compileOne(p); compiled.set(p, f); } return f; };

/* true bila kode cocok dengan salah satu pola positif dan tidak cocok pola '!' mana pun */
export function matchAny(code, patterns) {
  const c = normCode(code); if (!c || !patterns?.length) return false;
  let pos = false;
  for (const p of patterns) {
    if (String(p).startsWith('!')) { if (fnOf(String(p).slice(1))(c)) return false; }
    else if (!pos && fnOf(p)(c)) pos = true;
  }
  return pos;
}

/* Kespesifikan pola (untuk memilih aturan paling spesifik): '*' 0, grup 1, rentang 2, awalan 3 karakter 3, lebih panjang lebih tinggi */
export function specificity(patterns) {
  let best = 0;
  for (const p of patterns || []) {
    const s = String(p).toUpperCase(); if (s.startsWith('!')) continue;
    const v = s === '*' ? 0 : s.startsWith('@') ? 1 : /^[A-Z]\d{2}-[A-Z]\d{2}$/.test(s) ? 2 : 3 + Math.max(0, s.replace('.', '').length - 3);
    if (v > best) best = v;
  }
  return best;
}

/* Umur dalam hari antara dua tanggal (YYYY-MM-DD atau ISO); null bila salah satunya tidak ada */
export function ageInDays(birth, at) {
  if (!birth || !at) return null;
  const b = Date.parse(String(birth).slice(0, 10)), d = Date.parse(String(at).slice(0, 10));
  if (Number.isNaN(b) || Number.isNaN(d)) return null;
  return Math.max(0, Math.round((d - b) / 864e5));
}
export const ageLabel = days => {
  if (days == null) return '—';
  if (days < 1) return '< 1 hari';
  if (days < 28) return `${days} hari`;
  if (days < 365) return `${Math.floor(days / 30.4)} bulan`;
  return `${Math.floor(days / 365.25)} th`;
};

/* Selang waktu "awitan → kematian" pada baris Bagian I: { value, unit } → hari (unit: menit|jam|hari|minggu|bulan|tahun) */
export const INTERVAL_UNITS = { menit: 1 / 1440, jam: 1 / 24, hari: 1, minggu: 7, bulan: 30.4, tahun: 365.25 };
export function intervalDays(value, unit) {
  const n = Number(String(value ?? '').replace(',', '.'));
  if (!Number.isFinite(n) || n < 0 || !(unit in INTERVAL_UNITS)) return null;
  return n * INTERVAL_UNITS[unit];
}
export const fmtInterval = (value, unit) => (value === '' || value == null || !unit ? '' : `${String(value).replace('.', ',')} ${unit}`);
