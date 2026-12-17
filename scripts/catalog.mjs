/* Katalog menu & role bawaan. Menambah fitur baru = menambah baris di sini (atau lewat menu
   "Manajemen Menu"). Seed bersifat INSERT ... ON CONFLICT DO NOTHING: label/urutan yang sudah
   diubah admin tidak ditimpa.

   Kolom: [code, label, kind, status, path, icon, doc]
   - code   : hierarkis bertitik; induk = kode tanpa segmen terakhir (master.cts.snomed -> master.cts)
   - kind   : SECTION (judul di sidebar) | GROUP (domain, bisa dilipat) | PAGE (fitur yang diberi hak)
   - status : ACTIVE (sudah ada) | PLANNED (dalam pengembangan, tampil sebagai halaman rencana) | HIDDEN
   - path   : null untuk PLANNED -> otomatis /m/<code> */
const CTS = 'Kajian Awal CTS & Master Terminologi RME';
const LOGIN = 'Blueprint Teknis Modul Login Biometrik';
const PPDS = 'Kajian Tata Kelola Akses RME PPDS';
const REC = 'Blueprint Fungsional Lupa Password';
const CP = 'Blueprint RME Clinical Pathway';
const REG = 'Blueprint Pendaftaran Pasien Terintegrasi v1.0';
const NCM = 'Blueprint Master Nursing Care Management v1.0';
const RWM = 'Blueprint Room & Ward Management Final v1.0';
const PWL = 'Blueprint Patient Worklist Management RME v1.0';
const EWS = 'Blueprint UVS-EWS v1.0';
const MPP = 'Blueprint MPP – Patient Care & Utilization Management v1.0';
const SAK = 'Blueprint MPP – Evaluasi SAK v1.0';
const UCW = 'Blueprint RME Patient Worklist & Unified Clinical Workspace v1.2';
const DCMS = 'Blueprint Final Information Consent & General Consent (DCMS) v1.0';
const ORMS = 'Blueprint IMSMP / ORMS RSUD R.T. Notopuro v1.0';
const PPI = 'Blueprint Final PPI Integrated RSUD R.T. Notopuro v1.0';
const DPS = 'Blueprint Final Discharge Planning & Discharge Summary RSUD R.T. Notopuro v1.0';
const HDM = 'Blueprint Hospital Document Management (HDM) RSUD R.T. Notopuro v1.0';
const ICU = 'Form Pengkajian Alat Bantu Pernafasan & Observasi Intensif RSUD R.T. Notopuro (Des 2026); KMK 1778/2010 Pedoman ICU; STARKES 2022';
const RPT = 'Juknis SIRS Online v6; PMK 30/2022 (13 INM); Pedoman SKDR & STP Dinkes; KMK 1423/2022 SATUSEHAT; STARKES KMK 1596/2024';
const RIS = 'IHE Radiology Scheduled Workflow (SWF.b); DICOM PS3.4 Modality Worklist; ACR Manual on MR Safety & Contrast Media; SATUSEHAT Radiologi (ServiceRequest › ImagingStudy › DiagnosticReport); Permenkes 24/2020; Perba BAPETEN 4/2020';
const SIMF = 'Master Blueprint Sistem Farmasi RSUD R.T. Notopuro (SIM-Farmasi); PMK 72/2016 Standar Pelayanan Kefarmasian RS; JCI Medication Management & Use (MMU); FEFO, VEN/ABC, three-way matching';
const KEM = 'WHO ICD-10 Vol. 2 (Medical certification of cause of death; aturan seleksi & modifikasi penyebab dasar); format sertifikat medis penyebab kematian WHO; MPDN Kemenkes';
const BIL = 'Blueprint AI Tarif, Unit Cost & Claim Protection RSUD R.T. Notopuro v2.0 (Kasir/Billing = sumber tunggal tagihan; MPP & Laporan hanya membaca); Permenkes 6/2026 ps. 71';
const HCS = 'Master Healthcare Services — PMK 6/2026 (tarif ps. 71–72), PMK 85/2015 (struktur pola tarif), Permendagri 79/2018, STARKES KMK 1596/2024';

export const MENUS = [
  ['home', 'Beranda', 'PAGE', 'ACTIVE', '/dashboard', 'LayoutDashboard', null],

  ['svc', 'Pelayanan', 'SECTION', 'ACTIVE', null, null, null],
  ['svc.pendaftaran', 'Pendaftaran Pasien', 'GROUP', 'ACTIVE', null, 'ClipboardList', REG],
  ['svc.pendaftaran.loket', 'Loket Admisi', 'PAGE', 'ACTIVE', '/pendaftaran/loket', 'IdCard', REG],
  ['svc.pendaftaran.igd', 'Loket IGD', 'PAGE', 'ACTIVE', '/pendaftaran/igd', 'Ambulance', REG],
  ['svc.pendaftaran.mandiri', 'Kiosk', 'PAGE', 'ACTIVE', '/pendaftaran/mandiri', 'MonitorSmartphone', REG],
  // fitur di dalam halaman Kiosk (tab Antrean) — tidak tampil di sidebar, hak diatur terpisah
  ['svc.pendaftaran.mandiri.antrean', 'Antrean (tab di Kiosk)', 'PAGE', 'ACTIVE', '/pendaftaran/mandiri?tab=antrean', 'Ticket', REG],
  ['svc.bed', 'Bed Management', 'GROUP', 'ACTIVE', null, 'Bed', RWM],
  ['svc.bed.dashboard', 'Command Center', 'PAGE', 'ACTIVE', '/bed', 'Gauge', RWM],
  ['svc.bed.denah', 'Denah Bed', 'PAGE', 'ACTIVE', '/bed/denah', 'Map', RWM],
  ['svc.bed.request', 'Permintaan Bed', 'PAGE', 'ACTIVE', '/bed/permintaan', 'ClipboardList', RWM],
  ['svc.bed.capacity', 'Kapasitas & SK (SIMKAR)', 'PAGE', 'ACTIVE', '/bed/kapasitas', 'Scale', RWM],
  // hak di dalam halaman Kapasitas: verifikasi fisik & klasifikasi bed (Kepala Ruang / tim inventarisasi)
  ['svc.bed.capacity.verify', 'Verifikasi Fisik & Klasifikasi Bed', 'PAGE', 'ACTIVE', '/bed/kapasitas', 'BadgeCheck', RWM],
  // hak di dalam halaman (tidak tampil di sidebar)
  ['svc.bed.request.allocate', 'Reservasi & Alokasi Bed', 'PAGE', 'ACTIVE', '/bed/permintaan', 'ShieldCheck', RWM],
  ['svc.bed.denah.ward', 'Konfirmasi Ruangan, Transfer & Pulang', 'PAGE', 'ACTIVE', '/bed/denah', 'Hospital', RWM],
  ['svc.bed.denah.ops', 'Cleaning & Maintenance (IPSRS)', 'PAGE', 'ACTIVE', '/bed/denah', 'Settings', RWM],
  ['svc.rekam_medis', 'Rekam Medis', 'GROUP', 'ACTIVE', null, 'FileHeart', PWL],
  ['svc.rekam_medis.layanan', 'Pilih Layanan', 'PAGE', 'ACTIVE', '/rme', 'PanelsTopLeft', PWL],
  ['svc.rekam_medis.worklist', 'Worklist Pasien', 'PAGE', 'ACTIVE', '/rme/worklist', 'Users', PWL],
  ['svc.rekam_medis.ucw', 'Unified Clinical Workspace', 'PAGE', 'HIDDEN', '/rme/ucw-lab', 'PanelsTopLeft', UCW],
  // hak di dalam halaman worklist (tidak tampil di sidebar)
  ['svc.rekam_medis.worklist.status', 'Ubah Status Pelayanan', 'PAGE', 'ACTIVE', '/rme/worklist', 'Activity', PWL],
  ['svc.rekam_medis.worklist.assign', 'Penugasan DPJP & PPA', 'PAGE', 'ACTIVE', '/rme/worklist', 'Stethoscope', PWL],
  ['svc.rekam_medis.worklist.breakglass', 'Emergency Break Glass', 'PAGE', 'ACTIVE', '/rme/worklist', 'ShieldCheck', PWL],
  ['svc.rekam_medis.review', 'Review Akses Darurat', 'PAGE', 'ACTIVE', '/rme/break-glass', 'ShieldCheck', PWL],
  // UCW: izin tersembunyi di bawah Worklist (halaman EHR /rme/ehr/[id])
  ['svc.rekam_medis.worklist.cost', 'Lihat Biaya Berjalan di Header Pasien (EHR)', 'PAGE', 'ACTIVE', '/rme/worklist', 'Receipt', BIL],
  ['svc.rekam_medis.worklist.cppt', 'Dokumentasi Klinis (TTV, CPPT, Diagnosa)', 'PAGE', 'ACTIVE', '/rme/worklist', 'NotebookPen', UCW],
  ['svc.rekam_medis.worklist.order', 'Order Resep & Penunjang', 'PAGE', 'ACTIVE', '/rme/worklist', 'ClipboardPlus', UCW],
  ['svc.rekam_medis.worklist.discharge', 'Penentuan Status Pasien & Verifikasi DPJP', 'PAGE', 'ACTIVE', '/rme/worklist', 'LogOut', UCW],
  ['svc.clinical_pathway', 'Clinical Pathway', 'PAGE', 'PLANNED', null, 'Route', CP],
  // MPP: orchestration layer rawat inap — membaca Bed Management, Worklist, EHR, Clinical Pathway (tanpa data ganda)
  ['svc.mpp', 'Manajemen Pelayanan Pasien', 'GROUP', 'ACTIVE', null, 'HeartHandshake', MPP],
  ['svc.mpp.dashboard', 'Dashboard MPP', 'PAGE', 'ACTIVE', '/mpp', 'Gauge', MPP],
  ['svc.mpp.census', 'Sensus & Kasus Rawat Inap', 'PAGE', 'ACTIVE', '/mpp/sensus', 'Users', MPP],
  ['svc.mpp.tasks', 'Alert & Tugas', 'PAGE', 'ACTIVE', '/mpp/tugas', 'BellRing', MPP],
  ['svc.mpp.cost', 'Biaya Riil Pasien (aktif & pulang)', 'PAGE', 'ACTIVE', '/mpp/biaya', 'Receipt', BIL],
  ['svc.mpp.report', 'Laporan MPP', 'PAGE', 'ACTIVE', '/mpp/laporan', 'ChartColumn', MPP],
  ['svc.mpp.config', 'Konfigurasi MPP', 'PAGE', 'ACTIVE', '/mpp/konfigurasi', 'SlidersHorizontal', MPP],
  // hak di dalam halaman kasus (tidak tampil di sidebar)
  ['svc.mpp.census.case', 'Kelola Kasus MPP (aktivasi, override, penutupan)', 'PAGE', 'ACTIVE', '/mpp/sensus', 'ShieldCheck', MPP],
  ['svc.mpp.census.claim', 'Claim Readiness (Casemix)', 'PAGE', 'ACTIVE', '/mpp/sensus', 'ListChecks', MPP],
  // Evaluasi SAK: audit mutu dokumentasi asuhan keperawatan lintas layanan (read-only terhadap RME)
  ['svc.mpp.sak', 'Evaluasi SAK', 'PAGE', 'ACTIVE', '/mpp/sak', 'ClipboardCheck', SAK],
  ['svc.mpp.sak.audit', 'Auditor SAK (sesi, sampling, validasi, finalisasi)', 'PAGE', 'ACTIVE', '/mpp/sak', 'ScanSearch', SAK],
  ['svc.mpp.sak.rtl', 'Temuan & Rencana Tindak Lanjut Unit', 'PAGE', 'ACTIVE', '/mpp/sak', 'ListTodo', SAK],
  ['svc.mpp.sak.instrument', 'Kelola Instrumen & Konfigurasi SAK', 'PAGE', 'ACTIVE', '/mpp/sak', 'Settings2', SAK],
  ['svc.mpp.sak.approve', 'Pengesahan Instrumen, Verifikasi RTL & Buka Kembali Hasil', 'PAGE', 'ACTIVE', '/mpp/sak', 'BadgeCheck', SAK],
  // UVS-EWS: TTV terpusat tetap di EHR (cws.vital_sign); modul ini = monitor unit, alert/eskalasi, analitik & rulebook berversi
  ['svc.consent', 'Persetujuan Pasien', 'GROUP', 'ACTIVE', null, 'FileSignature', DCMS],
  ['svc.consent.dashboard', 'Dashboard Persetujuan', 'PAGE', 'ACTIVE', '/persetujuan', 'FileSignature', DCMS],
  // hak di dalam halaman / EHR (tidak tampil di sidebar)
  ['svc.consent.dashboard.sign', 'Buat & Tandatangani Persetujuan (General/Inform/Privacy)', 'PAGE', 'ACTIVE', '/persetujuan', 'PenLine', DCMS],
  ['svc.consent.dashboard.special', 'Penjelasan & Persetujuan Tindakan (Special Consent)', 'PAGE', 'ACTIVE', '/persetujuan', 'Stethoscope', DCMS],
  ['svc.consent.dashboard.emergency', 'Pengecualian Gawat Darurat Consent', 'PAGE', 'ACTIVE', '/persetujuan', 'Ambulance', DCMS],
  ['svc.consent.dashboard.revoke', 'Pembatalan (Revoke) oleh Otoritas', 'PAGE', 'ACTIVE', '/persetujuan', 'ShieldCheck', DCMS],
  ['svc.consent.docs', 'Dokumen & Surat Pasien', 'PAGE', 'ACTIVE', '/persetujuan/dokumen', 'FileText', HDM],
  ['svc.consent.docs.create', 'Buat & Ajukan Surat Keterangan', 'PAGE', 'ACTIVE', '/persetujuan/dokumen', 'ClipboardPlus', HDM],
  ['svc.consent.docs.sign', 'Tandatangani & Terbitkan Surat', 'PAGE', 'ACTIVE', '/persetujuan/dokumen', 'PenLine', HDM],
  ['svc.consent.docs.revoke', 'Cabut / Terbit Ulang Surat', 'PAGE', 'ACTIVE', '/persetujuan/dokumen', 'ShieldCheck', HDM],
  ['svc.consent.review', 'Review & Audit Persetujuan', 'PAGE', 'ACTIVE', '/persetujuan/review', 'ShieldCheck', DCMS],
  ['svc.consent.template', 'Template & Consent Gate', 'PAGE', 'ACTIVE', '/persetujuan/template', 'ScrollText', DCMS],
  ['svc.ibs', 'Instalasi Bedah Sentral', 'GROUP', 'ACTIVE', null, 'Scissors', ORMS],
  ['svc.ibs.jadwal', 'Jadwal Operasi', 'PAGE', 'ACTIVE', '/operasi', 'CalendarClock', ORMS],
  // hak di dalam halaman Jadwal Operasi & tab Operasi di EHR (tidak tampil di sidebar)
  ['svc.ibs.jadwal.request', 'Buat Permintaan Operasi (dari RME)', 'PAGE', 'ACTIVE', '/operasi', 'ClipboardPlus', ORMS],
  ['svc.ibs.jadwal.manage', 'Verifikasi, Triase & Penjadwalan Operasi', 'PAGE', 'ACTIVE', '/operasi', 'ListChecks', ORMS],
  ['svc.ibs.jadwal.periop', 'Dokumentasi Perioperatif (Checklist WHO, Laporan, PACU)', 'PAGE', 'ACTIVE', '/operasi', 'Stethoscope', ORMS],
  ['svc.ibs.jadwal.override', 'Override Emergensi & Konflik Jadwal', 'PAGE', 'ACTIVE', '/operasi', 'ShieldCheck', ORMS],
  ['svc.ibs.jadwal.room', 'Master Kamar Operasi', 'PAGE', 'ACTIVE', '/operasi', 'Settings', ORMS],
  // PPI Integrated: surveilans HAIs dari data RME existing (TTV, lab, IBS, bed, resep) — PPI hanya menyimpan data domain surveilans
  // Discharge Planning & Discharge Summary (episode rawat inap) — kerja harian di EHR tab "Pemulangan"; halaman ini untuk monitoring & konfigurasi
  ['svc.pulang', 'Pemulangan Pasien', 'GROUP', 'ACTIVE', null, 'LogOut', DPS],
  ['svc.pulang.dashboard', 'Dashboard Pemulangan', 'PAGE', 'ACTIVE', '/pemulangan', 'Gauge', DPS],
  ['svc.pulang.config', 'Konfigurasi Pemulangan', 'PAGE', 'ACTIVE', '/pemulangan/konfigurasi', 'SlidersHorizontal', DPS],
  // hak di dalam EHR (tidak tampil di sidebar)
  ['svc.pulang.dashboard.plan', 'Discharge Planning di EHR (skrining, asesmen, care plan, edukasi, kesiapan)', 'PAGE', 'ACTIVE', '/pemulangan', 'ClipboardCheck', DPS],
  ['svc.pulang.dashboard.summary', 'Resume Pulang — penyusunan & pengesahan DPJP', 'PAGE', 'ACTIVE', '/pemulangan', 'FileSignature', DPS],
  ['svc.ppi', 'Surveilans PPI', 'GROUP', 'ACTIVE', null, 'ShieldPlus', PPI],
  ['svc.ppi.dashboard', 'Dashboard PPI', 'PAGE', 'ACTIVE', '/ppi', 'Gauge', PPI],
  ['svc.ppi.patients', 'Pasien dalam Surveilans', 'PAGE', 'ACTIVE', '/ppi/pasien', 'Users', PPI],
  ['svc.ppi.validation', 'Validasi Kasus HAIs', 'PAGE', 'ACTIVE', '/ppi/validasi', 'ScanSearch', PPI],
  ['svc.ppi.action', 'Investigasi & Tindak Lanjut', 'PAGE', 'ACTIVE', '/ppi/tindak-lanjut', 'ListTodo', PPI],
  ['svc.ppi.program', 'Audit Program PPI', 'PAGE', 'ACTIVE', '/ppi/audit', 'Hand', PPI],
  ['svc.ppi.report', 'Rekapitulasi & Laporan PMKP', 'PAGE', 'ACTIVE', '/ppi/laporan', 'ChartColumn', PPI],
  ['svc.ppi.config', 'Konfigurasi PPI', 'PAGE', 'ACTIVE', '/ppi/konfigurasi', 'SlidersHorizontal', PPI],
  // hak di dalam halaman / EHR (tidak tampil di sidebar)
  ['svc.ppi.patients.monitor', 'Pengkajian & Monitoring PPI di EHR', 'PAGE', 'ACTIVE', '/ppi/pasien', 'ClipboardCheck', PPI],
  ['svc.ppi.validation.decide', 'Penetapan Kasus HAIs (IPCN / Ketua PPI)', 'PAGE', 'ACTIVE', '/ppi/validasi', 'BadgeCheck', PPI],
  ['svc.ppi.report.lock', 'Kunci & Revisi Periode Laporan', 'PAGE', 'ACTIVE', '/ppi/laporan', 'Lock', PPI],
  // v0.91.0: Observasi Intensif & Alat Bantu Napas — kerja harian di EHR tab "Observasi Intensif"; halaman ini monitor lintas unit & rekap klaim
  ['svc.icu', 'Pelayanan Intensif', 'GROUP', 'ACTIVE', null, 'HeartPulse', ICU],
  ['svc.icu.monitor', 'Monitor Pasien Intensif', 'PAGE', 'ACTIVE', '/intensif', 'Activity', ICU],
  ['svc.icu.claim', 'Rekap Klaim ICU & Ventilator', 'PAGE', 'ACTIVE', '/intensif/klaim', 'Receipt', ICU],
  // hak di dalam EHR (tidak tampil di sidebar)
  ['svc.icu.monitor.chart', 'Observasi Intensif di EHR (alat napas, TTV, obat, balance cairan)', 'PAGE', 'ACTIVE', '/intensif', 'NotebookPen', ICU],
  ['svc.icu.monitor.validate', 'Validasi & TTD Dokter Alat Bantu Napas (QR)', 'PAGE', 'ACTIVE', '/intensif', 'BadgeCheck', ICU],
  // v0.103.0: Sertifikat Kematian & engine penyebab dasar kematian (UCoD) — penyusunan di EHR (tab Sertifikat Kematian) atau halaman ini; hak di dalam halaman tidak tampil di sidebar
  ['svc.kematian', 'Sertifikat Kematian', 'GROUP', 'ACTIVE', null, 'FileSignature', KEM],
  ['svc.kematian.daftar', 'Daftar Kematian & Sertifikat', 'PAGE', 'ACTIVE', '/kematian', 'ScrollText', KEM],
  ['svc.kematian.daftar.issue', 'Penerbitan & Pembatalan Sertifikat (dokter penanda tangan)', 'PAGE', 'ACTIVE', '/kematian', 'BadgeCheck', KEM],
  ['svc.kematian.daftar.coder', 'Koder: Verifikasi & Override Penyebab Dasar (UCoD)', 'PAGE', 'ACTIVE', '/kematian?tab=koder', 'ScanSearch', KEM],
  ['svc.kematian.daftar.rules', 'Master Aturan Engine UCoD & Simulator', 'PAGE', 'ACTIVE', '/kematian?tab=aturan', 'Settings', KEM],
  ['svc.ews', 'Early Warning System', 'GROUP', 'ACTIVE', null, 'Activity', EWS],
  ['svc.ews.monitor', 'Monitor EWS & Alert', 'PAGE', 'ACTIVE', '/ews', 'HeartPulse', EWS],
  ['svc.ews.analytics', 'Analitik EWS', 'PAGE', 'ACTIVE', '/ews/analitik', 'ChartLine', EWS],
  ['svc.ews.config', 'Rulebook & Eskalasi EWS', 'PAGE', 'ACTIVE', '/ews/konfigurasi', 'SlidersHorizontal', EWS],
  ['svc.resep', 'Resep & Farmasi', 'PAGE', 'PLANNED', null, 'Pill', null],
  ['svc.resep.telaah', 'TRES · Telaah & Validasi Resep (Apoteker)', 'PAGE', 'ACTIVE', '/farmasi', 'BadgeCheck', null],
  ['svc.resep.racik', 'TRES · Racik / Penyiapan Obat (Asisten Apoteker)', 'PAGE', 'ACTIVE', '/farmasi', 'FlaskConical', null],
  ['svc.resep.etiket', 'TRES · Cetak Etiket (Printer Thermal)', 'PAGE', 'ACTIVE', '/farmasi', 'ScanLine', null],
  ['svc.resep.serah', 'TRES · Penyerahan Obat & PIO (Apoteker)', 'PAGE', 'ACTIVE', '/farmasi', 'HandHeart', null],
  // v0.106.0: SIM-Farmasi — hak di dalam halaman Farmasi (tab Persediaan, Penerimaan, Distribusi, Pengadaan, Formularium, Mutu); tidak tampil di sidebar
  ['svc.resep.stok', 'SIM-Farmasi · Persediaan, Kartu Stok & Opname', 'PAGE', 'ACTIVE', '/farmasi?tab=stok', 'Boxes', SIMF],
  ['svc.resep.gudang', 'SIM-Farmasi · Penerimaan Barang & Distribusi Gudang → Depo', 'PAGE', 'ACTIVE', '/farmasi?tab=terima', 'PackageCheck', SIMF],
  ['svc.resep.pengadaan', 'SIM-Farmasi · Pengadaan: PR, PO & Skor Pemasok', 'PAGE', 'ACTIVE', '/farmasi?tab=pengadaan', 'ShoppingCart', SIMF],
  ['svc.resep.pengadaan.approve', 'SIM-Farmasi · Persetujuan PR/PO (Kepala Instalasi)', 'PAGE', 'ACTIVE', '/farmasi?tab=pengadaan', 'Stamp', SIMF],
  ['svc.resep.kft', 'SIM-Farmasi · Formularium: Lihat Usulan & Keputusan KFT', 'PAGE', 'ACTIVE', '/farmasi?tab=formularium', 'BookMarked', SIMF],
  ['svc.resep.kft.propose', 'SIM-Farmasi · Formularium: Ajukan Usulan Obat (KSM/Dokter)', 'PAGE', 'ACTIVE', '/farmasi?tab=formularium', 'FilePlus', SIMF],
  ['svc.resep.kft.decide', 'SIM-Farmasi · Formularium: Keputusan KFT & Tanda Tangan Elektronik', 'PAGE', 'ACTIVE', '/farmasi?tab=formularium', 'PenLine', SIMF],
  ['svc.resep.mutu', 'SIM-Farmasi · Recall, Karantina, Audit Berantai & Dasbor Mutu', 'PAGE', 'ACTIVE', '/farmasi?tab=mutu', 'ShieldCheck', SIMF],
  ['svc.resep.config', 'SIM-Farmasi · Pengaturan Mode Stok, Depo & Ambang', 'PAGE', 'ACTIVE', '/farmasi?tab=mutu&sub=atur', 'Settings', SIMF],
  ['svc.resep.bcma', 'SIM-Farmasi · BCMA: Pindai Gelang & Etiket di Sisi Tempat Tidur (Perawat)', 'PAGE', 'ACTIVE', '/rme/worklist', 'ScanBarcode', SIMF],
  // Penunjang Medis: satu worklist per instalasi (Blueprint UCW — Service-Based Worklist)
  ['svc.penunjang_medis', 'Penunjang Medis', 'GROUP', 'ACTIVE', null, 'Microscope', UCW],
  ['svc.penunjang_medis.lab_pk', 'Laboratorium Patologi Klinik', 'PAGE', 'ACTIVE', '/penunjang?dept=LAB_PK', 'TestTube', UCW],
  ['svc.penunjang_medis.lab_pa', 'Patologi Anatomi', 'PAGE', 'ACTIVE', '/penunjang?dept=LAB_PA', 'Microscope', UCW],
  ['svc.penunjang_medis.mikro', 'Mikrobiologi', 'PAGE', 'ACTIVE', '/penunjang?dept=MIKRO', 'Bug', UCW],
  ['svc.penunjang_medis.rad', 'Radiologi', 'PAGE', 'ACTIVE', '/penunjang?dept=RAD', 'ScanLine', UCW],
  // v0.93.0: RIS Radiologi — hak di dalam halaman Radiologi (tab Jadwal & Antrian, Modalitas & Slot); tidak tampil di sidebar
  ['svc.penunjang_medis.rad.master', 'Radiologi: Master Modalitas, Slot & Protokol', 'PAGE', 'ACTIVE', '/penunjang?dept=RAD&tab=master', 'Settings', RIS],
  ['svc.penunjang_medis.rad.override', 'Radiologi: Override Skrining Keselamatan (Radiolog)', 'PAGE', 'ACTIVE', '/penunjang?dept=RAD', 'ShieldCheck', RIS],
  ['svc.penunjang_medis.endo', 'Endoskopi', 'PAGE', 'ACTIVE', '/penunjang?dept=ENDO', 'ScanSearch', UCW],
  ['svc.penunjang_medis.hd', 'Hemodialisis', 'PAGE', 'ACTIVE', '/penunjang?dept=HD', 'Droplets', UCW],
  ['svc.penunjang_medis.kardio', 'Kardiologi (EKG & Echo)', 'PAGE', 'ACTIVE', '/penunjang?dept=KARDIO', 'HeartPulse', UCW],
  ['svc.penunjang_medis.lain', 'Penunjang Lain', 'PAGE', 'ACTIVE', '/penunjang?dept=LAIN', 'Activity', UCW],
  ['svc.penunjang_medis.darah', 'Bank Darah (Pelayanan Darah)', 'PAGE', 'ACTIVE', '/penunjang/darah', 'Droplet', 'Permenkes 91/2015 Standar Pelayanan Transfusi Darah'],
  ['svc.penunjang_medis.gizi', 'Instalasi Gizi (Order Diet)', 'PAGE', 'ACTIVE', '/penunjang/gizi', 'Utensils', 'Permenkes 78/2013 Pedoman Pelayanan Gizi RS'],
  // v0.105.0: Kasir / Billing menjadi grup — Biaya Pasien (akumulasi & entri biaya berjalan, sumber tunggal; MPP & header EHR hanya membaca)
  ['svc.kasir', 'Kasir / Billing', 'GROUP', 'ACTIVE', null, 'Wallet', BIL],
  ['svc.kasir.biaya', 'Biaya Pasien (Rincian & Entri)', 'PAGE', 'ACTIVE', '/kasir', 'Receipt', BIL],
  // v0.92.0: Laporan & Statistik modular per kelompok pengguna (satu halaman /laporan, tab per kelompok; hak akses terpisah)
  ['svc.laporan', 'Laporan & Statistik', 'GROUP', 'ACTIVE', null, 'ChartColumn', RPT],
  ['svc.laporan.rm', 'Rekam Medis & Pelaporan Eksternal', 'PAGE', 'ACTIVE', '/laporan?g=rm', 'FileStack', RPT],
  ['svc.laporan.ppa', 'Laporan PPA (Klinis)', 'PAGE', 'ACTIVE', '/laporan?g=ppa', 'Stethoscope', RPT],
  ['svc.laporan.mgmt', 'Manajemen & Mutu (INM)', 'PAGE', 'ACTIVE', '/laporan?g=mgmt', 'Gauge', RPT],
  ['svc.laporan.lock', 'Kunci Periode Laporan (aksi)', 'PAGE', 'ACTIVE', '/laporan?g=rm', 'Lock', RPT],

  ['master', 'Master', 'SECTION', 'ACTIVE', null, null, null],

  ['master.cts', 'Clinical Terminology', 'GROUP', 'ACTIVE', null, 'BookOpenText', CTS],
  ['master.cts.dashboard', 'Dashboard CTS', 'PAGE', 'PLANNED', null, 'Gauge', CTS],
  ['master.cts.search', 'Terminologi', 'PAGE', 'PLANNED', null, 'LibraryBig', CTS],
  // v0.26: Sistem & Versi dan Import & Rilis menjadi tab di halaman Terminologi (hak akses tetap terpisah)
  ['master.cts.search.systems', 'Sistem & Versi (tab di Terminologi)', 'PAGE', 'ACTIVE', '/cts/search?tab=sistem', 'Library', CTS],
  ['master.cts.search.imports', 'Import & Rilis (tab di Terminologi)', 'PAGE', 'ACTIVE', '/cts/search?tab=import', 'Upload', CTS],
  ['master.cts.snomed', 'SNOMED CT', 'PAGE', 'PLANNED', null, 'Network', CTS],
  ['master.cts.icd10', 'ICD & Diagnosa Klinis', 'PAGE', 'ACTIVE', '/cts/icd', 'ListTree', CTS],
  // v0.27: ICD-9-CM dan Diagnosa Klinis menjadi tab di halaman ICD & Diagnosa Klinis (hak akses tetap terpisah)
  ['master.cts.icd10.icd9cm', 'ICD-9-CM (tab di ICD & Diagnosa Klinis)', 'PAGE', 'ACTIVE', '/cts/icd?tab=icd9', 'ListTree', CTS],
  ['master.cts.icd10.clinical_dx', 'Diagnosa Klinis (tab di ICD & Diagnosa Klinis)', 'PAGE', 'ACTIVE', '/cts/icd?tab=diagnosa', 'Stethoscope', null],
  ['master.cts.loinc', 'LOINC', 'PAGE', 'PLANNED', null, 'TestTube', CTS],
  ['master.cts.ucum', 'UCUM (Satuan)', 'PAGE', 'PLANNED', null, 'Ruler', CTS],
  ['master.cts.kptl', 'KPTL', 'PAGE', 'ACTIVE', '/cts/kptl', 'ListChecks', CTS],
  ['master.cts.mapping', 'Mapping Workbench', 'PAGE', 'PLANNED', null, 'GitCompareArrows', CTS],
  ['master.cts.valueset', 'ValueSet', 'PAGE', 'PLANNED', null, 'Boxes', CTS],
  ['master.cts.audit', 'Audit & Monitoring CTS', 'PAGE', 'PLANNED', null, 'Activity', CTS],

  ['master.nursing', 'Asuhan Keperawatan', 'GROUP', 'ACTIVE', null, 'HeartPulse', NCM],
  ['master.nursing.terms', 'Master Keperawatan', 'PAGE', 'ACTIVE', '/nursing', 'BookMarked', NCM],
  ['master.nursing.mapping', 'Clinical Mapping', 'PAGE', 'ACTIVE', '/nursing/mapping', 'GitCompareArrows', NCM],
  ['master.nursing.review', 'Review & Persetujuan', 'PAGE', 'ACTIVE', '/nursing/review', 'ListChecks', NCM],
  // hak di dalam halaman Review (tidak tampil di sidebar): menyetujui & menerbitkan
  ['master.nursing.review.approve', 'Menyetujui (Approver)', 'PAGE', 'ACTIVE', '/nursing/review', 'ShieldCheck', NCM],
  ['master.nursing.review.publish', 'Menerbitkan / Deprecate', 'PAGE', 'ACTIVE', '/nursing/review', 'Upload', NCM],
  ['master.nursing.audit', 'Audit Master Keperawatan', 'PAGE', 'ACTIVE', '/nursing/audit', 'ScrollText', NCM],
  ['master.nursing.cts', 'CTS Builder (Template Asuhan)', 'PAGE', 'ACTIVE', '/nursing/cts', 'Layers', NCM],
  ['master.pharmacy', 'Pharmacy & Medical Device', 'GROUP', 'ACTIVE', null, 'Pill', CTS],
  ['master.pharmacy.kfa', 'Katalog KFA', 'PAGE', 'PLANNED', null, 'BookMarked', CTS],
  ['master.pharmacy.atc', 'Klasifikasi ATC', 'PAGE', 'PLANNED', null, 'ListTree', CTS],
  ['master.pharmacy.obat', 'Katalog Obat Lokal / Formularium', 'PAGE', 'PLANNED', null, 'Tablets', CTS],
  ['master.pharmacy.alkes', 'Alat Kesehatan (KFA Alkes)', 'PAGE', 'ACTIVE', '/master/alkes', 'Stethoscope', CTS],

  ['master.services', 'Healthcare Services', 'GROUP', 'ACTIVE', null, 'Hospital', CTS],
  ['master.services.units', 'Unit / Instalasi', 'PAGE', 'ACTIVE', '/master/units', 'Building2', PPDS],
  ['master.services.penunjang', 'Katalog Pemeriksaan Penunjang', 'PAGE', 'ACTIVE', '/master/penunjang', 'FlaskConical', UCW],
  ['master.services.layanan', 'Layanan', 'PAGE', 'ACTIVE', '/master/layanan', 'HeartPulse', HCS],
  ['master.services.tindakan', 'Tindakan', 'PAGE', 'ACTIVE', '/master/tindakan', 'Syringe', HCS],
  ['master.services.tarif', 'Tarif', 'PAGE', 'ACTIVE', '/master/tarif', 'Receipt', HCS],
  // hak di dalam halaman Tarif (tidak tampil di sidebar): mengesahkan/memberlakukan daftar tarif sesuai SK
  ['master.services.tarif.approve', 'Pengesahan Daftar Tarif', 'PAGE', 'ACTIVE', '/master/tarif', 'BadgeCheck', HCS],

  ['master.mdi', 'Master Data Integration', 'GROUP', 'ACTIVE', null, 'Waypoints', CTS],
  ['master.mdi.mpi', 'MPI (Identitas Pasien)', 'PAGE', 'ACTIVE', '/master/mpi', 'IdCard', REG],
  // v0.33: Rekonsiliasi & Merge menjadi tab di MPI; Wilayah menjadi tab di MSI & Wilayah (hak akses tetap terpisah)
  ['master.mdi.mpi.merge', 'Rekonsiliasi & Merge (tab di MPI)', 'PAGE', 'ACTIVE', '/master/mpi?tab=rekonsiliasi', 'GitMerge', REG],
  ['master.mdi.msi', 'MSI & Wilayah', 'PAGE', 'ACTIVE', '/master/faskes', 'Hospital', CTS],
  ['master.mdi.practitioner', 'Tenaga Kesehatan (Practitioner)', 'PAGE', 'ACTIVE', '/master/nakes', 'UserRound', CTS],
  ['master.mdi.organization', 'Organisasi (SATUSEHAT)', 'PAGE', 'ACTIVE', '/master/organisasi', 'Network', CTS],
  ['master.mdi.location', 'Lokasi & Ruangan', 'PAGE', 'ACTIVE', '/master/lokasi', 'MapPin', RWM],
  ['master.mdi.msi.wilayah', 'Wilayah (tab di MSI & Wilayah)', 'PAGE', 'ACTIVE', '/master/faskes?tab=wilayah', 'Map', CTS],
  ['master.mdi.satusehat', 'Konektor SATUSEHAT / FHIR', 'PAGE', 'ACTIVE', '/master/satusehat', 'Cable', REG],

  ['master.iam', 'Manajemen User', 'GROUP', 'ACTIVE', null, 'Users', LOGIN],
  ['master.iam.users', 'Pengguna', 'PAGE', 'ACTIVE', '/users', 'Users', LOGIN],
  ['master.iam.roles', 'Golongan / Role', 'PAGE', 'ACTIVE', '/groups', 'Layers', LOGIN],
  ['master.iam.access', 'Hak Akses Menu', 'PAGE', 'ACTIVE', '/master/access', 'ShieldCheck', LOGIN],
  ['master.iam.policies', 'Kebijakan ABAC', 'PAGE', 'ACTIVE', '/master/policies', 'SlidersHorizontal', PPDS],
  ['master.iam.menus', 'Manajemen Menu', 'PAGE', 'ACTIVE', '/master/menus', 'PanelsTopLeft', null],
  ['master.iam.ppds', 'Akses PPDS', 'PAGE', 'ACTIVE', '/ppds', 'GraduationCap', PPDS],
  ['master.iam.recovery', 'Pemulihan Akun', 'PAGE', 'ACTIVE', '/recovery', 'LifeBuoy', REC],
  ['master.iam.audit', 'Audit Login', 'PAGE', 'ACTIVE', '/log', 'ScrollText', LOGIN],

  ['account', 'Akun', 'SECTION', 'ACTIVE', null, null, null],
  ['account.security', 'Keamanan Saya', 'PAGE', 'ACTIVE', '/security', 'ShieldCheck', LOGIN],

  // Panduan, FAQ & Chat dibuka dari ikon di header (bukan menu sidebar); halaman terbuka untuk semua user yang login
  ['master.help', 'Konten Bantuan', 'GROUP', 'ACTIVE', null, 'LifeBuoy', null],
  ['master.help.articles', 'Kelola Panduan & FAQ', 'PAGE', 'ACTIVE', '/master/help', 'FileText', null],
  ['master.help.helpdesk', 'Antrian Helpdesk', 'PAGE', 'ACTIVE', '/chat?tab=helpdesk', 'Headset', null],
  ['master.help.releases', 'Catatan Rilis', 'PAGE', 'ACTIVE', '/help/releases', 'Sparkles', null],
];
// Menu yang selalu boleh diakses setiap user yang login (tidak diatur hak aksesnya)
export const PUBLIC_MENUS = ['home', 'account.security'];

// Pemetaan hak lama (golongan.permissions) -> kode menu, dipakai sekali saat migrasi
export const LEGACY = {
  pendaftaran: ['svc.pendaftaran.loket', 'svc.pendaftaran.igd', 'svc.pendaftaran.mandiri', 'svc.pendaftaran.mandiri.antrean'], rekam_medis: ['svc.rekam_medis.layanan', 'svc.rekam_medis.worklist', 'svc.rekam_medis.ucw', 'svc.rekam_medis.worklist.status', 'svc.rekam_medis.worklist.assign', 'svc.rekam_medis.worklist.breakglass'], resep: ['svc.resep'], lab: ['svc.penunjang_medis.lab_pk', 'svc.penunjang_medis.lab_pa', 'svc.penunjang_medis.mikro'],
  radiologi: ['svc.penunjang_medis.rad'], kasir: ['svc.kasir'], laporan: ['svc.laporan'],
  master_user: ['master.iam.users', 'master.iam.roles', 'master.iam.access', 'master.iam.policies', 'master.iam.menus', 'master.iam.recovery', 'master.iam.audit', 'master.services.units'],
  akses_ppds: ['master.iam.ppds'],
};

/* Role tata kelola CTS (dokumen CTS bab 8). Hak: [kode/prefix, 'R' | 'RW'] — prefix diakhiri '*'. */
export const CTS_ROLES = [
  ['TERM_ADMIN', 'Terminology Administrator', 'Import rilis, pengelolaan versi, dan konfigurasi domain terminologi',
    [['master.cts.*', 'RW'], ['master.pharmacy.*', 'RW'], ['master.mdi.*', 'R']]],
  ['TERM_CODER', 'Terminologist / Coder', 'Review istilah, klasifikasi, dan mapping',
    [['master.cts.*', 'R'], ['master.cts.mapping', 'RW'], ['master.cts.valueset', 'RW'], ['master.pharmacy.*', 'R']]],
  ['CLIN_REVIEWER', 'Clinical Reviewer', 'Validasi makna klinis dan persetujuan perubahan terminologi',
    [['master.cts.*', 'R'], ['master.cts.mapping', 'RW'], ['master.pharmacy.*', 'R']]],
  ['INTEG_DEV', 'Integration Developer', 'Adapter, API, dan pemetaan teknis tanpa mengubah makna klinis',
    [['master.cts.*', 'R'], ['master.mdi.*', 'RW']]],
  ['AUDITOR', 'Auditor', 'Akses baca riwayat dan bukti perubahan',
    [['master.cts.*', 'R'], ['master.pharmacy.*', 'R'], ['master.services.*', 'R'], ['master.mdi.*', 'R'], ['master.iam.audit', 'R'], ['master.iam.roles', 'R'], ['master.iam.access', 'R'], ['master.iam.policies', 'R']]],
  // Tata kelola Nursing Care Management (blueprint bab 11): author ≠ reviewer ≠ approver
  ['NURS_TERM', 'Pengelola Terminologi Keperawatan', 'Menyusun entri SDKI/SLKI/SIKI & mapping sesuai sumber resmi',
    [['master.nursing.terms', 'RW'], ['master.nursing.mapping', 'RW'], ['master.nursing.cts', 'RW'], ['master.nursing.review', 'R'], ['master.nursing.audit', 'R']]],
  ['NURS_REVIEWER', 'Reviewer Klinis Keperawatan', 'Menilai akurasi terminologi & relevansi mapping; mengembalikan untuk revisi',
    [['master.nursing.terms', 'R'], ['master.nursing.mapping', 'R'], ['master.nursing.cts', 'R'], ['master.nursing.review', 'RW']]],
  ['NURS_APPROVER', 'Komite Keperawatan (Approver)', 'Menyetujui standar & mapping sesuai mandat internal',
    [['master.nursing.terms', 'R'], ['master.nursing.mapping', 'R'], ['master.nursing.cts', 'R'], ['master.nursing.review', 'RW'], ['master.nursing.review.approve', 'RW'], ['master.nursing.audit', 'R']]],
  // Room & Ward Management (blueprint bab 12): akses IPSRS tanpa detail klinis
  ['IPSRS', 'Petugas IPSRS / Housekeeping', 'Cleaning, maintenance, dan penutupan bed tanpa akses detail klinis pasien',
    [['svc.bed.dashboard', 'R'], ['svc.bed.denah', 'R'], ['svc.bed.denah.ops', 'RW']]],
  // MPP / Case Manager (blueprint MPP bab 4 & 12): kelola case, koordinasi; tidak mengambil keputusan klinis DPJP
  ['MPP', 'Manajer Pelayanan Pasien (Case Manager)', 'Skrining, asesmen, koordinasi, hambatan, discharge planning & claim readiness rawat inap',
    [['svc.mpp.dashboard', 'RW'], ['svc.mpp.census', 'RW'], ['svc.mpp.census.case', 'RW'], ['svc.mpp.census.claim', 'RW'], ['svc.mpp.tasks', 'RW'], ['svc.mpp.report', 'RW'], ['svc.mpp.config', 'R'],
     ['svc.rekam_medis.worklist', 'R'], ['svc.clinical_pathway', 'R'], ['svc.bed.dashboard', 'R'], ['svc.bed.denah', 'R']]],
  // Evaluasi SAK (blueprint bab 4): auditor, kepala unit, admin & approver instrumen
  ['SAK_AUDITOR', 'Auditor SAK', 'Membuat sesi evaluasi, sampling, memeriksa bukti RME, validasi/koreksi hasil, dan finalisasi',
    [['svc.mpp.sak', 'RW'], ['svc.mpp.sak.audit', 'RW'], ['svc.mpp.sak.rtl', 'R'], ['svc.rekam_medis.worklist', 'R']]],
  ['KARU', 'Kepala Unit / Kepala Ruangan', 'Melihat hasil unit, menanggapi temuan, menetapkan PIC dan RTL Evaluasi SAK',
    [['svc.mpp.sak', 'R'], ['svc.mpp.sak.rtl', 'RW'], ['svc.rekam_medis.worklist', 'R']]],
  ['SAK_ADMIN', 'Admin Instrumen SAK', 'Menyusun draft instrumen, indikator, aturan, unit & parameter sampling; mengajukan pengesahan',
    [['svc.mpp.sak', 'R'], ['svc.mpp.sak.instrument', 'RW']]],
  // PPI Integrated (blueprint bab 6 & 15): IPCN memvalidasi; IPCLN memonitor unit; admin TI tidak memvalidasi kasus (segregation of duties)
  ['IPCN', 'IPCN (Infection Prevention & Control Nurse)', 'Surveilans aktif lintas unit, validasi kandidat HAIs, investigasi, audit program & laporan PPI',
    [['svc.ppi.*', 'RW'], ['svc.ppi.config', 'R'], ['svc.ppi.report.lock', 'R'], ['svc.rekam_medis.worklist', 'R']]],
  ['IPCLN', 'IPCLN (Link Nurse Unit)', 'Monitoring bundle & surveilans di unit, audit kebersihan tangan/APD, tindak lanjut unit',
    [['svc.ppi.dashboard', 'R'], ['svc.ppi.patients', 'R'], ['svc.ppi.patients.monitor', 'RW'], ['svc.ppi.program', 'RW'], ['svc.ppi.action', 'RW'], ['svc.ppi.report', 'R'], ['svc.rekam_medis.worklist', 'R']]],
  ['KOMITE_PPI', 'Ketua / Komite PPI', 'Menetapkan kasus, mengesahkan definisi, form, aturan & indikator, mengunci periode laporan',
    [['svc.ppi.*', 'RW']]],
  // Master Healthcare Services (v0.83): penyusun tarif ≠ pengesah (segregation of duties, STARKES bab TKRS)
  ['TIM_TARIF', 'Tim Tarif / Keuangan', 'Menyusun master layanan & tindakan, menghitung dan mengusulkan daftar tarif (draf)',
    [['master.services.layanan', 'RW'], ['master.services.tindakan', 'RW'], ['master.services.tarif', 'RW'], ['master.cts.icd10.icd9cm', 'R'], ['master.cts.kptl', 'R']]],
  ['PENGESAH_TARIF', 'Pengesah Tarif (Direksi)', 'Meninjau dan memberlakukan daftar tarif sesuai SK Direktur / Peraturan Kepala Daerah',
    [['master.services.layanan', 'R'], ['master.services.tindakan', 'R'], ['master.services.tarif', 'R'], ['master.services.tarif.approve', 'RW']]],
  ['TERM_VIEWER', 'Viewer Terminologi', 'Pencarian dan penggunaan terminologi yang telah dipublikasikan',
    [['master.cts.search', 'R'], ['master.cts.dashboard', 'R']]],
];

/* Contoh kebijakan ABAC (membatasi hak RBAC). Yang berisiko mengunci admin dibuat nonaktif. */
export const POLICIES = [
  ['PPDS hanya baca di menu Master', 'Peserta PPDS tidak boleh mengubah data master (least privilege, kajian PPDS).',
    'master', 'write', [{ attr: 'user.user_type', op: 'eq', value: 'PPDS' }], true],
  ['Ubah hak akses wajib login passkey', 'Step-up: perubahan hak akses/kebijakan hanya dari sesi yang login dengan biometrik (blueprint login VIII).',
    'master.iam.access', 'write', [{ attr: 'session.method', op: 'neq', value: 'PASSKEY' }], false],
  ['Manajemen user hanya jam kerja', 'Contoh pembatasan waktu: perubahan data user di luar pukul 07.00–16.59 WIB ditolak.',
    'master.iam', 'write', [{ attr: 'env.hour', op: 'not_between', value: '7-16' }], false],
  ['Laboratorium hanya untuk unit Lab', 'Contoh pembatasan unit: menu Laboratorium hanya untuk user yang ditempatkan di unit LAB.',
    'svc.penunjang_medis.lab_pk', 'all', [{ attr: 'user.units', op: 'not_contains', value: 'LAB' }], false],
];

/* Sistem terminologi CTS. URI kanonis mengikuti FHIR/HL7 & SATUSEHAT.
   uri_status PERLU_VERIFIKASI = cocokkan dengan dokumentasi SATUSEHAT terbaru sebelum dipakai untuk integrasi. */
export const CTS_SYSTEMS = [
  ['SNOMED', 'SNOMED CT', 'http://snomed.info/sct', 'TERVERIFIKASI', 'SNOMED International', 'Wajib lisensi Affiliate/Member (MLDS)', 'Klinis', 'master.cts.snomed', 'Terminologi klinis: temuan, kondisi, prosedur, konsep klinis (format RF2).'],
  ['ICD10', 'ICD-10', 'http://hl7.org/fhir/sid/icd-10', 'TERVERIFIKASI', 'World Health Organization', 'Hak cipta WHO; edisi nasional mengikuti ketetapan Kemenkes', 'Diagnosis', 'master.cts.icd10', 'Klasifikasi penyakit dan kondisi kesehatan.'],
  ['ICD9CM', 'ICD-9-CM (Prosedur)', 'http://hl7.org/fhir/sid/icd-9-cm', 'TERVERIFIKASI', 'NCHS/CMS', 'Domain publik (CMS); versi mengikuti ketetapan nasional', 'Prosedur', 'master.cts.icd10.icd9cm', 'Klasifikasi prosedur/tindakan (volume 3).'],
  ['LOINC', 'LOINC', 'http://loinc.org', 'TERVERIFIKASI', 'Regenstrief Institute', 'Lisensi LOINC (gratis, wajib akun & persetujuan)', 'Laboratorium & observasi', 'master.cts.loinc', 'Identifikasi pemeriksaan, observasi, dan panel (6 sumbu).'],
  ['UCUM', 'UCUM', 'http://unitsofmeasure.org', 'TERVERIFIKASI', 'Regenstrief Institute / NLM ucum-lhc', 'UCUM Terms of Use', 'Satuan', 'master.cts.ucum', 'Representasi satuan pengukuran terstandar.'],
  ['KPTL', 'KPTL', 'http://terminology.kemkes.go.id/CodeSystem/kptl', 'PERLU_VERIFIKASI', 'Kementerian Kesehatan RI', 'Sesuai ketentuan Kemenkes', 'Pembiayaan/tindakan', 'master.cts.kptl', 'Terminologi tindakan dalam konteks nasional.'],
  ['KFA', 'Kamus Farmasi & Alkes (KFA)', 'http://sys-ids.kemkes.go.id/kfa', 'PERLU_VERIFIKASI', 'Kementerian Kesehatan RI', 'Akses melalui SATUSEHAT', 'Farmasi & alkes', 'master.pharmacy.kfa', 'Referensi produk farmasi dan alat kesehatan nasional.'],
  ['ATC', 'ATC', 'http://www.whocc.no/atc', 'TERVERIFIKASI', 'WHO Collaborating Centre for Drug Statistics', 'Hak cipta WHOCC', 'Farmasi', 'master.pharmacy.atc', 'Klasifikasi obat Anatomical Therapeutic Chemical.'],
];
export const CTS_PATHS = [
  ['master.cts.dashboard', '/cts'], ['master.cts.search', '/cts/search'],
  ['master.cts.mapping', '/cts/mapping'], ['master.cts.valueset', '/cts/valuesets'],
  ['master.cts.audit', '/cts/audit'],
  ['master.cts.snomed', '/cts/snomed'], ['master.cts.icd10', '/cts/icd'],
  ['master.cts.loinc', '/cts/loinc'], ['master.cts.ucum', '/cts/ucum'], ['master.cts.kptl', '/cts/kptl'],
  ['master.pharmacy.kfa', '/cts/kfa'], ['master.pharmacy.atc', '/cts/atc'],
];

/* Golongan profesi standar yang dikenali fitur klinis (worklist DPJP, order, nakes SATUSEHAT, hak awal).
   Dibuat otomatis bila belum ada, hak menu disalin dari golongan dasar. [kode, nama, deskripsi, kode dasar] */
export const STANDARD_GROUPS = [
  ['DOKTER_SP', 'Dokter Spesialis', 'Dokter spesialis (DPJP)', 'DOKTER'],
  ['DOKTER_SP_RAD', 'Dokter Spesialis Radiologi', 'Dokter spesialis radiologi', 'DOKTER'],
  ['DOKTER_SP_LAB', 'Dokter Spesialis Patologi/Laboratorium', 'Dokter spesialis laboratorium', 'DOKTER'],
  ['PERAWAT_BEDAH', 'Perawat Bedah', 'Perawat kamar operasi / bedah', 'PERAWAT'],
  ['PERAWAT_ANESTESI', 'Perawat Anestesi', 'Perawat / penata anestesi', 'PERAWAT'],
  ['ASISTEN_APOTEKER', 'Asisten Apoteker / TTK', 'Tenaga teknis kefarmasian', 'APOTEKER'],
  ['AHLI_GIZI', 'Ahli Gizi / Dietisien', 'Nutrisionis / dietisien', 'FISIO'],
  ['MIKROBIOLOGI', 'Mikrobiologi Klinik', 'Laboratorium mikrobiologi', 'ANALIS'],
  ['TTD', 'Teknolog Transfusi Darah', 'Bank darah / transfusi', 'ANALIS'],
  ['RADIOTERAPI', 'Radioterapis', 'Radioterapi', 'RADIOGRAFER'],
  ['FISIKAWAN_MEDIS', 'Fisikawan Medis', 'Fisika medis', 'RADIOGRAFER'],
];
