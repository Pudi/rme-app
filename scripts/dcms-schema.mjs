/* Digital Consent Management System (DCMS) — Blueprint Final IC & GC RSUD R.T. Notopuro v1.0 (7-12-2026).
   Empat domain terpisah: GENERAL • INFORM • PRIVACY • SPECIAL. Satu registry terpusat terikat reg.patient & reg.encounter.
   Semua DDL additive & idempoten. Jejak (consent_event) append-only: UPDATE/DELETE ditolak trigger.
   Status disimpan per dimensi (decision/delivery/authentication/signature/verification/lifecycle) — bukan satu kolom tunggal (bab 9). */

export const DCMS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS dcms;

CREATE TABLE IF NOT EXISTS dcms.consent_template (
  template_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_code varchar(80) NOT NULL UNIQUE,
  domain varchar(20) NOT NULL CHECK (domain IN ('GENERAL','INFORM','PRIVACY','SPECIAL')),
  template_name text NOT NULL, description text,
  owner_unit varchar(80),
  service_scope text[] NOT NULL DEFAULT '{ALL}',            -- ALL | RJ | RI | IGD
  validity varchar(12) NOT NULL DEFAULT 'EPISODE' CHECK (validity IN ('EPISODE','HOURS','PATIENT')),
  validity_hours integer,
  requires_witness boolean NOT NULL DEFAULT false,
  explainer_kind varchar(12) NOT NULL DEFAULT 'ANY' CHECK (explainer_kind IN ('ANY','CLINICAL','DOCTOR')),
  active boolean NOT NULL DEFAULT false,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS dcms.consent_template_version (
  template_version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  template_id uuid NOT NULL REFERENCES dcms.consent_template(template_id),
  version_no integer NOT NULL,
  content jsonb NOT NULL,
  content_hash char(64) NOT NULL,
  approval_status varchar(20) NOT NULL DEFAULT 'DRAFT' CHECK (approval_status IN ('DRAFT','REVIEW','APPROVED','RETIRED')),
  effective_from timestamptz, effective_to timestamptz,
  note text,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  UNIQUE (template_id, version_no));

CREATE TABLE IF NOT EXISTS dcms.consent_record (
  consent_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_number varchar(30) NOT NULL UNIQUE,
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id),
  domain varchar(20) NOT NULL CHECK (domain IN ('GENERAL','INFORM','PRIVACY','SPECIAL')),
  purpose_code varchar(80) NOT NULL,
  template_version_id uuid NOT NULL REFERENCES dcms.consent_template_version(template_version_id),
  procedure_code varchar(100), procedure_label text,
  form_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  decision_status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (decision_status IN ('PENDING','ACCEPTED','REJECTED','PARTIAL','DEFERRED','WITHDRAWN','NOT_APPLICABLE')),
  delivery_status varchar(24) NOT NULL DEFAULT 'NOT_DELIVERED' CHECK (delivery_status IN ('NOT_DELIVERED','DELIVERED','ACKNOWLEDGED','NEEDS_CLARIFICATION','DECLINED_TO_ACKNOWLEDGE')),
  authentication_status varchar(32) NOT NULL DEFAULT 'PENDING' CHECK (authentication_status IN ('NOT_REQUIRED','PENDING','VERIFIED','FAILED','EXPIRED','BYPASSED_WITH_AUTHORITY')),
  signature_status varchar(24) NOT NULL DEFAULT 'NOT_SIGNED' CHECK (signature_status IN ('NOT_SIGNED','PENDING','SIGNED','INVALID','REVOKED')),
  verification_status varchar(24) NOT NULL DEFAULT 'PENDING' CHECK (verification_status IN ('PENDING','VALID','INVALID','EXPIRED','SUPERSEDED')),
  lifecycle_status varchar(24) NOT NULL DEFAULT 'DRAFT' CHECK (lifecycle_status IN ('DRAFT','ACTIVE','WITHDRAWN','REVOKED','EXPIRED','SUPERSEDED','ARCHIVED')),
  valid_from timestamptz, valid_until timestamptz,
  supersedes_consent_id uuid REFERENCES dcms.consent_record(consent_id),
  superseded_by uuid REFERENCES dcms.consent_record(consent_id),
  document_hash char(64),
  downtime_origin boolean NOT NULL DEFAULT false,
  idempotency_key varchar(100) UNIQUE,
  end_reason text, ended_by integer REFERENCES users(id) ON DELETE SET NULL, ended_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), finalized_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_consent_patient_encounter ON dcms.consent_record (patient_id, encounter_id, domain);
CREATE INDEX IF NOT EXISTS ix_consent_gate ON dcms.consent_record (patient_id, encounter_id, purpose_code, verification_status, lifecycle_status);
CREATE INDEX IF NOT EXISTS ix_consent_created ON dcms.consent_record (created_at DESC);
CREATE SEQUENCE IF NOT EXISTS dcms.consent_seq;

CREATE TABLE IF NOT EXISTS dcms.consent_scope (
  scope_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  scope_type varchar(32) NOT NULL,   -- SERVICE_ORDER | SERVICE_CODE | SERVICE_CATEGORY | PROCEDURE | PURPOSE
  scope_code varchar(100), recipient_ref varchar(100), channel varchar(32), purpose_detail text,
  valid_from timestamptz, valid_until timestamptz);
CREATE INDEX IF NOT EXISTS ix_consent_scope ON dcms.consent_scope (consent_id);

/* Pihak: pasien, wakil sah, pemberi penjelasan, saksi, penerjemah. Identitas wakil diminimalkan (jenis dokumen + 4 digit akhir). */
CREATE TABLE IF NOT EXISTS dcms.consent_participant (
  participant_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  participant_type varchar(24) NOT NULL CHECK (participant_type IN ('PATIENT','REPRESENTATIVE','EXPLAINER','WITNESS','INTERPRETER')),
  identity_ref varchar(64) NOT NULL, display_name text NOT NULL,
  relationship_code varchar(40), authority_basis text, id_doc text,
  capacity_note text,
  authority_verified boolean NOT NULL DEFAULT false,
  verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz,
  is_signer boolean NOT NULL DEFAULT false,
  signature_image text, signature_hash char(64), signed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_consent_part ON dcms.consent_participant (consent_id);

CREATE TABLE IF NOT EXISTS dcms.consent_explanation (
  explanation_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  explainer_id integer NOT NULL REFERENCES users(id), profession_code varchar(60),
  explained_at timestamptz NOT NULL DEFAULT now(),
  language_code varchar(12) NOT NULL DEFAULT 'id-ID', media varchar(30), interpreter text,
  explanation_items jsonb NOT NULL DEFAULT '{}'::jsonb,
  questions text,
  teach_back_status varchar(24) CHECK (teach_back_status IN ('CONFIRMED','NEEDS_CLARIFICATION','NOT_POSSIBLE','NOT_REQUIRED')),
  notes text);
CREATE INDEX IF NOT EXISTS ix_consent_expl ON dcms.consent_explanation (consent_id);

CREATE TABLE IF NOT EXISTS dcms.consent_decision (
  decision_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  decision varchar(32) NOT NULL, decided_by varchar(64) NOT NULL, decided_by_name text,
  explicit_intent boolean NOT NULL DEFAULT false, reason text, channel varchar(20) NOT NULL DEFAULT 'STAFF_DEVICE',
  choices jsonb, recorded_by integer REFERENCES users(id) ON DELETE SET NULL,
  decided_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_consent_dec ON dcms.consent_decision (consent_id, decided_at DESC);

/* Autentikasi: hanya metode, hasil & referensi — tidak menyimpan OTP/PIN plaintext atau biometrik mentah (bab 16.1) */
CREATE TABLE IF NOT EXISTS dcms.consent_auth_event (
  auth_event_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  method varchar(24) NOT NULL CHECK (method IN ('PSRE','OTP','PIN','BIOMETRIC','STAFF_ASSISTED')),
  provider_code varchar(80), challenge_ref varchar(160),
  result varchar(20) NOT NULL CHECK (result IN ('SUCCESS','FAILED','EXPIRED')),
  device_ref varchar(160), detail text, actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_consent_auth ON dcms.consent_auth_event (consent_id, occurred_at DESC);

CREATE TABLE IF NOT EXISTS dcms.consent_signature (
  signature_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  participant_id uuid REFERENCES dcms.consent_participant(participant_id),
  signer_identity_ref varchar(64) NOT NULL,
  signature_method varchar(32) NOT NULL CHECK (signature_method IN ('PSRE_CERTIFIED','ELECTRONIC_ALTERNATIVE','WET_INK_SCANNED')),
  document_hash char(64) NOT NULL, signed_at timestamptz NOT NULL DEFAULT now(),
  validation_result varchar(20) NOT NULL CHECK (validation_result IN ('PENDING','VALID','INVALID')),
  provider_transaction_ref varchar(160));
CREATE INDEX IF NOT EXISTS ix_consent_sig ON dcms.consent_signature (consent_id);

/* Dokumen final: snapshot kanonik (JSON) + hash SHA-256; versi baru = baris baru (tidak menimpa) */
CREATE TABLE IF NOT EXISTS dcms.consent_document (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  document_version integer NOT NULL, storage_uri text NOT NULL, mime_type varchar(100) NOT NULL,
  content jsonb, scan_image text,
  document_hash char(64) NOT NULL, retention_class varchar(40) NOT NULL DEFAULT 'REKAM_MEDIS',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (consent_id, document_version));

CREATE TABLE IF NOT EXISTS dcms.privacy_preference (
  preference_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  purpose_code varchar(80) NOT NULL, channel varchar(32), recipient_ref varchar(160),
  choice varchar(16) NOT NULL CHECK (choice IN ('OPT_IN','OPT_OUT','NOT_APPLICABLE','ACKNOWLEDGED')),
  legal_basis varchar(40) NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(), effective_until timestamptz);
CREATE INDEX IF NOT EXISTS ix_privacy_patient ON dcms.privacy_preference (patient_id, purpose_code, effective_from DESC);

CREATE TABLE IF NOT EXISTS dcms.consent_event (
  event_id bigserial PRIMARY KEY,
  consent_id uuid REFERENCES dcms.consent_record(consent_id),
  patient_id uuid, encounter_id uuid,
  event_type varchar(80) NOT NULL, actor_ref varchar(64) NOT NULL,
  event_payload jsonb NOT NULL DEFAULT '{}'::jsonb, correlation_id varchar(100),
  occurred_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_consent_event_record_time ON dcms.consent_event (consent_id, occurred_at);
CREATE INDEX IF NOT EXISTS ix_consent_event_time ON dcms.consent_event (occurred_at DESC);

CREATE OR REPLACE FUNCTION dcms.no_mutation() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN RAISE EXCEPTION 'dcms.consent_event bersifat append-only'; END $f$;
CREATE OR REPLACE TRIGGER consent_event_append_only BEFORE UPDATE OR DELETE ON dcms.consent_event FOR EACH ROW EXECUTE FUNCTION dcms.no_mutation();

/* Template yang sudah disetujui tidak boleh ditimpa isinya (FR-002) */
CREATE OR REPLACE FUNCTION dcms.lock_template_version() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF OLD.approval_status <> 'DRAFT' AND (NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash) THEN
    RAISE EXCEPTION 'Versi template yang sudah diajukan/disetujui tidak dapat diubah; buat versi baru';
  END IF;
  RETURN NEW;
END $f$;
CREATE OR REPLACE TRIGGER template_version_lock BEFORE UPDATE ON dcms.consent_template_version FOR EACH ROW EXECUTE FUNCTION dcms.lock_template_version();

/* PIN pasien untuk tanda tangan alternatif: hash scrypt + salt, pembatasan percobaan (AC-009) */
CREATE TABLE IF NOT EXISTS dcms.patient_pin (
  patient_id uuid PRIMARY KEY REFERENCES reg.patient(patient_id),
  pin_hash text NOT NULL, failed_count integer NOT NULL DEFAULT 0, locked_until timestamptz,
  set_by integer REFERENCES users(id) ON DELETE SET NULL, set_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS dcms.otp_challenge (
  challenge_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  consent_id uuid NOT NULL REFERENCES dcms.consent_record(consent_id),
  channel varchar(16) NOT NULL, destination_masked varchar(80),
  code_hash char(64) NOT NULL, attempts integer NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL, used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());

/* Consent Gate: tindakan/order yang memerlukan Special Consent. mode WARN = peringatan tercatat, BLOCK = hard stop non-emergensi */
CREATE TABLE IF NOT EXISTS dcms.gate_rule (
  rule_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_type varchar(24) NOT NULL CHECK (match_type IN ('SERVICE_CATEGORY','SERVICE_CODE')),
  match_value varchar(100) NOT NULL,
  template_code varchar(80) NOT NULL,
  mode varchar(8) NOT NULL DEFAULT 'WARN' CHECK (mode IN ('WARN','BLOCK')),
  active boolean NOT NULL DEFAULT true, note text,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (match_type, match_value, template_code));

/* Pengecualian gawat darurat: workflow terpisah, wajib alasan & review pascakejadian (FR-017, AC-015) */
CREATE TABLE IF NOT EXISTS dcms.emergency_exception (
  exception_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  template_code varchar(80), procedure_label text, source_ref varchar(100),
  reason text NOT NULL, clinical_basis text NOT NULL,
  authorized_by integer NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now(),
  review_status varchar(12) NOT NULL DEFAULT 'PENDING' CHECK (review_status IN ('PENDING','APPROVED','FLAGGED')),
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz, review_note text,
  followup_consent_id uuid REFERENCES dcms.consent_record(consent_id));
CREATE INDEX IF NOT EXISTS ix_emerg_enc ON dcms.emergency_exception (encounter_id);
`;

/* ---------- Template baseline (v1) ----------
   Isi klausul adalah BASELINE untuk divalidasi Komite Medik/Keperawatan, Rekam Medis & Hukum sebelum dipakai sebagai kebijakan RS.
   Seed hanya INSERT … ON CONFLICT DO NOTHING; perubahan berikutnya dibuat sebagai versi baru lewat menu Template. */
const UU17 = [
  ['diagnosis', 'Diagnosis & dasar diagnosis', 'Diagnosis kerja/banding dan dasar penegakannya'],
  ['indikasi', 'Indikasi tindakan', 'Alasan medis tindakan diperlukan'],
  ['tindakan', 'Tindakan yang dilakukan & tujuannya', 'Nama tindakan, tata cara singkat, tujuan'],
  ['risiko', 'Risiko & komplikasi', 'Risiko umum dan komplikasi yang mungkin terjadi'],
  ['alternatif', 'Alternatif tindakan & risikonya', 'Pilihan lain beserta risikonya'],
  ['risiko_tolak', 'Risiko bila tindakan tidak dilakukan', 'Konsekuensi bila pasien menolak/menunda'],
  ['prognosis', 'Prognosis', 'Perkiraan hasil/keadaan setelah tindakan'],
];
const SPECIAL_FIELDS = [
  { key: 'diagnosis', label: 'Diagnosis', type: 'text', required: true, prefill: 'diagnosis' },
  { key: 'tindakan', label: 'Nama tindakan', type: 'text', required: true, prefill: 'procedure' },
  { key: 'operator', label: 'Dokter pelaksana / operator', type: 'text', required: true, prefill: 'dpjp' },
  { key: 'lokasi', label: 'Lokasi/unit tindakan', type: 'text' },
  { key: 'rencana_waktu', label: 'Rencana waktu tindakan', type: 'text' },
];
export const DCMS_TEMPLATES = [
  ['GC-EPISODE', 'GENERAL', 'Persetujuan Umum Pelayanan (General Consent)', 'Persetujuan administratif & ketentuan umum selama satu episode pelayanan. Bukan persetujuan tindakan medis.',
    'Pendaftaran / Rekam Medis', ['ALL'], 'EPISODE', null, false, 'ANY', 10, {
      intro: 'Saya yang bertanda tangan di bawah ini, sebagai pasien/wakil pasien, menyatakan telah menerima penjelasan mengenai ketentuan umum pelayanan RSUD R.T. Notopuro untuk episode pelayanan ini.',
      sections: [
        { title: 'Hak dan kewajiban pasien', body: 'Saya telah menerima informasi tentang hak dan kewajiban pasien, termasuk hak memperoleh informasi, hak menolak tindakan, hak atas kerahasiaan, dan kewajiban mematuhi ketentuan rumah sakit.' },
        { title: 'Pelayanan umum', body: 'Saya menyetujui pelayanan umum yang lazim (pemeriksaan fisik, observasi, perawatan dasar, pemeriksaan penunjang rutin) sesuai kebutuhan medis. Tindakan invasif, berisiko tinggi, operasi, anestesi, dan transfusi TIDAK termasuk dalam persetujuan ini dan memerlukan persetujuan tersendiri.' },
        { title: 'Administrasi & penjaminan', body: 'Saya memahami ketentuan biaya pelayanan dan penjaminan (BPJS Kesehatan/asuransi/umum), termasuk kemungkinan selisih biaya atas permintaan sendiri sesuai ketentuan yang berlaku.' },
        { title: 'Tata tertib & barang berharga', body: 'Saya akan mematuhi tata tertib rumah sakit (jam berkunjung, larangan merokok, keamanan). Rumah sakit tidak bertanggung jawab atas kehilangan barang berharga yang tidak dititipkan.' },
        { title: 'Kerahasiaan & rekam medis', body: 'Informasi kesehatan saya dicatat dalam rekam medis elektronik dan dijaga kerahasiaannya sesuai peraturan. Pemrosesan data dijelaskan dalam Pemberitahuan Privasi; pelepasan informasi khusus memerlukan persetujuan tersendiri.' },
      ],
      fields: [{ key: 'penjamin', label: 'Penjamin biaya', type: 'text', prefill: 'payer' }, { key: 'kontak_darurat', label: 'Kontak keluarga yang dapat dihubungi (nama & hubungan)', type: 'text' }],
      explain_items: [['hak', 'Hak & kewajiban pasien'], ['pelayanan', 'Ruang lingkup pelayanan umum (bukan tindakan khusus)'], ['biaya', 'Biaya & penjaminan'], ['tatib', 'Tata tertib & barang berharga'], ['rahasia', 'Kerahasiaan & rekam medis']],
      decisions: ['ACCEPTED', 'REJECTED'],
      statement: 'Saya menyatakan telah membaca/dibacakan dan memahami ketentuan di atas, dan memberikan keputusan secara sadar tanpa paksaan.' }],
  ['INF-HAK', 'INFORM', 'Informasi Hak & Kewajiban Pasien', 'Bukti penyampaian informasi hak & kewajiban pasien (acknowledgement, bukan persetujuan tindakan).',
    'Pelayanan', ['ALL'], 'EPISODE', null, false, 'ANY', 20, {
      intro: 'Petugas telah menyampaikan informasi hak dan kewajiban pasien serta keluarga.',
      sections: [{ title: 'Materi', body: 'Hak atas informasi, hak memilih dokter/kelas sesuai ketentuan, hak pendapat kedua (second opinion), hak menolak tindakan, hak privasi & kerahasiaan, hak menyampaikan keluhan; kewajiban memberi informasi yang benar, mematuhi nasihat & tata tertib, serta menyelesaikan administrasi.' }],
      explain_items: [['hak', 'Hak pasien'], ['kewajiban', 'Kewajiban pasien'], ['keluhan', 'Cara menyampaikan keluhan']],
      decisions: ['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'], statement: 'Saya menyatakan telah menerima dan memahami informasi tersebut.' }],
  ['INF-ORIENTASI', 'INFORM', 'Orientasi Ruang Rawat & Alur Pelayanan', 'Orientasi pasien/keluarga saat masuk ruang rawat (fasilitas, bel pasien, jam kunjung, pencegahan jatuh).',
    'Keperawatan', ['RI', 'IGD'], 'EPISODE', null, false, 'CLINICAL', 30, {
      intro: 'Perawat telah memberikan orientasi ruang rawat kepada pasien/keluarga.',
      sections: [{ title: 'Materi orientasi', body: 'Pengenalan perawat penanggung jawab, bel pasien, kamar mandi & pegangan, jam kunjung & penunggu, pencegahan risiko jatuh, kebersihan tangan, penyimpanan barang, prosedur keadaan darurat.' }],
      explain_items: [['ppja', 'Perawat penanggung jawab & DPJP'], ['bel', 'Bel pasien & fasilitas'], ['kunjung', 'Jam kunjung & penunggu'], ['jatuh', 'Pencegahan risiko jatuh'], ['ppi', 'Kebersihan tangan & pencegahan infeksi'], ['darurat', 'Prosedur keadaan darurat']],
      decisions: ['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'], statement: 'Saya menyatakan telah menerima orientasi ruang rawat.' }],
  ['INF-EDUKASI', 'INFORM', 'Edukasi Pasien & Keluarga', 'Pencatatan edukasi terintegrasi (topik, metode, evaluasi teach-back).',
    'Pelayanan', ['ALL'], 'EPISODE', null, false, 'CLINICAL', 40, {
      intro: 'PPA telah memberikan edukasi kepada pasien/keluarga.',
      sections: [{ title: 'Ruang lingkup', body: 'Edukasi kondisi kesehatan, obat, diet/nutrisi, manajemen nyeri, rehabilitasi, alat medis, dan perawatan lanjutan di rumah sesuai kebutuhan.' }],
      fields: [{ key: 'topik', label: 'Topik edukasi', type: 'text', required: true }, { key: 'materi', label: 'Ringkasan materi', type: 'textarea', required: true }],
      explain_items: [['materi', 'Materi edukasi disampaikan'], ['kesempatan', 'Kesempatan bertanya diberikan']],
      decisions: ['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'], statement: 'Saya menyatakan telah menerima edukasi tersebut.' }],
  ['INF-KLINIS', 'INFORM', 'Informasi Klinis (Diagnosis & Rencana)', 'Penyampaian diagnosis, rencana pemeriksaan/terapi & prognosis oleh DPJP. Bila terkait tindakan, buat juga Special Consent.',
    'Komite Medik', ['ALL'], 'EPISODE', null, false, 'DOCTOR', 50, {
      intro: 'DPJP/dokter telah menyampaikan informasi klinis kepada pasien/keluarga.',
      sections: [{ title: 'Catatan', body: 'Penyampaian informasi klinis tidak sama dengan persetujuan tindakan. Tindakan invasif/berisiko tinggi tetap memerlukan Persetujuan Tindakan tersendiri.' }],
      fields: [{ key: 'diagnosis', label: 'Diagnosis', type: 'text', required: true, prefill: 'diagnosis' }, { key: 'rencana', label: 'Rencana pemeriksaan/terapi', type: 'textarea', required: true }, { key: 'prognosis', label: 'Prognosis', type: 'text' }],
      explain_items: [['diagnosis', 'Diagnosis'], ['rencana', 'Rencana pemeriksaan & terapi'], ['prognosis', 'Prognosis']],
      decisions: ['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'], statement: 'Saya menyatakan telah menerima penjelasan klinis tersebut.' }],
  ['PRV-CENTER', 'PRIVACY', 'Pemberitahuan Privasi & Pilihan Data Pasien', 'Privacy notice (UU 27/2022) dan pilihan granular per tujuan/kanal. Berlaku lintas episode sampai diubah/ditarik.',
    'Rekam Medis / DPO', ['ALL'], 'PATIENT', null, false, 'ANY', 60, {
      intro: 'RSUD R.T. Notopuro selaku pengendali data pribadi memberitahukan pemrosesan data pribadi pasien sebagai berikut.',
      sections: [
        { title: 'Pengendali & tujuan', body: 'Data diproses oleh RSUD R.T. Notopuro untuk pelayanan kesehatan, rekam medis, penjaminan/klaim, keselamatan pasien, dan kewajiban pelaporan sesuai peraturan.' },
        { title: 'Kategori data', body: 'Identitas, kontak, data penjaminan, serta data kesehatan (data pribadi spesifik) yang diperlukan untuk pelayanan.' },
        { title: 'Penerima', body: 'Tenaga kesehatan yang terlibat dalam pelayanan, BPJS Kesehatan/penjamin, SATUSEHAT Kementerian Kesehatan, dan pihak lain sepanjang diwajibkan peraturan.' },
        { title: 'Retensi & keamanan', body: 'Rekam medis disimpan sesuai ketentuan retensi rekam medis dan dilindungi dengan pengendalian akses, enkripsi, dan audit.' },
        { title: 'Hak Anda', body: 'Hak memperoleh informasi, mengakses & memperoleh salinan, memperbaiki data, menarik persetujuan opsional, serta mengajukan keberatan/pengaduan melalui unit Rekam Medis / Pejabat Pelindungan Data.' },
      ],
      preferences: [
        { purpose: 'NOTICE', label: 'Pemberitahuan privasi telah diterima', legal_basis: 'NOTICE', kind: 'notice' },
        { purpose: 'COMM_REMINDER', label: 'Pengingat jadwal & informasi layanan melalui WhatsApp', channel: 'WHATSAPP', legal_basis: 'CONSENT' },
        { purpose: 'COMM_REMINDER', label: 'Pengingat jadwal & informasi layanan melalui SMS', channel: 'SMS', legal_basis: 'CONSENT' },
        { purpose: 'COMM_REMINDER', label: 'Informasi layanan melalui email', channel: 'EMAIL', legal_basis: 'CONSENT' },
        { purpose: 'DISCLOSURE_FAMILY', label: 'Informasi kondisi boleh disampaikan kepada keluarga yang ditunjuk', recipient: true, legal_basis: 'CONSENT' },
        { purpose: 'SECONDARY_RESEARCH', label: 'Data tanpa identitas boleh digunakan untuk penelitian (tetap melalui persetujuan etik)', legal_basis: 'CONSENT' },
        { purpose: 'SECONDARY_EDU', label: 'Kasus boleh digunakan untuk pendidikan tenaga kesehatan tanpa identitas', legal_basis: 'CONSENT' },
      ],
      explain_items: [['notice', 'Isi pemberitahuan privasi'], ['hak', 'Hak subjek data & cara pengaduan'], ['opsional', 'Pilihan opsional tidak memengaruhi pelayanan']],
      decisions: ['ACCEPTED', 'PARTIAL', 'REJECTED'],
      statement: 'Pilihan opsional di atas tidak menjadi syarat pelayanan dan dapat diubah/ditarik sewaktu-waktu.' }],
  ['SC-TINDAKAN', 'SPECIAL', 'Persetujuan Tindakan Kedokteran', 'Tindakan invasif dan/atau berisiko tinggi (UU 17/2023 Pasal 293). Terikat pada tindakan & episode.',
    'Komite Medik', ['ALL'], 'EPISODE', null, true, 'DOCTOR', 70, {
      intro: 'Dokter telah memberikan penjelasan mengenai tindakan kedokteran yang direncanakan.',
      fields: SPECIAL_FIELDS, explain_items: UU17, explain_detail: true,
      decisions: ['ACCEPTED', 'REJECTED', 'DEFERRED'],
      statement: 'Saya menyatakan telah memperoleh penjelasan yang memadai, diberi kesempatan bertanya, dan mengambil keputusan secara sadar tanpa paksaan.' }],
  ['SC-ANESTESI', 'SPECIAL', 'Persetujuan Anestesi / Sedasi', 'Persetujuan jenis anestesi/sedasi oleh dokter anestesi; dapat ditautkan ke tindakan utama.',
    'Komite Medik / Anestesi', ['ALL'], 'EPISODE', null, true, 'DOCTOR', 80, {
      intro: 'Dokter anestesi telah memberikan penjelasan mengenai anestesi/sedasi yang direncanakan.',
      fields: [...SPECIAL_FIELDS, { key: 'jenis_anestesi', label: 'Jenis anestesi/sedasi', type: 'text', required: true }],
      explain_items: [['jenis', 'Jenis anestesi/sedasi & tata caranya', ''], ['persiapan', 'Persiapan (puasa, obat)', ''], ['risiko', 'Risiko & komplikasi anestesi', ''], ['alternatif', 'Alternatif teknik anestesi', ''], ['risiko_tolak', 'Risiko bila tidak dilakukan', '']],
      explain_detail: true, decisions: ['ACCEPTED', 'REJECTED', 'DEFERRED'],
      statement: 'Saya menyatakan telah memperoleh penjelasan anestesi/sedasi dan mengambil keputusan secara sadar.' }],
  ['SC-TRANSFUSI', 'SPECIAL', 'Persetujuan Transfusi Darah', 'Pemberian komponen darah sesuai kebijakan transfusi.',
    'Komite Medik / Bank Darah', ['ALL'], 'EPISODE', null, true, 'DOCTOR', 90, {
      intro: 'Dokter telah memberikan penjelasan mengenai rencana transfusi darah.',
      fields: [{ key: 'diagnosis', label: 'Diagnosis', type: 'text', required: true, prefill: 'diagnosis' }, { key: 'komponen', label: 'Komponen darah & jumlah', type: 'text', required: true }, { key: 'operator', label: 'Dokter penanggung jawab', type: 'text', required: true, prefill: 'dpjp' }],
      explain_items: [['indikasi', 'Indikasi transfusi', ''], ['manfaat', 'Manfaat', ''], ['risiko', 'Risiko reaksi transfusi & infeksi', ''], ['alternatif', 'Alternatif & konsekuensinya', ''], ['risiko_tolak', 'Risiko bila menolak', '']],
      explain_detail: true, decisions: ['ACCEPTED', 'REJECTED', 'DEFERRED'],
      statement: 'Saya menyatakan telah memperoleh penjelasan transfusi dan mengambil keputusan secara sadar.' }],
  ['SC-DOKUMENTASI', 'SPECIAL', 'Persetujuan Foto/Video untuk Publikasi', 'Foto/rekaman untuk publikasi ilmiah/media — terpisah dari dokumentasi klinis rutin.',
    'Humas / Komite Etik', ['ALL'], 'EPISODE', null, true, 'ANY', 100, {
      intro: 'Petugas telah menjelaskan rencana penggunaan foto/rekaman.',
      fields: [{ key: 'tujuan', label: 'Tujuan publikasi', type: 'text', required: true }, { key: 'kanal', label: 'Media/kanal publikasi', type: 'text', required: true }, { key: 'jangka', label: 'Jangka waktu penggunaan', type: 'text', required: true }, { key: 'identitas', label: 'Penyamaran identitas (wajah/nama)', type: 'text' }],
      explain_items: [['tujuan', 'Tujuan & media publikasi', ''], ['identitas', 'Perlindungan identitas', ''], ['tarik', 'Hak menarik persetujuan', '']],
      explain_detail: false, decisions: ['ACCEPTED', 'REJECTED'],
      statement: 'Persetujuan ini sukarela, tidak memengaruhi pelayanan, dan dapat ditarik sebelum publikasi.' }],
];

/* Aturan Consent Gate baseline: WARN (peringatan tercatat) sampai Komite Medik menetapkan BLOCK per tindakan */
export const DCMS_GATE_RULES = [
  ['SERVICE_CATEGORY', 'ENDO', 'SC-TINDAKAN', 'WARN', 'Endoskopi — tindakan invasif (baseline, menunggu penetapan Komite Medik)'],
  ['SERVICE_CATEGORY', 'HD', 'SC-TINDAKAN', 'WARN', 'Hemodialisis — tindakan berisiko tinggi (baseline, menunggu penetapan Komite Medik)'],
];
