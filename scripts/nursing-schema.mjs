/* Skema Master Nursing Care Management (Blueprint NCM v1.0, bab 8).
   Tahap 1 — Terminology Repository; Tahap 2 — Clinical Mapping Engine.
   Keputusan teknis:
   - PK internal BIGSERIAL; kode SDKI/SLKI/SIKI = business key unik per versi standar & revisi.
   - Setiap revisi = baris baru (revision_no, supersedes_id). Baris "published" tidak pernah diubah;
     perubahan dibuat sebagai revisi draft lalu melalui review → approve → publish (version immutability).
   - Mapping merujuk konsep (versi standar + kode), bukan baris revisi, sehingga tetap valid saat istilah direvisi.
   - Mapping SDKI–SLKI & SDKI–SIKI disimpan dalam satu tabel bertipe (target_kind).
   - Tidak ada hard delete untuk entri yang pernah terbit/direferensikan (AC-13).
   Tidak ada konten SDKI/SLKI/SIKI yang di-seed: isi wajib diimpor dari sumber resmi yang berizin. */
const GOV = `
  status VARCHAR(12) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','review','approved','published','deprecated')),
  revision_no INTEGER NOT NULL DEFAULT 1,
  supersedes_id BIGINT,
  source_id BIGINT REFERENCES nursing_reference_source(id),
  effective_date DATE,
  deprecated_reason TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL, reviewed_at TIMESTAMPTZ, review_note TEXT,
  approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL, approved_at TIMESTAMPTZ,
  published_by INTEGER REFERENCES users(id) ON DELETE SET NULL, published_at TIMESTAMPTZ`;

const term = (t, extra) => `
CREATE TABLE IF NOT EXISTS ${t} (
  id BIGSERIAL PRIMARY KEY,
  version_id BIGINT NOT NULL REFERENCES nursing_standard_version(id),
  code VARCHAR(20) NOT NULL,
  name TEXT NOT NULL,
  definition TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',${extra}${GOV},
  UNIQUE (version_id, code, revision_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS ${t}_one_published ON ${t} (version_id, code) WHERE status = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS ${t}_one_open ON ${t} (version_id, code) WHERE status IN ('draft','review','approved');
CREATE INDEX IF NOT EXISTS ${t}_search ON ${t} USING gin (lower(code || ' ' || name) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ${t}_status ON ${t} (status);`;

export const NURSING_SCHEMA = `
CREATE TABLE IF NOT EXISTS nursing_reference_source (
  id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL, publisher TEXT NOT NULL DEFAULT '', edition TEXT NOT NULL DEFAULT '',
  year INTEGER, isbn TEXT NOT NULL DEFAULT '', url TEXT NOT NULL DEFAULT '', license_note TEXT NOT NULL DEFAULT '',
  is_active BOOLEAN NOT NULL DEFAULT true,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS nursing_standard_version (
  id BIGSERIAL PRIMARY KEY,
  terminology VARCHAR(4) NOT NULL CHECK (terminology IN ('SDKI','SLKI','SIKI')),
  label TEXT NOT NULL, edition TEXT NOT NULL DEFAULT '', year INTEGER,
  source_id BIGINT REFERENCES nursing_reference_source(id),
  status VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','retired')),
  effective_date DATE, notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (terminology, label));
CREATE UNIQUE INDEX IF NOT EXISTS nursing_version_one_active ON nursing_standard_version (terminology) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS nursing_category (
  id BIGSERIAL PRIMARY KEY, code VARCHAR(20) NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  verified BOOLEAN NOT NULL DEFAULT false, source_id BIGINT REFERENCES nursing_reference_source(id),
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS nursing_subcategory (
  id BIGSERIAL PRIMARY KEY, category_id BIGINT NOT NULL REFERENCES nursing_category(id),
  code VARCHAR(20) NOT NULL UNIQUE, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0, status VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  verified BOOLEAN NOT NULL DEFAULT false,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, category_id));

${term('nursing_sdki', `
  diagnosis_type VARCHAR(10) NOT NULL CHECK (diagnosis_type IN ('aktual','risiko','promosi')),
  category_id BIGINT REFERENCES nursing_category(id),
  subcategory_id BIGINT,
  FOREIGN KEY (subcategory_id, category_id) REFERENCES nursing_subcategory(id, category_id),`)}
CREATE TABLE IF NOT EXISTS nursing_sdki_etiology (id BIGSERIAL PRIMARY KEY, sdki_id BIGINT NOT NULL REFERENCES nursing_sdki(id) ON DELETE CASCADE,
  etiology_group TEXT NOT NULL DEFAULT '', description TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS nursing_sdki_symptom (id BIGSERIAL PRIMARY KEY, sdki_id BIGINT NOT NULL REFERENCES nursing_sdki(id) ON DELETE CASCADE,
  level VARCHAR(5) NOT NULL CHECK (level IN ('mayor','minor')), data_type VARCHAR(9) NOT NULL CHECK (data_type IN ('subjektif','objektif')),
  description TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS nursing_sdki_risk_factor (id BIGSERIAL PRIMARY KEY, sdki_id BIGINT NOT NULL REFERENCES nursing_sdki(id) ON DELETE CASCADE,
  description TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS nursing_sdki_clinical_condition (id BIGSERIAL PRIMARY KEY, sdki_id BIGINT NOT NULL REFERENCES nursing_sdki(id) ON DELETE CASCADE,
  description TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0);

${term('nursing_slki', `
  expectation VARCHAR(10) NOT NULL CHECK (expectation IN ('meningkat','menurun','membaik')),`)}
CREATE TABLE IF NOT EXISTS nursing_slki_indicator (id BIGSERIAL PRIMARY KEY, slki_id BIGINT NOT NULL REFERENCES nursing_slki(id) ON DELETE CASCADE,
  name TEXT NOT NULL, measurement_type TEXT NOT NULL DEFAULT '', unit TEXT NOT NULL DEFAULT '', sequence_no INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS nursing_slki_scale (id BIGSERIAL PRIMARY KEY, indicator_id BIGINT NOT NULL REFERENCES nursing_slki_indicator(id) ON DELETE CASCADE,
  score SMALLINT NOT NULL CHECK (score BETWEEN 1 AND 10), description TEXT NOT NULL, UNIQUE (indicator_id, score));

${term('nursing_siki', '')}
CREATE TABLE IF NOT EXISTS nursing_siki_activity (id BIGSERIAL PRIMARY KEY, siki_id BIGINT NOT NULL REFERENCES nursing_siki(id) ON DELETE CASCADE,
  activity_type VARCHAR(12) NOT NULL CHECK (activity_type IN ('observasi','terapeutik','edukasi','kolaborasi')),
  description TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0);

CREATE TABLE IF NOT EXISTS nursing_terminology_alias (id BIGSERIAL PRIMARY KEY,
  terminology_type VARCHAR(4) NOT NULL CHECK (terminology_type IN ('SDKI','SLKI','SIKI')), terminology_id BIGINT NOT NULL,
  alias TEXT NOT NULL, UNIQUE (terminology_type, terminology_id, alias));
CREATE INDEX IF NOT EXISTS nursing_alias_search ON nursing_terminology_alias USING gin (lower(alias) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS nursing_mapping (
  id BIGSERIAL PRIMARY KEY,
  target_kind VARCHAR(4) NOT NULL CHECK (target_kind IN ('SLKI','SIKI')),
  sdki_version_id BIGINT NOT NULL REFERENCES nursing_standard_version(id), sdki_code VARCHAR(20) NOT NULL,
  target_version_id BIGINT NOT NULL REFERENCES nursing_standard_version(id), target_code VARCHAR(20) NOT NULL,
  priority SMALLINT NOT NULL DEFAULT 2 CHECK (priority BETWEEN 1 AND 3),
  clinical_rationale TEXT NOT NULL DEFAULT '', reference_note TEXT NOT NULL DEFAULT '',${GOV},
  UNIQUE (target_kind, sdki_version_id, sdki_code, target_version_id, target_code, revision_no)
);
CREATE UNIQUE INDEX IF NOT EXISTS nursing_mapping_one_published ON nursing_mapping (target_kind, sdki_version_id, sdki_code, target_version_id, target_code) WHERE status = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS nursing_mapping_one_open ON nursing_mapping (target_kind, sdki_version_id, sdki_code, target_version_id, target_code) WHERE status IN ('draft','review','approved');
CREATE INDEX IF NOT EXISTS nursing_mapping_sdki ON nursing_mapping (sdki_version_id, sdki_code);

CREATE TABLE IF NOT EXISTS nursing_master_audit (
  id BIGSERIAL PRIMARY KEY, actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(30) NOT NULL, entity_type VARCHAR(12) NOT NULL, entity_id BIGINT,
  from_status VARCHAR(12), to_status VARCHAR(12), reason TEXT, detail JSONB, created_at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS nursing_audit_entity ON nursing_master_audit (entity_type, entity_id, created_at DESC);
CREATE INDEX IF NOT EXISTS nursing_audit_time ON nursing_master_audit (created_at DESC);

-- v0.15: teks implementasi (kalimat dokumentasi tindakan) pada aktivitas SIKI
ALTER TABLE nursing_siki_activity ADD COLUMN IF NOT EXISTS implementation_text TEXT NOT NULL DEFAULT '';

-- v0.15: jejak impor paket master (sekali per paket; hash isi)
CREATE TABLE IF NOT EXISTS nursing_import_log (
  id BIGSERIAL PRIMARY KEY, payload_hash VARCHAR(64) NOT NULL UNIQUE, source_title TEXT NOT NULL,
  summary JSONB NOT NULL DEFAULT '{}', applied_at TIMESTAMPTZ NOT NULL DEFAULT now());

-- v0.15: CTS Builder — Template Asuhan Keperawatan (Lapisan 3 blueprint NCM).
-- Template merujuk konsep (versi + kode) dan menyimpan pilihan indikator/aktivitas bawaan; perawat tetap dapat menyesuaikan.
CREATE TABLE IF NOT EXISTS nursing_care_template (
  id BIGSERIAL PRIMARY KEY,
  code VARCHAR(30) NOT NULL,
  name TEXT NOT NULL,
  context VARCHAR(20) NOT NULL DEFAULT 'umum' CHECK (context IN ('umum','igd','rawat_inap','icu','maternitas','perinatologi','anak','bedah','rawat_jalan','jiwa')),
  sdki_version_id BIGINT NOT NULL REFERENCES nursing_standard_version(id), sdki_code VARCHAR(20) NOT NULL,
  description TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',${GOV},
  UNIQUE (code, revision_no));
CREATE UNIQUE INDEX IF NOT EXISTS nursing_template_one_published ON nursing_care_template (code) WHERE status = 'published';
CREATE UNIQUE INDEX IF NOT EXISTS nursing_template_one_open ON nursing_care_template (code) WHERE status IN ('draft','review','approved');
CREATE INDEX IF NOT EXISTS nursing_template_sdki ON nursing_care_template (sdki_version_id, sdki_code);
CREATE INDEX IF NOT EXISTS nursing_template_search ON nursing_care_template USING gin (lower(code || ' ' || name) gin_trgm_ops);
CREATE TABLE IF NOT EXISTS nursing_care_template_item (
  id BIGSERIAL PRIMARY KEY, template_id BIGINT NOT NULL REFERENCES nursing_care_template(id) ON DELETE CASCADE,
  item_kind VARCHAR(4) NOT NULL CHECK (item_kind IN ('SLKI','SIKI')),
  target_version_id BIGINT NOT NULL REFERENCES nursing_standard_version(id), target_code VARCHAR(20) NOT NULL,
  is_default BOOLEAN NOT NULL DEFAULT true, sequence_no INTEGER NOT NULL DEFAULT 0,
  indicators JSONB NOT NULL DEFAULT '[]',   -- SLKI: nama indikator yang dipakai
  activities JSONB NOT NULL DEFAULT '[]',   -- SIKI: [{activity_type, description}] yang dipakai
  UNIQUE (template_id, item_kind, target_code));
`;

/* Klasifikasi awal SDKI (5 kategori, 14 subkategori) sebagai DRAFT belum terverifikasi —
   wajib dicocokkan Komite Keperawatan dengan edisi resmi yang dipakai RS (blueprint 6.4). */
export const NURSING_CLASSIFICATION = [
  ['FIS', 'Fisiologis', [['RES', 'Respirasi'], ['SIR', 'Sirkulasi'], ['NUT', 'Nutrisi dan Cairan'], ['ELI', 'Eliminasi'], ['AKT', 'Aktivitas dan Istirahat'], ['NEU', 'Neurosensori'], ['REP', 'Reproduksi dan Seksualitas']]],
  ['PSI', 'Psikologis', [['NYE', 'Nyeri dan Kenyamanan'], ['EGO', 'Integritas Ego'], ['TUM', 'Pertumbuhan dan Perkembangan']]],
  ['PER', 'Perilaku', [['KEB', 'Kebersihan Diri'], ['PNY', 'Penyuluhan dan Pembelajaran']]],
  ['REL', 'Relasional', [['INT', 'Interaksi Sosial']]],
  ['LIN', 'Lingkungan', [['KEA', 'Keamanan dan Proteksi']]],
];
