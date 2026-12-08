/* MPP – Evaluasi SAK (Standar Asuhan Keperawatan) — Automated Clinical Documentation Audit.
   Blueprint MPP – Evaluasi SAK v1.0. Skema aditif & idempoten; read-only terhadap rekam medis sumber (BR-017).
   Instrumen berversi (immutable setelah dipakai), sesi per unit × periode, sampling dinamis bersemai,
   hasil indikator (status mesin + jawaban akhir auditor), temuan & RTL, audit trail append-only. */
export const SAK_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS sak;
CREATE TABLE IF NOT EXISTS sak.setting (key varchar(40) PRIMARY KEY, value jsonb NOT NULL, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sak.instrument (
  id serial PRIMARY KEY, code varchar(30) NOT NULL UNIQUE, name text NOT NULL, description text NOT NULL DEFAULT '',
  discipline varchar(30) NOT NULL DEFAULT 'KEPERAWATAN', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sak.instrument_version (
  id serial PRIMARY KEY, instrument_id integer NOT NULL REFERENCES sak.instrument(id), version_no integer NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','REVIEW','APPROVED','PUBLISHED','RETIRED')),
  effective_from date, effective_to date, notes text NOT NULL DEFAULT '', source text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, submitted_by integer REFERENCES users(id) ON DELETE SET NULL,
  approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz, published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (instrument_id, version_no));
CREATE TABLE IF NOT EXISTS sak.domain (
  id serial PRIMARY KEY, version_id integer NOT NULL REFERENCES sak.instrument_version(id), code varchar(4) NOT NULL, name text NOT NULL, seq smallint NOT NULL DEFAULT 0,
  UNIQUE (version_id, code));
CREATE TABLE IF NOT EXISTS sak.indicator (
  id serial PRIMARY KEY, version_id integer NOT NULL REFERENCES sak.instrument_version(id), domain_id integer NOT NULL REFERENCES sak.domain(id),
  code varchar(8) NOT NULL, text text NOT NULL, definition text NOT NULL DEFAULT '', guidance text NOT NULL DEFAULT '',
  mode varchar(8) NOT NULL DEFAULT 'HYBRID' CHECK (mode IN ('AUTO','HYBRID','MANUAL')),
  rule jsonb NOT NULL DEFAULT '{}', service_types text[] NOT NULL DEFAULT '{RI,RJ,IGD}', na_allowed boolean NOT NULL DEFAULT false,
  seq smallint NOT NULL DEFAULT 0, UNIQUE (version_id, code));
CREATE TABLE IF NOT EXISTS sak.unit_setting (
  unit_key varchar(80) PRIMARY KEY, enabled boolean NOT NULL DEFAULT true, sheet_label varchar(60) NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sak.period (
  id serial PRIMARY KEY, name varchar(80) NOT NULL, start_date date NOT NULL, end_date date NOT NULL,
  status varchar(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date), UNIQUE (start_date, end_date));
CREATE TABLE IF NOT EXISTS sak.session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), period_id integer NOT NULL REFERENCES sak.period(id),
  unit_key varchar(80) NOT NULL, unit_name text NOT NULL, service_type varchar(4) NOT NULL CHECK (service_type IN ('RI','RJ','IGD')),
  version_id integer NOT NULL REFERENCES sak.instrument_version(id),
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SAMPLED','IN_REVIEW','FINAL','CANCELLED')),
  criteria jsonb NOT NULL DEFAULT '{}', population jsonb NOT NULL DEFAULT '[]', population_n integer, population_hash varchar(64), population_at timestamptz,
  method varchar(12) NOT NULL DEFAULT 'SRS' CHECK (method IN ('SRS','STRATIFIED','CENSUS')), strata_key varchar(20),
  z numeric(5,3), p numeric(4,3), e numeric(4,3), n0 numeric(8,2), sample_n integer, reserve_n integer,
  seed varchar(64), algorithm_version varchar(20), sampled_by integer REFERENCES users(id) ON DELETE SET NULL, sampled_at timestamptz,
  locked_at timestamptz, numerator integer, denominator integer, score_pct numeric(5,2),
  snapshot jsonb, finalized_by integer REFERENCES users(id) ON DELETE SET NULL, finalized_at timestamptz, reopen_count smallint NOT NULL DEFAULT 0,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_sak_session_unit ON sak.session (period_id, unit_key) WHERE status <> 'CANCELLED';
CREATE INDEX IF NOT EXISTS ix_sak_session_status ON sak.session (status, period_id);
CREATE TABLE IF NOT EXISTS sak.sample (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES sak.session(id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  order_no integer NOT NULL, reserve boolean NOT NULL DEFAULT false, stratum varchar(40) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','RESERVE','REPLACED','USED')),
  replaced_by uuid REFERENCES sak.sample(id), replace_reason text, source_hash varchar(64), auto_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (session_id, encounter_id));
CREATE INDEX IF NOT EXISTS ix_sak_sample_session ON sak.sample (session_id, status);
CREATE TABLE IF NOT EXISTS sak.result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sample_id uuid NOT NULL REFERENCES sak.sample(id), indicator_id integer NOT NULL REFERENCES sak.indicator(id),
  machine_status varchar(14) NOT NULL DEFAULT 'NEEDS_REVIEW' CHECK (machine_status IN ('AUTO_YA','AUTO_TIDAK','NEEDS_REVIEW','NO_DATA','NOT_APPLICABLE','CONFLICT')),
  machine_note text NOT NULL DEFAULT '', evidence jsonb NOT NULL DEFAULT '[]',
  final_answer varchar(6) CHECK (final_answer IN ('YA','TIDAK','NA')), score smallint CHECK (score IN (0,1)),
  overridden boolean NOT NULL DEFAULT false, override_reason text, reviewer_id integer REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (sample_id, indicator_id));
CREATE INDEX IF NOT EXISTS ix_sak_result_ind ON sak.result (indicator_id, final_answer);
CREATE TABLE IF NOT EXISTS sak.finding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid REFERENCES sak.session(id), period_id integer REFERENCES sak.period(id),
  unit_key varchar(80) NOT NULL, unit_name text NOT NULL, domain_code varchar(4), indicator_code varchar(8),
  category varchar(30) NOT NULL DEFAULT 'DOKUMENTASI', severity varchar(8) NOT NULL DEFAULT 'MEDIUM' CHECK (severity IN ('HIGH','MEDIUM','LOW')),
  title text NOT NULL, description text NOT NULL DEFAULT '', sample_count integer NOT NULL DEFAULT 0, sample_total integer NOT NULL DEFAULT 0,
  root_causes text[] NOT NULL DEFAULT '{}', root_analysis text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','ASSIGNED','IN_PROGRESS','SUBMITTED','NEEDS_REVISION','VERIFIED_CLOSED','CANCELLED')),
  pic_id integer REFERENCES users(id) ON DELETE SET NULL, due_date date, success_indicator text NOT NULL DEFAULT '',
  submitted_by integer REFERENCES users(id) ON DELETE SET NULL, submitted_at timestamptz,
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz, verify_note text,
  auto_generated boolean NOT NULL DEFAULT false,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_sak_finding_status ON sak.finding (status, due_date);
CREATE UNIQUE INDEX IF NOT EXISTS uq_sak_finding_auto ON sak.finding (session_id, indicator_code) WHERE auto_generated;
CREATE TABLE IF NOT EXISTS sak.action (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), finding_id uuid NOT NULL REFERENCES sak.finding(id),
  plan text NOT NULL, owner_id integer REFERENCES users(id) ON DELETE SET NULL, due_date date,
  status varchar(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','DONE','CANCELLED')),
  evidence_note text NOT NULL DEFAULT '', done_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sak.audit_log (
  id bigserial PRIMARY KEY, session_id uuid, finding_id uuid, entity varchar(20) NOT NULL, entity_id text, action varchar(30) NOT NULL,
  before_json jsonb, after_json jsonb, reason text, actor_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_sak_audit_session ON sak.audit_log (session_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_sak_audit_finding ON sak.audit_log (finding_id, created_at DESC);
`;

/* Parameter usulan (bab 9) — wajib disahkan Bidang Keperawatan/Komite Mutu sebelum menjadi kebijakan. */
export const SAK_SETTINGS = [
  ['sampling', { z: 1.96, confidence: 0.95, p: 0.5, e: 0.10, census_ratio: 0.9, reserve_pct: 0.2, reserve_min: 2, min_n: null, max_n: null, approved: false,
    strata: { RI: 'class', RJ: 'payer', IGD: 'triage' } }],
  ['eligibility', { version: 'ELIGIBILITY-v1', approved: false,
    RI: { date_basis: 'DISCHARGE', finished_only: true, label: 'Segmen rawat di ruangan yang berakhir (pulang/pindah) dalam periode' },
    RJ: { date_basis: 'VISIT', finished_only: false, label: 'Kunjungan poli dalam periode, tidak batal' },
    IGD: { date_basis: 'ARRIVAL', finished_only: false, label: 'Kunjungan IGD dalam periode, tidak batal' },
    exclude_test: true }],
  ['thresholds', { approved: false, bands: [{ min: 85, label: 'Baik', tone: 'ok' }, { min: 75, label: 'Perlu Perhatian', tone: 'warn' }, { min: 0, label: 'Perlu Tindak Lanjut', tone: 'danger' }] }],
  ['rtl', { default_due_days: 30, remind_days: 3, severity_high_pct: 50, severity_medium_pct: 25, auto_findings: true, independent_verify: true }],
  ['rules', { assessment_forms: ['UMUM'], completeness_min: 80, admit_window_h: 24, discharge_window_h: 24, nurse_groups: '^(PERAWAT|BIDAN)' }],
];

export const SAK_DOMAINS = [['A', 'Pengkajian', 1], ['B', 'Diagnosa Keperawatan', 2], ['C', 'Perencanaan Keperawatan', 3], ['D', 'Tindakan Keperawatan', 4], ['E', 'Evaluasi Keperawatan', 5], ['F', 'Catatan Asuhan Keperawatan', 6]];

/* Lampiran A + bab 14 (sumber & batas otomatisasi). [kode, domain, uraian, definisi operasional (usulan), petunjuk auditor, mode, rule] */
export const SAK_INDICATORS = [
  ['A1', 'A', 'Mencatat data yang dikaji sesuai dengan pedoman.', 'Pengkajian keperawatan awal tersimpan final pada form RME baku dengan kelengkapan field wajib memenuhi ambang.', 'Periksa kesesuaian isi pengkajian dengan pedoman unit.', 'HYBRID', { type: 'ASSESSMENT_COMPLETE' }],
  ['A2', 'A', 'Data dikelompokkan (bio-psiko-sosial-spiritual).', 'Pengkajian memuat keempat kelompok data: biologis, psikologis, sosial, dan spiritual.', 'Nilai kedalaman dan relevansi data tiap kelompok.', 'HYBRID', { type: 'HOLISTIC_GROUPS' }],
  ['A3', 'A', 'Data dikaji sejak pasien masuk sampai pulang.', 'Ada pengkajian awal pada jendela waktu masuk dan pengkajian/observasi ulang sampai akhir episode.', 'Nilai kecukupan interval terhadap kondisi klinis.', 'HYBRID', { type: 'ASSESSMENT_TIMELINE' }],
  ['A4', 'A', 'Masalah dirumuskan sesuai masalah yang ditemukan.', 'Masalah keperawatan tercatat setelah pengkajian dan terhubung dengan temuan pengkajian.', 'Nilai ketepatan rumusan masalah terhadap data pengkajian.', 'HYBRID', { type: 'PROBLEM_LINKED' }],
  ['B1', 'B', 'Diagnosis keperawatan berdasarkan masalah yang ditemukan.', 'Minimal satu diagnosis keperawatan SDKI tercatat pada episode dan terhubung dengan pengkajian.', 'Nilai kesesuaian klinis diagnosis.', 'HYBRID', { type: 'DX_PRESENT' }],
  ['B2', 'B', 'Diagnosis keperawatan dirumuskan PE/PES.', 'Rumusan diagnosis memuat problem, etiologi, dan (bila aktual) gejala/tanda.', 'Komponen etiologi/gejala belum tersimpan terstruktur — periksa narasi.', 'MANUAL', { type: 'DX_PES' }],
  ['B3', 'B', 'Merumuskan diagnosis aktual/potensial.', 'Setiap diagnosis memiliki klasifikasi aktual/risiko/promosi kesehatan sesuai SDKI.', 'Nilai ketepatan klasifikasi.', 'AUTO', { type: 'DX_CLASSIFIED' }],
  ['C1', 'C', 'Berdasarkan diagnosis keperawatan.', 'Setiap diagnosis aktif memiliki rencana intervensi (SIKI) yang terhubung.', 'Nilai kesesuaian rencana dengan diagnosis.', 'AUTO', { type: 'PLAN_PER_DX' }],
  ['C2', 'C', 'Rumusan tujuan mengandung komponen pasien dan perubahan perilaku/kondisi pasien/keluarga.', 'Setiap diagnosis memiliki luaran (SLKI) dengan kriteria hasil.', 'Nilai ketepatan tujuan dan kriteria hasil.', 'HYBRID', { type: 'OUTCOME_CRITERIA' }],
  ['C3', 'C', 'Rencana tindakan mengacu tujuan dengan kalimat perintah, terinci dan jelas serta melibatkan pasien.', 'Rencana intervensi terinci (observasi/terapeutik/edukasi) dan memuat unsur edukasi/pelibatan pasien.', 'Nilai kualitas kalimat dan pelibatan pasien/keluarga.', 'HYBRID', { type: 'PLAN_DETAIL' }],
  ['C4', 'C', 'Rencana tindakan menggambarkan keterlibatan tim.', 'Rencana memuat kolaborasi, atau episode memiliki tim PPA/konsultasi lintas profesi.', 'Nilai kelayakan kolaborasi.', 'HYBRID', { type: 'TEAM_INVOLVED' }],
  ['D1', 'D', 'Tindakan dilaksanakan mengacu pada rencana.', 'Implementasi tercatat pada asuhan keperawatan atau CPPT perawat setelah rencana dibuat.', 'Nilai kesesuaian tindakan aktual dengan rencana.', 'HYBRID', { type: 'IMPLEMENTATION' }],
  ['D2', 'D', 'Hasil dicatat ringkas dan jelas.', 'Hasil tindakan tercatat (komponen O/A CPPT perawat) beserta waktu.', 'Nilai kejelasan dan keringkasan isi.', 'HYBRID', { type: 'RESULT_NOTED' }],
  ['E1', 'E', 'Hasil evaluasi dicatat.', 'Evaluasi keperawatan (asesmen/analisis CPPT perawat atau status teratasi diagnosis) tercatat setelah implementasi.', 'Nilai kesesuaian hasil evaluasi dengan tujuan.', 'AUTO', { type: 'EVALUATION' }],
  ['F1', 'F', 'Menulis pada format baku.', 'Dokumentasi menggunakan template RME baku (SOAP/SBAR/ADIME, form pengkajian terstandar).', 'Nilai kesesuaian isi terhadap standar format.', 'AUTO', { type: 'STANDARD_FORMAT' }],
  ['F2', 'F', 'Pencatatan ditulis jelas, ringkas dengan istilah baku.', 'Catatan jelas dan ringkas; istilah keperawatan memakai terminologi baku (SDKI/SLKI/SIKI).', 'Mutu bahasa memerlukan penilaian auditor.', 'MANUAL', { type: 'STANDARD_TERMS' }],
  ['F3', 'F', 'Setiap tindakan diparaf/nama jelas, tanggal, dan jam.', 'Semua catatan keperawatan memiliki penulis, waktu, dan status tanda tangan elektronik (signed/final).', 'Nilai keabsahan menurut kebijakan TTE.', 'AUTO', { type: 'SIGNED' }],
  ['F4', 'F', 'Berkas catatan disimpan sesuai ketentuan.', 'Dokumen tersimpan di RME; amandemen/koreksi memiliki alasan dan jejak versi.', 'Nilai kepatuhan kebijakan arsip.', 'AUTO', { type: 'STORED' }],
];

/* 14 worksheet sumber → kata kunci pencocokan unit master (dipetakan lewat konfigurasi, bukan formulir ganda) */
export const SAK_SHEETS = ['GDH', 'TULIP', 'TERATAI', 'MAWAR KUNING', 'MAWAR MERAH PUTIH', 'IPIT', 'PERISTI IBU', 'PERISTI BAYI', 'MAWAR PINK', 'IGD', 'HD', 'IPKT', 'POLI SPESIALIS', 'POLI EKSEKUTIF'];
