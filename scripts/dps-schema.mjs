/* Integrated Inpatient Episode — Discharge Planning & Discharge Summary (Blueprint Final RSUD R.T. Notopuro v1.0, 13 Des 2026).
   Acuan: KMK HK.01.07/MENKES/1596/2024 (AKP 5, 5.1–5.6, AKP 6), Permenkes 24/2022 (Rekam Medis, ps. 16/17/24/26),
   SATUSEHAT Playbook Rawat Inap v6.0 (Observation OC000055, CarePlan 736372004, Composition LOINC 34105-7).
   Prinsip (ADR-001/004): episode rawat inap = reg.encounter + rwm.assignment (satu Encounter, perpindahan ruang = riwayat lokasi).
   Modul ini TIDAK menduplikasi data yang sudah dimiliki modul lain:
   - EDD, kebutuhan pulang, siap review DPJP → mpp.discharge_plan     - hambatan pulang → mpp.barrier (kategori is_discharge)
   - keputusan pulang/disposition DPJP → cws.discharge (tab Status)   - rekonsiliasi obat pulang & konseling → imms.reconciliation / imms.counseling
   - resep pulang → cws.prescription kind 'pulang'                    - surat kontrol (SKDP) → reg.control_letter
   - diagnosis/TTV/CPPT/hasil/operasi → cws.* / orms.*                - resume final juga dicatat sebagai cws.clinical_note RESUME (claim readiness)
   DPS hanya menyimpan data domain: skrining (berversi aturan), asesmen domain, care plan rumah, edukasi+teach-back, kesiapan+keputusan DPJP,
   resume pulang berversi (immutable setelah final, addendum), serah terima dokumen, tindak lanjut. */
export const DPS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS dps;

CREATE TABLE IF NOT EXISTS dps.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Rule engine skrining (bab 6.5): configurable, berversi, tanggal berlaku, pemilik klinis, alasan trigger. Ubah = versi baru.
CREATE TABLE IF NOT EXISTS dps.rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL, name varchar(200) NOT NULL, logic jsonb NOT NULL,
  complexity varchar(8) NOT NULL DEFAULT 'ENHANCED' CHECK (complexity IN ('STANDARD','ENHANCED','COMPLEX')),
  action varchar(200) NOT NULL DEFAULT '', domains text[] NOT NULL DEFAULT '{}', ss_code varchar(20),
  version integer NOT NULL DEFAULT 1, active boolean NOT NULL DEFAULT true, effective_from date NOT NULL DEFAULT CURRENT_DATE,
  owner varchar(120) NOT NULL DEFAULT 'Komite Medis & Keperawatan', change_reason text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (code, version));

-- Riwayat skrining (FR-004/005/007): fakta sumber + hasil rule versi tertentu. Skrining baru = baris baru (bukan menimpa).
CREATE TABLE IF NOT EXISTS dps.screening (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL,
  facts jsonb NOT NULL DEFAULT '{}'::jsonb, sources jsonb NOT NULL DEFAULT '{}'::jsonb, age_group varchar(10) NOT NULL,
  complexity varchar(8) NOT NULL CHECK (complexity IN ('STANDARD','ENHANCED','COMPLEX')), triggers jsonb NOT NULL DEFAULT '[]'::jsonb,
  ss_criteria text[] NOT NULL DEFAULT '{}', rule_versions jsonb NOT NULL DEFAULT '{}'::jsonb, reason text NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ERROR')), error_reason text,
  performed_by integer REFERENCES users(id) ON DELETE SET NULL, performed_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_dps_screening_enc ON dps.screening (encounter_id, performed_at DESC);

-- Asesmen komprehensif per domain (bab 6.6). Data caregiver diminimalkan: relasi, ketersediaan, kemampuan — tanpa nama/kontak.
CREATE TABLE IF NOT EXISTS dps.assessment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  domain varchar(12) NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb, summary text NOT NULL DEFAULT '', version integer NOT NULL DEFAULT 1,
  status varchar(10) NOT NULL DEFAULT 'CURRENT' CHECK (status IN ('CURRENT','SUPERSEDED')),
  assessed_by integer REFERENCES users(id) ON DELETE SET NULL, assessed_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_dps_assessment_enc ON dps.assessment (encounter_id, domain, status);

-- Care plan rumah (bab 6.7, BR-010): masalah, tujuan, intervensi, PJ wajib
CREATE TABLE IF NOT EXISTS dps.care_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  need text NOT NULL, goal text NOT NULL, intervention text NOT NULL, frequency varchar(120) NOT NULL DEFAULT '',
  responsible varchar(20) NOT NULL DEFAULT 'CAREGIVER', equipment varchar(300) NOT NULL DEFAULT '', education varchar(300) NOT NULL DEFAULT '',
  followup varchar(300) NOT NULL DEFAULT '', source varchar(40) NOT NULL DEFAULT 'MANUAL',
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('DRAFT','ACTIVE','ON_HOLD','COMPLETED','CANCELLED')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_dps_care_enc ON dps.care_item (encounter_id, status);

-- Edukasi + verifikasi pemahaman (bab 6.8, BR-011): "diberikan" ≠ "kompeten"
CREATE TABLE IF NOT EXISTS dps.education (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  topic varchar(20) NOT NULL, detail text NOT NULL DEFAULT '', recipient varchar(20) NOT NULL, method varchar(20) NOT NULL,
  result varchar(14) NOT NULL CHECK (result IN ('PAHAM','PERLU_ULANG','TIDAK_MAMPU')), teach_back boolean NOT NULL DEFAULT false,
  mitigation text NOT NULL DEFAULT '', educator_id integer REFERENCES users(id) ON DELETE SET NULL, given_at timestamptz NOT NULL DEFAULT now(),
  status varchar(8) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ERROR')), error_reason text);
CREATE INDEX IF NOT EXISTS ix_dps_edu_enc ON dps.education (encounter_id, given_at DESC);

-- Kesiapan pulang (bab 6.9, BR-012/013): dukungan keputusan; keputusan akhir DPJP terpisah
CREATE TABLE IF NOT EXISTS dps.readiness (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  domains jsonb NOT NULL DEFAULT '{}'::jsonb, result varchar(24) NOT NULL CHECK (result IN ('NOT_READY','PREPARATION','READY_FOR_DPJP_REVIEW')),
  open_barriers integer NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '',
  assessed_by integer REFERENCES users(id) ON DELETE SET NULL, assessed_at timestamptz NOT NULL DEFAULT now(),
  decision varchar(10) CHECK (decision IN ('APPROVED','DEFERRED','SPECIAL')), decision_note text, decision_by integer REFERENCES users(id) ON DELETE SET NULL, decision_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_dps_ready_enc ON dps.readiness (encounter_id, assessed_at DESC);

-- Resume pulang (bab 7): header + versi immutable setelah final; koreksi = addendum (versi baru, alasan, pelaku)
CREATE TABLE IF NOT EXISTS dps.summary (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL UNIQUE REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING','FINAL','AMENDED')), current_version integer NOT NULL DEFAULT 1,
  pathway varchar(16) NOT NULL DEFAULT 'REGULER', created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS dps.summary_version (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), summary_id uuid NOT NULL REFERENCES dps.summary(id), version_no integer NOT NULL,
  sections jsonb NOT NULL DEFAULT '{}'::jsonb, sources jsonb NOT NULL DEFAULT '{}'::jsonb, header jsonb NOT NULL DEFAULT '{}'::jsonb,
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','PENDING','FINAL','SUPERSEDED')),
  amendment_reason text, edited_by integer REFERENCES users(id) ON DELETE SET NULL, edited_at timestamptz NOT NULL DEFAULT now(),
  submitted_by integer REFERENCES users(id) ON DELETE SET NULL, submitted_at timestamptz,
  signed_by integer REFERENCES users(id) ON DELETE SET NULL, signed_at timestamptz, sign_hash varchar(64), resume_note_id uuid,
  UNIQUE (summary_id, version_no));
-- Serah terima dokumen (FR-023, Permenkes 24/2022 ps. 26)
CREATE TABLE IF NOT EXISTS dps.delivery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), version_id uuid NOT NULL REFERENCES dps.summary_version(id),
  recipient varchar(20) NOT NULL, relation varchar(60) NOT NULL DEFAULT '', method varchar(12) NOT NULL DEFAULT 'CETAK', documents text[] NOT NULL DEFAULT '{}',
  note text NOT NULL DEFAULT '', delivered_by integer REFERENCES users(id) ON DELETE SET NULL, delivered_at timestamptz NOT NULL DEFAULT now());

-- Tindak lanjut (FR-025): kontrol (tertaut SKDP reg.control_letter), rujukan, rehabilitasi, home care, pemeriksaan
CREATE TABLE IF NOT EXISTS dps.followup (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  kind varchar(10) NOT NULL CHECK (kind IN ('KONTROL','RUJUKAN','REHAB','HOMECARE','PERIKSA','LAIN')), target varchar(200) NOT NULL DEFAULT '',
  scheduled_date date, instruction text NOT NULL DEFAULT '', letter_id uuid, status varchar(10) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','SCHEDULED','DONE','NO_SHOW','CANCELLED')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_dps_fu_enc ON dps.followup (encounter_id);

-- Jejak audit domain (BR-024): append-only
CREATE TABLE IF NOT EXISTS dps.log (
  id bigserial PRIMARY KEY, encounter_id uuid, entity varchar(20) NOT NULL, entity_id varchar(60), action varchar(30) NOT NULL,
  old_value jsonb, new_value jsonb, reason text, actor_id integer REFERENCES users(id) ON DELETE SET NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_dps_log_enc ON dps.log (encounter_id, at DESC);

-- Agregat DP per episode tetap di mpp.discharge_plan (satu baris per encounter) — kolom tambahan aditif
ALTER TABLE mpp.discharge_plan ADD COLUMN IF NOT EXISTS complexity varchar(8);
ALTER TABLE mpp.discharge_plan ADD COLUMN IF NOT EXISTS dp_status varchar(24);
`;

/* Pengaturan awal (bab 6.3, 6.9). Batas usia = segmentasi operasional, bukan batas wajib akreditasi (dapat diubah). */
export const DPS_SETTING = {
  age_groups: [['NEONATUS', 'Neonatus', 0, 28], ['BAYI', 'Bayi', 29, 364], ['ANAK', 'Anak', 365, 6574], ['DEWASA', 'Dewasa', 6575, 21914], ['GERIATRI', 'Geriatri', 21915, 99999]],
  screening_hours: 24,
  require_summary_before_discharge: false,
  readiness_required: ['klinis', 'obat', 'edukasi', 'caregiver', 'alat', 'followup', 'transport'],
};

/* Rule seed (bab 6.5 + mapping OC000055 bab 10.4). logic memakai format evalLogic (lib/ppi-logic.js) atas fakta skrining.
   [code, nama, logic, complexity, aksi/alasan, domain asesmen, kode kriteria SATUSEHAT | null] */
export const DPS_RULES = [
  ['GERIATRI', 'Usia ≥ 60 tahun (geriatri)', { eq: { k: 'age_group', v: 'GERIATRI' } }, 'ENHANCED', 'Asesmen frailty, ADL, kognitif, polifarmasi, jatuh & caregiver', ['fungsi', 'caregiver', 'obat'], '105436006'],
  ['NEO_ANAK', 'Neonatus / bayi / anak', { in: { k: 'age_group', v: ['NEONATUS', 'BAYI', 'ANAK'] } }, 'ENHANCED', 'Skrining spesifik usia: nutrisi/ASI, tumbuh kembang, imunisasi, edukasi orang tua', ['nutrisi', 'caregiver'], null],
  ['HOME_O2', 'Butuh oksigen di rumah', { any: ['home_o2'] }, 'COMPLEX', 'Asesmen alat medis rumah (oksigen) & pelatihan caregiver', ['alat', 'caregiver', 'rumah'], 'OV000072'],
  ['TRACH_SUCTION', 'Trakeostomi / suction', { any: ['trach', 'suction'] }, 'COMPLEX', 'Asesmen home care kompleks', ['alat', 'caregiver', 'rumah', 'layanan'], 'OV000072'],
  ['ADL_TOTAL_NO_CG', 'ADL ketergantungan total tanpa caregiver', { and: [{ eq: { k: 'adl', v: 'total' } }, { eq: { k: 'caregiver', v: 'tidak' } }] }, 'COMPLEX', 'Hambatan pulang tinggi — koordinasi MPP', ['caregiver', 'rumah', 'fungsi'], '443430002'],
  ['ADL_TOTAL', 'ADL ketergantungan total', { eq: { k: 'adl', v: 'total' } }, 'ENHANCED', 'Rencana bantuan ADL & pelatihan caregiver', ['fungsi', 'caregiver'], '443430002'],
  ['MUSKULO', 'Gangguan muskuloskeletal / mobilitas', { any: ['musculoskeletal'] }, 'ENHANCED', 'Program rehabilitasi & alat bantu', ['fungsi', 'alat', 'layanan'], '928000'],
  ['DEVICES', 'Alat terpasang saat pulang (NGT, kateter, stoma, luka)', { any: ['ngt', 'catheter', 'stoma', 'wound'] }, 'ENHANCED', 'Edukasi & supply perawatan alat/luka', ['alat', 'caregiver'], 'OV000072'],
  ['LANJUTAN', 'Pelayanan lanjutan (HD, kemoterapi, rehabilitasi, home care)', { any: ['continuing'] }, 'ENHANCED', 'Koordinasi jadwal pelayanan lanjutan', ['layanan'], 'OV000072'],
  ['HIGH_ALERT', 'Obat high-alert / insulin pulang', { any: ['high_alert_med', 'insulin'] }, 'ENHANCED', 'Wajib konseling obat & rekonsiliasi pulang', ['obat'], null],
  ['DETERIORASI', 'Perburukan klinis (EWS sedang–tinggi)', { in: { k: 'ews', v: ['SEDANG', 'TINGGI', 'KRITIS'] } }, 'ENHANCED', 'Minta asesmen ulang rencana pulang', ['klinis'], null],
  ['KOGNITIF', 'Gangguan kognitif / sulit memahami', { any: ['cognitive'] }, 'ENHANCED', 'Edukasi kepada caregiver & teach-back', ['caregiver'], null],
  ['TRANSPORT', 'Butuh brankar/ambulans saat pulang', { in: { k: 'transport', v: ['brankar', 'ambulans'] } }, 'ENHANCED', 'Rencanakan transportasi sesuai kondisi (AKP 6)', ['transport'], null],
];

/* Nilai kriteria SATUSEHAT OC000055 (Playbook Rawat Inap v6.0) — hanya nilai resmi; kategori internal tidak dikirim (BR-007). */
export const SS_CRITERIA = {
  '105436006': ['http://snomed.info/sct', 'Elderly person'],
  '928000': ['http://snomed.info/sct', 'Musculoskeletal disorder'],
  OV000072: ['http://terminology.kemkes.go.id/CodeSystem/clinical-term', 'Pasien dengan perawatan berkelanjutan atau panjang'],
  '443430002': ['http://snomed.info/sct', 'Requires assistance with all daily activities'],
  OV000073: ['http://terminology.kemkes.go.id/CodeSystem/clinical-term', 'Tidak masuk kriteria'],
};
