/* Konstanta Master Healthcare Services (Layanan, Tindakan, Tarif) — dipakai bersama migrasi/seed, server (lib/hcs.js), dan klien (components/hcs/*).
   Murni (tanpa akses DB/browser) agar aman diimpor dari mana saja.

   Acuan regulasi (diperiksa 14 Des 2026 — verifikasi ulang naskah resmi di JDIH sebelum SK tarif ditetapkan):
   - Permenkes 6/2026 tentang Rumah Sakit: ps. 71–72 (tarif ditetapkan RS berdasarkan pola tarif nasional & pagu tarif maksimal gubernur;
     tarif JKN mengacu standar tarif Menteri), ps. 12 (klasifikasi per kelompok pelayanan: dasar/madya/utama/paripurna menggantikan kelas A–D,
     masa penyesuaian 2 tahun — ps. 83), ps. 15 ayat (5) (rawat inap nonintensif: kelas rawat inap standar & kelas eksekutif),
     ps. 84 (mencabut Permenkes 85/2015 Pola Tarif Nasional RS).
   - Permenkes 85/2015 (dicabut, tetap dipakai sebagai rujukan struktur sampai pola tarif nasional baru terbit): tarif = jasa sarana + jasa pelayanan;
     tindakan operatif/non-operatif dikategorikan kecil, sedang, besar, khusus; kelas III < kelas II (titik impas) < kelas lain (kepatutan).
   - Permendagri 79/2018 (BLUD): tarif layanan RSUD BLUD ditetapkan dengan Peraturan Kepala Daerah atas usulan pemimpin BLUD.
   - Perpres 59/2024 (KRIS) & Permenkes 3/2023 (standar tarif INA-CBG; iDRG masih uji coba per akhir 2026).
   - KMK HK.01.07/MENKES/1596/2024 (Standar Akreditasi RS/STARKES): hak pasien atas informasi, termasuk perkiraan biaya (bab HPK);
     tata kelola tarif oleh pimpinan RS (bab TKRS); kodifikasi tindakan ICD-9-CM (bab MRMIK).
   Nilai rupiah dalam modul ini adalah ASUMSI SIMULASI, BUKAN tarif resmi. Tarif resmi ditetapkan Kepala Daerah/Direktur sesuai SK. */

export const MENU_LAYANAN = 'master.services.layanan';
export const MENU_TINDAKAN = 'master.services.tindakan';
export const MENU_TARIF = 'master.services.tarif';
export const MENU_TARIF_APPROVE = 'master.services.tarif.approve';

/* Kelas tarif. NONE = non-kelas (rawat jalan, IGD, layanan intensif tanpa kelas). Urutan = urutan kolom di matriks tarif. */
export const CLASSES = [
  ['NONE', 'Non-kelas', 'Rawat jalan, IGD, intensif & layanan tanpa kelas'],
  ['KRIS', 'KRIS', 'Kelas Rawat Inap Standar (Perpres 59/2024; PMK 6/2026 ps. 15)'],
  ['III', 'Kelas III', 'Di bawah kelas II'],
  ['II', 'Kelas II', 'Kelas acuan titik impas (pola PMK 85/2015)'],
  ['I', 'Kelas I', 'Di atas kelas II (kepatutan)'],
  ['VIP', 'VIP', 'Kelas eksekutif'],
  ['VVIP', 'VVIP', 'Kelas eksekutif'],
];
export const CLASS_CODES = CLASSES.map(c => c[0]);
export const ROOM_CLASSES = CLASS_CODES.filter(c => c !== 'NONE');
export const classLabel = c => CLASSES.find(x => x[0] === c)?.[1] || c;

/* Kategori layanan (jenis pelayanan RS) */
export const SERVICE_CATEGORIES = {
  RAWAT_JALAN: 'Rawat Jalan (Poliklinik)', GAWAT_DARURAT: 'Gawat Darurat', RAWAT_INAP: 'Rawat Inap (Akomodasi)', INTENSIF: 'Perawatan Intensif',
  BEDAH: 'Bedah / Kamar Operasi', PERSALINAN: 'Kamar Bersalin', HEMODIALISIS: 'Hemodialisis', PENUNJANG: 'Penunjang Diagnostik',
  REHAB_MEDIK: 'Rehabilitasi Medik', DARAH: 'Pelayanan Darah', FARMASI: 'Farmasi Klinik', GIZI: 'Gizi', MCU: 'Medical Check-Up',
  JENAZAH: 'Pemulasaraan Jenazah', AMBULANS: 'Ambulans', ADMINISTRASI: 'Administrasi',
};
export const CARE_SETTINGS = { RJ: 'Rawat Jalan', IGD: 'Gawat Darurat', RI: 'Rawat Inap', PENUNJANG: 'Penunjang', NONMEDIS: 'Non-medis' };
/* PMK 6/2026 ps. 12: klasifikasi per kelompok pelayanan */
export const STRATA = { DASAR: 'Dasar', MADYA: 'Madya', UTAMA: 'Utama', PARIPURNA: 'Paripurna' };
export const SERVICE_LINES = { reguler: 'Reguler', eksekutif: 'Eksekutif' };

/* Jenis tindakan (PMK 85/2015 ps. 10–14: pemeriksaan, visite, konsultasi, tindakan operatif/non-operatif, persalinan, penunjang, dst.) */
export const PROC_KINDS = {
  KONSULTASI: 'Pemeriksaan / Konsultasi', VISITE: 'Visite', KEPERAWATAN: 'Asuhan Keperawatan', NON_OPERATIF: 'Tindakan Non-operatif',
  OPERATIF: 'Tindakan Operatif', ANESTESI: 'Anestesi', PERSALINAN: 'Persalinan', PENUNJANG: 'Penunjang Diagnostik', REHAB: 'Rehabilitasi Medik',
  KEFARMASIAN: 'Pelayanan Kefarmasian', GIZI: 'Pelayanan Gizi', ADMINISTRASI: 'Administrasi', LAINNYA: 'Lainnya (ambulans, jenazah, dll.)',
};
/* Kategori kompleksitas (PMK 85/2015: kecil/sedang/besar/khusus; "sederhana" untuk tindakan non-operatif dasar) */
export const COMPLEXITY = { SEDERHANA: 'Sederhana', KECIL: 'Kecil', SEDANG: 'Sedang', BESAR: 'Besar', KHUSUS: 'Khusus / Canggih' };
export const PERFORMERS = {
  DOKTER_UMUM: 'Dokter umum', DOKTER_SP: 'Dokter spesialis', DOKTER_SUBSP: 'Dokter subspesialis', DOKTER_GIGI: 'Dokter gigi / Sp.',
  PERAWAT: 'Perawat', BIDAN: 'Bidan', APOTEKER: 'Apoteker', AHLI_GIZI: 'Nutrisionis / Dietisien', FISIOTERAPIS: 'Fisioterapis / Terapis',
  RADIOGRAFER: 'Radiografer', ANALIS: 'Ahli Teknologi Lab. Medik', NAKES_LAIN: 'Tenaga kesehatan lain', NON_NAKES: 'Non-nakes',
};
export const CHARGE_UNITS = { TINDAKAN: 'per tindakan', KUNJUNGAN: 'per kunjungan', HARI: 'per hari', JAM: 'per jam', SESI: 'per sesi', PAKET: 'per paket' };
export const PAYER_SCOPES = { UMUM: 'Umum / Pribadi', ASURANSI: 'Asuransi Lain', PERUSAHAAN: 'Perusahaan / Kontraktor', BPJS: 'BPJS (acuan tarif RS, klaim tetap INA-CBG)' };
export const SCHEDULE_STATUS = { DRAFT: ['Draf', 'warn'], ACTIVE: ['Berlaku', 'ok'], ARCHIVED: ['Arsip', ''] };
export const SOURCES = { RS: 'Referensi RS', SATUSEHAT: 'Master SATUSEHAT', SIMRS: 'SIMRS', CONTOH: 'Contoh' };
/* Komponen tarif: jasa sarana + jasa pelayanan (medis, keperawatan, lain) */
export const COMPONENTS = [['jasa_sarana', 'Jasa sarana'], ['jasa_medis', 'Jasa medis'], ['jasa_keperawatan', 'Jasa keperawatan'], ['jasa_lain', 'Jasa nakes lain/manajemen']];

/* Pengaturan bawaan — semua angka adalah ASUMSI dan dapat diubah di tab Pengaturan menu Tarif. */
export const HCS_DEFAULTS = {
  hospital_class: 'A',
  classification_note: 'PMK 6/2026 ps. 12: klasifikasi per kelompok pelayanan (Dasar/Madya/Utama/Paripurna) menggantikan kelas A–D; masa penyesuaian s.d. 12 Juni 2028.',
  ownership: 'RSUD — Pola Pengelolaan Keuangan BLUD',
  tariff_authority: 'Peraturan Kepala Daerah (Bupati) atas usulan Direktur RS (Permendagri 79/2018); berdasarkan pola tarif nasional & pagu tarif maksimal gubernur (PMK 6/2026 ps. 71).',
  inacbg_regional: 'Regional 1', inacbg_hospital_class: 'A',
  base_class: 'II',
  class_factor: { NONE: 1, KRIS: 1, III: 0.85, II: 1, I: 1.25, VIP: 1.75, VVIP: 2.5 },
  cito_pct: 25,
  rounding: 500,
  jp_split_doctor: { jasa_medis: 0.8, jasa_keperawatan: 0.15, jasa_lain: 0.05 },
  jp_split_nurse: { jasa_medis: 0, jasa_keperawatan: 0.85, jasa_lain: 0.15 },
  jp_split_other: { jasa_medis: 0, jasa_keperawatan: 0.1, jasa_lain: 0.9 },
  estimate_disclaimer: 'Estimasi biaya bersifat perkiraan berdasarkan tarif yang berlaku dan dapat berubah sesuai kondisi klinis, tindakan, obat, dan BMHP yang diberikan.',
  assumption: true,
};

export const roundTo = (v, step = 500) => { const n = Number(v) || 0; const s = Number(step) || 0; return s > 0 ? Math.round(n / s) * s : Math.round(n); };
export const totalOf = r => COMPONENTS.reduce((a, [k]) => a + (Number(r?.[k]) || 0), 0);
export const rupiah = v => `Rp${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;

/* Isi komponen kelas lain dari kelas acuan dengan faktor kelas. base = { jasa_sarana, jasa_medis, ... } */
export function scaleClass(base, factor, step = 500) {
  return Object.fromEntries(COMPONENTS.map(([k]) => [k, roundTo((Number(base?.[k]) || 0) * (Number(factor) || 1), step)]));
}

/* ---- Generator tarif SIMULASI (ASUMSI) untuk kelas acuan II — hanya untuk data contoh, BUKAN tarif resmi ---- */
const BY_COMPLEXITY = { SEDERHANA: 60000, KECIL: 175000, SEDANG: 450000, BESAR: 1200000, KHUSUS: 3000000 };
const OPERATIF = { SEDERHANA: 750000, KECIL: 1250000, SEDANG: 3500000, BESAR: 7000000, KHUSUS: 15000000 };
const DOCTOR_FEE = { KONSULTASI: { DOKTER_UMUM: 50000, DOKTER_GIGI: 75000, DOKTER_SP: 100000, DOKTER_SUBSP: 150000 }, VISITE: { DOKTER_UMUM: 40000, DOKTER_GIGI: 60000, DOKTER_SP: 75000, DOKTER_SUBSP: 100000 } };
const FLAT = { KEPERAWATAN: 60000, KEFARMASIAN: 25000, GIZI: 50000, ADMINISTRASI: 35000, LAINNYA: 150000 };
const JS_SHARE = { KONSULTASI: 0.15, VISITE: 0.1, KEPERAWATAN: 0.3, OPERATIF: 0.55, ANESTESI: 0.5, ADMINISTRASI: 1, LAINNYA: 0.85 };
export function simulateBase(p, s = HCS_DEFAULTS) {
  const total = DOCTOR_FEE[p.kind]?.[p.performer] ?? (p.kind === 'OPERATIF' ? OPERATIF[p.complexity] : FLAT[p.kind] ?? BY_COMPLEXITY[p.complexity] ?? 100000);
  const js = JS_SHARE[p.kind] ?? 0.6;
  const jp = total * (1 - js);
  const split = /^DOKTER/.test(p.performer) ? s.jp_split_doctor : ['PERAWAT', 'BIDAN'].includes(p.performer) ? s.jp_split_nurse : s.jp_split_other;
  const step = s.rounding || 500;
  const r = { jasa_medis: roundTo(jp * split.jasa_medis, step), jasa_keperawatan: roundTo(jp * split.jasa_keperawatan, step), jasa_lain: roundTo(jp * split.jasa_lain, step) };
  return { jasa_sarana: Math.max(0, roundTo(total, step) - r.jasa_medis - r.jasa_keperawatan - r.jasa_lain), ...r };
}
/* Kelas yang relevan untuk sebuah tindakan dari setting pelayanannya (RJ/IGD → non-kelas, RI → kelas rawat inap) */
export function classesFor(careSettings = []) {
  const out = [];
  if (careSettings.some(x => x !== 'RI')) out.push('NONE');
  if (careSettings.includes('RI')) out.push(...ROOM_CLASSES);
  return out.length ? out : ['NONE'];
}
