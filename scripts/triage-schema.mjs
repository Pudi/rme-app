/* Triase & Retriage IGD (v0.87.0) — pengkajian triase berbasis Emergency Severity Index (ESI) 5 level.
   - triage.rule_set   : aturan berversi (tanda bahaya, sumber daya, zona bahaya TTV, interval retriage). ACTIVE tidak diubah: perubahan = versi baru.
   - triage.assessment : riwayat triase yang hanya bertambah (triase awal, retriage, verifikasi dokter). Level terkini tetap disalin ke
                         reg.encounter.triage_level agar worklist, bed management, dan gelang yang sudah ada tetap bekerja.
   TTV yang diisi saat triase disimpan ke cws.vital_sign (repositori tunggal TTV/EWS) dan ditautkan lewat vital_sign_id — tanpa data ganda.
   Migrasi additive & idempoten. Angka di rule set v1 adalah USULAN AWAL dan wajib disahkan Komite Medik & Keperawatan (PMK 47/2018:
   standar triase ditetapkan direktur RS). */
export const TRIAGE_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS triage;

CREATE TABLE IF NOT EXISTS triage.rule_set (
  id serial PRIMARY KEY, version integer NOT NULL UNIQUE, version_label varchar(40) NOT NULL DEFAULT '',
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','RETIRED')),
  config jsonb NOT NULL DEFAULT '{}', source text NOT NULL DEFAULT '', approval_ref text,
  approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS triage.assessment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  seq integer NOT NULL,
  kind varchar(10) NOT NULL CHECK (kind IN ('initial','retriage','verify')),
  level_suggested smallint CHECK (level_suggested BETWEEN 1 AND 5),
  level smallint NOT NULL CHECK (level BETWEEN 1 AND 5),
  override_reason varchar(300),
  area varchar(20),
  profession varchar(12) NOT NULL DEFAULT 'lain',
  chief_complaint varchar(300),
  change_note varchar(500),
  answers jsonb NOT NULL DEFAULT '{}',
  result jsonb NOT NULL DEFAULT '{}',
  vital_sign_id uuid,
  rule_set_id integer REFERENCES triage.rule_set(id),
  assessed_at timestamptz NOT NULL DEFAULT now(),
  next_due_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (encounter_id, seq));
CREATE INDEX IF NOT EXISTS ix_triage_enc ON triage.assessment (encounter_id, seq DESC);
`;

/* Rule set v1 — mengikuti algoritma ESI (langkah A–D). Kode stabil; label boleh diubah lewat versi baru. */
export const TRIAGE_CONFIG_V1 = {
  levels: {
    1: { label: 'Resusitasi', color: 'Merah', response_min: 0, retriage_min: null },
    2: { label: 'Emergensi', color: 'Oranye', response_min: 10, retriage_min: 15 },
    3: { label: 'Urgen', color: 'Kuning', response_min: 30, retriage_min: 30 },
    4: { label: 'Kurang urgen', color: 'Hijau', response_min: 60, retriage_min: 60 },
    5: { label: 'Tidak urgen', color: 'Biru', response_min: 120, retriage_min: 120 },
  },
  verify_target_min: { 1: 15, 2: 15 },
  // Langkah A: butuh tindakan penyelamatan nyawa segera → ESI 1
  step_a: [
    ['arrest', 'Henti napas / henti jantung'], ['airway', 'Distres napas berat / apnea, perlu intubasi segera'],
    ['unresp', 'Tidak responsif / penurunan kesadaran berat (GCS ≤ 8)'], ['shock', 'Syok berat / hipoperfusi / perdarahan tak terkontrol'],
    ['hypoxia', 'Hipoksia berat, ancaman gagal napas'], ['seizure_active', 'Kejang aktif berkepanjangan (status epileptikus)'],
  ],
  // Langkah B: situasi risiko tinggi → ESI 2
  step_b: [
    ['chest_pain', 'Nyeri dada curiga SKA'], ['stroke', 'Gejala stroke (FAST) onset baru'], ['sepsis', 'Curiga sepsis'], ['asthma', 'Asma / sesak berat'],
    ['neonate_fever', 'Bayi < 28 hari demam'], ['trauma_major', 'Trauma mekanisme berat'],
    ['confused', 'Bingung / letargi / disorientasi baru'], ['active_bleed', 'Perdarahan aktif'], ['post_seizure', 'Pascakejang'], ['poisoning', 'Keracunan / overdosis'],
    ['suicidal', 'Risiko bunuh diri / mencederai orang lain'], ['immuno_fever', 'Demam pada pasien imunokompromais'], ['severe_pain', 'Nyeri berat (7–10)'],
  ],
  // Langkah C: jenis sumber daya yang diperkirakan (dihitung per jenis, bukan per pemeriksaan)
  resources: [
    ['lab', 'Lab darah dan/atau urin', 1], ['rad', 'Radiologi: X-ray / USG', 1], ['ct', 'Radiologi: CT / MRI / angiografi', 1], ['iv_fluid', 'Cairan IV / hidrasi', 1],
    ['iv_med', 'Obat IV / IM / nebulisasi', 1], ['consult', 'Konsultasi dokter spesialis', 1], ['simple_proc', 'Prosedur sederhana (jahit luka, kateter Foley)', 1],
    ['complex_proc', 'Prosedur kompleks (sedasi prosedural)', 2],
  ],
  // Tidak dihitung sebagai sumber daya (mencegah overtriage) — ditampilkan sebagai panduan
  resources_zero: ['Anamnesis & pemeriksaan fisik', 'POCT bedside (GDS stik, dipstik urin)', 'IV lock tanpa infus', 'Obat oral / topikal / resep ulang / tetanus', 'Perawatan luka sederhana (perban, bidai, sling)'],
  gcs_critical: 8, // GCS ≤ 8 → ESI 1 (safety catch)
  // Suhu bayi: < 28 hari ≥ 38,0 °C atau < 90 hari < 36,5 °C → zona bahaya
  infant_temp: { fever_days: 28, fever_c: 38, hypo_days: 90, hypo_c: 36.5 },
  pain_high: 7,
  vitals_max_age_min: 30, // TTV untuk triase diambil dari catatan TTV terakhir bila diukur ≤ 30 menit lalu
  // Langkah D: zona bahaya TTV untuk calon ESI 3 (rujukan buku ESI; wajib disahkan)
  danger_zone: [
    { label: '< 3 bulan', max_months: 3, hr: 180, rr: 50 },
    { label: '3 bulan – 3 tahun', max_months: 36, hr: 160, rr: 40 },
    { label: '3 – 8 tahun', max_months: 96, hr: 140, rr: 30 },
    { label: '> 8 tahun & dewasa', max_months: null, hr: 100, rr: 20 },
  ],
  spo2_min: 92,
  areas: [['resus', 'Resusitasi'], ['bedah', 'Bedah'], ['nonbedah', 'Non-bedah'], ['anak', 'Anak'], ['ponek', 'PONEK'], ['isolasi', 'Isolasi']],
  // Override level dari rekomendasi sistem: wajib kode alasan + justifikasi klinis (STARKES AKP)
  override_reasons: ['Deteriorasi klinis cepat saat observasi', 'TTV abnormal merupakan baseline kronis pasien', 'Keputusan klinis dokter jaga / DPJP IGD', 'Takikardia/takipnea sementara akibat menangis/cemas'],
  override_min_chars: 15,
  // Triase obstetri (bidan, area PONEK) — pasien hamil atau nifas (≤ 42 hari). Kriteria & ambang USULAN AWAL, wajib disahkan
  // Komite Medik (SMF Obgin) & Keperawatan/Kebidanan. Level tetap skala ESI 1–5 agar satu antrean IGD.
  obstetric: {
    age_min: 10, age_max: 55, postpartum_days: 42,
    step_a: [
      ['ob_eclampsia', 'Kejang / eklampsia'], ['ob_hemorrhage_shock', 'Perdarahan hebat dengan tanda syok'],
      ['ob_cord', 'Tali pusat menumbung'], ['ob_imminent', 'Persalinan segera: kepala tampak / ingin mengejan kuat'],
    ],
    step_b: [
      ['ob_preeclampsia_sx', 'Gejala preeklampsia berat (nyeri kepala hebat, pandangan kabur, nyeri ulu hati)'], ['ob_abruption', 'Nyeri perut hebat / perut tegang seperti papan'],
      ['ob_trauma', 'Trauma pada kehamilan ≥ 20 minggu'], ['ob_pp_bleeding', 'Perdarahan pascapersalinan'], ['ob_ectopic', 'Curiga kehamilan ektopik terganggu'],
    ],
    sbp_severe: 160, dbp_severe: 110, fhr_low: 110, fhr_high: 160, preterm_weeks: 37, fetal_weeks: 20,
  },
  complaints: ['Nyeri dada', 'Sesak napas', 'Penurunan kesadaran', 'Kejang', 'Trauma / kecelakaan', 'Demam', 'Nyeri perut', 'Muntah / diare', 'Perdarahan', 'Kelemahan anggota gerak', 'Luka', 'Keracunan'],
};

export const TRIAGE_RULESETS = [
  [1, 'ESI-RSUD-1', 'ACTIVE', TRIAGE_CONFIG_V1, 'Emergency Severity Index (ESI) v4 — algoritma 4 langkah; interval retriage mengikuti target waktu tunggu IGD di RME. Usulan awal, menunggu pengesahan Komite.'],
];
