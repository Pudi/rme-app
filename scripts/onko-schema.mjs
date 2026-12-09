/* Kemoterapi / Sitostatika (v0.76.0) — Form EHR Kemoterapi: Protokol (DPJP) → Order Dispensing (Farmasi) → Jadwal Terapi (Perawat).
   Tidak membuat master/alur tandingan:
   - obat: cws.drug (Formularium); resep per siklus/hari: cws.prescription (+ chemo_session_id) → telaah farmasi existing
   - serah-terima ke perawat & pemberian: imms.handover / imms.administration (eMAR) — ledger kuantitas imms.medication_event
   - persetujuan tindakan: dcms.consent_record (SC-TINDAKAN); TTV/BB/TB: cws.vital_sign; lab: cws.result
   Aturan klinis (batas BSA, ambang lab, toleransi dosis) disimpan di onko.setting agar dapat disesuaikan Komite Farmasi & Terapi / Tim Onkologi. */
export const ONKO_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS onko;

CREATE TABLE IF NOT EXISTS onko.setting (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Master regimen (template protokol) — hanya status 'approved' (disetujui KFT/Tim Onkologi) yang dapat dipakai sebagai template
CREATE TABLE IF NOT EXISTS onko.regimen (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE, name varchar(160) NOT NULL,
  indication varchar(300) NOT NULL DEFAULT '', cycle_days smallint NOT NULL DEFAULT 21 CHECK (cycle_days BETWEEN 1 AND 120),
  default_cycles smallint NOT NULL DEFAULT 6 CHECK (default_cycles BETWEEN 1 AND 60),
  emetogenic varchar(10) NOT NULL DEFAULT 'sedang' CHECK (emetogenic IN ('tinggi','sedang','rendah','minimal')),
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','approved','retired')),
  source varchar(200) NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz, approval_ref varchar(120) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS onko.regimen_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), regimen_id uuid NOT NULL REFERENCES onko.regimen(id), seq smallint NOT NULL DEFAULT 0,
  phase varchar(6) NOT NULL CHECK (phase IN ('pre','kemo','post')), drug_id uuid REFERENCES cws.drug(id), name varchar(200) NOT NULL,
  basis varchar(6) NOT NULL DEFAULT 'm2' CHECK (basis IN ('m2','kg','flat','auc')), dose numeric(10,3) NOT NULL CHECK (dose > 0), unit varchar(12) NOT NULL DEFAULT 'mg',
  route varchar(30) NOT NULL DEFAULT 'IV', days varchar(40) NOT NULL DEFAULT '1', duration varchar(60) NOT NULL DEFAULT '', timing varchar(60) NOT NULL DEFAULT '',
  diluent varchar(120) NOT NULL DEFAULT '', max_dose numeric(10,3), cum_limit numeric(10,2), compound boolean NOT NULL DEFAULT true, note varchar(300) NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_onko_regimen_item ON onko.regimen_item (regimen_id, seq);

-- Protokol kemoterapi pasien (Form Protokol — Dokter). Revisi = versi baru (revised_from), bukan menimpa.
CREATE SEQUENCE IF NOT EXISTS onko.protocol_seq;
CREATE TABLE IF NOT EXISTS onko.protocol (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  regimen_id uuid REFERENCES onko.regimen(id), regimen_name varchar(160) NOT NULL, nonstandard_reason text NOT NULL DEFAULT '',
  intent varchar(12) NOT NULL CHECK (intent IN ('neoadjuvan','adjuvan','primer','paliatif')),
  diagnosis varchar(300) NOT NULL, diagnosis_extra varchar(300) NOT NULL DEFAULT '', icd10 varchar(12) NOT NULL DEFAULT '',
  weight numeric(6,2) NOT NULL CHECK (weight > 0 AND weight < 400), height numeric(6,2) NOT NULL CHECK (height > 30 AND height < 260),
  bsa numeric(5,3) NOT NULL, bsa_formula varchar(10) NOT NULL DEFAULT 'mosteller', bsa_capped boolean NOT NULL DEFAULT false,
  ecog smallint CHECK (ecog BETWEEN 0 AND 4), ecog_note text NOT NULL DEFAULT '', clinical_note text NOT NULL DEFAULT '',
  cycles smallint NOT NULL CHECK (cycles BETWEEN 1 AND 60), interval_days smallint NOT NULL CHECK (interval_days BETWEEN 1 AND 120), start_date date NOT NULL,
  start_cycle smallint NOT NULL DEFAULT 1,
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','completed','stopped','revised')),
  version smallint NOT NULL DEFAULT 1, revised_from uuid REFERENCES onko.protocol(id), root_id uuid, revise_reason text NOT NULL DEFAULT '', stop_reason text NOT NULL DEFAULT '',
  dpjp_id integer REFERENCES users(id) ON DELETE SET NULL, created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), activated_at timestamptz, ended_at timestamptz, ended_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS ix_onko_protocol_patient ON onko.protocol (patient_id, created_at DESC);
CREATE TABLE IF NOT EXISTS onko.protocol_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), protocol_id uuid NOT NULL REFERENCES onko.protocol(id), seq smallint NOT NULL DEFAULT 0,
  phase varchar(6) NOT NULL CHECK (phase IN ('pre','kemo','post')), drug_id uuid REFERENCES cws.drug(id), name varchar(200) NOT NULL,
  basis varchar(6) NOT NULL DEFAULT 'm2' CHECK (basis IN ('m2','kg','flat','auc')), dose numeric(10,3) NOT NULL CHECK (dose > 0), unit varchar(12) NOT NULL DEFAULT 'mg',
  calc_dose numeric(10,2), route varchar(30) NOT NULL DEFAULT 'IV', days smallint[] NOT NULL DEFAULT '{1}', duration varchar(60) NOT NULL DEFAULT '', timing varchar(60) NOT NULL DEFAULT '',
  diluent varchar(120) NOT NULL DEFAULT '', max_dose numeric(10,3), cum_limit numeric(10,2), compound boolean NOT NULL DEFAULT true, note varchar(300) NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_onko_protocol_item ON onko.protocol_item (protocol_id, seq);

-- Sesi = satu hari pemberian dalam satu siklus (Form Jadwal Terapi). Order DPJP per sesi → e-resep.
CREATE TABLE IF NOT EXISTS onko.session (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), protocol_id uuid NOT NULL REFERENCES onko.protocol(id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  cycle_no smallint NOT NULL, day_no smallint NOT NULL, planned_date date NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','ordered','dispensed','given','postponed','cancelled')),
  encounter_id uuid REFERENCES reg.encounter(encounter_id), prescription_id uuid REFERENCES cws.prescription(id),
  weight numeric(6,2), height numeric(6,2), bsa numeric(5,3), crcl numeric(6,1), lab jsonb NOT NULL DEFAULT '{}', ecog smallint, findings jsonb NOT NULL DEFAULT '[]', override_reason text NOT NULL DEFAULT '',
  ordered_by integer REFERENCES users(id) ON DELETE SET NULL, ordered_at timestamptz,
  given_by integer REFERENCES users(id) ON DELETE SET NULL, given_at timestamptz, start_at timestamptz, end_at timestamptz, double_check_by integer REFERENCES users(id) ON DELETE SET NULL,
  given_note text NOT NULL DEFAULT '', reaction varchar(16) NOT NULL DEFAULT 'tidak_ada' CHECK (reaction IN ('tidak_ada','ringan','sedang','berat','ekstravasasi')),
  postpone_reason text NOT NULL DEFAULT '', cancel_reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (protocol_id, cycle_no, day_no));
CREATE INDEX IF NOT EXISTS ix_onko_session_patient ON onko.session (patient_id, planned_date);
CREATE INDEX IF NOT EXISTS ix_onko_session_status ON onko.session (status, planned_date);
CREATE TABLE IF NOT EXISTS onko.session_dose (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL REFERENCES onko.session(id), protocol_item_id uuid REFERENCES onko.protocol_item(id),
  prescription_item_id uuid REFERENCES cws.prescription_item(id), phase varchar(6) NOT NULL, name varchar(200) NOT NULL, drug_id uuid REFERENCES cws.drug(id),
  basis varchar(6) NOT NULL, dose numeric(10,3) NOT NULL, calc_dose numeric(10,2) NOT NULL, pct smallint NOT NULL DEFAULT 100, final_dose numeric(10,2) NOT NULL, unit varchar(12) NOT NULL,
  route varchar(30) NOT NULL DEFAULT '', duration varchar(60) NOT NULL DEFAULT '', timing varchar(60) NOT NULL DEFAULT '', compound boolean NOT NULL DEFAULT false, reason varchar(300) NOT NULL DEFAULT '', seq smallint NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_onko_session_dose ON onko.session_dose (session_id, seq);

-- Order Dispensing Obat Sitostatika (Farmasi): racik aseptik, BUD, suhu, peracik ≠ verifikator, serah-terima
CREATE TABLE IF NOT EXISTS onko.compounding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL UNIQUE REFERENCES onko.session(id), prescription_id uuid REFERENCES cws.prescription(id),
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','prepared','verified','handed')),
  bud timestamptz, storage varchar(20) NOT NULL DEFAULT '' , light_protect boolean NOT NULL DEFAULT false, final_volume numeric(8,1), note text NOT NULL DEFAULT '',
  prepared_by integer REFERENCES users(id) ON DELETE SET NULL, prepared_at timestamptz,
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz, verify_checks jsonb NOT NULL DEFAULT '{}',
  handed_by integer REFERENCES users(id) ON DELETE SET NULL, handed_at timestamptz, handed_to varchar(160) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS onko.compounding_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), compounding_id uuid NOT NULL REFERENCES onko.compounding(id), seq smallint NOT NULL DEFAULT 0,
  kind varchar(12) NOT NULL CHECK (kind IN ('sitostatika','pelarut','infus')), session_dose_id uuid REFERENCES onko.session_dose(id), drug_id uuid REFERENCES cws.drug(id),
  name varchar(200) NOT NULL, dose varchar(60) NOT NULL DEFAULT '', method varchar(80) NOT NULL DEFAULT '', volume_ml numeric(8,1), batch varchar(40) NOT NULL DEFAULT '', removed boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS ix_onko_comp_item ON onko.compounding_item (compounding_id, seq);

-- Resep yang lahir dari sesi kemoterapi (diserahkan lewat Order Dispensing, bukan tombol Serahkan biasa)
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS chemo_session_id uuid;
CREATE INDEX IF NOT EXISTS ix_cws_rx_chemo ON cws.prescription (chemo_session_id) WHERE chemo_session_id IS NOT NULL;
`;

/* Aturan default (dapat diubah di Farmasi › Sitostatika › Aturan). Nilai umum praktik onkologi — sesuaikan kebijakan RS. */
export const ONKO_DEFAULTS = {
  bsa_formula: 'mosteller', bsa_cap: 2.0, dose_tolerance_pct: 5, weight_change_pct: 10, lab_max_age_h: 72,
  lab: { anc_min: 1.5, wbc_min: 3, plt_min: 100, hb_min: 8, crea_max: 1.5, sgpt_max: 120 },
  require_consent: true, distinct_compounder: true, crcl_cap: 125, order_ahead_days: 1,
};

/* Sitostatika & obat pendukung (contoh formularium — verifikasi Instalasi Farmasi & lengkapi kode KFA) */
export const ONKO_DRUGS = [
  ['OB-OXA100', 'Oxaliplatin 100 mg/20 mL', 'Injeksi', '100 mg', 'vial', 'IV', 'L01XA03'],
  ['OB-LEU50', 'Kalsium folinat (Leucovorin) 50 mg', 'Injeksi', '50 mg', 'vial', 'IV', 'V03AF03'],
  ['OB-5FU500', 'Fluorourasil (5-FU) 500 mg/10 mL', 'Injeksi', '500 mg', 'vial', 'IV', 'L01BC02'],
  ['OB-DOX50', 'Doksorubisin 50 mg', 'Injeksi', '50 mg', 'vial', 'IV', 'L01DB01'],
  ['OB-CYC500', 'Siklofosfamid 500 mg', 'Injeksi', '500 mg', 'vial', 'IV', 'L01AA01'],
  ['OB-VCR1', 'Vinkristin 1 mg/mL', 'Injeksi', '1 mg', 'vial', 'IV', 'L01CA02'],
  ['OB-PTX100', 'Paklitaksel 100 mg/16,7 mL', 'Injeksi', '100 mg', 'vial', 'IV', 'L01CD01'],
  ['OB-CBP450', 'Karboplatin 450 mg/45 mL', 'Injeksi', '450 mg', 'vial', 'IV', 'L01XA02'],
  ['OB-CIS50', 'Sisplatin 50 mg/50 mL', 'Injeksi', '50 mg', 'vial', 'IV', 'L01XA01'],
  ['OB-PRED5', 'Prednison 5 mg', 'Tablet', '5 mg', 'tab', 'oral', 'H02AB07'],
  ['OB-DPH10', 'Difenhidramin 10 mg/mL', 'Injeksi', '10 mg', 'ampul', 'IV', 'R06AA02'],
];
const HA = new Set(['OB-OXA100', 'OB-5FU500', 'OB-DOX50', 'OB-CYC500', 'OB-VCR1', 'OB-PTX100', 'OB-CBP450', 'OB-CIS50']);
export const ONKO_DRUG_ROWS = ONKO_DRUGS.map(([code, name, form, strength, unit, route, atc]) => ({ code, name, form, strength, unit, route, atc, high_alert: HA.has(code) }));

/* Contoh regimen (status DRAFT — wajib ditelaah & disetujui KFT/Tim Onkologi sebelum dapat dipakai).
   [phase, drugCode|null, name, basis, dose, unit, route, days, duration, timing, diluent, max, cumLimit, compound] */
export const ONKO_REGIMENS = [
  { code: 'FOLFOX6M', name: 'mFOLFOX6', indication: 'Karsinoma kolorektal', cycle_days: 14, default_cycles: 12, emetogenic: 'sedang', items: [
    ['pre', 'OB-ONDINJ', 'Ondansetron', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['pre', 'OB-DEXA', 'Deksametason', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['kemo', 'OB-OXA100', 'Oxaliplatin', 'm2', 85, 'mg', 'IV', '1', '2 jam', '', 'Dekstrosa 5% 250–500 mL', null, null, true],
    ['kemo', 'OB-LEU50', 'Kalsium folinat (Leucovorin)', 'm2', 400, 'mg', 'IV', '1', '2 jam', 'bersamaan dengan oxaliplatin', 'Dekstrosa 5% 250 mL', null, null, true],
    ['kemo', 'OB-5FU500', 'Fluorourasil (5-FU) bolus', 'm2', 400, 'mg', 'IV', '1', 'bolus', 'setelah leucovorin', '', null, null, true],
    ['kemo', 'OB-5FU500', 'Fluorourasil (5-FU) infus kontinu', 'm2', 2400, 'mg', 'IV', '1', '46 jam', '', 'Infusor / NaCl 0,9%', null, null, true]] },
  { code: 'AC', name: 'AC (Doksorubisin–Siklofosfamid)', indication: 'Karsinoma payudara', cycle_days: 21, default_cycles: 4, emetogenic: 'tinggi', items: [
    ['pre', 'OB-ONDINJ', 'Ondansetron', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['pre', 'OB-DEXA', 'Deksametason', 'flat', 12, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['kemo', 'OB-DOX50', 'Doksorubisin', 'm2', 60, 'mg', 'IV', '1', '15 menit', '', 'NaCl 0,9% 100 mL', null, 450, true],
    ['kemo', 'OB-CYC500', 'Siklofosfamid', 'm2', 600, 'mg', 'IV', '1', '30–60 menit', '', 'NaCl 0,9% 250 mL', null, null, true]] },
  { code: 'CHOP', name: 'CHOP', indication: 'Limfoma non-Hodgkin', cycle_days: 21, default_cycles: 6, emetogenic: 'sedang', items: [
    ['pre', 'OB-ONDINJ', 'Ondansetron', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['kemo', 'OB-CYC500', 'Siklofosfamid', 'm2', 750, 'mg', 'IV', '1', '30–60 menit', '', 'NaCl 0,9% 250 mL', null, null, true],
    ['kemo', 'OB-DOX50', 'Doksorubisin', 'm2', 50, 'mg', 'IV', '1', '15 menit', '', 'NaCl 0,9% 100 mL', null, 450, true],
    ['kemo', 'OB-VCR1', 'Vinkristin', 'm2', 1.4, 'mg', 'IV', '1', '10 menit (minibag)', 'HANYA INTRAVENA — fatal bila intratekal', 'NaCl 0,9% 50 mL', 2, null, true],
    ['kemo', 'OB-PRED5', 'Prednison', 'flat', 100, 'mg', 'oral', '1-5', '', 'pagi hari setelah makan', '', null, null, false]] },
  { code: 'PC', name: 'Paklitaksel–Karboplatin', indication: 'Karsinoma ovarium / paru', cycle_days: 21, default_cycles: 6, emetogenic: 'sedang', items: [
    ['pre', 'OB-DEXA', 'Deksametason', 'flat', 20, 'mg', 'IV', '1', '', '30 menit sebelum paklitaksel', '', null, null, false],
    ['pre', 'OB-DPH10', 'Difenhidramin', 'flat', 50, 'mg', 'IV', '1', '', '30 menit sebelum paklitaksel', '', null, null, false],
    ['pre', 'OB-ONDINJ', 'Ondansetron', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['kemo', 'OB-PTX100', 'Paklitaksel', 'm2', 175, 'mg', 'IV', '1', '3 jam (filter in-line 0,22 µm)', '', 'NaCl 0,9% 500 mL (non-PVC)', null, null, true],
    ['kemo', 'OB-CBP450', 'Karboplatin', 'auc', 5, 'mg', 'IV', '1', '30–60 menit', 'setelah paklitaksel', 'Dekstrosa 5% 250 mL', null, null, true]] },
  { code: 'CF', name: 'Sisplatin–5-FU', indication: 'Karsinoma kepala-leher / esofagus', cycle_days: 21, default_cycles: 4, emetogenic: 'tinggi', items: [
    ['pre', null, 'Hidrasi NaCl 0,9% 1000 mL + KCl & MgSO4 sesuai protokol', 'flat', 1000, 'mL', 'IV', '1', '2 jam', 'sebelum sisplatin', '', null, null, false],
    ['pre', 'OB-ONDINJ', 'Ondansetron', 'flat', 8, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['pre', 'OB-DEXA', 'Deksametason', 'flat', 12, 'mg', 'IV', '1', '', '30 menit sebelum kemoterapi', '', null, null, false],
    ['kemo', 'OB-CIS50', 'Sisplatin', 'm2', 75, 'mg', 'IV', '1', '1–2 jam', '', 'NaCl 0,9% 500 mL', null, null, true],
    ['kemo', 'OB-5FU500', 'Fluorourasil (5-FU) infus kontinu', 'm2', 1000, 'mg', 'IV', '1-4', '24 jam/hari', '', 'NaCl 0,9% 1000 mL', null, null, true],
    ['post', null, 'Hidrasi NaCl 0,9% 1000 mL', 'flat', 1000, 'mL', 'IV', '1', '2 jam', 'setelah sisplatin', '', null, null, false]] },
];
