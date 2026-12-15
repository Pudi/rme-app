/* Medical Device Connectivity (MDC, v0.90.0) — konektivitas alat medis ke RME.
   - mdc.connection : konfigurasi koneksi per UNIT alat (cws.device_unit) — domain, protokol, transport, ID stasiun, pemetaan kode, token gateway (hash)
   - mdc.session    : "pilih alat" di RME pasien aktif → alat terikat ke episode (dan order penunjang) sampai selesai/kedaluwarsa
   - mdc.message    : setiap pesan yang diterima (mentah + hasil parse + nasib: tersimpan/ditinjau/ditolak) — jejak audit integrasi
   - mdc.imaging_study : studi DICOM yang tersedia di PACS untuk order radiologi (FHIR ImagingStudy)
   Migrasi additive & idempoten; tidak menyentuh data alkes yang sudah ada. */
export const MDC_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS mdc;
CREATE TABLE IF NOT EXISTS mdc.connection (
  unit_id uuid PRIMARY KEY REFERENCES cws.device_unit(id),
  domain varchar(8) NOT NULL DEFAULT 'VITAL' CHECK (domain IN ('VITAL','LAB','RAD','EKG')),
  protocol varchar(8) NOT NULL DEFAULT 'HL7V2' CHECK (protocol IN ('HL7V2','ASTM','FHIR','DICOM','JSON')),
  transport varchar(10) NOT NULL DEFAULT 'GATEWAY' CHECK (transport IN ('GATEWAY','MLLP','SERIAL','TCP','DICOM','HTTP')),
  station_id varchar(64), host varchar(160) NOT NULL DEFAULT '', port integer,
  mode varchar(8) NOT NULL DEFAULT 'AUTO' CHECK (mode IN ('AUTO','REVIEW')),
  simulator boolean NOT NULL DEFAULT false, enabled boolean NOT NULL DEFAULT true,
  mapping jsonb NOT NULL DEFAULT '[]', viewer_url text NOT NULL DEFAULT '', session_minutes smallint NOT NULL DEFAULT 120,
  token_hash varchar(64), token_hint varchar(16), token_at timestamptz,
  last_seen_at timestamptz, last_message_at timestamptz, last_error text, last_error_at timestamptz, msg_count integer NOT NULL DEFAULT 0,
  gateway_info jsonb NOT NULL DEFAULT '{}', notes text NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdc_station ON mdc.connection (upper(station_id)) WHERE station_id IS NOT NULL AND station_id <> '';
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdc_token ON mdc.connection (token_hash) WHERE token_hash IS NOT NULL;

CREATE TABLE IF NOT EXISTS mdc.session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), unit_id uuid NOT NULL REFERENCES cws.device_unit(id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  order_id uuid REFERENCES cws.service_order(id),
  status varchar(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  started_by integer REFERENCES users(id) ON DELETE SET NULL, started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  ended_by integer REFERENCES users(id) ON DELETE SET NULL, ended_at timestamptz, end_reason varchar(40));
-- Observasi klinis petugas yang tidak diukur alat (ACVPU, O₂ tambahan) — ikut ke setiap pembacaan agar skor EWS lengkap (berlaku 60 menit)
ALTER TABLE mdc.session ADD COLUMN IF NOT EXISTS context jsonb NOT NULL DEFAULT '{}';
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdc_session_active ON mdc.session (unit_id) WHERE status = 'active';
CREATE INDEX IF NOT EXISTS ix_mdc_session_enc ON mdc.session (encounter_id, started_at DESC);

CREATE TABLE IF NOT EXISTS mdc.message (
  id bigserial PRIMARY KEY, unit_id uuid REFERENCES cws.device_unit(id), session_id uuid REFERENCES mdc.session(id),
  protocol varchar(8) NOT NULL, kind varchar(10) NOT NULL DEFAULT 'RESULT', control_id varchar(90),
  raw text, parsed jsonb, encounter_id uuid, patient_id uuid, order_id uuid,
  status varchar(10) NOT NULL DEFAULT 'received' CHECK (status IN ('received','applied','review','rejected','error')),
  note text, target jsonb, simulated boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now(), applied_at timestamptz, applied_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdc_msg_ctrl ON mdc.message (unit_id, control_id) WHERE control_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_mdc_msg_unit ON mdc.message (unit_id, received_at DESC);
CREATE INDEX IF NOT EXISTS ix_mdc_msg_enc ON mdc.message (encounter_id, received_at DESC) WHERE encounter_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_mdc_msg_review ON mdc.message (status, received_at DESC) WHERE status IN ('review','error');

CREATE TABLE IF NOT EXISTS mdc.imaging_study (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), study_uid varchar(64) NOT NULL UNIQUE,
  order_id uuid REFERENCES cws.service_order(id), item_id uuid REFERENCES cws.service_order_item(id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id), patient_id uuid REFERENCES reg.patient(patient_id), unit_id uuid REFERENCES cws.device_unit(id),
  accession varchar(40), modality varchar(20) NOT NULL DEFAULT '', description text NOT NULL DEFAULT '', series_count integer, instance_count integer,
  study_at timestamptz, viewer_url text, message_id bigint, received_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mdc_study_order ON mdc.imaging_study (order_id);
`;
