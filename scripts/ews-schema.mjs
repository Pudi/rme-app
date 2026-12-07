/* UVS-EWS – Unified Vital Signs & Early Warning System (Blueprint UVS-EWS RSUD R.T. Notopuro v1.0).
   Prinsip "One Vital Signs Engine, Multiple Clinical Scoring Engines" TANPA data ganda:
     Observasi TTV        -> cws.vital_sign (repositori tunggal; dipakai EHR, SOAP, MPP, AI, SATUSEHAT outbox)
     Penugasan PPA aktif  -> wl.provider_assignment + wl.user_unit_membership (Worklist)
     Lokasi/unit pasien   -> rwm.assignment (Bed Management)
     Notifikasi           -> notifications (lonceng)
     Jejak klinis         -> cws.event_log (Timeline EHR)
   Skema ews hanya menyimpan aturan skor berversi, konteks klinis eksplisit, alert/eskalasi, dan audit konfigurasi.
   Migrasi additive & idempoten. Angka rentang/ambang PEWS, MEOWS/MEWS, NEWTT2 TIDAK diisi (wajib dari chart resmi RS). */
export const EWS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS ews;

-- Perluasan observasi terpusat (aditif): parameter tambahan per instrumen, sumber data, late entry, status skor
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS obs jsonb NOT NULL DEFAULT '{}';
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS source_type varchar(10) NOT NULL DEFAULT 'MANUAL';
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS device_id varchar(80);
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS late_entry boolean NOT NULL DEFAULT false;
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS late_reason varchar(300);
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS ews_status varchar(16);
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS ews_rule_set_id integer;
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS ews_band varchar(20);
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS next_due_at timestamptz;
ALTER TABLE cws.vital_sign ADD COLUMN IF NOT EXISTS spo2_scale smallint;
CREATE INDEX IF NOT EXISTS ix_cws_vs_measured ON cws.vital_sign (measured_at DESC) WHERE status = 'final';

CREATE TABLE IF NOT EXISTS ews.setting (
  key varchar(40) PRIMARY KEY, value jsonb NOT NULL DEFAULT '{}', version integer NOT NULL DEFAULT 1,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Master parameter lintas instrumen (col = kolom cws.vital_sign; null = disimpan di obs jsonb)
CREATE TABLE IF NOT EXISTS ews.parameter (
  code varchar(24) PRIMARY KEY, label text NOT NULL, unit varchar(16) NOT NULL DEFAULT '', kind varchar(6) NOT NULL DEFAULT 'num' CHECK (kind IN ('num','cat','bool')),
  col varchar(24), options jsonb NOT NULL DEFAULT '[]', lo numeric, hi numeric, step numeric NOT NULL DEFAULT 1,
  grp varchar(12) NOT NULL DEFAULT 'inti', sort smallint NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true);

CREATE TABLE IF NOT EXISTS ews.instrument (
  code varchar(12) PRIMARY KEY, name text NOT NULL, population text NOT NULL, description text NOT NULL DEFAULT '',
  sort smallint NOT NULL DEFAULT 0, is_enabled boolean NOT NULL DEFAULT true);

-- Rule set berversi (FR-017). ACTIVE tidak boleh diubah: perubahan = versi baru. Hasil historis menyimpan rule_set_id (AC-10).
CREATE TABLE IF NOT EXISTS ews.rule_set (
  id serial PRIMARY KEY, instrument varchar(12) NOT NULL REFERENCES ews.instrument(code),
  band_code varchar(20) NOT NULL DEFAULT 'ALL', band_label text NOT NULL DEFAULT 'Semua',
  age_min_days integer, age_max_days integer, phase varchar(12),
  version integer NOT NULL DEFAULT 1, version_label varchar(40) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','REVIEW','APPROVED','ACTIVE','RETIRED')),
  config jsonb NOT NULL DEFAULT '{}', source text NOT NULL DEFAULT '', notes text NOT NULL DEFAULT '',
  effective_from timestamptz, effective_to timestamptz,
  approval_ref text, approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (instrument, band_code, version));

-- Golden test set: kasus acuan yang disahkan klinisi (bab 17)
CREATE TABLE IF NOT EXISTS ews.golden_case (
  id serial PRIMARY KEY, rule_set_id integer NOT NULL REFERENCES ews.rule_set(id) ON DELETE CASCADE,
  name text NOT NULL, input jsonb NOT NULL DEFAULT '{}', expect_score smallint, expect_level varchar(16), expect_status varchar(16),
  last_pass boolean, last_result jsonb, last_run_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());

-- Matriks routing & eskalasi per prioritas (bab 14). Batas waktu NULL = eskalasi otomatis nonaktif (belum disahkan).
CREATE TABLE IF NOT EXISTS ews.escalation_rule (
  id serial PRIMARY KEY, instrument varchar(12) NOT NULL DEFAULT '*', priority varchar(8) NOT NULL CHECK (priority IN ('SEDANG','TINGGI','KRITIS')),
  tier smallint NOT NULL DEFAULT 1, roles text[] NOT NULL DEFAULT '{}', ack_min smallint, review_min smallint,
  notes text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true, version integer NOT NULL DEFAULT 1,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (instrument, priority, tier));

-- Konteks klinis eksplisit per episode (bab 5): fase maternal, skala SpO2, konfirmasi transisi instrumen
CREATE TABLE IF NOT EXISTS ews.patient_context (
  encounter_id uuid PRIMARY KEY REFERENCES reg.encounter(encounter_id),
  maternal_phase varchar(12) CHECK (maternal_phase IS NULL OR maternal_phase IN ('ANTENATAL','INTRAPARTUM','POSTPARTUM')),
  gestation_weeks smallint, spo2_scale smallint NOT NULL DEFAULT 1 CHECK (spo2_scale IN (1,2)), spo2_scale_reason text,
  spo2_scale_by integer REFERENCES users(id) ON DELETE SET NULL,
  instrument_confirmed varchar(40), confirmed_by integer REFERENCES users(id) ON DELETE SET NULL, confirmed_at timestamptz,
  history jsonb NOT NULL DEFAULT '[]', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Clinical alert (bab 14.2): terpisah dari hasil skor, deduplikasi per episode+instrumen selama aktif
CREATE TABLE IF NOT EXISTS ews.alert (
  alert_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  vital_id uuid, kind varchar(8) NOT NULL DEFAULT 'TRIGGER' CHECK (kind IN ('TRIGGER','CONCERN')),
  instrument varchar(12), level varchar(16), priority varchar(8) NOT NULL CHECK (priority IN ('SEDANG','TINGGI','KRITIS')),
  score smallint, title text NOT NULL, detail jsonb NOT NULL DEFAULT '{}',
  status varchar(12) NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','SENT','ACKNOWLEDGED','IN_REVIEW','ACTIONED','ESCALATED','CLOSED','CANCELLED')),
  tier smallint NOT NULL DEFAULT 1, ack_due_at timestamptz, review_due_at timestamptz, first_ack_at timestamptz, reviewed_at timestamptz,
  dedup_key varchar(120) NOT NULL, unit_key varchar(80),
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz, closed_by integer REFERENCES users(id) ON DELETE SET NULL, outcome varchar(24), close_note text);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ews_alert_open ON ews.alert (dedup_key) WHERE status NOT IN ('CLOSED','CANCELLED');
CREATE INDEX IF NOT EXISTS ix_ews_alert_enc ON ews.alert (encounter_id, created_at DESC);
CREATE INDEX IF NOT EXISTS ix_ews_alert_open ON ews.alert (status, created_at DESC);

CREATE TABLE IF NOT EXISTS ews.alert_recipient (
  alert_id uuid NOT NULL REFERENCES ews.alert(alert_id) ON DELETE CASCADE, user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role varchar(16) NOT NULL, tier smallint NOT NULL DEFAULT 1, channel varchar(10) NOT NULL DEFAULT 'IN_APP',
  sent_at timestamptz NOT NULL DEFAULT now(), ack_at timestamptz, PRIMARY KEY (alert_id, user_id));
CREATE INDEX IF NOT EXISTS ix_ews_rcpt_user ON ews.alert_recipient (user_id, ack_at);

-- Jejak alert: kirim, ack, review, respons klinis, eskalasi, penutupan (append-only)
CREATE TABLE IF NOT EXISTS ews.alert_event (
  id bigserial PRIMARY KEY, alert_id uuid NOT NULL REFERENCES ews.alert(alert_id) ON DELETE CASCADE,
  at timestamptz NOT NULL DEFAULT now(), actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  type varchar(14) NOT NULL, tier smallint, note text, detail jsonb);
CREATE INDEX IF NOT EXISTS ix_ews_alert_event ON ews.alert_event (alert_id, at);

-- Audit konfigurasi (rule, matriks, pengaturan)
CREATE TABLE IF NOT EXISTS ews.audit_log (
  id bigserial PRIMARY KEY, actor_id integer REFERENCES users(id) ON DELETE SET NULL, action varchar(30) NOT NULL,
  entity varchar(20) NOT NULL, entity_id text, before jsonb, after jsonb, reason text, at timestamptz NOT NULL DEFAULT now());
`;

/* Pengaturan kebijakan lokal — wajib dikonfirmasi tim klinis (bab 2.2 & 22.2) */
export const EWS_SETTINGS = [
  ['policy', { pews_max_age_years: 18, pews_upper_inclusive: false, newborn_max_days: 28, newtt2_in_nicu: false, icu_mode: 'COMPLEMENT',
    maternal_minor: 'VERIFY', late_entry_min: 60, partial_score: false, verified: false }],
  ['routing', { rrt_users: [], supervisor_users: [], fallback_users: [], unit_staff_fallback: true }],
  ['tick', { last: null }],
];

/* [code, label, unit, kind, col, options, lo, hi, step, grp, sort] — definisi parameter, bukan ambang klinis */
const O = (...a) => a.map(([v, label]) => ({ v, label }));
export const EWS_PARAMS = [
  ['rr', 'Laju napas', 'x/mnt', 'num', 'rr', [], 4, 120, 1, 'inti', 1],
  ['spo2', 'SpO₂', '%', 'num', 'spo2', [], 50, 100, 1, 'inti', 2],
  ['o2', 'Oksigen tambahan', '', 'bool', 'o2_supplement', [], null, null, 1, 'inti', 3],
  ['sbp', 'TD sistolik', 'mmHg', 'num', 'sbp', [], 40, 300, 1, 'inti', 4],
  ['dbp', 'TD diastolik', 'mmHg', 'num', 'dbp', [], 20, 200, 1, 'inti', 5],
  ['hr', 'Nadi', 'x/mnt', 'num', 'hr', [], 20, 300, 1, 'inti', 6],
  ['avpu', 'Kesadaran (ACVPU)', '', 'cat', 'consciousness', O(['A', 'Alert'], ['C', 'Confusion baru'], ['V', 'Voice'], ['P', 'Pain'], ['U', 'Unresponsive']), null, null, 1, 'inti', 7],
  ['temp', 'Suhu', '°C', 'num', 'temp', [], 30, 44, 0.1, 'inti', 8],
  ['pain', 'Skala nyeri', '0–10', 'num', 'pain', [], 0, 10, 1, 'lanjutan', 20],
  ['o2_flow', 'Aliran oksigen', 'L/mnt', 'num', null, [], 0, 60, 0.5, 'lanjutan', 21],
  ['o2_device', 'Alat oksigen', '', 'cat', null, O(['NK', 'Nasal kanul'], ['SM', 'Simple mask'], ['NRM', 'Non-rebreathing mask'], ['HFNC', 'HFNC'], ['NIV', 'NIV'], ['VENT', 'Ventilator']), null, null, 1, 'lanjutan', 22],
  ['bg', 'Gula darah', 'mg/dL', 'num', null, [], 10, 900, 1, 'lanjutan', 23],
  ['uo', 'Produksi urin', 'mL/jam', 'num', null, [], 0, 1000, 1, 'lanjutan', 24],
  ['crt', 'Capillary refill time', 'detik', 'num', null, [], 0, 10, 0.5, 'anak', 30],
  ['wob', 'Usaha napas', '', 'cat', null, O(['N', 'Normal'], ['RINGAN', 'Meningkat ringan'], ['SEDANG', 'Meningkat sedang'], ['BERAT', 'Berat / apnea']), null, null, 1, 'anak', 31],
  ['behav', 'Perilaku / respons', '', 'cat', null, O(['N', 'Bermain / sesuai'], ['TIDUR', 'Tidur, mudah dibangunkan'], ['REWEL', 'Rewel / gelisah'], ['LETARGI', 'Letargi / sulit dibangunkan']), null, null, 1, 'anak', 32],
  ['fhr', 'Denyut jantung janin', 'x/mnt', 'num', null, [], 50, 250, 1, 'maternal', 40],
  ['lochia', 'Lokia / perdarahan', '', 'cat', null, O(['N', 'Normal'], ['BANYAK', 'Banyak'], ['BAU', 'Berbau']), null, null, 1, 'maternal', 41],
  ['protein', 'Proteinuria', '', 'cat', null, O(['NEG', 'Negatif'], ['P1', '+'], ['P2', '++'], ['P3', '≥ +++']), null, null, 1, 'maternal', 42],
  ['contract', 'Kontraksi', '/10 mnt', 'num', null, [], 0, 10, 1, 'maternal', 43],
  ['colour', 'Warna kulit', '', 'cat', null, O(['PINK', 'Merah muda'], ['PUCAT', 'Pucat'], ['MOTTLED', 'Mottled'], ['SIANOSIS', 'Sianosis sentral'], ['IKTERIK', 'Ikterik']), null, null, 1, 'neonatal', 50],
  ['feeding', 'Minum / menyusu', '', 'cat', null, O(['BAIK', 'Baik'], ['KURANG', 'Kurang'], ['TIDAK', 'Tidak mau']), null, null, 1, 'neonatal', 51],
  ['tone', 'Tonus / aktivitas', '', 'cat', null, O(['N', 'Normal'], ['LEMAH', 'Lemah'], ['IRRITABLE', 'Iritabel']), null, null, 1, 'neonatal', 52],
  ['parent', 'Kekhawatiran orang tua/keluarga', '', 'bool', null, [], null, null, 1, 'neonatal', 53],
];

export const EWS_INSTRUMENTS = [
  ['NEWS2', 'National Early Warning Score 2', 'Dewasa (> batas usia PEWS), bukan maternal', 'Royal College of Physicians. Enam parameter fisiologis + oksigen tambahan. Bukan pengganti monitoring ICU.', 1],
  ['MEOWS', 'MEOWS / MEWS Maternal', 'Pasien maternal dengan fase antenatal / intrapartum / postpartum eksplisit', 'Instrumen & ambang maternal final wajib dipilih dan disahkan RS per fase.', 2],
  ['PEWS', 'Paediatric Early Warning Score', 'Anak sampai batas usia kebijakan lokal (default 18 th)', 'Chart per kelompok usia (rujukan NHS England: 0–11 bln, 1–4, 5–12, ≥13 th). Rentang wajib dari chart resmi.', 3],
  ['NEWTT2', 'Newborn Early Warning Track & Trigger 2', 'Bayi baru lahir dalam cakupan protokol neonatal', 'Kerangka BAPM: fisiologis, perilaku/menyusu, kekhawatiran orang tua. Tidak otomatis untuk NICU.', 4],
];

/* NEWS2 — Royal College of Physicians 2017 (sudah dipakai RME sejak v0.17). Band dibaca berurutan: skor band pertama dengan nilai ≤ hi. */
const NEWS2_CONFIG = {
  params: [
    { code: 'rr', required: true, bands: [{ hi: 8, score: 3 }, { hi: 11, score: 1 }, { hi: 20, score: 0 }, { hi: 24, score: 2 }, { hi: null, score: 3 }] },
    { code: 'spo2', required: true, bands: [{ hi: 91, score: 3 }, { hi: 93, score: 2 }, { hi: 95, score: 1 }, { hi: null, score: 0 }],
      bands_scale2: [{ hi: 83, score: 3 }, { hi: 85, score: 2 }, { hi: 87, score: 1 }, { hi: 92, score: 0 }, { hi: null, score: 0, o2: false }, { hi: 94, score: 1, o2: true }, { hi: 96, score: 2, o2: true }, { hi: null, score: 3, o2: true }] },
    { code: 'o2', required: true, options: [{ v: true, score: 2 }, { v: false, score: 0 }] },
    { code: 'sbp', required: true, bands: [{ hi: 90, score: 3 }, { hi: 100, score: 2 }, { hi: 110, score: 1 }, { hi: 219, score: 0 }, { hi: null, score: 3 }] },
    { code: 'hr', required: true, bands: [{ hi: 40, score: 3 }, { hi: 50, score: 1 }, { hi: 90, score: 0 }, { hi: 110, score: 1 }, { hi: 130, score: 2 }, { hi: null, score: 3 }] },
    { code: 'avpu', required: true, options: [{ v: 'A', score: 0 }, { v: 'C', score: 3 }, { v: 'V', score: 3 }, { v: 'P', score: 3 }, { v: 'U', score: 3 }] },
    { code: 'temp', required: true, bands: [{ hi: 35.0, score: 3 }, { hi: 36.0, score: 1 }, { hi: 38.0, score: 0 }, { hi: 39.0, score: 1 }, { hi: null, score: 2 }] },
  ],
  extras: ['dbp', 'pain', 'o2_flow', 'o2_device', 'bg'],
  single_trigger: 3, single_level: 'low_medium', incomplete: 'NO_SCORE', spo2_scale: true,
  levels: [
    { code: 'zero', label: 'Skor 0', min: 0, tone: 'ok', freq_min: 720, alert: null, response: 'Pemantauan minimal tiap 12 jam.' },
    { code: 'low', label: 'Rendah', min: 1, tone: 'low', freq_min: 240, alert: null, response: 'Pemantauan minimal tiap 4–6 jam; penilaian perawat terampil, tentukan peningkatan frekuensi/eskalasi.' },
    { code: 'low_medium', label: 'Rendah–Sedang (parameter merah)', min: null, tone: 'warn', freq_min: 60, alert: 'SEDANG', single: true, response: 'Satu parameter bernilai 3: pemantauan minimal tiap jam; perawat menginformasikan tim medis untuk penilaian segera (urgent ward-based response).' },
    { code: 'medium', label: 'Sedang', min: 5, tone: 'med', freq_min: 60, alert: 'TINGGI', response: 'Pemantauan minimal tiap jam; dokter/tim dengan kompetensi menilai pasien akut segera (key threshold urgent response).' },
    { code: 'high', label: 'Tinggi', min: 7, tone: 'high', freq_min: 15, alert: 'KRITIS', response: 'Pemantauan kontinu; respons darurat tim kompetensi perawatan kritis (RRT/code), pertimbangkan transfer ke level perawatan lebih tinggi.' },
  ],
};
const draft = (params, extras = []) => ({ params: params.map(code => ({ code, required: true, bands: [], options: [] })), extras, single_trigger: null, single_level: null, incomplete: 'NO_SCORE', levels: [] });
const PEWS_P = ['rr', 'wob', 'spo2', 'o2', 'hr', 'crt', 'avpu', 'temp'];
const MEOWS_P = ['rr', 'spo2', 'o2', 'temp', 'sbp', 'dbp', 'hr', 'avpu', 'pain', 'lochia', 'protein'];
const NEWTT_P = ['temp', 'rr', 'hr', 'spo2', 'colour', 'feeding', 'tone', 'parent'];
const Y = 365.25;
/* [instrument, band_code, band_label, age_min_days, age_max_days, phase, version_label, status, config, source] */
export const EWS_RULESETS = [
  ['NEWS2', 'ALL', 'Dewasa', null, null, null, 'RCP-2017', 'ACTIVE', NEWS2_CONFIG, 'Royal College of Physicians — NEWS2 (2017). Dipakai sejak RME v0.17; perlu pengesahan Komite sebagai rulebook RS.'],
  ['PEWS', 'P0', '0–11 bulan', 0, Math.round(Y), null, 'DRAFT-1', 'DRAFT', draft(PEWS_P, ['sbp', 'bg']), 'Isi dari chart PEWS resmi yang dipilih RS (rujukan NHS England 0–11 bulan).'],
  ['PEWS', 'P1', '1–4 tahun', Math.round(Y), Math.round(5 * Y), null, 'DRAFT-1', 'DRAFT', draft(PEWS_P, ['sbp', 'bg']), 'Isi dari chart PEWS resmi (1–4 tahun).'],
  ['PEWS', 'P2', '5–12 tahun', Math.round(5 * Y), Math.round(13 * Y), null, 'DRAFT-1', 'DRAFT', draft(PEWS_P, ['sbp', 'bg']), 'Isi dari chart PEWS resmi (5–12 tahun).'],
  ['PEWS', 'P3', '≥ 13 tahun s.d. batas PEWS', Math.round(13 * Y), null, null, 'DRAFT-1', 'DRAFT', draft([...PEWS_P, 'sbp'], ['bg']), 'Isi dari chart PEWS resmi (≥13 tahun).'],
  ['MEOWS', 'ANTENATAL', 'Antenatal', null, null, 'ANTENATAL', 'DRAFT-1', 'DRAFT', draft(MEOWS_P, ['fhr', 'contract', 'bg']), 'Pilih satu instrumen maternal resmi RS; ambang per fase disahkan Komite.'],
  ['MEOWS', 'INTRAPARTUM', 'Intrapartum', null, null, 'INTRAPARTUM', 'DRAFT-1', 'DRAFT', draft(MEOWS_P, ['fhr', 'contract', 'bg']), 'Pilih satu instrumen maternal resmi RS; ambang per fase disahkan Komite.'],
  ['MEOWS', 'POSTPARTUM', 'Postpartum', null, null, 'POSTPARTUM', 'DRAFT-1', 'DRAFT', draft(MEOWS_P, ['bg', 'uo']), 'Pilih satu instrumen maternal resmi RS; ambang per fase disahkan Komite.'],
  ['NEWTT2', 'NB', 'Bayi baru lahir', 0, null, null, 'DRAFT-1', 'DRAFT', draft(NEWTT_P, ['bg']), 'Kerangka BAPM NEWTT2; definisi periode & ruang lingkup ditetapkan tim neonatologi/kebidanan.'],
];

/* Matriks routing awal: tier 1 = tim asuhan aktif (perilaku RME sebelumnya: DPJP diberi tahu pada NEWS2 sedang/tinggi).
   Batas waktu ack/review sengaja kosong → eskalasi otomatis nonaktif sampai SLA disahkan (bab 14.3). */
export const EWS_ESCALATION = [
  ['SEDANG', 1, ['TEAM_PPA', 'TEAM_ATTENDING']], ['SEDANG', 2, ['DPJP']],
  ['TINGGI', 1, ['TEAM_PPA', 'TEAM_ATTENDING', 'DPJP']], ['TINGGI', 2, ['SUPERVISOR']],
  ['KRITIS', 1, ['TEAM_PPA', 'TEAM_ATTENDING', 'DPJP', 'RRT']], ['KRITIS', 2, ['SUPERVISOR']],
];

/* Golden test awal NEWS2 (dihitung dari chart RCP; tetap wajib ditinjau & ditandatangani klinisi) */
export const EWS_GOLDEN_NEWS2 = [
  ['Stabil — semua parameter normal', { rr: 16, spo2: 97, o2: false, sbp: 120, hr: 80, avpu: 'A', temp: 37 }, 0, 'zero'],
  ['Satu parameter merah (RR 26)', { rr: 26, spo2: 97, o2: false, sbp: 120, hr: 80, avpu: 'A', temp: 37 }, 3, 'low_medium'],
  ['Ambang sedang (skor 5)', { rr: 22, spo2: 95, o2: true, sbp: 120, hr: 80, avpu: 'A', temp: 37 }, 5, 'medium'],
  ['Tinggi (skor ≥7)', { rr: 25, spo2: 91, o2: true, sbp: 95, hr: 115, avpu: 'A', temp: 38.5 }, 13, 'high'],
  ['Batas: suhu tepat 35,0 °C', { rr: 16, spo2: 97, o2: false, sbp: 120, hr: 80, avpu: 'A', temp: 35.0 }, 3, 'low_medium'],
  ['Data tidak lengkap (ACVPU kosong)', { rr: 16, spo2: 97, o2: false, sbp: 120, hr: 80, temp: 37 }, null, null],
];
