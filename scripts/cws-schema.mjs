/* Unified Clinical Workspace (Blueprint Patient Worklist & UCW v1.1).
   Model mengikuti FHIR R4 / SATUSEHAT: Observation (TTV), ClinicalImpression/Composition (CPPT), Condition (diagnosis),
   MedicationRequest (resep), ServiceRequest → Specimen → Observation/DiagnosticReport (penunjang), Encounter.hospitalization.dischargeDisposition.
   Prinsip: order & hasil hidup terlepas dari status encounter (KRS tidak menghapus pekerjaan penunjang); dokumen final dikoreksi via addendum. */
export const CWS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS cws;

-- TTV & EWS (Observation vital-signs). Skor dihitung server sesuai instrumen terversi.
CREATE TABLE IF NOT EXISTS cws.vital_sign (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  measured_at timestamptz NOT NULL DEFAULT now(),
  sbp smallint, dbp smallint, hr smallint, rr smallint, temp numeric(4,1), spo2 smallint, o2_supplement boolean NOT NULL DEFAULT false,
  consciousness varchar(1) CHECK (consciousness IS NULL OR consciousness IN ('A','C','V','P','U')),
  gcs_e smallint, gcs_v smallint, gcs_m smallint, pain smallint CHECK (pain IS NULL OR pain BETWEEN 0 AND 10),
  weight numeric(5,1), height numeric(5,1), note varchar(500),
  ews_instrument varchar(20), ews_version varchar(20), ews_score smallint, ews_level varchar(12), ews_detail jsonb,
  status varchar(16) NOT NULL DEFAULT 'final' CHECK (status IN ('final','entered-in-error')),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_vs_enc ON cws.vital_sign (encounter_id, measured_at DESC);

-- CPPT / SOAP / pengkajian / resume (draft → signed → amended; koreksi = versi baru)
CREATE TABLE IF NOT EXISTS cws.clinical_note (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  note_type varchar(16) NOT NULL DEFAULT 'CPPT' CHECK (note_type IN ('CPPT','ASSESSMENT','RESUME','HANDOVER')),
  profession varchar(30) NOT NULL DEFAULT '',
  s text NOT NULL DEFAULT '', o text NOT NULL DEFAULT '', a text NOT NULL DEFAULT '', p text NOT NULL DEFAULT '', instruction text NOT NULL DEFAULT '',
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','signed','amended','entered-in-error')),
  version smallint NOT NULL DEFAULT 1, supersedes_id uuid REFERENCES cws.clinical_note(id), amend_reason text,
  author_id integer REFERENCES users(id) ON DELETE SET NULL, signed_at timestamptz,
  dpjp_verified_by integer REFERENCES users(id) ON DELETE SET NULL, dpjp_verified_at timestamptz,
  ai_assisted boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_note_enc ON cws.clinical_note (encounter_id, created_at DESC);

-- Diagnosis (Condition) ICD-10; diagnosis keperawatan tetap di master SDKI terpisah
CREATE TABLE IF NOT EXISTS cws.diagnosis (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  code_system varchar(20) NOT NULL DEFAULT 'ICD-10', code varchar(20) NOT NULL, display text NOT NULL,
  rank varchar(10) NOT NULL DEFAULT 'secondary' CHECK (rank IN ('primary','secondary')),
  kind varchar(10) NOT NULL DEFAULT 'working' CHECK (kind IN ('working','final')),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','entered-in-error')),
  note varchar(500), recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_cws_dx_primary ON cws.diagnosis (encounter_id) WHERE rank = 'primary' AND status = 'active';
CREATE INDEX IF NOT EXISTS ix_cws_dx_patient ON cws.diagnosis (patient_id, created_at DESC);
-- v0.95: "sering dipakai" per pengguna di Diagnosa & Tindakan (aditif, idempoten)
CREATE INDEX IF NOT EXISTS ix_cws_dx_recorder ON cws.diagnosis (recorded_by, created_at DESC) WHERE status = 'active';

-- Formularium lokal (Medication). kfa_code disiapkan untuk mapping KFA SATUSEHAT.
CREATE TABLE IF NOT EXISTS cws.drug (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(30) NOT NULL UNIQUE, name text NOT NULL,
  form varchar(30) NOT NULL DEFAULT '', strength varchar(40) NOT NULL DEFAULT '', unit varchar(20) NOT NULL DEFAULT '', route varchar(30) NOT NULL DEFAULT '',
  kfa_code varchar(40), high_alert boolean NOT NULL DEFAULT false, narcotic boolean NOT NULL DEFAULT false, fornas boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true, verified boolean NOT NULL DEFAULT false, notes text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_drug_name ON cws.drug USING gin (lower(name) gin_trgm_ops);

-- Resep (MedicationRequest)
CREATE TABLE IF NOT EXISTS cws.prescription (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE,
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  kind varchar(10) NOT NULL DEFAULT 'regular' CHECK (kind IN ('regular','pulang','plan')), cito boolean NOT NULL DEFAULT false,
  status varchar(12) NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','verified','dispensed','cancelled')),
  note text NOT NULL DEFAULT '', prescriber_id integer REFERENCES users(id) ON DELETE SET NULL,
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz, verify_note text,
  dispensed_by integer REFERENCES users(id) ON DELETE SET NULL, dispensed_at timestamptz,
  cancel_reason text, idempotency_key varchar(80) UNIQUE, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_rx_status ON cws.prescription (status, created_at);
CREATE TABLE IF NOT EXISTS cws.prescription_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), prescription_id uuid NOT NULL REFERENCES cws.prescription(id) ON DELETE CASCADE,
  drug_id uuid REFERENCES cws.drug(id), name text NOT NULL, qty numeric(8,2) NOT NULL CHECK (qty > 0), unit varchar(20) NOT NULL DEFAULT '',
  signa varchar(120) NOT NULL DEFAULT '', route varchar(30) NOT NULL DEFAULT '', note varchar(300) NOT NULL DEFAULT '', seq smallint NOT NULL DEFAULT 0);

-- Katalog pemeriksaan penunjang (ActivityDefinition/ObservationDefinition). Nilai rujukan & batas kritis dikelola Instalasi.
CREATE TABLE IF NOT EXISTS cws.service (
  code varchar(30) PRIMARY KEY, category varchar(10) NOT NULL CHECK (category IN ('LAB_PK','LAB_PA','MIKRO','RAD','ECHO','EKG','ENDO','HD','LAIN')),
  group_name varchar(60) NOT NULL DEFAULT '', name text NOT NULL, loinc varchar(20), result_type varchar(8) NOT NULL DEFAULT 'numeric' CHECK (result_type IN ('numeric','text','report')),
  unit varchar(20) NOT NULL DEFAULT '', ref_low numeric, ref_high numeric, ref_text varchar(60) NOT NULL DEFAULT '', crit_low numeric, crit_high numeric,
  specimen varchar(40) NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true, verified boolean NOT NULL DEFAULT false, sort integer NOT NULL DEFAULT 0);

-- Order penunjang (ServiceRequest) — siklus hidup terpisah dari encounter
CREATE TABLE IF NOT EXISTS cws.service_order (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE,
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  category varchar(10) NOT NULL, priority varchar(8) NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine','urgent','stat')),
  status varchar(12) NOT NULL DEFAULT 'ordered' CHECK (status IN ('ordered','accepted','in_progress','completed','cancelled')),
  clinical_indication text NOT NULL DEFAULT '', requester_id integer REFERENCES users(id) ON DELETE SET NULL,
  ordered_at timestamptz NOT NULL DEFAULT now(), accepted_at timestamptz, completed_at timestamptz, cancel_reason text,
  idempotency_key varchar(80) UNIQUE);
CREATE INDEX IF NOT EXISTS ix_cws_order_worklist ON cws.service_order (category, status, ordered_at);
CREATE INDEX IF NOT EXISTS ix_cws_order_enc ON cws.service_order (encounter_id, ordered_at DESC);
CREATE TABLE IF NOT EXISTS cws.service_order_item (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES cws.service_order(id) ON DELETE CASCADE,
  service_code varchar(30) NOT NULL REFERENCES cws.service(code), name text NOT NULL,
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','collected','received','in_progress','resulted','validated','cancelled')),
  collected_at timestamptz, received_at timestamptz, seq smallint NOT NULL DEFAULT 0);
-- Hasil (Observation/DiagnosticReport): preliminary → final; koreksi = versi baru (amended) yang menunjuk versi lama
CREATE TABLE IF NOT EXISTS cws.result (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL REFERENCES cws.service_order_item(id), order_id uuid NOT NULL REFERENCES cws.service_order(id),
  value_num numeric, value_text text, unit varchar(20) NOT NULL DEFAULT '', ref_low numeric, ref_high numeric, ref_text varchar(60) NOT NULL DEFAULT '',
  flag varchar(2) CHECK (flag IS NULL OR flag IN ('N','L','H','LL','HH','A')), critical boolean NOT NULL DEFAULT false, report_text text,
  status varchar(12) NOT NULL DEFAULT 'preliminary' CHECK (status IN ('preliminary','final','amended','superseded')),
  version smallint NOT NULL DEFAULT 1, supersedes_id uuid REFERENCES cws.result(id), amend_reason text,
  reported_by integer REFERENCES users(id) ON DELETE SET NULL, validated_by integer REFERENCES users(id) ON DELETE SET NULL, validated_at timestamptz,
  critical_ack_by integer REFERENCES users(id) ON DELETE SET NULL, critical_ack_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_result_item ON cws.result (item_id, version DESC);
CREATE INDEX IF NOT EXISTS ix_cws_result_crit ON cws.result (critical) WHERE critical AND critical_ack_at IS NULL;

-- Template order per pengguna (resep / penunjang)
CREATE TABLE IF NOT EXISTS cws.order_template (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind varchar(8) NOT NULL CHECK (kind IN ('RX','SERVICE')), category varchar(10), name varchar(80) NOT NULL,
  items jsonb NOT NULL DEFAULT '[]', shared boolean NOT NULL DEFAULT false, use_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (owner_id, kind, name));

-- Clinical Pathway (master terversi) & penerapan per encounter (checklist + variance)
CREATE TABLE IF NOT EXISTS cws.pathway (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(30) NOT NULL, name text NOT NULL, icd10_codes text[] NOT NULL DEFAULT '{}',
  target_los smallint NOT NULL DEFAULT 3, version smallint NOT NULL DEFAULT 1, description text NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (code, version));
CREATE UNIQUE INDEX IF NOT EXISTS uq_cws_pathway_active ON cws.pathway (code) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS cws.pathway_activity (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pathway_id uuid NOT NULL REFERENCES cws.pathway(id) ON DELETE CASCADE,
  day_no smallint NOT NULL DEFAULT 1, profession varchar(20) NOT NULL DEFAULT 'dokter', category varchar(30) NOT NULL DEFAULT '',
  activity text NOT NULL, required boolean NOT NULL DEFAULT true, seq smallint NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS cws.encounter_pathway (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), pathway_id uuid NOT NULL REFERENCES cws.pathway(id),
  status varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','stopped')), started_at timestamptz NOT NULL DEFAULT now(), ended_at timestamptz,
  stop_reason text, started_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cws_enc_pathway ON cws.encounter_pathway (encounter_id, pathway_id) WHERE status = 'active';
CREATE TABLE IF NOT EXISTS cws.pathway_check (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_pathway_id uuid NOT NULL REFERENCES cws.encounter_pathway(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES cws.pathway_activity(id), done boolean NOT NULL DEFAULT false, variance boolean NOT NULL DEFAULT false,
  variance_reason text, checked_by integer REFERENCES users(id) ON DELETE SET NULL, checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (encounter_pathway_id, activity_id));

-- Status/keputusan pasien (Encounter.hospitalization.dischargeDisposition + cara pulang e-Klaim)
CREATE TABLE IF NOT EXISTS cws.discharge (
  encounter_id uuid PRIMARY KEY REFERENCES reg.encounter(encounter_id), disposition varchar(20) NOT NULL,
  note text NOT NULL DEFAULT '', followup_date date, refer_to varchar(200), decided_by integer REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz);
-- v0.84.0: ringkasan rujukan keluar (alasan, kondisi, terapi, pendamping) & nilai rujukan lab per jenis kelamin/umur
ALTER TABLE cws.discharge ADD COLUMN IF NOT EXISTS referral jsonb;
ALTER TABLE cws.service ADD COLUMN IF NOT EXISTS ref_ranges jsonb;

-- Jejak AI assistant (blueprint 8.4): model, keluaran, keputusan pengguna
CREATE TABLE IF NOT EXISTS cws.ai_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id integer REFERENCES users(id) ON DELETE SET NULL, encounter_id uuid,
  kind varchar(20) NOT NULL, engine varchar(60) NOT NULL, output text, accepted boolean, created_at timestamptz NOT NULL DEFAULT now());

-- Jejak aktivitas klinis (create/sign/amend/validate/order/dispense)
CREATE TABLE IF NOT EXISTS cws.event_log (
  id bigserial PRIMARY KEY, actor_id integer REFERENCES users(id) ON DELETE SET NULL, encounter_id uuid, patient_id uuid,
  resource varchar(30) NOT NULL, resource_id uuid, action varchar(30) NOT NULL, detail jsonb, occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_event_enc ON cws.event_log (encounter_id, occurred_at DESC);
CREATE SEQUENCE IF NOT EXISTS cws.rx_seq;
CREATE SEQUENCE IF NOT EXISTS cws.order_seq;

-- v0.18: referensi SATUSEHAT — kode pemeriksaan LOINC & jenis spesimen SNOMED CT (Specimen.type), sumber data per item
ALTER TABLE cws.service ADD COLUMN IF NOT EXISTS loinc_display text;
ALTER TABLE cws.service ADD COLUMN IF NOT EXISTS specimen_code varchar(20);
ALTER TABLE cws.service ADD COLUMN IF NOT EXISTS source varchar(12) NOT NULL DEFAULT 'CONTOH';
ALTER TABLE cws.service ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
-- v0.56.0: kategori Planning (Promotif/Preventif/Kuratif/Rehabilitatif/Paliatif) pada SOAP
ALTER TABLE cws.clinical_note ADD COLUMN IF NOT EXISTS plan_types text[] NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS cws.specimen_type (
  code varchar(20) PRIMARY KEY, system varchar(60) NOT NULL DEFAULT 'http://snomed.info/sct', display text NOT NULL, display_id text NOT NULL,
  container varchar(60) NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true, verified boolean NOT NULL DEFAULT false, sort integer NOT NULL DEFAULT 0);
-- v0.43: Pengkajian (Dynamic Assessment, blueprint 5.3) — form terversi, simpan bertahap (draft → final), koreksi = versi baru
CREATE TABLE IF NOT EXISTS cws.assessment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  form_code varchar(30) NOT NULL, form_version varchar(20) NOT NULL, data jsonb NOT NULL DEFAULT '{}',
  score numeric(6,1), level varchar(20), summary text NOT NULL DEFAULT '', completeness smallint NOT NULL DEFAULT 0,
  status varchar(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','final','amended','entered-in-error')),
  version smallint NOT NULL DEFAULT 1, supersedes_id uuid REFERENCES cws.assessment(id), amend_reason text,
  profession varchar(30) NOT NULL DEFAULT '', author_id integer REFERENCES users(id) ON DELETE SET NULL,
  finalized_at timestamptz, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_asm_enc ON cws.assessment (encounter_id, form_code, created_at DESC);

-- v0.43: Alergi & intoleransi (AllergyIntolerance) — melekat pada pasien, lintas kunjungan; tidak dihapus, hanya dinonaktifkan
CREATE TABLE IF NOT EXISTS cws.allergy (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid REFERENCES reg.encounter(encounter_id),
  category varchar(12) NOT NULL CHECK (category IN ('obat','makanan','lingkungan','lainnya','nka')),
  substance varchar(200) NOT NULL, reaction varchar(300) NOT NULL DEFAULT '', severity varchar(10) CHECK (severity IS NULL OR severity IN ('ringan','sedang','berat')),
  status varchar(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','entered-in-error')),
  recorded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  ended_by integer REFERENCES users(id) ON DELETE SET NULL, ended_at timestamptz, end_reason text);
CREATE INDEX IF NOT EXISTS ix_cws_allergy_patient ON cws.allergy (patient_id) WHERE status = 'active';
-- v0.46: lampiran klinis (foto/berkas) per episode — disimpan terkompresi di DB (maks 3 MB), tidak dikirim ke pihak ketiga
CREATE TABLE IF NOT EXISTS cws.attachment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL, patient_id uuid NOT NULL,
  title varchar(200) NOT NULL, mime varchar(80) NOT NULL, size_bytes integer NOT NULL, data bytea NOT NULL,
  status varchar(20) NOT NULL DEFAULT 'active', uploaded_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_attach_enc ON cws.attachment (encounter_id, created_at DESC);
-- v0.46: asuhan keperawatan per episode (SDKI → SLKI luaran → SIKI intervensi → implementasi)
CREATE TABLE IF NOT EXISTS cws.nursing_care (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), encounter_id uuid NOT NULL, patient_id uuid NOT NULL,
  sdki_code varchar(20) NOT NULL, sdki_name text NOT NULL, outcomes jsonb NOT NULL DEFAULT '[]', interventions jsonb NOT NULL DEFAULT '[]',
  implementation text NOT NULL DEFAULT '', status varchar(20) NOT NULL DEFAULT 'active', author_id integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_cws_nc_enc ON cws.nursing_care (encounter_id) WHERE status = 'active';
`;

/* Status pasien (contoh RME RTN) → kode HL7 discharge-disposition (dipakai SATUSEHAT) & cara pulang e-Klaim INA-CBG */
export const DISPOSITIONS = [
  // [kode, label, keterangan, hl7 discharge-disposition | null (bukan pulang), cara pulang BPJS 1-5 | null, menutup encounter?]
  ['sembuh', 'Sembuh', 'DPJP memutuskan pasien sembuh', 'home', 1, true],
  ['kontrol', 'Perlu Kontrol Kembali', 'DPJP memutuskan pasien kontrol', 'home', 1, true],
  ['krs_dokter', 'KRS atas Persetujuan Dokter', 'Pulang atas persetujuan dokter', 'home', 1, true],
  ['rujuk_balik', 'Faskes Tingkat 1 / Rujuk Balik', 'Dikembalikan ke FKTP / PRB', 'other-hcf', 2, true],
  ['dirujuk', 'Dirujuk', 'Dirujuk ke fasilitas lain', 'hosp', 2, true],
  ['pindah_rs', 'Pindah RS', 'Pindah ke rumah sakit lain', 'hosp', 2, true],
  ['aps', 'APS', 'Pulang atas permintaan sendiri', 'aadvice', 3, true],
  ['melarikan_diri', 'Melarikan Diri', 'Pasien meninggalkan RS tanpa izin', 'aadvice', 5, true],
  ['meninggal', 'Meninggal', 'Pasien meninggal dunia', 'exp', 4, true],
  ['mrs', 'MRS', 'Masuk rawat inap (lanjut ke Permintaan Bed)', null, null, false],
  ['konsul', 'Penunjang / Konsul', 'Lanjut pemeriksaan penunjang atau konsultasi', null, null, false],
];

/* Katalog awal penunjang (CONTOH — wajib diverifikasi Instalasi Lab/Radiologi; nilai rujukan dewasa umum).
   [kode, kategori, kelompok, nama, LOINC, tipe, satuan, ref_low, ref_high, ref_text, crit_low, crit_high, spesimen] */
export const SERVICES = [
  ['PK-HB', 'LAB_PK', 'Hematologi', 'Hemoglobin', '718-7', 'numeric', 'g/dL', 12, 18, '', 7, 20, 'Darah EDTA'],
  ['PK-HCT', 'LAB_PK', 'Hematologi', 'Hematokrit', '4544-3', 'numeric', '%', 37, 52, '', 20, 60, 'Darah EDTA'],
  ['PK-WBC', 'LAB_PK', 'Hematologi', 'Leukosit', '6690-2', 'numeric', '10^3/uL', 4, 11, '', 2, 30, 'Darah EDTA'],
  ['PK-PLT', 'LAB_PK', 'Hematologi', 'Trombosit', '777-3', 'numeric', '10^3/uL', 150, 450, '', 20, 1000, 'Darah EDTA'],
  ['PK-RBC', 'LAB_PK', 'Hematologi', 'Eritrosit', '789-8', 'numeric', '10^6/uL', 4.2, 6.1, '', null, null, 'Darah EDTA'],
  ['PK-LED', 'LAB_PK', 'Hematologi', 'Laju Endap Darah', '4537-7', 'numeric', 'mm/jam', 0, 20, '', null, null, 'Darah sitrat'],
  ['PK-GDS', 'LAB_PK', 'Kimia Klinik', 'Glukosa Darah Sewaktu', '2345-7', 'numeric', 'mg/dL', 70, 200, '', 40, 500, 'Serum'],
  ['PK-GDP', 'LAB_PK', 'Kimia Klinik', 'Glukosa Darah Puasa', '1558-6', 'numeric', 'mg/dL', 70, 100, '', 40, 500, 'Serum'],
  ['PK-UREUM', 'LAB_PK', 'Kimia Klinik', 'Ureum', '3091-6', 'numeric', 'mg/dL', 10, 50, '', null, 200, 'Serum'],
  ['PK-CREA', 'LAB_PK', 'Kimia Klinik', 'Kreatinin', '2160-0', 'numeric', 'mg/dL', 0.6, 1.3, '', null, 10, 'Serum'],
  ['PK-SGOT', 'LAB_PK', 'Kimia Klinik', 'SGOT (AST)', '1920-8', 'numeric', 'U/L', 0, 40, '', null, null, 'Serum'],
  ['PK-SGPT', 'LAB_PK', 'Kimia Klinik', 'SGPT (ALT)', '1742-6', 'numeric', 'U/L', 0, 41, '', null, null, 'Serum'],
  ['PK-ALB', 'LAB_PK', 'Kimia Klinik', 'Albumin', '1751-7', 'numeric', 'g/dL', 3.5, 5.2, '', 1.5, null, 'Serum'],
  ['PK-UA', 'LAB_PK', 'Kimia Klinik', 'Asam Urat', '3084-1', 'numeric', 'mg/dL', 2.4, 7.0, '', null, null, 'Serum'],
  ['PK-CHOL', 'LAB_PK', 'Kimia Klinik', 'Kolesterol Total', '2093-3', 'numeric', 'mg/dL', 0, 200, '', null, null, 'Serum'],
  ['PK-TG', 'LAB_PK', 'Kimia Klinik', 'Trigliserida', '2571-8', 'numeric', 'mg/dL', 0, 150, '', null, null, 'Serum'],
  ['PK-NA', 'LAB_PK', 'Elektrolit', 'Natrium', '2951-2', 'numeric', 'mmol/L', 135, 145, '', 120, 160, 'Serum'],
  ['PK-K', 'LAB_PK', 'Elektrolit', 'Kalium', '2823-3', 'numeric', 'mmol/L', 3.5, 5.1, '', 2.5, 6.5, 'Serum'],
  ['PK-CL', 'LAB_PK', 'Elektrolit', 'Klorida', '2075-0', 'numeric', 'mmol/L', 98, 107, '', null, null, 'Serum'],
  ['PK-CRP', 'LAB_PK', 'Imunoserologi', 'CRP Kuantitatif', '1988-5', 'numeric', 'mg/L', 0, 5, '', null, null, 'Serum'],
  ['PK-HBSAG', 'LAB_PK', 'Imunoserologi', 'HBsAg', '5196-1', 'text', '', null, null, 'Non reaktif', null, null, 'Serum'],
  ['PK-UL', 'LAB_PK', 'Urinalisis', 'Urin Lengkap', '24356-8', 'report', '', null, null, '', null, null, 'Urin'],
  ['PA-HISTO', 'LAB_PA', 'Patologi Anatomi', 'Histopatologi', null, 'report', '', null, null, '', null, null, 'Jaringan'],
  ['PA-FNAB', 'LAB_PA', 'Patologi Anatomi', 'Sitologi FNAB', null, 'report', '', null, null, '', null, null, 'Aspirat'],
  ['PA-PAP', 'LAB_PA', 'Patologi Anatomi', 'Pap Smear', null, 'report', '', null, null, '', null, null, 'Apusan serviks'],
  ['MB-KDARAH', 'MIKRO', 'Mikrobiologi', 'Kultur Darah + Uji Kepekaan', null, 'report', '', null, null, '', null, null, 'Darah (botol kultur)'],
  ['MB-KURIN', 'MIKRO', 'Mikrobiologi', 'Kultur Urin + Uji Kepekaan', null, 'report', '', null, null, '', null, null, 'Urin'],
  ['MB-KSPUT', 'MIKRO', 'Mikrobiologi', 'Kultur Sputum + Uji Kepekaan', null, 'report', '', null, null, '', null, null, 'Sputum'],
  ['MB-BTA', 'MIKRO', 'Mikrobiologi', 'BTA Sputum', null, 'text', '', null, null, 'Negatif', null, null, 'Sputum'],
  ['MB-TCM', 'MIKRO', 'Mikrobiologi', 'TCM (GeneXpert) MTB/RIF', null, 'report', '', null, null, '', null, null, 'Sputum'],
  ['RAD-THPA', 'RAD', 'Radiologi Konvensional', 'Foto Thorax PA', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-THAP', 'RAD', 'Radiologi Konvensional', 'Foto Thorax AP', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-BOF', 'RAD', 'Radiologi Konvensional', 'Foto Abdomen 3 Posisi', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-CTKN', 'RAD', 'CT Scan', 'CT Scan Kepala Tanpa Kontras', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-CTKK', 'RAD', 'CT Scan', 'CT Scan Kepala Dengan Kontras', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-CTTH', 'RAD', 'CT Scan', 'CT Scan Thorax', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-USGAB', 'RAD', 'USG', 'USG Abdomen', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-MRIK', 'RAD', 'MRI', 'MRI Kepala', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-MRIL', 'RAD', 'MRI', 'MRI Lumbosakral', null, 'report', '', null, null, '', null, null, ''],
  ['ECHO-TTE', 'ECHO', 'Kardiologi', 'Ekokardiografi Transtorakal (TTE)', null, 'report', '', null, null, '', null, null, ''],
  ['EKG-12', 'EKG', 'Kardiologi', 'EKG 12 Lead', null, 'report', '', null, null, '', null, null, ''],
  ['ENDO-EGD', 'ENDO', 'Endoskopi', 'Esofagogastroduodenoskopi (EGD)', null, 'report', '', null, null, '', null, null, ''],
  ['ENDO-COLO', 'ENDO', 'Endoskopi', 'Kolonoskopi', null, 'report', '', null, null, '', null, null, ''],
  ['ENDO-BRONK', 'ENDO', 'Endoskopi', 'Bronkoskopi', null, 'report', '', null, null, '', null, null, ''],
  ['ENDO-ERCP', 'ENDO', 'Endoskopi', 'ERCP', null, 'report', '', null, null, '', null, null, ''],
  ['HD-REG', 'HD', 'Hemodialisis', 'Hemodialisis Reguler', null, 'report', '', null, null, '', null, null, ''],
  ['HD-CITO', 'HD', 'Hemodialisis', 'Hemodialisis Cito', null, 'report', '', null, null, '', null, null, ''],
];

/* Formularium CONTOH (nama generik; wajib diverifikasi & dilengkapi Instalasi Farmasi, termasuk kode KFA).
   [kode, nama, bentuk, kekuatan, satuan, rute, high_alert, narkotika] */
export const DRUGS = [
  ['OB-PCT500', 'Paracetamol 500 mg', 'Tablet', '500 mg', 'tab', 'oral', false, false],
  ['OB-PCTINF', 'Paracetamol infus 1 g/100 mL', 'Infus', '1 g/100 mL', 'botol', 'IV', false, false],
  ['OB-ONDINJ', 'Ondansetron 4 mg/2 mL', 'Injeksi', '4 mg', 'ampul', 'IV', false, false],
  ['OB-ONDTAB', 'Ondansetron 4 mg', 'Tablet', '4 mg', 'tab', 'oral', false, false],
  ['OB-OMEINJ', 'Omeprazole 40 mg', 'Injeksi', '40 mg', 'vial', 'IV', false, false],
  ['OB-OMECAP', 'Omeprazole 20 mg', 'Kapsul', '20 mg', 'kaps', 'oral', false, false],
  ['OB-LANSO', 'Lansoprazole 30 mg', 'Kapsul', '30 mg', 'kaps', 'oral', false, false],
  ['OB-CEFTRI', 'Ceftriaxone 1 g', 'Injeksi', '1 g', 'vial', 'IV', false, false],
  ['OB-CEFIX', 'Cefixime 100 mg', 'Kapsul', '100 mg', 'kaps', 'oral', false, false],
  ['OB-AMOX', 'Amoxicillin 500 mg', 'Kapsul', '500 mg', 'kaps', 'oral', false, false],
  ['OB-METRO', 'Metronidazole infus 500 mg/100 mL', 'Infus', '500 mg', 'botol', 'IV', false, false],
  ['OB-CIPRO', 'Ciprofloxacin 500 mg', 'Tablet', '500 mg', 'tab', 'oral', false, false],
  ['OB-AMLO5', 'Amlodipine 5 mg', 'Tablet', '5 mg', 'tab', 'oral', false, false],
  ['OB-AMLO10', 'Amlodipine 10 mg', 'Tablet', '10 mg', 'tab', 'oral', false, false],
  ['OB-CAPTO', 'Captopril 25 mg', 'Tablet', '25 mg', 'tab', 'oral', false, false],
  ['OB-FUROTAB', 'Furosemide 40 mg', 'Tablet', '40 mg', 'tab', 'oral', false, false],
  ['OB-FUROINJ', 'Furosemide 20 mg/2 mL', 'Injeksi', '20 mg', 'ampul', 'IV', false, false],
  ['OB-BISO', 'Bisoprolol 5 mg', 'Tablet', '5 mg', 'tab', 'oral', false, false],
  ['OB-METF', 'Metformin 500 mg', 'Tablet', '500 mg', 'tab', 'oral', false, false],
  ['OB-GLIM', 'Glimepiride 2 mg', 'Tablet', '2 mg', 'tab', 'oral', false, false],
  ['OB-INSASP', 'Insulin aspart 100 IU/mL', 'Injeksi pen', '100 IU/mL', 'pen', 'SC', true, false],
  ['OB-INSGLA', 'Insulin glargine 100 IU/mL', 'Injeksi pen', '100 IU/mL', 'pen', 'SC', true, false],
  ['OB-SIMVA', 'Simvastatin 20 mg', 'Tablet', '20 mg', 'tab', 'oral', false, false],
  ['OB-ATORVA', 'Atorvastatin 20 mg', 'Tablet', '20 mg', 'tab', 'oral', false, false],
  ['OB-ASA80', 'Asam asetilsalisilat 80 mg', 'Tablet', '80 mg', 'tab', 'oral', false, false],
  ['OB-CLOPI', 'Clopidogrel 75 mg', 'Tablet', '75 mg', 'tab', 'oral', false, false],
  ['OB-KETOR', 'Ketorolac 30 mg/mL', 'Injeksi', '30 mg', 'ampul', 'IV', false, false],
  ['OB-MORF', 'Morfin 10 mg/mL', 'Injeksi', '10 mg', 'ampul', 'IV', true, true],
  ['OB-HEPA', 'Heparin 5.000 IU/mL', 'Injeksi', '5000 IU/mL', 'vial', 'IV', true, false],
  ['OB-KCL', 'Kalium klorida 7,46% 25 mL', 'Injeksi pekat', '7,46%', 'flakon', 'IV', true, false],
  ['OB-DEXA', 'Dexamethasone 5 mg/mL', 'Injeksi', '5 mg', 'ampul', 'IV', false, false],
  ['OB-MPRED', 'Methylprednisolone 125 mg', 'Injeksi', '125 mg', 'vial', 'IV', false, false],
  ['OB-SALBNEB', 'Salbutamol nebul 2,5 mg', 'Nebul', '2,5 mg', 'nebul', 'inhalasi', false, false],
  ['OB-AMBRO', 'Ambroxol 30 mg', 'Tablet', '30 mg', 'tab', 'oral', false, false],
  ['OB-CETIR', 'Cetirizine 10 mg', 'Tablet', '10 mg', 'tab', 'oral', false, false],
  ['OB-DIPHEN', 'Diphenhydramine 10 mg/mL', 'Injeksi', '10 mg', 'ampul', 'IV', false, false],
  ['OB-NACL', 'NaCl 0,9% 500 mL', 'Infus', '500 mL', 'kolf', 'IV', false, false],
  ['OB-RL', 'Ringer Laktat 500 mL', 'Infus', '500 mL', 'kolf', 'IV', false, false],
  ['OB-D5', 'Dekstrosa 5% 500 mL', 'Infus', '500 mL', 'kolf', 'IV', false, false],
  ['OB-TXA', 'Asam traneksamat 500 mg/5 mL', 'Injeksi', '500 mg', 'ampul', 'IV', false, false],
  ['OB-DOMP', 'Domperidone 10 mg', 'Tablet', '10 mg', 'tab', 'oral', false, false],
  ['OB-LOPER', 'Loperamide 2 mg', 'Tablet', '2 mg', 'tab', 'oral', false, false],
  ['OB-ORALIT', 'Oralit 200 mL', 'Serbuk', '200 mL', 'sachet', 'oral', false, false],
  ['OB-ZINC', 'Zinc 20 mg', 'Tablet dispersibel', '20 mg', 'tab', 'oral', false, false],
];

/* Contoh Clinical Pathway (DRAFT — wajib disusun ulang & disahkan Komite Medik/PMKP sesuai PNPK & PPK RS).
   [kode, nama, ICD-10, LOS target, deskripsi, [[hari, profesi, kategori, aktivitas], ...]] */
export const PATHWAYS = [
  ['CP-DHF', 'Demam Berdarah Dengue (Dewasa)', ['A97', 'A91', 'A90'], 4, 'Contoh draf mengacu PNPK Tata Laksana Infeksi Dengue Dewasa.', [
    [1, 'dokter', 'Asesmen', 'Asesmen medis awal, identifikasi warning signs'], [1, 'perawat', 'Asesmen', 'Asesmen keperawatan & pemantauan TTV tiap 4 jam'],
    [1, 'dokter', 'Penunjang', 'Darah lengkap (Hb, Hct, Trombosit), NS1/IgM-IgG'], [1, 'dokter', 'Terapi', 'Cairan kristaloid sesuai derajat & berat badan'],
    [1, 'gizi', 'Nutrisi', 'Skrining & asesmen gizi'], [2, 'dokter', 'Penunjang', 'Evaluasi Hct & trombosit tiap 24 jam'],
    [2, 'perawat', 'Monitoring', 'Balans cairan & diuresis'], [3, 'dokter', 'Evaluasi', 'Evaluasi fase kritis/penyembuhan'],
    [4, 'dokter', 'Rencana pulang', 'Kriteria pulang terpenuhi: bebas demam 24 jam, trombosit naik, klinis baik'], [4, 'perawat', 'Edukasi', 'Edukasi tanda bahaya & kontrol']]],
  ['CP-STROKE-I', 'Stroke Iskemik Akut', ['I63'], 5, 'Contoh draf mengacu PNPK Tata Laksana Stroke.', [
    [1, 'dokter', 'Asesmen', 'Asesmen neurologis & NIHSS'], [1, 'dokter', 'Penunjang', 'CT Scan kepala tanpa kontras < 60 menit dari kedatangan'],
    [1, 'dokter', 'Penunjang', 'GDS, darah lengkap, elektrolit, fungsi ginjal, EKG 12 lead'], [1, 'perawat', 'Asesmen', 'Skrining disfagia sebelum asupan oral'],
    [1, 'dokter', 'Terapi', 'Antiplatelet sesuai indikasi (setelah perdarahan disingkirkan)'], [2, 'fisio', 'Rehabilitasi', 'Mobilisasi dini & rehabilitasi medik'],
    [2, 'gizi', 'Nutrisi', 'Asesmen gizi & diet sesuai hasil skrining disfagia'], [3, 'dokter', 'Evaluasi', 'Evaluasi faktor risiko (profil lipid, HbA1c)'],
    [5, 'dokter', 'Rencana pulang', 'Rencana pulang, prevensi sekunder, rujuk balik bila stabil'], [5, 'perawat', 'Edukasi', 'Edukasi keluarga perawatan di rumah']]],
  ['CP-CAP', 'Pneumonia Komunitas (Dewasa)', ['J18'], 5, 'Contoh draf mengacu PNPK Pneumonia Komunitas.', [
    [1, 'dokter', 'Asesmen', 'Penilaian derajat keparahan (CURB-65/PSI)'], [1, 'dokter', 'Penunjang', 'Foto thorax PA, darah lengkap, kultur sputum sebelum antibiotik'],
    [1, 'dokter', 'Terapi', 'Antibiotik empiris dalam 4 jam pertama sesuai PPRA'], [1, 'perawat', 'Monitoring', 'Pemantauan NEWS2 & saturasi oksigen'],
    [3, 'dokter', 'Evaluasi', 'Evaluasi respons terapi & switch ke oral bila stabil (IV-to-oral)'], [5, 'dokter', 'Rencana pulang', 'Kriteria pulang & kontrol poli']]],
];

/* Jenis spesimen (SATUSEHAT Specimen.type memakai SNOMED CT). Kode umum — verifikasi terhadap rilis SNOMED/Playbook SATUSEHAT RS.
   [kode SNOMED, display (EN), nama Indonesia, wadah/tabung, alias teks lama] */
export const SPECIMENS = [
  ['119297000', 'Blood specimen', 'Darah', 'Tabung EDTA (ungu)', ['Darah EDTA', 'Darah']],
  ['122555007', 'Venous blood specimen', 'Darah vena', 'Tabung sesuai pemeriksaan', []],
  ['119364003', 'Serum specimen', 'Serum', 'Tabung tutup merah/kuning (SST)', ['Serum']],
  ['119361006', 'Plasma specimen', 'Plasma', 'Tabung sitrat/heparin', ['Darah sitrat', 'Plasma']],
  ['122575003', 'Urine specimen', 'Urin', 'Pot urin steril', ['Urin']],
  ['119339001', 'Stool specimen', 'Feses', 'Pot feses', ['Feses']],
  ['119334006', 'Sputum specimen', 'Sputum / dahak', 'Pot sputum steril', ['Sputum']],
  ['258450006', 'Cerebrospinal fluid sample', 'Cairan serebrospinal', 'Tabung steril', ['LCS']],
  ['418564007', 'Pleural fluid specimen', 'Cairan pleura', 'Tabung steril', ['Cairan pleura']],
  ['119376003', 'Tissue specimen', 'Jaringan', 'Pot formalin 10%', ['Jaringan']],
  ['258500001', 'Nasopharyngeal swab', 'Swab nasofaring', 'VTM', []],
  ['258529004', 'Throat swab', 'Swab tenggorok', 'Media transpor', []],
];
/* Item tambahan per instalasi mengikuti pengelompokan RME RTN (contoh; LOINC kosong = perlu mapping) */
export const SERVICES_EXTRA = [
  ['RAD-USGTHY', 'RAD', 'USG', 'USG Tiroid', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-USGMAM', 'RAD', 'USG', 'USG Mammae', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-USGGIN', 'RAD', 'USG', 'USG Ginekologi / Obstetri', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-XEXT', 'RAD', 'Extremitas', 'Foto Ekstremitas (sebutkan regio)', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-XVERT', 'RAD', 'Vertebrae', 'Foto Vertebra (servikal/torakal/lumbosakral)', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-XSKULL', 'RAD', 'Skull', 'Foto Kepala (Skull AP/Lateral)', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-PANO', 'RAD', 'Panoramic', 'Foto Panoramik Gigi', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-MAMMO', 'RAD', 'Mammografi', 'Mammografi Bilateral', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-IVP', 'RAD', 'Rontgen dengan Kontras', 'BNO-IVP', null, 'report', '', null, null, '', null, null, ''],
  ['RAD-CTABD', 'RAD', 'CT Scan', 'CT Scan Abdomen dengan Kontras', null, 'report', '', null, null, '', null, null, ''],
  ['PK-HBA1C', 'LAB_PK', 'Kimia Klinik', 'HbA1c', '4548-4', 'numeric', '%', 4, 5.6, '', null, null, 'Darah EDTA'],
  ['PK-PT', 'LAB_PK', 'Hemostasis', 'PT (Prothrombin Time)', '5902-2', 'numeric', 'detik', 11, 13.5, '', null, null, 'Darah sitrat'],
  ['PK-APTT', 'LAB_PK', 'Hemostasis', 'APTT', '3173-2', 'numeric', 'detik', 25, 35, '', null, null, 'Darah sitrat'],
  ['PK-NS1', 'LAB_PK', 'Imunoserologi', 'Dengue NS1 Antigen', null, 'text', '', null, null, 'Negatif', null, null, 'Serum'],
  ['PK-WIDAL', 'LAB_PK', 'Imunoserologi', 'Widal', null, 'text', '', null, null, 'Negatif', null, null, 'Serum'],
  ['PK-AGD', 'LAB_PK', 'Analisa Gas Darah', 'Analisa Gas Darah Arteri', null, 'report', '', null, null, '', null, null, 'Darah'],
  ['PA-IHK', 'LAB_PA', 'Patologi Anatomi', 'Imunohistokimia (sebutkan panel)', null, 'report', '', null, null, '', null, null, 'Jaringan'],
  ['PA-SITCAIR', 'LAB_PA', 'Sitologi', 'Sitologi Cairan Tubuh', null, 'report', '', null, null, '', null, null, 'Cairan pleura'],
  ['PA-FS', 'LAB_PA', 'Patologi Anatomi', 'Potong Beku (Frozen Section)', null, 'report', '', null, null, '', null, null, 'Jaringan'],
  ['MB-KFES', 'MIKRO', 'Mikrobiologi', 'Kultur Feses + Uji Kepekaan', null, 'report', '', null, null, '', null, null, 'Feses'],
  ['MB-KLCS', 'MIKRO', 'Mikrobiologi', 'Kultur Cairan Serebrospinal', null, 'report', '', null, null, '', null, null, 'LCS'],
  ['MB-GRAM', 'MIKRO', 'Mikrobiologi', 'Pewarnaan Gram', null, 'report', '', null, null, '', null, null, 'Sputum'],
  ['ENDO-SIG', 'ENDO', 'Endoskopi', 'Sigmoidoskopi', null, 'report', '', null, null, '', null, null, ''],
  ['ENDO-ESOVAR', 'ENDO', 'Endoskopi Terapeutik', 'Ligasi Varises Esofagus (EVL)', null, 'report', '', null, null, '', null, null, ''],
  ['HD-SLED', 'HD', 'Hemodialisis', 'SLED (Sustained Low-Efficiency Dialysis)', null, 'report', '', null, null, '', null, null, ''],
  ['HD-CAPD', 'HD', 'Dialisis Peritoneal', 'Konsultasi/Inisiasi CAPD', null, 'report', '', null, null, '', null, null, ''],
  ['EKG-TREAD', 'EKG', 'Kardiologi', 'Treadmill Test', null, 'report', '', null, null, '', null, null, ''],
  ['EKG-HOLTER', 'EKG', 'Kardiologi', 'Holter Monitoring 24 Jam', null, 'report', '', null, null, '', null, null, ''],
  ['ECHO-TEE', 'ECHO', 'Kardiologi', 'Ekokardiografi Transesofageal (TEE)', null, 'report', '', null, null, '', null, null, ''],
];
