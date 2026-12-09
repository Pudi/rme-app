/* ORMS — Integrated Multidisciplinary Surgical Management (Blueprint IMSMP/ORMS v1.0).
   Model domain: Encounter → Surgical Care Episode (SCE) → Surgical Case (satu sesi di kamar operasi) → Surgical Procedure (per operator/KSM).
   Seluruh migrasi additive & idempoten. Event timeline append-only (tidak bisa diubah/dihapus). */
export const ORMS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS orms;
CREATE TABLE IF NOT EXISTS orms.room (
  code varchar(12) PRIMARY KEY, name varchar(80) NOT NULL, kind varchar(10) NOT NULL DEFAULT 'OR' CHECK (kind IN ('OR','PACU')),
  specialty varchar(80) NOT NULL DEFAULT '', open_time time NOT NULL DEFAULT '07:00', close_time time NOT NULL DEFAULT '21:00',
  turnover_min smallint NOT NULL DEFAULT 30, emergency_ready boolean NOT NULL DEFAULT false,
  status varchar(12) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','MAINTENANCE','INACTIVE')), note varchar(300),
  sort smallint NOT NULL DEFAULT 0, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE SEQUENCE IF NOT EXISTS orms.seq;
-- Permintaan operasi dari encounter aktif RWJ/IGD/RWI. Asal (source) & urgensi terpisah dari jalur pelayanan (blueprint 5.2)
CREATE TABLE IF NOT EXISTS orms.request (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(24) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  source varchar(4) NOT NULL CHECK (source IN ('RWJ','IGD','RWI')), source_unit varchar(120) NOT NULL DEFAULT '',
  urgency varchar(12) NOT NULL DEFAULT 'ELECTIVE' CHECK (urgency IN ('EMERGENCY','URGENT','SEMI','ELECTIVE')), urgency_reason text NOT NULL DEFAULT '',
  pathway varchar(8) NOT NULL DEFAULT 'RWI' CHECK (pathway IN ('ODC','RWI','RJ')),
  diagnosis text NOT NULL DEFAULT '', diagnosis_code varchar(20), indication text NOT NULL DEFAULT '',
  procedures jsonb NOT NULL DEFAULT '[]'::jsonb, anesthesia_plan varchar(10) NOT NULL DEFAULT 'TBD' CHECK (anesthesia_plan IN ('LOCAL','REGIONAL','GENERAL','COMBINED','SEDATION','TBD')),
  est_minutes smallint NOT NULL DEFAULT 60, target_date date, needs jsonb NOT NULL DEFAULT '{}'::jsonb, note text NOT NULL DEFAULT '',
  operator_id integer REFERENCES users(id) ON DELETE SET NULL, requester_id integer REFERENCES users(id) ON DELETE SET NULL,
  status varchar(14) NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('DRAFT','SUBMITTED','CLARIFICATION','ACCEPTED','REJECTED','SCHEDULED','DONE','CANCELLED')),
  priority_by integer REFERENCES users(id) ON DELETE SET NULL, status_reason text, idempotency_key varchar(80) UNIQUE,
  version integer NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), submitted_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_orms_req_enc ON orms.request (encounter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_orms_req_queue ON orms.request (status, urgency, created_at);

-- Surgical Care Episode: grouping ORMS per encounter (tidak menggantikan encounter RME). Satu SCE aktif per encounter.
CREATE TABLE IF NOT EXISTS orms.sce (
  sce_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(24) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CLOSED')), opened_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz, closed_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_orms_sce_active ON orms.sce (encounter_id) WHERE status = 'ACTIVE';

-- Surgical Case: satu sesi operasi di satu kamar. Dokumentasi sesi (checklist, anestesi, PACU, serah terima) di level ini
CREATE TABLE IF NOT EXISTS orms.surgical_case (
  case_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(24) NOT NULL UNIQUE,
  sce_id uuid NOT NULL REFERENCES orms.sce(sce_id), request_id uuid REFERENCES orms.request(request_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  room_code varchar(12) REFERENCES orms.room(code), scheduled_start timestamptz, scheduled_end timestamptz,
  urgency varchar(12) NOT NULL DEFAULT 'ELECTIVE',
  status varchar(14) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','CONFIRMED','PREPARATION','IN_OR','SIGNED_IN','IN_PROCEDURE','SIGNED_OUT','RECOVERY','COMPLETED','ABORTED','CANCELLED')),
  anesthesia_type varchar(10) NOT NULL DEFAULT 'TBD', anesthesiologist_id integer REFERENCES users(id) ON DELETE SET NULL,
  team jsonb NOT NULL DEFAULT '[]'::jsonb, destination varchar(8) NOT NULL DEFAULT 'RWI' CHECK (destination IN ('PACU','ICU','HCU','RWI','RJ','ODC')),
  times jsonb NOT NULL DEFAULT '{}'::jsonb, prep jsonb NOT NULL DEFAULT '{}'::jsonb, anesthesia jsonb NOT NULL DEFAULT '{}'::jsonb, pacu jsonb NOT NULL DEFAULT '[]'::jsonb, handover jsonb NOT NULL DEFAULT '{}'::jsonb,
  override_reason text, override_by integer REFERENCES users(id) ON DELETE SET NULL, status_reason text,
  version integer NOT NULL DEFAULT 1, created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_orms_case_room ON orms.surgical_case (room_code, scheduled_start);
CREATE INDEX IF NOT EXISTS ix_orms_case_enc ON orms.surgical_case (encounter_id);
CREATE INDEX IF NOT EXISTS ix_orms_case_status ON orms.surgical_case (status, scheduled_start);

-- Surgical Procedure: tindakan spesifik dalam case; operator, anatomi/laterality, penandaan & laporan masing-masing
CREATE TABLE IF NOT EXISTS orms.procedure (
  procedure_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES orms.surgical_case(case_id), seq smallint NOT NULL DEFAULT 1,
  code varchar(20), name text NOT NULL, specialty varchar(80) NOT NULL DEFAULT '', region varchar(80) NOT NULL DEFAULT '',
  laterality varchar(10) NOT NULL DEFAULT 'NA' CHECK (laterality IN ('NA','RIGHT','LEFT','BILATERAL','MIDLINE')),
  operator_id integer REFERENCES users(id) ON DELETE SET NULL, assistant text NOT NULL DEFAULT '', est_minutes smallint NOT NULL DEFAULT 60,
  status varchar(14) NOT NULL DEFAULT 'PLANNED' CHECK (status IN ('PLANNED','VERIFIED','IN_PROGRESS','COMPLETED','NOT_PERFORMED','ABORTED')),
  started_at timestamptz, ended_at timestamptz, status_reason text,
  marking jsonb NOT NULL DEFAULT '{}'::jsonb, report jsonb NOT NULL DEFAULT '{}'::jsonb,
  report_status varchar(10) NOT NULL DEFAULT 'NONE' CHECK (report_status IN ('NONE','DRAFT','SIGNED')), signed_by integer REFERENCES users(id) ON DELETE SET NULL, signed_at timestamptz,
  addenda jsonb NOT NULL DEFAULT '[]'::jsonb, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_orms_proc_case ON orms.procedure (case_id, seq);

-- WHO Surgical Safety Checklist per fase; tiap jawaban beratribusi (actor + waktu)
CREATE TABLE IF NOT EXISTS orms.checklist (
  case_id uuid NOT NULL REFERENCES orms.surgical_case(case_id), phase varchar(10) NOT NULL CHECK (phase IN ('SIGN_IN','TIME_OUT','SIGN_OUT')),
  items jsonb NOT NULL DEFAULT '{}'::jsonb, note text NOT NULL DEFAULT '', status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','DONE')),
  completed_by integer REFERENCES users(id) ON DELETE SET NULL, completed_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (case_id, phase));

-- Timeline berbasis event (waktu klinis occurred_at ≠ waktu dicatat recorded_at), append-only
CREATE TABLE IF NOT EXISTS orms.event (
  id bigserial PRIMARY KEY, request_id uuid, case_id uuid, procedure_id uuid, encounter_id uuid,
  event_type varchar(32) NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), recorded_at timestamptz NOT NULL DEFAULT now(),
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, note text, payload jsonb NOT NULL DEFAULT '{}'::jsonb);
CREATE INDEX IF NOT EXISTS ix_orms_event_case ON orms.event (case_id, occurred_at);
CREATE INDEX IF NOT EXISTS ix_orms_event_req ON orms.event (request_id, occurred_at);
CREATE INDEX IF NOT EXISTS ix_orms_event_enc ON orms.event (encounter_id, occurred_at);
CREATE OR REPLACE FUNCTION orms.event_lock() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN RAISE EXCEPTION 'Jejak ORMS bersifat append-only'; END $f$;
CREATE OR REPLACE TRIGGER orms_event_lock BEFORE UPDATE OR DELETE ON orms.event FOR EACH ROW EXECUTE FUNCTION orms.event_lock();

-- v0.70 (Blueprint v2.0 Multi-Facility): satu ORMS untuk tiga gedung; Facility = gedung, Operating Room = ruang fisik di facility.
CREATE TABLE IF NOT EXISTS orms.facility (
  code varchar(12) PRIMARY KEY, name varchar(80) NOT NULL, note varchar(300) NOT NULL DEFAULT '', sort smallint NOT NULL DEFAULT 0,
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')), updated_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE orms.room ADD COLUMN IF NOT EXISTS facility varchar(12) REFERENCES orms.facility(code);
CREATE INDEX IF NOT EXISTS ix_orms_room_fac ON orms.room (facility, sort);
`;

/* Gedung/fasilitas operasi (blueprint v2.0 bab 13.1). Pola penamaan — master final disahkan pengelola IBS; seed tidak menimpa perubahan. */
export const ORMS_FACILITIES = [
  ['OR-IGD', 'OK IGD', 'Emergensi 24 jam, tim on-call', 10],
  ['OR-GDH', 'OK GDH', 'Elektif & non-elektif, ronde, turnover', 20],
  ['OR-BC', 'Bedah Central', 'Elektif lintas KSM, resource pool', 30],
];
/* Kamar bawaan (dapat diubah admin di menu Jadwal Operasi → Kamar). Seed tidak menimpa perubahan. */
export const ORMS_ROOMS = [
  ['OK-1', 'Kamar Operasi 1', 'OR', 'Bedah Umum & Digestif', '07:00', '21:00', 30, false, 10],
  ['OK-2', 'Kamar Operasi 2', 'OR', 'Orthopedi & Traumatologi', '07:00', '21:00', 40, false, 20],
  ['OK-3', 'Kamar Operasi 3', 'OR', 'Obstetri & Ginekologi', '07:00', '21:00', 30, true, 30],
  ['OK-4', 'Kamar Operasi 4 (Emergensi)', 'OR', 'Cito / Emergensi semua KSM', '00:00', '23:59', 30, true, 40],
  ['PACU', 'Ruang Pemulihan (PACU)', 'PACU', 'Pemulihan pascaanestesi', '00:00', '23:59', 0, false, 90],
];
