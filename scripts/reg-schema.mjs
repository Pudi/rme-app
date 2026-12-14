/* Skema modul Pendaftaran Pasien Terintegrasi (Blueprint v1.0, bab 6).
   Mengikuti DDL blueprint (schema reg / integ / audit, PK UUID, timestamptz) dengan penyesuaian:
   - kolom aktor (created_by, approved_by, actor_id, ...) bertipe INTEGER + FK ke users(id),
     sesuai catatan 6.3 "tambahkan FK ke master user" (user aplikasi memakai id integer);
   - kolom tambahan bersifat aditif (asal kedatangan, alasan identitas sementara, dll.);
   - counter per-scope untuk nomor RM/registrasi/antrean (catatan 6.3: concurrency-safe, bukan MAX()+1);
   - master sederhana poliklinik & penjamin (akan diganti master Healthcare Services).
   Semua idempoten (IF NOT EXISTS) agar aman dijalankan berulang. */
export const REG_SCHEMA = `
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE SCHEMA IF NOT EXISTS reg;
CREATE SCHEMA IF NOT EXISTS integ;
CREATE SCHEMA IF NOT EXISTS audit;

CREATE TABLE IF NOT EXISTS reg.patient (
  patient_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  full_name varchar(200) NOT NULL, birth_date date, gender_code varchar(20),
  birth_place varchar(120), deceased boolean NOT NULL DEFAULT false,
  patient_status varchar(20) NOT NULL DEFAULT 'active'
    CHECK (patient_status IN ('active','temporary','merged','inactive')),
  verification_status varchar(24) NOT NULL DEFAULT 'unverified'
    CHECK (verification_status IN ('unverified','pending','verified','needs_review')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by integer REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  merged_into_patient_id uuid REFERENCES reg.patient(patient_id),
  CHECK ((patient_status = 'merged' AND merged_into_patient_id IS NOT NULL)
      OR (patient_status <> 'merged' AND merged_into_patient_id IS NULL))
);
ALTER TABLE reg.patient ADD COLUMN IF NOT EXISTS mrn varchar(20);
ALTER TABLE reg.patient ADD COLUMN IF NOT EXISTS mother_name varchar(200);
CREATE UNIQUE INDEX IF NOT EXISTS uq_patient_mrn ON reg.patient (mrn) WHERE mrn IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_patient_name_trgm ON reg.patient USING gin (lower(full_name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_patient_birth ON reg.patient (birth_date);

CREATE TABLE IF NOT EXISTS reg.patient_identifier (
  identifier_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  identifier_system varchar(300) NOT NULL, identifier_type varchar(40) NOT NULL,
  identifier_value_encrypted bytea, identifier_value_token varchar(128) NOT NULL,
  display_masked varchar(80), issuer varchar(200), use_code varchar(20) DEFAULT 'official',
  verification_status varchar(24) NOT NULL DEFAULT 'unverified',
  source_system varchar(50) NOT NULL DEFAULT 'SIMRS',
  valid_from timestamptz NOT NULL DEFAULT now(), valid_to timestamptz,
  is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to > valid_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_identifier_active_token
  ON reg.patient_identifier (identifier_system, identifier_value_token)
  WHERE is_active = true AND verification_status <> 'entered-in-error';
CREATE INDEX IF NOT EXISTS ix_identifier_patient ON reg.patient_identifier (patient_id);

CREATE TABLE IF NOT EXISTS reg.patient_contact (
  contact_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  contact_type varchar(20) NOT NULL, value_encrypted bytea, value_token varchar(128),
  display_value varchar(100), is_primary boolean DEFAULT false, verified_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_contact_patient ON reg.patient_contact (patient_id);
CREATE TABLE IF NOT EXISTS reg.patient_address (
  address_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  use_code varchar(20) DEFAULT 'home', line_text varchar(300),
  city_code varchar(30), district_code varchar(30), village_code varchar(30),
  province_code varchar(30), postal_code varchar(12), country_code char(2) DEFAULT 'ID',
  is_primary boolean DEFAULT true, updated_at timestamptz DEFAULT now()
);
ALTER TABLE reg.patient_address ADD COLUMN IF NOT EXISTS city_text varchar(120);
CREATE INDEX IF NOT EXISTS ix_address_patient ON reg.patient_address (patient_id);

CREATE TABLE IF NOT EXISTS reg.biometric_enrollment (
  enrollment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  modality varchar(24) NOT NULL CHECK (modality IN ('fingerprint','face','other')),
  template_vault_ref varchar(300) NOT NULL, template_version varchar(40) NOT NULL,
  device_vendor varchar(100), device_id varchar(100),
  consent_status varchar(20) NOT NULL CHECK (consent_status IN ('granted','withdrawn','expired')),
  consent_record_ref varchar(200), purpose_code varchar(40) NOT NULL,
  enrolled_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz,
  revoked_at timestamptz, enrollment_status varchar(20) NOT NULL DEFAULT 'active'
    CHECK (enrollment_status IN ('active','revoked','expired','failed'))
);
CREATE INDEX IF NOT EXISTS ix_bio_active ON reg.biometric_enrollment (patient_id, modality)
  WHERE enrollment_status = 'active' AND consent_status = 'granted';

CREATE TABLE IF NOT EXISTS reg.registration (
  registration_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_number varchar(40) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  registration_channel varchar(20) NOT NULL
    CHECK (registration_channel IN ('kiosk','web','mobile','admission_desk','igd_desk','integration')),
  visit_type varchar(24) NOT NULL
    CHECK (visit_type IN ('outpatient','emergency','inpatient','control','other')),
  registration_status varchar(20) NOT NULL DEFAULT 'draft',
  arrival_at timestamptz, registered_at timestamptz, service_date date NOT NULL,
  organization_code varchar(50) NOT NULL, location_code varchar(50),
  department_code varchar(50), clinic_code varchar(50), practitioner_code varchar(80),
  payer_code varchar(40), referral_number varchar(80),
  identity_method varchar(24) NOT NULL DEFAULT 'manual',
  identity_verified_by integer REFERENCES users(id) ON DELETE SET NULL, identity_verified_at timestamptz,
  temporary_identity boolean NOT NULL DEFAULT false, notes text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by integer REFERENCES users(id) ON DELETE SET NULL,
  CHECK (NOT temporary_identity OR visit_type = 'emergency')
);
ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS arrival_source varchar(40);
ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS temp_reason text;
ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS cancel_reason text;
CREATE INDEX IF NOT EXISTS ix_reg_patient_date ON reg.registration (patient_id, service_date DESC);
CREATE INDEX IF NOT EXISTS ix_reg_date ON reg.registration (service_date, clinic_code);

CREATE TABLE IF NOT EXISTS reg.encounter (
  encounter_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES reg.registration(registration_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_number varchar(40) NOT NULL UNIQUE, encounter_class varchar(30) NOT NULL,
  service_type_code varchar(50), status varchar(24) NOT NULL DEFAULT 'planned',
  period_start timestamptz, period_end timestamptz,
  organization_code varchar(50) NOT NULL, location_code varchar(50),
  practitioner_ihs_number varchar(80), satusehat_encounter_id varchar(100),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end IS NULL OR period_start IS NULL OR period_end >= period_start)
);
CREATE INDEX IF NOT EXISTS ix_enc_patient_period ON reg.encounter (patient_id, period_start DESC);
CREATE INDEX IF NOT EXISTS ix_enc_registration ON reg.encounter (registration_id);
-- v0.11.2: triase IGD (Emergency Severity Index 1–5), dapat diperbarui petugas triase
ALTER TABLE reg.encounter ADD COLUMN IF NOT EXISTS triage_level SMALLINT CHECK (triage_level BETWEEN 1 AND 5);
ALTER TABLE reg.encounter ADD COLUMN IF NOT EXISTS triage_at TIMESTAMPTZ;
ALTER TABLE reg.encounter ADD COLUMN IF NOT EXISTS triage_by INTEGER REFERENCES users(id) ON DELETE SET NULL;
-- v0.81.3: status meninggal pada master pasien (waktu, sebab, episode asal) — diisi dari disposisi Meninggal
ALTER TABLE reg.patient ADD COLUMN IF NOT EXISTS deceased_at TIMESTAMPTZ;
ALTER TABLE reg.patient ADD COLUMN IF NOT EXISTS deceased_cause TEXT;
ALTER TABLE reg.patient ADD COLUMN IF NOT EXISTS deceased_encounter_id UUID;

CREATE TABLE IF NOT EXISTS reg.queue_ticket (
  queue_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registration_id uuid NOT NULL REFERENCES reg.registration(registration_id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id),
  queue_date date NOT NULL, organization_code varchar(50) NOT NULL,
  location_code varchar(50) NOT NULL, service_point_code varchar(50) NOT NULL,
  queue_type varchar(24) NOT NULL, queue_number varchar(20) NOT NULL,
  queue_sequence integer NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'waiting',
  issued_at timestamptz NOT NULL DEFAULT now(), called_at timestamptz, completed_at timestamptz,
  UNIQUE (organization_code, location_code, service_point_code, queue_date, queue_type, queue_sequence),
  UNIQUE (organization_code, location_code, service_point_code, queue_date, queue_type, queue_number)
);
CREATE INDEX IF NOT EXISTS ix_queue_worklist ON reg.queue_ticket (queue_date, service_point_code, status, queue_sequence);
CREATE TABLE IF NOT EXISTS reg.queue_event (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  queue_id uuid NOT NULL REFERENCES reg.queue_ticket(queue_id),
  event_type varchar(24) NOT NULL, event_at timestamptz NOT NULL DEFAULT now(),
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, note text
);

CREATE TABLE IF NOT EXISTS reg.patient_merge_history (
  merge_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  survivor_patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  merged_patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  reason_code varchar(40) NOT NULL, reason_text text, approved_by integer NOT NULL REFERENCES users(id),
  merged_at timestamptz NOT NULL DEFAULT now(), reversal_at timestamptz,
  CHECK (survivor_patient_id <> merged_patient_id)
);

/* counter per scope (nomor RM, registrasi, encounter, antrean, identitas sementara):
   INSERT .. ON CONFLICT DO UPDATE .. RETURNING bersifat atomik & aman untuk transaksi paralel */
CREATE TABLE IF NOT EXISTS reg.counter (scope varchar(200) PRIMARY KEY, value bigint NOT NULL DEFAULT 0, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS reg.clinic (
  code varchar(50) PRIMARY KEY, name varchar(120) NOT NULL, queue_prefix varchar(4) NOT NULL,
  location_code varchar(50) NOT NULL DEFAULT 'RJ', service_type varchar(24) NOT NULL DEFAULT 'outpatient',
  satusehat_location_id varchar(100), is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS reg.payer (
  code varchar(40) PRIMARY KEY, name varchar(120) NOT NULL, needs_referral boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS integ.satusehat_integration_log (
  integration_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_type varchar(30) NOT NULL, local_resource_type varchar(30) NOT NULL,
  local_resource_id uuid NOT NULL, operation varchar(12) NOT NULL,
  endpoint_code varchar(100) NOT NULL, idempotency_key varchar(160) NOT NULL UNIQUE,
  request_payload_redacted jsonb, response_status integer,
  response_payload_redacted jsonb, external_resource_id varchar(120),
  correlation_id uuid NOT NULL DEFAULT gen_random_uuid(),
  status varchar(20) NOT NULL DEFAULT 'queued',
  attempt_count integer NOT NULL DEFAULT 0, next_retry_at timestamptz,
  last_error_code varchar(100), last_error_message text,
  created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz
);
CREATE INDEX IF NOT EXISTS ix_integration_worker ON integ.satusehat_integration_log (status, next_retry_at, created_at);
CREATE INDEX IF NOT EXISTS ix_integration_local ON integ.satusehat_integration_log (local_resource_type, local_resource_id);

CREATE TABLE IF NOT EXISTS audit.access_event (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  action_code varchar(60) NOT NULL, subject_patient_id uuid REFERENCES reg.patient(patient_id),
  resource_type varchar(50), resource_id uuid, purpose_code varchar(50),
  outcome varchar(20) NOT NULL, source_channel varchar(30),
  occurred_at timestamptz NOT NULL DEFAULT now(), correlation_id uuid,
  detail_redacted jsonb
);
CREATE INDEX IF NOT EXISTS ix_audit_patient_time ON audit.access_event (subject_patient_id, occurred_at DESC);
`;

// Master awal (dapat diubah; nantinya dari master Healthcare Services)
export const CLINICS = [
  ['IGD', 'Instalasi Gawat Darurat', 'G', 'IGD', 'emergency'],
  ['INT', 'Penyakit Dalam', 'A', 'RJ', 'outpatient'],
  ['ANA', 'Anak', 'B', 'RJ', 'outpatient'],
  ['BED', 'Bedah Umum', 'C', 'RJ', 'outpatient'],
  ['OBG', 'Kebidanan & Kandungan', 'D', 'RJ', 'outpatient'],
  ['SAR', 'Saraf', 'E', 'RJ', 'outpatient'],
  ['JAN', 'Jantung & Pembuluh Darah', 'F', 'RJ', 'outpatient'],
  ['PAR', 'Paru', 'H', 'RJ', 'outpatient'],
  ['MAT', 'Mata', 'J', 'RJ', 'outpatient'],
  ['THT', 'THT-KL', 'K', 'RJ', 'outpatient'],
  ['KUL', 'Kulit & Kelamin', 'L', 'RJ', 'outpatient'],
  ['ORT', 'Orthopaedi', 'M', 'RJ', 'outpatient'],
  ['URO', 'Urologi', 'N', 'RJ', 'outpatient'],
  ['GIG', 'Gigi & Mulut', 'P', 'RJ', 'outpatient'],
  ['JIW', 'Jiwa', 'Q', 'RJ', 'outpatient'],
  ['REH', 'Rehabilitasi Medik', 'R', 'RJ', 'outpatient'],
];
export const PAYERS = [
  ['UMUM', 'Umum / Pribadi', false],
  ['BPJS', 'BPJS Kesehatan', true],
  ['ASURANSI', 'Asuransi Lain', false],
  ['PERUSAHAAN', 'Perusahaan / Kontraktor', false],
];
