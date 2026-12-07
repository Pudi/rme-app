/* Clinical Pathway Engine (Blueprint RME Clinical Pathway v1.0) — perluasan aditif modul CP yang sudah ada (cws.pathway*).
   Tidak ada tabel ganda: master tetap cws.pathway / cws.pathway_activity, penerapan tetap cws.encounter_pathway.
   Tambahan: kelayakan (inklusi/eksklusi), alur pengajuan-pengesahan, penjadwalan relatif (anchor/offset/window/interval),
   sumber bukti otomatis dari modul RME, jadwal tugas per pasien (cp_task) dan variance terkategori (cp_variance). */
export const CP_SCHEMA = `
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS setting varchar(10) NOT NULL DEFAULT 'RI';
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS inclusion jsonb NOT NULL DEFAULT '[]';
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS exclusion jsonb NOT NULL DEFAULT '[]';
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS source_ref text NOT NULL DEFAULT '';
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS review_state varchar(12) NOT NULL DEFAULT 'none';
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS submitted_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS submitted_at timestamptz;
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS review_note text;
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS reviewed_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.pathway ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS kind varchar(12) NOT NULL DEFAULT 'required';
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS anchor varchar(12) NOT NULL DEFAULT 'admission';
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS offset_min integer;
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS early_min integer NOT NULL DEFAULT 0;
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS late_min integer;
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS repeat_min integer;
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS repeat_max smallint;
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS evidence varchar(20) NOT NULL DEFAULT 'manual';
ALTER TABLE cws.pathway_activity ADD COLUMN IF NOT EXISTS evidence_code varchar(60);

ALTER TABLE cws.encounter_pathway ADD COLUMN IF NOT EXISTS anchor_at timestamptz;
ALTER TABLE cws.encounter_pathway ADD COLUMN IF NOT EXISTS eligibility jsonb;
ALTER TABLE cws.encounter_pathway ADD COLUMN IF NOT EXISTS activation_reason text;
ALTER TABLE cws.encounter_pathway ADD COLUMN IF NOT EXISTS diagnosis_code varchar(20);

CREATE TABLE IF NOT EXISTS cws.cp_task (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_pathway_id uuid NOT NULL REFERENCES cws.encounter_pathway(id) ON DELETE CASCADE,
  activity_id uuid NOT NULL REFERENCES cws.pathway_activity(id),
  occurrence smallint NOT NULL DEFAULT 1,
  earliest_at timestamptz, planned_at timestamptz, due_at timestamptz,
  status varchar(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','na','variance','cancelled')),
  done_at timestamptz, done_by integer REFERENCES users(id) ON DELETE SET NULL,
  auto boolean NOT NULL DEFAULT false, evidence_kind varchar(20), evidence_ref text, evidence_label text, note text,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (encounter_pathway_id, activity_id, occurrence));
CREATE INDEX IF NOT EXISTS ix_cp_task_ep ON cws.cp_task (encounter_pathway_id, status);
CREATE INDEX IF NOT EXISTS ix_cp_task_due ON cws.cp_task (due_at) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS cws.cp_variance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_pathway_id uuid NOT NULL REFERENCES cws.encounter_pathway(id) ON DELETE CASCADE,
  task_id uuid REFERENCES cws.cp_task(id) ON DELETE SET NULL,
  category varchar(10) NOT NULL CHECK (category IN ('pasien','klinisi','sistem','rs')),
  kind varchar(20) NOT NULL CHECK (kind IN ('terlambat','tidak_dilakukan','tambahan','keluar_pathway','pengecualian','lainnya')),
  reason text NOT NULL, action text,
  status varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open','reviewed')),
  reviewed_by integer REFERENCES users(id) ON DELETE SET NULL, reviewed_at timestamptz, review_note text,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_cp_var_ep ON cws.cp_variance (encounter_pathway_id);
`;

/* Contoh pilot blueprint: CP DM Tipe 2 rawat inap (DRAF — wajib ditinjau & disahkan Komite Medik; target waktu adalah contoh konfigurasi).
   [hari, profesi, kategori, aktivitas, jenis, anchor, offset menit, toleransi akhir menit, ulang tiap menit, maks ulang, bukti, kode bukti] */
export const CP_DM2 = ['CP-DM2', 'Diabetes Melitus Tipe 2 Rawat Inap (tanpa komplikasi akut)', ['E11'], 5,
  'Contoh draf studi kasus Blueprint RME Clinical Pathway v1.0. Aktivitas & target waktu wajib disesuaikan PPK/PNPK yang disahkan Komite Medik.',
  'PNPK Tata Laksana DM Tipe 2 (Kemenkes) · PPK RSUD (perlu ditetapkan)',
  [{ text: 'Diagnosis kerja DM tipe 2 ditegakkan DPJP' }, { text: 'Dirawat inap untuk regulasi glukosa / penyakit penyerta terkontrol' }],
  [{ text: 'Ketoasidosis diabetik / status hiperglikemik hiperosmolar' }, { text: 'Hipoglikemia berat berulang memerlukan perawatan intensif' }, { text: 'Kehamilan' }],
  [
    [1, 'dokter', 'Asesmen', 'Asesmen awal medis', 'required', 'admission', 0, 1440, null, null, 'note_doctor', null],
    [1, 'perawat', 'Asesmen', 'Asesmen awal keperawatan', 'required', 'admission', 0, 1440, null, null, 'assessment', 'UMUM'],
    [1, 'perawat', 'Asesmen', 'Skrining gizi (MST)', 'required', 'admission', 0, 1440, null, null, 'assessment', 'GIZI'],
    [1, 'dokter', 'Penunjang', 'Pemeriksaan laboratorium (GDS/HbA1c, fungsi ginjal, elektrolit)', 'required', 'activation', 0, 360, null, null, 'order', 'LAB_PK'],
    [1, 'perawat', 'Monitoring', 'Monitoring tanda vital & EWS', 'required', 'activation', 0, 120, 480, 15, 'vital', null],
    [1, 'gizi', 'Nutrisi', 'Order diet DM', 'required', 'activation', 120, 1320, null, null, 'diet', null],
    [2, 'dokter', 'Evaluasi', 'Evaluasi terapi & hasil laboratorium (visite DPJP)', 'required', 'activation', 1440, 720, 1440, 4, 'note_doctor', null],
    [2, 'farmasi', 'Farmasi', 'Rekonsiliasi obat', 'required', 'admission', 0, 2880, null, null, 'note_farmasi', null],
    [3, 'perawat', 'Edukasi', 'Edukasi diet, obat, tanda hipo/hiperglikemia & perawatan kaki', 'required', 'activation', 2880, 1440, null, null, 'education', null],
    [4, 'dokter', 'Komplikasi', 'Tata laksana komplikasi/penyulit bila ada', 'conditional', 'manual', null, null, null, null, 'manual', null],
    [5, 'dokter', 'Rencana pulang', 'Evaluasi kesiapan pulang & keputusan pulang', 'required', 'discharge', -240, 480, null, null, 'discharge', null],
    [5, 'dokter', 'Rencana pulang', 'Resep pulang', 'required', 'discharge', -240, 480, null, null, 'rx_pulang', null],
  ]];
