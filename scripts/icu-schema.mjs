/* Observasi Intensif & Alat Bantu Napas (v0.91.0) — schema `icu`.
   Tidak membuat repositori tandingan:
   - pasien/episode: reg.patient / reg.encounter; lokasi & ruang asal: rwm.assignment (Bed Management)
   - TTV inti (TD, nadi, suhu, RR, SpO₂, kesadaran) & EWS: cws.vital_sign — icu.obs hanya parameter intensif tambahan (GDA, VTE, MV, P.Peak, Ramsay, pupil)
   - pemberian obat: imms.administration (Obat & Farmasi); icu.med_note hanya keterangan titrasi/volume per item resep
   - transfusi via BDRS: cws.blood_unit; icu.transfusion hanya untuk darah yang tidak tercatat di BDRS
   - surveilans VAP: ppi.episode (dibuat otomatis saat ventilasi invasif dimulai)
   Semua DDL additive & idempoten; koreksi = status ENTERED_IN_ERROR + alasan (tidak ada DELETE). */
export const ICU_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS icu;

CREATE TABLE IF NOT EXISTS icu.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Episode rawat intensif dalam satu kunjungan (bisa > 1 bila keluar-masuk ICU)
CREATE TABLE IF NOT EXISTS icu.stay (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  unit_kind varchar(6) NOT NULL CHECK (unit_kind IN ('ICU','ICCU','PICU','NICU','HCU')), ward_id uuid, ward_name varchar(160) NOT NULL DEFAULT '',
  origin varchar(160) NOT NULL DEFAULT '', admit_at timestamptz NOT NULL, admit_priority varchar(2), admit_reason text NOT NULL DEFAULT '',
  discharge_at timestamptz, discharge_to varchar(12), discharge_note text NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CLOSED','ENTERED_IN_ERROR')), error_reason varchar(300),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, closed_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (discharge_at IS NULL OR discharge_at >= admit_at));
CREATE UNIQUE INDEX IF NOT EXISTS uq_icu_stay_active ON icu.stay (encounter_id) WHERE status = 'ACTIVE';
CREATE INDEX IF NOT EXISTS ix_icu_stay_enc ON icu.stay (encounter_id, admit_at);
CREATE INDEX IF NOT EXISTS ix_icu_stay_time ON icu.stay (admit_at, discharge_at);

-- Episode alat bantu napas (Form Pengkajian Penggunaan Alat Bantu Pernafasan). Perawat boleh mengisi; dokter memvalidasi (TTD + QR).
CREATE TABLE IF NOT EXISTS icu.resp_support (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  stay_id uuid REFERENCES icu.stay(id), kind varchar(10) NOT NULL CHECK (kind IN ('INVASIVE','NIV','HFNC')),
  indications text[] NOT NULL DEFAULT '{}', indication_other varchar(300) NOT NULL DEFAULT '', diagnosis_text varchar(500) NOT NULL DEFAULT '',
  airway varchar(12) CHECK (airway IS NULL OR airway IN ('ETT','TRAKEOSTOMI')), airway_facility varchar(12) CHECK (airway_facility IS NULL OR airway_facility IN ('RSUD','RS_PERUJUK')),
  airway_at timestamptz, start_at timestamptz NOT NULL, technique varchar(12) NOT NULL DEFAULT 'CONTINUOUS' CHECK (technique IN ('CONTINUOUS','REINSTALLED')),
  reinstall_of uuid REFERENCES icu.resp_support(id), extubation_at timestamptz, end_at timestamptz, end_reason varchar(300) NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '', prolong_eval text NOT NULL DEFAULT '', prolong_eval_at timestamptz, prolong_eval_by integer REFERENCES users(id) ON DELETE SET NULL,
  status varchar(18) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','VALIDATED','ENTERED_IN_ERROR')), error_reason varchar(300),
  validated_by integer REFERENCES users(id) ON DELETE SET NULL, validated_at timestamptz, sign_hash varchar(64), verify_token varchar(40),
  ppi_episode_id uuid, created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at IS NULL OR end_at >= start_at), CHECK (extubation_at IS NULL OR airway_at IS NULL OR extubation_at >= airway_at));
CREATE INDEX IF NOT EXISTS ix_icu_resp_enc ON icu.resp_support (encounter_id, start_at);
CREATE INDEX IF NOT EXISTS ix_icu_resp_open ON icu.resp_support (kind) WHERE end_at IS NULL AND status <> 'ENTERED_IN_ERROR';
ALTER TABLE icu.resp_support ADD COLUMN IF NOT EXISTS ppi_auto boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS uq_icu_resp_open ON icu.resp_support (encounter_id) WHERE end_at IS NULL AND status <> 'ENTERED_IN_ERROR';
CREATE UNIQUE INDEX IF NOT EXISTS uq_icu_resp_token ON icu.resp_support (verify_token) WHERE verify_token IS NOT NULL;

-- Setting alat (mode/submode + parameter), boleh berulang
CREATE TABLE IF NOT EXISTS icu.vent_setting (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), support_id uuid NOT NULL REFERENCES icu.resp_support(id), encounter_id uuid NOT NULL,
  device varchar(6) NOT NULL CHECK (device IN ('VENT','NIV','HFNC')), mode varchar(12) NOT NULL, submode varchar(12),
  params jsonb NOT NULL DEFAULT '{}'::jsonb, recorded_at timestamptz NOT NULL, note varchar(300) NOT NULL DEFAULT '', source_type varchar(10) NOT NULL DEFAULT 'MANUAL',
  status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_set_enc ON icu.vent_setting (encounter_id, recorded_at DESC);
CREATE INDEX IF NOT EXISTS ix_icu_set_sup ON icu.vent_setting (support_id, recorded_at DESC);

-- Parameter observasi intensif tambahan (TTV inti tetap di cws.vital_sign)
CREATE TABLE IF NOT EXISTS icu.obs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL,
  measured_at timestamptz NOT NULL, gda numeric(6,1), vte numeric(7,1), mv numeric(5,1), ppeak numeric(5,1),
  ramsay smallint CHECK (ramsay IS NULL OR ramsay BETWEEN 1 AND 6),
  pupil_l numeric(3,1), pupil_r numeric(3,1), reflex_l varchar(1), reflex_r varchar(1), note varchar(300) NOT NULL DEFAULT '',
  status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_obs_enc ON icu.obs (encounter_id, measured_at DESC);

-- Keterangan titrasi/volume per item resep (pemberian tetap dicatat di Obat & Farmasi)
CREATE TABLE IF NOT EXISTS icu.med_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  rx_item_id uuid REFERENCES cws.prescription_item(id), drug_name text NOT NULL, dose_route varchar(160) NOT NULL DEFAULT '', note varchar(500) NOT NULL DEFAULT '',
  volume_ml numeric(7,1) CHECK (volume_ml IS NULL OR volume_ml >= 0), noted_at timestamptz NOT NULL,
  status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_med_enc ON icu.med_note (encounter_id, noted_at DESC);

-- Transfusi yang TIDAK lewat BDRS (mis. darah dari UTD/RS lain); transfusi BDRS dibaca dari cws.blood_unit
CREATE TABLE IF NOT EXISTS icu.transfusion (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  component varchar(6) NOT NULL, volume_ml numeric(7,1) NOT NULL CHECK (volume_ml > 0), given_at timestamptz NOT NULL, bag_no varchar(40) NOT NULL DEFAULT '',
  note varchar(300) NOT NULL DEFAULT '', status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_trf_enc ON icu.transfusion (encounter_id, given_at DESC);

-- Balance cairan: entri input/output (ml) + berat badan per hari observasi
CREATE TABLE IF NOT EXISTS icu.fluid (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  recorded_at timestamptz NOT NULL, direction varchar(3) NOT NULL CHECK (direction IN ('IN','OUT')), category varchar(12) NOT NULL,
  volume_ml numeric(7,1) NOT NULL CHECK (volume_ml >= 0), note varchar(300) NOT NULL DEFAULT '',
  status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_fluid_enc ON icu.fluid (encounter_id, recorded_at);
CREATE TABLE IF NOT EXISTS icu.fluid_day (
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), obs_date date NOT NULL, weight_kg numeric(5,1) CHECK (weight_kg IS NULL OR weight_kg > 0),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (encounter_id, obs_date));

-- Penyelesaian lembar observasi harian + TTD pasien/keluarga
CREATE TABLE IF NOT EXISTS icu.signoff (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), obs_date date NOT NULL,
  signer_name varchar(120) NOT NULL, signer_relation varchar(40) NOT NULL, signature text, nurse_id integer REFERENCES users(id) ON DELETE SET NULL,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb, doc_hash varchar(64) NOT NULL, signed_at timestamptz NOT NULL DEFAULT now(),
  status varchar(18) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ENTERED_IN_ERROR')), error_reason varchar(300));
CREATE UNIQUE INDEX IF NOT EXISTS uq_icu_signoff_day ON icu.signoff (encounter_id, obs_date) WHERE status = 'FINAL';

-- Jejak audit (append-only)
CREATE TABLE IF NOT EXISTS icu.log (
  id bigserial PRIMARY KEY, encounter_id uuid, resource varchar(20) NOT NULL, resource_id uuid, action varchar(30) NOT NULL,
  before jsonb, after jsonb, reason varchar(300), actor_id integer REFERENCES users(id) ON DELETE SET NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_icu_log_enc ON icu.log (encounter_id, at DESC);
`;

/* Konfigurasi bawaan — semua angka = ASUMSI kerja, verified:false sampai disahkan Komite Medis/Keperawatan & Tim Casemix */
export const ICU_SETTING = {
  verified: false,
  day_start: '07:00',                 // pergantian hari lembar observasi & balance cairan (asumsi kebiasaan ICU: 07.00–07.00)
  balance: { ICU: [5, 15], ICCU: [5, 15], HCU: [5, 15], PICU: [5, 15], NICU: [5, 15] }, // [AM ml/kg/hari, IWL ml/kg/hari] — form RS; anak/neonatus perlu disesuaikan
  obs_min_per_day: 6,                 // minimal catatan TTV per hari rawat intensif untuk kelengkapan klaim
  setting_max_gap_h: 24,              // minimal satu catatan setting alat per 24 jam pemakaian
  prolong_hours: 72,                  // > 72 jam → wajib evaluasi ventilator prolong (form RS)
  resume_keyword: true,               // cek resume medis menyebut ventilator/NIV/HFNC
};
