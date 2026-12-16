/* Master Alat Kesehatan (Pharmacy & Medical Device).
   - Katalog produk alkes mengacu KFA SATUSEHAT (Kamus Farmasi & Alat Kesehatan; product_type alkes) dan izin edar Kemenkes (AKL/AKD/PKRT).
   - Kelas risiko A–D & kategori mengacu Permenkes 62/2017 tentang Izin Edar Alat Kesehatan, AKD dan PKRT (wajib diverifikasi).
   - Inventaris unit alat (aset, nomor seri, lokasi, kalibrasi) → resource FHIR Device SATUSEHAT.
   - v0.100.0: REST client per unit alat (cws.device_unit_rest) — endpoint, metode, header, autentikasi (rahasia dienkripsi), uji koneksi,
     dan pemetaan respons JSON → isian unit. Lokasi terstruktur (device_unit.space_id → rwm.space) ditambahkan di scripts/migrate.mjs
     karena rwm.space dibuat setelah skema ini. Seluruhnya aditif & idempoten. */
export const ALKES_SCHEMA = `
CREATE TABLE IF NOT EXISTS cws.device (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(40) NOT NULL UNIQUE, name text NOT NULL,
  kfa_code varchar(40), kfa_display text, nie varchar(60), registration_type varchar(10) NOT NULL DEFAULT 'AKL'
    CHECK (registration_type IN ('AKL','AKD','PKRT','LAINNYA')),
  risk_class varchar(1) CHECK (risk_class IS NULL OR risk_class IN ('A','B','C','D')),
  category varchar(80) NOT NULL DEFAULT '', subcategory varchar(120) NOT NULL DEFAULT '',
  device_kind varchar(10) NOT NULL DEFAULT 'BHP' CHECK (device_kind IN ('BHP','ALAT','IMPLAN','REAGEN')),
  brand varchar(120) NOT NULL DEFAULT '', model varchar(120) NOT NULL DEFAULT '', manufacturer varchar(160) NOT NULL DEFAULT '', origin_country varchar(60) NOT NULL DEFAULT '',
  uom varchar(30) NOT NULL DEFAULT 'pcs', packaging varchar(80) NOT NULL DEFAULT '',
  sterile boolean NOT NULL DEFAULT false, single_use boolean NOT NULL DEFAULT false, electromedic boolean NOT NULL DEFAULT false, latex boolean NOT NULL DEFAULT false,
  calibration_months smallint, kfa_raw jsonb, source varchar(12) NOT NULL DEFAULT 'CONTOH', verified boolean NOT NULL DEFAULT false, is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_device_name ON cws.device USING gin (lower(name) gin_trgm_ops);
CREATE UNIQUE INDEX IF NOT EXISTS uq_cws_device_kfa ON cws.device (kfa_code) WHERE kfa_code IS NOT NULL;
CREATE TABLE IF NOT EXISTS cws.device_unit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), device_id uuid NOT NULL REFERENCES cws.device(id), asset_code varchar(60) NOT NULL UNIQUE,
  serial_number varchar(80), udi varchar(120), location varchar(160) NOT NULL DEFAULT '', unit_id integer REFERENCES units(id) ON DELETE SET NULL,
  status varchar(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive','disposed')),
  acquired_on date, last_calibration date, next_calibration date, calibration_cert varchar(80), calibration_by varchar(120),
  satusehat_device_id varchar(80), notes text NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cws_device_unit_cal ON cws.device_unit (next_calibration) WHERE status IN ('active','maintenance');
CREATE TABLE IF NOT EXISTS cws.device_unit_rest (
  unit_id uuid PRIMARY KEY REFERENCES cws.device_unit(id) ON DELETE CASCADE, enabled boolean NOT NULL DEFAULT true,
  base_url varchar(300) NOT NULL, method varchar(6) NOT NULL DEFAULT 'GET' CHECK (method IN ('GET','HEAD','POST','PUT','PATCH')), path varchar(300) NOT NULL DEFAULT '/',
  query jsonb NOT NULL DEFAULT '[]', headers jsonb NOT NULL DEFAULT '[]', body text NOT NULL DEFAULT '',
  auth_type varchar(8) NOT NULL DEFAULT 'NONE' CHECK (auth_type IN ('NONE','BEARER','BASIC','APIKEY')), auth_name varchar(120) NOT NULL DEFAULT '',
  auth_in varchar(6) NOT NULL DEFAULT 'header' CHECK (auth_in IN ('header','query')), auth_secret_enc text,
  timeout_ms integer NOT NULL DEFAULT 8000, field_map jsonb NOT NULL DEFAULT '[]', config_hash varchar(64),
  last_test_at timestamptz, last_test_ok boolean, last_test_status integer, last_test_ms integer, last_test_error text,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS cws.device_log (
  id bigserial PRIMARY KEY, device_id uuid, unit_id uuid, actor_id integer REFERENCES users(id) ON DELETE SET NULL, action varchar(30) NOT NULL, detail jsonb, at timestamptz NOT NULL DEFAULT now());
`;
/* Kategori alkes (kelompok jenis alat, mengacu klasifikasi Permenkes 62/2017 — perlu verifikasi) */
export const ALKES_CATEGORIES = [
  'Peralatan Kimia Klinik dan Toksikologi Klinik', 'Peralatan Hematologi dan Patologi', 'Peralatan Imunologi dan Mikrobiologi', 'Peralatan Anestesi',
  'Peralatan Kardiologi', 'Peralatan Gigi', 'Peralatan Telinga, Hidung dan Tenggorokan', 'Peralatan Gastroenterologi-Urologi',
  'Peralatan Rumah Sakit Umum dan Perorangan', 'Peralatan Neurologi', 'Peralatan Obstetrik dan Ginekologi', 'Peralatan Mata', 'Peralatan Ortopedi',
  'Peralatan Kesehatan Fisik', 'Peralatan Radiologi', 'Peralatan Bedah Umum dan Bedah Plastik', 'Diagnostik In Vitro',
];
/* Contoh produk generik (TANPA kode KFA/NIE — wajib dilengkapi dari KFA SATUSEHAT & izin edar).
   [kode, nama, jenis, kelas risiko, kategori-index, satuan, steril, sekali pakai, elektromedik, kalibrasi (bulan)] */
export const ALKES_SAMPLES = [
  ['AK-SPUIT3', 'Spuit 3 mL dengan jarum 23G', 'BHP', 'B', 8, 'pcs', true, true, false, null],
  ['AK-SPUIT5', 'Spuit 5 mL dengan jarum 23G', 'BHP', 'B', 8, 'pcs', true, true, false, null],
  ['AK-IVCATH20', 'IV Catheter 20G', 'BHP', 'B', 8, 'pcs', true, true, false, null],
  ['AK-INFSET', 'Infus set dewasa (makro)', 'BHP', 'B', 8, 'pcs', true, true, false, null],
  ['AK-HANDSCOEN', 'Sarung tangan pemeriksaan non-steril (M)', 'BHP', 'A', 8, 'box', false, true, false, null],
  ['AK-GLOVESTER', 'Sarung tangan bedah steril 7,0', 'BHP', 'B', 15, 'pasang', true, true, false, null],
  ['AK-FOLEY16', 'Kateter urin Foley 16 Fr', 'BHP', 'B', 7, 'pcs', true, true, false, null],
  ['AK-NGT16', 'Selang nasogastrik (NGT) 16 Fr', 'BHP', 'B', 7, 'pcs', true, true, false, null],
  ['AK-MASKERBDH', 'Masker bedah 3 ply', 'BHP', 'A', 15, 'box', false, true, false, null],
  ['AK-KASA', 'Kasa steril 10 x 10 cm', 'BHP', 'A', 15, 'pak', true, true, false, null],
  ['AK-BENANG', 'Benang bedah absorbable 3-0', 'BHP', 'C', 15, 'pcs', true, true, false, null],
  ['AK-STENT', 'Stent koroner (drug eluting)', 'IMPLAN', 'D', 4, 'pcs', true, true, false, null],
  ['AK-ECG', 'Elektrokardiograf 12 lead', 'ALAT', 'B', 4, 'unit', false, false, true, 12],
  ['AK-DEFIB', 'Defibrilator', 'ALAT', 'C', 4, 'unit', false, false, true, 12],
  ['AK-PMON', 'Patient monitor', 'ALAT', 'B', 4, 'unit', false, false, true, 12],
  ['AK-SYRPUMP', 'Syringe pump', 'ALAT', 'C', 8, 'unit', false, false, true, 12],
  ['AK-INFPUMP', 'Infusion pump', 'ALAT', 'C', 8, 'unit', false, false, true, 12],
  ['AK-VENT', 'Ventilator', 'ALAT', 'C', 3, 'unit', false, false, true, 12],
  ['AK-TENSI', 'Tensimeter digital', 'ALAT', 'B', 4, 'unit', false, false, true, 12],
  ['AK-OXIM', 'Pulse oximeter', 'ALAT', 'B', 3, 'unit', false, false, true, 12],
  ['AK-USG', 'Ultrasonografi (USG)', 'ALAT', 'B', 14, 'unit', false, false, true, 12],
  ['AK-GLUCO', 'Glukometer', 'ALAT', 'B', 0, 'unit', false, false, true, 12],
  ['AK-STRIPGLU', 'Strip tes glukosa darah', 'REAGEN', 'B', 16, 'box', false, true, false, null],
];
