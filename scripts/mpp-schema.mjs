/* MPP – Patient Care & Utilization Management (Blueprint MPP RSUD R.T. Notopuro v1.0).
   MPP = orchestration layer: TIDAK menduplikasi data sumber RME.
     Episode rawat inap  -> reg.encounter + rwm.assignment (Bed Management)
     DPJP / tim          -> wl.provider_assignment (Worklist)
     Diagnosis, resume   -> cws.diagnosis, cws.clinical_note (EHR)
     Keputusan pulang    -> cws.discharge (Penentuan Status Pasien & Verifikasi DPJP)
     Clinical Pathway    -> cws.pathway / encounter_pathway / pathway_check (CP Engine)
     Notifikasi          -> notifications (lonceng)
   Database MPP hanya menyimpan proses manajemen kasus. Migrasi additive & idempoten. */
export const MPP_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS mpp;

-- Pengaturan terversi (ambang skrining, LOS, metode hitung). Perubahan = versi baru (BR-005/006).
CREATE TABLE IF NOT EXISTS mpp.setting (
  key varchar(40) PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}', version integer NOT NULL DEFAULT 1,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Master Expected LOS (sumber, versi, masa berlaku). Tidak dihapus: dinonaktifkan / diganti versi baru.
CREATE TABLE IF NOT EXISTS mpp.los_target (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL, label text NOT NULL,
  scope varchar(10) NOT NULL DEFAULT 'ICD' CHECK (scope IN ('ICD','CARE','DEFAULT')),
  icd_prefixes text[] NOT NULL DEFAULT '{}', care_types text[] NOT NULL DEFAULT '{}',
  expected_los smallint NOT NULL CHECK (expected_los BETWEEN 1 AND 365),
  source varchar(120) NOT NULL DEFAULT 'Kebijakan internal RS', version smallint NOT NULL DEFAULT 1,
  effective_from date NOT NULL DEFAULT CURRENT_DATE, effective_to date, is_active boolean NOT NULL DEFAULT true,
  verified boolean NOT NULL DEFAULT false, note text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (code, version));

-- Kriteria skrining konfigurabel (FR-003-02). kind AUTO = dihitung dari data sumber; MANUAL = dicentang MPP.
CREATE TABLE IF NOT EXISTS mpp.screening_criterion (
  code varchar(30) PRIMARY KEY, label text NOT NULL, domain varchar(20) NOT NULL DEFAULT 'KLINIS',
  kind varchar(6) NOT NULL DEFAULT 'MANUAL' CHECK (kind IN ('AUTO','MANUAL')), weight smallint NOT NULL DEFAULT 1,
  params jsonb NOT NULL DEFAULT '{}', description text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true,
  sort smallint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());

-- Kategori hambatan (barrier) konfigurabel
CREATE TABLE IF NOT EXISTS mpp.barrier_category (
  code varchar(30) PRIMARY KEY, label text NOT NULL, owner_hint varchar(80) NOT NULL DEFAULT '',
  is_discharge boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true, sort smallint NOT NULL DEFAULT 0);

-- Checklist Claim Readiness (FR-010). rule = pemeriksa otomatis dari data sumber, NULL = manual.
CREATE TABLE IF NOT EXISTS mpp.claim_item_def (
  code varchar(30) PRIMARY KEY, label text NOT NULL, owner varchar(60) NOT NULL DEFAULT '', rule varchar(30),
  required boolean NOT NULL DEFAULT true, payer_scope varchar(10) NOT NULL DEFAULT 'ALL' CHECK (payer_scope IN ('ALL','JKN')),
  is_active boolean NOT NULL DEFAULT true, sort smallint NOT NULL DEFAULT 0);

-- Case management (BR-001/002): satu case aktif per episode; histori tetap
CREATE TABLE IF NOT EXISTS mpp.case (
  case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  status varchar(16) NOT NULL DEFAULT 'SCREENING'
    CHECK (status IN ('SCREENING','PENDING_REVIEW','ACTIVE','MONITORING','ON_HOLD','REJECTED','CLOSED')),
  risk_level varchar(8) CHECK (risk_level IN ('RENDAH','SEDANG','TINGGI')), priority smallint NOT NULL DEFAULT 3,
  assigned_mpp_id integer REFERENCES users(id) ON DELETE SET NULL,
  claim_status varchar(26) NOT NULL DEFAULT 'INCOMPLETE'
    CHECK (claim_status IN ('INCOMPLETE','IN_PROGRESS','READY_FOR_CODING','READY_FOR_VERIFICATION','COMPLETED','RETURNED_FOR_CORRECTION')),
  status_reason text, close_outcome varchar(30), opened_at timestamptz NOT NULL DEFAULT now(), opened_by integer REFERENCES users(id) ON DELETE SET NULL,
  activated_at timestamptz, closed_at timestamptz, closed_by integer REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpp_case_open ON mpp.case (encounter_id) WHERE status NOT IN ('CLOSED','REJECTED');
CREATE INDEX IF NOT EXISTS ix_mpp_case_status ON mpp.case (status, assigned_mpp_id);

-- Hasil skrining: skor, faktor, versi rule, keputusan/override MPP (FR-003-03/05)
CREATE TABLE IF NOT EXISTS mpp.screening (
  screening_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES mpp.case(case_id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), rule_version integer NOT NULL,
  score smallint NOT NULL, risk_level varchar(8) NOT NULL, factors jsonb NOT NULL DEFAULT '[]',
  recommendation varchar(20) NOT NULL, decision varchar(12) CHECK (decision IN ('ACCEPTED','OVERRIDDEN')),
  override_level varchar(8), override_reason text, screened_by integer REFERENCES users(id) ON DELETE SET NULL,
  screened_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mpp_screen_enc ON mpp.screening (encounter_id, screened_at DESC);

-- Catatan MPP: asesmen (masalah/tujuan/rencana), intervensi, koordinasi, alasan perpanjangan LOS,
-- review pathway & utilisasi. Tidak dihapus (koreksi = catatan baru).
CREATE TABLE IF NOT EXISTS mpp.note (
  note_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES mpp.case(case_id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  note_type varchar(16) NOT NULL CHECK (note_type IN ('ASSESSMENT','NOTE','INTERVENTION','COORDINATION','LOS_REASON','PATHWAY_REVIEW','UTILIZATION','DISCHARGE','CLOSING')),
  category varchar(40), problem text, goal text, plan text, body text NOT NULL DEFAULT '', data jsonb NOT NULL DEFAULT '{}',
  author_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mpp_note_enc ON mpp.note (encounter_id, created_at DESC);

-- Hambatan pelayanan / pemulangan (BR-008)
CREATE TABLE IF NOT EXISTS mpp.barrier (
  barrier_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES mpp.case(case_id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), category varchar(30) NOT NULL, description text NOT NULL,
  severity varchar(8) NOT NULL DEFAULT 'SEDANG' CHECK (severity IN ('RENDAH','SEDANG','TINGGI','KRITIS')),
  pic_user_id integer REFERENCES users(id) ON DELETE SET NULL, pic_unit_id integer REFERENCES units(id) ON DELETE SET NULL,
  due_at timestamptz, status varchar(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','RESOLVED','CANCELLED')),
  resolution text, created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  resolved_by integer REFERENCES users(id) ON DELETE SET NULL, resolved_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mpp_barrier_enc ON mpp.barrier (encounter_id, status);

-- Tugas tindak lanjut / koordinasi (BR-009, FR-007)
CREATE TABLE IF NOT EXISTS mpp.task (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid REFERENCES mpp.case(case_id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id), barrier_id uuid REFERENCES mpp.barrier(barrier_id),
  source varchar(12) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','BARRIER','CLAIM','ALERT','DISCHARGE','PATHWAY','UTILIZATION')),
  category varchar(30) NOT NULL DEFAULT 'KOORDINASI', title text NOT NULL, detail text NOT NULL DEFAULT '',
  assignee_id integer REFERENCES users(id) ON DELETE SET NULL, unit_id integer REFERENCES units(id) ON DELETE SET NULL,
  priority varchar(8) NOT NULL DEFAULT 'SEDANG' CHECK (priority IN ('RENDAH','SEDANG','TINGGI','KRITIS')), due_at timestamptz,
  status varchar(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','COMPLETED','CANCELLED')),
  result text, evidence text, escalated_at timestamptz, escalation_level smallint NOT NULL DEFAULT 0,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  completed_by integer REFERENCES users(id) ON DELETE SET NULL, completed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mpp_task_open ON mpp.task (status, due_at);
CREATE INDEX IF NOT EXISTS ix_mpp_task_assignee ON mpp.task (assignee_id, status);

-- Rencana pulang per episode (FR-008). Keputusan medis TETAP dari cws.discharge (BR-010).
CREATE TABLE IF NOT EXISTS mpp.discharge_plan (
  encounter_id uuid PRIMARY KEY REFERENCES reg.encounter(encounter_id), case_id uuid REFERENCES mpp.case(case_id),
  edd date, needs jsonb NOT NULL DEFAULT '{}', admin_ready boolean NOT NULL DEFAULT false,
  ready_for_dpjp boolean NOT NULL DEFAULT false, note text NOT NULL DEFAULT '',
  edd_history jsonb NOT NULL DEFAULT '[]', updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

-- Konfirmasi manual item checklist klaim (item otomatis dibaca langsung dari sumber)
CREATE TABLE IF NOT EXISTS mpp.claim_check (
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), item_code varchar(30) NOT NULL REFERENCES mpp.claim_item_def(code),
  status varchar(8) NOT NULL CHECK (status IN ('OK','MISSING','NA')), note text NOT NULL DEFAULT '',
  checked_by integer REFERENCES users(id) ON DELETE SET NULL, checked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (encounter_id, item_code));

-- Snapshot LOS (UAT-003/004): actual, expected, variance, sumber & versi target
CREATE TABLE IF NOT EXISTS mpp.los_snapshot (
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), snap_date date NOT NULL,
  actual_los smallint NOT NULL, expected_los smallint, variance smallint, target_source text, target_ref varchar(60), calc_version integer NOT NULL DEFAULT 1,
  evaluated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (encounter_id, snap_date));

-- Alert dengan deduplikasi (FR-011): satu alert terbuka per kunci
CREATE TABLE IF NOT EXISTS mpp.alert (
  alert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid REFERENCES reg.encounter(encounter_id), case_id uuid REFERENCES mpp.case(case_id),
  rule_code varchar(30) NOT NULL, rule_version integer NOT NULL DEFAULT 1, severity varchar(8) NOT NULL DEFAULT 'SEDANG',
  title text NOT NULL, message text NOT NULL DEFAULT '', dedup_key varchar(120) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ACK','RESOLVED')),
  assignee_id integer REFERENCES users(id) ON DELETE SET NULL, ack_by integer REFERENCES users(id) ON DELETE SET NULL, ack_at timestamptz,
  resolved_by integer REFERENCES users(id) ON DELETE SET NULL, resolved_at timestamptz, resolution text,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_mpp_alert_open ON mpp.alert (dedup_key) WHERE status <> 'RESOLVED';
CREATE INDEX IF NOT EXISTS ix_mpp_alert_status ON mpp.alert (status, created_at DESC);

-- Audit (BR-014): actor, aksi, entitas, sebelum/sesudah
CREATE TABLE IF NOT EXISTS mpp.audit_log (
  id bigserial PRIMARY KEY, actor_id integer REFERENCES users(id) ON DELETE SET NULL, action varchar(40) NOT NULL,
  entity varchar(20) NOT NULL, entity_id text, encounter_id uuid, before jsonb, after jsonb, occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mpp_audit_enc ON mpp.audit_log (encounter_id, occurred_at DESC);
`;

/* Pengaturan bawaan — WAJIB disahkan pemilik proses MPP sebelum go-live (blueprint bab 17). */
export const MPP_SETTINGS = [
  ['screening', { medium: 3, high: 6, overdue_hours: 24 }],
  ['los', { method: 'MIDNIGHT', warn_pct: 80, escalate_days: 2, default_los: 5 }],
  ['task', { default_due_hours: 24 }],
];

// [code, label, domain, kind, weight, params, description, sort]
export const MPP_CRITERIA = [
  ['AGE_ELDERLY', 'Usia lanjut', 'KLINIS', 'AUTO', 1, { age: 65 }, 'Usia pasien ≥ batas usia (default 65 tahun).', 10],
  ['CRITICAL_CARE', 'Rawat intensif (ICU/HCU/NICU/PICU)', 'KLINIS', 'AUTO', 2, { care: ['icu', 'hcu', 'nicu', 'picu'] }, 'Pasien sedang/pernah dirawat di ruang intensif pada episode ini.', 20],
  ['MULTI_DPJP', 'Rawat bersama / konsultasi lintas DPJP', 'KLINIS', 'AUTO', 1, { min: 1 }, 'Ada DPJP konsultan/rawat bersama aktif (Worklist › Penugasan).', 30],
  ['LOS_RISK', 'LOS mendekati/melebihi target', 'LOS', 'AUTO', 2, {}, 'Actual LOS ≥ ambang peringatan Expected LOS.', 40],
  ['READMISSION', 'Rawat inap ulang ≤ 30 hari', 'KLINIS', 'AUTO', 2, { days: 30 }, 'Ada episode rawat inap lain yang selesai dalam rentang hari ini.', 50],
  ['ISOLATION', 'Kebutuhan isolasi', 'KLINIS', 'AUTO', 1, {}, 'Pasien ditempatkan di kamar isolasi (Bed Management).', 60],
  ['NO_DPJP', 'DPJP utama belum ditetapkan', 'ADMINISTRASI', 'AUTO', 1, {}, 'Belum ada DPJP utama pada penugasan Worklist.', 70],
  ['PAYER_ISSUE', 'Penjamin umum / belum jelas', 'ADMINISTRASI', 'AUTO', 1, { payers: ['UMUM'] }, 'Penjamin umum atau belum terisi — potensi hambatan pembiayaan.', 80],
  ['MULTI_COMORBID', 'Diagnosis sekunder ≥ 2', 'KLINIS', 'AUTO', 1, { min: 2 }, 'Jumlah diagnosis sekunder aktif di EHR ≥ batas.', 90],
  ['SOCIAL', 'Hambatan sosial / keluarga / pendamping', 'SOSIAL', 'MANUAL', 2, {}, 'Tidak ada pendamping, masalah keluarga, tempat tinggal.', 100],
  ['FINANCIAL', 'Hambatan finansial', 'ADMINISTRASI', 'MANUAL', 1, {}, 'Kendala biaya, iuran JKN tidak aktif, dsb.', 110],
  ['HOME_CARE', 'Kebutuhan perawatan lanjutan setelah pulang', 'PULANG', 'MANUAL', 2, {}, 'Home care, alat bantu, oksigen, perawatan luka, rujuk balik.', 120],
  ['HIGH_COST', 'Potensi biaya tinggi / tindakan kompleks', 'UTILISASI', 'MANUAL', 2, {}, 'Tindakan/obat berbiaya tinggi, alat khusus.', 130],
  ['END_OF_LIFE', 'Paliatif / akhir kehidupan', 'KLINIS', 'MANUAL', 2, {}, 'Pasien paliatif atau kebutuhan perawatan akhir hayat.', 140],
];

export const MPP_BARRIERS = [
  ['MEDIS', 'Menunggu keputusan/visit DPJP', 'DPJP', false, 10],
  ['PENUNJANG', 'Menunggu hasil laboratorium/radiologi', 'LAB/RAD', false, 20],
  ['KONSULTASI', 'Menunggu konsultasi spesialis lain', 'DPJP konsultan', false, 30],
  ['TINDAKAN', 'Menunggu jadwal tindakan/operasi', 'Kamar operasi', false, 40],
  ['FARMASI', 'Ketersediaan/obat pulang', 'Farmasi', true, 50],
  ['ADMINISTRASI', 'Penjamin, SEP, administrasi', 'Admisi/Keuangan', true, 60],
  ['KELUARGA', 'Keluarga/pendamping belum siap', 'MPP/Perawat', true, 70],
  ['TRANSPORTASI', 'Transportasi/ambulans pulang', 'Admisi', true, 80],
  ['RUJUKAN', 'Rujukan keluar/rujuk balik', 'MPP/DPJP', true, 90],
  ['ALAT', 'Alat bantu/home care', 'MPP', true, 100],
  ['LAIN', 'Lain-lain', '', false, 110],
];

// [code, label, owner, rule, required, payer_scope, sort]
export const MPP_CLAIM_ITEMS = [
  ['SEP', 'SEP rawat inap terbit', 'Admisi', 'SEP', true, 'JKN', 10],
  ['DX_PRIMARY', 'Diagnosis utama tercatat', 'DPJP', 'DX_PRIMARY', true, 'ALL', 20],
  ['DX_FINAL', 'Diagnosis utama berstatus akhir (final)', 'DPJP', 'DX_FINAL', true, 'ALL', 30],
  ['RESUME', 'Resume medis ditandatangani', 'DPJP', 'RESUME', true, 'ALL', 40],
  ['DPJP_AUTH', 'Autentikasi/verifikasi DPJP pada resume', 'DPJP', 'DPJP_AUTH', true, 'ALL', 50],
  ['DISCHARGE', 'Keputusan pulang DPJP terdokumentasi', 'DPJP', 'DISCHARGE', true, 'ALL', 60],
  ['RESULTS', 'Hasil penunjang yang diorder sudah tersedia', 'LAB/RAD', 'RESULTS', true, 'ALL', 70],
  ['CP_DOC', 'Clinical Pathway terisi / variance beralasan', 'DPJP/Perawat', 'CP_DOC', false, 'ALL', 80],
  ['RX_PULANG', 'Resep pulang tercatat', 'DPJP/Farmasi', 'RX_PULANG', false, 'ALL', 90],
  ['PROCEDURE', 'Tindakan/prosedur & laporan operasi lengkap', 'DPJP', null, true, 'ALL', 100],
  ['CONSENT', 'Informed consent lengkap', 'Perawat/DPJP', null, true, 'ALL', 110],
  ['BILLING', 'Rincian biaya final', 'Kasir', null, false, 'ALL', 120],
  ['ICU_RESP', 'Alat bantu napas & jam ventilator lengkap, tervalidasi dokter', 'DPJP/Perawat ICU', 'ICU_RESP', true, 'ALL', 105], // v0.91.0
];

// Expected LOS bawaan (contoh, verified=false — wajib disahkan). CP aktif (cws.pathway.target_los) dibaca langsung.
export const MPP_LOS_TARGETS = [
  ['DEFAULT', 'Target umum rawat inap', 'DEFAULT', [], [], 5, 'Kebijakan internal RS (contoh)'],
  ['CARE-ICU', 'Ruang intensif (ICU/HCU)', 'CARE', [], ['icu', 'hcu'], 4, 'Kebijakan internal RS (contoh)'],
  ['CARE-PERI', 'Perinatologi / NICU', 'CARE', [], ['perinatology', 'nicu'], 5, 'Kebijakan internal RS (contoh)'],
  ['CARE-MAT', 'Kebidanan', 'CARE', [], ['maternity'], 3, 'Kebijakan internal RS (contoh)'],
  ['ICD-PNEU', 'Pneumonia', 'ICD', ['J18', 'J15', 'J13', 'J14'], [], 6, 'Contoh — sahkan dengan Komite Medik'],
  ['ICD-DHF', 'Demam berdarah / dengue', 'ICD', ['A90', 'A91', 'A97'], [], 4, 'Contoh — sahkan dengan Komite Medik'],
  ['ICD-STROKE', 'Stroke', 'ICD', ['I63', 'I61', 'I64'], [], 7, 'Contoh — sahkan dengan Komite Medik'],
  ['ICD-HF', 'Gagal jantung', 'ICD', ['I50'], [], 6, 'Contoh — sahkan dengan Komite Medik'],
  ['ICD-SC', 'Persalinan sesar', 'ICD', ['O82'], [], 3, 'Contoh — sahkan dengan Komite Medik'],
  ['ICD-GE', 'Diare / gastroenteritis', 'ICD', ['A09', 'K52'], [], 3, 'Contoh — sahkan dengan Komite Medik'],
];
