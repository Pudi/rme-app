/* Laporan & Statistik (v0.92.0) — konstanta bersama server & klien (tanpa 'server-only').
   Katalog laporan modular per kelompok pengguna: Rekam Medis (RM), PPA (klinis), Manajemen.
   Setiap laporan menyebut kanal tujuan (SIRS Online v6, Dinkes Kab. Sidoarjo, Dinkes Prov. Jatim, SATUSEHAT,
   KARS/STARKES, Indikator Nasional Mutu) dan status format:
   - 'verified'   : rumus/struktur mengikuti acuan resmi yang dikutip di `basis`
   - 'assumption' : format/kolom/pemetaan kode BELUM diverifikasi dengan template resmi — lihat `assume`. */

export const GROUPS = {
  rm: { menu: 'svc.laporan.rm', label: 'Rekam Medis & Pelaporan Eksternal', short: 'Rekam Medis', icon: 'FileStack',
    desc: 'RL SIRS Online v6, laporan Dinkes Kab. Sidoarjo & Prov. Jatim, SATUSEHAT, dan kelengkapan koding ICD-10.' },
  ppa: { menu: 'svc.laporan.ppa', label: 'Laporan PPA (Klinis)', short: 'PPA', icon: 'Stethoscope',
    desc: 'Kelengkapan asuhan, EWS, triase IGD, pelayanan intensif, farmasi, dan hasil kritis untuk kepala ruang & PPA.' },
  mgmt: { menu: 'svc.laporan.mgmt', label: 'Manajemen & Mutu', short: 'Manajemen', icon: 'Gauge',
    desc: 'Ringkasan kinerja, 13 Indikator Nasional Mutu, kinerja per KSM, dan estimasi nilai layanan. Hanya angka agregat.' },
};
export const LOCK_MENU = 'svc.laporan.lock';

export const CHANNELS = {
  SIRS: 'SIRS Online v6 (Kemenkes)', DINKES_KAB: 'Dinkes Kab. Sidoarjo', DINKES_PROV: 'Dinkes Prov. Jawa Timur', SATUSEHAT: 'SATUSEHAT (FHIR R4)',
  INM: 'Indikator Nasional Mutu (Kemenkes)', KARS: 'Akreditasi STARKES / KARS', INTERNAL: 'Internal RS',
};

const SIRS = 'Juknis SIRS Online v6 (Kemenkes); rumus indikator Barber-Johnson/Depkes RI';
const RLA = 'Struktur RL v6 dari panduan publik (belum dicocokkan kolom per kolom dengan template unduhan sirs6.kemkes.go.id).';

/* [code, group, title, channels[], freq, status, basis, assume, opts] */
const R = [
  // ---- Rekam Medis & pelaporan eksternal ----
  ['rl31', 'rm', 'RL 3.1 Indikator Pelayanan (BOR, ALOS, TOI, BTO, NDR, GDR)', ['SIRS', 'KARS'], 'Bulanan', 'verified', SIRS,
    'Hari perawatan dihitung dari periode episode rawat inap; ruang = ruang terakhir pasien di Bed Management. TT = bed operasional kelas STANDARD (bed extra/transit tidak dihitung).', { lockable: true }],
  ['rl32', 'rm', 'RL 3.2 Rawat Inap per Ruang', ['SIRS'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Kolom pindahan antar-ruang disederhanakan: pasien dicatat pada ruang terakhirnya.`, { lockable: true }],
  ['rl33', 'rm', 'RL 3.3 Rawat Darurat (IGD)', ['SIRS'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Baris memakai level triase (ESI) karena jenis pelayanan IGD (bedah/non-bedah/kebidanan/psikiatri/anak) belum dicatat terstruktur.`, { lockable: true }],
  ['rl34', 'rm', 'RL 3.4 Pengunjung (Baru/Lama)', ['SIRS'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Pengunjung baru = pertama kali terdaftar di RS pada periode tersebut.`, { lockable: true }],
  ['rl35', 'rm', 'RL 3.5 Kunjungan Rawat Jalan per Poli', ['SIRS', 'DINKES_KAB'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Kunjungan baru = kunjungan pertama pasien ke poli tersebut.`, { lockable: true }],
  ['rl310', 'rm', 'RL 3.10 Rujukan', ['SIRS'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Rujukan masuk = pendaftaran dengan nomor rujukan; dirujuk = status pasien Dirujuk/Pindah RS.`, { lockable: true }],
  ['rl312', 'rm', 'RL 3.12 Pembedahan', ['SIRS'], 'Bulanan', 'assumption', SIRS,
    `${RLA} Baris per urgensi operasi; golongan operasi (kecil/sedang/besar/khusus) belum tersedia dari jadwal OK.`, { lockable: true }],
  ['rl319', 'rm', 'RL 3.19 Cara Bayar', ['SIRS'], 'Bulanan', 'assumption', SIRS, RLA, { lockable: true }],
  ['rl41', 'rm', 'RL 4.1 Morbiditas Pasien Rawat Inap', ['SIRS'], 'Bulanan', 'verified', SIRS,
    'Diagnosis utama pasien keluar; 25 kelompok umur × jenis kelamin. Umur dihitung dari tanggal lahir (jam lahir tidak tercatat, bayi hari ke-0 masuk kelompok 1–23 jam).', { lockable: true, ages: true }],
  ['rl42', 'rm', 'RL 4.2 Sepuluh Besar Penyakit Rawat Inap', ['SIRS', 'DINKES_KAB'], 'Bulanan', 'verified', SIRS, 'Berdasarkan diagnosis utama pasien keluar.', { lockable: true }],
  ['rl43', 'rm', 'RL 4.3 Sepuluh Besar Penyebab Kematian Rawat Inap', ['SIRS', 'DINKES_KAB'], 'Bulanan', 'verified', SIRS, 'Pasien keluar meninggal; diagnosis utama sebagai penyebab.', { lockable: true }],
  ['rl51', 'rm', 'RL 5.1 Morbiditas Pasien Rawat Jalan', ['SIRS'], 'Bulanan', 'verified', SIRS,
    'Diagnosis utama kunjungan rawat jalan & IGD yang tidak dirawat; kasus baru = kode pertama kali untuk pasien tersebut.', { lockable: true, ages: true }],
  ['rl52', 'rm', 'RL 5.2 Sepuluh Besar Kasus Baru Rawat Jalan', ['SIRS', 'DINKES_KAB'], 'Bulanan', 'verified', SIRS, 'Kasus baru = kode ICD-10 pertama kali untuk pasien tersebut.', { lockable: true }],
  ['rl53', 'rm', 'RL 5.3 Sepuluh Besar Kunjungan Rawat Jalan', ['SIRS', 'DINKES_KAB'], 'Bulanan', 'verified', SIRS, 'Seluruh kunjungan dengan diagnosis utama.', { lockable: true }],
  ['coding', 'rm', 'Kelengkapan Koding ICD-10 (Pre-flight RL 4 & RL 5)', ['INTERNAL', 'KARS'], 'Harian', 'verified', 'STARKES MRMIK (kelengkapan & ketepatan koding)',
    'Episode selesai tanpa diagnosis utama ICD-10 menahan RL 4 & RL 5.', { pii: true }],
  ['skdr', 'rm', 'SKDR / EWARS Mingguan (Potensi KLB)', ['DINKES_KAB', 'DINKES_PROV'], 'Mingguan', 'assumption', 'Pedoman SKDR Kemenkes (penyakit potensial KLB, laporan W2)',
    'Pemetaan penyakit SKDR → ICD-10 disusun RS (belum disahkan Dinkes). Kasus dihitung dari diagnosis yang dicatat, bukan konfirmasi laboratorium.', { week: true }],
  ['stp', 'rm', 'STP Rumah Sakit: Penyakit Menular & PTM', ['DINKES_KAB', 'DINKES_PROV'], 'Bulanan', 'assumption', 'Surveilans Terpadu Penyakit berbasis RS (Dinkes)',
    'Daftar penyakit & rentang ICD-10 mengikuti format umum STP; sesuaikan dengan formulir Dinkes Kab. Sidoarjo/Prov. Jatim yang berlaku.', { lockable: true }],
  ['mpdn', 'rm', 'Kematian Maternal & Perinatal (MPDN)', ['DINKES_KAB', 'DINKES_PROV'], 'Bulanan / insidental', 'assumption', 'Permenkes 21/2021 & aplikasi MPDN Kemenkes',
    'Maternal = perempuan 10–54 th meninggal dengan diagnosis bab O (kehamilan/persalinan/nifas); perinatal/neonatal = umur ≤ 28 hari. Notifikasi 1×24 jam tetap lewat MPDN.', { pii: true }],
  ['satusehat', 'rm', 'Kepatuhan Pengiriman SATUSEHAT', ['SATUSEHAT'], 'Harian', 'verified', 'KMK HK.01.07/MENKES/1423/2022 (variabel RME SATUSEHAT)',
    'Dihitung dari antrean integrasi (outbox) RME; resource yang tidak masuk antrean tidak terhitung.', {}],

  // ---- PPA (klinis) ----
  ['ppa_doc', 'ppa', 'Kelengkapan Asuhan Pasien Rawat Inap (Saat Ini)', ['KARS', 'INTERNAL'], 'Real-time', 'assumption', 'STARKES PP & MRMIK (CPPT terintegrasi, asesmen, TTV)',
    'Ambang: CPPT DPJP ≤ 24 jam, TTV ≤ 8 jam, diagnosis kerja terisi, asesmen awal ada. Ambang dapat disesuaikan kebijakan RS.', { pii: true, now: true }],
  ['ews', 'ppa', 'Respons Alert EWS', ['KARS', 'INTERNAL'], 'Bulanan', 'verified', 'Blueprint UVS-EWS v1.0; STARKES PP (deteksi perburukan)', 'Batas waktu respons mengikuti aturan eskalasi aktif di modul EWS.', {}],
  ['triase', 'ppa', 'Mutu Triase IGD', ['KARS', 'INTERNAL'], 'Bulanan', 'verified', 'KMK 47/2018 (pelayanan kegawatdaruratan: dilayani ≤ 5 menit)',
    'Waktu tanggap = waktu kedatangan/pendaftaran → triase awal.', {}],
  ['icu', 'ppa', 'Indikator Pelayanan Intensif & Ventilator', ['KARS', 'INTERNAL'], 'Bulanan', 'verified', 'KMK 1778/2010 Pedoman ICU; surveilans VAP (PPI)', 'Readmisi ICU ≤ 72 jam pada episode yang sama.', {}],
  ['farmasi', 'ppa', 'Pelayanan Resep & Formularium', ['KARS', 'INM', 'INTERNAL'], 'Bulanan', 'verified', 'Permenkes 72/2016 Standar Pelayanan Kefarmasian RS', 'Waktu layanan = resep dibuat → diserahkan.', {}],
  ['lab_crit', 'ppa', 'Pelaporan Hasil Kritis Laboratorium', ['INM', 'KARS'], 'Bulanan', 'verified', 'INM no. 8 (≤ 30 menit sejak hasil keluar)', 'Waktu lapor = hasil dibuat → konfirmasi penerimaan (ack) oleh PPA.', {}],
  ['link_ppi', 'ppa', 'Rekapitulasi & Laporan PPI (HAIs)', ['KARS', 'INM'], 'Bulanan', 'verified', 'Modul PPI', '', { link: '/ppi/laporan', linkMenu: 'svc.ppi.report' }],
  ['link_mpp', 'ppa', 'Laporan MPP (LOS & Discharge Planning)', ['INTERNAL'], 'Bulanan', 'verified', 'Modul MPP', '', { link: '/mpp/laporan', linkMenu: 'svc.mpp.report' }],

  // ---- Manajemen & Mutu ----
  ['mgmt', 'mgmt', 'Ringkasan Kinerja RS & Tren 6 Bulan', ['INTERNAL', 'SIRS'], 'Bulanan', 'verified', SIRS, 'Angka agregat tanpa identitas pasien.', {}],
  ['inm', 'mgmt', '13 Indikator Nasional Mutu (INM) RS', ['INM', 'KARS'], 'Bulanan', 'verified', 'PMK 30/2022 & Pedoman INM Kemenkes',
    'Indikator otomatis dihitung dari data RME (definisi operasional disederhanakan, lihat keterangan per baris); indikator tanpa sumber data diinput manual oleh Komite Mutu.', { lockable: true, manual: true }],
  ['ksm', 'mgmt', 'Kinerja Rawat Inap per KSM / Poli Asal', ['INTERNAL', 'KARS'], 'Bulanan', 'assumption', 'Indikator utilisasi (ALOS, GDR, readmisi 30 hari)',
    'KSM diambil dari poli/klinik pada pendaftaran rawat inap; bila kosong dikelompokkan "Tanpa KSM".', {}],
  ['tarif', 'mgmt', 'Estimasi Nilai Layanan Rawat Jalan (Tarif Aktif)', ['INTERNAL'], 'Bulanan', 'assumption', 'Master Layanan & Tarif (PMK 85/2015)',
    'ESTIMASI: kunjungan × tarif layanan aktif (penjamin UMUM, tanpa kelas). Bukan data billing/kasir dan bukan klaim INA-CBG.', {}],
];

export const REPORTS = R.map(([code, group, title, channels, freq, status, basis, assume, opts]) => ({ code, group, title, channels, freq, status, basis, assume, ...opts }));
export const REPORT = Object.fromEntries(REPORTS.map(r => [r.code, r]));

/* ---------- Kelompok umur RL 4 / RL 5 (25 kelompok) ---------- */
export const AGE_GROUPS = ['< 1 jam', '1–23 jam', '1–7 hr', '8–28 hr', '29 hr–< 3 bln', '3–< 6 bln', '6–11 bln', '1–4 th', '5–9 th', '10–14 th', '15–19 th', '20–24 th',
  '25–29 th', '30–34 th', '35–39 th', '40–44 th', '45–49 th', '50–54 th', '55–59 th', '60–64 th', '65–69 th', '70–74 th', '75–79 th', '80–84 th', '≥ 85 th'];
/* Ringkas untuk layar ponsel (gabungan kelompok RL) */
export const AGE_BANDS = [['0–28 hr', 0, 3], ['29 hr–11 bln', 4, 6], ['1–14 th', 7, 9], ['15–44 th', 10, 15], ['45–64 th', 16, 19], ['≥ 65 th', 20, 24]];

/* indeks kelompok umur dari tanggal lahir & tanggal layanan (YYYY-MM-DD). null bila tanggal lahir kosong. */
export function ageGroup(birth, at) {
  if (!birth || !at) return null;
  const b = new Date(`${String(birth).slice(0, 10)}T00:00:00Z`), a = new Date(`${String(at).slice(0, 10)}T00:00:00Z`);
  const days = Math.round((a - b) / 864e5);
  if (days < 0) return null;
  let months = (a.getUTCFullYear() - b.getUTCFullYear()) * 12 + (a.getUTCMonth() - b.getUTCMonth());
  if (a.getUTCDate() < b.getUTCDate()) months--;
  const years = Math.floor(months / 12);
  if (days < 1) return 1;
  if (days <= 7) return 2;
  if (days <= 28) return 3;
  if (months < 3) return 4;
  if (months < 6) return 5;
  if (years < 1) return 6;
  if (years < 5) return 7;
  if (years >= 85) return 24;
  return 8 + Math.floor((years - 5) / 5);
}
/* ---------- Pencocokan kode ICD-10 dengan pola ('A09', 'B50-B54', 'A06.0', 'J1') ---------- */
const norm = c => String(c || '').toUpperCase().replace(/\s/g, '');
export function icdIn(code, patterns) {
  const c = norm(code);
  if (!c) return false;
  return patterns.some(p => {
    const [lo, hi] = norm(p).split('-');
    if (!hi) return c.startsWith(lo);
    const head = c.slice(0, lo.length);
    return head >= lo && head <= hi;
  });
}

/* SKDR/EWARS — daftar penyakit potensial KLB (ASUMSI pemetaan ICD-10, belum disahkan Dinkes) */
export const SKDR = [
  ['A', 'Diare akut', ['A09', 'A08']], ['B', 'Malaria konfirmasi', ['B50-B54']], ['C', 'Suspek dengue', ['A90', 'A91', 'A97']],
  ['D', 'Pneumonia', ['J12-J18']], ['E', 'Diare berdarah / disentri', ['A03', 'A06.0']], ['F', 'Suspek demam tifoid', ['A01.0']],
  ['G', 'Sindrom jaundice akut', ['R17', 'B15', 'B16', 'B17']], ['H', 'Suspek chikungunya', ['A92.0']], ['I', 'Suspek flu burung pada manusia', ['J09']],
  ['J', 'Suspek campak', ['B05']], ['K', 'Suspek difteri', ['A36']], ['L', 'Suspek pertusis', ['A37']], ['M', 'Lumpuh layuh akut (AFP)', ['G61.0', 'A80']],
  ['N', 'Gigitan hewan penular rabies', ['W54', 'Z20.3', 'A82']], ['O', 'Suspek antraks', ['A22']], ['P', 'Suspek leptospirosis', ['A27']],
  ['Q', 'Suspek kolera', ['A00']], ['S', 'Suspek meningitis / ensefalitis', ['G00-G05', 'A39', 'A87']], ['T', 'Suspek tetanus neonatorum', ['A33']],
  ['U', 'Suspek tetanus', ['A34', 'A35']], ['V', 'ILI (influenza-like illness)', ['J10', 'J11']], ['W', 'Suspek HFMD', ['B08.4']],
  ['X', 'Suspek COVID-19', ['U07.1', 'U07.2']], ['Y', 'Suspek mpox', ['B04']],
];
/* STP RS — penyakit menular (PM) & tidak menular (PTM) (ASUMSI daftar mengikuti format umum Dinkes) */
export const STP = [
  ['PM', 'Tuberkulosis (semua bentuk)', ['A15-A19']], ['PM', 'HIV / AIDS', ['B20-B24', 'Z21']], ['PM', 'Demam berdarah dengue', ['A91']],
  ['PM', 'Demam dengue', ['A90']], ['PM', 'Kusta', ['A30']], ['PM', 'Hepatitis B', ['B16', 'B18.0', 'B18.1']], ['PM', 'Hepatitis C', ['B17.1', 'B18.2']],
  ['PM', 'Sifilis', ['A50-A53']], ['PM', 'Malaria', ['B50-B54']], ['PM', 'Leptospirosis', ['A27']], ['PM', 'Demam tifoid', ['A01.0']],
  ['PM', 'Diare & gastroenteritis', ['A09']], ['PM', 'Pneumonia', ['J12-J18']],
  ['PTM', 'Hipertensi', ['I10-I15']], ['PTM', 'Diabetes melitus', ['E10-E14']], ['PTM', 'Stroke', ['I60-I64']], ['PTM', 'Penyakit jantung koroner', ['I20-I25']],
  ['PTM', 'Gagal jantung', ['I50']], ['PTM', 'PPOK', ['J44']], ['PTM', 'Asma', ['J45', 'J46']], ['PTM', 'Kanker (semua lokasi)', ['C00-C97']],
  ['PTM', 'Penyakit ginjal kronik', ['N18']], ['PTM', 'Thalassemia', ['D56']], ['PTM', 'Obesitas', ['E66']],
];

/* 13 INM (PMK 30/2022). src: 'auto' dihitung dari RME, 'manual' diinput Komite Mutu. dir: 'gte' | 'lte'. */
export const INM = [
  [1, 'Kepatuhan kebersihan tangan', 85, 'gte', 'auto', 'Audit 5 momen kebersihan tangan (modul PPI).'],
  [2, 'Kepatuhan penggunaan APD', 100, 'gte', 'auto', 'Audit penggunaan APD (modul PPI).'],
  [3, 'Kepatuhan identifikasi pasien', 100, 'gte', 'manual', 'Observasi identifikasi pasien — belum ada form audit di RME.'],
  [4, 'Waktu tanggap operasi seksio sesarea emergensi ≤ 30 menit', 80, 'gte', 'auto', 'Permintaan operasi emergensi berisi tindakan sesar → insisi pertama (Jadwal OK).'],
  [5, 'Waktu tunggu rawat jalan ≤ 60 menit', 80, 'gte', 'auto', 'Pendaftaran RJ → catatan dokter pertama (CPPT/asesmen).'],
  [6, 'Penundaan operasi elektif (> 1 jam)', 5, 'lte', 'auto', 'Operasi elektif yang masuk kamar operasi > 60 menit dari jadwal.'],
  [7, 'Kepatuhan waktu visite dokter (08.00–14.00)', 80, 'gte', 'auto', 'Hari rawat dengan CPPT dokter pertama pukul 08.00–14.00.'],
  [8, 'Pelaporan hasil kritis laboratorium ≤ 30 menit', 100, 'gte', 'auto', 'Hasil kritis yang dikonfirmasi PPA ≤ 30 menit.'],
  [9, 'Kepatuhan penggunaan formularium nasional', 80, 'gte', 'auto', 'Resep pasien JKN dengan seluruh item obat Fornas.'],
  [10, 'Kepatuhan terhadap alur klinis (clinical pathway)', 80, 'gte', 'auto', 'Aktivitas wajib CP yang terlaksana pada episode ber-CP.'],
  [11, 'Kepatuhan upaya pencegahan risiko pasien jatuh', 100, 'gte', 'manual', 'Audit asesmen & intervensi risiko jatuh — diinput Komite Mutu.'],
  [12, 'Kecepatan waktu tanggap komplain', 80, 'gte', 'manual', 'Data pengaduan (belum terhubung ke RME).'],
  [13, 'Kepuasan pasien', 76.61, 'gte', 'manual', 'Survei kepuasan masyarakat (IKM) — diinput dari hasil survei.'],
].map(([no, name, target, dir, src, def]) => ({ no, code: `INM${String(no).padStart(2, '0')}`, name, target, dir, src, def }));

/* ---------- Indikator pelayanan (Barber-Johnson) ---------- */
export function serviceIndicators({ beds, days, patientDays, discharges, los, deaths, deaths48 }) {
  const r1 = v => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10) / 10);
  return {
    bor: beds && days ? r1((patientDays / (beds * days)) * 100) : null,
    alos: discharges ? r1(los / discharges) : null,
    toi: discharges && beds ? r1((beds * days - patientDays) / discharges) : null,
    bto: beds ? r1(discharges / beds) : null,
    ndr: discharges ? r1((deaths48 / discharges) * 1000) : null,
    gdr: discharges ? r1((deaths / discharges) * 1000) : null,
  };
}
export const IND_STD = { bor: [60, 85, '%'], alos: [6, 9, 'hari'], toi: [1, 3, 'hari'], bto: [40, 50, 'kali/th'], ndr: [null, 25, '‰'], gdr: [null, 45, '‰'] };

/* Minggu epidemiologi (Senin–Minggu, ISO) dari tanggal */
export function epiWeek(date) {
  const d = new Date(`${String(date).slice(0, 10)}T00:00:00Z`);
  const day = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - day + 3);
  const y = d.getUTCFullYear(), jan4 = new Date(Date.UTC(y, 0, 4));
  return { year: y, week: 1 + Math.round(((d - jan4) / 864e5 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7) };
}

/* Inisial nama untuk daftar pengecualian (UU PDP 27/2022: tampilkan seperlunya) */
export const initials = name => String(name || '').replace(/^(tn|ny|nn|an|by|sdr|sdri)\.?\s+/i, '').split(/\s+/).filter(Boolean).map(w => `${w[0].toUpperCase()}.`).join(' ') || '—';

/* Periode penuh satu bulan kalender? → 'YYYY-MM' (kunci periode & input manual), selain itu null */
export function monthOf(from, to) {
  if (!/^\d{4}-\d{2}-01$/.test(from || '')) return null;
  const [y, m] = from.split('-').map(Number);
  return to === new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) ? from.slice(0, 7) : null;
}
