/* Nilai rujukan laboratorium per jenis kelamin & kelompok umur, dan flag hasil kualitatif (v0.83.0).
   Murni (tanpa DB) agar bisa diuji otomatis. Nilai di bawah adalah CONTOH umum — wajib diverifikasi Instalasi Laboratorium;
   rentang yang sudah diubah Instalasi di master layanan (cws.service.ref_ranges) tidak ditimpa seed. */

/* [jenis kelamin | null = semua, umur min (th, inklusif), umur maks (th, eksklusif), batas bawah, batas atas] */
export const REF_RANGES = {
  'PK-HB': [[null, 0, 1, 10, 14], [null, 1, 12, 11.5, 15.5], ['male', 12, 200, 13, 17], ['female', 12, 200, 12, 15]],
  'PK-HCT': [[null, 0, 12, 35, 45], ['male', 12, 200, 40, 50], ['female', 12, 200, 36, 46]],
  'PK-RBC': [[null, 0, 12, 4, 5.2], ['male', 12, 200, 4.5, 5.9], ['female', 12, 200, 4, 5.2]],
  'PK-CREA': [[null, 0, 12, 0.3, 0.7], ['male', 12, 200, 0.7, 1.3], ['female', 12, 200, 0.6, 1.1]],
  'PK-UA': [['male', 12, 200, 3.4, 7], ['female', 12, 200, 2.4, 6]],
};
/* bentuk tersimpan di DB (jsonb) */
export const toJson = rows => rows.map(([sex, min_y, max_y, low, high]) => ({ sex, min_y, max_y, low, high }));

export function ageYears(birthDate, at = new Date()) {
  if (!birthDate) return null;
  const b = birthDate instanceof Date ? birthDate : new Date(`${String(birthDate).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(b.getTime())) return null;
  return (new Date(at).getTime() - b.getTime()) / (365.25 * 864e5);
}

/* Pilih rentang rujukan yang sesuai pasien. service: { ref_low, ref_high, ref_text, ref_ranges } · pt: { gender_code, birth_date }
   → { ref_low, ref_high, ref_text } (ref_text diberi keterangan kelompok bila memakai rentang khusus) */
export function pickRef(service, pt = {}, at = new Date()) {
  const base = { ref_low: service.ref_low ?? null, ref_high: service.ref_high ?? null, ref_text: service.ref_text || '' };
  const list = Array.isArray(service.ref_ranges) ? service.ref_ranges : [];
  const age = ageYears(pt.birth_date, at);
  if (!list.length || age == null) return base;
  const hit = list.find(r => (!r.sex || r.sex === pt.gender_code) && age >= Number(r.min_y ?? 0) && age < Number(r.max_y ?? 200));
  if (!hit) return base;
  const who = `${hit.sex === 'male' ? 'laki-laki' : hit.sex === 'female' ? 'perempuan' : 'semua'} ${hit.min_y ?? 0}–${(hit.max_y ?? 200) >= 200 ? '…' : hit.max_y} th`;
  return { ref_low: hit.low ?? base.ref_low, ref_high: hit.high ?? base.ref_high, ref_text: base.ref_text || `Rujukan ${who}` };
}

const norm = s => ` ${String(s || '').toLowerCase().replace(/[^a-z0-9+/ ]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
const NEG = /( negatif | negative | non ?reaktif | nonreactive | non reactive | tidak terdeteksi | not detected | neg | tidak ditemukan )/;
const POS = /( positif | positive | reaktif | reactive | terdeteksi | detected | pos |\+)/;

/* Flag hasil kualitatif: 'A' (abnormal) / 'N' / null. manual = centang "abnormal" dari analis (selalu menang). */
export function qualFlag(value, refText, manual = false) {
  if (manual) return 'A';
  const v = norm(value);
  if (!v.trim()) return null;
  if (NEG.test(v)) return 'N';
  if (POS.test(v)) return 'A';
  const r = norm(refText);
  if (r.trim()) return v === r ? 'N' : 'A';
  return 'N';
}
