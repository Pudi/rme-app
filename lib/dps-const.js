/* Konstanta Discharge Planning & Discharge Summary — dipakai bersama server (lib/dps.js) dan klien (components/dps/*). */

/* Domain asesmen komprehensif (Blueprint bab 6.6) — [kode, label, PPA utama, field] */
export const DPS_DOMAINS = [
  ['klinis', 'Klinis & stabilitas', 'DPJP / Perawat', [['stability', 'Stabilitas klinis', ['stabil', 'membaik', 'belum_stabil']], ['red_flags', 'Tanda bahaya yang perlu diwaspadai', 'text']]],
  ['fungsi', 'Fungsional & mobilitas', 'Perawat / Fisioterapis', [['adl', 'Tingkat ADL', ['mandiri', 'sebagian', 'total']], ['mobility', 'Mobilitas', ['jalan_mandiri', 'alat_bantu', 'kursi_roda', 'tirah_baring']], ['fall', 'Risiko jatuh di rumah', ['rendah', 'sedang', 'tinggi']]]],
  ['caregiver', 'Caregiver', 'Perawat / MPP', [['available', 'Ketersediaan caregiver', ['ya', 'tidak', 'tidak_perlu']], ['relation', 'Hubungan dengan pasien', ['pasangan', 'anak', 'orang_tua', 'saudara', 'lainnya']], ['competent', 'Kemampuan merawat', ['mampu', 'perlu_latih', 'belum']]]],
  ['obat', 'Obat & rekonsiliasi', 'Apoteker', [['polypharmacy', 'Polifarmasi (≥5 obat)', ['ya', 'tidak']], ['adherence', 'Risiko ketidakpatuhan', ['rendah', 'sedang', 'tinggi']], ['notes', 'Catatan farmasi klinis', 'text']]],
  ['nutrisi', 'Nutrisi & diet', 'Dietisien', [['diet', 'Diet di rumah', 'text'], ['route', 'Rute nutrisi', ['oral', 'ngt', 'peg', 'parenteral']], ['risk', 'Risiko malnutrisi', ['rendah', 'sedang', 'tinggi']]]],
  ['alat', 'Alat medis rumah', 'Perawat / MPP', [['needed', 'Alat yang dibutuhkan', ['oksigen', 'suction', 'kursi_roda', 'walker', 'kasur_dekubitus', 'nebulizer', 'glukometer', 'kateter', 'ngt', 'stoma']], ['ready', 'Kesiapan alat', ['ya', 'belum']]]],
  ['rumah', 'Lingkungan rumah', 'Perawat / MPP', [['access', 'Akses rumah (tangga, kamar mandi)', ['aman', 'perlu_modifikasi']], ['notes', 'Catatan lingkungan', 'text']]],
  ['layanan', 'Pelayanan lanjutan', 'DPJP / MPP', [['services', 'Layanan lanjutan', ['kontrol_poli', 'rehabilitasi', 'hemodialisis', 'kemoterapi', 'home_care', 'rujuk_balik_fktp', 'paliatif']], ['notes', 'Catatan', 'text']]],
  ['transport', 'Transportasi', 'Perawat / Administrasi', [['mode', 'Moda pulang', ['kendaraan_pribadi', 'taksi', 'kursi_roda', 'brankar', 'ambulans']], ['companion', 'Pendamping saat pulang', ['ya', 'tidak']]]],
];

/* Domain kesiapan pulang (bab 6.9) — keputusan akhir tetap DPJP */
export const READY_DOMAINS = [
  ['klinis', 'Klinis stabil'], ['obat', 'Obat pulang & rekonsiliasi'], ['edukasi', 'Edukasi dipahami (teach-back)'], ['caregiver', 'Caregiver siap'],
  ['alat', 'Alat medis tersedia'], ['followup', 'Tindak lanjut terjadwal'], ['transport', 'Transportasi siap'],
];

/* Bagian resume pulang (bab 7.2). B–G = 6 komponen wajib AKP 5.1 */
export const SECTIONS = [
  ['B', 'Alasan masuk rawat inap'], ['C', 'Diagnosis & komorbiditas'], ['D', 'Temuan fisik & penunjang penting'],
  ['E', 'Tindakan diagnostik/terapeutik'], ['F', 'Obat selama rawat & obat pulang'], ['G', 'Kondisi saat pulang'],
  ['H', 'Instruksi perawatan di rumah'], ['I', 'Rencana tindak lanjut'], ['J', 'Edukasi yang diberikan'], ['K', 'Catatan lain'],
];
export const REQUIRED_SECTIONS = ['B', 'C', 'D', 'E', 'F', 'G'];

export const EDU_TOPICS = [
  ['OBAT', 'Obat pulang (dosis, waktu, efek samping)'], ['DIET', 'Diet & nutrisi'], ['AKTIVITAS', 'Aktivitas & mobilisasi'], ['LUKA', 'Perawatan luka/stoma'],
  ['ALAT', 'Penggunaan alat medis (O₂, NGT, kateter)'], ['TANDA_BAHAYA', 'Tanda bahaya & kapan kembali ke RS'], ['KONTROL', 'Jadwal kontrol & rujukan'],
  ['PENCEGAHAN', 'Pencegahan infeksi & jatuh'], ['NYERI', 'Manajemen nyeri'], ['LAIN', 'Lainnya'],
];

export const CX_RANK = { STANDARD: 0, ENHANCED: 1, COMPLEX: 2 };
export const CX_LABEL = { STANDARD: 'Standar', ENHANCED: 'Enhanced', COMPLEX: 'Kompleks' };
export const READY_LABEL = { NOT_READY: 'Belum siap', PREPARATION: 'Persiapan', READY_FOR_DPJP_REVIEW: 'Siap review DPJP' };
export const DECISION_LABEL = { APPROVED: 'Disetujui DPJP', DEFERRED: 'Ditunda', SPECIAL: 'Jalur khusus' };

/* Gabungkan status otomatis (dari sumber) + penilaian manual PPA → hasil kesiapan */
export function computeReadiness(auto, manual = {}, required = []) {
  const domains = {};
  for (const [k] of READY_DOMAINS) {
    const a = auto?.[k];
    const m = manual[k];
    domains[k] = m || (a?.na ? 'NA' : a?.ok ? 'OK' : 'PENDING');
  }
  const req = required.length ? required : READY_DOMAINS.map(d => d[0]);
  const pending = req.filter(k => domains[k] === 'PENDING');
  const openB = auto?.open_barriers || 0;
  const result = !pending.length && !openB ? 'READY_FOR_DPJP_REVIEW' : pending.length <= 2 ? 'PREPARATION' : 'NOT_READY';
  return { domains, pending, result };
}

/* Tahap alur (state machine bab 5) untuk penanda progres di EHR */
export const STAGES = [
  ['skrining', 'Skrining'], ['asesmen', 'Asesmen'], ['rencana', 'Rencana'], ['edukasi', 'Edukasi'],
  ['kesiapan', 'Kesiapan'], ['resume', 'Resume Pulang'], ['keluar', 'Keluar & Tindak Lanjut'],
];
export function stageOf({ scr, assessments = [], care = [], plan, edu = [], readiness, summary, discharge, followups = [], domains = [] }) {
  const done = {
    skrining: !!scr,
    asesmen: !!scr && (scr.complexity === 'STANDARD' ? assessments.length > 0 || care.length > 0 : [...new Set(domains)].every(d => assessments.some(a => a.domain === d)) && assessments.length > 0),
    rencana: !!plan?.edd && (scr?.complexity === 'STANDARD' || care.length > 0),
    edukasi: edu.some(x => x.result === 'PAHAM'),
    kesiapan: readiness?.decision === 'APPROVED',
    resume: ['FINAL', 'AMENDED'].includes(summary?.status),
    keluar: !!discharge && (followups.length > 0 || ['meninggal', 'dirujuk', 'pindah_rs', 'aps', 'melarikan_diri'].includes(discharge.disposition)),
  };
  const current = STAGES.find(([k]) => !done[k])?.[0] || 'keluar';
  return { done, current };
}
