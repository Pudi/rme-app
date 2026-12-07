/* Penunjang: Pelayanan Darah (Bank Darah RS / TTD) & Pelayanan Gizi (Order Diet / Instalasi Gizi).
   Mengacu: PP 7/2011 Pelayanan Darah; Permenkes 91/2015 Standar Pelayanan Transfusi Darah; Permenkes 78/2013 Pedoman Pelayanan Gizi RS (PGRS);
   Standar Akreditasi RS Kemenkes (KMK HK.01.07/MENKES/1128/2022) bab PAP (pelayanan darah & terapi gizi), SKP (identifikasi), HPK (persetujuan tindakan).
   Semua DDL additive & idempoten. Order berjalan terpisah dari status encounter; tanda vital transfusi memakai cws.vital_sign (tanpa input ganda). */

export const BG_SCHEMA = `
CREATE SEQUENCE IF NOT EXISTS cws.blood_seq;
CREATE TABLE IF NOT EXISTS cws.blood_request (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number varchar(30) NOT NULL UNIQUE,
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  priority varchar(10) NOT NULL DEFAULT 'biasa' CHECK (priority IN ('terencana','biasa','cito','darurat')),
  needed_at timestamptz,
  abo varchar(2) CHECK (abo IS NULL OR abo IN ('A','B','AB','O')), rh varchar(3) CHECK (rh IS NULL OR rh IN ('POS','NEG')),
  components jsonb NOT NULL,
  indication text NOT NULL, diagnosis text,
  pre_lab jsonb NOT NULL DEFAULT '{}', history jsonb NOT NULL DEFAULT '{}',
  consent_ref jsonb, emergency_reason text,
  sample_taken_at timestamptz, sample_taken_by integer REFERENCES users(id) ON DELETE SET NULL, sample_checker varchar(120),
  status varchar(14) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','received','processing','ready','issued','transfusing','completed','cancelled','rejected')),
  requester_id integer REFERENCES users(id) ON DELETE SET NULL,
  received_by integer REFERENCES users(id) ON DELETE SET NULL, received_at timestamptz, lab_abo varchar(2), lab_rh varchar(3), lab_note text,
  reject_reason text, cancel_reason text, completed_at timestamptz,
  idempotency_key varchar(90) UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_blood_enc ON cws.blood_request (encounter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_cws_blood_wl ON cws.blood_request (status, created_at);
CREATE INDEX IF NOT EXISTS ix_cws_blood_pt ON cws.blood_request (patient_id, created_at DESC);

CREATE TABLE IF NOT EXISTS cws.blood_unit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES cws.blood_request(id), encounter_id uuid NOT NULL,
  component varchar(10) NOT NULL, bag_no varchar(40) NOT NULL,
  abo varchar(2) CHECK (abo IS NULL OR abo IN ('A','B','AB','O')), rh varchar(3) CHECK (rh IS NULL OR rh IN ('POS','NEG')),
  volume_ml smallint, expiry_date date, source varchar(80),
  crossmatch varchar(14) NOT NULL DEFAULT 'compatible' CHECK (crossmatch IN ('compatible','incompatible','not_done')),
  crossmatch_method varchar(30), crossmatch_by integer REFERENCES users(id) ON DELETE SET NULL, crossmatch_at timestamptz NOT NULL DEFAULT now(),
  status varchar(12) NOT NULL DEFAULT 'ready' CHECK (status IN ('ready','issued','transfusing','transfused','returned','discarded')),
  issued_at timestamptz, issued_by integer REFERENCES users(id) ON DELETE SET NULL, ward_receiver varchar(120),
  started_at timestamptz, started_by integer REFERENCES users(id) ON DELETE SET NULL, second_checker varchar(120),
  ended_at timestamptz, ended_by integer REFERENCES users(id) ON DELETE SET NULL, volume_given_ml smallint,
  reaction varchar(8) CHECK (reaction IS NULL OR reaction IN ('none','mild','severe')), reaction_signs text[] NOT NULL DEFAULT '{}', reaction_action text,
  return_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (request_id, bag_no));
CREATE INDEX IF NOT EXISTS ix_cws_blood_unit_req ON cws.blood_unit (request_id);

CREATE TABLE IF NOT EXISTS cws.transfusion_obs (
  id bigserial PRIMARY KEY, unit_id uuid NOT NULL REFERENCES cws.blood_unit(id), encounter_id uuid NOT NULL,
  phase varchar(8) NOT NULL CHECK (phase IN ('pre','15m','mid','end','reaction')),
  vital_id uuid REFERENCES cws.vital_sign(id), note varchar(500),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, recorded_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_tobs_unit ON cws.transfusion_obs (unit_id, recorded_at);

CREATE SEQUENCE IF NOT EXISTS cws.diet_seq;
CREATE TABLE IF NOT EXISTS cws.diet_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number varchar(30) NOT NULL UNIQUE,
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  form varchar(10) NOT NULL CHECK (form IN ('biasa','lunak','saring','cair','enteral','puasa')),
  diets text[] NOT NULL DEFAULT '{}',
  energy_kcal smallint, protein_g smallint, fluid_ml smallint,
  route varchar(10) NOT NULL DEFAULT 'oral' CHECK (route IN ('oral','ngt','ogt','peg')),
  frequency varchar(60) NOT NULL DEFAULT '3x makan utama, 2x selingan',
  start_date date NOT NULL, start_meal varchar(14) NOT NULL DEFAULT 'siang',
  npo_until timestamptz, npo_reason varchar(300),
  allergies text[] NOT NULL DEFAULT '{}', preferences varchar(500), notes varchar(1000),
  screening jsonb,
  status varchar(12) NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','verified','stopped','cancelled')),
  requester_id integer REFERENCES users(id) ON DELETE SET NULL,
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz, verify_note varchar(1000), nutrition_need jsonb,
  stopped_at timestamptz, stopped_by integer REFERENCES users(id) ON DELETE SET NULL, stop_reason varchar(300),
  supersedes_id uuid, idempotency_key varchar(90) UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_cws_diet_active ON cws.diet_order (encounter_id) WHERE status IN ('ordered','verified');
CREATE INDEX IF NOT EXISTS ix_cws_diet_wl ON cws.diet_order (status, start_date);

CREATE TABLE IF NOT EXISTS cws.diet_meal (
  id bigserial PRIMARY KEY, order_id uuid NOT NULL REFERENCES cws.diet_order(id), encounter_id uuid NOT NULL,
  service_date date NOT NULL, meal varchar(14) NOT NULL CHECK (meal IN ('pagi','selingan_pagi','siang','selingan_sore','sore')),
  status varchar(10) NOT NULL DEFAULT 'delivered' CHECK (status IN ('prepared','delivered','skipped')),
  intake smallint CHECK (intake IS NULL OR intake IN (0,25,50,75,100)), note varchar(300),
  delivered_by integer REFERENCES users(id) ON DELETE SET NULL, delivered_at timestamptz,
  intake_by integer REFERENCES users(id) ON DELETE SET NULL, intake_at timestamptz,
  UNIQUE (order_id, service_date, meal));
CREATE INDEX IF NOT EXISTS ix_cws_meal_day ON cws.diet_meal (service_date, meal);
`;
