/* Biaya Pasien / Kasir-Billing (v0.105.0): akumulasi biaya berjalan per episode (reg.encounter).
   Prinsip "satu sumber, tanpa fitur ganda":
   - Biaya yang sudah tercatat di modul lain (bed/akomodasi, tindakan ICD-9-CM di EHR, order lab/radiologi, ventilator ICU, resep diserahkan)
     DITURUNKAN saat dibaca dan dihargai dari Master Tarif (hcs.*) — tidak disalin ke tabel baru, sehingga tidak ada input ganda.
   - Tabel di sini hanya menyimpan hal yang BELUM punya sumber lain: entri biaya manual petugas, harga obat/BMHP (master tarif belum memuatnya),
     pemetaan item penunjang ke master tarif, pengecualian baris turunan (dengan alasan), plafon klaim INA-CBG (entri casemix), dan jejak audit.
   - Migrasi aditif & idempoten. Tidak ada DROP/TRUNCATE. Baris biaya tidak pernah dihapus — dibatalkan (VOID) dengan alasan. */

export const BIL_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS bil;

CREATE TABLE IF NOT EXISTS bil.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Entri biaya manual (harga satuan DIBEKUKAN saat entri agar total pasien tidak berubah diam-diam bila tarif direvisi)
CREATE TABLE IF NOT EXISTS bil.charge (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id),
  service_date date NOT NULL,
  kind varchar(10) NOT NULL CHECK (kind IN ('TINDAKAN','LAYANAN','OBAT','ALKES','LAINNYA')),
  item_code varchar(60), name varchar(300) NOT NULL,
  qty numeric(10,2) NOT NULL CHECK (qty > 0), unit varchar(20) NOT NULL DEFAULT '',
  unit_price numeric(14,2) NOT NULL CHECK (unit_price >= 0),
  amount numeric(14,2) GENERATED ALWAYS AS (round(qty * unit_price, 2)) STORED,
  cito boolean NOT NULL DEFAULT false,
  price_source varchar(8) NOT NULL DEFAULT 'MANUAL' CHECK (price_source IN ('TARIF','HARGA','MANUAL')),
  schedule_code varchar(40), class_code varchar(8), estimate boolean NOT NULL DEFAULT false,
  note varchar(300) NOT NULL DEFAULT '',
  status varchar(6) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','VOID')),
  void_reason text, voided_by integer REFERENCES users(id) ON DELETE SET NULL, voided_at timestamptz,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_bil_charge_enc ON bil.charge (encounter_id, service_date);

-- Baris turunan yang sengaja tidak ditagihkan (mis. visite dibebaskan, pemetaan kode keliru) — selalu dengan alasan
CREATE TABLE IF NOT EXISTS bil.exclusion (
  encounter_id uuid NOT NULL REFERENCES reg.encounter(encounter_id), line_key varchar(120) NOT NULL, reason text NOT NULL,
  excluded_by integer REFERENCES users(id) ON DELETE SET NULL, excluded_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (encounter_id, line_key));

-- Harga obat / alkes / BMHP (HNA + margin + PPN ditetapkan RS). Beberapa harga per kode menurut tanggal berlaku.
CREATE TABLE IF NOT EXISTS bil.item_price (
  id bigserial PRIMARY KEY, kind varchar(6) NOT NULL CHECK (kind IN ('OBAT','ALKES','BHP')), item_code varchar(60) NOT NULL, name varchar(300) NOT NULL DEFAULT '',
  unit varchar(20) NOT NULL DEFAULT '', price numeric(14,2) NOT NULL CHECK (price >= 0), effective_from date NOT NULL DEFAULT CURRENT_DATE,
  is_active boolean NOT NULL DEFAULT true, source varchar(10) NOT NULL DEFAULT 'RS', note varchar(300) NOT NULL DEFAULT '',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (kind, item_code, effective_from));
CREATE INDEX IF NOT EXISTS ix_bil_price_code ON bil.item_price (kind, item_code);

-- Pemetaan satu kali: pemeriksaan penunjang (cws.service) → tindakan di Master Tarif
CREATE TABLE IF NOT EXISTS bil.item_map (
  src_code varchar(40) PRIMARY KEY, item_type varchar(10) NOT NULL DEFAULT 'TINDAKAN' CHECK (item_type IN ('TINDAKAN','LAYANAN')), item_code varchar(40) NOT NULL,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Plafon klaim (tarif INA-CBG) diisi manual dari hasil grouper/E-Klaim oleh casemix atau MPP
CREATE TABLE IF NOT EXISTS bil.cap (
  encounter_id uuid PRIMARY KEY REFERENCES reg.encounter(encounter_id), cbg_code varchar(20) NOT NULL DEFAULT '', cbg_tariff numeric(14,2) NOT NULL CHECK (cbg_tariff >= 0),
  note varchar(300) NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());

-- Jejak audit (append-only)
CREATE TABLE IF NOT EXISTS bil.log (
  id bigserial PRIMARY KEY, encounter_id uuid, entity varchar(12) NOT NULL, entity_key varchar(120), action varchar(24) NOT NULL, detail jsonb,
  actor_id integer REFERENCES users(id) ON DELETE SET NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_bil_log_enc ON bil.log (encounter_id, at DESC);
`;

/* Pengaturan bawaan (semua bisa diubah di Master Tarif › tab "Biaya Berjalan"). Kode item mengacu ke seed Master Tarif. */
export const BIL_DEFAULTS = {
  // Daftar tarif untuk ESTIMASI bila belum ada daftar tarif RESMI yang berlaku pada tanggal pelayanan. Kosongkan untuk mematikan estimasi.
  fallback_schedule: 'SIMULASI-2027',
  auto: { akomodasi: true, visite: true, kunjungan: true, tindakan: true, penunjang: true, ventilasi: true, resep: true },
  visite_item: 'TK-VIS-SP',          // visite DPJP per hari rawat inap
  rj_item: 'TK-KONS-SP',             // pemeriksaan dokter per kunjungan rawat jalan (bila poli belum punya layanan bertarif)
  igd_item: 'TK-PEM-IGD',            // pemeriksaan dokter IGD
  accommodation: { inpatient: 'RI-REG', isolation: 'RI-ISO', icu: 'RI-ICU', hcu: 'RI-HCU', nicu: 'RI-NICU', picu: 'RI-PICU', maternity: 'RI-REG', perinatology: 'RI-REG', observation: 'RI-REG' },
  vent_items: { INVASIVE: 'TK-VENT', NIV: 'TK-NIV', HFNC: 'TK-HFNC' },
  base_class: 'II',                  // kelas cadangan bila tarif kelas ruang belum diisi
  warn_pct: 85,                      // peringatan bila biaya riil >= 85% plafon INA-CBG
  assumption: true,
};
