/* RIS Radiologi (v0.93.0) — jadwal, antrian, dan skrining keselamatan pemeriksaan radiologi (MRI, CT, USG, X-Ray, dst.).
   Melengkapi (bukan menggantikan): order & hasil radiologi di cws.service_order (worklist penunjang), serta konektivitas alat/PACS di mdc.* (v0.90.0).
   - ris.modality    : sumber daya pemeriksaan (modalitas/meja/ruang) — jenis DICOM, jam operasional, slot, kapasitas, tautan ke alat di Master Alkes
   - ris.procedure   : penyesuaian per pemeriksaan katalog (durasi, kontras, puasa, persiapan) — bila kosong dipakai default dari lib/ris-logic.js
   - ris.closure     : penutupan (perawatan alat, QA/kalibrasi, libur) per modalitas atau seluruh radiologi
   - ris.appointment : jadwal & antrian (IHE SWF: scheduled → arrived → in progress/MPPS → completed); satu order dapat dipecah per jenis modalitas
   - ris.screening   : skrining keselamatan pra-pemeriksaan (implan MRI, kontras/eGFR, kehamilan) + override radiolog
   Migrasi additive & idempoten; tidak menyentuh data order/hasil yang sudah ada. */
export const RIS_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS ris;
CREATE TABLE IF NOT EXISTS ris.modality (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL, name varchar(80) NOT NULL,
  mod_type varchar(3) NOT NULL CHECK (mod_type IN ('MR','CT','US','DX','MG','RF','PX','XA')),
  room varchar(80) NOT NULL DEFAULT '', device_unit_id uuid REFERENCES cws.device_unit(id) ON DELETE SET NULL,
  mode varchar(5) NOT NULL DEFAULT 'SLOT' CHECK (mode IN ('SLOT','QUEUE')),
  status varchar(12) NOT NULL DEFAULT 'active' CHECK (status IN ('active','maintenance','inactive')),
  hours jsonb NOT NULL DEFAULT '{}', slot_minutes smallint NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 5 AND 240),
  buffer_minutes smallint NOT NULL DEFAULT 0 CHECK (buffer_minutes BETWEEN 0 AND 120), capacity smallint NOT NULL DEFAULT 1 CHECK (capacity BETWEEN 1 AND 20),
  max_days_ahead smallint NOT NULL DEFAULT 60 CHECK (max_days_ahead BETWEEN 1 AND 365), stat_overbook boolean NOT NULL DEFAULT true, stat_24h boolean NOT NULL DEFAULT false,
  field_tesla numeric(3,1), weight_limit_kg smallint, contrast_capable boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '', sort smallint NOT NULL DEFAULT 0,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_ris_modality_code ON ris.modality (upper(code));

CREATE TABLE IF NOT EXISTS ris.procedure (
  service_code varchar(30) PRIMARY KEY REFERENCES cws.service(code) ON DELETE CASCADE,
  mod_type varchar(3) NOT NULL CHECK (mod_type IN ('MR','CT','US','DX','MG','RF','PX','XA')),
  duration_min smallint NOT NULL DEFAULT 20 CHECK (duration_min BETWEEN 5 AND 480),
  contrast varchar(8) NOT NULL DEFAULT 'none' CHECK (contrast IN ('none','optional','required')),
  fasting_hours smallint NOT NULL DEFAULT 0 CHECK (fasting_hours BETWEEN 0 AND 24), full_bladder boolean NOT NULL DEFAULT false, sedation_possible boolean NOT NULL DEFAULT false,
  prep text NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS ris.closure (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), modality_id uuid REFERENCES ris.modality(id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  kind varchar(12) NOT NULL DEFAULT 'maintenance' CHECK (kind IN ('maintenance','qa','holiday','other')), reason varchar(200) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ris_closure_time ON ris.closure (starts_at, ends_at);

CREATE TABLE IF NOT EXISTS ris.appointment (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), order_id uuid NOT NULL REFERENCES cws.service_order(id),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), patient_id uuid NOT NULL REFERENCES reg.patient(patient_id),
  modality_id uuid NOT NULL REFERENCES ris.modality(id), mod_type varchar(3) NOT NULL, item_ids uuid[] NOT NULL DEFAULT '{}',
  scheduled_start timestamptz NOT NULL, scheduled_end timestamptz NOT NULL CHECK (scheduled_end > scheduled_start), duration_min smallint NOT NULL,
  queue_date date NOT NULL, queue_seq integer NOT NULL, priority varchar(8) NOT NULL DEFAULT 'routine' CHECK (priority IN ('routine','urgent','stat')),
  status varchar(12) NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','arrived','in_progress','completed','noshow','cancelled','discontinued')),
  contrast boolean NOT NULL DEFAULT false, sedation boolean NOT NULL DEFAULT false, walk_in boolean NOT NULL DEFAULT false, overbooked boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '', status_reason text, rescheduled_from uuid REFERENCES ris.appointment(id),
  id_check jsonb, arrived_at timestamptz, arrived_by integer REFERENCES users(id) ON DELETE SET NULL, called_at timestamptz,
  started_at timestamptz, started_by integer REFERENCES users(id) ON DELETE SET NULL, ended_at timestamptz, ended_by integer REFERENCES users(id) ON DELETE SET NULL,
  tech_note text, contrast_ml numeric(5,1),
  booked_by integer REFERENCES users(id) ON DELETE SET NULL, booked_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_ris_appt_slot ON ris.appointment (modality_id, scheduled_start) WHERE status IN ('booked','arrived','in_progress');
CREATE INDEX IF NOT EXISTS ix_ris_appt_day ON ris.appointment (queue_date, modality_id);
CREATE INDEX IF NOT EXISTS ix_ris_appt_order ON ris.appointment (order_id);
CREATE INDEX IF NOT EXISTS ix_ris_appt_enc ON ris.appointment (encounter_id);
CREATE UNIQUE INDEX IF NOT EXISTS uq_ris_appt_seq ON ris.appointment (modality_id, queue_date, queue_seq);

CREATE TABLE IF NOT EXISTS ris.screening (
  appointment_id uuid PRIMARY KEY REFERENCES ris.appointment(id) ON DELETE CASCADE,
  mod_type varchar(3) NOT NULL, answers jsonb NOT NULL DEFAULT '{}', result varchar(10) NOT NULL CHECK (result IN ('incomplete','clear','caution','blocked')),
  flags jsonb NOT NULL DEFAULT '[]', egfr numeric(5,1), creatinine numeric(5,2), weight_kg numeric(5,1), prep jsonb NOT NULL DEFAULT '{}', note text NOT NULL DEFAULT '',
  screened_by integer REFERENCES users(id) ON DELETE SET NULL, screened_at timestamptz NOT NULL DEFAULT now(),
  ack_by integer REFERENCES users(id) ON DELETE SET NULL, ack_at timestamptz,
  override_by integer REFERENCES users(id) ON DELETE SET NULL, override_reason text, override_at timestamptz);
`;

/* Modalitas contoh (DRAF, nonaktif): jumlah & jenis alat RSUD R.T. Notopuro belum dikonfirmasi — Instalasi Radiologi menyesuaikan lalu mengaktifkan di
   Master › Modalitas & Slot. Ditanam SEKALI (penanda app_migration_marks), sehingga hapus/ubah oleh admin tidak ditimpa. Jam & slot = asumsi awal. */
const WEEK = (a, b, days = [1, 2, 3, 4, 5, 6]) => Object.fromEntries(days.map(d => [d, [[a, b]]]));
export const RIS_MODALITIES = [
  // [code, name, mod_type, room, mode, slot_min, buffer_min, capacity, hours, extras]
  ['MRI-1', 'MRI 1,5 Tesla', 'MR', 'Ruang MRI', 'SLOT', 30, 10, 1, WEEK('07:00', '15:00'), { field_tesla: 1.5, weight_limit_kg: 150, contrast_capable: true, stat_overbook: true, stat_24h: false }],
  ['CT-1', 'CT Scan', 'CT', 'Ruang CT Scan', 'SLOT', 15, 5, 1, WEEK('07:00', '15:00', [1, 2, 3, 4, 5, 6, 7]), { weight_limit_kg: 200, contrast_capable: true, stat_overbook: true, stat_24h: true }],
  ['USG-1', 'USG 1', 'US', 'Ruang USG', 'SLOT', 20, 0, 1, WEEK('07:00', '14:00', [1, 2, 3, 4, 5]), {}],
  ['XRAY-1', 'Radiografi Umum 1', 'DX', 'Ruang X-Ray', 'QUEUE', 10, 0, 1, WEEK('07:00', '21:00', [1, 2, 3, 4, 5, 6, 7]), { stat_24h: true }],
];
