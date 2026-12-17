/* Sertifikat Kematian & Pengodean Penyebab Dasar Kematian / UCoD (v0.103.0) — schema `ucod`.
   Tidak membuat repositori tandingan: pasien & episode memakai reg.patient / reg.encounter; waktu kematian dari penanda "Meninggal"
   (reg.patient.deceased_at, lihat lib/deceased.js); diagnosa episode dari cws.diagnosis; terminologi ICD-10 dari cts_concepts.
   - ucod.certificate : sertifikat medis penyebab kematian (format internasional WHO: Bagian I a–d + selang waktu, Bagian II, cara kematian, kehamilan)
                        draft → issued → void. Satu sertifikat aktif per pasien (indeks unik parsial); koreksi = batalkan + revisi baru.
   - ucod.coding      : riwayat pengodean penyebab dasar (append-only): hasil engine, konfirmasi koder, override koder (alasan wajib)
   - ucod.rule        : tabel aturan engine (hubungan sebab-akibat, linkage, spesifisitas, …); benih bawaan + aturan buatan admin
   - ucod.audit       : jejak audit append-only (sertifikat & aturan)
   - ucod.counter     : nomor sertifikat per tahun
   Migrasi additive & idempoten; tidak ada DROP/TRUNCATE; benih aturan tidak menimpa perubahan admin. */
export const UCOD_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS ucod;

CREATE TABLE IF NOT EXISTS ucod.certificate (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  status varchar(8) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','void')),
  certificate_no varchar(30), revision smallint NOT NULL DEFAULT 1, supersedes_id uuid REFERENCES ucod.certificate(id),
  content jsonb NOT NULL DEFAULT '{}'::jsonb, death_at timestamptz, death_place varchar(160) NOT NULL DEFAULT '',
  certifier_id integer REFERENCES users(id) ON DELETE SET NULL, issued_at timestamptz, issued_by integer REFERENCES users(id) ON DELETE SET NULL,
  void_reason text, voided_at timestamptz, voided_by integer REFERENCES users(id) ON DELETE SET NULL,
  ucod_code varchar(20), ucod_status varchar(12), ucod_source varchar(10), ucod_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_ucod_cert_active ON ucod.certificate (patient_id) WHERE status <> 'void';
CREATE UNIQUE INDEX IF NOT EXISTS uq_ucod_cert_no ON ucod.certificate (certificate_no) WHERE certificate_no IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_ucod_cert_enc ON ucod.certificate (encounter_id);
CREATE INDEX IF NOT EXISTS ix_ucod_cert_status ON ucod.certificate (status, ucod_status);

CREATE TABLE IF NOT EXISTS ucod.coding (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), certificate_id uuid NOT NULL REFERENCES ucod.certificate(id),
  kind varchar(10) NOT NULL CHECK (kind IN ('engine','confirm','override')),
  ucod_code varchar(20), status varchar(12) NOT NULL CHECK (status IN ('auto','review','incomplete','confirmed','overridden')),
  result jsonb, engine_version varchar(20), rules_hash varchar(64), input_hash varchar(64), reason text,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ucod_coding_cert ON ucod.coding (certificate_id, created_at DESC);

CREATE TABLE IF NOT EXISTS ucod.rule (
  key varchar(80) PRIMARY KEY, kind varchar(12) NOT NULL CHECK (kind IN ('causal','linkage','specific','early_late','sequela','trivial','illdefined','mode','unlikely')),
  data jsonb NOT NULL, enabled boolean NOT NULL DEFAULT true, builtin boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT '', note text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS ucod.audit (
  id bigserial PRIMARY KEY, certificate_id uuid REFERENCES ucod.certificate(id), rule_key varchar(80),
  action varchar(24) NOT NULL, detail jsonb, actor_id integer REFERENCES users(id) ON DELETE SET NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ucod_audit_cert ON ucod.audit (certificate_id, at DESC);

CREATE TABLE IF NOT EXISTS ucod.counter (year smallint PRIMARY KEY, last_no integer NOT NULL DEFAULT 0);
`;
