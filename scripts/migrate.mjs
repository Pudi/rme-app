// Membuat tabel & data awal (idempoten). Dijalankan otomatis saat `npm run build`.
import { pool, hashPassword } from './_db.mjs';
import { MENUS, PUBLIC_MENUS, LEGACY, CTS_ROLES, POLICIES, CTS_SYSTEMS, CTS_PATHS, STANDARD_GROUPS } from './catalog.mjs';
import { RELEASES, ARTICLES } from './help-content.mjs';
import { REG_SCHEMA, CLINICS, PAYERS } from './reg-schema.mjs';
import { NURSING_SCHEMA, NURSING_CLASSIFICATION } from './nursing-schema.mjs';
import { RWM_SCHEMA, RWM_FUNCTIONS } from './rwm-schema.mjs';
import { SIMKAR_SCHEMA, SIMKAR_BASELINE } from './simkar-schema.mjs';
import { SAK_SCHEMA, SAK_SETTINGS, SAK_DOMAINS, SAK_INDICATORS } from './sak-schema.mjs';
import { WL_SCHEMA } from './wl-schema.mjs';
import { MDI_SCHEMA, PROVINCES, REGENCIES } from './mdi-schema.mjs';
import { ALKES_SCHEMA, ALKES_CATEGORIES, ALKES_SAMPLES } from './alkes-schema.mjs';
import { MDC_SCHEMA } from './mdc-schema.mjs';
import { RIS_SCHEMA, RIS_MODALITIES } from './ris-schema.mjs';
import { ICU_SCHEMA, ICU_SETTING } from './icu-schema.mjs';
import { RPT_SCHEMA } from './rpt-schema.mjs';
import { UCOD_SCHEMA } from './ucod-schema.mjs';
import { DEFAULT_RULES as UCOD_RULES } from './ucod-rules-default.mjs';
import { applyRealtime } from './rt-schema.mjs';
import { EWS_SCHEMA, EWS_SETTINGS, EWS_PARAMS, EWS_INSTRUMENTS, EWS_RULESETS, EWS_ESCALATION, EWS_GOLDEN_NEWS2 } from './ews-schema.mjs';
import { MPP_SCHEMA, MPP_SETTINGS, MPP_CRITERIA, MPP_BARRIERS, MPP_CLAIM_ITEMS, MPP_LOS_TARGETS } from './mpp-schema.mjs';
import { CWS_SCHEMA, SERVICES, SERVICES_EXTRA, SPECIMENS, DRUGS, PATHWAYS } from './cws-schema.mjs';
import { REF_RANGES as LAB_REF_RANGES, toJson as labRefJson } from './lab-ref-seed.mjs';
import { CP_SCHEMA, CP_DM2 } from './cp-schema.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DCMS_SCHEMA, DCMS_TEMPLATES, DCMS_GATE_RULES } from './dcms-schema.mjs';
import { HDM_SCHEMA, HDM_DOC_TYPES } from './hdm-schema.mjs';
import { ORMS_SCHEMA, ORMS_ROOMS, ORMS_FACILITIES } from './orms-schema.mjs';
import { PPI_SCHEMA, PPI_SETTING, PPI_TYPES, PPI_FORMS, PPI_RULES, PPI_INDICATORS } from './ppi-schema.mjs';
import { DPS_SCHEMA, DPS_SETTING, DPS_RULES } from './dps-schema.mjs';
import { BG_SCHEMA } from './bg-schema.mjs';
import { DDD_SCHEMA, WHO_DDD, MAX_DAILY, DRUG_ATC } from './ddd-schema.mjs';
import { IMMS_SCHEMA } from './imms-schema.mjs';
import { TRES_SCHEMA } from './tres-schema.mjs';
import { RX_TPL_SCHEMA } from './rx-tpl-schema.mjs';
import { ONKO_SCHEMA, ONKO_DEFAULTS, ONKO_DRUG_ROWS, ONKO_REGIMENS } from './onko-schema.mjs';
import { HCS_SCHEMA, HCS_SERVICES, HCS_PROCEDURES, HCS_SIM_SCHEDULE, simulationRows } from './hcs-schema.mjs';
import { HCS_DEFAULTS } from './hcs-const.mjs';
import { BIL_SCHEMA, BIL_DEFAULTS } from './bil-schema.mjs';
import { INV_SCHEMA, INV_FUNCTIONS, INV_LOCATIONS } from './inv-schema.mjs';
import { INV2_SCHEMA, INV2_FUNCTIONS } from './inv2-schema.mjs';
import { TRIAGE_SCHEMA, TRIAGE_RULESETS } from './triage-schema.mjs';
const APP_VERSION = JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version;

const db = pool();
if (!db) {
  console.warn('[migrate] DATABASE_URL belum diset, migrasi dilewati.');
  process.exit(0);
}

const ALL = ['pendaftaran', 'rekam_medis', 'resep', 'lab', 'radiologi', 'kasir', 'laporan', 'master_user', 'akses_ppds'];
const GROUPS = [
  ['ADMIN', 'Administrator Sistem', 'Pengelola sistem & master user', ALL, true],
  ['DOKTER', 'Dokter', 'Dokter umum / spesialis (DPJP)', ['pendaftaran', 'rekam_medis', 'resep', 'lab', 'radiologi', 'laporan'], false],
  ['PERAWAT', 'Perawat', 'Perawat & asuhan keperawatan', ['pendaftaran', 'rekam_medis', 'lab'], false],
  ['BIDAN', 'Bidan', 'Bidan / KIA', ['pendaftaran', 'rekam_medis', 'lab'], false],
  ['APOTEKER', 'Apoteker / Farmasi', 'Instalasi farmasi', ['resep', 'rekam_medis'], false],
  ['ANALIS', 'Analis Laboratorium', 'Petugas laboratorium', ['lab'], false],
  ['RADIOGRAFER', 'Radiografer', 'Petugas radiologi', ['radiologi'], false],
  ['PENDAFTARAN', 'Petugas Pendaftaran', 'Admisi / loket pendaftaran', ['pendaftaran'], false],
  ['KASIR', 'Kasir', 'Billing & pembayaran', ['kasir'], false],
  ['MANAJEMEN', 'Manajemen', 'Direksi / manajemen (laporan)', ['laporan'], false],
  ['REKAM_MEDIS', 'Rekam Medis', 'Petugas rekam medis', ['pendaftaran', 'rekam_medis', 'laporan'], false],
  ['PPDS', 'Dokter PPDS', 'Peserta PPDS — akses terbatas, dokumentasi sebagai draft untuk direview supervisor', ['rekam_medis'], false],
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS user_groups (
  id SERIAL PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  deskripsi TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '[]',
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  nama TEXT NOT NULL,
  nip TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  group_id INTEGER NOT NULL REFERENCES user_groups(id),
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  must_change BOOLEAN NOT NULL DEFAULT false,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  face_descriptor JSONB,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));
CREATE TABLE IF NOT EXISTS credentials (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cred_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports JSONB NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT 'Sidik jari / biometrik perangkat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT,
  expires TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL DEFAULT '',
  expires TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS login_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_log_ip_time ON login_log (ip, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'warning',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ===== v0.3: blueprint login, lupa password, PPDS (aditif, tidak menghapus data) =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS user_type TEXT NOT NULL DEFAULT 'STAFF';
ALTER TABLE users ADD COLUMN IF NOT EXISTS email_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS phone_verified_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;   -- akun baru belum punya password sampai diaktivasi
CREATE INDEX IF NOT EXISTS users_nip_lower ON users (lower(nip)) WHERE nip <> '';

ALTER TABLE credentials ADD COLUMN IF NOT EXISTS last_used_at TIMESTAMPTZ;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS aaguid TEXT;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS backup_eligible BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE credentials ADD COLUMN IF NOT EXISTS backup_state BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;

ALTER TABLE challenges ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'LOGIN';

-- Audit autentikasi (kolom tambahan sesuai blueprint audit.auth_logs)
ALTER TABLE login_log ADD COLUMN IF NOT EXISTS event_type TEXT NOT NULL DEFAULT 'LOGIN';
ALTER TABLE login_log ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'FAILED';
ALTER TABLE login_log ADD COLUMN IF NOT EXISTS failure_code TEXT NOT NULL DEFAULT '';
UPDATE login_log SET status = 'SUCCESS' WHERE success AND status = 'FAILED' AND failure_code = '';

-- Pembatasan percobaan per identitas (username/NIP yang dicoba), dengan jeda progresif
CREATE TABLE IF NOT EXISTS auth_throttle (
  key TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  lock_level INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Lupa password & pemulihan akun
CREATE TABLE IF NOT EXISTS password_reset_requests (
  id TEXT PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  source TEXT NOT NULL DEFAULT 'SELF',          -- SELF | HELPDESK
  channel TEXT,                                  -- email | phone | in_person
  otp_hash TEXT,
  otp_expires TIMESTAMPTZ,
  otp_attempts INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT UNIQUE,
  token_expires TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'STARTED',        -- STARTED | OTP_SENT | VERIFIED | COMPLETED | EXPIRED | LOCKED
  ip TEXT NOT NULL DEFAULT '',
  case_id INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS prr_user_time ON password_reset_requests (user_id, created_at);
CREATE TABLE IF NOT EXISTS password_history (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS account_recovery_cases (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'RESET',            -- RESET | ACTIVATION
  delivery TEXT NOT NULL,                        -- email | phone | in_person
  verification_note TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'ISSUED',         -- PENDING_APPROVAL | ISSUED | COMPLETED | REJECTED | EXPIRED
  requested_by INTEGER REFERENCES users(id),
  approved_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS contact_verifications (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  channel TEXT NOT NULL,
  destination TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires TIMESTAMPTZ NOT NULL,
  verified_at TIMESTAMPTZ
);

-- PPDS (peserta pendidikan dokter spesialis)
CREATE TABLE IF NOT EXISTS institutions (
  id SERIAL PRIMARY KEY, kode TEXT NOT NULL UNIQUE, nama TEXT NOT NULL, is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS units (
  id SERIAL PRIMARY KEY, kode TEXT NOT NULL UNIQUE, nama TEXT NOT NULL, is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS trainees (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  institution_id INTEGER NOT NULL REFERENCES institutions(id),
  program TEXT NOT NULL,
  tingkat TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'PENDING',        -- PENDING | ACTIVE | SUSPENDED | EXPIRED | REVOKED
  status_note TEXT NOT NULL DEFAULT '',
  validated_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS rotations (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES trainees(user_id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id),
  supervisor_user_id INTEGER NOT NULL REFERENCES users(id),
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'ACTIVE',         -- ACTIVE | ENDED | REVOKED
  approved_by INTEGER REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS rotations_user ON rotations (user_id, start_date, end_date);

-- ===== v0.4: menu dinamis + hybrid RBAC/ABAC =====
CREATE TABLE IF NOT EXISTS menus (
  code TEXT PRIMARY KEY,                         -- hierarkis bertitik, induk = kode tanpa segmen terakhir
  parent_code TEXT REFERENCES menus(code) ON UPDATE CASCADE,
  label TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'PAGE',             -- SECTION | GROUP | PAGE
  status TEXT NOT NULL DEFAULT 'PLANNED',        -- ACTIVE | PLANNED | HIDDEN
  path TEXT,
  icon TEXT,
  description TEXT NOT NULL DEFAULT '',
  doc_ref TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_public BOOLEAN NOT NULL DEFAULT false,      -- selalu boleh diakses user yang login
  is_system BOOLEAN NOT NULL DEFAULT false,      -- bawaan aplikasi: kode/path tidak boleh dihapus
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- RBAC: hak per golongan per menu
CREATE TABLE IF NOT EXISTS role_menu_permissions (
  group_id INTEGER NOT NULL REFERENCES user_groups(id) ON DELETE CASCADE,
  menu_code TEXT NOT NULL REFERENCES menus(code) ON DELETE CASCADE ON UPDATE CASCADE,
  can_read BOOLEAN NOT NULL DEFAULT false,
  can_write BOOLEAN NOT NULL DEFAULT false,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (group_id, menu_code)
);
-- Override per user (izinkan/tolak), opsional berbatas waktu
CREATE TABLE IF NOT EXISTS user_menu_overrides (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  menu_code TEXT NOT NULL REFERENCES menus(code) ON DELETE CASCADE ON UPDATE CASCADE,
  action TEXT NOT NULL CHECK (action IN ('read','write')),
  effect TEXT NOT NULL CHECK (effect IN ('ALLOW','DENY')),
  valid_from DATE,
  valid_until DATE,
  reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, menu_code, action)
);
-- ABAC: kebijakan DENY berbasis atribut (membatasi hasil RBAC)
CREATE TABLE IF NOT EXISTS access_policies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  description TEXT NOT NULL DEFAULT '',
  menu_scope TEXT NOT NULL DEFAULT '*',          -- '*' = semua menu, atau kode menu (berlaku ke seluruh turunannya)
  action TEXT NOT NULL DEFAULT 'all' CHECK (action IN ('read','write','all')),
  conditions JSONB NOT NULL DEFAULT '[]',        -- [{attr, op, value}] semua harus terpenuhi (AND)
  is_active BOOLEAN NOT NULL DEFAULT true,
  updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Penempatan user di unit kerja (many-to-many) — atribut ABAC user.units
CREATE TABLE IF NOT EXISTS user_units (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  PRIMARY KEY (user_id, unit_id)
);
ALTER TABLE units ADD COLUMN IF NOT EXISTS jenis TEXT NOT NULL DEFAULT 'PELAYANAN';
ALTER TABLE units ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT now();

-- ===== v0.5: aktivasi dengan password default =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS temp_password_expires TIMESTAMPTZ;
-- Kebijakan RS: email yang diregistrasikan admin dianggap terverifikasi untuk lupa password
UPDATE users SET email_verified_at = now() WHERE email <> '' AND email_verified_at IS NULL;

-- ===== v0.6: Clinical Terminology Service (CTS) =====
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE IF NOT EXISTS cts_systems (
  code TEXT PRIMARY KEY,                    -- SNOMED, LOINC, ICD10, ICD9CM, UCUM, KFA, KPTL, ATC
  name TEXT NOT NULL,
  canonical_uri TEXT NOT NULL,              -- system URI untuk FHIR/SATUSEHAT
  uri_status TEXT NOT NULL DEFAULT 'PERLU_VERIFIKASI', -- TERVERIFIKASI | PERLU_VERIFIKASI
  publisher TEXT NOT NULL DEFAULT '',
  license_ref TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT '',
  menu_code TEXT,
  description TEXT NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cts_releases (
  id SERIAL PRIMARY KEY,
  system_code TEXT NOT NULL REFERENCES cts_systems(code),
  version TEXT NOT NULL,
  effective_date DATE,
  source TEXT NOT NULL DEFAULT '',
  checksum TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'IMPORTING',  -- IMPORTING | ACTIVE | INACTIVE | FAILED
  concept_count INTEGER NOT NULL DEFAULT 0,
  imported_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  activated_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS cts_concepts (
  system_code TEXT NOT NULL REFERENCES cts_systems(code),
  code TEXT NOT NULL,
  display TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  kind TEXT NOT NULL DEFAULT '',            -- chapter | block | category | subcategory | unit | ...
  parent_code TEXT,
  properties JSONB NOT NULL DEFAULT '{}',
  release_id INTEGER REFERENCES cts_releases(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (system_code, code)
);
CREATE INDEX IF NOT EXISTS cts_concepts_parent ON cts_concepts (system_code, parent_code);
CREATE INDEX IF NOT EXISTS cts_concepts_display_trgm ON cts_concepts USING gin (lower(display) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS cts_concepts_code_trgm ON cts_concepts USING gin (lower(code) gin_trgm_ops);
CREATE TABLE IF NOT EXISTS cts_designations (
  id BIGSERIAL PRIMARY KEY,
  system_code TEXT NOT NULL,
  code TEXT NOT NULL,
  term TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'en',
  use TEXT NOT NULL DEFAULT 'synonym',
  FOREIGN KEY (system_code, code) REFERENCES cts_concepts(system_code, code) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS cts_designations_concept ON cts_designations (system_code, code);
CREATE INDEX IF NOT EXISTS cts_designations_term_trgm ON cts_designations USING gin (lower(term) gin_trgm_ops);
CREATE TABLE IF NOT EXISTS cts_import_jobs (
  id SERIAL PRIMARY KEY,
  release_id INTEGER REFERENCES cts_releases(id) ON DELETE CASCADE,
  system_code TEXT NOT NULL,
  source TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'RUNNING',     -- RUNNING | DONE | FAILED
  rows_processed INTEGER NOT NULL DEFAULT 0,
  error_summary TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS cts_mappings (
  id SERIAL PRIMARY KEY,
  source_system TEXT NOT NULL, source_code TEXT NOT NULL,
  target_system TEXT NOT NULL, target_code TEXT NOT NULL,
  relationship TEXT NOT NULL DEFAULT 'equivalent', -- equivalent | source-is-broader-than-target | source-is-narrower-than-target | related-to | not-related-to
  purpose TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'DRAFT',          -- DRAFT | IN_REVIEW | APPROVED | REJECTED | RETIRED
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  review_note TEXT NOT NULL DEFAULT '',
  valid_from DATE, valid_until DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  UNIQUE (source_system, source_code, target_system, target_code)
);
CREATE TABLE IF NOT EXISTS cts_kptl_modifiers (
  code TEXT PRIMARY KEY,                     -- kode modifier KPTL (mis. KM022)
  category TEXT NOT NULL DEFAULT '',          -- kategori kelompok (mis. Kompleksitas)
  item TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS cts_kptl_changes (
  id SERIAL PRIMARY KEY,
  code_before TEXT NOT NULL, display_before TEXT NOT NULL DEFAULT '',
  code_after TEXT NOT NULL, display_after TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  UNIQUE (code_before, code_after)
);
CREATE TABLE IF NOT EXISTS cts_loinc_answers (
  id SERIAL PRIMARY KEY,
  loinc_code TEXT,                           -- pemeriksaan LOINC (NULL = daftar nilai umum: organisme, parasit, jamur, stadium)
  answer_code TEXT NOT NULL,                 -- LA…
  display TEXT NOT NULL,
  seq INTEGER,
  list_name TEXT NOT NULL DEFAULT '',
  domain TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS cts_loinc_answers_loinc ON cts_loinc_answers (loinc_code);
CREATE TABLE IF NOT EXISTS cts_term_usage (
  id SERIAL PRIMARY KEY,
  system_code TEXT NOT NULL, code TEXT NOT NULL, display TEXT NOT NULL,
  usecase_key TEXT NOT NULL, usecase TEXT NOT NULL,
  section TEXT NOT NULL DEFAULT '', element TEXT NOT NULL DEFAULT '', label TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS cts_term_usage_code ON cts_term_usage (system_code, code);
CREATE TABLE IF NOT EXISTS cts_valuesets (
  id SERIAL PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT '1.0.0',
  purpose TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',          -- draft | active | retired (FHIR PublicationStatus)
  compose JSONB NOT NULL DEFAULT '[]',           -- [{system, codes:[...], descendantOf:'kode'}]
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS cts_audit (
  id BIGSERIAL PRIMARY KEY,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS cts_audit_time ON cts_audit (created_at DESC);

-- ===== v0.7: Bantuan (Panduan/FAQ/Catatan Rilis) & Chat =====
ALTER TABLE users ADD COLUMN IF NOT EXISTS last_seen_version TEXT;
CREATE TABLE IF NOT EXISTS app_releases (
  version TEXT PRIMARY KEY, released_at DATE NOT NULL, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS help_articles (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN ('GUIDE','FAQ')),
  category TEXT NOT NULL DEFAULT 'Umum',
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  menu_code TEXT REFERENCES menus(code) ON DELETE SET NULL ON UPDATE CASCADE,
  since_version TEXT NOT NULL,
  updated_version TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('draft','published','archived')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_builtin BOOLEAN NOT NULL DEFAULT false,
  edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,  -- terisi bila disunting admin (konten bawaan tidak ditimpa lagi)
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS help_article_revisions (
  id SERIAL PRIMARY KEY,
  article_id INTEGER NOT NULL REFERENCES help_articles(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  edited_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_conversations (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('DIRECT','HELPDESK')),
  subject TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  assigned_to INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_message_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS chat_members (
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_id BIGINT NOT NULL DEFAULT 0,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE TABLE IF NOT EXISTS chat_messages (
  id BIGSERIAL PRIMARY KEY,
  conversation_id INTEGER NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  sender_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  body TEXT NOT NULL,
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS chat_messages_conv ON chat_messages (conversation_id, id);
CREATE INDEX IF NOT EXISTS chat_members_user ON chat_members (user_id);

-- ===== v0.8: flag kategori konsep (mis. ICD-10 kronis/khusus) & master Diagnosa Klinis =====
CREATE TABLE IF NOT EXISTS cts_flag_types (
  code TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT 'warn',            -- ok | warn | bad | gray
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS cts_concept_flags (
  system_code TEXT NOT NULL,
  code TEXT NOT NULL,
  flag TEXT NOT NULL REFERENCES cts_flag_types(code) ON UPDATE CASCADE,
  include_descendants BOOLEAN NOT NULL DEFAULT true,  -- berlaku juga untuk seluruh turunan kode
  note TEXT NOT NULL DEFAULT '',
  set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (system_code, code, flag),
  FOREIGN KEY (system_code, code) REFERENCES cts_concepts(system_code, code) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS clinical_diagnoses (
  id SERIAL PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,                             -- nama klinis (bahasa Indonesia) yang dipakai dokter
  sinonim TEXT NOT NULL DEFAULT '',
  deskripsi TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  source_icd TEXT,                                -- kode ICD-10 asal inisialisasi
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS clinical_dx_nama_trgm ON clinical_diagnoses USING gin (lower(nama || ' ' || sinonim) gin_trgm_ops);
CREATE TABLE IF NOT EXISTS clinical_diagnosis_icd (
  clinical_id INTEGER NOT NULL REFERENCES clinical_diagnoses(id) ON DELETE CASCADE,
  system_code TEXT NOT NULL DEFAULT 'ICD10',
  icd_code TEXT NOT NULL,
  include_descendants BOOLEAN NOT NULL DEFAULT false,
  is_primary BOOLEAN NOT NULL DEFAULT false,
  added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  added_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (clinical_id, icd_code),
  FOREIGN KEY (system_code, icd_code) REFERENCES cts_concepts(system_code, code)
);
CREATE INDEX IF NOT EXISTS clinical_dx_icd_code ON clinical_diagnosis_icd (icd_code);
-- v0.9: kelompok penyakit (bab ICD-10) + flag kategori langsung pada diagnosa klinis
ALTER TABLE clinical_diagnoses ADD COLUMN IF NOT EXISTS kelompok TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS clinical_diagnosis_flags (
  clinical_id INTEGER NOT NULL REFERENCES clinical_diagnoses(id) ON DELETE CASCADE,
  flag TEXT NOT NULL REFERENCES cts_flag_types(code) ON UPDATE CASCADE,
  set_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  set_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (clinical_id, flag));`;

const UNITS = [
  ['IGD', 'Instalasi Gawat Darurat'], ['ICU', 'Intensive Care Unit'], ['RANAP', 'Rawat Inap'],
  ['RAJAL', 'Rawat Jalan / Poliklinik'], ['OK', 'Instalasi Bedah Sentral'], ['VK', 'Kamar Bersalin'],
  ['NICU', 'NICU / Perinatologi'], ['HD', 'Hemodialisa'],
  ['LAB', 'Instalasi Laboratorium'], ['RAD', 'Instalasi Radiologi'], ['FAR', 'Instalasi Farmasi'], ['RM', 'Instalasi Rekam Medis'], ['IT', 'Instalasi Teknologi Informasi'],
];

try {
  await db.query(SCHEMA);
  await db.query(REG_SCHEMA);
  await db.query(NURSING_SCHEMA);
  await db.query(RWM_SCHEMA);
  await db.query(RWM_FUNCTIONS);
  await db.query(WL_SCHEMA);
  await db.query(CWS_SCHEMA);
  // v0.62: format catatan terintegrasi — SOAP (default), SBAR (serah terima / lapor DPJP + read-back), ADIME (asuhan gizi)
  await db.query(`ALTER TABLE cws.clinical_note ADD COLUMN IF NOT EXISTS note_format varchar(8) NOT NULL DEFAULT 'SOAP';
    ALTER TABLE cws.clinical_note ADD COLUMN IF NOT EXISTS extra jsonb NOT NULL DEFAULT '{}';
    DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_note_format') THEN
      ALTER TABLE cws.clinical_note ADD CONSTRAINT ck_note_format CHECK (note_format IN ('SOAP','SBAR','ADIME')); END IF; END $$;
    CREATE INDEX IF NOT EXISTS ix_cws_note_tbak ON cws.clinical_note (encounter_id) WHERE (extra->>'tbak') = 'true' AND dpjp_verified_at IS NULL;`);
  // v0.78: format SIMKEP (asuhan keperawatan 5 langkah) — perluas CHECK tanpa menyentuh data
  await db.query(`DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_note_format' AND pg_get_constraintdef(oid) LIKE '%SIMKEP%') THEN
      ALTER TABLE cws.clinical_note DROP CONSTRAINT IF EXISTS ck_note_format;
      ALTER TABLE cws.clinical_note ADD CONSTRAINT ck_note_format CHECK (note_format IN ('SOAP','SBAR','ADIME','SIMKEP')); END IF; END $$;`);
  // v0.53: MPP – Patient Care & Utilization Management (orchestration layer, membaca sumber RME)
  await db.query(MPP_SCHEMA);
  // v0.63: MPP – Evaluasi SAK. Instrumen SAK A v1 diterbitkan sekali (immutable); parameter usulan menunggu pengesahan.
  await db.query(SAK_SCHEMA);
  for (const [k, v] of SAK_SETTINGS) await db.query(`INSERT INTO sak.setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [k, JSON.stringify(v)]);
  {
    const ins = await db.query(`INSERT INTO sak.instrument (code, name, description) VALUES ('SAK-A', 'Instrumen A – Evaluasi Standar Asuhan Keperawatan',
      'Instrumen evaluasi dokumentasi asuhan keperawatan: 6 domain, 18 indikator, jawaban Ya/Tidak (Ya = 1, Tidak = 0).') ON CONFLICT (code) DO NOTHING RETURNING id`);
    if (ins.rows[0]) {
      const iid = ins.rows[0].id;
      const { rows: [v] } = await db.query(`INSERT INTO sak.instrument_version (instrument_id, version_no, status, effective_from, notes, source, approved_at, published_at)
        VALUES ($1, 1, 'PUBLISHED', '2026-01-01', 'Versi digital awal dari workbook. Definisi operasional & applicability adalah usulan dan perlu pengesahan pemilik instrumen.', 'EVALUASI SAK INSTRUMEN A.xlsx (14 worksheet unit)', now(), now()) RETURNING id`, [iid]);
      const dom = {};
      for (const [code, name, seq] of SAK_DOMAINS) dom[code] = (await db.query(`INSERT INTO sak.domain (version_id, code, name, seq) VALUES ($1,$2,$3,$4) RETURNING id`, [v.id, code, name, seq])).rows[0].id;
      let seq = 0;
      for (const [code, d, text, def, guide, mode, rule] of SAK_INDICATORS) await db.query(`INSERT INTO sak.indicator (version_id, domain_id, code, text, definition, guidance, mode, rule, seq)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [v.id, dom[d], code, text, def, guide, mode, JSON.stringify(rule), ++seq]);
      console.log('[migrate] Instrumen Evaluasi SAK A v1 (18 indikator) diterbitkan.');
    }
  }
  for (const [k, v] of MPP_SETTINGS) await db.query(`INSERT INTO mpp.setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [k, JSON.stringify(v)]);
  for (const [code, label, domain, kind, weight, params, desc, sort] of MPP_CRITERIA) await db.query(`INSERT INTO mpp.screening_criterion (code, label, domain, kind, weight, params, description, sort)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (code) DO NOTHING`, [code, label, domain, kind, weight, JSON.stringify(params), desc, sort]);
  for (const [code, label, owner, disc, sort] of MPP_BARRIERS) await db.query(`INSERT INTO mpp.barrier_category (code, label, owner_hint, is_discharge, sort) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (code) DO NOTHING`, [code, label, owner, disc, sort]);
  for (const [code, label, owner, rule, req, scope, sort] of MPP_CLAIM_ITEMS) await db.query(`INSERT INTO mpp.claim_item_def (code, label, owner, rule, required, payer_scope, sort) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code) DO NOTHING`, [code, label, owner, rule, req, scope, sort]);
  for (const [code, label, scope, icd, care, los, source] of MPP_LOS_TARGETS) await db.query(`INSERT INTO mpp.los_target (code, label, scope, icd_prefixes, care_types, expected_los, source)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (code, version) DO NOTHING`, [code, label, scope, icd, care, los, source]);

  // v0.57: DCMS (Information & General Consent) — registry persetujuan terpusat 4 domain. Seed tidak menimpa template/aturan yang diubah admin.
  await db.query(DCMS_SCHEMA);
  for (const [code, domain, name, desc, owner, scope, validity, vh, witness, explainer, sort, content] of DCMS_TEMPLATES) {
    const t = await db.query(`INSERT INTO dcms.consent_template (template_code, domain, template_name, description, owner_unit, service_scope, validity, validity_hours, requires_witness, explainer_kind, active, sort)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true,$11) ON CONFLICT (template_code) DO NOTHING RETURNING template_id`, [code, domain, name, desc, owner, scope, validity, vh, witness, explainer, sort]);
    if (t.rows[0]) {
      const json = JSON.stringify(content);
      await db.query(`INSERT INTO dcms.consent_template_version (template_id, version_no, content, content_hash, approval_status, effective_from, approved_at, note)
        VALUES ($1, 1, $2, $3, 'APPROVED', now(), now(), 'Baseline blueprint DCMS v1.0 — wajib divalidasi Komite Medik/Keperawatan, Rekam Medis & Hukum') ON CONFLICT DO NOTHING`,
      [t.rows[0].template_id, json, createHash('sha256').update(json).digest('hex')]);
    }
  }
  for (const [mt, mv, tc, mode, note] of DCMS_GATE_RULES) await db.query(`INSERT INTO dcms.gate_rule (match_type, match_value, template_code, mode, note) VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`, [mt, mv, tc, mode, note]);
  // v0.64: HDM (surat keterangan/pengantar/pernyataan) di dalam Persetujuan Pasien. Seed tidak menimpa jenis/template yang diubah admin.
  await db.query(HDM_SCHEMA);
  for (const [code, cat, name, desc, owner, sens, scope, signer, sod, disc, lab, link, pattern, aliases, sort, content] of HDM_DOC_TYPES) {
    const t = await db.query(`INSERT INTO hdm.doc_type (code, category, name, description, owner_unit, sensitivity, service_scope, signer_kind, sod, requires_disclosure, requires_lab, link_target, number_pattern, aliases, sort)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT (code) DO NOTHING RETURNING doc_type_id`, [code, cat, name, desc, owner, sens, scope, signer, sod, disc, lab, link, pattern, aliases, sort]);
    if (t.rows[0] && content) {
      const json = JSON.stringify(content);
      await db.query(`INSERT INTO hdm.template_version (doc_type_id, version_no, content, content_hash, status, source, note, approved_at)
        VALUES ($1, 1, $2, $3, 'APPROVED', 'SEED', 'Baseline dari formulir SUKET/SUPER RSUD — wajib divalidasi Rekam Medis, Komite Medik & Hukum', now()) ON CONFLICT DO NOTHING`,
      [t.rows[0].doc_type_id, json, createHash('sha256').update(json).digest('hex')]);
    }
  }
  // Item klaim MPP "Informed consent lengkap" kini otomatis dari DCMS (hanya bila masih manual bawaan)
  await db.query(`UPDATE mpp.claim_item_def SET rule = 'DCMS_CONSENT' WHERE code = 'CONSENT' AND rule IS NULL`).catch(() => {});

  // v0.58: Pelayanan Darah (BDRS/TTD) & Order Diet (Instalasi Gizi) — tabel baru, additive
  await db.query(BG_SCHEMA);

  // v0.54: UVS-EWS — engine skor berversi di atas cws.vital_sign (repositori TTV tunggal). Seed tidak menimpa perubahan admin.
  // v0.65: ORMS (Instalasi Bedah Sentral) — permintaan, episode bedah, case, prosedur, checklist WHO, timeline. Seed kamar tidak menimpa perubahan admin.
  await db.query(ORMS_SCHEMA);
  for (const [code, name, kind, spec, open, close, turn, emer, sort] of ORMS_ROOMS) await db.query(`INSERT INTO orms.room (code, name, kind, specialty, open_time, close_time, turnover_min, emergency_ready, sort)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (code) DO NOTHING`, [code, name, kind, spec, open, close, turn, emer, sort]);
  // v0.70: Multi-Facility — gedung bawaan; kamar tanpa gedung dipetakan sekali (kamar cito → OK IGD, lainnya → Bedah Central), selanjutnya diatur admin.
  for (const [code, name, note, sort] of ORMS_FACILITIES) await db.query(`INSERT INTO orms.facility (code, name, note, sort) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING`, [code, name, note, sort]);
  await db.query(`UPDATE orms.room SET facility = CASE WHEN code = 'OK-4' THEN 'OR-IGD' ELSE 'OR-BC' END WHERE facility IS NULL`);
  // v0.79: PPI Integrated — surveilans HAIs, bundle, validasi, tindak lanjut, audit program & indikator. Seed tidak menimpa konfigurasi Komite PPI.
  await db.query(PPI_SCHEMA);
  await db.query(`INSERT INTO ppi.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(PPI_SETTING)]);
  for (const [code, name, short, menu, kind, desc, sl, el, den, mult, phases, classes, maxd, color, icon, sort] of PPI_TYPES) await db.query(`INSERT INTO ppi.surv_type
    (code, name, short, menu_label, kind, description, start_label, end_label, denominator, multiplier, phases, classes, max_days, color, icon, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
    ON CONFLICT (code) DO NOTHING`, [code, name, short, menu, kind, desc, sl, el, den, mult, phases, JSON.stringify(classes), maxd, color, icon, sort]);
  for (const [type, phase, title, items] of PPI_FORMS) await db.query(`INSERT INTO ppi.form_def (type_code, phase, version, title, items, status, effective_from, approval_ref)
    SELECT $1::varchar, $2::varchar, 1, $3, $4::jsonb, 'ACTIVE', DATE '2026-12-10', 'Baseline formulir manual RS — menunggu pengesahan Komite PPI'
    WHERE NOT EXISTS (SELECT 1 FROM ppi.form_def WHERE type_code = $1::varchar AND phase = $2::varchar)`, [type, phase, title, JSON.stringify(items)]);
  for (const [type, code, name, logic, sev] of PPI_RULES) await db.query(`INSERT INTO ppi.rule (type_code, code, name, logic, severity, version, effective_from, source, approval_ref)
    VALUES ($1,$2,$3,$4,$5,1, DATE '2026-12-10', 'Formulir monitoring RS + kerangka CDC/NHSN', 'Menunggu pengesahan Komite PPI') ON CONFLICT (type_code, code, version) DO NOTHING`, [type, code, name, JSON.stringify(logic), sev]);
  for (const [code, name, type, measure, num, den, mult, unit, target, dir, sort] of PPI_INDICATORS) await db.query(`INSERT INTO ppi.indicator_def
    (code, name, type_code, measure, numerator, denominator, multiplier, unit, target, direction, sort, approval_ref) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'Rancangan awal — disahkan Komite PPI + PMKP')
    ON CONFLICT (code) DO NOTHING`, [code, name, type, measure, num, den, mult, unit, target, dir, sort]);
  // v0.81: Discharge Planning & Discharge Summary (episode rawat inap). Memakai mpp.discharge_plan/mpp.barrier — seed tidak menimpa konfigurasi.
  await db.query(DPS_SCHEMA);
  await db.query(`INSERT INTO dps.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(DPS_SETTING)]);
  for (const [code, name, logic, cx, action, domains, ss] of DPS_RULES) await db.query(`INSERT INTO dps.rule (code, name, logic, complexity, action, domains, ss_code, version, effective_from, change_reason)
    VALUES ($1,$2,$3,$4,$5,$6,$7,1, DATE '2026-12-13', 'Baseline blueprint bab 6.5 — menunggu pengesahan Komite Medis/Keperawatan') ON CONFLICT (code, version) DO NOTHING`, [code, name, JSON.stringify(logic), cx, action, domains, ss]);
  await db.query(EWS_SCHEMA);
  for (const [k2, v] of EWS_SETTINGS) await db.query(`INSERT INTO ews.setting (key, value) VALUES ($1, $2) ON CONFLICT (key) DO NOTHING`, [k2, JSON.stringify(v)]);
  for (const [code, label, unit, kind, col, options, lo, hi, step, grp, sort] of EWS_PARAMS) await db.query(`INSERT INTO ews.parameter (code, label, unit, kind, col, options, lo, hi, step, grp, sort)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (code) DO NOTHING`, [code, label, unit, kind, col, JSON.stringify(options), lo, hi, step, grp, sort]);
  for (const [code, name, pop, desc, sort] of EWS_INSTRUMENTS) await db.query(`INSERT INTO ews.instrument (code, name, population, description, sort) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (code) DO NOTHING`, [code, name, pop, desc, sort]);
  for (const [ins, band, bandLabel, amin, amax, phase, vlabel, status, config, source] of EWS_RULESETS) {
    const r = await db.query(`INSERT INTO ews.rule_set (instrument, band_code, band_label, age_min_days, age_max_days, phase, version, version_label, status, config, source, effective_from, approval_ref)
      VALUES ($1,$2,$3,$4,$5,$6,1,$7,$8::varchar,$9,$10, CASE WHEN $8::varchar = 'ACTIVE' THEN '2017-12-01T00:00:00+07:00'::timestamptz END, CASE WHEN $8::varchar = 'ACTIVE' THEN 'Lanjutan perilaku RME v0.17 — menunggu pengesahan Komite' END)
      ON CONFLICT (instrument, band_code, version) DO NOTHING RETURNING id`, [ins, band, bandLabel, amin, amax, phase, vlabel, status, JSON.stringify(config), source]);
    if (r.rows[0] && ins === 'NEWS2') for (const [name, input, sc, lv] of EWS_GOLDEN_NEWS2) await db.query(`INSERT INTO ews.golden_case (rule_set_id, name, input, expect_score, expect_level, expect_status) VALUES ($1,$2,$3,$4,$5,$6)`,
      [r.rows[0].id, name, JSON.stringify(input), sc, lv, sc == null ? 'INCOMPLETE' : 'COMPLETE']);
  }
  for (const [pr, tier, roles] of EWS_ESCALATION) await db.query(`INSERT INTO ews.escalation_rule (instrument, priority, tier, roles) VALUES ('*',$1,$2,$3) ON CONFLICT (instrument, priority, tier) DO NOTHING`, [pr, tier, roles]);
  // v0.87.0: Triase & Retriage IGD (ESI) — riwayat triase append-only + rule set berversi; seed tidak menimpa versi yang ada
  await db.query(TRIAGE_SCHEMA);
  for (const [ver, vlabel, status, config, source] of TRIAGE_RULESETS) await db.query(`INSERT INTO triage.rule_set (version, version_label, status, config, source)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT (version) DO NOTHING`, [ver, vlabel, status, JSON.stringify(config), source]);

  await db.query(ALKES_SCHEMA);
  // v0.90.0: Konektivitas alat medis (HL7 v2 / ASTM / FHIR / DICOM) — koneksi per unit alat, sesi pilih alat, log pesan, studi citra
  await db.query(MDC_SCHEMA);
  // v0.93.0: RIS Radiologi — modalitas, jadwal & antrian, skrining keselamatan (MRI/CT/kontras/kehamilan). Aditif; modalitas contoh ditanam sekali sebagai DRAF nonaktif.
  await db.query(RIS_SCHEMA);
  await db.query(`CREATE TABLE IF NOT EXISTS app_migration_marks (key TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  if ((await db.query(`INSERT INTO app_migration_marks (key) VALUES ('ris.seed.modalities') ON CONFLICT DO NOTHING RETURNING key`)).rows.length) {
    let n = 0;
    for (const [code, name, mod, room, mode, slot, buf, cap, hours, x] of RIS_MODALITIES)
      await db.query(`INSERT INTO ris.modality (code, name, mod_type, room, mode, status, hours, slot_minutes, buffer_minutes, capacity, field_tesla, weight_limit_kg, contrast_capable, stat_overbook, stat_24h, notes, sort)
        VALUES ($1,$2,$3,$4,$5,'inactive',$6,$7,$8,$9,$10,$11,$12,$13,$14,'DRAF contoh — sesuaikan dengan alat Instalasi Radiologi lalu aktifkan.',$15) ON CONFLICT DO NOTHING`,
      [code, name, mod, room, mode, JSON.stringify(hours), slot, buf, cap, x.field_tesla ?? null, x.weight_limit_kg ?? null, !!x.contrast_capable, x.stat_overbook !== false, !!x.stat_24h, (n += 10)]);
  }
  // v0.91.0: Observasi Intensif & Alat Bantu Napas (ICU/ICCU/PICU/NICU/HCU) — episode intensif, ventilator/NIV/HFNC, observasi, balance cairan. Seed tidak menimpa konfigurasi.
  await db.query(ICU_SCHEMA);
  await db.query(`INSERT INTO icu.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(ICU_SETTING)]);
  // v0.103.0: Sertifikat Kematian & engine penyebab dasar kematian (UCoD) — sertifikat, riwayat pengodean, tabel aturan, audit. Benih aturan tidak menimpa perubahan admin.
  await db.query(UCOD_SCHEMA);
  for (const r of UCOD_RULES) await db.query(`INSERT INTO ucod.rule (key, kind, data, enabled, builtin, source, note) VALUES ($1,$2,$3,true,true,$4,$5) ON CONFLICT (key) DO NOTHING`,
    [r.key, r.kind, JSON.stringify(r.data), r.source || '', r.note || '']);
  // v0.92.0: Laporan & Statistik — kunci periode (snapshot SHA-256), input manual indikator mutu, log ekspor
  await db.query(RPT_SCHEMA);
  // v0.105.0: Biaya Pasien (Kasir/Billing) — entri biaya manual, harga obat/BMHP, pemetaan penunjang, plafon INA-CBG, audit. Biaya otomatis DITURUNKAN dari modul lain (tidak disalin).
  await db.query(BIL_SCHEMA);
  await db.query(`INSERT INTO bil.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(BIL_DEFAULTS)]);
  // v0.106.0: SIM-Farmasi — persediaan per batch & lokasi, penerimaan, distribusi QR, pengadaan, formularium KFT, recall, audit berantai. Mode stok bawaan 'off' (tidak memotong stok) sampai Kepala Instalasi mengaktifkan.
  await db.query(INV_SCHEMA);
  await db.query(INV_FUNCTIONS);
  await db.query(`INSERT INTO inv.setting (id, config) VALUES (1, '{}'::jsonb) ON CONFLICT (id) DO NOTHING`); // nilai bawaan digabung saat dibaca (lib/inv.js) agar perubahan bawaan ikut tanpa migrasi data
  if (!(await db.query(`SELECT 1 FROM app_migration_marks WHERE key = 'inv.seed.locations'`)).rowCount) { // lokasi bawaan sekali saja (admin boleh mengubah/menonaktifkan)
    for (const l of INV_LOCATIONS) await db.query(`INSERT INTO inv.location (code, name, kind, dispense, serves, sort) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (code) DO NOTHING`, l);
    await db.query(`INSERT INTO app_migration_marks (key) VALUES ('inv.seed.locations') ON CONFLICT DO NOTHING`);
  }
  // v0.107.0: SIM-Farmasi fase 2 — aturan depo, jangkar hash harian, unit cost/umpan BMHP, BCMA, mesin ATDPS/UDD, e-Katalog (additive)
  await db.query(INV2_SCHEMA);
  await db.query(INV2_FUNCTIONS);
  // v0.20: Master Data Integration — wilayah, MSI/faskes, organisasi, tenaga kesehatan
  await db.query(MDI_SCHEMA);
  // v0.40: Register ruangan (kode internal RTN-Gxx-Lxx-Rxxx) — semua ruang fisik, PJ → unit, tautan ke kamar rawat (bed management)
  await db.query(`ALTER TABLE rwm.ward ADD COLUMN IF NOT EXISTS unit_id integer REFERENCES units(id) ON DELETE SET NULL;
    CREATE TABLE IF NOT EXISTS rwm.space (
      space_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(24) NOT NULL UNIQUE,
      building_id uuid NOT NULL REFERENCES rwm.building(building_id), floor_id uuid NOT NULL REFERENCES rwm.floor(floor_id),
      name varchar(160) NOT NULL, pj_title varchar(200) NOT NULL DEFAULT '', unit_id integer REFERENCES units(id) ON DELETE SET NULL,
      category varchar(20) NOT NULL DEFAULT 'lainnya', room_id uuid REFERENCES rwm.room(room_id) ON DELETE SET NULL,
      flags text[] NOT NULL DEFAULT '{}', source_row integer, is_active boolean NOT NULL DEFAULT true, notes text NOT NULL DEFAULT '',
      created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS ix_space_floor ON rwm.space (floor_id);
    CREATE INDEX IF NOT EXISTS ix_space_unit ON rwm.space (unit_id);
    CREATE TABLE IF NOT EXISTS rwm.register_import (
      import_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), hash varchar(64) NOT NULL, file_name varchar(200) NOT NULL DEFAULT '',
      summary jsonb NOT NULL DEFAULT '{}', actor_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());`);
  // v0.100.0: lokasi terstruktur unit alat (gedung › lantai › ruangan) mengacu register ruangan; kolom lokasi teks lama tetap dipakai sebagai detail
  await db.query(`ALTER TABLE cws.device_unit ADD COLUMN IF NOT EXISTS space_id uuid REFERENCES rwm.space(space_id) ON DELETE SET NULL;
    CREATE INDEX IF NOT EXISTS ix_cws_device_unit_space ON cws.device_unit (space_id) WHERE space_id IS NOT NULL;`);
  // v0.25: kebijakan 1 akun 1 perangkat — alasan pencabutan sesi
  await db.query(`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS revoke_reason text; ALTER TABLE sessions ADD COLUMN IF NOT EXISTS replaced_by_ua text; ALTER TABLE sessions ADD COLUMN IF NOT EXISTS replaced_by_ip text;
    CREATE INDEX IF NOT EXISTS sessions_user_active ON sessions (user_id) WHERE revoked_at IS NULL;`);
  // v0.74: login REST/JWT — rotasi refresh token & deteksi pemakaian ulang
  await db.query(`ALTER TABLE sessions ADD COLUMN IF NOT EXISTS refresh_prev_hash text;
    CREATE INDEX IF NOT EXISTS sessions_refresh_prev ON sessions (refresh_prev_hash) WHERE refresh_prev_hash IS NOT NULL;`);
  // v0.24: kehadiran pengguna (online) untuk Chat
  await db.query(`CREATE TABLE IF NOT EXISTS user_presence (user_id integer PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, seen_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS ix_user_presence_seen ON user_presence (seen_at DESC);`);
  // v0.21: idempotensi kiriman ulang antrean offline perangkat (disimpan 30 hari)
  await db.query(`CREATE TABLE IF NOT EXISTS offline_request_log (key varchar(80) PRIMARY KEY, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    path text NOT NULL, status integer NOT NULL, response jsonb, queued_at timestamptz, received_at timestamptz NOT NULL DEFAULT now());
    DELETE FROM offline_request_log WHERE received_at < now() - interval '30 days';`);
  await db.query(`INSERT INTO mdi.region (code, code_plain, level, name, parent_code)
    SELECT x.code, replace(x.code, '.', ''), x.level, x.name, x.parent FROM jsonb_to_recordset($1::jsonb) AS x(code text, level int, name text, parent text) ON CONFLICT (code) DO NOTHING`,
    [JSON.stringify([...PROVINCES.map(([code, name]) => ({ code, name, level: 1, parent: null })), ...REGENCIES.map(([code, name]) => ({ code, name, level: 2, parent: code.slice(0, 2) }))])]);
  await db.query(`INSERT INTO mdi.facility (name, kind, address, region_code, is_self, referral_target, source)
    SELECT 'RSUD R.T. Notopuro Sidoarjo', 'RS', '', '35.15', true, false, 'RS' WHERE NOT EXISTS (SELECT 1 FROM mdi.facility WHERE is_self)`);
  // kolom instalasi dipakai di bawah; pada database baru kolom ini belum ada (ditambahkan juga di blok v0.16)
  await db.query(`ALTER TABLE units ADD COLUMN IF NOT EXISTS instalasi TEXT NOT NULL DEFAULT ''`);
  if (!(await db.query(`SELECT 1 FROM mdi.organization LIMIT 1`)).rows.length) {
    // Hierarki awal dari master Unit: RS (root) → Instalasi (dept) → Unit (dept); ID SATUSEHAT diisi setelah registrasi Organization
    await db.query(`INSERT INTO mdi.organization (code, name, org_type, facility_id) SELECT 'RS', name, 'prov', id FROM mdi.facility WHERE is_self`);
    await db.query(`INSERT INTO mdi.organization (code, name, org_type, parent_id)
      SELECT 'INST-' || upper(regexp_replace(i, '[^A-Za-z0-9]+', '-', 'g')), i, 'dept', (SELECT id FROM mdi.organization WHERE code = 'RS')
      FROM (SELECT DISTINCT trim(instalasi) AS i FROM units WHERE trim(instalasi) <> '') t ON CONFLICT (code) DO NOTHING`);
    await db.query(`INSERT INTO mdi.organization (code, name, org_type, parent_id, unit_id, is_active)
      SELECT 'UNIT-' || upper(u.kode), u.nama, 'dept', COALESCE((SELECT id FROM mdi.organization o WHERE o.code = 'INST-' || upper(regexp_replace(trim(u.instalasi), '[^A-Za-z0-9]+', '-', 'g'))),
        (SELECT id FROM mdi.organization WHERE code = 'RS')), u.id, u.is_active FROM units u ON CONFLICT (code) DO NOTHING`);
    console.log('[migrate] Hierarki Organisasi SATUSEHAT dibangun dari master Unit.');
  }
  // kolom users dipakai di bawah; pada database baru belum ada (ditambahkan juga di blok v0.16)
  await db.query(`ALTER TABLE users ADD COLUMN IF NOT EXISTS gelar_depan TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS gelar_belakang TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS gender CHAR(1) CHECK (gender IN ('L','P'))`);
  // Tenaga kesehatan dari akun PPA (setiap build: akun baru otomatis masuk; data yang sudah ada tidak ditimpa)
  await db.query(`INSERT INTO mdi.practitioner (user_id, name, gender, profession, is_active)
    SELECT u.id, trim(concat_ws(' ', CASE WHEN u.gelar_depan <> '' AND position(lower(u.gelar_depan) in lower(u.nama)) = 0 THEN u.gelar_depan END, u.nama, CASE WHEN u.gelar_belakang <> '' AND position(lower(u.gelar_belakang) in lower(u.nama)) = 0 THEN u.gelar_belakang END)), u.gender,
      CASE WHEN g.kode LIKE 'DOKTER_SP%' THEN 'dokter_spesialis' WHEN g.kode IN ('DOKTER','PPDS') THEN 'dokter' WHEN g.kode LIKE 'PERAWAT%' THEN 'perawat' WHEN g.kode = 'BIDAN' THEN 'bidan'
        WHEN g.kode = 'APOTEKER' THEN 'apoteker' WHEN g.kode = 'ASISTEN_APOTEKER' THEN 'ttk' WHEN g.kode IN ('ANALIS','MIKROBIOLOGI','TTD') THEN 'atlm'
        WHEN g.kode IN ('RADIOGRAFER','RADIOTERAPI') THEN 'radiografer' WHEN g.kode = 'FISIKAWAN_MEDIS' THEN 'fisikawan_medis' WHEN g.kode = 'FISIO' THEN 'fisioterapis'
        WHEN g.kode = 'AHLI_GIZI' THEN 'nutrisionis' WHEN g.kode = 'PSIKOLOG' THEN 'psikolog_klinis' WHEN g.kode = 'REFRAKSIONIS' THEN 'refraksionis'
        WHEN g.kode = 'TERAPI_OKUPASI' THEN 'okupasi_terapis' WHEN g.kode = 'TERAPI_WICARA' THEN 'terapis_wicara' WHEN g.kode = 'ORTOTIK_PROSTETIK' THEN 'ortotis_prostetis' ELSE 'lainnya' END,
      u.active
    FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE g.kode IN ('DOKTER','DOKTER_SP','DOKTER_SP_RAD','DOKTER_SP_LAB','PPDS','PERAWAT','PERAWAT_BEDAH','PERAWAT_ANESTESI','BIDAN','APOTEKER','ASISTEN_APOTEKER','ANALIS','MIKROBIOLOGI','TTD',
      'RADIOGRAFER','RADIOTERAPI','FISIKAWAN_MEDIS','FISIO','AHLI_GIZI','PSIKOLOG','REFRAKSIONIS','TERAPI_OKUPASI','TERAPI_WICARA','ORTOTIK_PROSTETIK')
    ON CONFLICT (user_id) DO NOTHING`);
  // nama nakes yang belum pernah diubah manual mengikuti nama akun (gelar tidak digandakan)
  await db.query(`UPDATE mdi.practitioner p SET name = trim(concat_ws(' ', CASE WHEN u.gelar_depan <> '' AND position(lower(u.gelar_depan) in lower(u.nama)) = 0 THEN u.gelar_depan END, u.nama, CASE WHEN u.gelar_belakang <> '' AND position(lower(u.gelar_belakang) in lower(u.nama)) = 0 THEN u.gelar_belakang END)) FROM users u WHERE p.user_id = u.id AND p.updated_by IS NULL AND p.name <> trim(concat_ws(' ', CASE WHEN u.gelar_depan <> '' AND position(lower(u.gelar_depan) in lower(u.nama)) = 0 THEN u.gelar_depan END, u.nama, CASE WHEN u.gelar_belakang <> '' AND position(lower(u.gelar_belakang) in lower(u.nama)) = 0 THEN u.gelar_belakang END))`);
  await db.query(`INSERT INTO cws.device (code, name, device_kind, risk_class, category, uom, sterile, single_use, electromedic, calibration_months, notes)
    SELECT x.code, x.name, x.kind, x.risk, x.category, x.uom, x.sterile, x.single_use, x.electromedic, x.cal, 'Data contoh — lengkapi kode KFA & Nomor Izin Edar dari SATUSEHAT'
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, kind text, risk text, category text, uom text, sterile boolean, single_use boolean, electromedic boolean, cal int)
    ON CONFLICT (code) DO NOTHING`, [JSON.stringify(ALKES_SAMPLES.map(([code, name, kind, risk, ci, uom, sterile, single_use, electromedic, cal]) =>
      ({ code, name, kind, risk, category: ALKES_CATEGORIES[ci], uom, sterile, single_use, electromedic, cal })))]);
  // v0.17.1: alias pasien tidak dikenal → Mr. X (laki-laki) / Mr. Y (perempuan), ID sementara tetap
  await db.query(`UPDATE reg.patient SET full_name = CASE gender_code WHEN 'male' THEN 'Mr. X' WHEN 'female' THEN 'Mr. Y' ELSE 'Pasien X' END || substr(full_name, length('PASIEN TIDAK DIKENAL') + 1)
    WHERE patient_status = 'temporary' AND full_name LIKE 'PASIEN TIDAK DIKENAL TMP-%'`);
  // Katalog penunjang & formularium CONTOH: hanya ditambah bila kode belum ada (perubahan Instalasi tidak ditimpa)
  await db.query(`INSERT INTO cws.service (code, category, group_name, name, loinc, result_type, unit, ref_low, ref_high, ref_text, crit_low, crit_high, specimen, sort)
    SELECT x.code, x.category, x.group_name, x.name, x.loinc, x.result_type, x.unit, x.ref_low, x.ref_high, x.ref_text, x.crit_low, x.crit_high, x.specimen, x.sort
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, category text, group_name text, name text, loinc text, result_type text, unit text, ref_low numeric, ref_high numeric, ref_text text, crit_low numeric, crit_high numeric, specimen text, sort int)
    ON CONFLICT (code) DO NOTHING`, [JSON.stringify([...SERVICES, ...SERVICES_EXTRA].map(([code, category, group_name, name, loinc, result_type, unit, ref_low, ref_high, ref_text, crit_low, crit_high, specimen], i) =>
      ({ code, category, group_name, name, loinc, result_type, unit, ref_low, ref_high, ref_text, crit_low, crit_high, specimen, sort: i * 10 })))]);
  // v0.84.0: nilai rujukan per jenis kelamin & umur (contoh; hanya mengisi yang masih kosong — perubahan Instalasi Lab tidak ditimpa)
  for (const [code, rows] of Object.entries(LAB_REF_RANGES)) await db.query(`UPDATE cws.service SET ref_ranges = $2::jsonb WHERE code = $1 AND ref_ranges IS NULL`, [code, JSON.stringify(labRefJson(rows))]);
  // Jenis spesimen SNOMED CT (SATUSEHAT) + tautkan item katalog yang masih memakai teks spesimen
  await db.query(`INSERT INTO cws.specimen_type (code, display, display_id, container, sort)
    SELECT x.code, x.display, x.display_id, x.container, x.sort FROM jsonb_to_recordset($1::jsonb) AS x(code text, display text, display_id text, container text, sort int) ON CONFLICT (code) DO NOTHING`,
    [JSON.stringify(SPECIMENS.map(([code, display, display_id, container], i) => ({ code, display, display_id, container, sort: i * 10 })))]);
  for (const [code, , , , alias] of SPECIMENS) if (alias.length) await db.query(`UPDATE cws.service SET specimen_code = $1 WHERE specimen_code IS NULL AND specimen = ANY($2)`, [code, alias]);
  for (const [code, name, icd, los, desc, acts] of PATHWAYS) {
    const r = await db.query(`INSERT INTO cws.pathway (code, name, icd10_codes, target_los, description, status) VALUES ($1,$2,$3,$4,$5,'draft') ON CONFLICT (code, version) DO NOTHING RETURNING id`, [code, name, icd, los, desc]);
    if (r.rows[0]) for (const [i, [day, prof, cat, act]] of acts.entries()) await db.query(`INSERT INTO cws.pathway_activity (pathway_id, day_no, profession, category, activity, seq) VALUES ($1,$2,$3,$4,$5,$6)`, [r.rows[0].id, day, prof, cat, act, i]);
  }
  // Clinical Pathway Engine (v0.59): kolom & tabel tambahan (aditif) + contoh pilot DM Tipe 2 (draf, hanya bila belum ada)
  await db.query(CP_SCHEMA);
  {
    const [code, name, icd, los, desc, src, inc, exc, acts] = CP_DM2;
    const r = await db.query(`INSERT INTO cws.pathway (code, name, icd10_codes, target_los, description, source_ref, inclusion, exclusion, status)
      SELECT $1::text,$2,$3,$4,$5,$6,$7,$8,'draft' WHERE NOT EXISTS (SELECT 1 FROM cws.pathway WHERE code = $1::text) RETURNING id`, [code, name, icd, los, desc, src, JSON.stringify(inc), JSON.stringify(exc)]);
    if (r.rows[0]) for (const [i, [day, prof, cat, act, kind, anchor, off, late, rep, repMax, evd, evc]] of acts.entries())
      await db.query(`INSERT INTO cws.pathway_activity (pathway_id, day_no, profession, category, activity, required, seq, kind, anchor, offset_min, late_min, repeat_min, repeat_max, evidence, evidence_code)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`, [r.rows[0].id, day, prof, cat, act, kind === 'required', i, kind, anchor, off, late, rep, repMax, evd, evc]);
  }
  await db.query(`INSERT INTO cws.drug (code, name, form, strength, unit, route, high_alert, narcotic, notes)
    SELECT x.code, x.name, x.form, x.strength, x.unit, x.route, x.high_alert, x.narcotic, 'Data contoh — verifikasi Instalasi Farmasi & lengkapi kode KFA'
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, form text, strength text, unit text, route text, high_alert boolean, narcotic boolean)
    ON CONFLICT (code) DO NOTHING`, [JSON.stringify(DRUGS.map(([code, name, form, strength, unit, route, high_alert, narcotic]) => ({ code, name, form, strength, unit, route, high_alert, narcotic })))]);
  // v0.75: IMMS — bank obat pasien, rekonsiliasi, farmasi klinik, PTO/MESO, serah-terima, eMAR, retur, ledger append-only
  await db.query(IMMS_SCHEMA);
  // v0.76: Kemoterapi/Sitostatika — protokol, jadwal, order dispensing (aturan default tidak menimpa perubahan; regimen contoh berstatus draft)
  await db.query(ONKO_SCHEMA);
  await db.query(`INSERT INTO onko.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(ONKO_DEFAULTS)]);
  await db.query(DDD_SCHEMA);
  await db.query(TRES_SCHEMA); // v0.86: alur TRES farmasi (Telaah-Racik-Etiket-Serah)
  await db.query(RX_TPL_SCHEMA); // v0.98: obat racik, template campuran, paket operasi
  await db.query(`INSERT INTO cws.drug (code, name, form, strength, unit, route, high_alert, narcotic, atc_code, notes)
    SELECT x.code, x.name, x.form, x.strength, x.unit, x.route, x.high_alert, false, x.atc, 'Data contoh — verifikasi Instalasi Farmasi & lengkapi kode KFA'
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, form text, strength text, unit text, route text, atc text, high_alert boolean)
    ON CONFLICT (code) DO NOTHING`, [JSON.stringify(ONKO_DRUG_ROWS)]);
  for (const r of ONKO_REGIMENS) {
    const ins = await db.query(`INSERT INTO onko.regimen (code, name, indication, cycle_days, default_cycles, emetogenic, status, source)
      VALUES ($1,$2,$3,$4,$5,$6,'draft','Contoh literatur — wajib telaah & persetujuan KFT/Tim Onkologi RS') ON CONFLICT (code) DO NOTHING RETURNING id`, [r.code, r.name, r.indication, r.cycle_days, r.default_cycles, r.emetogenic]);
    if (ins.rows[0]) for (const [i, [phase, dcode, name, basis, dose, unit, route, days, duration, timing, diluent, max, cum, compound]] of r.items.entries())
      await db.query(`INSERT INTO onko.regimen_item (regimen_id, seq, phase, drug_id, name, basis, dose, unit, route, days, duration, timing, diluent, max_dose, cum_limit, compound)
        VALUES ($1,$2,$3,(SELECT id FROM cws.drug WHERE code = $4::text),$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [ins.rows[0].id, i, phase, dcode, name, basis, dose, unit, route, days, duration, timing, diluent, max, cum, compound]);
  }
  // v0.60: ATC/DDD WHO — aturan DDD & alert peresepan (seed tidak menimpa perubahan Komite Farmasi & Terapi)
  // (DDD_SCHEMA dijalankan sebelum seed obat kemoterapi karena kolom cws.drug.atc_code dibuat di sana — T01)
  await db.query(`INSERT INTO cts_atc_ddd (atc_code, route, ddd, uom, note, source)
    SELECT x.a, x.r, x.d, x.u, COALESCE(x.n, ''), 'WHO' FROM jsonb_to_recordset($1::jsonb) AS x(a text, r text, d numeric, u text, n text) ON CONFLICT DO NOTHING`,
  [JSON.stringify(WHO_DDD.map(([a, r, d, u, n]) => ({ a, r, d, u, n })))]);
  for (const [a, r, m, u] of MAX_DAILY) await db.query(`UPDATE cts_atc_ddd SET max_daily = $3::numeric * (CASE WHEN $4::text = uom THEN 1 WHEN $4::text = 'g' AND uom = 'mg' THEN 1000 WHEN $4::text = 'mg' AND uom = 'g' THEN 0.001 ELSE NULL END),
      note = CASE WHEN note = '' THEN 'Dosis maksimum harian: contoh, verifikasi KFT' ELSE note END
    WHERE atc_code = $1 AND route = $2 AND max_daily IS NULL AND updated_by IS NULL`, [a, r, m, u]);
  await db.query(`UPDATE cws.drug d SET atc_code = x.atc FROM jsonb_each_text($1::jsonb) AS x(code, atc) WHERE d.code = x.code AND d.atc_code IS NULL`, [JSON.stringify(DRUG_ATC)]);
  // v0.83: Master Healthcare Services — Layanan, Tindakan (ICD-9-CM/KPTL), Daftar Tarif berversi. Seed CONTOH hanya bila kode belum ada;
  // daftar tarif simulasi (ASUMSI, status DRAF) hanya dibuat sekali dan tidak pernah menimpa daftar tarif buatan RS.
  await db.query(HCS_SCHEMA);
  await db.query(`INSERT INTO hcs.setting (id, config) VALUES (1, $1) ON CONFLICT (id) DO NOTHING`, [JSON.stringify(HCS_DEFAULTS)]);
  await db.query(`INSERT INTO hcs.service (code, name, category, care_setting, service_line, specialty, service_group, charge_unit, sort_order, source, description)
    SELECT x.code, x.name, x.category, x.care, x.line, x.spec, x.grp, x.unit, x.ord, 'CONTOH', 'Data contoh — sesuaikan dengan SK pelayanan & struktur organisasi RS'
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, category text, care text, line text, spec text, grp text, unit text, ord int) ON CONFLICT (code) DO NOTHING`,
  [JSON.stringify(HCS_SERVICES.map(([code, name, category, care, line, spec, grp, unit], i) => ({ code, name, category, care, line, spec, grp, unit, ord: (i + 1) * 10 })))]);
  await db.query(`INSERT INTO hcs.procedure (code, name, service_code, kind, complexity, performer, icd9cm, care_settings, charge_unit, needs_consent, sort_order, source, description)
    SELECT x.code, x.name, (SELECT code FROM hcs.service WHERE code = x.svc), x.kind, x.cx, x.perf, x.icd, x.cs, x.unit, x.consent, x.ord, 'CONTOH',
      'Data contoh — verifikasi kategori & kode ICD-9-CM oleh Komite Medis dan Unit Rekam Medis/Casemix'
    FROM jsonb_to_recordset($1::jsonb) AS x(code text, name text, svc text, kind text, cx text, perf text, icd text[], cs text[], unit text, consent boolean, ord int) ON CONFLICT (code) DO NOTHING`,
  [JSON.stringify(HCS_PROCEDURES.map(([code, name, svc, kind, cx, perf, icd, cs, unit, consent], i) => ({ code, name, svc, kind, cx, perf, icd, cs, unit, consent, ord: (i + 1) * 10 })))]);
  // Saran KPTL resmi (mapping SATUSEHAT ICD-9-CM → KPTL) untuk tindakan contoh yang belum ber-KPTL — hanya bila padanannya tunggal
  await db.query(`UPDATE hcs.procedure p SET kptl_code = m.target_code, kptl_display = (SELECT display FROM cts_concepts WHERE system_code = 'KPTL' AND code = m.target_code)
    FROM (SELECT source_code, min(target_code) AS target_code FROM cts_mappings WHERE source_system = 'ICD9CM' AND target_system = 'KPTL' AND status = 'APPROVED'
      AND (valid_from IS NULL OR valid_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date) AND (valid_until IS NULL OR valid_until >= (now() AT TIME ZONE 'Asia/Jakarta')::date) GROUP BY 1 HAVING count(*) = 1) m
    WHERE p.source = 'CONTOH' AND p.kptl_code IS NULL AND p.updated_by IS NULL AND cardinality(p.icd9cm) = 1 AND p.icd9cm[1] = m.source_code`).catch(() => {});
  {
    const [code, name, payer, from, notes] = HCS_SIM_SCHEDULE;
    // Jadwal & baris dibuat terpisah tapi idempoten: bila migrasi sempat gagal di tengah, run berikutnya melengkapi baris yang belum ada.
    // Hanya selama daftar simulasi masih DRAF dan belum pernah disunting (tidak menimpa perubahan Tim Tarif).
    await db.query(`INSERT INTO hcs.tariff_schedule (code, name, payer_scope, effective_from, status, is_assumption, notes, legal_basis)
      VALUES ($1,$2,$3,$4,'DRAFT',true,$5,'') ON CONFLICT (code) DO NOTHING`, [code, name, payer, from, notes]);
    const sch = await db.query(`SELECT s.id FROM hcs.tariff_schedule s WHERE s.code = $1 AND s.status = 'DRAFT' AND s.is_assumption
      AND NOT EXISTS (SELECT 1 FROM hcs.tariff t WHERE t.schedule_id = s.id AND t.updated_by IS NOT NULL)
      AND NOT EXISTS (SELECT 1 FROM hcs.log l WHERE l.entity = 'tariff' AND l.entity_key LIKE s.id::text || ':%')`, [code]);
    if (sch.rows[0]) await db.query(`INSERT INTO hcs.tariff (schedule_id, item_type, item_code, class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain, note)
      SELECT $1, x.t, x.c, x.k, x.js, x.jm, x.jk, x.jl, 'ASUMSI simulasi' FROM jsonb_to_recordset($2::jsonb) AS x(t text, c text, k text, js numeric, jm numeric, jk numeric, jl numeric)
      ON CONFLICT DO NOTHING`, [sch.rows[0].id, JSON.stringify(simulationRows().map(r => ({ t: r.item_type, c: r.item_code, k: r.class_code, js: r.jasa_sarana, jm: r.jasa_medis, jk: r.jasa_keperawatan, jl: r.jasa_lain })))]);
  }
  // v0.16: tautan ke SIMRS (pegawai SDM & billing), gelar, unit billing per instalasi, log impor paket data
  await db.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS sdm_pegawai_id INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS billing_pegawai_id INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS gelar_depan TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS gelar_belakang TEXT NOT NULL DEFAULT '';
    ALTER TABLE users ADD COLUMN IF NOT EXISTS simrs_roles TEXT[] NOT NULL DEFAULT '{}';
    CREATE UNIQUE INDEX IF NOT EXISTS users_sdm_pegawai ON users (sdm_pegawai_id) WHERE sdm_pegawai_id IS NOT NULL;
    ALTER TABLE units ADD COLUMN IF NOT EXISTS instalasi TEXT NOT NULL DEFAULT '';
    ALTER TABLE units ADD COLUMN IF NOT EXISTS billing_unit_id INTEGER;
    CREATE UNIQUE INDEX IF NOT EXISTS units_billing ON units (billing_unit_id) WHERE billing_unit_id IS NOT NULL;
    ALTER TABLE user_groups ADD COLUMN IF NOT EXISTS simrs_roles TEXT[] NOT NULL DEFAULT '{}';
    CREATE TABLE IF NOT EXISTS seed_import_log (payload_hash VARCHAR(64) PRIMARY KEY, kind TEXT NOT NULL, summary JSONB NOT NULL DEFAULT '{}', applied_at TIMESTAMPTZ NOT NULL DEFAULT now());`);
  // v0.14.2: foto & jenis kelamin pengguna. Foto di tabel terpisah agar query sesi tetap ringan.
  await db.query(`
    ALTER TABLE users ADD COLUMN IF NOT EXISTS gender CHAR(1) CHECK (gender IN ('L','P'));
    CREATE TABLE IF NOT EXISTS user_photos (
      user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      mime TEXT NOT NULL, data BYTEA NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), updated_by INTEGER REFERENCES users(id) ON DELETE SET NULL);
    -- NIP ASN 18 digit: digit ke-15 = jenis kelamin (1 laki-laki, 2 perempuan); hanya mengisi yang masih kosong
    UPDATE users SET gender = CASE substr(nip, 15, 1) WHEN '1' THEN 'L' ELSE 'P' END
      WHERE gender IS NULL AND nip ~ '^[0-9]{18}$' AND substr(nip, 15, 1) IN ('1','2');`);
  // Klasifikasi SDKI awal: draft belum terverifikasi (sekali; tidak menimpa perubahan Komite)
  for (const [ci, [cc, cn, subs]] of NURSING_CLASSIFICATION.entries()) {
    const c = await db.query(`INSERT INTO nursing_category (code, name, sort_order, description) VALUES ($1,$2,$3,'Perlu verifikasi terhadap edisi SDKI resmi RS')
      ON CONFLICT (code) DO NOTHING RETURNING id`, [cc, cn, (ci + 1) * 10]);
    if (!c.rows[0]) continue;
    for (const [si, [sc, sn]] of subs.entries()) await db.query(`INSERT INTO nursing_subcategory (category_id, code, name, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING`, [c.rows[0].id, sc, sn, (si + 1) * 10]);
  }
  for (const [i, [code, name, prefix, loc, type]] of CLINICS.entries()) {
    await db.query(`INSERT INTO reg.clinic (code, name, queue_prefix, location_code, service_type, sort_order) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (code) DO NOTHING`, [code, name, prefix, loc, type, i * 10]);
  }
  for (const [i, [code, name, ref]] of PAYERS.entries()) {
    await db.query(`INSERT INTO reg.payer (code, name, needs_referral, sort_order) VALUES ($1,$2,$3,$4) ON CONFLICT (code) DO NOTHING`, [code, name, ref, i * 10]);
  }
  /* v0.41: admisi cerdas — lini layanan (spesialis/eksekutif), kelompok penjamin, SEP/SKDP, tautan episode (alih IGD, rujuk internal),
     proteksi klaim JKN (1 episode RJ BPJS per hari dijaga indeks unik), surat kontrol, perangkat cetak per workstation. Semua aditif. */
  await db.query(`
    ALTER TABLE reg.clinic ADD COLUMN IF NOT EXISTS service_line varchar(12) NOT NULL DEFAULT 'reguler';
    ALTER TABLE reg.clinic ADD COLUMN IF NOT EXISTS bpjs_poli_code varchar(10);
    UPDATE reg.clinic SET service_line = 'igd' WHERE service_type = 'emergency' AND service_line = 'reguler';
    ALTER TABLE reg.payer ADD COLUMN IF NOT EXISTS payer_group varchar(12) NOT NULL DEFAULT 'umum';
    UPDATE reg.payer SET payer_group = 'jkn' WHERE code = 'BPJS' AND payer_group = 'umum';
    UPDATE reg.payer SET payer_group = 'kso' WHERE code = 'PERUSAHAAN' AND payer_group = 'umum';
    UPDATE reg.payer SET payer_group = 'asuransi' WHERE code = 'ASURANSI' AND payer_group = 'umum';
    INSERT INTO reg.payer (code, name, needs_referral, sort_order, payer_group) VALUES ('KSO', 'KSO / Kerja Sama Operasional', false, 25, 'kso') ON CONFLICT (code) DO NOTHING;
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS service_line varchar(12);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS episode_guard varchar(10);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS referral_date date;
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS skdp_number varchar(40);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS bpjs_class varchar(4);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS sep_number varchar(30);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS sep_status varchar(12);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS sep_at timestamptz;
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS sep_by integer REFERENCES users(id) ON DELETE SET NULL;
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS parent_registration_id uuid REFERENCES reg.registration(registration_id);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS link_type varchar(20);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS ended_at timestamptz;
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS end_reason varchar(30);
    ALTER TABLE reg.registration ADD COLUMN IF NOT EXISTS guard_ack jsonb;
    CREATE INDEX IF NOT EXISTS ix_reg_parent ON reg.registration (parent_registration_id) WHERE parent_registration_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_sep ON reg.registration (sep_number) WHERE sep_number IS NOT NULL;
    -- kunci akhir (tahan transaksi paralel): satu episode rawat jalan BPJS per pasien per hari; baris lama bernilai NULL sehingga tidak terdampak
    CREATE UNIQUE INDEX IF NOT EXISTS uq_reg_jkn_rj_day ON reg.registration (patient_id, service_date) WHERE episode_guard = 'jkn_rj' AND registration_status <> 'cancelled';
    CREATE TABLE IF NOT EXISTS reg.control_letter (
      letter_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), letter_number varchar(40) NOT NULL UNIQUE,
      patient_id uuid NOT NULL REFERENCES reg.patient(patient_id), source_registration_id uuid REFERENCES reg.registration(registration_id),
      kind varchar(8) NOT NULL DEFAULT 'kontrol' CHECK (kind IN ('kontrol','spri')),
      control_date date NOT NULL, clinic_code varchar(50) NOT NULL, practitioner_name varchar(160), diagnosis text, reason text,
      bpjs_number varchar(40), status varchar(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active','used','cancelled')),
      used_registration_id uuid REFERENCES reg.registration(registration_id),
      created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS ix_ctl_patient ON reg.control_letter (patient_id, control_date);
    CREATE TABLE IF NOT EXISTS reg.claim_guard_log (
      id bigserial PRIMARY KEY, registration_id uuid, patient_id uuid, context varchar(20) NOT NULL,
      checks jsonb NOT NULL DEFAULT '[]', acknowledged jsonb, outcome varchar(12) NOT NULL,
      actor_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS ix_guard_time ON reg.claim_guard_log (created_at DESC);
    CREATE TABLE IF NOT EXISTS reg.print_device (
      device_id serial PRIMARY KEY, workstation varchar(40) NOT NULL,
      purpose varchar(12) NOT NULL CHECK (purpose IN ('gelang_l','gelang_p','gelang_anak','bukti','sep','skdp')),
      printer_name varchar(120) NOT NULL, method varchar(8) NOT NULL DEFAULT 'qz' CHECK (method IN ('qz','browser')),
      format varchar(6) NOT NULL DEFAULT 'zpl' CHECK (format IN ('zpl','html')), is_active boolean NOT NULL DEFAULT true,
      updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (workstation, purpose));`);
  // Poli eksekutif: cermin poli spesialis (kode EKS-xxx, antrean Xx); dapat dinonaktifkan per poli
  for (const [i, [code, name, prefix, , type]] of CLINICS.entries()) {
    if (type !== 'outpatient') continue;
    await db.query(`INSERT INTO reg.clinic (code, name, queue_prefix, location_code, service_type, sort_order, service_line) VALUES ($1,$2,$3,'RJE','outpatient',$4,'eksekutif') ON CONFLICT (code) DO NOTHING`,
      [`EKS-${code}`, `Eksekutif ${name}`, `X${prefix}`, 500 + i * 10]);
  }

  for (const [kode, nama] of UNITS) {
    await db.query('INSERT INTO units (kode, nama) VALUES ($1, $2) ON CONFLICT (kode) DO NOTHING', [kode, nama]);
  }
  await db.query(`INSERT INTO institutions (kode, nama) VALUES ('UWK', 'Universitas Wijaya Kusuma Surabaya') ON CONFLICT (kode) DO NOTHING`);

  for (const [kode, nama, desk, perms, sys] of GROUPS) {
    await db.query(
      `INSERT INTO user_groups (kode, nama, deskripsi, permissions, is_system)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (kode) DO NOTHING`,
      [kode, nama, desk, JSON.stringify(perms), sys],
    );
  }

  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM users');
  if (rows[0].n === 0) {
    const pw = process.env.ADMIN_PASSWORD;
    if (!pw || pw.length < 8) {
      console.warn('[migrate] Belum ada user. Set ADMIN_PASSWORD (min. 8 karakter) lalu jalankan ulang untuk membuat akun "admin".');
    } else {
      await db.query(
        `INSERT INTO users (username, nama, group_id, password_hash, must_change)
         VALUES ('admin', 'Administrator', (SELECT id FROM user_groups WHERE kode = 'ADMIN'), $1, true)`,
        [hashPassword(pw)],
      );
      console.log('[migrate] Akun "admin" dibuat (password dari ADMIN_PASSWORD, wajib diganti saat login pertama).');
    }
  }
  // Golongan sistem (ADMIN) selalu memegang seluruh hak akses, termasuk modul baru
  await db.query(`UPDATE user_groups SET permissions = $1 WHERE is_system`, [JSON.stringify(ALL)]);

  /* ---- menu dinamis ---- */
  // v0.10: "Pendaftaran Pasien" berubah dari halaman rencana menjadi grup modul (sekali, saat masih PAGE)
  const regWasPage = (await db.query(`SELECT 1 FROM menus WHERE code = 'svc.pendaftaran' AND kind = 'PAGE'`)).rows.length > 0;
  if (regWasPage) await db.query(`UPDATE menus SET kind = 'GROUP', status = 'ACTIVE', path = NULL, doc_ref = 'Blueprint Pendaftaran Pasien Terintegrasi v1.0' WHERE code = 'svc.pendaftaran'`);

  const bedNew = !(await (async c => (await db.query('SELECT 1 FROM menus WHERE code = $1', [c])).rows.length > 0)('svc.bed.dashboard'));
  const locWasPlanned = (await db.query(`SELECT 1 FROM menus WHERE code = 'master.mdi.location' AND status = 'PLANNED'`)).rows.length > 0;
  if (locWasPlanned) await db.query(`UPDATE menus SET status = 'ACTIVE', path = '/master/lokasi', doc_ref = 'Blueprint Room & Ward Management Final v1.0' WHERE code = 'master.mdi.location'`);
  const nursingNew = !(await (async c => (await db.query('SELECT 1 FROM menus WHERE code = $1', [c])).rows.length > 0)('master.nursing.terms'));

  /* v0.10.3: hapus bagian "Bantuan" di sidebar (dobel dengan ikon Panduan & Chat di header);
     Catatan Rilis pindah ke Konten Bantuan. Halaman /help, /help/faq, /chat, /help/releases tetap untuk semua user. */
  if (await (async c => (await db.query('SELECT 1 FROM menus WHERE code = $1', [c])).rows.length > 0)('help.releases')) {
    const exists = (await db.query(`SELECT 1 FROM menus WHERE code = 'master.help.releases'`)).rows.length > 0;
    if (exists) await db.query(`DELETE FROM menus WHERE code = 'help.releases'`);
    else await db.query(`UPDATE menus SET code = 'master.help.releases', parent_code = 'master.help', is_public = false,
      sort_order = COALESCE((SELECT max(sort_order) FROM menus WHERE parent_code = 'master.help'), 0) + 1 WHERE code = 'help.releases'`);
    // pengelola konten bantuan ikut dapat melihat menu Catatan Rilis
    await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
      SELECT group_id, 'master.help.releases', true, false FROM role_menu_permissions WHERE menu_code = 'master.help.articles' AND can_read ON CONFLICT DO NOTHING`);
    await db.query(`DELETE FROM menus WHERE code IN ('help.guide','help.faq','help.chat')`);
    await db.query(`DELETE FROM menus WHERE code = 'help' AND NOT EXISTS (SELECT 1 FROM menus c WHERE c.parent_code = 'help')`);
    console.log('[migrate] Bagian Bantuan di sidebar dihapus; Catatan Rilis dipindah ke Konten Bantuan.');
  }

  /* v0.33: Rekonsiliasi & Merge → tab di MPI; Master Wilayah → tab di MSI & Wilayah. Hak role & override ikut (FK ON UPDATE CASCADE). Idempoten. */
  for (const [from, to, parent, label, path] of [
    ['master.mdi.mpi_merge', 'master.mdi.mpi.merge', 'master.mdi.mpi', 'Rekonsiliasi & Merge (tab di MPI)', '/master/mpi?tab=rekonsiliasi'],
    ['master.mdi.wilayah', 'master.mdi.msi.wilayah', 'master.mdi.msi', 'Wilayah (tab di MSI & Wilayah)', '/master/faskes?tab=wilayah']]) {
    const ex = async c => (await db.query('SELECT 1 FROM menus WHERE code = $1', [c])).rows.length > 0;
    if (!(await ex(from)) || await ex(to) || !(await ex(parent))) continue;
    await db.query(`UPDATE menus SET code = $2, parent_code = $3, label = $4, path = $5, status = 'ACTIVE', kind = 'PAGE' WHERE code = $1`, [from, to, parent, label, path]);
    await db.query('UPDATE access_policies SET menu_scope = $2 WHERE menu_scope = $1', [from, to]).catch(() => {});
    console.log(`[migrate] Menu ${from} → ${to}.`);
  }
  await db.query(`UPDATE menus SET label = 'MSI & Wilayah' WHERE code = 'master.mdi.msi' AND label = 'MSI (Fasilitas Kesehatan)'`);
  /* v0.10.2: Pendaftaran Pasien = Loket Admisi, Loket IGD, Kiosk (Antrean jadi tab di Kiosk);
     MPI, Rekonsiliasi & Merge, dan Integrasi SATUSEHAT pindah ke Master Data Integration.
     Hak akses (role & override per user) ikut pindah. Idempoten: hanya jalan bila kode lama masih ada. */
  const has = async c => (await db.query('SELECT 1 FROM menus WHERE code = $1', [c])).rows.length > 0;
  const moveMenu = async (from, to, set) => {
    if (!(await has(from))) return false;
    if (await has(to)) {
      // tujuan sudah ada (menu rencana): gabungkan hak, lalu hapus menu lama
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
        SELECT group_id, $2, can_read, can_write FROM role_menu_permissions WHERE menu_code = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_read = role_menu_permissions.can_read OR EXCLUDED.can_read,
          can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [from, to]);
      await db.query(`INSERT INTO user_menu_overrides (user_id, menu_code, action, effect, valid_from, valid_until, reason, created_by)
        SELECT user_id, $2, action, effect, valid_from, valid_until, reason, created_by FROM user_menu_overrides WHERE menu_code = $1 ON CONFLICT DO NOTHING`, [from, to]);
      await db.query('DELETE FROM menus WHERE code = $1', [from]);
    } else {
      // kode baru: ganti kode (FK ON UPDATE CASCADE membawa hak & override)
      await db.query('UPDATE menus SET code = $2, parent_code = $3 WHERE code = $1', [from, to, to.slice(0, to.lastIndexOf('.'))]);
    }
    await db.query(`UPDATE menus SET label = $2, path = $3, icon = $4, status = 'ACTIVE', kind = 'PAGE', doc_ref = 'Blueprint Pendaftaran Pasien Terintegrasi v1.0' WHERE code = $1`,
      [to, set.label, set.path, set.icon]);
    return true;
  };
  const moved = [
    await moveMenu('svc.pendaftaran.antrean', 'svc.pendaftaran.mandiri.antrean', { label: 'Antrean (tab di Kiosk)', path: '/pendaftaran/mandiri?tab=antrean', icon: 'Ticket' }),
    await moveMenu('svc.pendaftaran.pasien', 'master.mdi.mpi', { label: 'MPI (Identitas Pasien)', path: '/master/mpi', icon: 'IdCard' }),
    await moveMenu('svc.pendaftaran.merge', 'master.mdi.mpi.merge', { label: 'Rekonsiliasi & Merge (tab di MPI)', path: '/master/mpi?tab=rekonsiliasi', icon: 'GitMerge' }),
    await moveMenu('svc.pendaftaran.integrasi', 'master.mdi.satusehat', { label: 'Konektor SATUSEHAT / FHIR', path: '/master/satusehat', icon: 'Cable' }),
  ];
  if (moved.some(Boolean)) {
    await db.query(`UPDATE menus SET sort_order = (SELECT sort_order FROM menus WHERE code = 'master.mdi.mpi') + 1 WHERE code = 'master.mdi.mpi.merge'`);
    await db.query(`UPDATE menus SET label = 'Loket IGD' WHERE code = 'svc.pendaftaran.igd' AND label = 'IGD – Pendaftaran Cepat'`);
    await db.query(`UPDATE menus SET label = 'Kiosk' WHERE code = 'svc.pendaftaran.mandiri' AND label = 'Pendaftaran Mandiri (Kiosk)'`);
    console.log('[migrate] Menu Pendaftaran Pasien dirapikan (MPI/merge/SATUSEHAT → Master Data Integration, Antrean → Kiosk).');
  }
  // v0.16.1: menu Mapping Unit Pengguna dihapus — penempatan unit dikelola di Master User (data mapping tetap)
  if (await has('svc.rekam_medis.mapping')) {
    await db.query(`DELETE FROM role_menu_permissions WHERE menu_code = 'svc.rekam_medis.mapping'`);
    await db.query(`DELETE FROM user_menu_overrides WHERE menu_code = 'svc.rekam_medis.mapping'`);
    await db.query(`DELETE FROM menus WHERE code = 'svc.rekam_medis.mapping'`);
    console.log('[migrate] Menu Mapping Unit Pengguna dihapus (dikelola di Master User).');
  }
  /* v0.26: Terminology Search, Sistem & Versi, Import & Versi Rilis digabung jadi satu halaman "Terminologi" (tab).
     Kode lama dipindah ke bawah master.cts.search (FK ON UPDATE CASCADE membawa hak role & override per user). Idempoten. */
  for (const [from, to, label, path, icon] of [
    ['master.cts.systems', 'master.cts.search.systems', 'Sistem & Versi (tab di Terminologi)', '/cts/search?tab=sistem', 'Library'],
    ['master.cts.imports', 'master.cts.search.imports', 'Import & Rilis (tab di Terminologi)', '/cts/search?tab=import', 'Upload']]) {
    if (!(await has(from)) || await has(to)) continue;
    await db.query(`UPDATE menus SET code = $2, parent_code = 'master.cts.search', label = $3, path = $4, icon = $5, status = 'ACTIVE', kind = 'PAGE' WHERE code = $1`, [from, to, label, path, icon]);
    await db.query('UPDATE access_policies SET menu_scope = $2 WHERE menu_scope = $1', [from, to]).catch(() => {});
    await db.query(`UPDATE menus SET label = 'Terminologi', icon = 'LibraryBig' WHERE code = 'master.cts.search' AND label = 'Terminology Search'`);
    console.log(`[migrate] Menu ${from} → tab di Terminologi (${to}).`);
  }
  /* v0.27: ICD-10, ICD-9-CM, dan Diagnosa Klinis digabung jadi satu halaman "ICD & Diagnosa Klinis" (tab) di /cts/icd.
     Kode lama dipindah ke bawah master.cts.icd10 (hak role & override per user ikut lewat FK ON UPDATE CASCADE). Idempoten. */
  for (const [from, to, label, path, icon] of [
    ['master.cts.icd9cm', 'master.cts.icd10.icd9cm', 'ICD-9-CM (tab di ICD & Diagnosa Klinis)', '/cts/icd?tab=icd9', 'ListTree'],
    ['master.cts.clinical_dx', 'master.cts.icd10.clinical_dx', 'Diagnosa Klinis (tab di ICD & Diagnosa Klinis)', '/cts/icd?tab=diagnosa', 'Stethoscope']]) {
    if (!(await has(from)) || await has(to)) continue;
    await db.query(`UPDATE menus SET code = $2, parent_code = 'master.cts.icd10', label = $3, path = $4, icon = $5, status = 'ACTIVE', kind = 'PAGE' WHERE code = $1`, [from, to, label, path, icon]);
    await db.query('UPDATE access_policies SET menu_scope = $2 WHERE menu_scope = $1', [from, to]).catch(() => {});
    await db.query('UPDATE cts_systems SET menu_code = $2 WHERE menu_code = $1', [from, to]).catch(() => {});
    console.log(`[migrate] Menu ${from} → tab di ICD & Diagnosa Klinis (${to}).`);
  }
  // v0.30: LOINC & SNOMED CT punya halaman sendiri (data SATUSEHAT)
  for (const [code, path, old] of [['master.cts.loinc', '/cts/loinc', '/cts/browse/LOINC'], ['master.cts.snomed', '/cts/snomed', '/cts/browse/SNOMED'], ['master.cts.ucum', '/cts/ucum', '/cts/browse/UCUM'], ['master.pharmacy.kfa', '/cts/kfa', '/cts/browse/KFA'], ['master.pharmacy.atc', '/cts/atc', '/cts/browse/ATC']])
    await db.query(`UPDATE menus SET path = $2, status = 'ACTIVE' WHERE code = $1 AND (path IS NULL OR path = $3)`, [code, path, old]);
  // v0.29: KPTL punya halaman sendiri (data SATUSEHAT)
  await db.query(`UPDATE menus SET path = '/cts/kptl', status = 'ACTIVE' WHERE code = 'master.cts.kptl' AND (path IS NULL OR path = '/cts/browse/KPTL')`);
  await db.query(`UPDATE menus SET label = 'ICD & Diagnosa Klinis' WHERE code = 'master.cts.icd10' AND label = 'ICD-10 (Diagnosis)'`);
  await db.query(`UPDATE menus SET path = '/cts/icd', status = 'ACTIVE' WHERE code = 'master.cts.icd10' AND (path IS NULL OR path = '/cts/browse/ICD10')`);
  // v0.15: CTS Builder (rencana) diaktifkan — hak diberikan sekali saat aktivasi
  const ctsActivate = (await db.query(`SELECT 1 FROM menus WHERE code = 'master.nursing.cts' AND status = 'PLANNED'`)).rows.length > 0;
  if (ctsActivate) await db.query(`UPDATE menus SET status = 'ACTIVE', path = '/nursing/cts' WHERE code = 'master.nursing.cts'`);
  // v0.13: "Rekam Medis (SOAP)" (rencana) menjadi grup aktif Rekam Medis › Pilih Layanan & Worklist
  const rmeNew = !(await has('svc.rekam_medis.worklist'));
  if (rmeNew) await db.query(`UPDATE menus SET kind = 'GROUP', status = 'ACTIVE', label = 'Rekam Medis', path = NULL, doc_ref = 'Blueprint Patient Worklist Management RME v1.0' WHERE code = 'svc.rekam_medis'`);
  // v0.18: Penunjang Medis jadi grup; halaman lama (Laboratorium/Radiologi/Penunjang lain) dipindah beserta hak aksesnya
  const pmNew = !(await has('svc.penunjang_medis.lab_pk'));
  if (pmNew && (await has('svc.lab') || await has('svc.radiologi') || await has('svc.penunjang'))) {
    await db.query(`INSERT INTO menus (code, parent_code, label, kind, status, icon, doc_ref, sort_order, is_system)
      VALUES ('svc.penunjang_medis', 'svc', 'Penunjang Medis', 'GROUP', 'ACTIVE', 'Microscope', 'Blueprint RME Patient Worklist & Unified Clinical Workspace v1.2',
        COALESCE((SELECT sort_order FROM menus WHERE code = 'svc.lab'), 500), true) ON CONFLICT (code) DO NOTHING`);
    for (const [from, to, label, path, icon] of [['svc.lab', 'svc.penunjang_medis.lab_pk', 'Laboratorium Patologi Klinik', '/penunjang?dept=LAB_PK', 'TestTube'],
      ['svc.radiologi', 'svc.penunjang_medis.rad', 'Radiologi', '/penunjang?dept=RAD', 'ScanLine'], ['svc.penunjang', 'svc.penunjang_medis.endo', 'Endoskopi', '/penunjang?dept=ENDO', 'ScanSearch']]) {
      if (!(await has(from))) continue;
      await db.query(`UPDATE menus SET code = $2, parent_code = 'svc.penunjang_medis', label = $3, path = $4, icon = $5, status = 'ACTIVE', kind = 'PAGE' WHERE code = $1`, [from, to, label, path, icon]);
    }
    await db.query(`UPDATE access_policies SET menu_scope = 'svc.penunjang_medis.lab_pk' WHERE menu_scope = 'svc.lab'`).catch(() => {});
  }
  // v0.17: Unified Clinical Workspace — aktivasi menu rencana & hak awal sekali saat menu dibuat
  const cwsNew = !(await has('svc.rekam_medis.worklist.cppt'));
  const mppNew = !(await has('svc.mpp'));
  const ewsNew = !(await has('svc.ews'));
  const dcmsNew = !(await has('svc.consent'));
  const bgNew = !(await has('svc.penunjang_medis.darah'));
  const sakNew = !(await has('svc.mpp.sak'));
  const hdmNew = !(await has('svc.consent.docs'));
  const ppiNew = !(await has('svc.ppi'));
  const dpsNew = !(await has('svc.pulang'));
  const ormsNew = !(await has('svc.ibs'));
  const tresNew = !(await has('svc.resep.telaah'));
  const icuNew = !(await has('svc.icu'));
  const kemNew = !(await has('svc.kematian'));
  const rptNew = !(await has('svc.laporan.rm'));
  const risNew = !(await has('svc.penunjang_medis.rad.master'));
  const bilNew = !(await has('svc.kasir.biaya'));
  const invNew = !(await has('svc.resep.stok'));
  const bcmaNew = !(await has('svc.resep.bcma'));
  // v0.105.0: menu rencana "Kasir / Billing" (PAGE) menjadi grup berisi Biaya Pasien — hanya bila belum diubah admin
  if (bilNew) await db.query(`UPDATE menus SET kind = 'GROUP', status = 'ACTIVE', path = NULL, doc_ref = $1 WHERE code = 'svc.kasir' AND kind = 'PAGE' AND status = 'PLANNED' AND path IS NULL`,
    [MENUS.find(m => m[0] === 'svc.kasir')[6]]);
  // v0.92.0: menu rencana "Laporan & Statistik" (PAGE) menjadi grup berisi laporan per kelompok pengguna — hanya bila belum diubah admin
  if (rptNew) await db.query(`UPDATE menus SET kind = 'GROUP', status = 'ACTIVE', path = NULL, doc_ref = $1 WHERE code = 'svc.laporan' AND kind = 'PAGE' AND status = 'PLANNED' AND path IS NULL`,
    [MENUS.find(m => m[0] === 'svc.laporan')[6]]);
  let order = 0;
  for (const [code, label, kind, status, path, icon, doc] of MENUS) {
    const parent = code.includes('.') ? code.slice(0, code.lastIndexOf('.')) : null;
    await db.query(`INSERT INTO menus (code, parent_code, label, kind, status, path, icon, doc_ref, sort_order, is_public, is_system)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true) ON CONFLICT (code) DO NOTHING`,
      [code, parent, label, kind, status, path, icon, doc, (order += 10), PUBLIC_MENUS.includes(code)]);
  }
  // v0.46.5: menu simulasi "Unified Clinical Workspace" disembunyikan (SOAP asli ada di RME/EHR pasien).
  // Sekali saja (penanda di app_migration_marks) agar admin tetap bisa menampilkannya lagi lewat Manajemen Menu.
  await db.query(`CREATE TABLE IF NOT EXISTS app_migration_marks (key TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())`);
  const hideUcw = await db.query(`INSERT INTO app_migration_marks (key) VALUES ('v0.46.5-hide-ucw-lab') ON CONFLICT DO NOTHING RETURNING key`);
  // v0.83: menu rencana Layanan/Tindakan/Tarif diaktifkan (hanya bila masih rencana & belum diberi path oleh admin)
  for (const [code, path] of [['master.services.layanan', '/master/layanan'], ['master.services.tindakan', '/master/tindakan'], ['master.services.tarif', '/master/tarif']])
    await db.query(`UPDATE menus SET path = $2, status = 'ACTIVE', updated_at = now() WHERE code = $1 AND status = 'PLANNED' AND path IS NULL`, [code, path]);
  if (hideUcw.rows.length) {
    await db.query(`UPDATE menus SET status = 'HIDDEN', updated_at = now() WHERE code = 'svc.rekam_medis.ucw' AND status <> 'HIDDEN'`);
    console.log('[migrate] Menu Unified Clinical Workspace (simulasi) disembunyikan.');
  }
  // v0.51.0: Struktur lokasi sesuai RS & SATUSEHAT (Gedung bu → Lantai lvl → Ruangan wa → Kamar ro → Bed bd).
  // ID Location SATUSEHAT per tingkat (aditif); istilah "Bangsal" diganti "Ruangan" — label menu hanya diubah bila belum diubah admin.
  await db.query(`ALTER TABLE rwm.building ADD COLUMN IF NOT EXISTS satusehat_id varchar(80);
    ALTER TABLE rwm.floor ADD COLUMN IF NOT EXISTS satusehat_id varchar(80);
    ALTER TABLE rwm.ward ADD COLUMN IF NOT EXISTS satusehat_id varchar(80);
    ALTER TABLE rwm.room ADD COLUMN IF NOT EXISTS satusehat_id varchar(80);
    ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS satusehat_id varchar(80);
    UPDATE menus SET label = 'Konfirmasi Ruangan, Transfer & Pulang', updated_at = now() WHERE code = 'svc.bed.denah.ward' AND label = 'Konfirmasi Bangsal, Transfer & Pulang';`);
  // v0.61.0: SIMKAR v2 — registri SK & baseline kapasitas, klasifikasi & verifikasi bed, staging impor workbook (aditif).
  // Baseline dari workbook hanya disisipkan bila belum ada (ON CONFLICT DO NOTHING) — perubahan admin tidak ditimpa.
  await db.query(SIMKAR_SCHEMA);
  for (const [unit, line, sk, real, kind, note, sort, row] of SIMKAR_BASELINE) {
    await db.query(`INSERT INTO rwm.capacity_line (unit_name, line_name, sk_count, real_count, kind, note, sort_order, source, source_row)
      VALUES ($1, $2, $3, $4, $5, $6, $7, 'Workbook SIMKAR · MASTER', $8) ON CONFLICT (unit_name, line_name) DO NOTHING`, [unit, line, sk, real, kind, note, sort, row]);
  }
  if (regWasPage) {
    // Hak lama pada "Pendaftaran Pasien" diteruskan ke halaman operasional (merge & integrasi tetap khusus)
    const ops = ['svc.pendaftaran.loket', 'svc.pendaftaran.igd', 'svc.pendaftaran.mandiri', 'svc.pendaftaran.mandiri.antrean'];
    for (const m of ops) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
        SELECT group_id, $1, can_read, can_write FROM role_menu_permissions WHERE menu_code = 'svc.pendaftaran' ON CONFLICT DO NOTHING`, [m]);
      await db.query(`INSERT INTO user_menu_overrides (user_id, menu_code, action, effect, valid_from, valid_until, reason, created_by)
        SELECT user_id, $1, action, effect, valid_from, valid_until, reason, created_by FROM user_menu_overrides WHERE menu_code = 'svc.pendaftaran' ON CONFLICT DO NOTHING`, [m]);
    }
    await db.query(`DELETE FROM role_menu_permissions WHERE menu_code = 'svc.pendaftaran'`);
    await db.query(`DELETE FROM user_menu_overrides WHERE menu_code = 'svc.pendaftaran'`);
    console.log('[migrate] Menu Pendaftaran Pasien diaktifkan; hak akses lama diteruskan ke sub-menu.');
  }
  if (bedNew) {
    // Hak awal (sekali saat menu dibuat): admisi mengalokasikan; perawat konfirmasi ruangan/pulang; dokter mengajukan
    const G = { PENDAFTARAN: [['svc.bed.dashboard', 0], ['svc.bed.denah', 0], ['svc.bed.request', 1], ['svc.bed.request.allocate', 1]],
      PERAWAT: [['svc.bed.dashboard', 0], ['svc.bed.denah', 0], ['svc.bed.request', 1], ['svc.bed.denah.ward', 1]],
      BIDAN: [['svc.bed.dashboard', 0], ['svc.bed.denah', 0], ['svc.bed.request', 1], ['svc.bed.denah.ward', 1]],
      DOKTER: [['svc.bed.dashboard', 0], ['svc.bed.denah', 0], ['svc.bed.request', 1]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1 ON CONFLICT DO NOTHING`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Bed Management dibuat; hak awal diberikan ke Pendaftaran, Perawat, Bidan, Dokter.');
  }
  if (rmeNew) {
    // Hak lama pada "Rekam Medis (SOAP)" diteruskan ke Pilih Layanan & Worklist (sekali saat menu dibuat)
    for (const m of ['svc.rekam_medis.layanan', 'svc.rekam_medis.worklist']) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
        SELECT group_id, $1, can_read, can_write FROM role_menu_permissions WHERE menu_code = 'svc.rekam_medis' ON CONFLICT DO NOTHING`, [m]);
    }
    const G = { DOKTER: [['svc.rekam_medis.worklist.status', 1], ['svc.rekam_medis.worklist.assign', 1], ['svc.rekam_medis.worklist.breakglass', 1]],
      PERAWAT: [['svc.rekam_medis.worklist.status', 1], ['svc.rekam_medis.worklist.assign', 1], ['svc.rekam_medis.worklist.breakglass', 1]],
      BIDAN: [['svc.rekam_medis.worklist.status', 1], ['svc.rekam_medis.worklist.assign', 1], ['svc.rekam_medis.worklist.breakglass', 1]],
      PPDS: [['svc.rekam_medis.worklist.breakglass', 1]],
      REKAM_MEDIS: [['svc.rekam_medis.review', 1]],
      AUDITOR: [['svc.rekam_medis.review', 0]], MANAJEMEN: [['svc.rekam_medis.review', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1 ON CONFLICT DO NOTHING`, [kode, m, !!w]);
    }
    // PPDS: worklist baca saja (dokumentasi sebagai draft)
    await db.query(`UPDATE role_menu_permissions SET can_write = false WHERE menu_code IN ('svc.rekam_medis.layanan','svc.rekam_medis.worklist') AND group_id = (SELECT id FROM user_groups WHERE kode = 'PPDS')`);
    await db.query(`DELETE FROM role_menu_permissions WHERE menu_code = 'svc.rekam_medis'`);
    await db.query(`DELETE FROM user_menu_overrides WHERE menu_code = 'svc.rekam_medis'`);
    console.log('[migrate] Menu Rekam Medis › Pilih Layanan & Worklist diaktifkan; hak lama diteruskan.');
  }
  if (pmNew && !cwsNew) {
    // hak sub-menu baru mengikuti hak halaman induknya yang lama (sekali)
    const copy = (from, to) => db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
      SELECT group_id, $2, can_read, can_write FROM role_menu_permissions WHERE menu_code = $1 ON CONFLICT (group_id, menu_code) DO NOTHING`, [from, to]);
    for (const k of ['lab_pa', 'mikro']) await copy('svc.penunjang_medis.lab_pk', `svc.penunjang_medis.${k}`);
    for (const k of ['hd', 'kardio', 'lain']) await copy('svc.penunjang_medis.endo', `svc.penunjang_medis.${k}`);
    await db.query(`UPDATE menus SET sort_order = (SELECT sort_order FROM menus WHERE code = 'svc.penunjang_medis') + s.n FROM (VALUES
      ('svc.penunjang_medis.lab_pk',1),('svc.penunjang_medis.lab_pa',2),('svc.penunjang_medis.mikro',3),('svc.penunjang_medis.rad',4),('svc.penunjang_medis.endo',5),
      ('svc.penunjang_medis.hd',6),('svc.penunjang_medis.kardio',7),('svc.penunjang_medis.lain',8)) AS s(c, n) WHERE menus.code = s.c`);
    console.log('[migrate] Menu Penunjang Medis dikelompokkan per instalasi; hak akses lama diteruskan.');
  }
  // v0.19: Master Alat Kesehatan aktif (rencana → aktif) — hak awal sekali saat aktivasi
  const alkesActivate = (await db.query(`SELECT 1 FROM menus WHERE code = 'master.pharmacy.alkes' AND (status = 'PLANNED' OR NOT EXISTS (SELECT 1 FROM role_menu_permissions WHERE menu_code = 'master.pharmacy.alkes'))`)).rows.length > 0;
  if (alkesActivate) {
    await db.query(`UPDATE menus SET status = 'ACTIVE', path = '/master/alkes', label = 'Alat Kesehatan (KFA Alkes)' WHERE code = 'master.pharmacy.alkes'`);
    const G = { TERM_ADMIN: 1, APOTEKER: 1, ASISTEN_APOTEKER: 0, IPSRS: 1, AUDITOR: 0, TERM_CODER: 0, CLIN_REVIEWER: 0 };
    for (const [kode, w] of Object.entries(G)) await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, 'master.pharmacy.alkes', true, $2 FROM user_groups WHERE kode = $1
      ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, !!w]);
    console.log('[migrate] Master Alat Kesehatan diaktifkan.');
  }
  // v0.24.3: golongan profesi standar (mis. Dokter Spesialis) tersedia walau impor pegawai belum dijalankan; hak disalin dari golongan dasar
  for (const [kode, nama, desk, base] of STANDARD_GROUPS) {
    const r = await db.query(`INSERT INTO user_groups (kode, nama, deskripsi, permissions) VALUES ($1,$2,$3,'[]') ON CONFLICT (kode) DO NOTHING RETURNING id`, [kode, nama, desk]);
    if (r.rows[0]) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
        SELECT $1, p.menu_code, p.can_read, p.can_write FROM role_menu_permissions p JOIN user_groups g ON g.id = p.group_id WHERE g.kode = $2 ON CONFLICT DO NOTHING`, [r.rows[0].id, base]);
      console.log(`[migrate] Golongan ${nama} dibuat (hak dari ${base}).`);
    }
  }
  // v0.20: aktivasi menu Master Data Integration (Wilayah, MSI, Organisasi, Tenaga Kesehatan) — hak awal sekali
  const mdiActivate = (await db.query(`SELECT 1 FROM menus WHERE code = 'master.mdi.msi.wilayah' AND (status = 'PLANNED' OR NOT EXISTS (SELECT 1 FROM role_menu_permissions WHERE menu_code = 'master.mdi.msi.wilayah'))`)).rows.length > 0;
  if (mdiActivate) {
    for (const [code, path, label] of [['master.mdi.msi.wilayah', '/master/faskes?tab=wilayah', 'Wilayah (tab di MSI & Wilayah)'], ['master.mdi.msi', '/master/faskes', 'MSI & Wilayah'],
      ['master.mdi.organization', '/master/organisasi', 'Organisasi (SATUSEHAT)'], ['master.mdi.practitioner', '/master/nakes', 'Tenaga Kesehatan (Practitioner)']]) {
      await db.query(`UPDATE menus SET status = 'ACTIVE', path = $2, label = $3 WHERE code = $1`, [code, path, label]);
    }
    const G = { INTEG_DEV: [1, 1, 1, 1], TERM_ADMIN: [1, 1, 1, 0], REKAM_MEDIS: [0, 1, 0, 0], PENDAFTARAN: [0, 0, 0, 0], AUDITOR: [0, 0, 0, 0], MANAJEMEN: [0, 0, 0, 0] };
    const codes = ['master.mdi.msi.wilayah', 'master.mdi.msi', 'master.mdi.organization', 'master.mdi.practitioner'];
    for (const [kode, ws] of Object.entries(G)) for (const [i, m] of codes.entries()) {
      if (kode === 'PENDAFTARAN' && i > 1) continue;
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!ws[i]]);
    }
    console.log('[migrate] Master Wilayah, MSI, Organisasi, Tenaga Kesehatan diaktifkan.');
  }
  if (cwsNew) {
    for (const [code, path, label] of [
      ['svc.resep', '/farmasi', 'Farmasi (Verifikasi Resep)'], ['svc.clinical_pathway', '/clinical-pathway', 'Clinical Pathway'], ['master.pharmacy.obat', '/master/formularium', null]]) {
      await db.query(`UPDATE menus SET status = 'ACTIVE', path = $2, label = COALESCE($3, label) WHERE code = $1 AND status = 'PLANNED'`, [code, path, label]);
    }
    const W = (list, w = 1) => list.map(m => [m, w]);
    const CLIN = W(['svc.rekam_medis.worklist.cppt', 'svc.rekam_medis.worklist.order']);
    const PM = w => ['lab_pk', 'lab_pa', 'mikro', 'rad', 'endo', 'hd', 'kardio', 'lain'].map(k => [`svc.penunjang_medis.${k}`, w]);
    const LABW = [['svc.penunjang_medis.lab_pk', 1], ['svc.penunjang_medis.lab_pa', 1], ['svc.penunjang_medis.mikro', 1]];
    const G = {
      DOKTER: [...CLIN, ['svc.rekam_medis.worklist.discharge', 1], ['svc.clinical_pathway', 0], ...PM(0)],
      DOKTER_SP: [...CLIN, ['svc.rekam_medis.worklist.discharge', 1], ['svc.clinical_pathway', 1], ...PM(0), ['svc.penunjang_medis.endo', 1], ['svc.penunjang_medis.kardio', 1]],
      DOKTER_SP_LAB: [...CLIN, ...LABW, ['master.services.penunjang', 1]], DOKTER_SP_RAD: [...CLIN, ['svc.penunjang_medis.rad', 1], ['master.services.penunjang', 1]],
      PPDS: W(['svc.rekam_medis.worklist.cppt', 'svc.rekam_medis.worklist.order'], 1),
      PERAWAT: [...CLIN, ['svc.clinical_pathway', 0], ['svc.penunjang_medis.hd', 1], ['svc.penunjang_medis.endo', 1], ['svc.penunjang_medis.kardio', 1]], BIDAN: [...CLIN, ['svc.clinical_pathway', 0]],
      PERAWAT_BEDAH: CLIN, PERAWAT_ANESTESI: CLIN, AHLI_GIZI: W(['svc.rekam_medis.worklist.cppt']), FISIO: W(['svc.rekam_medis.worklist.cppt']),
      APOTEKER: [['svc.resep', 1], ['master.pharmacy.obat', 1], ['svc.rekam_medis.worklist.cppt', 1]], ASISTEN_APOTEKER: [['svc.resep', 1], ['master.pharmacy.obat', 0]],
      ANALIS: LABW, MIKROBIOLOGI: [['svc.penunjang_medis.mikro', 1]], TTD: [['svc.penunjang_medis.lab_pk', 1]],
      RADIOGRAFER: [['svc.penunjang_medis.rad', 1]], RADIOTERAPI: [['svc.penunjang_medis.rad', 1]], FISIKAWAN_MEDIS: [['svc.penunjang_medis.rad', 1]],
      REKAM_MEDIS: [['svc.clinical_pathway', 0]], MANAJEMEN: [['svc.clinical_pathway', 0]],
    };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Unified Clinical Workspace diaktifkan (EHR, order, penunjang, farmasi, clinical pathway) dengan hak awal per profesi.');
  }
  if (ctsActivate) {
    const G = { NURS_TERM: 1, NURS_REVIEWER: 0, NURS_APPROVER: 0, PERAWAT: 0, BIDAN: 0 };
    for (const [kode, w] of Object.entries(G)) await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, 'master.nursing.cts', true, $2 FROM user_groups WHERE kode = $1 ON CONFLICT DO NOTHING`, [kode, !!w]);
    console.log('[migrate] CTS Builder (Template Asuhan) diaktifkan.');
  }
  if (nursingNew) {
    // Perawat & bidan pelaksana: membaca terminologi & mapping yang telah terbit (sekali saat menu dibuat)
    for (const kode of ['PERAWAT', 'BIDAN']) for (const m of ['master.nursing.terms', 'master.nursing.mapping']) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, false FROM user_groups WHERE kode = $1 ON CONFLICT DO NOTHING`, [kode, m]);
    }
  }
  const allPages = (await db.query(`SELECT code FROM menus WHERE kind = 'PAGE'`)).rows.map(r => r.code);
  const expand = pat => (pat.endsWith('*') ? allPages.filter(c => c.startsWith(pat.slice(0, -1))) : allPages.filter(c => c === pat));
  const grant = (gid, code, rw) => db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) VALUES ($1,$2,true,$3)
    ON CONFLICT (group_id, menu_code) DO UPDATE SET can_read = true, can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [gid, code, rw]);

  /* Hak awal sekali-jalan yang tahan migrasi gagal di tengah (T03/T04).
     Dulu hak awal hanya diberikan bila menunya "baru" pada run itu; bila run gagal setelah menu dibuat,
     run berikutnya menganggap menu lama dan hak tidak pernah diberikan. Kini: penanda di app_migration_marks
     ditulis SETELAH hak diberikan. Tanpa penanda → hak diberikan bila menu baru ATAU belum ada satu baris hak
     pun untuk prefix menu tsb (DB yang sudah berjalan & sudah diatur admin cukup diberi penanda saja). */
  const seedPending = async (key, isNew, prefix) => {
    if ((await db.query('SELECT 1 FROM app_migration_marks WHERE key = $1', [key])).rowCount) return false;
    if (isNew) return true;
    const used = await db.query('SELECT 1 FROM role_menu_permissions WHERE menu_code = $1 OR menu_code LIKE $2 LIMIT 1', [prefix, `${prefix}.%`]);
    if (!used.rowCount) return true;
    await db.query('INSERT INTO app_migration_marks (key) VALUES ($1) ON CONFLICT DO NOTHING', [key]);
    return false;
  };
  const seedDone = key => db.query('INSERT INTO app_migration_marks (key) VALUES ($1) ON CONFLICT DO NOTHING', [key]);

  // Migrasi sekali: hak lama (JSON permissions per golongan) -> matriks menu.
  // T04: dulu syaratnya "matriks masih kosong", padahal blok lain (bed, CWS, EWS…) sudah mengisi matriks lebih dulu
  // sehingga di instalasi baru Pendaftaran & Worklist tidak pernah diberikan. Kini dicek per menu inti; hanya menambah
  // baris yang belum ada (tidak menimpa pengaturan admin).
  const legacyPending = !(await db.query(`SELECT 1 FROM app_migration_marks WHERE key = 'perm.legacy-baseline'`)).rowCount
    && !(await db.query(`SELECT 1 FROM role_menu_permissions WHERE menu_code IN ('svc.pendaftaran.loket', 'svc.rekam_medis.layanan') LIMIT 1`)).rowCount
    && !(await db.query(`SELECT 1 FROM role_menu_permissions WHERE menu_code LIKE 'svc.pendaftaran.%' LIMIT 1`)).rowCount;
  if (legacyPending) {
    const groups = (await db.query('SELECT id, kode, permissions FROM user_groups WHERE NOT is_system')).rows;
    // Golongan profesi standar (mis. Dokter Spesialis) dibuat dengan permissions '[]' → ikut hak dasar golongan induknya
    const permOf = Object.fromEntries(groups.map(g => [g.kode, g.permissions || []]));
    const baseOf = Object.fromEntries(STANDARD_GROUPS.map(([k, , , b]) => [k, b]));
    let n = 0;
    for (const g of groups) for (const p of (g.permissions?.length ? g.permissions : permOf[baseOf[g.kode]] || [])) for (const code of LEGACY[p] || []) {
      const r = await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT $1, $2, true, true
        WHERE EXISTS (SELECT 1 FROM menus WHERE code = $2) ON CONFLICT (group_id, menu_code) DO NOTHING`, [g.id, code]);
      n += r.rowCount;
    }
    console.log(`[migrate] Hak akses dasar (Pendaftaran, Worklist, penunjang) dari ${groups.length} golongan: ${n} hak ditambahkan.`);
  }
  await seedDone('perm.legacy-baseline');
  // Role tata kelola CTS — hak awal hanya diberikan saat golongan baru dibuat
  for (const [kode, nama, desk, perms] of CTS_ROLES) {
    const r = await db.query(`INSERT INTO user_groups (kode, nama, deskripsi, permissions) VALUES ($1,$2,$3,'[]')
      ON CONFLICT (kode) DO NOTHING RETURNING id`, [kode, nama, desk]);
    if (r.rows[0]) for (const [pat, rw] of perms) for (const code of expand(pat)) await grant(r.rows[0].id, code, rw === 'RW');
  }  // v0.79: hak awal PPI sekali saat menu dibuat — PPA di ruangan mengisi monitoring/bundle di EHR (tab Pengkajian PPI)
  if (ppiNew) {
    for (const kode of ['PERAWAT', 'PERAWAT_BEDAH', 'PERAWAT_ANESTESI', 'BIDAN', 'DOKTER', 'DOKTER_SP']) for (const [m, w] of [['svc.ppi.patients.monitor', true]]) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, w]);
    }
    for (const [m, w] of [['svc.ppi.dashboard', false], ['svc.ppi.report', false]]) await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
      SELECT id, $1, true, $2 FROM user_groups WHERE kode = 'MANAJEMEN' ON CONFLICT (group_id, menu_code) DO NOTHING`, [m, w]);
  }
  // v0.81: hak awal Pemulangan sekali saat menu dibuat — PPA ruangan menyusun discharge planning di EHR; DPJP mengesahkan resume pulang
  if (dpsNew) {
    const G = [[['PERAWAT', 'BIDAN', 'PERAWAT_BEDAH', 'AHLI_GIZI', 'FISIO', 'TERAPI_OKUPASI', 'TERAPI_WICARA', 'APOTEKER', 'ASISTEN_APOTEKER', 'PSIKOLOG', 'MPP', 'KARU'], [['svc.pulang.dashboard.plan', true]]],
      [['DOKTER', 'DOKTER_SP', 'PPDS'], [['svc.pulang.dashboard.plan', true], ['svc.pulang.dashboard.summary', true]]],
      [['MPP', 'KARU', 'MANAJEMEN', 'REKAM_MEDIS', 'PERAWAT', 'BIDAN', 'DOKTER', 'DOKTER_SP'], [['svc.pulang.dashboard', false]]], [['REKAM_MEDIS'], [['svc.pulang.dashboard.summary', false]]]];
    for (const [groups, perms] of G) for (const kode of groups) for (const [m, w] of perms) await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
      SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1 ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, w]);
  }
  // v0.53: hak awal MPP sekali saat menu dibuat (admin bebas mengubah sesudahnya)
  if (mppNew) {
    const G = {
      DOKTER: [['svc.mpp.census', 0], ['svc.mpp.tasks', 1]], DOKTER_SP: [['svc.mpp.census', 0], ['svc.mpp.tasks', 1]],
      PERAWAT: [['svc.mpp.census', 0], ['svc.mpp.tasks', 1]], BIDAN: [['svc.mpp.census', 0], ['svc.mpp.tasks', 1]],
      APOTEKER: [['svc.mpp.tasks', 1]], ANALIS: [['svc.mpp.tasks', 1]], RADIOGRAFER: [['svc.mpp.tasks', 1]], PENDAFTARAN: [['svc.mpp.tasks', 1]],
      REKAM_MEDIS: [['svc.mpp.census', 0], ['svc.mpp.census.claim', 1], ['svc.mpp.tasks', 1], ['svc.mpp.report', 0]],
      VERIFIKATOR: [['svc.mpp.census', 0], ['svc.mpp.census.claim', 1], ['svc.mpp.tasks', 1], ['svc.mpp.report', 0]],
      MANAJEMEN: [['svc.mpp.dashboard', 0], ['svc.mpp.report', 0]],
    };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu MPP (Manajemen Pelayanan Pasien) diaktifkan.');
  }
  if (sakNew) { // v0.63: hak awal Evaluasi SAK sekali saat menu dibuat (lingkup unit tetap dibatasi di server)
    const G = { MPP: [['svc.mpp.sak', 0]], MANAJEMEN: [['svc.mpp.sak', 0]], AUDITOR: [['svc.mpp.sak', 0]], PERAWAT: [['svc.mpp.sak', 0]], BIDAN: [['svc.mpp.sak', 0]],
      NURS_APPROVER: [['svc.mpp.sak', 0], ['svc.mpp.sak.approve', 1], ['svc.mpp.sak.rtl', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Evaluasi SAK diaktifkan.');
  }
  if (ewsNew) { // v0.54: hak awal UVS-EWS sekali saat menu dibuat
    const G = { DOKTER: [['svc.ews.monitor', 1]], DOKTER_SP: [['svc.ews.monitor', 1]], PPDS: [['svc.ews.monitor', 1]], PERAWAT: [['svc.ews.monitor', 1]], BIDAN: [['svc.ews.monitor', 1]],
      MANAJEMEN: [['svc.ews.monitor', 0], ['svc.ews.analytics', 0]], MPP: [['svc.ews.monitor', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu UVS-EWS diaktifkan.');
  }

  if (await seedPending('perm.seed.dcms', dcmsNew, 'svc.consent.dashboard')) { // v0.57: hak awal DCMS sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const SIGN = [['svc.consent.dashboard', 0], ['svc.consent.dashboard.sign', 1]];
    const DOC = [...SIGN, ['svc.consent.dashboard.special', 1], ['svc.consent.dashboard.emergency', 1]];
    const G = { DOKTER: DOC, DOKTER_SP: DOC, PPDS: [...SIGN, ['svc.consent.dashboard.special', 1]], PERAWAT: SIGN, BIDAN: SIGN, PERAWAT_BEDAH: SIGN, PERAWAT_ANESTESI: SIGN,
      PENDAFTARAN: SIGN, ADMINISTRASI: SIGN, MPP: [['svc.consent.dashboard', 0]],
      REKAM_MEDIS: [['svc.consent.dashboard', 0], ['svc.consent.dashboard.sign', 1], ['svc.consent.review', 1], ['svc.consent.template', 1], ['svc.consent.dashboard.revoke', 1]],
      MANAJEMEN: [['svc.consent.dashboard', 0], ['svc.consent.review', 1]], AUDITOR: [['svc.consent.dashboard', 0], ['svc.consent.review', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu DCMS (Persetujuan Pasien) diaktifkan.');
  }
  await seedDone('perm.seed.dcms');
  if (await seedPending('perm.seed.hdm', hdmNew, 'svc.consent.docs')) { // v0.64: hak awal Dokumen & Surat (HDM) sekali saat menu dibuat — mengikuti pemilik hak Dashboard Persetujuan
    await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT group_id, 'svc.consent.docs', true, false FROM role_menu_permissions
      WHERE menu_code = 'svc.consent.dashboard' AND can_read ON CONFLICT (group_id, menu_code) DO NOTHING`);
    const CR = [['svc.consent.docs', 1], ['svc.consent.docs.create', 1]];
    const G = { DOKTER: [...CR, ['svc.consent.docs.sign', 1]], DOKTER_SP: [...CR, ['svc.consent.docs.sign', 1]], PPDS: CR, PERAWAT: CR, BIDAN: [...CR, ['svc.consent.docs.sign', 1]],
      PENDAFTARAN: [...CR, ['svc.consent.docs.sign', 1]], ADMINISTRASI: [...CR, ['svc.consent.docs.sign', 1]],
      REKAM_MEDIS: [...CR, ['svc.consent.docs.sign', 1], ['svc.consent.docs.revoke', 1]], MANAJEMEN: [['svc.consent.docs', 0]], AUDITOR: [['svc.consent.docs', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    // label grup lama (bila belum diubah admin) → mencakup dokumen & surat
    await db.query(`UPDATE menus SET label = 'Dokumen & Persetujuan Pasien' WHERE code = 'svc.consent' AND label = 'Persetujuan Pasien'`).catch(() => {});
    console.log('[migrate] Menu Dokumen & Surat (HDM) diaktifkan.');
  }
  await seedDone('perm.seed.hdm');
  if (await seedPending('perm.seed.orms', ormsNew, 'svc.ibs')) { // v0.65: hak awal ORMS sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const REQ = [['svc.ibs.jadwal', 0], ['svc.ibs.jadwal.request', 1]];
    const PERI = [['svc.ibs.jadwal', 0], ['svc.ibs.jadwal.periop', 1]];
    const G = { DOKTER: [...REQ, ['svc.ibs.jadwal.periop', 1]], DOKTER_SP: [...REQ, ['svc.ibs.jadwal.periop', 1]], PPDS: REQ, PERAWAT: [['svc.ibs.jadwal', 0], ['svc.ibs.jadwal.request', 1]],
      PERAWAT_BEDAH: [...PERI, ['svc.ibs.jadwal.manage', 1], ['svc.ibs.jadwal.request', 1]], PERAWAT_ANESTESI: PERI, BIDAN: [['svc.ibs.jadwal', 0]],
      KARU: [['svc.ibs.jadwal', 0], ['svc.ibs.jadwal.manage', 1], ['svc.ibs.jadwal.override', 1], ['svc.ibs.jadwal.room', 1]],
      MANAJEMEN: [['svc.ibs.jadwal', 0]], AUDITOR: [['svc.ibs.jadwal', 0]], MPP: [['svc.ibs.jadwal', 0]], REKAM_MEDIS: [['svc.ibs.jadwal', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Instalasi Bedah Sentral (ORMS) diaktifkan.');
  }
  await seedDone('perm.seed.orms');
  if (await seedPending('perm.seed.bank-darah-gizi', bgNew, 'svc.penunjang_medis.gizi')) { // v0.58: hak awal Bank Darah & Instalasi Gizi sekali saat menu dibuat (selanjutnya diatur admin)
    const G = { TTD: [['svc.penunjang_medis.darah', 1]], ANALIS: [['svc.penunjang_medis.darah', 1]], DOKTER_SP_LAB: [['svc.penunjang_medis.darah', 1]],
      AHLI_GIZI: [['svc.penunjang_medis.gizi', 1]], MANAJEMEN: [['svc.penunjang_medis.darah', 0], ['svc.penunjang_medis.gizi', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Bank Darah & Instalasi Gizi diaktifkan.');
  }
  await seedDone('perm.seed.bank-darah-gizi');
  if (await seedPending('perm.seed.icu', icuNew, 'svc.icu')) { // v0.91.0: hak awal Observasi Intensif sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const CHART = [['svc.icu.monitor', 0], ['svc.icu.monitor.chart', 1]];
    const G = { PERAWAT: CHART, BIDAN: CHART, PERAWAT_ANESTESI: CHART, PPDS: CHART, DOKTER: [...CHART, ['svc.icu.monitor.validate', 1]], DOKTER_SP: [...CHART, ['svc.icu.monitor.validate', 1]],
      KARU: [['svc.icu.monitor', 0]], MANAJEMEN: [['svc.icu.monitor', 0], ['svc.icu.claim', 0]], REKAM_MEDIS: [['svc.icu.monitor', 0], ['svc.icu.claim', 0]],
      VERIFIKATOR: [['svc.icu.claim', 0]], MPP: [['svc.icu.monitor', 0], ['svc.icu.claim', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Pelayanan Intensif diaktifkan.');
  }
  await seedDone('perm.seed.icu');
  if (await seedPending('perm.seed.kematian', kemNew, 'svc.kematian')) { // v0.103.0: hak awal Sertifikat Kematian sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const DR = [['svc.kematian.daftar', 1], ['svc.kematian.daftar.issue', 1]];
    const G = { DOKTER: DR, DOKTER_SP: DR, PPDS: [['svc.kematian.daftar', 1]], KARU: [['svc.kematian.daftar', 0]],
      REKAM_MEDIS: [['svc.kematian.daftar', 1], ['svc.kematian.daftar.coder', 1], ['svc.kematian.daftar.rules', 0]], MANAJEMEN: [['svc.kematian.daftar', 0]], AUDITOR: [['svc.kematian.daftar', 0], ['svc.kematian.daftar.rules', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Sertifikat Kematian diaktifkan.');
  }
  await seedDone('perm.seed.kematian');
  if (await seedPending('perm.seed.bil', bilNew, 'svc.kasir.biaya')) { // v0.105.0: hak awal Biaya Pasien sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const SEE = [['svc.rekam_medis.worklist.cost', 0]];
    const G = { KASIR: [['svc.kasir.biaya', 1]], REKAM_MEDIS: [['svc.kasir.biaya', 0], ['svc.mpp.cost', 0]], VERIFIKATOR: [['svc.kasir.biaya', 0], ['svc.mpp.cost', 0]], MPP: [['svc.mpp.cost', 0], ...SEE],
      MANAJEMEN: [['svc.mpp.cost', 0]], DOKTER: SEE, DOKTER_SP: SEE, PPDS: SEE, PERAWAT: SEE, PERAWAT_BEDAH: SEE, PERAWAT_ANESTESI: SEE, BIDAN: SEE, KARU: SEE, PENDAFTARAN: SEE };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Biaya Pasien (Kasir / Billing) diaktifkan.');
  }
  await seedDone('perm.seed.bil');
  if (await seedPending('perm.seed.inv', invNew, 'svc.resep.stok')) { // v0.106.0: hak awal SIM-Farmasi sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const ALL = ['svc.resep.stok', 'svc.resep.gudang', 'svc.resep.pengadaan', 'svc.resep.pengadaan.approve', 'svc.resep.kft', 'svc.resep.kft.propose', 'svc.resep.kft.decide', 'svc.resep.mutu', 'svc.resep.config'];
    const G = { APOTEKER: [['svc.resep.stok', 1], ['svc.resep.gudang', 1], ['svc.resep.pengadaan', 1], ['svc.resep.kft', 1], ['svc.resep.mutu', 1]],
      ASISTEN_APOTEKER: [['svc.resep.stok', 1], ['svc.resep.gudang', 1], ['svc.resep.pengadaan', 0], ['svc.resep.kft', 0], ['svc.resep.mutu', 0]],
      DOKTER: [['svc.resep.kft', 0], ['svc.resep.kft.propose', 1]], DOKTER_SP: [['svc.resep.kft', 0], ['svc.resep.kft.propose', 1]],
      MANAJEMEN: ALL.filter(m => !/config|decide|approve|propose/.test(m)).map(m => [m, 0]) };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    // Keputusan KFT, persetujuan PR/PO, dan pengaturan sengaja tidak diberikan otomatis: admin menunjuk Ketua KFT / Kepala Instalasi Farmasi lewat Hak Akses.
    console.log('[migrate] SIM-Farmasi (Persediaan, Gudang, Pengadaan, Formularium, Mutu) diaktifkan.');
  }
  await seedDone('perm.seed.inv');
  if (await seedPending('perm.seed.bcma', bcmaNew, 'svc.resep.bcma')) { // v0.107.0: hak awal BCMA sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const G = { PERAWAT: 1, PERAWAT_BEDAH: 1, PERAWAT_ANESTESI: 1, BIDAN: 1, KARU: 1, APOTEKER: 0, MANAJEMEN: 0 };
    for (const [kode, w] of Object.entries(G)) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, 'svc.resep.bcma', true, $2 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, !!w]);
    }
    console.log('[migrate] BCMA (pindai di sisi tempat tidur) diaktifkan.');
  }
  await seedDone('perm.seed.bcma');
  if (await seedPending('perm.seed.rpt', rptNew, 'svc.laporan.rm')) { // v0.92.0: hak awal Laporan & Statistik sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const PPA_R = [['svc.laporan.ppa', 0]];
    const G = { REKAM_MEDIS: [['svc.laporan.rm', 1], ['svc.laporan.lock', 1], ['svc.laporan.ppa', 0], ['svc.laporan.mgmt', 0]],
      MANAJEMEN: [['svc.laporan.mgmt', 1], ['svc.laporan.rm', 0], ['svc.laporan.ppa', 0]], KARU: [['svc.laporan.ppa', 1]],
      DOKTER: PPA_R, DOKTER_SP: PPA_R, PERAWAT: PPA_R, BIDAN: PPA_R, APOTEKER: PPA_R, MPP: [['svc.laporan.ppa', 0], ['svc.laporan.mgmt', 0]],
      KOMITE_PPI: [['svc.laporan.mgmt', 0]], IPCN: [['svc.laporan.mgmt', 0]], AUDITOR: [['svc.laporan.rm', 0], ['svc.laporan.mgmt', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu Laporan & Statistik diaktifkan.');
  }
  await seedDone('perm.seed.rpt');
  if (await seedPending('perm.seed.ris', risNew, 'svc.penunjang_medis.rad.master')) { // v0.93.0: hak awal RIS Radiologi sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const G = { DOKTER_SP_RAD: [['svc.penunjang_medis.rad.master', 1], ['svc.penunjang_medis.rad.override', 1]], RADIOGRAFER: [['svc.penunjang_medis.rad.master', 0]],
      MANAJEMEN: [['svc.penunjang_medis.rad.master', 0]], AUDITOR: [['svc.penunjang_medis.rad.master', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    console.log('[migrate] Menu RIS Radiologi (master & override) diaktifkan.');
  }
  await seedDone('perm.seed.ris');
  if (await seedPending('perm.seed.tres', tresNew, 'svc.resep.telaah')) { // v0.86: hak awal TRES farmasi sekali saat menu dibuat (selanjutnya diatur admin lewat Hak Akses)
    const G = { APOTEKER: [['svc.resep.telaah', 1], ['svc.resep.racik', 1], ['svc.resep.etiket', 1], ['svc.resep.serah', 1]],
      ASISTEN_APOTEKER: [['svc.resep.telaah', 0], ['svc.resep.racik', 1], ['svc.resep.etiket', 1], ['svc.resep.serah', 0]] };
    for (const [kode, list] of Object.entries(G)) for (const [m, w] of list) {
      await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write) SELECT id, $2, true, $3 FROM user_groups WHERE kode = $1
        ON CONFLICT (group_id, menu_code) DO UPDATE SET can_write = role_menu_permissions.can_write OR EXCLUDED.can_write`, [kode, m, !!w]);
    }
    // Golongan lain yang sudah dapat membuka Farmasi: lihat semua tahap. Hak ubah hanya diwariskan ke golongan farmasi buatan admin
    // (kode memuat APOTEK/FARMASI/TTK) — dokter/perawat tidak ikut memvalidasi atau menyerahkan obat; admin dapat mengatur lewat Hak Akses.
    await db.query(`INSERT INTO role_menu_permissions (group_id, menu_code, can_read, can_write)
      SELECT r.group_id, m.code, true, r.can_write AND (g.kode ~* '(APOTEK|FARMASI|TTK)') FROM role_menu_permissions r JOIN user_groups g ON g.id = r.group_id
      CROSS JOIN (VALUES ('svc.resep.telaah'),('svc.resep.racik'),('svc.resep.etiket'),('svc.resep.serah')) m(code)
      WHERE r.menu_code = 'svc.resep' AND r.can_read ON CONFLICT DO NOTHING`);
    console.log('[migrate] Tahap TRES farmasi (Telaah, Racik, Etiket, Serah) diaktifkan.');
  }
  await seedDone('perm.seed.tres');
  for (const [name, desc, scope, action, conditions, active] of POLICIES) {
    await db.query(`INSERT INTO access_policies (name, description, menu_scope, action, conditions, is_active)
      VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (name) DO NOTHING`, [name, desc, scope, action, JSON.stringify(conditions), active]);
  }
  /* ---- CTS: sistem terminologi & aktivasi menu ---- */
  for (const [code, name, uri, uriStatus, publisher, lic, domain, menu, desc] of CTS_SYSTEMS) {
    await db.query(`INSERT INTO cts_systems (code, name, canonical_uri, uri_status, publisher, license_ref, domain, menu_code, description, sort_order)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (code) DO NOTHING`, [code, name, uri, uriStatus, publisher, lic, domain, menu, desc, CTS_SYSTEMS.findIndex(x => x[0] === code)]);
  }
  // Menu CTS yang kini sudah dibangun: ubah dari Rencana menjadi Aktif (hanya bila belum diubah admin)
  for (const [code, path] of CTS_PATHS) {
    await db.query(`UPDATE menus SET status = 'ACTIVE', path = $2 WHERE code = $1 AND status = 'PLANNED' AND path IS NULL`, [code, path]);
  }
  // Kategori flag bawaan (daftar kode TIDAK diisi otomatis — ditetapkan tim Rekam Medis/Komite Medik)
  for (const [code, label, desc, color, ord] of [
    ['KRONIS', 'Diagnosa Kronis', 'Penyakit kronis (mis. untuk program rujuk balik/PRB, pemantauan jangka panjang).', 'warn', 10],
    ['KHUSUS', 'Diagnosa Penyakit Khusus', 'Penyakit yang memerlukan penanganan/pelaporan khusus sesuai ketentuan RS/nasional.', 'bad', 20],
  ]) await db.query(`INSERT INTO cts_flag_types (code, label, description, color, sort_order) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (code) DO NOTHING`, [code, label, desc, color, ord]);

  /* ---- Bantuan: catatan rilis & sinkronisasi konten bawaan per versi ---- */
  const hadReleases = (await db.query('SELECT count(*)::int AS n FROM app_releases')).rows[0].n > 0;
  let newCurrent = null;
  for (const [version, date, title, notes] of RELEASES) {
    const r = await db.query(`INSERT INTO app_releases (version, released_at, title, notes) VALUES ($1,$2,$3,$4)
      ON CONFLICT (version) DO UPDATE SET title = EXCLUDED.title, notes = EXCLUDED.notes RETURNING (xmax = 0) AS inserted`, [version, date, title, notes]);
    if (r.rows[0]?.inserted && version === APP_VERSION) newCurrent = { version, title };
  }
  // Notifikasi lonceng (dan notifikasi perangkat bila diizinkan) untuk semua user aktif, sekali per versi baru
  if (newCurrent && hadReleases) {
    const n = await db.query(`INSERT INTO notifications (user_id, level, title, message) SELECT id, 'info', $1, $2 FROM users, (SELECT set_config('rt.quiet', 'on', true)) _quiet WHERE active`,
      [`Aplikasi diperbarui ke v${newCurrent.version}`, `${newCurrent.title}. Muat ulang/perbarui aplikasi untuk menggunakan versi terbaru; ringkasan perubahan ada di Bantuan › Catatan Rilis.`]);
    console.log(`[migrate] Notifikasi pembaruan v${newCurrent.version} dikirim ke ${n.rowCount} user.`);
  }
  const vnum = v => String(v).split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);
  let artOrder = 0, changed = 0;
  for (const [slug, kind, category, title, menu, since, updated, body] of ARTICLES) {
    artOrder += 10;
    const cur = (await db.query('SELECT * FROM help_articles WHERE slug = $1', [slug])).rows[0];
    if (!cur) {
      const r = await db.query(`INSERT INTO help_articles (slug, kind, category, title, body, menu_code, since_version, updated_version, sort_order, is_builtin)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,true) RETURNING id`, [slug, kind, category, title, body, menu, since, updated, artOrder]);
      await db.query(`INSERT INTO help_article_revisions (article_id, version, title, body, note) VALUES ($1,$2,$3,$4,'Konten bawaan')`, [r.rows[0].id, updated, title, body]);
      changed++;
    } else if (cur.is_builtin && !cur.edited_by && vnum(updated) > vnum(cur.updated_version)) {
      await db.query(`UPDATE help_articles SET title=$2, body=$3, category=$4, menu_code=$5, updated_version=$6, updated_at=now() WHERE id=$1`,
        [cur.id, title, body, category, menu, updated]);
      await db.query(`INSERT INTO help_article_revisions (article_id, version, title, body, note) VALUES ($1,$2,$3,$4,'Pembaruan konten bawaan')`, [cur.id, updated, title, body]);
      changed++;
    }
  }
  if (changed) console.log(`[migrate] Konten bantuan: ${changed} artikel ditambah/diperbarui (aplikasi v${APP_VERSION}).`);
  // v0.44: sinyal real-time (SSE) & antrean Web Push — trigger dipasang setelah semua tabel ada
  await applyRealtime(db);
  console.log('[migrate] Selesai.');
} finally {
  await db.end();
}
