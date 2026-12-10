/* PPI Integrated — Pencegahan & Pengendalian Infeksi (Blueprint Final PPI Integrated RSUD R.T. Notopuro v1.0, 10 Des 2026).
   Acuan: Permenkes 27/2017 (Pedoman PPI di Fasyankes), KMK HK.01.07/MENKES/1596/2024 (Standar Akreditasi RS, bab PPI & PMKP),
   Permenkes 24/2022 (Rekam Medis). Definisi kasus, numerator/denominator & bundle WAJIB disahkan Komite PPI (bab 20) —
   seed di bawah adalah baseline dari "Prototipe Integrasi Surveilans PPI di EHR" (formulir manual RS) dan dapat diubah via Konfigurasi.
   Prinsip (ADR-001/002/006): PPI = bounded context; TIDAK membuat master pasien, diagnosis, TTV, tindakan, lab, obat, lokasi.
   - pasien/episode: reg.patient / reg.encounter          - TTV: cws.vital_sign          - diagnosis: cws.diagnosis
   - lab/kultur/radiologi: cws.result (+ service_order)    - antibiotik: cws.prescription_item (ATC J01)
   - operasi: orms.surgical_case / orms.procedure (IBS)   - lokasi/bed & isolasi: rwm.assignment / rwm.room
   PPI hanya menyimpan data domain: episode paparan, monitoring/bundle, kandidat, validasi, tindak lanjut, audit program, indikator. */
export const PPI_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS ppi;

-- Master jenis surveilans & program (configurable, FR-013)
CREATE TABLE IF NOT EXISTS ppi.surv_type (
  code varchar(10) PRIMARY KEY, name varchar(120) NOT NULL, short varchar(30) NOT NULL, menu_label varchar(80) NOT NULL DEFAULT '',
  kind varchar(10) NOT NULL CHECK (kind IN ('DEVICE','PROCEDURE','CONDITION','PROGRAM')),
  description text NOT NULL DEFAULT '', start_label varchar(60) NOT NULL DEFAULT 'Pasang alat', end_label varchar(60) NOT NULL DEFAULT 'Lepas alat',
  denominator varchar(14) NOT NULL DEFAULT 'DEVICE_DAYS' CHECK (denominator IN ('DEVICE_DAYS','PROCEDURES','PATIENT_DAYS','OBSERVATIONS')),
  multiplier integer NOT NULL DEFAULT 1000, phases text[] NOT NULL DEFAULT '{}', classes jsonb NOT NULL DEFAULT '[]'::jsonb,
  max_days smallint, color varchar(9) NOT NULL DEFAULT '#2563eb', icon varchar(30) NOT NULL DEFAULT 'ShieldPlus', sort smallint NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Form dinamis berversi per jenis & fase (FR-006, BR-015). Perubahan = versi baru; penilaian lama tetap merujuk versinya.
CREATE TABLE IF NOT EXISTS ppi.form_def (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type_code varchar(10) NOT NULL REFERENCES ppi.surv_type(code),
  phase varchar(10) NOT NULL CHECK (phase IN ('insert','pre','durante','daily','audit')), version integer NOT NULL DEFAULT 1,
  title varchar(160) NOT NULL, items jsonb NOT NULL DEFAULT '[]'::jsonb,
  status varchar(8) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','RETIRED')), effective_from date, note text NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  approval_ref varchar(200) NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (type_code, phase, version));
CREATE UNIQUE INDEX IF NOT EXISTS uq_ppi_form_active ON ppi.form_def (type_code, phase) WHERE status = 'ACTIVE';

-- Rules engine trigger kandidat (ADR-005): logika JSON berversi, bukan hard-code. Kandidat ≠ diagnosis (BR-005).
CREATE TABLE IF NOT EXISTS ppi.rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type_code varchar(10) NOT NULL REFERENCES ppi.surv_type(code), code varchar(30) NOT NULL,
  name varchar(200) NOT NULL, logic jsonb NOT NULL, severity varchar(8) NOT NULL DEFAULT 'SEDANG' CHECK (severity IN ('RENDAH','SEDANG','TINGGI')),
  version integer NOT NULL DEFAULT 1, status varchar(8) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','INACTIVE')),
  effective_from date NOT NULL DEFAULT CURRENT_DATE, source text NOT NULL DEFAULT '', approval_ref varchar(200) NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(), UNIQUE (type_code, code, version));

-- Episode surveilans / paparan (exposure). Mulai hanya dari dokumentasi PELAKSANAAN (BR-002), bukan order.
CREATE TABLE IF NOT EXISTS ppi.episode (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), type_code varchar(10) NOT NULL REFERENCES ppi.surv_type(code),
  status varchar(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','CLOSED','CANCELLED')),
  start_at timestamptz NOT NULL, end_at timestamptz, followup_until date,
  source varchar(10) NOT NULL DEFAULT 'RME' CHECK (source IN ('RME','ORMS')), source_ref varchar(80),
  unit_label varchar(160) NOT NULL DEFAULT '', detail jsonb NOT NULL DEFAULT '{}'::jsonb, form_id uuid REFERENCES ppi.form_def(id),
  bundle_eligible smallint NOT NULL DEFAULT 0, bundle_met smallint NOT NULL DEFAULT 0, close_reason varchar(300),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, closed_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at IS NULL OR end_at >= start_at));
CREATE UNIQUE INDEX IF NOT EXISTS uq_ppi_episode_src ON ppi.episode (type_code, source, source_ref) WHERE source_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_ppi_episode_enc ON ppi.episode (patient_id, encounter_id, type_code, status);
CREATE INDEX IF NOT EXISTS ix_ppi_episode_time ON ppi.episode (start_at, end_at);

-- Monitoring harian / fase (pra, durante, pasca) — satu catatan final per episode·fase·tanggal
CREATE TABLE IF NOT EXISTS ppi.monitoring (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), episode_id uuid NOT NULL REFERENCES ppi.episode(id), form_id uuid NOT NULL REFERENCES ppi.form_def(id),
  phase varchar(10) NOT NULL, obs_date date NOT NULL, answers jsonb NOT NULL DEFAULT '{}'::jsonb, auto jsonb NOT NULL DEFAULT '{}'::jsonb,
  bundle_eligible smallint NOT NULL DEFAULT 0, bundle_met smallint NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ERROR')), error_reason varchar(300),
  author_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_ppi_mon_day ON ppi.monitoring (episode_id, phase, obs_date) WHERE status = 'FINAL';
CREATE INDEX IF NOT EXISTS ix_ppi_mon_date ON ppi.monitoring (obs_date);

-- Kandidat HAIs (antrean validasi IPCN). Satu kandidat per episode·aturan; masuk numerator HANYA bila CONFIRMED.
CREATE TABLE IF NOT EXISTS ppi.candidate (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), episode_id uuid NOT NULL REFERENCES ppi.episode(id), rule_id uuid REFERENCES ppi.rule(id),
  rule_code varchar(30) NOT NULL, trigger jsonb NOT NULL DEFAULT '{}'::jsonb, severity varchar(8) NOT NULL DEFAULT 'SEDANG',
  detected_at timestamptz NOT NULL DEFAULT now(), event_date date NOT NULL DEFAULT CURRENT_DATE,
  status varchar(16) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','PENDING_EVIDENCE','CONFIRMED','NOT_CASE')),
  classification varchar(60), site varchar(80), unit_label varchar(160) NOT NULL DEFAULT '', rationale text, def_ref varchar(200),
  decided_by integer REFERENCES users(id) ON DELETE SET NULL, decided_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (episode_id, rule_code));
CREATE INDEX IF NOT EXISTS ix_ppi_cand_queue ON ppi.candidate (status, detected_at);

-- Investigasi & rencana tindak lanjut (CAPA) — terhubung ke kandidat/kasus atau temuan audit/unit (FR-010)
CREATE TABLE IF NOT EXISTS ppi.action (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(20) NOT NULL UNIQUE, candidate_id uuid REFERENCES ppi.candidate(id),
  type_code varchar(10) REFERENCES ppi.surv_type(code), unit_label varchar(160) NOT NULL DEFAULT '', title varchar(200) NOT NULL,
  analysis text NOT NULL DEFAULT '', recommendation text NOT NULL DEFAULT '', pic varchar(120) NOT NULL DEFAULT '', due_date date,
  status varchar(12) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','IN_PROGRESS','DONE','VERIFIED','CANCELLED')),
  result text NOT NULL DEFAULT '', effective varchar(10) CHECK (effective IS NULL OR effective IN ('YA','SEBAGIAN','TIDAK')),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ppi_action_status ON ppi.action (status, due_date);

-- Audit program PPI (kebersihan tangan, APD, dll.) — satu baris = satu observasi/sesi; form dinamis fase 'audit'
CREATE TABLE IF NOT EXISTS ppi.audit_obs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), type_code varchar(10) NOT NULL REFERENCES ppi.surv_type(code), form_id uuid NOT NULL REFERENCES ppi.form_def(id),
  unit_label varchar(160) NOT NULL, observed_at timestamptz NOT NULL DEFAULT now(), answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  bundle_eligible smallint NOT NULL DEFAULT 0, bundle_met smallint NOT NULL DEFAULT 0, note text NOT NULL DEFAULT '',
  status varchar(8) NOT NULL DEFAULT 'FINAL' CHECK (status IN ('FINAL','ERROR')),
  observer_id integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ppi_audit ON ppi.audit_obs (type_code, observed_at);

-- Definisi indikator (BR-008/015) & penguncian periode laporan (BR-013)
CREATE TABLE IF NOT EXISTS ppi.indicator_def (
  code varchar(20) PRIMARY KEY, name varchar(160) NOT NULL, type_code varchar(10) REFERENCES ppi.surv_type(code),
  measure varchar(10) NOT NULL CHECK (measure IN ('RATE','DUR','BUNDLE','AUDIT')), numerator text NOT NULL, denominator text NOT NULL,
  multiplier integer NOT NULL DEFAULT 1000, unit varchar(30) NOT NULL DEFAULT '‰', target numeric, direction varchar(6) NOT NULL DEFAULT 'lower' CHECK (direction IN ('lower','higher')),
  version integer NOT NULL DEFAULT 1, approval_ref varchar(200) NOT NULL DEFAULT '', sort smallint NOT NULL DEFAULT 0, active boolean NOT NULL DEFAULT true,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS ppi.period_lock (
  period char(7) PRIMARY KEY, snapshot jsonb NOT NULL, note text NOT NULL DEFAULT '', locked_by integer REFERENCES users(id) ON DELETE SET NULL, locked_at timestamptz NOT NULL DEFAULT now(),
  revision integer NOT NULL DEFAULT 0);

-- Parameter (ambang klinis & pemetaan kode lab) — satu baris, diubah lewat Konfigurasi
CREATE TABLE IF NOT EXISTS ppi.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Jejak audit append-only (BR-007): perubahan status, validasi, konfigurasi, penguncian periode
CREATE TABLE IF NOT EXISTS ppi.log (
  id bigserial PRIMARY KEY, actor_id integer REFERENCES users(id) ON DELETE SET NULL, entity varchar(20) NOT NULL, entity_id varchar(60),
  action varchar(30) NOT NULL, old_value jsonb, new_value jsonb, reason text, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ppi_log_entity ON ppi.log (entity, entity_id, at);
CREATE OR REPLACE FUNCTION ppi.log_lock() RETURNS trigger LANGUAGE plpgsql AS $f$ BEGIN RAISE EXCEPTION 'Jejak PPI bersifat append-only'; END $f$;
CREATE OR REPLACE TRIGGER ppi_log_lock BEFORE UPDATE OR DELETE ON ppi.log FOR EACH ROW EXECUTE FUNCTION ppi.log_lock();
`;

/* Ambang klinis & pemetaan kode layanan penunjang (cws.service) — dapat diubah Komite PPI lewat Konfigurasi */
export const PPI_SETTING = {
  fever: 38, hypothermia: 36, hypothermia_hap: 36.5, wbc_high: 12, wbc_low: 4, spo2_low: 94, sbp_low: 90, hr_low: 60, gds_high: 200,
  ido_followup_days: 30, ido_implant_days: 90, monitor_window_h: 24,
  lab: { wbc: 'PK-WBC', alb: 'PK-ALB', gds: 'PK-GDS', cult_blood: 'MB-KDARAH', cult_urine: 'MB-KURIN', cult_sputum: 'MB-KSPUT', thorax: 'RAD-THPA,RAD-THAP,RAD-CTTH' },
  culture_positive: 'positif|tumbuh|growth|isolat|ditemukan', culture_negative: 'tidak tumbuh|tidak ditemukan|steril|negatif|no growth',
};

/* [code, name, short, menu_label, kind, description, start_label, end_label, denominator, multiplier, phases, classes, max_days, color, icon, sort] */
export const PPI_TYPES = [
  ['IDO', 'Infeksi Daerah Operasi (IDO)', 'IDO', 'Rekapitulasi IDO', 'PROCEDURE', 'Pengkajian risiko dan surveilans infeksi pada daerah operasi (pra, durante, pasca operasi).', 'Tanggal operasi', 'Akhir follow-up',
    'PROCEDURES', 100, ['pre', 'durante', 'daily'], [{ k: 'superfisial', l: 'Superfisial (insisi)' }, { k: 'dalam', l: 'Dalam (fascia/otot)' }, { k: 'organ', l: 'Organ/rongga', sites: ['Saluran gastrointestinal', 'Intra-abdominal', 'Sendi/bursa', 'Vaginal cuff', 'Saluran genital perempuan', 'Endokardium', 'Peri/miokardium', 'Lainnya'] }], null, '#2563eb', 'Scissors', 10],
  ['PHLEB', 'Pemasangan Infus (Phlebitis)', 'Phlebitis', 'Rekapitulasi Phlebitis', 'DEVICE', 'Pengkajian risiko dan surveilans phlebitis pada pemasangan kateter intravena perifer.', 'Pasang infus', 'Lepas infus',
    'DEVICE_DAYS', 1000, ['insert', 'daily'], [], 3, '#16a34a', 'Syringe', 20],
  ['IAD', 'Pemasangan CVC/CDL (IAD)', 'IAD', 'Rekapitulasi IAD', 'DEVICE', 'Pengkajian risiko dan surveilans infeksi aliran darah terkait CVC/CDL (definisi operasional IAD/CLABSI sesuai keputusan Komite PPI).', 'Pasang CVC', 'Lepas CVC',
    'DEVICE_DAYS', 1000, ['insert', 'daily'], [{ k: 'clabsi', l: 'IAD terkait kateter sentral (CLABSI)' }, { k: 'iad_lain', l: 'IAD terkait akses intravaskular lain' }], null, '#7c3aed', 'Cable', 30],
  ['VAP', 'Pemasangan Ventilator (VAP)', 'VAP', 'Rekapitulasi VAP', 'DEVICE', 'Pengkajian risiko dan surveilans pneumonia terkait ventilator (VAE: VAC → IVAC → VAP).', 'Intubasi', 'Ekstubasi',
    'DEVICE_DAYS', 1000, ['insert', 'daily'], [{ k: 'vac', l: 'VAC' }, { k: 'ivac', l: 'IVAC' }, { k: 'vap', l: 'VAP (pneumonia)' }], null, '#0891b2', 'Wind', 40],
  ['HAP', 'Tirah Baring Total (HAP)', 'HAP', 'Rekapitulasi HAP', 'CONDITION', 'Pengkajian risiko dan surveilans pneumonia didapat di rumah sakit pada pasien tirah baring total.', 'Mulai tirah baring', 'Akhir tirah baring',
    'DEVICE_DAYS', 1000, ['insert', 'daily'], [], null, '#ea580c', 'BedDouble', 50],
  ['CAUTI', 'Pemasangan Kateter Urine (CAUTI)', 'CAUTI', 'Rekapitulasi CAUTI', 'DEVICE', 'Pengkajian risiko dan surveilans infeksi saluran kemih terkait kateter urine menetap.', 'Pasang kateter', 'Lepas kateter',
    'DEVICE_DAYS', 1000, ['insert', 'daily'], [], null, '#db2777', 'Droplets', 60],
  ['HH', 'Kebersihan Tangan (5 Momen WHO)', 'Hand hygiene', 'Audit Kebersihan Tangan', 'PROGRAM', 'Audit observasi kepatuhan kebersihan tangan petugas pada 5 momen.', '', '', 'OBSERVATIONS', 100, ['audit'], [], null, '#0d9488', 'Hand', 70],
  ['APD', 'Penggunaan APD', 'APD', 'Audit APD', 'PROGRAM', 'Audit observasi kepatuhan penggunaan alat pelindung diri sesuai indikasi.', '', '', 'OBSERVATIONS', 100, ['audit'], [], null, '#4f46e5', 'HardHat', 80],
];

/* Item form: { k, l, g (grup), t, o (opsi), u (satuan), src (sumber otomatis), b (bundle: true | {good:[..], na:[..]}), h (bantuan) }
   t: yn (ya/tidak) · choice · multi · num · text · datetime · time.  b → komponen bundle (patuh bila jawaban ∈ good; na → tidak eligible). */
const YN = ['ya', 'tidak'];
const B = (k, l, g = 'Elemen bundle', extra = {}) => ({ k, l, g, t: 'yn', b: { good: ['ya'], na: ['na'] }, na: true, ...extra });
const S = (k, l, g, src) => ({ k, l, g, t: 'yn', ...(src ? { src } : {}) });
const C = (k, l, o, g, extra = {}) => ({ k, l, g, t: 'choice', o, ...extra });
const M = (k, l, o, g, extra = {}) => ({ k, l, g, t: 'multi', o, ...extra });
const N = (k, l, u, g, extra = {}) => ({ k, l, g, t: 'num', u, ...extra });
const T = (k, l, g, extra = {}) => ({ k, l, g, t: 'text', ...extra });

export const PPI_FORMS = [
  ['IDO', 'pre', 'Monitoring IDO — Pra operasi', [
    { k: 'tgl_mrs', l: 'Tanggal MRS', g: 'Data pasien', t: 'datetime', src: 'enc.arrival' },
    { k: 'tgl_operasi', l: 'Tanggal operasi', g: 'Data pasien', t: 'datetime', src: 'orms.date' },
    T('diagnosa', 'Diagnosa', 'Data pasien', { src: 'dx.primary' }),
    C('asa', 'ASA score', ['1', '2', '3', '4', '5'], 'Data pasien', { src: 'orms.asa' }),
    N('bb', 'Berat badan', 'kg', 'Faktor risiko', { src: 'vital.weight' }),
    C('gula_darah', 'Gula darah', ['> 200', '≤ 200'], 'Faktor risiko', { src: 'lab.gds_cat' }),
    C('suhu', 'Suhu tubuh pasien', ['≥ 38 °C', '< 38 °C'], 'Faktor risiko', { src: 'vital.temp_cat38' }),
    N('albumin', 'Albumin', 'g/dL', 'Faktor risiko', { src: 'lab.alb' }),
    C('merokok', 'Merokok', YN, 'Faktor risiko'),
    C('steroid', 'Steroid jangka panjang', YN, 'Faktor risiko'),
    C('radioterapi', 'Riwayat radioterapi', YN, 'Faktor risiko'),
    M('penyerta', 'Penyakit penyerta saat ini', ['DM', 'Hipertensi', 'GGK', 'Tidak ada'], 'Faktor risiko', { src: 'dx.comorb' }),
    M('infeksi_lain', 'Penyakit infeksi lain', ['Infeksi kulit', 'Infeksi mulut/gigi', 'Infeksi mata', 'Infeksi THT', 'Infeksi paru', 'Infeksi GI tract', 'Lainnya'], 'Faktor risiko'),
    C('mrsa', 'Skrining MRSA', YN, 'Persiapan'), C('mrsa_hasil', 'Hasil skrining MRSA', ['(+)', '(-)'], 'Persiapan', { when: { k: 'mrsa', v: 'ya' } }),
    C('mech_bowel', 'Mechanical bowel preparation', YN, 'Persiapan'),
    C('pencukuran', 'Pencukuran', ['Clipper', 'Silet/razor', 'Tidak dicukur'], 'Elemen bundle', { b: { good: ['Clipper', 'Tidak dicukur'] } }),
    { k: 'waktu_cukur', l: 'Waktu pencukuran', g: 'Elemen bundle', t: 'time', when: { k: 'pencukuran', v: ['Clipper', 'Silet/razor'] } },
    C('mandi', 'Mandi sebelum operasi', ['Chlorhexidine bodywash', 'Sabun lain', 'Tidak mandi'], 'Elemen bundle', { b: { good: ['Chlorhexidine bodywash', 'Sabun lain'] } }),
  ]],
  ['IDO', 'durante', 'Monitoring IDO — Durante operasi', [
    T('prosedur', 'Prosedur operasi', 'Operasi', { src: 'orms.procedure' }),
    T('ruang', 'Ruang operasi', 'Operasi', { src: 'orms.room' }),
    C('jenis_operasi', 'Jenis operasi', ['Elektif', 'Darurat'], 'Operasi', { src: 'orms.urgency' }),
    C('kualifikasi', 'Kualifikasi dokter bedah', ['Spesialis', 'Associate specialist/PPDS', 'Konsultan', 'Lainnya'], 'Operasi'),
    C('klasifikasi_luka', 'Klasifikasi luka', ['Bersih', 'Bersih terkontaminasi', 'Kontaminasi', 'Kotor'], 'Operasi'),
    N('lama_operasi', 'Lama operasi', 'menit', 'Operasi', { src: 'orms.duration' }),
    C('multiprosedur', 'Multiprosedur dengan insisi yang sama', YN, 'Operasi'),
    C('trauma', 'Operasi karena trauma', YN, 'Operasi'),
    C('ab_profilaksis', 'Antibiotik profilaksis ≤ 60 menit sebelum insisi', ['ya', 'tidak', 'na'], 'Elemen bundle', { b: { good: ['ya'], na: ['na'] }, src: 'orms.antibiotic' }),
    T('ab_nama', 'Nama, dosis & jam antibiotik profilaksis', 'Elemen bundle', { when: { k: 'ab_profilaksis', v: 'ya' } }),
    C('antiseptik', 'Antiseptik kulit', ['Chlorhexidine 2%', 'Povidone iodine 10%', 'Alkohol 70%', 'Lainnya'], 'Elemen bundle', { b: { good: ['Chlorhexidine 2%', 'Povidone iodine 10%', 'Alkohol 70%'] } }),
    C('indikator_steril', 'Indikator instrumen/alat steril', ['Internal', 'External', 'Tidak ada'], 'Elemen bundle', { b: { good: ['Internal', 'External'] } }),
    C('implant', 'Implan', YN, 'Implan & alat'), T('implant_jenis', 'Jenis implan', 'Implan & alat', { when: { k: 'implant', v: 'ya' } }),
    C('cssd', 'Sterilisasi implan di CSSD', ['ya', 'tidak'], 'Implan & alat', { when: { k: 'implant', v: 'ya' } }),
    C('reuse', 'Penggunaan alat reuse', YN, 'Implan & alat'), T('reuse_jenis', 'Jenis alat reuse & reuse ke-', 'Implan & alat', { when: { k: 'reuse', v: 'ya' } }),
    C('ab_tambahan', 'Antibiotik tambahan saat operasi', YN, 'Implan & alat'),
    C('tekanan_udara', 'Tekanan udara OK', ['(+)', '(-)'], 'Lingkungan kamar operasi'), N('tekanan_pa', 'Tekanan udara', 'Pascal', 'Lingkungan kamar operasi'),
    C('jamur_ac', 'Jamur AC OK', ['(+)', '(-)'], 'Lingkungan kamar operasi'),
    N('suhu_ok', 'Suhu ruang OK', '°C', 'Lingkungan kamar operasi'), N('kelembaban_ok', 'Kelembaban ruang OK', '%', 'Lingkungan kamar operasi'),
    N('ach', 'Sirkulasi udara OK (ACH)', 'x/jam', 'Lingkungan kamar operasi'), N('air_count', 'Air count OK', 'CFU/m³', 'Lingkungan kamar operasi'),
    N('jumlah_petugas', 'Jumlah petugas di OK', 'orang', 'Lingkungan kamar operasi'),
  ]],
  ['IDO', 'daily', 'Monitoring IDO — Pasca operasi (harian)', [
    C('rawat_luka', 'Rawat luka', ['ya', 'tidak', 'na'], 'Tindakan'),
    C('dressing', 'Dressing luka', ['Transparan', 'Kassa hypavix', 'Tidak diganti'], 'Tindakan'),
    B('teknik_aseptik', 'Teknik aseptik saat perawatan luka', 'Elemen bundle'), B('instrumen_steril', 'Instrumen steril', 'Elemen bundle'),
    C('drain', 'Drain', ['Tidak ada', 'Tertutup', 'Terbuka'], 'Tindakan'), C('aff_drain', 'Aff drain hari ini', ['tidak', 'Oleh perawat', 'Oleh dokter'], 'Tindakan'),
    C('angkat_jahitan', 'Angkat jahitan', YN, 'Tindakan'),
    T('antibiotik', 'Antibiotik yang diberikan', 'Tindakan', { src: 'rx.antibiotic' }),
    S('drainase_purulen', 'Drainase purulen', 'Tanda & gejala IDO'),
    S('kultur_pos', 'Teridentifikasi mikroorganisme pada kultur', 'Tanda & gejala IDO'),
    S('dibuka_bedah', 'Luka operasi sengaja dibuka oleh ahli bedah', 'Tanda & gejala IDO'),
    S('dehiscens', 'Luka terbuka / dehiscens', 'Tanda & gejala IDO'),
    S('nyeri', 'Nyeri', 'Tanda & gejala IDO'), S('bengkak', 'Bengkak terlokalisir', 'Tanda & gejala IDO'), S('eritema', 'Eritema / kemerahan', 'Tanda & gejala IDO'),
    S('demam', 'Panas / demam (suhu > 38 °C)', 'Tanda & gejala IDO', 'vital.fever'),
    S('dx_dokter', 'Diagnosa dokter: SSI/IDO', 'Tanda & gejala IDO'),
    S('abses', 'Abses saat re-operasi / pemeriksaan radiologi/PA', 'Tanda & gejala IDO'),
  ]],
  ['PHLEB', 'insert', 'Pemasangan kateter IV perifer', [
    C('lokasi', 'Lokasi pemasangan', ['Mediana cubiti', 'Cephalic', 'Metacarpal', 'Basilica', 'Median antebrachial', 'Lainnya'], 'Alat'),
    C('nomor', 'No. IV kateter', ['26', '24', '22', '20', '18', '16'], 'Alat'),
    C('cairan', 'Jenis cairan', ['Isotonis (250–375 mOsm/L)', 'Hipertonis (> 375 mOsm/L)', 'Hipotonis (< 250 mOsm/L)', 'Lain-lain'], 'Alat'),
    B('cuci_tangan', 'Cuci tangan sebelum prosedur aseptik'), B('teknik_aseptik', 'Pemasangan dengan teknik aseptik'), B('alkohol', 'Antiseptik kulit dengan alkohol 70%'),
  ]],
  ['PHLEB', 'daily', 'Monitoring harian infus perifer', [
    B('cuci_tangan', 'Cuci tangan sebelum prosedur aseptik'), B('port', 'Teknik aseptik saat injeksi (disinfeksi port injeksi)'),
    B('dressing', 'Dressing steril (fiksasi baik, tidak mengelupas, bersih, transparan)'), B('jarum_udara', 'Tidak memasang jarum udara pada plabot'),
    C('vip', 'Visual Infusion Phlebitis (VIP) score', ['0', '1', '2', '3', '4', '5'], 'VIP score', { h: '0 jalur IV sehat · 1 salah satu tanda: nyeri/kemerahan ringan · 2 dua dari: nyeri, kemerahan, bengkak · 3 nyeri sepanjang kanul, kemerahan, indurasi · 4 + teraba vena cord · 5 + pireksia (demam)' }),
    C('cairan', 'Jenis cairan saat ini', ['Isotonis', 'Hipertonis', 'Hipotonis', 'Lain-lain'], 'Alat'),
  ]],
  ['IAD', 'insert', 'Pemasangan CVC/CDL', [
    C('lokasi', 'Lokasi', ['Subclavia', 'Jugularis', 'Femoralis', 'Lainnya'], 'Alat'), C('nomor', 'No. CVC', ['12', '7', '5', '4', '3', 'Lainnya'], 'Alat'),
    C('jenis', 'Jenis CVC', ['4 lumen', '3 lumen', '2 lumen', '1 lumen'], 'Alat'),
    B('hand_hygiene', 'Hand hygiene'), B('barrier', 'Maximal sterile barrier precaution (tutup kepala, masker, gaun steril, sarung tangan steril, duk besar steril)'),
    B('chg', 'Antiseptik kulit dengan chlorhexidine 2% dan alkohol 70%'), B('lokasi_tepat', 'Lokasi insersi tepat (hindari femoral bila memungkinkan)'),
  ]],
  ['IAD', 'daily', 'Monitoring harian CVC/CDL', [
    B('hand_hygiene', 'Hand hygiene'), B('hub', 'Disinfeksi HUB (akses port) CVC'), B('dressing', 'Dressing steril transparan, semipermeable'),
    B('infus_set', 'Ganti infus set/blood set setelah pemberian'), C('spoel', 'Spoel', ['PZ', 'Heparin', 'Tidak'], 'Elemen bundle'),
    S('kultur_darah', 'Kultur darah positif (≥ 1 kultur darah)', 'Gejala IAD', 'lab.cult_blood'),
    S('demam', 'Demam (> 38 °C)', 'Gejala IAD', 'vital.fever'), S('hipotermi', 'Hipotermi (< 36 °C)', 'Gejala IAD', 'vital.hypo'),
    S('menggigil', 'Menggigil', 'Gejala IAD'), S('apneu', 'Apneu', 'Gejala IAD'), S('hipotensi', 'Hipotensi', 'Gejala IAD', 'vital.hypotension'), S('bradikardi', 'Bradikardi', 'Gejala IAD', 'vital.brady'),
  ]],
  ['VAP', 'insert', 'Intubasi / pemasangan ventilator', [
    C('jalan_napas', 'Jalan napas buatan', ['ETT oral', 'ETT nasal', 'Trakeostomi'], 'Alat'), N('ukuran', 'Ukuran', 'mm', 'Alat'),
    B('hand_hygiene', 'Hand hygiene'), B('aseptik', 'Intubasi dengan teknik aseptik'),
  ]],
  ['VAP', 'daily', 'Monitoring harian pasien dengan ventilator', [
    B('hand_hygiene', 'Hand hygiene'), B('hob', 'Posisi kepala / head of bed (HOB) 30–45°'), B('oral', 'Oral hygiene (4×/hari chlorhexidine 0,2%, sikat gigi tiap 12 jam)'),
    B('sekresi', 'Manajemen sekresi (kateter suction sekali pakai/closed system)'), B('sedasi', 'Daily sedation vacation (pengkajian sedasi)'),
    B('wean', 'Daily assessment of readiness to wean (penyapihan)'), B('sbt', 'Daily spontaneous breathing trial'),
    B('pud', 'Peptic ulcer drug profilaksis'), B('dvt', 'Deep vein thrombosis (DVT) profilaksis'),
    N('peep_min', 'Nilai PEEPmin (terendah harian)', 'cmH₂O', 'Ventilator associated event'), N('fio2_min', 'Nilai FiO₂min (terendah harian)', '%', 'Ventilator associated event'),
    S('stabil', 'Selama ≥ 2 hari PEEPmin/FiO₂min harian stabil atau turun (periode stabil)', 'Ventilator associated event'),
    S('vac_naik', 'Setelah periode stabil, PEEPmin naik ≥ 3 cmH₂O atau FiO₂min naik ≥ 20 poin selama ≥ 2 hari', 'Ventilator associated event'),
    C('suhu', 'Suhu tubuh', ['36–38 °C', '> 38 °C', '< 36 °C'], 'IVAC', { src: 'vital.temp_cat' }),
    C('leukosit', 'Leukosit', ['4.000–11.999/mm³', '≥ 12.000/mm³', '≤ 4.000/mm³'], 'IVAC', { src: 'lab.wbc_cat' }),
    T('antibiotik', 'Antibiotik yang diberikan', 'IVAC', { src: 'rx.antibiotic' }),
    S('ab_baru', 'Antibiotik baru dimulai & dilanjutkan ≥ 4 hari', 'IVAC'),
    C('sputum', 'Sekresi trakea (sputum)', ['Tidak ada/non-purulen', 'Purulen'], 'VAP'),
    S('kultur_sputum', 'Kultur sputum/aspirat trakea positif', 'VAP', 'lab.cult_sputum'),
  ]],
  ['HAP', 'insert', 'Mulai tirah baring total', [
    T('alasan', 'Alasan tirah baring total', 'Kondisi'), C('kesadaran', 'Kesadaran', ['Compos mentis', 'Apatis/somnolen', 'Sopor/koma'], 'Kondisi'),
  ]],
  ['HAP', 'daily', 'Monitoring harian HAP', [
    B('hand_hygiene', 'Hand hygiene'), B('aseptik', 'Melaksanakan prosedur secara aseptik'), B('hob', 'Posisi pasien / head of bed (HOB) 30–45°'),
    B('mobilisasi', 'Mobilisasi dini (miring kanan-kiri)'), B('apd', 'Gunakan APD sesuai indikasi'), B('peralatan', 'Peralatan dibersihkan / didisinfeksi'),
    S('demam', 'Demam (> 38 °C)', 'Gejala klinis', 'vital.fever'), S('hipotermia', 'Hipotermia (< 36,5 °C)', 'Gejala klinis', 'vital.hypo_hap'),
    S('sputum', 'Onset baru sputum purulen', 'Gejala klinis'), S('dyspnea', 'Dyspnea / tachypnea / onset baru atau batuk memburuk', 'Gejala klinis'),
    S('rales', 'Suara napas rales / bronchial', 'Gejala klinis'), S('desaturasi', 'Desaturasi O₂ (PaO₂/FiO₂ ≤ 240)', 'Gejala klinis'),
    S('spo2', 'Saturasi O₂ < 94%', 'Gejala klinis', 'vital.spo2_low'),
    S('bradi_bayi', 'Bradikardi < 100 x/menit (bayi ≤ 1 tahun)', 'Gejala klinis'), S('takikardi_bayi', 'Takikardi > 170 x/menit (bayi ≤ 1 tahun)', 'Gejala klinis'),
    S('infiltrat', 'Infiltrat baru/progresif dan persisten', 'Foto thorax'), S('konsolidasi', 'Konsolidasi', 'Foto thorax'), S('kavitasi', 'Kavitasi', 'Foto thorax'),
    S('pneumatocele', 'Pneumatoceles pada bayi ≤ 1 tahun', 'Foto thorax'),
    S('kultur_sputum', 'Ada pertumbuhan kuman pada kultur sputum', 'Hasil lab / kultur', 'lab.cult_sputum'),
    S('leukopenia', 'Leukopenia (≤ 4.000)', 'Hasil lab / kultur', 'lab.wbc_low'), S('leukositosis', 'Leukositosis (≥ 12.000; bayi ≥ 15.000)', 'Hasil lab / kultur', 'lab.wbc_high'),
  ]],
  ['CAUTI', 'insert', 'Pemasangan kateter urine menetap', [
    M('indikasi', 'Indikasi', ['Retensi urin akut', 'Obstruksi outlet', 'Perioperatif', 'Pengukuran/balance cairan', 'Lain-lain'], 'Alat'),
    C('nomor', 'Nomor kateter', ['6', '8', '10', '12', '14', '16', '18', '20', '22', '24'], 'Alat'), C('jenis', 'Jenis kateter', ['2 way', '3 way'], 'Alat'),
    B('hand_hygiene', 'Hand hygiene'), B('aseptik', 'Pemasangan/insersi dengan teknik aseptik (sarung tangan steril, duk steril)'),
    B('periuretral', 'Periuretral cleaning dengan antiseptik/cairan steril sebelum insersi'), B('gel', 'Gel lubrikasi steril (single use)'),
  ]],
  ['CAUTI', 'daily', 'Monitoring harian kateter urine', [
    B('hand_hygiene', 'Hand hygiene'), B('fiksasi', 'Fiksasi kateter benar dan kuat'), B('aliran', 'Aliran urin lancar (tidak ada kinking)'),
    B('urine_bag', 'Urine bag di bawah bladder dan tidak menyentuh lantai'), B('klem', 'Tidak dilakukan bladder training dengan klem'),
    B('closed', 'Tidak membuka sambungan kateter dan selang urine bag (closed system)'), B('meatal', 'Meatal care dengan sabun dan air'),
    B('gelas_ukur', 'Gelas ukur terpisah antar pasien'), B('indikasi', 'Masih ada indikasi pemakaian kateter urine'),
    S('demam', 'Demam (> 38 °C)', 'Gejala ISK', 'vital.fever'), S('suprapubik', 'Nyeri suprapubik', 'Gejala ISK'), S('urgency', 'Urinary urgency', 'Gejala ISK'),
    S('frequency', 'Urinary frequency', 'Gejala ISK'), S('dysuria', 'Dysuria', 'Gejala ISK'), S('cva', 'Nyeri costovertebral angle', 'Gejala ISK'),
    S('kultur_urin', 'Kultur urine positif (≥ 10⁵ CFU/ml)', 'Gejala ISK', 'lab.cult_urine'), S('pyuria', 'Pyuria (≥ 10 leukosit urin)', 'Gejala ISK'),
  ]],
  ['HH', 'audit', 'Audit kebersihan tangan (5 momen WHO)', [
    C('profesi', 'Profesi yang diamati', ['Dokter', 'Perawat/bidan', 'Penunjang', 'Mahasiswa/PPDS', 'Lainnya'], 'Observasi'),
    C('momen', 'Momen', ['1. Sebelum kontak pasien', '2. Sebelum tindakan aseptik', '3. Setelah terpapar cairan tubuh', '4. Setelah kontak pasien', '5. Setelah kontak lingkungan pasien'], 'Observasi'),
    C('tindakan', 'Kebersihan tangan dilakukan', ['Handrub', 'Handwash', 'Tidak dilakukan'], 'Kepatuhan', { b: { good: ['Handrub', 'Handwash'] } }),
    C('teknik', 'Teknik 6 langkah benar', ['ya', 'tidak', 'na'], 'Kepatuhan', { b: { good: ['ya'], na: ['na'] }, when: { k: 'tindakan', v: ['Handrub', 'Handwash'] } }),
    C('sarung_tangan', 'Sarung tangan dipakai sebagai pengganti kebersihan tangan', YN, 'Kepatuhan'),
  ]],
  ['APD', 'audit', 'Audit penggunaan APD', [
    C('profesi', 'Profesi yang diamati', ['Dokter', 'Perawat/bidan', 'Penunjang', 'Petugas kebersihan', 'Lainnya'], 'Observasi'),
    C('kegiatan', 'Kegiatan / indikasi', ['Kontak pasien rutin', 'Tindakan berisiko percikan', 'Ruang isolasi kontak', 'Ruang isolasi droplet', 'Ruang isolasi airborne', 'Penanganan limbah/linen'], 'Observasi'),
    B('sesuai_indikasi', 'APD sesuai indikasi/risiko', 'Kepatuhan'), B('urutan_pasang', 'Urutan pemakaian benar', 'Kepatuhan'),
    B('urutan_lepas', 'Urutan pelepasan benar', 'Kepatuhan'), B('buang', 'APD dibuang di tempat yang benar', 'Kepatuhan'), B('hh_setelah', 'Kebersihan tangan setelah melepas APD', 'Kepatuhan'),
  ]],
];

/* Aturan trigger kandidat (logika JSON). Operator: any/all (kunci bernilai "ya"), min {n, of}, eq {k, v}, in {k, v[]}, gte {k, v}, and/or.
   Baseline dari formulir RS + kerangka definisi kasus CDC/NHSN; wajib disahkan Komite PPI sebelum dipakai sebagai definisi resmi. */
export const PPI_RULES = [
  ['IDO', 'IDO-PUS', 'Tanda IDO mayor: drainase purulen, kultur positif, luka dibuka ahli bedah, abses, atau diagnosa dokter', { any: ['drainase_purulen', 'kultur_pos', 'dibuka_bedah', 'abses', 'dx_dokter'] }, 'TINGGI'],
  ['IDO', 'IDO-LOKAL', '≥ 2 tanda inflamasi lokal (nyeri, bengkak, eritema, demam) atau dehiscens', { or: [{ min: { n: 2, of: ['nyeri', 'bengkak', 'eritema', 'demam'] } }, { any: ['dehiscens'] }] }, 'SEDANG'],
  ['PHLEB', 'PHLEB-VIP2', 'VIP score ≥ 2 (tanda awal phlebitis)', { gte: { k: 'vip', v: 2 } }, 'SEDANG'],
  ['IAD', 'IAD-KULTUR', 'Kultur darah positif disertai ≥ 1 gejala sistemik saat CVC terpasang', { and: [{ any: ['kultur_darah'] }, { min: { n: 1, of: ['demam', 'hipotermi', 'menggigil', 'apneu', 'hipotensi', 'bradikardi'] } }] }, 'TINGGI'],
  ['VAP', 'VAP-VAC', 'Ventilator-associated condition: perburukan oksigenasi setelah periode stabil', { any: ['vac_naik'] }, 'SEDANG'],
  ['VAP', 'VAP-IVAC', 'IVAC/VAP: VAC + suhu/leukosit abnormal + antibiotik baru ≥ 4 hari', { and: [{ any: ['vac_naik', 'ab_baru'] }, { or: [{ in: { k: 'suhu', v: ['> 38 °C', '< 36 °C'] } }, { in: { k: 'leukosit', v: ['≥ 12.000/mm³', '≤ 4.000/mm³'] } }] }, { or: [{ any: ['ab_baru', 'kultur_sputum'] }, { eq: { k: 'sputum', v: 'Purulen' } }] }] }, 'TINGGI'],
  ['HAP', 'HAP-KLINIS', 'Pneumonia klinis: gambaran thorax + ≥ 1 tanda sistemik + ≥ 1 tanda respirasi', { and: [{ any: ['infiltrat', 'konsolidasi', 'kavitasi', 'pneumatocele'] }, { min: { n: 1, of: ['demam', 'hipotermia', 'leukopenia', 'leukositosis'] } }, { min: { n: 1, of: ['sputum', 'dyspnea', 'rales', 'desaturasi', 'spo2', 'kultur_sputum'] } }] }, 'TINGGI'],
  ['HAP', 'HAP-AWAL', 'Tanda awal: ≥ 2 gejala klinis/lab tanpa gambaran thorax', { min: { n: 2, of: ['demam', 'hipotermia', 'sputum', 'dyspnea', 'rales', 'desaturasi', 'spo2', 'leukopenia', 'leukositosis', 'kultur_sputum'] } }, 'RENDAH'],
  ['CAUTI', 'CAUTI-KULTUR', 'Kultur urine ≥ 10⁵ CFU/ml disertai ≥ 1 gejala ISK', { and: [{ any: ['kultur_urin'] }, { min: { n: 1, of: ['demam', 'suprapubik', 'urgency', 'frequency', 'dysuria', 'cva'] } }] }, 'TINGGI'],
  ['CAUTI', 'CAUTI-GEJALA', '≥ 2 gejala ISK atau pyuria + gejala (kultur belum ada)', { or: [{ min: { n: 2, of: ['demam', 'suprapubik', 'urgency', 'frequency', 'dysuria', 'cva'] } }, { and: [{ any: ['pyuria'] }, { min: { n: 1, of: ['demam', 'suprapubik', 'dysuria', 'cva'] } }] }] }, 'SEDANG'],
];

/* [code, name, type, measure, numerator, denominator, multiplier, unit, target, direction, sort] — formula awal (bab 10.1), disahkan Komite PPI + PMKP */
export const PPI_INDICATORS = [
  ['IDO-RATE', 'Angka IDO', 'IDO', 'RATE', 'Kasus IDO tervalidasi', 'Operasi dalam surveilans', 100, '%', 2, 'lower', 10],
  ['PHLEB-RATE', 'Angka phlebitis', 'PHLEB', 'RATE', 'Kasus phlebitis tervalidasi', 'Hari pemasangan kateter IV perifer', 1000, '‰', 5, 'lower', 20],
  ['IAD-RATE', 'Angka IAD/CLABSI', 'IAD', 'RATE', 'Kasus IAD tervalidasi', 'Hari pemasangan CVC', 1000, '‰', 3.5, 'lower', 30],
  ['VAP-RATE', 'Angka VAP', 'VAP', 'RATE', 'Kasus VAP tervalidasi', 'Hari pemakaian ventilator', 1000, '‰', 5.8, 'lower', 40],
  ['HAP-RATE', 'Angka HAP', 'HAP', 'RATE', 'Kasus HAP tervalidasi', 'Hari tirah baring total', 1000, '‰', 1, 'lower', 50],
  ['CAUTI-RATE', 'Angka CAUTI', 'CAUTI', 'RATE', 'Kasus CAUTI tervalidasi', 'Hari pemasangan kateter urine', 1000, '‰', 4.7, 'lower', 60],
  ['DUR-CAUTI', 'Rasio pemakaian kateter urine', 'CAUTI', 'DUR', 'Hari pemasangan kateter urine', 'Hari rawat pasien', 1, 'rasio', null, 'lower', 70],
  ['DUR-IAD', 'Rasio pemakaian CVC', 'IAD', 'DUR', 'Hari pemasangan CVC', 'Hari rawat pasien', 1, 'rasio', null, 'lower', 71],
  ['DUR-VAP', 'Rasio pemakaian ventilator', 'VAP', 'DUR', 'Hari pemakaian ventilator', 'Hari rawat pasien', 1, 'rasio', null, 'lower', 72],
  ['BUNDLE', 'Kepatuhan bundle pencegahan HAIs', null, 'BUNDLE', 'Komponen eligible terpenuhi', 'Komponen eligible dinilai (N/A dikecualikan)', 100, '%', 85, 'higher', 80],
  ['HH', 'Kepatuhan kebersihan tangan', 'HH', 'AUDIT', 'Komponen kebersihan tangan patuh', 'Komponen eligible diobservasi', 100, '%', 85, 'higher', 90],
  ['APD', 'Kepatuhan penggunaan APD', 'APD', 'AUDIT', 'Komponen APD patuh', 'Komponen eligible diobservasi', 100, '%', 100, 'higher', 91],
];
