/* SIM-Farmasi fase 2 (v0.107.0) — aturan depo, jangkar hash harian (WORM), unit cost & umpan BMHP, BCMA, mesin ATDPS/UDD, e-Katalog.
   Tambahan di atas skema `inv` (scripts/inv-schema.mjs); seluruhnya additive & idempoten — tanpa DROP/TRUNCATE.
   Tidak ada benih aturan/pengaturan: pengaturan baru digabung dengan nilai bawaan saat dibaca (lib/inv.js). */
export const INV2_SCHEMA = `
-- Aturan depo: kombinasi syarat (jenis kunjungan, jalur layanan, penjamin, poli, ruang rawat, sitostatika) → depo pelayanan resep.
-- Kolom syarat berisi daftar dipisah koma (kosong = apa saja). Aturan pertama yang cocok menurut prioritas menang (lib/inv-depo-calc.js).
CREATE TABLE IF NOT EXISTS inv.depo_rule (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name varchar(120) NOT NULL, priority smallint NOT NULL DEFAULT 100 CHECK (priority BETWEEN 1 AND 999),
  depo_id uuid NOT NULL REFERENCES inv.location(id), klass varchar(40) NOT NULL DEFAULT '', line varchar(60) NOT NULL DEFAULT '', payer varchar(120) NOT NULL DEFAULT '',
  clinic text NOT NULL DEFAULT '', ward text NOT NULL DEFAULT '', chemo varchar(3) NOT NULL DEFAULT '' CHECK (chemo IN ('', 'yes', 'no')),
  note varchar(300) NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_inv_depo_rule ON inv.depo_rule (is_active, priority);

-- Jangkar hash harian (anti-gangguan, ADR-005 lanjutan): satu baris per hari, berantai, append-only. Memuat kepala rantai inv.audit dan ringkasan kumulatif inv.ledger
-- sehingga penghapusan/perubahan catatan lama terdeteksi walau pelakunya menyentuh tabel langsung. Salinan hash ke penyimpanan luar (cetak/surel) menjadikannya WORM sejati.
CREATE TABLE IF NOT EXISTS inv.anchor (
  id bigserial PRIMARY KEY, day date NOT NULL UNIQUE, at timestamptz NOT NULL DEFAULT clock_timestamp(),
  audit_id bigint, audit_hash varchar(64), audit_count bigint NOT NULL DEFAULT 0,
  ledger_id bigint NOT NULL DEFAULT 0, ledger_digest varchar(64) NOT NULL, ledger_count bigint NOT NULL DEFAULT 0,
  prev_hash varchar(64), anchor_hash varchar(64), source varchar(10) NOT NULL DEFAULT 'AUTO', actor_id integer REFERENCES users(id) ON DELETE SET NULL, note varchar(300) NOT NULL DEFAULT '');

-- Pindai di sisi tempat tidur (BCMA): setiap percobaan pindai (cocok / tidak cocok / pemberian tanpa pindai) tercatat untuk mutu & pelaporan insiden
CREATE TABLE IF NOT EXISTS inv.bcma_scan (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), user_id integer REFERENCES users(id) ON DELETE SET NULL, encounter_id uuid, handover_item_id uuid, order_item_id uuid,
  patient_scan varchar(80) NOT NULL DEFAULT '', drug_scan varchar(120) NOT NULL DEFAULT '', result varchar(10) NOT NULL CHECK (result IN ('OK','MISMATCH','OVERRIDE')),
  problems jsonb NOT NULL DEFAULT '[]'::jsonb, consumed boolean NOT NULL DEFAULT false, note varchar(300) NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_inv_bcma_enc ON inv.bcma_scan (encounter_id, at DESC);
CREATE INDEX IF NOT EXISTS ix_inv_bcma_at ON inv.bcma_scan (at DESC);

-- Pemakaian BMHP/obat dari ruangan atau kamar operasi (umpan konsumsi untuk ROP). Pemakaian yang ditagihkan lewat Kasir (bil.charge ALKES) dibaca otomatis tanpa disalin.
CREATE TABLE IF NOT EXISTS inv.usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), at timestamptz NOT NULL DEFAULT now(), day date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Jakarta')::date),
  location_id uuid NOT NULL REFERENCES inv.location(id), item_id uuid NOT NULL, qty numeric(14,3) NOT NULL CHECK (qty > 0), unit_cost numeric(14,2),
  source varchar(10) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','FEED')), unit_name varchar(80) NOT NULL DEFAULT '', encounter_id uuid, ref varchar(60) NOT NULL DEFAULT '',
  stock_taken boolean NOT NULL DEFAULT false, note varchar(300) NOT NULL DEFAULT '', actor_id integer REFERENCES users(id) ON DELETE SET NULL, voided boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS ix_inv_usage_item ON inv.usage (item_id, day);
CREATE INDEX IF NOT EXISTS ix_inv_usage_loc ON inv.usage (location_id, day);

-- Antarmuka mesin ATDPS (automated tablet dispensing) / UDD (unit dose dispensing): mesin menarik antrean pekerjaan dan mengirim hasil dengan kunci perangkat
CREATE TABLE IF NOT EXISTS inv.machine (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL UNIQUE, name varchar(120) NOT NULL, kind varchar(5) NOT NULL DEFAULT 'ATDPS' CHECK (kind IN ('ATDPS','UDD')),
  location_id uuid REFERENCES inv.location(id), key_hash varchar(64) NOT NULL DEFAULT '', key_hint varchar(8) NOT NULL DEFAULT '', is_active boolean NOT NULL DEFAULT true, last_seen timestamptz,
  notes varchar(300) NOT NULL DEFAULT '', created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS inv.machine_cell (machine_id uuid NOT NULL REFERENCES inv.machine(id) ON DELETE CASCADE, item_id uuid NOT NULL, cell varchar(30) NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (machine_id, item_id));
CREATE TABLE IF NOT EXISTS inv.machine_job (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), machine_id uuid NOT NULL REFERENCES inv.machine(id), rx_id uuid NOT NULL, number varchar(40) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'QUEUED' CHECK (status IN ('QUEUED','SENT','DONE','PARTIAL','FAILED','CANCELLED')), payload jsonb NOT NULL, result jsonb, error varchar(300) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, done_at timestamptz);
CREATE INDEX IF NOT EXISTS ix_inv_mjob ON inv.machine_job (machine_id, status, created_at);
CREATE INDEX IF NOT EXISTS ix_inv_mjob_rx ON inv.machine_job (rx_id);

-- e-Katalog LKPP: harga acuan per kode e-Katalog (impor berkas/sinkron API). Dipakai membandingkan harga PO dan menandai obat tanpa tayang.
CREATE TABLE IF NOT EXISTS inv.ekat_price (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), ekatalog_code varchar(60) NOT NULL, product_name varchar(300) NOT NULL DEFAULT '', manufacturer varchar(160) NOT NULL DEFAULT '', supplier varchar(160) NOT NULL DEFAULT '',
  price numeric(14,2) NOT NULL CHECK (price >= 0), unit varchar(30) NOT NULL DEFAULT '', valid_from date, valid_to date, source varchar(10) NOT NULL DEFAULT 'IMPORT' CHECK (source IN ('IMPORT','API','MANUAL')),
  batch_id uuid, imported_at timestamptz NOT NULL DEFAULT now(), imported_by integer REFERENCES users(id) ON DELETE SET NULL);
CREATE INDEX IF NOT EXISTS ix_inv_ekat ON inv.ekat_price (ekatalog_code, valid_to);
CREATE TABLE IF NOT EXISTS inv.ekat_import (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), at timestamptz NOT NULL DEFAULT now(), by integer REFERENCES users(id) ON DELETE SET NULL, source varchar(10) NOT NULL,
  file_name varchar(160) NOT NULL DEFAULT '', rows_total integer NOT NULL DEFAULT 0, rows_ok integer NOT NULL DEFAULT 0, rows_bad integer NOT NULL DEFAULT 0, note varchar(300) NOT NULL DEFAULT '');

`;

/* Fungsi & pemicu fase 2 (CREATE OR REPLACE — aman dijalankan ulang) */
export const INV2_FUNCTIONS = `
-- Jangkar harian: tidak dapat diubah/dihapus; hash berantai
DROP TRIGGER IF EXISTS inv_anchor_append_only ON inv.anchor;
CREATE TRIGGER inv_anchor_append_only BEFORE UPDATE OR DELETE ON inv.anchor FOR EACH ROW EXECUTE FUNCTION inv.no_change();

CREATE OR REPLACE FUNCTION inv.anchor_hash(a inv.anchor) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT encode(sha256(convert_to(COALESCE(a.prev_hash, '') || '|' || a.day::text || '|' || COALESCE(a.audit_id::text, '') || '|' || COALESCE(a.audit_hash, '') || '|' || a.audit_count::text || '|' ||
    a.ledger_id::text || '|' || a.ledger_digest || '|' || a.ledger_count::text, 'UTF8')), 'hex') $f$;
CREATE OR REPLACE FUNCTION inv.anchor_chain() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE v_prev text;
BEGIN
  SELECT anchor_hash INTO v_prev FROM inv.anchor ORDER BY id DESC LIMIT 1;
  NEW.prev_hash := COALESCE(v_prev, repeat('0', 64));
  NEW.anchor_hash := inv.anchor_hash(NEW);
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS inv_anchor_chain ON inv.anchor;
CREATE TRIGGER inv_anchor_chain BEFORE INSERT ON inv.anchor FOR EACH ROW EXECUTE FUNCTION inv.anchor_chain();

-- potongan buku besar (id > p_from AND id <= p_to) dalam bentuk teks stabil untuk ringkasan kumulatif
CREATE OR REPLACE FUNCTION inv.ledger_chunk(p_from bigint, p_to bigint) RETURNS text LANGUAGE sql STABLE AS $f$
  SELECT COALESCE(string_agg(g.id::text || ':' || g.item_id::text || ':' || g.batch_id::text || ':' || g.location_id::text || ':' || g.status || ':' || g.delta::text || ':' || g.kind || ':' || g.balance_after::text, ',' ORDER BY g.id), '')
  FROM inv.ledger g WHERE g.id > p_from AND g.id <= p_to $f$;

-- Buat jangkar untuk hari ini (Asia/Jakarta); bila sudah ada, kembalikan yang ada (idempoten, aman dipanggil paralel)
CREATE OR REPLACE FUNCTION inv.anchor_now(p_actor integer, p_source text, p_note text DEFAULT '') RETURNS inv.anchor LANGUAGE plpgsql AS $f$
DECLARE v_day date := (now() AT TIME ZONE 'Asia/Jakarta')::date; v_prev inv.anchor; v_ex inv.anchor; v_aid bigint; v_ah text; v_ac bigint; v_lid bigint; v_lc bigint; v_ld text; v_row inv.anchor;
BEGIN
  PERFORM pg_advisory_xact_lock(7414002);
  SELECT * INTO v_ex FROM inv.anchor WHERE day = v_day;
  IF FOUND THEN RETURN v_ex; END IF;
  SELECT * INTO v_prev FROM inv.anchor ORDER BY id DESC LIMIT 1;
  SELECT id, record_hash INTO v_aid, v_ah FROM inv.audit ORDER BY id DESC LIMIT 1;
  SELECT count(*) INTO v_ac FROM inv.audit WHERE v_aid IS NOT NULL AND id <= v_aid;
  SELECT COALESCE(max(id), 0), count(*) INTO v_lid, v_lc FROM inv.ledger;
  v_ld := encode(sha256(convert_to(COALESCE(v_prev.ledger_digest, repeat('0', 64)) || '|' || inv.ledger_chunk(COALESCE(v_prev.ledger_id, 0), v_lid), 'UTF8')), 'hex');
  INSERT INTO inv.anchor (day, audit_id, audit_hash, audit_count, ledger_id, ledger_digest, ledger_count, source, actor_id, note)
    VALUES (v_day, v_aid, v_ah, v_ac, v_lid, v_ld, v_lc, left(p_source, 10), p_actor, left(COALESCE(p_note, ''), 300)) RETURNING * INTO v_row;
  RETURN v_row;
END $f$;

-- Verifikasi seluruh jangkar: rantai jangkar, catatan audit yang dijangkarkan, jumlah audit, dan ringkasan buku besar
CREATE OR REPLACE FUNCTION inv.anchor_verify() RETURNS TABLE (checked bigint, broken_id bigint, reason text) LANGUAGE plpgsql STABLE AS $f$
DECLARE r inv.anchor; v_prev text := repeat('0', 64); v_pld text := repeat('0', 64); v_plid bigint := 0; v_ld text; v_n bigint := 0; v_ah text; v_cnt bigint;
BEGIN
  FOR r IN SELECT * FROM inv.anchor ORDER BY id LOOP
    v_n := v_n + 1;
    IF r.prev_hash IS DISTINCT FROM v_prev THEN RETURN QUERY SELECT v_n, r.id, 'Rantai jangkar terputus (jangkar sebelumnya hilang atau berubah)'::text; RETURN; END IF;
    IF r.anchor_hash IS DISTINCT FROM inv.anchor_hash(r) THEN RETURN QUERY SELECT v_n, r.id, 'Isi jangkar tidak cocok dengan hash-nya'::text; RETURN; END IF;
    IF r.audit_id IS NOT NULL THEN
      SELECT record_hash INTO v_ah FROM inv.audit WHERE id = r.audit_id;
      IF v_ah IS DISTINCT FROM r.audit_hash THEN RETURN QUERY SELECT v_n, r.id, 'Catatan audit yang dijangkarkan berubah atau hilang'::text; RETURN; END IF;
      SELECT count(*) INTO v_cnt FROM inv.audit WHERE id <= r.audit_id;
      IF v_cnt <> r.audit_count THEN RETURN QUERY SELECT v_n, r.id, 'Jumlah catatan audit sebelum jangkar berkurang/bertambah'::text; RETURN; END IF;
    END IF;
    v_ld := encode(sha256(convert_to(v_pld || '|' || inv.ledger_chunk(v_plid, r.ledger_id), 'UTF8')), 'hex');
    IF v_ld IS DISTINCT FROM r.ledger_digest THEN RETURN QUERY SELECT v_n, r.id, 'Buku besar stok berubah setelah dijangkarkan'::text; RETURN; END IF;
    v_prev := r.anchor_hash; v_pld := r.ledger_digest; v_plid := r.ledger_id;
  END LOOP;
  RETURN QUERY SELECT v_n, NULL::bigint, NULL::text;
END $f$;
`;
