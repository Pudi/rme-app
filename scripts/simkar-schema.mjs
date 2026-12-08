/* SIMKAR v2.0 (Blueprint "Hospital Bed Management & Patient Location Command Center") — lapisan kapasitas di atas skema rwm.
   Tidak menggandakan modul Bed Management yang sudah ada (hierarki lokasi, status bed, permintaan/matching/reservasi,
   transfer, cleaning/maintenance, outbox). Yang ditambahkan (bab 4, 7.1, 7.3, 7.11, 7.12, 14.2):
   - Registri SK kapasitas (rwm.capacity_sk) + baseline kapasitas per unit/rincian (rwm.capacity_line): TT SK vs TT real
   - Klasifikasi bed STANDARD/EXTRA/TRANSIT/TEMPORARY terpisah dari status; masa aktif & dasar persetujuan
   - Verifikasi fisik per bed (rwm.bed_verification) + penanda verified_at pada bed
   - Staging impor workbook SIMKAR (rwm.simkar_snapshot / rwm.simkar_row): nilai asli + sheet + nomor baris sumber
   - Tinjauan selisih kapasitas (rwm.capacity_review): selisih dihitung, keputusan manusia dicatat, tidak diputus otomatis
   Semua additive & idempoten. */
export const SIMKAR_SCHEMA = `
CREATE TABLE IF NOT EXISTS rwm.capacity_sk (
  sk_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), document_no varchar(80) NOT NULL UNIQUE, title varchar(200) NOT NULL DEFAULT '',
  sk_date date, effective_from date NOT NULL, effective_to date, total_tt integer CHECK (total_tt >= 0), attachment_ref text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz);
CREATE TABLE IF NOT EXISTS rwm.capacity_line (
  line_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), unit_name varchar(80) NOT NULL, line_name varchar(120) NOT NULL,
  sk_count integer CHECK (sk_count >= 0), real_count integer CHECK (real_count >= 0),
  kind varchar(12) NOT NULL DEFAULT 'regular' CHECK (kind IN ('regular','extra','transit','temporary','renovation')),
  note text NOT NULL DEFAULT '', ward_id uuid REFERENCES rwm.ward(ward_id) ON DELETE SET NULL, sk_id uuid REFERENCES rwm.capacity_sk(sk_id) ON DELETE SET NULL,
  sort_order integer NOT NULL DEFAULT 0, source varchar(80) NOT NULL DEFAULT '', source_row integer, is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz,
  UNIQUE (unit_name, line_name));
CREATE INDEX IF NOT EXISTS ix_capline_ward ON rwm.capacity_line (ward_id);
CREATE TABLE IF NOT EXISTS rwm.capacity_review (
  issue_key varchar(200) PRIMARY KEY, status varchar(12) NOT NULL CHECK (status IN ('ditinjau','diterima','diselesaikan')),
  note text NOT NULL DEFAULT '', actor_id integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS bed_class varchar(12) NOT NULL DEFAULT 'STANDARD';
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_bed_class') THEN
    ALTER TABLE rwm.bed ADD CONSTRAINT ck_bed_class CHECK (bed_class IN ('STANDARD','EXTRA','TRANSIT','TEMPORARY'));
  END IF;
END $$;
ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS class_from date;
ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS class_to date;
ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS class_ref text;
ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE rwm.bed ADD COLUMN IF NOT EXISTS verified_by integer REFERENCES users(id) ON DELETE SET NULL;
CREATE TABLE IF NOT EXISTS rwm.bed_verification (
  verification_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bed_id uuid NOT NULL REFERENCES rwm.bed(bed_id),
  result varchar(16) NOT NULL CHECK (result IN ('valid','tidak_layak','tidak_ditemukan')), checklist jsonb NOT NULL DEFAULT '{}',
  note text NOT NULL DEFAULT '', verified_by integer REFERENCES users(id) ON DELETE SET NULL, verified_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_bed_verif ON rwm.bed_verification (bed_id, verified_at DESC);

CREATE TABLE IF NOT EXISTS rwm.simkar_snapshot (
  snapshot_id uuid PRIMARY KEY DEFAULT gen_random_uuid(), file_name varchar(200) NOT NULL DEFAULT '', sheet_name varchar(80) NOT NULL,
  label_date date, date_flag varchar(16) NOT NULL DEFAULT 'ok', content_hash varchar(16) NOT NULL, summary jsonb NOT NULL DEFAULT '{}',
  resume jsonb NOT NULL DEFAULT '{}', line_count integer NOT NULL DEFAULT 0,
  imported_by integer REFERENCES users(id) ON DELETE SET NULL, imported_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (sheet_name, content_hash));
CREATE TABLE IF NOT EXISTS rwm.simkar_row (
  row_id bigserial PRIMARY KEY, snapshot_id uuid NOT NULL REFERENCES rwm.simkar_snapshot(snapshot_id),
  source_row integer, unit_name varchar(80) NOT NULL, line_name varchar(120) NOT NULL, kind varchar(12) NOT NULL DEFAULT 'regular',
  sk_count numeric, real_count numeric, occupied numeric NOT NULL DEFAULT 0, utils jsonb NOT NULL DEFAULT '[]', note text NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_simkar_row_snap ON rwm.simkar_row (snapshot_id);
`;

/* Baseline kapasitas dari workbook SIMKAR (sheet MASTER; struktur sama dengan seluruh snapshot Okt–Des 2026).
   [unit, rincian, TT SK (null = kosong di sumber, BUKAN nol), TT real, jenis, catatan struktur, urutan, baris sumber]
   Angka ini baseline rekonsiliasi, bukan sertifikasi kapasitas resmi (blueprint §2.1). Seed tidak menimpa perubahan admin. */
export const SIMKAR_BASELINE = [
  ['GDH', 'VVIP', 6, 6, 'regular', '', 101, 5],
  ['GDH', 'VIP A', 20, 10, 'regular', '', 102, 6],
  ['GDH', 'BUGENVILE KLS 1', 0, 20, 'regular', '', 103, 8],
  ['GDH', 'VIP B', 28, 28, 'regular', '', 104, 10],
  ['GDH', 'VIP C', 38, 38, 'regular', '', 105, 12],
  ['GDH', 'RUANG BAYI', 4, 4, 'regular', '', 106, 14],
  ['GDH', 'HCU BAYI', 4, 4, 'regular', '', 107, 15],
  ['TULIP', 'TULIP 2 TIMUR', 48, 48, 'regular', '', 201, 21],
  ['TULIP', 'TULIP 2 BARAT', 30, 30, 'regular', '', 202, 25],
  ['TULIP', 'TULIP 3 TIMUR', 48, 48, 'regular', '', 203, 29],
  ['TULIP', 'TULIP 3 BARAT', 33, 33, 'regular', '', 204, 33],
  ['TULIP', 'TULIP 2 BARAT JIWA', 3, 3, 'regular', '', 205, 37],
  ['TULIP', 'TULIP LANTAI 1', 0, 12, 'regular', '', 206, 41],
  ['TERATAI', 'TERATAI ATAS', 44, 44, 'regular', '', 301, 50],
  ['TERATAI', 'TERATAI BAWAH', 40, 40, 'regular', '', 302, 52],
  ['TERATAI', 'RUANG ISOLASI', 6, 6, 'regular', '', 303, 54],
  ['TERATAI', 'RUANG REMONA 3', null, 3, 'regular', '', 304, 56],
  ['MAWAR KUNING', 'MK bawah', 44, 44, 'regular', '', 401, 62],
  ['MAWAR KUNING', 'MK atas', 40, 40, 'regular', '', 402, 64],
  ['MAWAR KUNING', 'ISOLASI', 4, 4, 'regular', '', 403, 66],
  ['MAWAR KUNING', 'transit', null, 3, 'transit', '', 404, 68],
  ['MAWAR MERAH PUTIH', 'Lt 1 · HCU GANGREN', 3, 3, 'regular', '', 501, 74],
  ['MAWAR MERAH PUTIH', 'Lt 1 · HCU TB', 4, 4, 'regular', '', 502, 76],
  ['MAWAR MERAH PUTIH', 'Lt 1 · MP BARAT', 21, 21, 'regular', '', 503, 78],
  ['MAWAR MERAH PUTIH', 'Lt 1 · MP SELATAN', 21, 21, 'regular', '', 504, 80],
  ['MAWAR MERAH PUTIH', 'Lt 1 · MP TIMUR', 18, 18, 'regular', '', 505, 82],
  ['MAWAR MERAH PUTIH', 'Lt 2 · MM TIMUR NON ISOLASI', 12, 12, 'regular', '', 506, 84],
  ['MAWAR MERAH PUTIH', 'Lt 2 · MM TIMUR ISOLASI MDR', 4, 4, 'regular', '', 507, 86],
  ['MAWAR MERAH PUTIH', 'Lt 2 · RENOVASI', 30, null, 'renovation', '', 508, 88],
  ['PERISTI IBU', 'PERISTI IBU KLAS 1', 4, 4, 'regular', '', 601, 94],
  ['PERISTI IBU', 'PERISTI IBU KLAS 2', 3, 3, 'regular', '', 602, 98],
  ['PERISTI IBU', 'PERISTI IBU KLAS 3', 8, 8, 'regular', '', 603, 102],
  ['RUANG BAYI', 'HCU', 6, 6, 'regular', '', 701, 111],
  ['RUANG BAYI', 'ISOLASI', 2, 2, 'regular', '', 702, 113],
  ['RUANG BAYI', 'RUANG RAWAT', 10, 10, 'regular', '', 703, 115],
  ['IPIT', 'ICU 1 Lt 2', 12, 12, 'regular', '1 TT isolasi, 1 TT HD, 10 non isolasi', 801, 122],
  ['IPIT', 'ICU 2 Lt GDH ( ICU 2 A )', 20, 6, 'regular', 'ICU 2 A 6 TT, 14 TT ICU 2 B', 802, 125],
  ['IPIT', 'ICU 2 B', null, 14, 'regular', '', 803, 126],
  ['IPIT', 'PICU LT 1', 11, 11, 'regular', '2 TT isolasi, 9 TT non isolasi', 804, 128],
  ['IPIT', 'NICU LT 2', 14, 14, 'regular', '4 TT isolasi, 10 TT non isolasi', 805, 131],
  ['IPIT', 'ICCU LT 1', 10, 10, 'regular', '', 806, 134],
  ['IPIT', 'HCU LT 2 GDH BARAT', 20, 20, 'regular', '6 TT HCU VIP, 14 TT non VIP', 807, 136],
  ['MAWAR PINK', 'HCU', 10, 10, 'regular', '', 901, 143],
  ['MAWAR PINK', 'COMBUSTIO', 10, 10, 'regular', '', 902, 145],
  ['MAWAR PINK', 'TRANSIT', null, 29, 'transit', '', 903, 147],
  ['MAWAR PINK', 'DEPAN COMBUSTIO', null, 6, 'regular', '', 904, 149],
  ['IPKT', 'MAWAR UNGU', 6, 6, 'regular', '', 1001, 155],
];
