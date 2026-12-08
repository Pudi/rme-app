/* Hospital Document Management (HDM) — Blueprint HDM RSUD R.T. Notopuro v1.0.
   Surat keterangan / pengantar / pernyataan non-consent, menyatu di modul Persetujuan Pasien.
   Consent klinis (transfusi, CAPD, CDL, penolakan, HIV) TETAP di DCMS → jenis surat CON hanya menaut (link_target).
   SKDP & SPRI TETAP di fitur Surat Kontrol (reg.control_letter) → ditaut, tidak diduplikasi.
   Semua DDL additive & idempoten; versi template APPROVED terkunci; jejak (event) append-only. */

export const HDM_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS hdm;

CREATE TABLE IF NOT EXISTS hdm.doc_type (
  doc_type_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code varchar(60) NOT NULL UNIQUE,
  category varchar(4) NOT NULL CHECK (category IN ('MED','ADM','REF','DEC','CON')),
  name text NOT NULL,
  description text,
  owner_unit varchar(80),
  sensitivity varchar(12) NOT NULL DEFAULT 'NORMAL' CHECK (sensitivity IN ('NORMAL','SENSITIVE','RESTRICTED')),
  service_scope text[] NOT NULL DEFAULT '{ALL}',
  signer_kind varchar(10) NOT NULL DEFAULT 'DOCTOR' CHECK (signer_kind IN ('DOCTOR','OFFICIAL','ANY','PATIENT')),
  sod boolean NOT NULL DEFAULT false,
  requires_disclosure boolean NOT NULL DEFAULT false,
  requires_lab boolean NOT NULL DEFAULT false,
  link_target varchar(60),
  number_pattern varchar(120) NOT NULL DEFAULT '{SEQ}/HDM/{ROMAN}/{YYYY}',
  aliases text[] NOT NULL DEFAULT '{}',
  active boolean NOT NULL DEFAULT true,
  sort integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS hdm.template_version (
  template_version_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type_id uuid NOT NULL REFERENCES hdm.doc_type(doc_type_id),
  version_no integer NOT NULL,
  content jsonb NOT NULL,
  content_hash char(64) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','REVIEW','APPROVED','RETIRED')),
  source varchar(10) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('SEED','IMPORT','MANUAL')),
  source_file text,
  note text,
  created_by integer, approved_by integer, approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (doc_type_id, version_no));

CREATE TABLE IF NOT EXISTS hdm.counter (
  doc_type_id uuid NOT NULL REFERENCES hdm.doc_type(doc_type_id),
  year integer NOT NULL,
  last_no integer NOT NULL DEFAULT 0,
  PRIMARY KEY (doc_type_id, year));

CREATE TABLE IF NOT EXISTS hdm.document (
  document_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doc_type_id uuid NOT NULL REFERENCES hdm.doc_type(doc_type_id),
  template_version_id uuid NOT NULL REFERENCES hdm.template_version(template_version_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_id uuid REFERENCES reg.encounter(encounter_id),
  doc_number varchar(120) UNIQUE,
  status varchar(20) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','SUBMITTED','NEEDS_CORRECTION','ISSUED','REVOKED','SUPERSEDED','CANCELLED')),
  form_data jsonb NOT NULL DEFAULT '{}',
  provenance jsonb NOT NULL DEFAULT '{}',
  snapshot jsonb,
  document_hash char(64),
  verify_token varchar(40) UNIQUE,
  supersedes uuid REFERENCES hdm.document(document_id),
  idempotency_key varchar(80) UNIQUE,
  requested_signer integer,
  signer_id integer, signer_name text, signer_role text,
  issued_at timestamptz,
  return_reason text, revoke_reason text,
  created_by integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hdm_document_patient ON hdm.document (patient_id, created_at DESC);
CREATE INDEX IF NOT EXISTS hdm_document_encounter ON hdm.document (encounter_id);
CREATE INDEX IF NOT EXISTS hdm_document_status ON hdm.document (status, created_at DESC);

CREATE TABLE IF NOT EXISTS hdm.disclosure (
  disclosure_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES hdm.document(document_id),
  recipient text NOT NULL, basis varchar(30) NOT NULL, note text,
  recorded_by integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS hdm.delivery (
  delivery_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES hdm.document(document_id),
  channel varchar(20) NOT NULL, recipient text, note text,
  delivered_by integer NOT NULL, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS hdm.event (
  event_id bigserial PRIMARY KEY,
  document_id uuid, doc_type_id uuid,
  event_type varchar(30) NOT NULL,
  actor_id integer,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS hdm_event_doc ON hdm.event (document_id, event_id);

CREATE OR REPLACE FUNCTION hdm.no_mutation() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN RAISE EXCEPTION 'hdm.event bersifat append-only'; END $f$;
CREATE OR REPLACE TRIGGER hdm_event_append_only BEFORE UPDATE OR DELETE ON hdm.event FOR EACH ROW EXECUTE FUNCTION hdm.no_mutation();

CREATE OR REPLACE FUNCTION hdm.lock_template_version() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF OLD.status IN ('APPROVED','RETIRED') AND (NEW.content IS DISTINCT FROM OLD.content OR NEW.content_hash IS DISTINCT FROM OLD.content_hash) THEN
    RAISE EXCEPTION 'Versi template yang sudah disahkan tidak dapat diubah; buat versi baru.';
  END IF;
  RETURN NEW;
END $f$;
CREATE OR REPLACE TRIGGER hdm_template_version_lock BEFORE UPDATE ON hdm.template_version FOR EACH ROW EXECUTE FUNCTION hdm.lock_template_version();

CREATE OR REPLACE FUNCTION hdm.lock_issued() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN
  IF OLD.status IN ('ISSUED','REVOKED','SUPERSEDED') AND (NEW.snapshot IS DISTINCT FROM OLD.snapshot OR NEW.document_hash IS DISTINCT FROM OLD.document_hash
     OR NEW.form_data IS DISTINCT FROM OLD.form_data OR NEW.doc_number IS DISTINCT FROM OLD.doc_number) THEN
    RAISE EXCEPTION 'Dokumen yang sudah terbit tidak dapat diubah; gunakan terbit ulang (supersede).';
  END IF;
  RETURN NEW;
END $f$;
CREATE OR REPLACE TRIGGER hdm_document_lock BEFORE UPDATE ON hdm.document FOR EACH ROW EXECUTE FUNCTION hdm.lock_issued();
`;

/* ---------- Kamus field baku (binding ke data sistem) ---------- */
const F = {
  name: { key: 'name', label: 'Nama', bind: 'patient.name', group: 'patient', required: true },
  birth: { key: 'birth', label: 'Tempat, tanggal lahir', bind: 'patient.birth', group: 'patient', required: true },
  age: { key: 'age', label: 'Umur', bind: 'patient.age', group: 'patient' },
  gender: { key: 'gender', label: 'Jenis kelamin', bind: 'patient.gender', group: 'patient', required: true },
  mrn: { key: 'mrn', label: 'No. RM', bind: 'patient.mrn', group: 'patient', required: true },
  nik: { key: 'nik', label: 'NIK', bind: 'patient.nik', group: 'patient' },
  jkn: { key: 'jkn', label: 'No. kartu JKN', bind: 'patient.jkn', group: 'patient' },
  address: { key: 'address', label: 'Alamat', bind: 'patient.address', group: 'patient', required: true },
  job: { key: 'pekerjaan', label: 'Pekerjaan', type: 'text', group: 'patient' },
  diagnosis: { key: 'diagnosis', label: 'Diagnosis', bind: 'rme.diagnosis', group: 'clinical', required: true },
  dpjp: { key: 'dpjp', label: 'DPJP', bind: 'rme.dpjp', group: 'clinical' },
  ward: { key: 'ward', label: 'Ruang rawat', bind: 'ri.ward', group: 'admin', required: true },
  klass: { key: 'class', label: 'Kelas perawatan', bind: 'ri.class', group: 'admin' },
  admit: { key: 'admit', label: 'Tanggal masuk', bind: 'ri.admit', group: 'admin', type: 'date', required: true },
  discharge: { key: 'discharge', label: 'Tanggal keluar', bind: 'ri.discharge', group: 'admin', type: 'date' },
  visit: { key: 'visit', label: 'Tanggal pemeriksaan', bind: 'enc.date', group: 'admin', type: 'date', required: true },
  unit: { key: 'unit', label: 'Unit / poli', bind: 'enc.unit', group: 'admin' },
  payer: { key: 'payer', label: 'Penjamin', bind: 'enc.payer', group: 'admin' },
  height: { key: 'height', label: 'Tinggi badan (cm)', bind: 'vital.height', group: 'clinical', type: 'number' },
  weight: { key: 'weight', label: 'Berat badan (kg)', bind: 'vital.weight', group: 'clinical', type: 'number' },
  bp: { key: 'bp', label: 'Tekanan darah', bind: 'vital.bp', group: 'clinical' },
  purpose: { key: 'purpose', label: 'Keperluan', bind: 'doc.purpose', group: 'admin', type: 'text', required: true,
    suggest: ['Melamar pekerjaan', 'Persyaratan sekolah / kuliah', 'Persyaratan administrasi', 'Klaim asuransi', 'Keperluan kantor / instansi'] },
};
const f = (k, o = {}) => ({ type: 'text', ...F[k], ...o });
const x = (key, label, o = {}) => ({ key, label, type: 'text', group: 'doc', ...o });
const IDENT = ['name', 'birth', 'gender', 'mrn', 'nik', 'address'].map(k => f(k));
const OPEN_DR = 'Yang bertanda tangan di bawah ini, dokter Rumah Sakit Umum Daerah R.T. Notopuro Sidoarjo, dengan ini menerangkan bahwa:';
const OPEN_OF = 'Yang bertanda tangan di bawah ini, petugas Rumah Sakit Umum Daerah R.T. Notopuro Sidoarjo, dengan ini menerangkan bahwa:';
const OPEN_PT = 'Saya yang bertanda tangan di bawah ini:';
const CLOSE = 'Demikian surat keterangan ini dibuat dengan sebenarnya untuk dipergunakan sebagaimana mestinya.';
const CLOSE_P = 'Demikian surat keterangan ini dibuat dengan sebenarnya untuk keperluan {{purpose}}.';
const CLOSE_DEC = 'Demikian surat pernyataan ini saya buat dengan sebenarnya, dalam keadaan sadar dan tanpa paksaan dari pihak mana pun.';
const DR = { role: 'Dokter yang memeriksa', kind: 'DOCTOR' };
const DPJP = { role: 'Dokter Penanggung Jawab Pelayanan', kind: 'DOCTOR' };
const OFF = { role: 'Petugas', kind: 'OFFICIAL' };
const PT = { role: 'Yang membuat pernyataan', kind: 'PATIENT', witness: 'Petugas RSUD' };
const RI = '400.7.4.3/{SEQ}/438.5.2.1.1/{YYYY}';
const RJ = '400.7.5.2/{SEQ}/438.5.2.1.1/{YYYY}';
const ADM = '400.7/{SEQ}/438.5.2.1.1/{YYYY}';
const c = (o) => ({ locale: 'id-ID', opening: OPEN_DR, closing: CLOSE, signer: DR, ...o });

/* [code, category, name, description, owner, sensitivity, scope, signer_kind, sod, disclosure, lab, link, pattern, aliases, sort, content] */
export const HDM_DOC_TYPES = [
  // ---- MED: surat keterangan medis ----
  ['SK-DIRAWAT', 'MED', 'Surat Keterangan Dirawat', 'Menerangkan pasien sedang dirawat inap.', 'Rawat Inap', 'NORMAL', ['RI'], 'DOCTOR', false, false, false, null, RI,
    ['keterangan dirawat', 'suket opname', 'dirawat'], 10,
    c({ title: 'SURAT KETERANGAN DIRAWAT', form_code: 'SK/007/Rev.06/RI/2026', fields: [...IDENT, f('job'), f('admit'), f('ward'), f('diagnosis', { required: false })],
      body: ['Sejak tanggal {{admit}} sampai saat ini sakit dan dirawat di Ruang {{ward}} Rumah Sakit Umum Daerah R.T. Notopuro Sidoarjo.'] })],
  ['SK-RAWAT-DARURAT', 'MED', 'Surat Keterangan Rawat Darurat (BPJS)', 'Keterangan pasien mendapat pelayanan gawat darurat.', 'IGD', 'NORMAL', ['IGD'], 'DOCTOR', false, false, false, null, RJ,
    ['rawat darurat', 'igd bpjs', 'gawat darurat'], 11,
    c({ title: 'SURAT KETERANGAN RAWAT DARURAT', fields: [...IDENT, f('jkn'), f('visit', { label: 'Tanggal pelayanan' }), f('diagnosis'), x('kondisi', 'Kondisi gawat darurat', { type: 'textarea', required: true })],
      body: ['Pada tanggal {{visit}} telah mendapatkan pelayanan gawat darurat di Instalasi Gawat Darurat RSUD R.T. Notopuro Sidoarjo dengan diagnosis {{diagnosis}}.', 'Kondisi gawat darurat: {{kondisi}}.'] })],
  ['SK-DIAGNOSA', 'MED', 'Surat Keterangan Diagnosa', 'Keterangan diagnosis pasien untuk keperluan administrasi.', 'Rekam Medis', 'SENSITIVE', ['ALL'], 'DOCTOR', false, false, false, null, RJ,
    ['diagnosa', 'diagnosis', 'keterangan sakit'], 12,
    c({ title: 'SURAT KETERANGAN DIAGNOSA', fields: [...IDENT, f('visit'), f('diagnosis'), f('purpose')],
      body: ['Berdasarkan pemeriksaan pada tanggal {{visit}}, pasien tersebut di atas didiagnosis {{diagnosis}}.'], closing: CLOSE_P })],
  ['SK-ISTIRAHAT', 'MED', 'Surat Keterangan Istirahat Dokter', 'Rekomendasi istirahat karena sakit.', 'Rawat Jalan', 'NORMAL', ['ALL'], 'DOCTOR', false, false, false, null, RI,
    ['istirahat', 'surat sakit', 'cuti sakit'], 13,
    c({ title: 'SURAT KETERANGAN ISTIRAHAT DOKTER', form_code: 'SK/008/Rev.08/RI/2026', fields: [...IDENT, f('job'), x('lama', 'Lama istirahat (hari)', { type: 'number', required: true }), x('mulai', 'Mulai tanggal', { type: 'date', required: true, bind: 'enc.date' })],
      body: ['Karena sakit perlu diberi istirahat selama {{lama}} hari, terhitung mulai tanggal {{mulai}}.'] })],
  ['SK-SEHAT', 'MED', 'Surat Keterangan Sehat Jasmani', 'Hasil pemeriksaan kesehatan jasmani.', 'Rawat Jalan', 'NORMAL', ['RJ', 'ALL'], 'DOCTOR', false, false, false, null, RJ,
    ['sehat', 'sehat jasmani', 'keterangan sehat', 'medical certificate'], 14,
    c({ title: 'SURAT KETERANGAN SEHAT', fields: [...IDENT, f('job'), f('visit'), f('height'), f('weight'), f('bp'), x('buta_warna', 'Buta warna', { type: 'select', options: ['Tidak buta warna', 'Buta warna parsial', 'Buta warna total'] }), f('purpose')],
      body: ['Telah dilakukan pemeriksaan kesehatan pada tanggal {{visit}} dengan hasil tinggi badan {{height}} cm, berat badan {{weight}} kg, tekanan darah {{bp}} mmHg, {{buta_warna}}.', 'Pada saat pemeriksaan dinyatakan dalam keadaan SEHAT jasmani.'], closing: CLOSE_P })],
  ['SK-SEHAT-EN', 'MED', 'Medical Certificate (English)', 'Health certificate in English.', 'Rawat Jalan', 'NORMAL', ['RJ', 'ALL'], 'DOCTOR', false, false, false, null, RJ,
    ['medical certificate', 'health certificate', 'english'], 15,
    { title: 'MEDICAL CERTIFICATE', locale: 'en-US', opening: 'The undersigned, a physician of RSUD R.T. Notopuro Sidoarjo, hereby certifies that:', closing: 'This certificate is issued truthfully to be used as necessary.',
      signer: { role: 'Examining Physician', kind: 'DOCTOR' },
      fields: [f('name', { label: 'Name' }), f('birth', { label: 'Place, date of birth' }), f('gender', { label: 'Sex' }), f('mrn', { label: 'Medical record no.' }), f('address', { label: 'Address' }), f('visit', { label: 'Date of examination' }), f('height', { label: 'Height (cm)' }), f('weight', { label: 'Weight (kg)' }), f('bp', { label: 'Blood pressure' }), f('purpose', { label: 'Purpose' })],
      body: ['Was examined on {{visit}}: height {{height}} cm, weight {{weight}} kg, blood pressure {{bp}} mmHg, and was found to be in GOOD HEALTH for {{purpose}}.'] }],
  ['SK-JIWA', 'MED', 'Surat Keterangan Sehat Jiwa', 'Hasil pemeriksaan kesehatan jiwa (psikiatri).', 'Poli Jiwa', 'SENSITIVE', ['RJ'], 'DOCTOR', false, false, false, null, RJ,
    ['sehat jiwa', 'kesehatan jiwa', 'psikiatri', 'bebas gangguan jiwa'], 16,
    c({ title: 'SURAT KETERANGAN SEHAT JIWA', fields: [...IDENT, f('job'), f('visit'), x('hasil', 'Hasil pemeriksaan', { type: 'select', required: true, options: ['Tidak ditemukan tanda gangguan jiwa', 'Ditemukan gangguan jiwa — lihat catatan'] }), x('catatan', 'Catatan', { type: 'textarea' }), f('purpose')],
      body: ['Berdasarkan pemeriksaan psikiatri pada tanggal {{visit}}: {{hasil}}. {{catatan}}'], closing: CLOSE_P })],
  ['SK-NARKOBA', 'MED', 'Surat Keterangan Bebas Narkoba', 'Hasil pemeriksaan fisik & laboratorium NAPZA (panel 4/5/6).', 'Laboratorium / Rawat Jalan', 'SENSITIVE', ['RJ', 'ALL'], 'DOCTOR', false, false, true, null, RJ,
    ['narkoba', 'bebas narkoba', 'napza', 'tes urine'], 17,
    c({ title: 'SURAT KETERANGAN BEBAS NARKOBA', form_code: 'SK/022/Rev.07/RJ/2026', fields: [...IDENT, f('visit', { label: 'Tanggal pemeriksaan laboratorium' }),
      x('panel', 'Panel pemeriksaan', { type: 'select', required: true, options: ['Amphetamine, Morphine, Cannabinoid, Benzodiazepine (4 parameter)', 'Amphetamine, Methamphetamine, Morphine, Cannabinoid, Benzodiazepine (5 parameter)', 'Amphetamine, Methamphetamine, Morphine, Cannabinoid, Benzodiazepine, Cocaine (6 parameter)'] }), f('purpose')],
      body: ['Pada pemeriksaan fisik dan laboratorium yang dilakukan pada tanggal {{visit}} dinyatakan tidak didapatkan Narkotika, Psikotropika, Prekursor dan Zat Adiktif lainnya ({{panel}}).'], closing: CLOSE_P })],
  ['SK-TATO', 'MED', 'Surat Keterangan Bebas Tato & Tindik', 'Hasil pemeriksaan fisik tato/tindik.', 'Rawat Jalan', 'NORMAL', ['RJ', 'ALL'], 'DOCTOR', false, false, false, null, RJ,
    ['tato', 'tindik', 'bebas tato'], 18,
    c({ title: 'SURAT KETERANGAN BEBAS TATO DAN TINDIK', fields: [...IDENT, f('visit'), x('hasil', 'Hasil', { type: 'select', required: true, options: ['Tidak ditemukan tato maupun bekas tato dan tindik', 'Ditemukan tato / tindik — lihat catatan'] }), x('catatan', 'Catatan', { type: 'textarea' }), f('purpose')],
      body: ['Berdasarkan pemeriksaan fisik pada tanggal {{visit}}: {{hasil}}. {{catatan}}'], closing: CLOSE_P })],
  ['SK-CACAT', 'MED', 'Surat Keterangan Cacat Fisik', 'Keterangan kondisi kecacatan fisik.', 'Rehabilitasi Medik', 'SENSITIVE', ['RJ', 'RI'], 'DOCTOR', false, false, false, null, RJ,
    ['cacat', 'cacat fisik', 'kecacatan'], 19,
    c({ title: 'SURAT KETERANGAN CACAT', fields: [...IDENT, f('visit'), f('diagnosis'), x('jenis', 'Jenis / lokasi kecacatan', { type: 'textarea', required: true }), x('sifat', 'Sifat', { type: 'select', options: ['Tetap', 'Sementara'] }), f('purpose')],
      body: ['Berdasarkan pemeriksaan pada tanggal {{visit}}, pasien mengalami kecacatan: {{jenis}} (bersifat {{sifat}}) dengan diagnosis {{diagnosis}}.'], closing: CLOSE_P })],
  ['SK-DISABILITAS', 'MED', 'Surat Keterangan Disabilitas', 'Keterangan disabilitas & derajatnya.', 'Rehabilitasi Medik', 'SENSITIVE', ['RJ'], 'DOCTOR', false, false, false, null, RJ,
    ['disabilitas', 'derajat disabilitas', 'difabel'], 20,
    c({ title: 'SURAT KETERANGAN DISABILITAS', fields: [...IDENT, f('visit'), f('diagnosis'), x('ragam', 'Ragam disabilitas', { type: 'multi', required: true, options: ['Fisik', 'Intelektual', 'Mental', 'Sensorik netra', 'Sensorik rungu', 'Sensorik wicara'] }), x('derajat', 'Derajat', { type: 'select', options: ['Ringan', 'Sedang', 'Berat', 'Sangat berat'] }), f('purpose')],
      body: ['Berdasarkan pemeriksaan pada tanggal {{visit}}, pasien merupakan penyandang disabilitas ragam {{ragam}} dengan derajat {{derajat}} (diagnosis {{diagnosis}}).'], closing: CLOSE_P })],
  ['SK-ISPA', 'MED', 'Surat Keterangan Bebas ISPA', 'Keterangan bebas infeksi saluran pernapasan akut (mis. haji/umroh).', 'Rawat Jalan', 'NORMAL', ['RJ'], 'DOCTOR', false, false, false, null, RJ,
    ['ispa', 'bebas ispa', 'infeksi saluran napas'], 21,
    c({ title: 'SURAT KETERANGAN BEBAS ISPA', fields: [...IDENT, f('visit'), f('purpose')],
      body: ['Berdasarkan pemeriksaan pada tanggal {{visit}}, tidak didapatkan tanda dan gejala Infeksi Saluran Pernapasan Akut (ISPA).'], closing: CLOSE_P })],
  ['SK-DOKTER', 'MED', 'Surat Keterangan Dokter / Resume', 'Keterangan dokter bebas isi (resume pemeriksaan, GCU).', 'Rawat Jalan', 'SENSITIVE', ['ALL'], 'DOCTOR', false, false, false, null, RJ,
    ['keterangan dokter', 'resume', 'gcu', 'general check up', 'medical check up'], 22,
    c({ title: 'SURAT KETERANGAN DOKTER', fields: [...IDENT, f('visit'), f('diagnosis', { required: false }), x('uraian', 'Uraian keterangan', { type: 'textarea', required: true }), f('purpose')],
      body: ['Telah diperiksa pada tanggal {{visit}}. {{uraian}}'], closing: CLOSE_P })],
  ['SK-KELAHIRAN', 'MED', 'Surat Keterangan Kelahiran', 'Keterangan kelahiran bayi di RSUD.', 'Kamar Bersalin', 'NORMAL', ['RI', 'IGD'], 'ANY', false, false, false, null, RI,
    ['kelahiran', 'lahir', 'akta kelahiran'], 23,
    c({ title: 'SURAT KETERANGAN KELAHIRAN', signer: { role: 'Dokter / Bidan penolong', kind: 'ANY' },
      fields: [f('name', { label: 'Nama ibu' }), f('mrn', { label: 'No. RM ibu' }), f('address'), x('ayah', 'Nama ayah', { required: true }), x('bayi_tgl', 'Tanggal & jam lahir', { required: true }), x('bayi_jk', 'Jenis kelamin bayi', { type: 'select', required: true, options: ['Laki-laki', 'Perempuan'] }),
        x('bayi_bb', 'Berat lahir (gram)', { type: 'number' }), x('bayi_pb', 'Panjang lahir (cm)', { type: 'number' }), x('bayi_ke', 'Anak ke-', { type: 'number' }), x('bayi_nama', 'Nama bayi')],
      body: ['Pada {{bayi_tgl}} telah lahir seorang bayi {{bayi_jk}} bernama {{bayi_nama}}, anak ke-{{bayi_ke}}, berat {{bayi_bb}} gram, panjang {{bayi_pb}} cm, dari ibu {{name}} dan ayah {{ayah}}, beralamat di {{address}}.'],
      opening: 'Yang bertanda tangan di bawah ini menerangkan bahwa:' })],
  ['SK-KEMATIAN', 'MED', 'Sertifikat Penyebab Kematian', 'Keterangan kematian & penyebabnya (format MCCD).', 'Rekam Medis', 'RESTRICTED', ['RI', 'IGD'], 'DOCTOR', false, false, false, null, RI,
    ['kematian', 'meninggal', 'penyebab kematian', 'mccd'], 24,
    c({ title: 'SERTIFIKAT PENYEBAB KEMATIAN', fields: [...IDENT, x('wafat', 'Tanggal & jam meninggal', { required: true }), x('sebab_a', 'Penyebab langsung (a)', { required: true }), x('sebab_b', 'Penyebab antara (b)'), x('sebab_c', 'Penyebab dasar (c)'), x('kondisi_lain', 'Kondisi lain yang berkontribusi')],
      body: ['Telah meninggal dunia pada {{wafat}} di RSUD R.T. Notopuro Sidoarjo.', 'Penyebab kematian: (a) {{sebab_a}}; (b) {{sebab_b}}; (c) {{sebab_c}}. Kondisi lain: {{kondisi_lain}}.'] })],
  ['SK-ALAT-BANTU', 'MED', 'Surat Keterangan Alat Bantu Napas', 'Keterangan penggunaan alat bantu napas (oksigen/ventilator) di rumah/perjalanan.', 'Rawat Inap', 'NORMAL', ['RI', 'RJ'], 'DOCTOR', false, false, false, null, RI,
    ['alat bantu napas', 'oksigen', 'ventilator', 'konsentrator'], 25,
    c({ title: 'SURAT KETERANGAN PENGGUNAAN ALAT BANTU NAPAS', fields: [...IDENT, f('diagnosis'), x('alat', 'Jenis alat', { type: 'select', required: true, options: ['Oksigen konsentrator', 'Tabung oksigen', 'CPAP/BiPAP', 'Ventilator'] }), x('aturan', 'Aturan pakai', { required: true })],
      body: ['Dengan diagnosis {{diagnosis}}, pasien memerlukan alat bantu napas berupa {{alat}} dengan aturan pakai {{aturan}}.'] })],
  // ---- ADM: keterangan administratif ----
  ['SK-BERKUNJUNG', 'ADM', 'Surat Keterangan Berkunjung / Berobat', 'Bukti pasien/pengantar telah berobat atau berkunjung.', 'Rawat Jalan', 'NORMAL', ['ALL'], 'OFFICIAL', false, false, false, null, ADM,
    ['berkunjung', 'berobat', 'kunjungan', 'izin kerja'], 30,
    c({ title: 'SURAT KETERANGAN BEROBAT', opening: OPEN_OF, signer: OFF, fields: [...IDENT, f('visit', { label: 'Tanggal berobat' }), f('unit')],
      body: ['Pada tanggal {{visit}} telah berobat / berkunjung ke {{unit}} RSUD R.T. Notopuro Sidoarjo.'] })],
  ['SK-URUS-BPJS', 'ADM', 'Surat Keterangan Mengurus BPJS', 'Keterangan untuk pengurusan kepesertaan JKN.', 'Admisi', 'NORMAL', ['RI', 'IGD'], 'OFFICIAL', false, false, false, null, ADM,
    ['mengurus bpjs', 'pengurusan jkn', 'bpjs'], 31,
    c({ title: 'SURAT KETERANGAN MENGURUS BPJS', opening: OPEN_OF, signer: OFF, fields: [...IDENT, f('admit', { label: 'Tanggal masuk', required: false }), f('ward', { required: false }), x('batas', 'Batas waktu pengurusan', { type: 'date' })],
      body: ['Pasien tersebut sedang menjalani perawatan di RSUD R.T. Notopuro Sidoarjo sejak {{admit}} dan sedang dalam proses pengurusan kepesertaan BPJS Kesehatan, dengan batas waktu sampai {{batas}}.'] })],
  ['SK-PASIEN-UMUM', 'ADM', 'Surat Keterangan Pasien Umum', 'Keterangan pasien dilayani sebagai pasien umum (non-JKN).', 'Admisi', 'NORMAL', ['ALL'], 'OFFICIAL', false, false, false, null, ADM,
    ['pasien umum', 'non bpjs', 'biaya sendiri'], 32,
    c({ title: 'SURAT KETERANGAN PASIEN UMUM', opening: OPEN_OF, signer: OFF, fields: [...IDENT, f('visit'), f('unit'), x('alasan', 'Alasan', { type: 'textarea' })],
      body: ['Pada tanggal {{visit}} pasien tersebut dilayani di {{unit}} sebagai pasien UMUM (biaya sendiri). {{alasan}}'] })],
  ['SK-FINGER', 'ADM', 'Surat Keterangan Gagal Finger Print', 'Keterangan verifikasi sidik jari BPJS tidak berhasil.', 'Admisi', 'NORMAL', ['RJ'], 'OFFICIAL', false, false, false, null, ADM,
    ['finger print', 'sidik jari', 'fingerprint'], 33,
    c({ title: 'SURAT KETERANGAN VERIFIKASI SIDIK JARI', opening: OPEN_OF, signer: OFF, fields: [...IDENT, f('jkn'), f('visit'), x('alasan', 'Kendala', { type: 'select', required: true, options: ['Sidik jari tidak terbaca', 'Kondisi fisik tidak memungkinkan', 'Alat bermasalah', 'Lainnya'] })],
      body: ['Pada tanggal {{visit}} verifikasi sidik jari peserta JKN tidak dapat dilakukan karena: {{alasan}}.'] })],
  ['SK-KELAS', 'ADM', 'Surat Keterangan Kelas Perawatan', 'Keterangan kelas perawatan yang ditempati.', 'Admisi', 'NORMAL', ['RI'], 'OFFICIAL', false, false, false, null, ADM,
    ['kelas perawatan', 'naik kelas', 'hak kelas'], 34,
    c({ title: 'SURAT KETERANGAN KELAS PERAWATAN', opening: OPEN_OF, signer: OFF, fields: [...IDENT, f('admit'), f('ward'), f('klass', { required: true }), f('payer')],
      body: ['Pasien dirawat sejak {{admit}} di Ruang {{ward}} kelas {{class}} dengan penjamin {{payer}}.'] })],
  // ---- REF: pengantar / rujukan non-SKDP ----
  ['SP-FKTP', 'REF', 'Surat Pengantar ke FKTP', 'Pengantar kembali ke fasilitas kesehatan tingkat pertama.', 'Rawat Jalan', 'SENSITIVE', ['RJ', 'IGD'], 'DOCTOR', false, true, false, null, RJ,
    ['pengantar', 'fktp', 'puskesmas', 'rujuk balik'], 40,
    c({ title: 'SURAT PENGANTAR', opening: 'Kepada Yth. Dokter {{tujuan}}, dengan hormat kami sampaikan pasien:', fields: [x('tujuan', 'Tujuan (FKTP/dokter)', { required: true }), ...IDENT, f('diagnosis'), x('terapi', 'Terapi / anjuran', { type: 'textarea' })],
      body: ['Diagnosis: {{diagnosis}}.', 'Terapi / anjuran: {{terapi}}.', 'Mohon tindak lanjut perawatan. Atas kerja samanya kami ucapkan terima kasih.'], closing: '' })],
  ['SP-POLISI', 'REF', 'Surat Pengantar Kepolisian', 'Pengantar/keterangan untuk kepolisian (kasus IGD).', 'IGD', 'RESTRICTED', ['IGD'], 'DOCTOR', true, true, false, null, RJ,
    ['kepolisian', 'polisi', 'visum', 'pengantar polisi'], 41,
    c({ title: 'SURAT PENGANTAR KEPOLISIAN', opening: 'Kepada Yth. Kepala Kepolisian {{tujuan}}, bersama ini kami sampaikan bahwa:', fields: [x('tujuan', 'Kepolisian tujuan', { required: true }), x('no_permintaan', 'No. surat permintaan'), ...IDENT, f('visit', { label: 'Tanggal datang' }), x('ringkas', 'Ringkasan kejadian (sesuai keterangan pengantar)', { type: 'textarea', required: true })],
      body: ['Pada tanggal {{visit}} telah datang ke IGD RSUD R.T. Notopuro Sidoarjo. Ringkasan: {{ringkas}}.'], closing: 'Demikian untuk dipergunakan sesuai ketentuan peraturan perundang-undangan.' })],
  ['SK-KRONOLOGI', 'REF', 'Surat Kronologi Kejadian', 'Kronologi pelayanan/kejadian pasien.', 'Rekam Medis', 'RESTRICTED', ['ALL'], 'DOCTOR', true, true, false, null, RJ,
    ['kronologi', 'kronologis'], 42,
    c({ title: 'SURAT KRONOLOGI', opening: 'Bersama ini kami sampaikan kronologi pelayanan pasien:', fields: [...IDENT, x('kronologi', 'Kronologi (urut waktu)', { type: 'textarea', required: true })],
      body: ['{{kronologi}}'], closing: 'Demikian kronologi ini dibuat dengan sebenarnya.' })],
  ['DL-PLHIV', 'REF', 'Declare Letter (PLHIV, English)', 'Surat keterangan berbahasa Inggris untuk perjalanan ODHIV (obat ARV).', 'Poli VCT', 'RESTRICTED', ['RJ'], 'DOCTOR', true, true, false, null, RJ,
    ['declare letter', 'arv', 'travel letter'], 43,
    { title: 'DECLARE LETTER', locale: 'en-US', opening: 'To whom it may concern, the undersigned physician declares that:', closing: 'This letter is issued for travel purposes.', signer: { role: 'Physician in charge', kind: 'DOCTOR' },
      fields: [f('name', { label: 'Name' }), f('birth', { label: 'Place, date of birth' }), x('passport', 'Passport no.'), x('meds', 'Medications carried', { type: 'textarea', required: true }), x('dest', 'Destination', { required: true })],
      body: ['Is under our medical care and is required to carry the following medications for personal use during travel to {{dest}}: {{meds}}.'] }],
  // ---- DEC: pernyataan pasien/keluarga ----
  ['SP-UMUM', 'DEC', 'Surat Pernyataan Pasien Umum', 'Pernyataan bersedia dilayani sebagai pasien umum (biaya sendiri).', 'Admisi', 'NORMAL', ['ALL'], 'PATIENT', false, false, false, null, ADM,
    ['pernyataan umum', 'biaya sendiri', 'pasien umum'], 50,
    { title: 'SURAT PERNYATAAN PASIEN UMUM', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), x('hubungan', 'Hubungan dengan pasien', { type: 'select', required: true, options: ['Pasien sendiri', 'Suami/Istri', 'Orang tua', 'Anak', 'Saudara', 'Wali'] }), ...IDENT],
      body: ['Menyatakan bersedia dilayani sebagai pasien UMUM dan menanggung seluruh biaya pelayanan sesuai tarif yang berlaku di RSUD R.T. Notopuro Sidoarjo.'] }],
  ['SP-JENAZAH', 'DEC', 'Surat Pernyataan Pemulasaran Jenazah', 'Pernyataan keluarga terkait pemulasaran/pengambilan jenazah.', 'Pemulasaran Jenazah', 'NORMAL', ['RI', 'IGD'], 'PATIENT', false, false, false, null, ADM,
    ['jenazah', 'pemulasaran', 'ambulans jenazah'], 51,
    { title: 'SURAT PERNYATAAN PEMULASARAN JENAZAH', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), x('hubungan', 'Hubungan dengan almarhum/ah', { required: true }), ...IDENT, x('pilihan', 'Pemulasaran', { type: 'select', required: true, options: ['Dilakukan oleh RSUD', 'Dilakukan sendiri oleh keluarga'] })],
      body: ['Menyatakan bahwa pemulasaran jenazah atas nama {{name}}: {{pilihan}}, dan menerima segala ketentuan yang berlaku.'] }],
  ['SP-UHC', 'DEC', 'Surat Pernyataan UHC', 'Pernyataan pendaftaran Universal Health Coverage (JKN PBI daerah).', 'Admisi', 'NORMAL', ['ALL'], 'PATIENT', false, false, false, null, ADM,
    ['uhc', 'universal health coverage', 'pbi daerah'], 52,
    { title: 'SURAT PERNYATAAN UHC', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), ...IDENT, x('domisili', 'Domisili (desa/kecamatan)', { required: true })],
      body: ['Menyatakan benar berdomisili di {{domisili}} Kabupaten Sidoarjo dan bersedia didaftarkan sebagai peserta JKN melalui program UHC Pemerintah Kabupaten Sidoarjo.'] }],
  ['SP-SHK', 'DEC', 'Surat Pernyataan SHK Tidak Dilakukan', 'Pernyataan orang tua menolak/menunda Skrining Hipotiroid Kongenital.', 'Perinatologi', 'NORMAL', ['RI'], 'PATIENT', false, false, false, null, ADM,
    ['shk', 'skrining hipotiroid', 'hipotiroid kongenital'], 53,
    { title: 'SURAT PERNYATAAN SKRINING HIPOTIROID KONGENITAL TIDAK DILAKUKAN', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama orang tua', { required: true }), f('name', { label: 'Nama bayi / ibu' }), f('mrn'), x('alasan', 'Alasan', { type: 'textarea', required: true })],
      body: ['Telah mendapat penjelasan tentang manfaat Skrining Hipotiroid Kongenital (SHK) dan menyatakan SHK tidak dilakukan dengan alasan: {{alasan}}. Segala risiko menjadi tanggung jawab kami.'] }],
  ['SP-SUFOR', 'DEC', 'Surat Pernyataan Pemberian Susu Formula', 'Pernyataan orang tua meminta pemberian susu formula.', 'Perinatologi', 'NORMAL', ['RI'], 'PATIENT', false, false, false, null, ADM,
    ['susu formula', 'sufor', 'asi'], 54,
    { title: 'SURAT PERNYATAAN PEMBERIAN SUSU FORMULA', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama orang tua', { required: true }), f('name', { label: 'Nama bayi / ibu' }), f('mrn'), x('alasan', 'Alasan', { type: 'textarea', required: true })],
      body: ['Telah mendapat penjelasan tentang keutamaan ASI eksklusif dan atas permintaan sendiri meminta bayi diberikan susu formula dengan alasan: {{alasan}}.'] }],
  ['SP-KONSUL', 'DEC', 'Surat Pernyataan Konsultasi Antar Spesialis', 'Pernyataan pasien terkait konsultasi/rawat bersama antar spesialis.', 'Rawat Inap', 'NORMAL', ['RI'], 'PATIENT', false, false, false, null, ADM,
    ['konsultasi antar spesialis', 'rawat bersama', 'konsul'], 55,
    { title: 'SURAT PERNYATAAN KONSULTASI ANTAR SPESIALIS', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), ...IDENT, f('dpjp'), x('spesialis', 'Konsultasi ke spesialis', { required: true })],
      body: ['Telah mendapat penjelasan dan menyetujui dilakukan konsultasi / rawat bersama dengan dokter spesialis {{spesialis}} di samping DPJP {{dpjp}}, termasuk konsekuensi biayanya.'] }],
  ['SP-DIRAWAT-DR', 'DEC', 'Surat Pernyataan Pilihan Dokter (Graha Delta Husada)', 'Pernyataan pasien memilih dokter yang merawat di ruang VIP GDH.', 'Graha Delta Husada', 'NORMAL', ['RI'], 'PATIENT', false, false, false, null, ADM,
    ['graha delta husada', 'gdh', 'pilihan dokter', 'vip'], 56,
    { title: 'SURAT PERNYATAAN PILIHAN DOKTER YANG MERAWAT', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), ...IDENT, f('dpjp', { label: 'Dokter yang dipilih', required: true }), f('ward')],
      body: ['Menyatakan atas kehendak sendiri memilih {{dpjp}} sebagai dokter yang merawat selama perawatan di {{ward}}.'] }],
  ['SP-INFO-RI', 'DEC', 'Surat Pernyataan Informasi Rawat Inap', 'Pernyataan telah menerima informasi tata tertib & biaya rawat inap.', 'Admisi', 'NORMAL', ['RI'], 'PATIENT', false, false, false, null, ADM,
    ['informasi rawat inap', 'tata tertib', 'graha delta husada'], 57,
    { title: 'SURAT PERNYATAAN INFORMASI RAWAT INAP', locale: 'id-ID', opening: OPEN_PT, closing: CLOSE_DEC, signer: PT,
      fields: [x('pembuat', 'Nama pembuat pernyataan', { required: true }), ...IDENT, f('ward'), f('klass'), f('payer')],
      body: ['Telah menerima dan memahami informasi tentang hak & kewajiban, tata tertib, kelas perawatan {{class}} di {{ward}}, serta perkiraan biaya dengan penjamin {{payer}}.'] }],
  ['SP-MOHON-SUKET', 'DEC', 'Surat Permohonan Surat Keterangan', 'Permohonan pasien/keluarga untuk diterbitkan surat keterangan.', 'Rekam Medis', 'NORMAL', ['ALL'], 'PATIENT', false, false, false, null, ADM,
    ['permohonan', 'permohonan suket', 'permintaan surat'], 58,
    { title: 'SURAT PERMOHONAN', locale: 'id-ID', opening: OPEN_PT, closing: 'Demikian permohonan ini saya sampaikan, atas perhatiannya saya ucapkan terima kasih.', signer: { role: 'Pemohon', kind: 'PATIENT' },
      fields: [x('pembuat', 'Nama pemohon', { required: true }), x('hubungan', 'Hubungan dengan pasien', { required: true }), ...IDENT, x('jenis', 'Surat yang dimohon', { required: true }), f('purpose')],
      body: ['Dengan ini mengajukan permohonan penerbitan {{jenis}} atas nama pasien tersebut di atas untuk keperluan {{purpose}}.'] }],
  // ---- CON: tetap di DCMS (link) ----
  ['L-TRANSFUSI', 'CON', 'Persetujuan / Penolakan Transfusi Darah', 'Consent klinis — dikelola di DCMS (Special Consent).', 'Komite Medik', 'SENSITIVE', ['ALL'], 'DOCTOR', false, false, false, 'DCMS:SC-TRANSFUSI', RJ, ['transfusi', 'darah'], 80, null],
  ['L-TINDAKAN', 'CON', 'Persetujuan / Penolakan Tindakan Kedokteran', 'Consent klinis — dikelola di DCMS (Special Consent).', 'Komite Medik', 'SENSITIVE', ['ALL'], 'DOCTOR', false, false, false, 'DCMS:SC-TINDAKAN', RJ, ['tindakan', 'penolakan tindakan', 'capd', 'cdl', 'hemodialisa'], 81, null],
  ['L-HIV', 'CON', 'Persetujuan Tes HIV', 'Consent klinis — dikelola di DCMS.', 'Poli VCT', 'RESTRICTED', ['ALL'], 'DOCTOR', false, false, false, 'DCMS:SC-TINDAKAN', RJ, ['hiv', 'vct', 'tes hiv'], 82, null],
  // ---- tautan ke fitur Surat Kontrol yang sudah ada ----
  ['L-SKDP', 'REF', 'Surat Kontrol (SKDP) / Dalam Perawatan Klinik', 'Dikelola di fitur Surat Kontrol & SPRI (pendaftaran/EHR).', 'Rawat Jalan', 'NORMAL', ['RJ', 'RI'], 'DOCTOR', false, false, false, 'SKDP', RJ, ['skdp', 'surat kontrol', 'dalam perawatan klinik', 'kontrol'], 90, null],
  ['L-SPRI', 'REF', 'Surat Perintah Rawat Inap (SPRI)', 'Dikelola di fitur Surat Kontrol & SPRI.', 'Rawat Jalan', 'NORMAL', ['RJ', 'IGD'], 'DOCTOR', false, false, false, 'SPRI', RJ, ['spri', 'perintah rawat inap', 'mondok'], 91, null],
];
