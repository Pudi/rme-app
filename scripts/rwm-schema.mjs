/* Skema Room & Ward Management (Blueprint RWM Final v1.0, bab 9).
   Hierarki Building → Floor → Ward → Room → Bed; schema `rwm`, PK UUID.
   Aturan integritas:
   - Patient & encounter merujuk master SIMRS (reg.patient, reg.encounter), bukan duplikasi.
   - Satu bed maksimal satu assignment aktif; satu encounter maksimal satu assignment aktif.
   - Satu reservasi aktif per bed (partial unique index) → bentrok = HTTP 409.
   - Riwayat status bed, lokasi pasien, dan audit bersifat append-only; event lewat transactional outbox.
   Tidak ada data gedung/bed yang di-seed: inventaris wajib diverifikasi fisik oleh IPSRS & Kepala Ruang. */
export const RWM_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS rwm;

CREATE TABLE IF NOT EXISTS rwm.building (
  building_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  description text NOT NULL DEFAULT '', sort_order integer NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS rwm.floor (
  floor_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), building_id uuid NOT NULL REFERENCES rwm.building(building_id),
  level integer NOT NULL, name varchar(80) NOT NULL, is_active boolean NOT NULL DEFAULT true,
  UNIQUE (building_id, level));
CREATE TABLE IF NOT EXISTS rwm.ward (
  ward_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), floor_id uuid NOT NULL REFERENCES rwm.floor(floor_id),
  code varchar(20) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  care_type varchar(20) NOT NULL DEFAULT 'inpatient' CHECK (care_type IN ('inpatient','icu','hcu','nicu','picu','isolation','maternity','perinatology','igd','observation')),
  class_code varchar(8) NOT NULL DEFAULT 'NONE' CHECK (class_code IN ('VVIP','VIP','I','II','III','NONE')),
  gender_policy varchar(8) NOT NULL DEFAULT 'mixed' CHECK (gender_policy IN ('mixed','male','female')),
  esi_zone varchar(40), is_active boolean NOT NULL DEFAULT true, notes text NOT NULL DEFAULT '',
  verified_at timestamptz, verified_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS rwm.room (
  room_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ward_id uuid NOT NULL REFERENCES rwm.ward(ward_id),
  code varchar(20) NOT NULL, name varchar(80) NOT NULL DEFAULT '',
  class_code varchar(8) CHECK (class_code IN ('VVIP','VIP','I','II','III','NONE')),
  isolation varchar(20) NOT NULL DEFAULT 'none' CHECK (isolation IN ('none','contact','droplet','airborne')),
  negative_pressure boolean NOT NULL DEFAULT false,
  gender_policy varchar(8) CHECK (gender_policy IN ('mixed','male','female')),
  is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (ward_id, code));
CREATE TABLE IF NOT EXISTS rwm.bed (
  bed_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid NOT NULL REFERENCES rwm.room(room_id),
  code varchar(20) NOT NULL, label varchar(40) NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'available' CHECK (status IN ('available','occupied','reserved','cleaning','maintenance','closed')),
  capabilities text[] NOT NULL DEFAULT '{}', is_operational boolean NOT NULL DEFAULT true,
  status_changed_at timestamptz NOT NULL DEFAULT now(), version integer NOT NULL DEFAULT 1, sort_order integer NOT NULL DEFAULT 0,
  UNIQUE (room_id, code));
CREATE INDEX IF NOT EXISTS ix_bed_status ON rwm.bed (status);
CREATE TABLE IF NOT EXISTS rwm.bed_status_history (
  history_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  from_status varchar(12), to_status varchar(12) NOT NULL, reason text, ref_type varchar(20), ref_id uuid,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_bed_hist ON rwm.bed_status_history (bed_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS rwm.bed_request (
  request_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), request_number varchar(30) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  source varchar(12) NOT NULL DEFAULT 'igd' CHECK (source IN ('igd','outpatient','transfer','elective')),
  decision varchar(12) NOT NULL DEFAULT 'admit' CHECK (decision IN ('admit','observation')),
  target_care_type varchar(20) NOT NULL, clinical_priority smallint NOT NULL CHECK (clinical_priority BETWEEN 1 AND 4),
  esi_level smallint, needs text[] NOT NULL DEFAULT '{}', isolation_need varchar(20) NOT NULL DEFAULT 'none',
  patient_gender varchar(10), class_entitlement varchar(8), class_preference varchar(8), payer_code varchar(40),
  dpjp_name varchar(120) NOT NULL DEFAULT '', clinical_notes text NOT NULL DEFAULT '',
  status varchar(12) NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','reserved','confirmed','allocated','cancelled')),
  cancel_reason text, created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_request_open_encounter ON rwm.bed_request (encounter_id) WHERE status IN ('submitted','reserved','confirmed');

CREATE TABLE IF NOT EXISTS rwm.reservation (
  reservation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  request_id uuid NOT NULL REFERENCES rwm.bed_request(request_id),
  status varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','confirmed','released','expired','converted')),
  expires_at timestamptz NOT NULL, match_score integer, match_reasons jsonb, override_reason text,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  confirmed_by integer REFERENCES users(id) ON DELETE SET NULL, confirmed_at timestamptz, closed_at timestamptz, close_reason text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_reservation_active_bed ON rwm.reservation (bed_id) WHERE status IN ('active','confirmed');
CREATE UNIQUE INDEX IF NOT EXISTS uq_reservation_active_request ON rwm.reservation (request_id) WHERE status IN ('active','confirmed');

CREATE TABLE IF NOT EXISTS rwm.assignment (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  request_id uuid REFERENCES rwm.bed_request(request_id),
  status varchar(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  end_reason varchar(12) CHECK (end_reason IN ('discharge','transfer','cancel','death','referral')),
  started_by integer REFERENCES users(id) ON DELETE SET NULL, ended_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_assignment_active_bed ON rwm.assignment (bed_id) WHERE status = 'active';
CREATE UNIQUE INDEX IF NOT EXISTS uq_assignment_active_encounter ON rwm.assignment (encounter_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS rwm.transfer (
  transfer_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), assignment_id uuid NOT NULL REFERENCES rwm.assignment(assignment_id),
  from_bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id), to_bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  reason text NOT NULL, status varchar(10) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','accepted','rejected','cancelled')),
  requested_by integer REFERENCES users(id) ON DELETE SET NULL, requested_at timestamptz NOT NULL DEFAULT now(),
  decided_by integer REFERENCES users(id) ON DELETE SET NULL, decided_at timestamptz, decision_note text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_transfer_open ON rwm.transfer (assignment_id) WHERE status = 'requested';
CREATE UNIQUE INDEX IF NOT EXISTS uq_transfer_open_dest ON rwm.transfer (to_bed_id) WHERE status = 'requested';

CREATE TABLE IF NOT EXISTS rwm.cleaning_task (
  task_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  reason varchar(20) NOT NULL DEFAULT 'discharge', status varchar(6) NOT NULL DEFAULT 'open' CHECK (status IN ('open','done')),
  opened_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz, done_by integer REFERENCES users(id) ON DELETE SET NULL, note text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cleaning_open ON rwm.cleaning_task (bed_id) WHERE status = 'open';
CREATE TABLE IF NOT EXISTS rwm.maintenance_ticket (
  ticket_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  kind varchar(12) NOT NULL DEFAULT 'maintenance' CHECK (kind IN ('maintenance','closed')),
  reason text NOT NULL, status varchar(6) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  opened_by integer REFERENCES users(id) ON DELETE SET NULL, opened_at timestamptz NOT NULL DEFAULT now(),
  closed_by integer REFERENCES users(id) ON DELETE SET NULL, closed_at timestamptz, close_note text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ticket_open ON rwm.maintenance_ticket (bed_id) WHERE status = 'open';

CREATE TABLE IF NOT EXISTS rwm.audit_event (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  action varchar(40) NOT NULL, entity varchar(20) NOT NULL, entity_id uuid, patient_id uuid,
  detail jsonb, occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_rwm_audit_time ON rwm.audit_event (occurred_at DESC);
CREATE TABLE IF NOT EXISTS rwm.outbox (
  event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), event_type varchar(40) NOT NULL, aggregate_id uuid NOT NULL,
  actor_id integer, correlation_id uuid NOT NULL DEFAULT gen_random_uuid(), schema_version smallint NOT NULL DEFAULT 1,
  payload jsonb NOT NULL, occurred_at timestamptz NOT NULL DEFAULT now(), published_at timestamptz, attempts integer NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_rwm_outbox_pending ON rwm.outbox (occurred_at) WHERE published_at IS NULL;

-- v0.54.1: DPJP permintaan bed diambil dari master pengguna (dokter) & disinkronkan ke penugasan DPJP utama
ALTER TABLE rwm.bed_request ADD COLUMN IF NOT EXISTS dpjp_user_id integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE rwm.bed_request ADD COLUMN IF NOT EXISTS preferred_ward_id uuid REFERENCES rwm.ward(ward_id) ON DELETE SET NULL;
`;

/* Transisi status bed atomik: kunci baris (FOR UPDATE), cek status asal, catat riwayat.
   Gagal → exception (seluruh transaksi batal) → API mengembalikan HTTP 409. */
export const RWM_FUNCTIONS = `
CREATE OR REPLACE FUNCTION rwm.transition_bed(p_bed uuid, p_from text[], p_to text, p_reason text, p_ref_type text, p_ref_id uuid, p_actor integer)
RETURNS void LANGUAGE plpgsql AS $fn$
DECLARE cur text; op boolean;
BEGIN
  SELECT status, is_operational INTO cur, op FROM rwm.bed WHERE bed_id = p_bed FOR UPDATE;
  IF cur IS NULL THEN RAISE EXCEPTION 'RWM_NOT_FOUND'; END IF;
  IF NOT (cur = ANY (p_from)) THEN RAISE EXCEPTION 'RWM_CONFLICT:%', cur; END IF;
  IF p_to IN ('reserved', 'occupied') AND NOT op THEN RAISE EXCEPTION 'RWM_NOT_OPERATIONAL'; END IF;
  UPDATE rwm.bed SET status = p_to, status_changed_at = now(), version = version + 1 WHERE bed_id = p_bed;
  INSERT INTO rwm.bed_status_history (bed_id, from_status, to_status, reason, ref_type, ref_id, actor_id)
    VALUES (p_bed, cur, p_to, p_reason, p_ref_type, p_ref_id, p_actor);
END $fn$;

CREATE OR REPLACE FUNCTION rwm.assert(p_ok boolean, p_code text) RETURNS void LANGUAGE plpgsql AS $fn$
BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION '%', p_code; END IF; END $fn$;

/* Reservasi lewat batas waktu: dilepas, bed kembali tersedia, permintaan kembali menunggu */
CREATE OR REPLACE FUNCTION rwm.expire_reservations() RETURNS integer LANGUAGE plpgsql AS $fn$
DECLARE r record; n integer := 0;
BEGIN
  FOR r IN SELECT reservation_id, bed_id, request_id FROM rwm.reservation WHERE status IN ('active','confirmed') AND expires_at < now() FOR UPDATE SKIP LOCKED LOOP
    UPDATE rwm.reservation SET status = 'expired', closed_at = now(), close_reason = 'Melewati batas waktu reservasi' WHERE reservation_id = r.reservation_id;
    UPDATE rwm.bed_request SET status = 'submitted', updated_at = now() WHERE request_id = r.request_id AND status IN ('reserved','confirmed');
    IF (SELECT status FROM rwm.bed WHERE bed_id = r.bed_id) = 'reserved' THEN
      PERFORM rwm.transition_bed(r.bed_id, ARRAY['reserved'], 'available', 'Reservasi kedaluwarsa', 'reservation', r.reservation_id, NULL);
    END IF;
    INSERT INTO rwm.audit_event (action, entity, entity_id, detail) VALUES ('RESERVATION_EXPIRED', 'reservation', r.reservation_id, jsonb_build_object('bed', r.bed_id));
    n := n + 1;
  END LOOP;
  RETURN n;
END $fn$;
`;
