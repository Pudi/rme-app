/* Master Healthcare Services: Layanan, Tindakan, Tarif (v0.85.0). Acuan regulasi: lihat scripts/hcs-const.mjs.
   Prinsip:
   - Migrasi aditif & idempoten. Seed contoh hanya disisipkan bila kode belum ada (ON CONFLICT DO NOTHING) — perubahan admin tidak ditimpa.
   - Tarif dikelompokkan per "Daftar Tarif" (SK/Perkada) berversi dengan masa berlaku. Daftar yang sudah BERLAKU tidak dapat diubah;
     revisi = salin menjadi draf baru (jejak audit untuk TKRS/akreditasi).
   - Tindakan dipetakan ke ICD-9-CM (koding klaim/RM) dan KPTL (SATUSEHAT), keduanya dari Clinical Terminology (cts_concepts). */
import { simulateBase, classesFor, scaleClass, HCS_DEFAULTS } from './hcs-const.mjs';

export const HCS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS hcs;

CREATE TABLE IF NOT EXISTS hcs.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Layanan (jenis pelayanan / HealthcareService) per unit & kelompok pelayanan
CREATE TABLE IF NOT EXISTS hcs.service (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE, name varchar(200) NOT NULL,
  category varchar(20) NOT NULL DEFAULT 'RAWAT_JALAN', care_setting varchar(10) NOT NULL DEFAULT 'RJ' CHECK (care_setting IN ('RJ','IGD','RI','PENUNJANG','NONMEDIS')),
  service_line varchar(12) NOT NULL DEFAULT 'reguler' CHECK (service_line IN ('reguler','eksekutif')),
  specialty varchar(120) NOT NULL DEFAULT '', service_group varchar(120) NOT NULL DEFAULT '',
  strata varchar(10) CHECK (strata IN ('DASAR','MADYA','UTAMA','PARIPURNA')),
  clinic_code varchar(50), unit_kode text, charge_unit varchar(10) NOT NULL DEFAULT 'KUNJUNGAN',
  needs_referral boolean NOT NULL DEFAULT false, description text NOT NULL DEFAULT '',
  source varchar(10) NOT NULL DEFAULT 'RS', verified boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true, sort_order integer NOT NULL DEFAULT 0,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Tindakan (prosedur/pelayanan yang ditarifkan) + kodifikasi ICD-9-CM & KPTL
CREATE TABLE IF NOT EXISTS hcs.procedure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE, name varchar(300) NOT NULL,
  service_code varchar(40) REFERENCES hcs.service(code) ON UPDATE CASCADE ON DELETE SET NULL,
  kind varchar(16) NOT NULL DEFAULT 'NON_OPERATIF', complexity varchar(10) NOT NULL DEFAULT 'SEDANG' CHECK (complexity IN ('SEDERHANA','KECIL','SEDANG','BESAR','KHUSUS')),
  performer varchar(16) NOT NULL DEFAULT 'DOKTER_SP', care_settings text[] NOT NULL DEFAULT '{RJ,IGD,RI}',
  icd9cm text[] NOT NULL DEFAULT '{}', kptl_code varchar(40), kptl_display text, catalog_code varchar(50), cbg_special varchar(40),
  charge_unit varchar(10) NOT NULL DEFAULT 'TINDAKAN', needs_consent boolean NOT NULL DEFAULT false, cito_allowed boolean NOT NULL DEFAULT true,
  description text NOT NULL DEFAULT '', source varchar(10) NOT NULL DEFAULT 'RS', verified boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_hcs_proc_service ON hcs.procedure (service_code);
CREATE INDEX IF NOT EXISTS ix_hcs_proc_icd9 ON hcs.procedure USING gin (icd9cm);

-- Daftar tarif (SK Direktur / Peraturan Kepala Daerah) berversi & bermasa berlaku
CREATE TABLE IF NOT EXISTS hcs.tariff_schedule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE, name varchar(200) NOT NULL,
  payer_scope varchar(12) NOT NULL DEFAULT 'UMUM', legal_basis varchar(250) NOT NULL DEFAULT '',
  effective_from date NOT NULL DEFAULT CURRENT_DATE, effective_to date,
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','ARCHIVED')),
  is_assumption boolean NOT NULL DEFAULT false, notes text NOT NULL DEFAULT '', copied_from uuid,
  approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

-- Item tarif per kelas: jasa sarana + jasa pelayanan (medis, keperawatan, lain)
CREATE TABLE IF NOT EXISTS hcs.tariff (
  id bigserial PRIMARY KEY, schedule_id uuid NOT NULL REFERENCES hcs.tariff_schedule(id),
  item_type varchar(10) NOT NULL CHECK (item_type IN ('TINDAKAN','LAYANAN')), item_code varchar(40) NOT NULL,
  class_code varchar(8) NOT NULL CHECK (class_code IN ('NONE','KRIS','III','II','I','VIP','VVIP')),
  jasa_sarana numeric(14,2) NOT NULL DEFAULT 0 CHECK (jasa_sarana >= 0), jasa_medis numeric(14,2) NOT NULL DEFAULT 0 CHECK (jasa_medis >= 0),
  jasa_keperawatan numeric(14,2) NOT NULL DEFAULT 0 CHECK (jasa_keperawatan >= 0), jasa_lain numeric(14,2) NOT NULL DEFAULT 0 CHECK (jasa_lain >= 0),
  total numeric(14,2) GENERATED ALWAYS AS (jasa_sarana + jasa_medis + jasa_keperawatan + jasa_lain) STORED,
  note text NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (schedule_id, item_type, item_code, class_code));
CREATE INDEX IF NOT EXISTS ix_hcs_tariff_item ON hcs.tariff (item_type, item_code);

-- Jejak audit (append-only)
CREATE TABLE IF NOT EXISTS hcs.log (
  id bigserial PRIMARY KEY, entity varchar(12) NOT NULL, entity_key varchar(80) NOT NULL, action varchar(24) NOT NULL, detail jsonb,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_hcs_log_entity ON hcs.log (entity, entity_key, at DESC);
-- Kunci audit tarif = id jadwal + jenis + kode item (bisa > 80 karakter); pelebaran varchar aman & idempoten
ALTER TABLE hcs.log ALTER COLUMN entity_key TYPE varchar(160);
`;

/* ---- Data CONTOH (wajib diverifikasi Komite Medis, Rekam Medis/Casemix & Keuangan sebelum dipakai) ----
   Layanan: [code, name, category, care_setting, service_line, specialty, service_group, charge_unit] */
export const HCS_SERVICES = [
  ['RJ-PD', 'Poliklinik Penyakit Dalam', 'RAWAT_JALAN', 'RJ', 'reguler', 'Penyakit Dalam', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-BDH', 'Poliklinik Bedah Umum', 'RAWAT_JALAN', 'RJ', 'reguler', 'Bedah', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-ANA', 'Poliklinik Anak', 'RAWAT_JALAN', 'RJ', 'reguler', 'Anak', 'Kesehatan Ibu & Anak', 'KUNJUNGAN'],
  ['RJ-OBG', 'Poliklinik Obstetri & Ginekologi', 'RAWAT_JALAN', 'RJ', 'reguler', 'Obstetri & Ginekologi', 'Kesehatan Ibu & Anak', 'KUNJUNGAN'],
  ['RJ-SAR', 'Poliklinik Neurologi', 'RAWAT_JALAN', 'RJ', 'reguler', 'Neurologi', 'Stroke', 'KUNJUNGAN'],
  ['RJ-JAN', 'Poliklinik Jantung & Pembuluh Darah', 'RAWAT_JALAN', 'RJ', 'reguler', 'Jantung & Pembuluh Darah', 'Kardiovaskular', 'KUNJUNGAN'],
  ['RJ-PAR', 'Poliklinik Paru', 'RAWAT_JALAN', 'RJ', 'reguler', 'Pulmonologi', 'Respirasi', 'KUNJUNGAN'],
  ['RJ-MAT', 'Poliklinik Mata', 'RAWAT_JALAN', 'RJ', 'reguler', 'Mata', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-THT', 'Poliklinik THT-KL', 'RAWAT_JALAN', 'RJ', 'reguler', 'THT-KL', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-KK', 'Poliklinik Dermatologi & Venereologi', 'RAWAT_JALAN', 'RJ', 'reguler', 'Dermatologi', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-JIW', 'Poliklinik Psikiatri', 'RAWAT_JALAN', 'RJ', 'reguler', 'Psikiatri', 'Kesehatan Jiwa', 'KUNJUNGAN'],
  ['RJ-ORT', 'Poliklinik Orthopaedi & Traumatologi', 'RAWAT_JALAN', 'RJ', 'reguler', 'Orthopaedi', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['RJ-URO', 'Poliklinik Urologi', 'RAWAT_JALAN', 'RJ', 'reguler', 'Urologi', 'Uronefrologi', 'KUNJUNGAN'],
  ['RJ-GIG', 'Poliklinik Gigi & Mulut', 'RAWAT_JALAN', 'RJ', 'reguler', 'Gigi & Mulut', 'Pelayanan Gigi', 'KUNJUNGAN'],
  ['RJ-ONK', 'Poliklinik Onkologi (Hematologi-Onkologi Medik)', 'RAWAT_JALAN', 'RJ', 'reguler', 'Penyakit Dalam (KHOM)', 'Kanker', 'KUNJUNGAN'],
  ['RJ-EKS', 'Poliklinik Eksekutif', 'RAWAT_JALAN', 'RJ', 'eksekutif', 'Multi-spesialis', 'Pelayanan Medik Spesialistik', 'KUNJUNGAN'],
  ['IGD-UM', 'IGD Umum', 'GAWAT_DARURAT', 'IGD', 'reguler', 'Kedokteran Emergensi', 'Gawat Darurat', 'KUNJUNGAN'],
  ['IGD-PONEK', 'IGD Maternal-Neonatal (PONEK)', 'GAWAT_DARURAT', 'IGD', 'reguler', 'Obstetri & Anak', 'Kesehatan Ibu & Anak', 'KUNJUNGAN'],
  ['RI-REG', 'Rawat Inap — Akomodasi Ruang', 'RAWAT_INAP', 'RI', 'reguler', '', 'Rawat Inap', 'HARI'],
  ['RI-ISO', 'Rawat Inap — Ruang Isolasi', 'RAWAT_INAP', 'RI', 'reguler', '', 'Penyakit Infeksi', 'HARI'],
  ['RI-ICU', 'Intensive Care Unit (ICU)', 'INTENSIF', 'RI', 'reguler', 'Anestesiologi & Terapi Intensif', 'Perawatan Intensif', 'HARI'],
  ['RI-ICCU', 'Intensive Cardiac Care Unit (ICCU)', 'INTENSIF', 'RI', 'reguler', 'Jantung & Pembuluh Darah', 'Kardiovaskular', 'HARI'],
  ['RI-HCU', 'High Care Unit (HCU)', 'INTENSIF', 'RI', 'reguler', '', 'Perawatan Intensif', 'HARI'],
  ['RI-NICU', 'Neonatal Intensive Care Unit (NICU)', 'INTENSIF', 'RI', 'reguler', 'Anak (Neonatologi)', 'Kesehatan Ibu & Anak', 'HARI'],
  ['RI-PICU', 'Pediatric Intensive Care Unit (PICU)', 'INTENSIF', 'RI', 'reguler', 'Anak', 'Kesehatan Ibu & Anak', 'HARI'],
  ['IBS', 'Instalasi Bedah Sentral', 'BEDAH', 'RI', 'reguler', 'Bedah & Anestesi', 'Pelayanan Bedah', 'TINDAKAN'],
  ['VK', 'Kamar Bersalin', 'PERSALINAN', 'RI', 'reguler', 'Obstetri & Ginekologi', 'Kesehatan Ibu & Anak', 'TINDAKAN'],
  ['HD', 'Unit Hemodialisis', 'HEMODIALISIS', 'RJ', 'reguler', 'Penyakit Dalam (KGH)', 'Uronefrologi', 'SESI'],
  ['CATHLAB', 'Laboratorium Kateterisasi Jantung', 'BEDAH', 'RI', 'reguler', 'Jantung & Pembuluh Darah', 'Kardiovaskular', 'TINDAKAN'],
  ['RAD', 'Radiologi', 'PENUNJANG', 'PENUNJANG', 'reguler', 'Radiologi', 'Penunjang Diagnostik', 'TINDAKAN'],
  ['LAB-PK', 'Laboratorium Patologi Klinik', 'PENUNJANG', 'PENUNJANG', 'reguler', 'Patologi Klinik', 'Penunjang Diagnostik', 'TINDAKAN'],
  ['LAB-PA', 'Laboratorium Patologi Anatomik', 'PENUNJANG', 'PENUNJANG', 'reguler', 'Patologi Anatomik', 'Penunjang Diagnostik', 'TINDAKAN'],
  ['REHAB', 'Rehabilitasi Medik', 'REHAB_MEDIK', 'RJ', 'reguler', 'Kedokteran Fisik & Rehabilitasi', 'Rehabilitasi Medik', 'SESI'],
  ['BDRS', 'Bank Darah Rumah Sakit', 'DARAH', 'PENUNJANG', 'reguler', 'Patologi Klinik', 'Pelayanan Darah', 'TINDAKAN'],
  ['FAR', 'Farmasi Klinik', 'FARMASI', 'NONMEDIS', 'reguler', 'Farmasi', 'Pelayanan Kefarmasian', 'HARI'],
  ['GIZI', 'Pelayanan Gizi', 'GIZI', 'NONMEDIS', 'reguler', 'Gizi Klinik', 'Pelayanan Gizi', 'KUNJUNGAN'],
  ['MCU', 'Medical Check-Up', 'MCU', 'RJ', 'reguler', 'Multi-spesialis', 'Pelayanan Medik Spesialistik', 'PAKET'],
  ['JNZ', 'Pemulasaraan Jenazah', 'JENAZAH', 'NONMEDIS', 'reguler', 'Kedokteran Forensik', 'Forensik', 'TINDAKAN'],
  ['AMB', 'Ambulans', 'AMBULANS', 'NONMEDIS', 'reguler', '', 'Transportasi Pasien', 'TINDAKAN'],
  ['ADM', 'Administrasi & Rekam Medis', 'ADMINISTRASI', 'NONMEDIS', 'reguler', '', 'Administrasi', 'TINDAKAN'],
];

/* Tindakan: [code, name, service_code, kind, complexity, performer, icd9cm[], care_settings[], charge_unit, needs_consent] */
export const HCS_PROCEDURES = [
  ['TK-KONS-SP', 'Pemeriksaan / konsultasi dokter spesialis', null, 'KONSULTASI', 'SEDERHANA', 'DOKTER_SP', ['89.06'], ['RJ'], 'KUNJUNGAN', false],
  ['TK-KONS-SUB', 'Pemeriksaan / konsultasi dokter subspesialis', null, 'KONSULTASI', 'SEDERHANA', 'DOKTER_SUBSP', ['89.07'], ['RJ'], 'KUNJUNGAN', false],
  ['TK-KONS-GIG', 'Pemeriksaan dokter gigi spesialis', 'RJ-GIG', 'KONSULTASI', 'SEDERHANA', 'DOKTER_GIGI', ['89.06'], ['RJ'], 'KUNJUNGAN', false],
  ['TK-PEM-IGD', 'Pemeriksaan dokter umum di IGD', 'IGD-UM', 'KONSULTASI', 'SEDERHANA', 'DOKTER_UMUM', ['89.03'], ['IGD'], 'KUNJUNGAN', false],
  ['TK-KONS-RI', 'Konsultasi antarspesialis rawat inap', null, 'KONSULTASI', 'SEDERHANA', 'DOKTER_SP', ['89.07'], ['RI'], 'TINDAKAN', false],
  ['TK-VIS-SP', 'Visite dokter spesialis (DPJP)', 'RI-REG', 'VISITE', 'SEDERHANA', 'DOKTER_SP', ['89.04'], ['RI'], 'HARI', false],
  ['TK-VIS-SUB', 'Visite dokter subspesialis', 'RI-REG', 'VISITE', 'SEDERHANA', 'DOKTER_SUBSP', ['89.04'], ['RI'], 'HARI', false],
  ['TK-VIS-UM', 'Visite dokter umum / dokter jaga', 'RI-REG', 'VISITE', 'SEDERHANA', 'DOKTER_UMUM', ['89.04'], ['RI'], 'HARI', false],
  ['TK-ASKEP', 'Asuhan keperawatan rawat inap', 'RI-REG', 'KEPERAWATAN', 'SEDERHANA', 'PERAWAT', [], ['RI'], 'HARI', false],
  ['TK-VIS-APT', 'Visite apoteker (pelayanan farmasi klinik)', 'FAR', 'KEFARMASIAN', 'SEDERHANA', 'APOTEKER', [], ['RI'], 'HARI', false],
  ['TK-KONS-GZ', 'Konseling gizi', 'GIZI', 'GIZI', 'SEDERHANA', 'AHLI_GIZI', [], ['RJ', 'RI'], 'KUNJUNGAN', false],
  ['TK-EKG', 'Perekaman EKG 12 sadapan', null, 'NON_OPERATIF', 'SEDERHANA', 'PERAWAT', ['89.52'], ['RJ', 'IGD', 'RI'], 'TINDAKAN', false],
  ['TK-INF', 'Pemasangan infus perifer', null, 'NON_OPERATIF', 'SEDERHANA', 'PERAWAT', ['38.93'], ['IGD', 'RI'], 'TINDAKAN', false],
  ['TK-NGT', 'Pemasangan selang nasogastrik (NGT)', null, 'NON_OPERATIF', 'KECIL', 'PERAWAT', ['96.07'], ['IGD', 'RI'], 'TINDAKAN', false],
  ['TK-KAT', 'Pemasangan kateter urin menetap', null, 'NON_OPERATIF', 'KECIL', 'PERAWAT', ['57.94'], ['IGD', 'RI'], 'TINDAKAN', false],
  ['TK-HECT', 'Penjahitan luka (hecting)', 'IGD-UM', 'NON_OPERATIF', 'KECIL', 'DOKTER_UMUM', ['86.59'], ['RJ', 'IGD'], 'TINDAKAN', true],
  ['TK-INC', 'Insisi dan drainase abses', null, 'NON_OPERATIF', 'KECIL', 'DOKTER_UMUM', ['86.04'], ['RJ', 'IGD'], 'TINDAKAN', true],
  ['TK-DEB', 'Debridement luka', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['86.22'], ['IGD', 'RI'], 'TINDAKAN', true],
  ['TK-EPIS', 'Tampon hidung anterior (epistaksis)', 'RJ-THT', 'NON_OPERATIF', 'KECIL', 'DOKTER_SP', ['21.01'], ['RJ', 'IGD'], 'TINDAKAN', false],
  ['TK-ETT', 'Intubasi endotrakeal', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['96.04'], ['IGD', 'RI'], 'TINDAKAN', true],
  ['TK-RJP', 'Resusitasi jantung paru', null, 'NON_OPERATIF', 'BESAR', 'DOKTER_UMUM', ['99.60'], ['IGD', 'RI'], 'TINDAKAN', false],
  ['TK-DC', 'Kardioversi / defibrilasi', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['99.62'], ['IGD', 'RI'], 'TINDAKAN', true],
  ['TK-WSD', 'Pemasangan WSD / chest tube', null, 'NON_OPERATIF', 'BESAR', 'DOKTER_SP', ['34.04'], ['IGD', 'RI'], 'TINDAKAN', true],
  ['TK-TORAK', 'Torakosentesis', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['34.91'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['TK-PARA', 'Parasentesis abdomen', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['54.91'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['TK-LP', 'Pungsi lumbal', null, 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['03.31'], ['RI'], 'TINDAKAN', true],
  ['TK-CVC', 'Pemasangan kateter vena sentral', 'RI-ICU', 'NON_OPERATIF', 'BESAR', 'DOKTER_SP', ['38.93'], ['RI'], 'TINDAKAN', true],
  ['TK-VENT', 'Ventilasi mekanik invasif', 'RI-ICU', 'NON_OPERATIF', 'BESAR', 'DOKTER_SP', ['96.71'], ['RI'], 'HARI', true],
  ['TK-NIV', 'Ventilasi non-invasif (CPAP/BiPAP)', 'RI-ICU', 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['93.90'], ['IGD', 'RI'], 'HARI', true],
  ['TK-HFNC', 'Terapi oksigen aliran tinggi (HFNC)', 'RI-ICU', 'NON_OPERATIF', 'SEDANG', 'DOKTER_SP', ['93.96'], ['IGD', 'RI'], 'HARI', false], // v0.91.0: 93.96 = kode pendekatan (asumsi)
  ['TK-TRF', 'Transfusi packed red cells (per kantong)', 'BDRS', 'NON_OPERATIF', 'KECIL', 'PERAWAT', ['99.04'], ['IGD', 'RI'], 'TINDAKAN', true],
  ['TK-HD', 'Hemodialisis (per sesi)', 'HD', 'NON_OPERATIF', 'BESAR', 'DOKTER_SP', ['39.95'], ['RJ', 'RI'], 'SESI', true],
  ['TK-KEMO', 'Pemberian kemoterapi intravena', 'RJ-ONK', 'NON_OPERATIF', 'SEDANG', 'DOKTER_SUBSP', ['99.25'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['TK-ECHO', 'Ekokardiografi transtorakal', 'RJ-JAN', 'PENUNJANG', 'SEDANG', 'DOKTER_SP', ['88.72'], ['RJ', 'RI'], 'TINDAKAN', false],
  ['TK-EGD', 'Esofagogastroduodenoskopi (EGD)', null, 'NON_OPERATIF', 'BESAR', 'DOKTER_SUBSP', ['45.13'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['TK-KOLON', 'Kolonoskopi', null, 'NON_OPERATIF', 'BESAR', 'DOKTER_SUBSP', ['45.23'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['TK-RAD-THX', 'Foto toraks PA', 'RAD', 'PENUNJANG', 'SEDERHANA', 'RADIOGRAFER', ['87.44'], ['RJ', 'IGD', 'RI'], 'TINDAKAN', false],
  ['TK-CT-KEP', 'CT scan kepala tanpa kontras', 'RAD', 'PENUNJANG', 'SEDANG', 'RADIOGRAFER', ['87.03'], ['RJ', 'IGD', 'RI'], 'TINDAKAN', false],
  ['TK-FISIO', 'Fisioterapi (per sesi)', 'REHAB', 'REHAB', 'SEDERHANA', 'FISIOTERAPIS', ['93.39'], ['RJ', 'RI'], 'SESI', false],
  ['TK-PN', 'Persalinan normal', 'VK', 'PERSALINAN', 'SEDANG', 'BIDAN', ['73.59'], ['RI'], 'TINDAKAN', true],
  ['TK-VAKUM', 'Persalinan dengan ekstraksi vakum', 'VK', 'PERSALINAN', 'BESAR', 'DOKTER_SP', ['72.71'], ['RI'], 'TINDAKAN', true],
  ['TK-ANES-SPN', 'Anestesi spinal', 'IBS', 'ANESTESI', 'SEDANG', 'DOKTER_SP', ['03.91'], ['RI'], 'TINDAKAN', true],
  ['OP-KUR', 'Kuretase (dilatasi & kuretase)', 'VK', 'OPERATIF', 'KECIL', 'DOKTER_SP', ['69.09'], ['RI'], 'TINDAKAN', true],
  ['OP-EKSISI', 'Eksisi lesi / tumor jaringan lunak kecil', 'IBS', 'OPERATIF', 'KECIL', 'DOKTER_SP', ['86.3'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['OP-SC', 'Seksio sesarea', 'IBS', 'OPERATIF', 'BESAR', 'DOKTER_SP', ['74.1'], ['RI'], 'TINDAKAN', true],
  ['OP-APP', 'Apendektomi terbuka', 'IBS', 'OPERATIF', 'SEDANG', 'DOKTER_SP', ['47.09'], ['RI'], 'TINDAKAN', true],
  ['OP-LAPAPP', 'Apendektomi laparoskopik', 'IBS', 'OPERATIF', 'BESAR', 'DOKTER_SP', ['47.01'], ['RI'], 'TINDAKAN', true],
  ['OP-HERN', 'Herniorafi inguinal unilateral', 'IBS', 'OPERATIF', 'SEDANG', 'DOKTER_SP', ['53.00'], ['RI'], 'TINDAKAN', true],
  ['OP-TONS', 'Tonsilektomi', 'IBS', 'OPERATIF', 'SEDANG', 'DOKTER_SP', ['28.2'], ['RI'], 'TINDAKAN', true],
  ['OP-TRACH', 'Trakeostomi', 'IBS', 'OPERATIF', 'SEDANG', 'DOKTER_SP', ['31.1'], ['RI'], 'TINDAKAN', true],
  ['OP-PHACO', 'Fakoemulsifikasi + pemasangan lensa intraokular', 'IBS', 'OPERATIF', 'BESAR', 'DOKTER_SP', ['13.41', '13.71'], ['RJ', 'RI'], 'TINDAKAN', true],
  ['OP-HIST', 'Histerektomi total abdominal', 'IBS', 'OPERATIF', 'BESAR', 'DOKTER_SP', ['68.49'], ['RI'], 'TINDAKAN', true],
  ['OP-ORIF', 'Reposisi terbuka & fiksasi interna (ORIF) femur', 'IBS', 'OPERATIF', 'BESAR', 'DOKTER_SP', ['79.35'], ['RI'], 'TINDAKAN', true],
  ['OP-LAPCHOL', 'Kolesistektomi laparoskopik', 'IBS', 'OPERATIF', 'KHUSUS', 'DOKTER_SP', ['51.23'], ['RI'], 'TINDAKAN', true],
  ['OP-TKR', 'Artroplasti lutut total (TKR)', 'IBS', 'OPERATIF', 'KHUSUS', 'DOKTER_SUBSP', ['81.54'], ['RI'], 'TINDAKAN', true],
  ['OP-CRANI', 'Kraniotomi', 'IBS', 'OPERATIF', 'KHUSUS', 'DOKTER_SP', ['01.24'], ['RI'], 'TINDAKAN', true],
  ['OP-PCI', 'Intervensi koroner perkutan + stent bersalut obat', 'CATHLAB', 'OPERATIF', 'KHUSUS', 'DOKTER_SUBSP', ['00.66', '36.07'], ['RI'], 'TINDAKAN', true],
  ['ADM-RJ', 'Administrasi pendaftaran rawat jalan', 'ADM', 'ADMINISTRASI', 'SEDERHANA', 'NON_NAKES', [], ['RJ'], 'KUNJUNGAN', false],
  ['ADM-RI', 'Administrasi rawat inap', 'ADM', 'ADMINISTRASI', 'SEDERHANA', 'NON_NAKES', [], ['RI'], 'TINDAKAN', false],
  ['ADM-SKS', 'Surat keterangan sehat', 'ADM', 'ADMINISTRASI', 'SEDERHANA', 'DOKTER_UMUM', ['89.7'], ['RJ'], 'TINDAKAN', false],
  ['ADM-RESUME', 'Salinan resume medis', 'ADM', 'ADMINISTRASI', 'SEDERHANA', 'NON_NAKES', [], ['RJ', 'RI'], 'TINDAKAN', false],
  ['LN-AMB', 'Ambulans dalam kota (per trip)', 'AMB', 'LAINNYA', 'SEDERHANA', 'PERAWAT', [], ['RJ', 'IGD', 'RI'], 'TINDAKAN', false],
  ['LN-JNZ', 'Perawatan jenazah', 'JNZ', 'LAINNYA', 'SEDERHANA', 'NON_NAKES', [], ['IGD', 'RI'], 'TINDAKAN', false],
];

/* Tarif akomodasi/layanan per hari (ASUMSI, kelas acuan & non-kelas) — [service_code, { kelas: total }] — dipecah 85% jasa sarana, 15% jasa keperawatan */
export const HCS_SERVICE_TARIFFS = [
  ['RI-REG', { KRIS: 200000, III: 150000, II: 250000, I: 400000, VIP: 750000, VVIP: 1500000 }],
  ['RI-ISO', { KRIS: 350000, III: 300000, II: 350000, I: 500000 }],
  ['RI-ICU', { NONE: 1250000 }], ['RI-ICCU', { NONE: 1250000 }], ['RI-HCU', { NONE: 750000 }], ['RI-NICU', { NONE: 1000000 }], ['RI-PICU', { NONE: 1000000 }],
  ['RJ-EKS', { NONE: 150000 }], ['IGD-UM', { NONE: 75000 }], ['IGD-PONEK', { NONE: 75000 }], ['MCU', { NONE: 750000 }],
];

/* Baris tarif simulasi untuk daftar tarif contoh (status DRAFT, is_assumption) */
export function simulationRows() {
  const s = HCS_DEFAULTS, rows = [];
  for (const [code, , , kind, complexity, performer, , settings] of HCS_PROCEDURES) {
    const base = simulateBase({ kind, complexity, performer }, s);
    for (const c of classesFor(settings)) rows.push({ item_type: 'TINDAKAN', item_code: code, class_code: c, ...scaleClass(base, s.class_factor[c], s.rounding) });
  }
  for (const [code, map] of HCS_SERVICE_TARIFFS) for (const [c, total] of Object.entries(map)) {
    const kep = Math.round(total * 0.15 / 500) * 500;
    rows.push({ item_type: 'LAYANAN', item_code: code, class_code: c, jasa_sarana: total - kep, jasa_medis: 0, jasa_keperawatan: kep, jasa_lain: 0 });
  }
  return rows;
}
export const HCS_SIM_SCHEDULE = ['SIMULASI-2027', 'Simulasi Tarif Umum 2027 (ASUMSI — bukan tarif resmi)', 'UMUM', '2027-01-01',
  'Nilai rupiah dihasilkan otomatis dari asumsi kategori tindakan & faktor kelas untuk uji coba aplikasi. Ganti dengan hasil perhitungan unit cost RS dan tetapkan melalui SK/Peraturan Kepala Daerah sebelum diaktifkan.'];
