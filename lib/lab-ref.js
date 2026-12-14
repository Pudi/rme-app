/* Nilai rujukan laboratorium per jenis kelamin & kelompok umur, dan flag hasil kualitatif (v0.84.0).
   Murni (tanpa DB) agar bisa diuji otomatis. Nilai di bawah adalah CONTOH umum — wajib diverifikasi Instalasi Laboratorium;
   rentang yang sudah diubah Instalasi di master layanan (cws.service.ref_ranges) tidak ditimpa seed. */

/* Data contoh untuk seed ada di scripts/lab-ref-seed.mjs (berkas .mjs agar migrasi tetap jalan di Node 20 lama). */

export function ageYears(birthDate, at = new Date()) {
  if (!birthDate) return null;
  const b = birthDate instanceof Date ? birthDate : new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(b.getTime())) return null;
  return (new Date(at).getTime() - b.getTime()) / (365.25 * 864e5);
}

/* Pilih rentang rujukan yang sesuai pasien. service: { ref_low, ref_high, ref_text, ref_ranges } · pt: { gender_code, birth_date }
   → { ref_low, ref_high, ref_text, ref_group? } (ref_group = keterangan kelompok bila memakai rentang khusus) */
export function pickRef(service, pt = {}, at = new Date()) {
  const base = { ref_low: service.ref_low ?? null, ref_high: service.ref_high ?? null, ref_text: service.ref_text || '' };
  const list = Array.isArray(service.ref_ranges) ? service.ref_ranges : [];
  const age = ageYears(pt.birth_date, at);
  if (!list.length || age == null) return base;
  const inAge = r => age >= Number(r.min_y ?? 0) && age < Number(r.max_y ?? 200);
  // rentang khusus jenis kelamin diutamakan di atas rentang "semua" bila keduanya tumpang tindih
  const hit = list.find(r => r.sex && r.sex === pt.gender_code && inAge(r)) || list.find(r => !r.sex && inAge(r));
  if (!hit) return base;
  const who = `${hit.sex === 'male' ? 'laki-laki' : hit.sex === 'female' ? 'perempuan' : 'semua'} ${hit.min_y ?? 0}–${(hit.max_y ?? 200) >= 200 ? '…' : hit.max_y} th`;
  return { ref_low: hit.low ?? base.ref_low, ref_high: hit.high ?? base.ref_high, ref_text: base.ref_text, ref_group: who };
}

const norm = s => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9+/ ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const NEG = /( negatif | negative | non ?reaktif | nonreactive | non reactive | tidak terdeteksi | not detected | neg | tidak ditemukan )/;
const POS = /( positif | positive | reaktif | reactive | terdeteksi | detected | pos |\+)/;

/* Flag hasil kualitatif: 'A' (abnormal) / 'N' / null. manual = centang "abnormal" dari analis (selalu menang). */
export function qualFlag(value, refText, manual = false) {
  if (manual) return 'A';
  const v = norm(value);
  if (!v.trim()) return null;
  const vNeg = NEG.test(v), vPos = !vNeg && POS.test(v);
  const r = norm(refText);
  if (r.trim()) { // rujukan yang dikonfigurasi Instalasi Lab diutamakan (mis. rujukan normal "Reaktif")
    if (v === r) return 'N';
    const rNeg = NEG.test(r), rPos = !rNeg && POS.test(r);
    if (rNeg) return vNeg ? 'N' : 'A';
    if (rPos) return vPos ? 'N' : 'A';
    return 'A';
  }
  if (vNeg) return 'N';
  if (vPos) return 'A';
  return 'N';
}

/* Teks yang dapat diedit Instalasi Lab di Master Pemeriksaan, satu baris per kelompok:
   "L 12-200: 13-17" · "P 12-200: 12-15" · "semua 0-12: 11.5-15.5" (jenis kelamin, umur min–maks th, rujukan bawah–atas) */
const SEX_IN = { l: 'male', p: 'female', semua: null, '*': null };
const SEX_OUT = { male: 'L', female: 'P' };
const n = v => Number(String(v).replace(',', '.'));
export function formatRanges(rows) {
  return (Array.isArray(rows) ? rows : []).map(r => `${SEX_OUT[r.sex] || 'semua'} ${r.min_y ?? 0}-${r.max_y ?? 200}: ${r.low}-${r.high}`).join('\n');
}
export function parseRanges(text) {
  const out = [];
  for (const [i, raw] of String(text || '').split(/\r?\n/).entries()) {
    const line = raw.trim(); if (!line) continue;
    const m = line.match(/^(l|p|semua|\*)\s+(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\s*(?:th)?\s*[:=]\s*(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)$/i);
    if (!m) return { error: `Baris ${i + 1} rujukan per kelompok tidak dikenali: "${line}". Contoh: L 12-200: 13-17` };
    const [min_y, max_y, low, high] = [n(m[2]), n(m[3]), n(m[4]), n(m[5])];
    if (!(max_y > min_y) || !(high > low)) return { error: `Baris ${i + 1}: umur maks harus > umur min dan rujukan atas > bawah.` };
    out.push({ sex: SEX_IN[m[1].toLowerCase()], min_y, max_y, low, high });
  }
  return { rows: out };
}
