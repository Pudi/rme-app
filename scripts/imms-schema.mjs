/* IMMS — Integrated Medication Management System (Blueprint IMMS v1.0, 9 Des 2026).
   Satu modul, enam domain (ADR-01). TIDAK membuat master tandingan:
   - pasien/episode: reg.patient / reg.encounter (MPI/RME)
   - master obat: cws.drug (Formularium) — kolom drug_id merujuk ke sana bila obat ada di formularium
   - order/resep & item: cws.prescription / cws.prescription_item (alur resep–telaah–penyerahan existing tetap dipakai)
   - alergi/reaksi: cws.allergy (registri existing)
   - stok/batch: sistem farmasi/persediaan — IMMS hanya menyimpan referensi transaksi (stock_txn_ref), bukan ledger stok kedua (ADR-03)
   Event kuantitas append-only di imms.medication_event; koreksi = event baru (correction_of) (ADR-04, BR-009). */
export const IMMS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS imms;

-- D01 Patient Medication Bank / BPMH: obat sebelum masuk, obat luar, OTC, suplemen, herbal (FR-001, FR-002, FR-004)
CREATE TABLE IF NOT EXISTS imms.home_med (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid REFERENCES reg.encounter(encounter_id),
  drug_id uuid REFERENCES cws.drug(id), name text NOT NULL, strength varchar(60) NOT NULL DEFAULT '',
  dose varchar(60) NOT NULL DEFAULT '', route varchar(30) NOT NULL DEFAULT '', frequency varchar(60) NOT NULL DEFAULT '',
  indication varchar(200) NOT NULL DEFAULT '', last_taken varchar(60) NOT NULL DEFAULT '',
  adherence varchar(16) NOT NULL DEFAULT 'tidak_diketahui' CHECK (adherence IN ('patuh','tidak_patuh','tidak_diketahui')),
  kind varchar(12) NOT NULL DEFAULT 'resep' CHECK (kind IN ('resep','obat_luar','otc','suplemen','herbal')),
  source varchar(14) NOT NULL CHECK (source IN ('wawancara','kemasan','resep_lama','faskes_lain','rekam_medis','keluarga','lainnya')),
  source_note varchar(200) NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','stopped','entered-in-error')),
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz,
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  ended_by integer REFERENCES users(id) ON DELETE SET NULL, ended_at timestamptz, end_reason text);
CREATE INDEX IF NOT EXISTS ix_imms_home_med_patient ON imms.home_med (patient_id, status);
DO $m$ BEGIN IF (SELECT character_maximum_length FROM information_schema.columns WHERE table_schema = 'imms' AND table_name = 'home_med' AND column_name = 'adherence') < 16
  THEN ALTER TABLE imms.home_med ALTER COLUMN adherence TYPE varchar(16); END IF; END $m$;

-- D02 Medication Reconciliation: admisi / transfer / pulang (FR-005, FR-006, BR-010)
CREATE TABLE IF NOT EXISTS imms.reconciliation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  transition varchar(10) NOT NULL CHECK (transition IN ('admisi','transfer','pulang')),
  status varchar(24) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','pending_clarification','resolved','signed')),
  note text NOT NULL DEFAULT '', performed_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  signed_by integer REFERENCES users(id) ON DELETE SET NULL, signed_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_imms_recon_enc ON imms.reconciliation (encounter_id, created_at DESC);
CREATE TABLE IF NOT EXISTS imms.recon_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recon_id uuid NOT NULL REFERENCES imms.reconciliation(id),
  home_med_id uuid REFERENCES imms.home_med(id), order_item_id uuid REFERENCES cws.prescription_item(id),
  name text NOT NULL, home_text varchar(200) NOT NULL DEFAULT '', order_text varchar(200) NOT NULL DEFAULT '',
  comparison varchar(16) NOT NULL CHECK (comparison IN ('sesuai','tanpa_order','beda_dosis','order_baru')),
  classification varchar(16) CHECK (classification IS NULL OR classification IN ('no_discrepancy','intentional','unintentional','unclear')),
  decision varchar(10) CHECK (decision IS NULL OR decision IN ('lanjut','ubah','hentikan','tunda','baru')),
  assignee varchar(10) CHECK (assignee IS NULL OR assignee IN ('dokter','apoteker','unit')),
  clarification text NOT NULL DEFAULT '', responder varchar(120) NOT NULL DEFAULT '', due_at timestamptz,
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved')),
  resolved_by integer REFERENCES users(id) ON DELETE SET NULL, resolved_at timestamptz, seq smallint NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_imms_recon_item ON imms.recon_item (recon_id, seq);

-- D03 Clinical Pharmacy Services: intervensi (FR-007, FR-008) & PIO/KIE (FR-009)
CREATE TABLE IF NOT EXISTS imms.intervention (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  prescription_id uuid REFERENCES cws.prescription(id), order_item_id uuid REFERENCES cws.prescription_item(id),
  category varchar(20) NOT NULL, problem text NOT NULL, recommendation text NOT NULL DEFAULT '',
  communicated_to integer REFERENCES users(id) ON DELETE SET NULL, channel varchar(12) NOT NULL DEFAULT 'rme' CHECK (channel IN ('rme','telepon','langsung','lainnya')),
  response varchar(10) NOT NULL DEFAULT 'pending' CHECK (response IN ('pending','accepted','modified','rejected')),
  response_note text NOT NULL DEFAULT '', outcome text NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  responded_by integer REFERENCES users(id) ON DELETE SET NULL, responded_at timestamptz, closed_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_imms_interv ON imms.intervention (status, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_imms_interv_enc ON imms.intervention (encounter_id);
CREATE TABLE IF NOT EXISTS imms.counseling (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  prescription_id uuid REFERENCES cws.prescription(id),
  trigger varchar(16) NOT NULL DEFAULT 'lainnya' CHECK (trigger IN ('obat_baru','perubahan','high_alert','cara_khusus','pulang','penyerahan','permintaan','lainnya')),
  medications text NOT NULL DEFAULT '', topics text[] NOT NULL DEFAULT '{}',
  method varchar(12) NOT NULL DEFAULT 'lisan' CHECK (method IN ('lisan','tertulis','demonstrasi','video','lainnya')),
  recipient varchar(10) NOT NULL DEFAULT 'pasien' CHECK (recipient IN ('pasien','keluarga','pendamping')),
  teach_back varchar(16) NOT NULL DEFAULT 'tidak_dilakukan' CHECK (teach_back IN ('berhasil','sebagian','gagal','tidak_dilakukan')),
  note text NOT NULL DEFAULT '', follow_up text NOT NULL DEFAULT '', follow_up_at timestamptz,
  status varchar(10) NOT NULL DEFAULT 'done' CHECK (status IN ('planned','done')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_imms_couns_enc ON imms.counseling (encounter_id, created_at DESC);

-- D06 Medication Safety & Monitoring: PTO (FR-010, FR-011), dugaan ESO / MESO (FR-012, BR-013)
CREATE TABLE IF NOT EXISTS imms.pto_case (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  problem text NOT NULL, goal text NOT NULL DEFAULT '', parameter varchar(120) NOT NULL, target varchar(120) NOT NULL DEFAULT '',
  baseline varchar(120) NOT NULL DEFAULT '', data_source varchar(60) NOT NULL DEFAULT '', medications text NOT NULL DEFAULT '',
  interval_hours integer NOT NULL DEFAULT 24 CHECK (interval_hours BETWEEN 1 AND 720), due_at timestamptz NOT NULL,
  owner_id integer REFERENCES users(id) ON DELETE SET NULL, status varchar(8) NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  close_note text NOT NULL DEFAULT '', created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), closed_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_imms_pto_due ON imms.pto_case (status, due_at);
CREATE TABLE IF NOT EXISTS imms.pto_obs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), case_id uuid NOT NULL REFERENCES imms.pto_case(id),
  value varchar(120) NOT NULL, evaluation varchar(12) NOT NULL CHECK (evaluation IN ('tercapai','belum','memburuk')),
  recommendation text NOT NULL DEFAULT '', recorded_by integer REFERENCES users(id) ON DELETE SET NULL, observed_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS imms.meso (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  suspect text NOT NULL, concomitant text NOT NULL DEFAULT '', drug_started varchar(40) NOT NULL DEFAULT '', onset varchar(40) NOT NULL DEFAULT '',
  description text NOT NULL, seriousness varchar(12) NOT NULL DEFAULT 'tidak_serius' CHECK (seriousness IN ('tidak_serius','serius')),
  serious_criteria varchar(120) NOT NULL DEFAULT '',
  action varchar(14) NOT NULL DEFAULT 'lanjut' CHECK (action IN ('lanjut','kurangi_dosis','hentikan','ganti','lainnya')),
  outcome varchar(16) NOT NULL DEFAULT 'belum_sembuh' CHECK (outcome IN ('sembuh','membaik','belum_sembuh','gejala_sisa','meninggal','tidak_diketahui')),
  report_status varchar(16) NOT NULL DEFAULT 'draft' CHECK (report_status IN ('draft','internal','bpom')),
  owner_id integer REFERENCES users(id) ON DELETE SET NULL, status varchar(8) NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_imms_meso ON imms.meso (status, created_at DESC);

-- D04 Medication Administration Management: handover per item, partial acceptance, eMAR, retur (FR-014..FR-019)
CREATE TABLE IF NOT EXISTS imms.handover (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prescription_id uuid NOT NULL REFERENCES cws.prescription(id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (prescription_id));
CREATE TABLE IF NOT EXISTS imms.handover_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), handover_id uuid NOT NULL REFERENCES imms.handover(id),
  order_item_id uuid NOT NULL REFERENCES cws.prescription_item(id), name text NOT NULL, unit varchar(20) NOT NULL DEFAULT '',
  order_qty numeric(10,2) NOT NULL, handover_qty numeric(10,2) NOT NULL CHECK (handover_qty >= 0),
  accepted_qty numeric(10,2), rejected_qty numeric(10,2), reject_reason varchar(200) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','partial','rejected')),
  accepted_by integer REFERENCES users(id) ON DELETE SET NULL, accepted_at timestamptz,
  CHECK (accepted_qty IS NULL OR (accepted_qty >= 0 AND rejected_qty >= 0 AND accepted_qty + rejected_qty = handover_qty)));
CREATE INDEX IF NOT EXISTS ix_imms_hoi ON imms.handover_item (handover_id);
CREATE INDEX IF NOT EXISTS ix_imms_hoi_pending ON imms.handover_item (status) WHERE status = 'pending';
CREATE TABLE IF NOT EXISTS imms.administration (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  handover_item_id uuid REFERENCES imms.handover_item(id), order_item_id uuid REFERENCES cws.prescription_item(id),
  name text NOT NULL, dose_qty numeric(10,2) NOT NULL DEFAULT 0 CHECK (dose_qty >= 0), unit varchar(20) NOT NULL DEFAULT '', route varchar(30) NOT NULL DEFAULT '',
  scheduled_at timestamptz, actual_at timestamptz NOT NULL DEFAULT now(),
  status varchar(12) NOT NULL CHECK (status IN ('given','omitted','hold','refused','unavailable','other')),
  reason varchar(300) NOT NULL DEFAULT '', checks jsonb NOT NULL DEFAULT '{}', double_check_by integer REFERENCES users(id) ON DELETE SET NULL,
  performer_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  correction_of uuid REFERENCES imms.administration(id), voided boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS ix_imms_admin_enc ON imms.administration (encounter_id, actual_at DESC);
CREATE TABLE IF NOT EXISTS imms.med_return (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  handover_item_id uuid NOT NULL REFERENCES imms.handover_item(id), name text NOT NULL, unit varchar(20) NOT NULL DEFAULT '',
  requested_qty numeric(10,2) NOT NULL CHECK (requested_qty > 0), reason varchar(200) NOT NULL,
  requested_by integer REFERENCES users(id) ON DELETE SET NULL, requested_at timestamptz NOT NULL DEFAULT now(),
  received_qty numeric(10,2), condition varchar(200) NOT NULL DEFAULT '', received_by integer REFERENCES users(id) ON DELETE SET NULL, received_at timestamptz,
  disposition varchar(12) CHECK (disposition IS NULL OR disposition IN ('reusable','quarantine','not_fit','dispose')),
  approved_qty numeric(10,2), disp_reason varchar(300) NOT NULL DEFAULT '', disp_by integer REFERENCES users(id) ON DELETE SET NULL, disp_at timestamptz,
  stock_txn_ref varchar(80) NOT NULL DEFAULT '',
  status varchar(14) NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','received','dispositioned','cancelled')));
CREATE INDEX IF NOT EXISTS ix_imms_ret ON imms.med_return (status, requested_at);

-- Ledger kuantitas append-only (ADR-04, BR-001, BR-008, BR-009, BR-018)
CREATE TABLE IF NOT EXISTS imms.medication_event (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL, encounter_id uuid NOT NULL, order_item_id uuid, handover_item_id uuid,
  event_type varchar(40) NOT NULL, quantity numeric(14,3), unit_code varchar(30) NOT NULL DEFAULT '',
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, occurred_at timestamptz NOT NULL DEFAULT now(),
  source_system varchar(20) NOT NULL DEFAULT 'RME', source_ref varchar(120) NOT NULL DEFAULT '',
  correlation_id uuid NOT NULL, idempotency_key varchar(120) UNIQUE, correction_of uuid REFERENCES imms.medication_event(id),
  reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_imms_event_patient ON imms.medication_event (patient_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS ix_imms_event_hoi ON imms.medication_event (handover_item_id);
CREATE OR REPLACE FUNCTION imms.no_change() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN RAISE EXCEPTION 'imms.medication_event bersifat append-only; gunakan event koreksi (correction_of).'; END $f$;
CREATE OR REPLACE TRIGGER imms_event_append_only BEFORE UPDATE OR DELETE ON imms.medication_event FOR EACH ROW EXECUTE FUNCTION imms.no_change();
`;
