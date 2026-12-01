/* Patient Worklist Management (Blueprint Patient Worklist RME v1.0).
   Unit layanan memakai master yang sudah ada (tidak membuat master ganda):
     IGD            -> unit_key 'igd:IGD'
     Rawat Jalan    -> unit_key 'rj:<kode poli reg.clinic>'
     Rawat Inap     -> unit_key 'ri:<ward_id rwm.ward>'
   Semua migrasi idempoten (IF NOT EXISTS). */
export const WL_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS wl;

/* FR-001 / BR-01: mapping pengguna–unit dengan masa berlaku & cakupan shift */
CREATE TABLE IF NOT EXISTS wl.user_unit_membership (
  membership_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_key varchar(80) NOT NULL,
  service_type varchar(12) NOT NULL CHECK (service_type IN ('IGD','RJ','RI')),
  care_role varchar(30) NOT NULL DEFAULT 'STAFF',
  valid_from date NOT NULL DEFAULT current_date, valid_to date,
  shift_scope varchar(20),
  status varchar(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(), created_by integer REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by integer REFERENCES users(id) ON DELETE SET NULL,
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE INDEX IF NOT EXISTS ix_wl_membership_user ON wl.user_unit_membership (user_id, status);

/* Status pelayanan per episode (melengkapi reg.encounter / antrean / bed) */
CREATE TABLE IF NOT EXISTS wl.encounter_state (
  encounter_id uuid PRIMARY KEY REFERENCES reg.encounter(encounter_id),
  service_status varchar(20),
  disposition varchar(20) CHECK (disposition IS NULL OR disposition IN ('admit','discharge','refer','transfer','deceased','aps')),
  clinical_note varchar(500),
  discharge_plan boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by integer REFERENCES users(id) ON DELETE SET NULL
);

/* FR-006/007, BR-03/04: DPJP utama, konsulen/pendamping, anggota PPA — histori tidak ditimpa */
CREATE TABLE IF NOT EXISTS wl.provider_assignment (
  assignment_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  user_id integer NOT NULL REFERENCES users(id),
  assignment_role varchar(20) NOT NULL CHECK (assignment_role IN ('PRIMARY_DPJP','CONSULTANT','ATTENDING','PPA')),
  profession varchar(20),
  care_role varchar(60),
  valid_from timestamptz NOT NULL DEFAULT now(), valid_to timestamptz,
  reason text NOT NULL,
  assigned_by integer REFERENCES users(id) ON DELETE SET NULL,
  ended_by integer REFERENCES users(id) ON DELETE SET NULL, end_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_to IS NULL OR valid_to >= valid_from)
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_wl_primary_dpjp ON wl.provider_assignment (encounter_id) WHERE assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_wl_active_member ON wl.provider_assignment (encounter_id, user_id, assignment_role) WHERE valid_to IS NULL;
CREATE INDEX IF NOT EXISTS ix_wl_assign_user ON wl.provider_assignment (user_id) WHERE valid_to IS NULL;

/* FR-013, BR-08: Emergency Break Glass */
CREATE TABLE IF NOT EXISTS wl.emergency_access_session (
  session_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id integer NOT NULL REFERENCES users(id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id),
  reason_code varchar(30) NOT NULL, reason_text text NOT NULL,
  scope varchar(20) NOT NULL DEFAULT 'ENCOUNTER' CHECK (scope IN ('ENCOUNTER','PATIENT')),
  started_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
  revoked_at timestamptz, revoked_by integer REFERENCES users(id) ON DELETE SET NULL,
  review_status varchar(12) NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','appropriate','flagged')),
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz, review_note text,
  client_ip varchar(60),
  CHECK (expires_at > started_at)
);
CREATE INDEX IF NOT EXISTS ix_wl_bg_user ON wl.emergency_access_session (user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS ix_wl_bg_review ON wl.emergency_access_session (review_status, started_at DESC);

/* FR-014: jejak akses & perubahan (tidak dihapus dari aplikasi) */
CREATE TABLE IF NOT EXISTS wl.access_audit_log (
  audit_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  patient_id uuid, encounter_id uuid, unit_key varchar(80),
  action varchar(40) NOT NULL, resource varchar(60), outcome varchar(12) NOT NULL DEFAULT 'success',
  emergency_session_id uuid, detail jsonb, source varchar(30) DEFAULT 'web',
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ix_wl_audit_enc ON wl.access_audit_log (encounter_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_wl_audit_actor ON wl.access_audit_log (actor_id, occurred_at DESC);

CREATE INDEX IF NOT EXISTS ix_enc_class_status ON reg.encounter (encounter_class, status);
`;
