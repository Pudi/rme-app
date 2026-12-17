/* SIM-Farmasi (v0.106.0) — Persediaan, Gudang & Distribusi, Pengadaan, Formularium (KFT), Recall, Audit berantai.
   Master Blueprint SIM-Farmasi RSUD R.T. Notopuro Bab 1–3, 5, 8 (ADR-001..005). Prinsip "tanpa fitur ganda":
   - master obat = cws.drug (Formularium) dan BMHP = cws.device (device_kind BHP/IMPLAN/REAGEN) lewat view inv.v_item — TIDAK ada master obat kedua;
   - harga jual obat/BMHP = bil.item_price (Master Tarif › Harga Obat & BMHP) — di sini hanya HNA (harga beli) per batch dari faktur;
   - alur resep/telaah/penyerahan tetap di cws.prescription (TRES); IMMS menyimpan jumlah per pasien — inv hanya menyimpan stok per batch & lokasi.
   Stok = saldo per (lokasi, batch, status) yang diubah HANYA lewat fungsi inv.stock_apply (selalu menulis inv.ledger append-only, menolak saldo negatif).
   Alokasi FEFO atomik di database (inv.take_fefo, row lock) karena driver Neon HTTP tidak mendukung transaksi interaktif.
   Log audit inv.audit: append-only (trigger) + rantai hash SHA-256 (ADR-005). Seluruhnya additive & idempoten — tanpa DROP/TRUNCATE. */
export const INV_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS inv;

CREATE TABLE IF NOT EXISTS inv.setting (id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), config jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS inv.counter (key varchar(40) PRIMARY KEY, n bigint NOT NULL DEFAULT 0);

-- Lokasi stok: 1 gudang pusat + depo (bawaan 11) + 1 lokasi virtual TRANSIT (virtual transit ledger, ADR-003)
CREATE TABLE IF NOT EXISTS inv.location (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL UNIQUE, name varchar(120) NOT NULL,
  kind varchar(8) NOT NULL CHECK (kind IN ('GUDANG','DEPO','TRANSIT')), dispense boolean NOT NULL DEFAULT false,
  serves varchar(40) NOT NULL DEFAULT '', sort smallint NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true,
  notes varchar(300) NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
-- Penugasan petugas ke depo (RBAC + ABAC per depo). Petugas tanpa penugasan boleh memakai semua lokasi.
CREATE TABLE IF NOT EXISTS inv.user_location (user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE, location_id uuid NOT NULL REFERENCES inv.location(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, location_id));

-- Atribut farmasi per item (VEN, LASA, rantai dingin, restriksi Fornas…) — opsional; tanpa baris = nilai bawaan
CREATE TABLE IF NOT EXISTS inv.item_attr (
  item_id uuid PRIMARY KEY, ven char(1) NOT NULL DEFAULT 'E' CHECK (ven IN ('V','E','N')), lasa boolean NOT NULL DEFAULT false, tall_man varchar(120) NOT NULL DEFAULT '',
  cold_chain boolean NOT NULL DEFAULT false, psychotropic boolean NOT NULL DEFAULT false, storage varchar(200) NOT NULL DEFAULT '', ekatalog_code varchar(60) NOT NULL DEFAULT '',
  restriction varchar(300) NOT NULL DEFAULT '', shelf_min_months smallint, pack_size numeric(10,2) NOT NULL DEFAULT 1 CHECK (pack_size > 0),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE OR REPLACE VIEW inv.v_item AS
  SELECT d.id AS item_id, 'OBAT'::varchar(6) AS kind, d.code, d.name, d.unit::varchar(30) AS unit, d.form::varchar(60) AS form, d.strength::varchar(60) AS strength, d.is_active,
    d.high_alert, d.narcotic, d.fornas, d.kfa_code::varchar(40) AS kfa_code, d.atc_code::varchar(10) AS atc_code
  FROM cws.drug d
  UNION ALL
  SELECT v.id, 'BMHP'::varchar(6), v.code, v.name, v.uom::varchar(30), v.packaging::varchar(60), ''::varchar(60), v.is_active, false, false, false, v.kfa_code::varchar(40), NULL::varchar(10)
  FROM cws.device v WHERE v.device_kind IN ('BHP','IMPLAN','REAGEN');

-- Pemasok (PBF)
CREATE TABLE IF NOT EXISTS inv.supplier (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(20) NOT NULL UNIQUE, name varchar(200) NOT NULL,
  pbf_license varchar(80) NOT NULL DEFAULT '', license_exp date, cdob_no varchar(80) NOT NULL DEFAULT '', cdob_exp date, npwp varchar(30) NOT NULL DEFAULT '',
  address varchar(300) NOT NULL DEFAULT '', phone varchar(40) NOT NULL DEFAULT '', email varchar(120) NOT NULL DEFAULT '', contact varchar(120) NOT NULL DEFAULT '',
  pay_term_days smallint NOT NULL DEFAULT 30, lead_days smallint NOT NULL DEFAULT 7, is_active boolean NOT NULL DEFAULT true, notes varchar(300) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());

-- Batch (lot) + saldo per lokasi/status + buku besar append-only
CREATE TABLE IF NOT EXISTS inv.batch (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), item_id uuid NOT NULL, batch_no varchar(60) NOT NULL, expiry date NOT NULL, mfg_date date,
  supplier_id uuid REFERENCES inv.supplier(id) ON DELETE SET NULL, unit_cost numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_cost >= 0), created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (item_id, batch_no, expiry));
CREATE INDEX IF NOT EXISTS ix_inv_batch_no ON inv.batch (lower(batch_no));
CREATE INDEX IF NOT EXISTS ix_inv_batch_exp ON inv.batch (expiry);
CREATE TABLE IF NOT EXISTS inv.stock (
  location_id uuid NOT NULL REFERENCES inv.location(id), batch_id uuid NOT NULL REFERENCES inv.batch(id),
  status varchar(10) NOT NULL DEFAULT 'RELEASED' CHECK (status IN ('RELEASED','QUARANTINE','REJECTED','RECALL')),
  qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (qty >= 0), bin varchar(30) NOT NULL DEFAULT '', hold_reason varchar(300) NOT NULL DEFAULT '', updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (location_id, batch_id, status));
CREATE INDEX IF NOT EXISTS ix_inv_stock_batch ON inv.stock (batch_id);
CREATE INDEX IF NOT EXISTS ix_inv_stock_loc ON inv.stock (location_id, status) WHERE qty > 0;
CREATE TABLE IF NOT EXISTS inv.ledger (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), location_id uuid NOT NULL, batch_id uuid NOT NULL, item_id uuid NOT NULL, status varchar(10) NOT NULL,
  delta numeric(14,3) NOT NULL, kind varchar(16) NOT NULL, ref_type varchar(16) NOT NULL DEFAULT '', ref_id varchar(60) NOT NULL DEFAULT '', actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  note varchar(300) NOT NULL DEFAULT '', balance_after numeric(14,3) NOT NULL);
CREATE INDEX IF NOT EXISTS ix_inv_ledger_item ON inv.ledger (item_id, at DESC);
CREATE INDEX IF NOT EXISTS ix_inv_ledger_batch ON inv.ledger (batch_id, at);
CREATE INDEX IF NOT EXISTS ix_inv_ledger_ref ON inv.ledger (ref_type, ref_id);
CREATE INDEX IF NOT EXISTS ix_inv_ledger_kind ON inv.ledger (kind, at);

-- Par level depo (stok minimal/maksimal) untuk permintaan otomatis
CREATE TABLE IF NOT EXISTS inv.par_level (location_id uuid NOT NULL REFERENCES inv.location(id) ON DELETE CASCADE, item_id uuid NOT NULL,
  min_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (min_qty >= 0), max_qty numeric(14,3) NOT NULL DEFAULT 0 CHECK (max_qty >= min_qty),
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (location_id, item_id));

-- Pengadaan: PR (Purchase Requisition), PO, penerimaan (three-way matching)
CREATE TABLE IF NOT EXISTS inv.pr (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE, status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','REJECTED','CONVERTED')),
  source varchar(8) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('ROP','MANUAL')), note varchar(300) NOT NULL DEFAULT '',
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(),
  decided_by integer REFERENCES users(id) ON DELETE SET NULL, decided_at timestamptz, decision_note varchar(300) NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS inv.pr_line (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), pr_id uuid NOT NULL REFERENCES inv.pr(id) ON DELETE CASCADE, item_id uuid NOT NULL,
  qty numeric(14,3) NOT NULL CHECK (qty > 0), calc jsonb, supplier_id uuid REFERENCES inv.supplier(id) ON DELETE SET NULL, seq smallint NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS inv.po (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE, supplier_id uuid NOT NULL REFERENCES inv.supplier(id),
  status varchar(10) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','APPROVED','SENT','PARTIAL','CLOSED','CANCELLED')),
  order_date date NOT NULL DEFAULT CURRENT_DATE, promised_date date, note varchar(300) NOT NULL DEFAULT '', pr_id uuid REFERENCES inv.pr(id) ON DELETE SET NULL,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), approved_by integer REFERENCES users(id) ON DELETE SET NULL, approved_at timestamptz,
  sent_at timestamptz, closed_at timestamptz, cancel_reason varchar(300) NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS inv.po_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), po_id uuid NOT NULL REFERENCES inv.po(id) ON DELETE CASCADE, item_id uuid NOT NULL,
  qty numeric(14,3) NOT NULL CHECK (qty > 0), unit_price numeric(14,2) NOT NULL DEFAULT 0 CHECK (unit_price >= 0), discount_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct >= 0 AND discount_pct <= 100),
  qty_received numeric(14,3) NOT NULL DEFAULT 0, seq smallint NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_inv_po_line ON inv.po_line (po_id);
CREATE TABLE IF NOT EXISTS inv.receipt (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE, po_id uuid REFERENCES inv.po(id) ON DELETE SET NULL, supplier_id uuid NOT NULL REFERENCES inv.supplier(id),
  location_id uuid NOT NULL REFERENCES inv.location(id), invoice_no varchar(60) NOT NULL, invoice_date date, delivery_note varchar(60) NOT NULL DEFAULT '',
  invoice_subtotal numeric(16,2), tax_invoice boolean NOT NULL DEFAULT true, no_po_reason varchar(200) NOT NULL DEFAULT '', variance_note varchar(300) NOT NULL DEFAULT '',
  match_status varchar(8) NOT NULL DEFAULT 'MATCH' CHECK (match_status IN ('MATCH','VARIANCE')), promised_date date, on_time boolean,
  received_by integer REFERENCES users(id) ON DELETE SET NULL, received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS inv.receipt_line (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), receipt_id uuid NOT NULL REFERENCES inv.receipt(id) ON DELETE CASCADE, po_line_id uuid REFERENCES inv.po_line(id) ON DELETE SET NULL,
  item_id uuid NOT NULL, batch_id uuid NOT NULL REFERENCES inv.batch(id), qty numeric(14,3) NOT NULL CHECK (qty > 0), qty_invoice numeric(14,3),
  unit_price numeric(14,2) NOT NULL DEFAULT 0, discount_pct numeric(5,2) NOT NULL DEFAULT 0, temp_c numeric(4,1), pack_ok boolean NOT NULL DEFAULT true,
  disposition varchar(10) NOT NULL CHECK (disposition IN ('RELEASED','QUARANTINE')), reason varchar(500) NOT NULL DEFAULT '', bin varchar(30) NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_inv_rcl_receipt ON inv.receipt_line (receipt_id);
CREATE INDEX IF NOT EXISTS ix_inv_rcl_batch ON inv.receipt_line (batch_id);

-- Distribusi internal Gudang → Depo / antar depo: REQUESTED → PICKING → PACKED → IN_TRANSIT → RECEIVED (blueprint 3.4)
CREATE TABLE IF NOT EXISTS inv.transfer (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE, from_loc uuid NOT NULL REFERENCES inv.location(id), to_loc uuid NOT NULL REFERENCES inv.location(id),
  status varchar(10) NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED','PICKING','PACKED','IN_TRANSIT','RECEIVED','CANCELLED')),
  cito boolean NOT NULL DEFAULT false, source varchar(8) NOT NULL DEFAULT 'MANUAL' CHECK (source IN ('MANUAL','PAR')), note varchar(300) NOT NULL DEFAULT '', qr_token varchar(40) UNIQUE,
  requested_by integer REFERENCES users(id) ON DELETE SET NULL, requested_at timestamptz NOT NULL DEFAULT now(),
  picking_by integer REFERENCES users(id) ON DELETE SET NULL, picking_at timestamptz, packed_by integer REFERENCES users(id) ON DELETE SET NULL, packed_at timestamptz,
  shipped_by integer REFERENCES users(id) ON DELETE SET NULL, shipped_at timestamptz, received_by integer REFERENCES users(id) ON DELETE SET NULL, received_at timestamptz,
  discrepancy boolean NOT NULL DEFAULT false, cancel_reason varchar(300) NOT NULL DEFAULT '', CHECK (from_loc <> to_loc));
CREATE INDEX IF NOT EXISTS ix_inv_transfer_status ON inv.transfer (status, requested_at DESC);
CREATE TABLE IF NOT EXISTS inv.transfer_line (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transfer_id uuid NOT NULL REFERENCES inv.transfer(id) ON DELETE CASCADE, item_id uuid NOT NULL,
  qty_req numeric(14,3) NOT NULL CHECK (qty_req > 0), qty_ok numeric(14,3), note varchar(200) NOT NULL DEFAULT '', seq smallint NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS inv.transfer_pick (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), transfer_id uuid NOT NULL REFERENCES inv.transfer(id) ON DELETE CASCADE, line_id uuid NOT NULL REFERENCES inv.transfer_line(id) ON DELETE CASCADE,
  batch_id uuid NOT NULL REFERENCES inv.batch(id), qty numeric(14,3) NOT NULL CHECK (qty > 0), bin varchar(30) NOT NULL DEFAULT '',
  qty_received numeric(14,3), recv_note varchar(200) NOT NULL DEFAULT '', resolution varchar(10) CHECK (resolution IS NULL OR resolution IN ('RETURN','WRITEOFF')), resolved_by integer REFERENCES users(id) ON DELETE SET NULL, resolved_at timestamptz, resolve_note varchar(300) NOT NULL DEFAULT '');
CREATE INDEX IF NOT EXISTS ix_inv_pick_transfer ON inv.transfer_pick (transfer_id);

-- Opname (penghitungan fisik) — ringkasan untuk akurasi catatan persediaan
CREATE TABLE IF NOT EXISTS inv.opname (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), location_id uuid NOT NULL REFERENCES inv.location(id), at timestamptz NOT NULL DEFAULT now(),
  by integer REFERENCES users(id) ON DELETE SET NULL, lines integer NOT NULL, diff_lines integer NOT NULL, note varchar(300) NOT NULL DEFAULT '');

-- Recall / penarikan obat per nomor batch (UC-08)
CREATE TABLE IF NOT EXISTS inv.recall (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE, ref_no varchar(80) NOT NULL DEFAULT '', source varchar(60) NOT NULL DEFAULT '', reason text NOT NULL,
  batch_ids uuid[] NOT NULL, status varchar(8) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN','CLOSED')), snapshot jsonb,
  created_by integer REFERENCES users(id) ON DELETE SET NULL, created_at timestamptz NOT NULL DEFAULT now(), closed_by integer REFERENCES users(id) ON DELETE SET NULL, closed_at timestamptz, close_note varchar(300) NOT NULL DEFAULT '');

-- Pengajuan formularium KSM → KFT (UC-01)
CREATE TABLE IF NOT EXISTS inv.fm_proposal (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), number varchar(30) NOT NULL UNIQUE,
  status varchar(10) NOT NULL DEFAULT 'SUBMITTED' CHECK (status IN ('SUBMITTED','SCREENING','REVIEW','APPROVED','REJECTED','WITHDRAWN')),
  ksm varchar(80) NOT NULL DEFAULT '', proposer_id integer REFERENCES users(id) ON DELETE SET NULL, generic_name varchar(200) NOT NULL, form varchar(40) NOT NULL DEFAULT '', strength varchar(60) NOT NULL DEFAULT '',
  unit varchar(30) NOT NULL DEFAULT '', route varchar(30) NOT NULL DEFAULT '', atc_code varchar(10) NOT NULL DEFAULT '', indication text NOT NULL, pathway varchar(200) NOT NULL DEFAULT '',
  est_patients integer NOT NULL DEFAULT 0, evidence text NOT NULL DEFAULT '', econ_note text NOT NULL DEFAULT '', est_annual_cost numeric(16,2), fornas boolean NOT NULL DEFAULT false, restriction varchar(300) NOT NULL DEFAULT '',
  fornas_key varchar(6) NOT NULL DEFAULT 'MERAH', drug_id uuid, decision_note text NOT NULL DEFAULT '', chair_sig jsonb, secretary_sig jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);
CREATE TABLE IF NOT EXISTS inv.fm_review (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), proposal_id uuid NOT NULL REFERENCES inv.fm_proposal(id) ON DELETE CASCADE,
  reviewer_id integer REFERENCES users(id) ON DELETE SET NULL, vote varchar(8) NOT NULL CHECK (vote IN ('SETUJU','TOLAK','CATATAN')), comment text NOT NULL DEFAULT '', at timestamptz NOT NULL DEFAULT now());

-- Hasil verifikasi apoteker atas teks etiket (signa) — nilai final dipakai cetak ulang
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS signa_final varchar(400);
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS signa_final_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS signa_final_at timestamptz;
-- Depo yang melayani resep (diisi saat penyerahan bila stok dipakai)
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS depo_id uuid;

-- Audit append-only berantai hash (ADR-005): tidak dapat diubah/dihapus lewat aplikasi maupun role aplikasi
CREATE TABLE IF NOT EXISTS inv.audit (
  id bigserial PRIMARY KEY, at timestamptz NOT NULL DEFAULT clock_timestamp(), actor_id integer, actor_name varchar(120) NOT NULL DEFAULT '', role varchar(60) NOT NULL DEFAULT '', ip varchar(64) NOT NULL DEFAULT '',
  action varchar(40) NOT NULL, entity varchar(30) NOT NULL DEFAULT '', entity_id varchar(60) NOT NULL DEFAULT '', before jsonb, after jsonb, reason varchar(500) NOT NULL DEFAULT '',
  prev_hash varchar(64), record_hash varchar(64));
CREATE INDEX IF NOT EXISTS ix_inv_audit_at ON inv.audit (at DESC);
CREATE INDEX IF NOT EXISTS ix_inv_audit_entity ON inv.audit (entity, entity_id);
`;

/* Fungsi & pemicu (CREATE OR REPLACE — aman dijalankan ulang). Pesan galat berawalan INV-xxx dipetakan aplikasi menjadi pesan untuk pengguna. */
export const INV_FUNCTIONS = `
CREATE OR REPLACE FUNCTION inv.no_change() RETURNS trigger LANGUAGE plpgsql AS $f$
BEGIN RAISE EXCEPTION 'INV-APPEND: tabel % bersifat append-only (tidak dapat diubah atau dihapus).', TG_TABLE_NAME; END $f$;
DROP TRIGGER IF EXISTS inv_ledger_append_only ON inv.ledger;
CREATE TRIGGER inv_ledger_append_only BEFORE UPDATE OR DELETE ON inv.ledger FOR EACH ROW EXECUTE FUNCTION inv.no_change();
DROP TRIGGER IF EXISTS inv_audit_append_only ON inv.audit;
CREATE TRIGGER inv_audit_append_only BEFORE UPDATE OR DELETE ON inv.audit FOR EACH ROW EXECUTE FUNCTION inv.no_change();

-- hash catatan audit: SHA-256(prev_hash | at(UTC) | actor | action | entity | entity_id | before | after | reason)
CREATE OR REPLACE FUNCTION inv.audit_hash(p_prev text, a inv.audit) RETURNS text LANGUAGE sql IMMUTABLE AS $f$
  SELECT encode(sha256(convert_to(COALESCE(p_prev, '') || '|' || to_char(a.at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') || '|' || COALESCE(a.actor_id::text, '') || '|' || a.action || '|' || a.entity || '|' || a.entity_id || '|' ||
    COALESCE(a.before::text, '') || '|' || COALESCE(a.after::text, '') || '|' || a.reason, 'UTF8')), 'hex') $f$;
CREATE OR REPLACE FUNCTION inv.audit_chain() RETURNS trigger LANGUAGE plpgsql AS $f$
DECLARE v_prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(7414001);
  SELECT record_hash INTO v_prev FROM inv.audit ORDER BY id DESC LIMIT 1;
  NEW.prev_hash := COALESCE(v_prev, repeat('0', 64));
  NEW.record_hash := inv.audit_hash(NEW.prev_hash, NEW);
  RETURN NEW;
END $f$;
DROP TRIGGER IF EXISTS inv_audit_chain ON inv.audit;
CREATE TRIGGER inv_audit_chain BEFORE INSERT ON inv.audit FOR EACH ROW EXECUTE FUNCTION inv.audit_chain();
CREATE OR REPLACE FUNCTION inv.audit_verify() RETURNS TABLE (checked bigint, broken_id bigint) LANGUAGE sql STABLE AS $f$
  SELECT count(*)::bigint, min(id) FILTER (WHERE bad) FROM (
    SELECT a.id, (a.record_hash IS DISTINCT FROM inv.audit_hash(a.prev_hash, a) OR a.prev_hash IS DISTINCT FROM COALESCE(lag(a.record_hash) OVER (ORDER BY a.id), repeat('0', 64))) AS bad FROM inv.audit a) x $f$;

CREATE OR REPLACE FUNCTION inv.next_no(p_prefix text) RETURNS text LANGUAGE plpgsql AS $f$
DECLARE v_key text := p_prefix || to_char(now() AT TIME ZONE 'Asia/Jakarta', '-YYYY-MM'); v_n bigint;
BEGIN
  INSERT INTO inv.counter (key, n) VALUES (v_key, 1) ON CONFLICT (key) DO UPDATE SET n = inv.counter.n + 1 RETURNING n INTO v_n;
  RETURN v_key || '-' || lpad(v_n::text, 4, '0');
END $f$;

-- Satu-satunya jalan mengubah saldo: menulis ledger, menolak saldo negatif
CREATE OR REPLACE FUNCTION inv.stock_apply(p_loc uuid, p_batch uuid, p_status text, p_delta numeric, p_kind text, p_ref_type text, p_ref_id text, p_actor integer, p_note text, p_bin text DEFAULT NULL)
RETURNS numeric LANGUAGE plpgsql AS $f$
DECLARE v_item uuid; v_bal numeric;
BEGIN
  SELECT item_id INTO v_item FROM inv.batch WHERE id = p_batch;
  IF v_item IS NULL THEN RAISE EXCEPTION 'INV-BATCH: batch tidak ditemukan.'; END IF;
  IF p_delta = 0 THEN RETURN 0; END IF;
  IF p_delta > 0 THEN
    INSERT INTO inv.stock (location_id, batch_id, status, qty, bin) VALUES (p_loc, p_batch, p_status, p_delta, COALESCE(p_bin, ''))
      ON CONFLICT (location_id, batch_id, status) DO UPDATE SET qty = inv.stock.qty + EXCLUDED.qty, updated_at = now(), bin = COALESCE(NULLIF(p_bin, ''), inv.stock.bin)
      RETURNING qty INTO v_bal;
  ELSE
    UPDATE inv.stock SET qty = qty + p_delta, updated_at = now() WHERE location_id = p_loc AND batch_id = p_batch AND status = p_status AND qty + p_delta >= 0 RETURNING qty INTO v_bal;
    IF NOT FOUND THEN RAISE EXCEPTION 'INV-NEG: saldo stok batch tidak cukup untuk dikurangi % (lokasi/batch/status tidak mencukupi).', -p_delta; END IF;
  END IF;
  INSERT INTO inv.ledger (location_id, batch_id, item_id, status, delta, kind, ref_type, ref_id, actor_id, note, balance_after)
    VALUES (p_loc, p_batch, v_item, p_status, p_delta, p_kind, COALESCE(p_ref_type, ''), COALESCE(p_ref_id, ''), p_actor, COALESCE(left(p_note, 300), ''), v_bal);
  RETURN v_bal;
END $f$;

-- Alokasi FEFO atomik (ED terdekat dulu; hanya RELEASED & belum kedaluwarsa). p_strict=true → galat INV-SHORT bila kurang (seluruh transaksi dibatalkan)
CREATE OR REPLACE FUNCTION inv.take_fefo(p_loc uuid, p_item uuid, p_qty numeric, p_kind text, p_ref_type text, p_ref_id text, p_actor integer, p_strict boolean, p_for_transfer boolean DEFAULT false, p_near_months integer DEFAULT 3)
RETURNS jsonb LANGUAGE plpgsql AS $f$
DECLARE r record; v_left numeric := p_qty; v_take numeric; v_out jsonb := '[]'::jsonb; v_today date := (now() AT TIME ZONE 'Asia/Jakarta')::date;
BEGIN
  FOR r IN SELECT s.batch_id, s.qty, b.expiry, b.batch_no FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id
    WHERE s.location_id = p_loc AND b.item_id = p_item AND s.status = 'RELEASED' AND s.qty > 0 AND b.expiry >= v_today
      AND (NOT p_for_transfer OR b.expiry > (v_today + make_interval(months => p_near_months))::date)
    ORDER BY b.expiry, b.created_at, b.id FOR UPDATE OF s
  LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(v_left, r.qty);
    PERFORM inv.stock_apply(p_loc, r.batch_id, 'RELEASED', -v_take, p_kind, p_ref_type, p_ref_id, p_actor, '');
    v_out := v_out || jsonb_build_object('batch_id', r.batch_id, 'qty', v_take, 'expiry', r.expiry, 'batch_no', r.batch_no);
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0 AND p_strict THEN RAISE EXCEPTION 'INV-SHORT: stok layak pakai kurang % dari % yang dibutuhkan.', v_left, p_qty; END IF;
  RETURN jsonb_build_object('taken', v_out, 'short', GREATEST(v_left, 0));
END $f$;

-- Pindah status (karantina ↔ layak, tolak, recall) tanpa mengubah total
CREATE OR REPLACE FUNCTION inv.set_status(p_loc uuid, p_batch uuid, p_from text, p_to text, p_qty numeric, p_ref_type text, p_ref_id text, p_actor integer, p_note text)
RETURNS void LANGUAGE plpgsql AS $f$
BEGIN
  IF p_from = p_to OR p_qty <= 0 THEN RETURN; END IF;
  PERFORM inv.stock_apply(p_loc, p_batch, p_from, -p_qty, 'STATUS', p_ref_type, p_ref_id, p_actor, left('keluar ' || p_from || ': ' || COALESCE(p_note, ''), 300));
  PERFORM inv.stock_apply(p_loc, p_batch, p_to, p_qty, 'STATUS', p_ref_type, p_ref_id, p_actor, left('masuk ' || p_to || ': ' || COALESCE(p_note, ''), 300));
  UPDATE inv.stock SET hold_reason = left(COALESCE(p_note, ''), 300) WHERE location_id = p_loc AND batch_id = p_batch AND status = p_to;
END $f$;

-- Penerimaan satu baris: batch (upsert) + baris penerimaan + saldo (RELEASED / QUARANTINE) + PO terpenuhi
CREATE OR REPLACE FUNCTION inv.receive_line(p_receipt uuid, p_po_line uuid, p_item uuid, p_loc uuid, p_supplier uuid, p_batch_no text, p_expiry date, p_mfg date, p_qty numeric, p_qty_inv numeric,
  p_price numeric, p_disc numeric, p_temp numeric, p_pack_ok boolean, p_disp text, p_reason text, p_bin text, p_actor integer)
RETURNS uuid LANGUAGE plpgsql AS $f$
DECLARE v_batch uuid;
BEGIN
  INSERT INTO inv.batch (item_id, batch_no, expiry, mfg_date, supplier_id, unit_cost) VALUES (p_item, p_batch_no, p_expiry, p_mfg, p_supplier, round(p_price * (1 - p_disc / 100), 2))
    ON CONFLICT (item_id, batch_no, expiry) DO UPDATE SET mfg_date = COALESCE(inv.batch.mfg_date, EXCLUDED.mfg_date) RETURNING id INTO v_batch;
  INSERT INTO inv.receipt_line (receipt_id, po_line_id, item_id, batch_id, qty, qty_invoice, unit_price, discount_pct, temp_c, pack_ok, disposition, reason, bin)
    VALUES (p_receipt, p_po_line, p_item, v_batch, p_qty, p_qty_inv, p_price, p_disc, p_temp, p_pack_ok, p_disp, COALESCE(p_reason, ''), COALESCE(p_bin, ''));
  PERFORM inv.stock_apply(p_loc, v_batch, p_disp, p_qty, 'RECEIPT', 'RECEIPT', p_receipt::text, p_actor, left(COALESCE(p_reason, ''), 300), p_bin);
  IF p_disp = 'QUARANTINE' THEN UPDATE inv.stock SET hold_reason = left(COALESCE(p_reason, ''), 300) WHERE location_id = p_loc AND batch_id = v_batch AND status = 'QUARANTINE'; END IF;
  IF p_po_line IS NOT NULL THEN UPDATE inv.po_line SET qty_received = qty_received + p_qty WHERE id = p_po_line; END IF;
  RETURN v_batch;
END $f$;

-- Kirim transfer (scan keluar gudang): saldo dipindah atomik ke lokasi virtual TRANSIT
CREATE OR REPLACE FUNCTION inv.ship_transfer(p_transfer uuid, p_actor integer) RETURNS integer LANGUAGE plpgsql AS $f$
DECLARE t record; k record; v_transit uuid; v_n integer := 0;
BEGIN
  SELECT * INTO t FROM inv.transfer WHERE id = p_transfer FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'INV-TRF: transfer tidak ditemukan.'; END IF;
  IF t.status <> 'PACKED' THEN RAISE EXCEPTION 'INV-TRF: transfer berstatus % — hanya yang sudah dikemas (PACKED) yang dapat dikirim.', t.status; END IF;
  SELECT id INTO v_transit FROM inv.location WHERE kind = 'TRANSIT' ORDER BY created_at LIMIT 1;
  IF v_transit IS NULL THEN RAISE EXCEPTION 'INV-TRF: lokasi virtual TRANSIT belum ada.'; END IF;
  FOR k IN SELECT * FROM inv.transfer_pick WHERE transfer_id = p_transfer ORDER BY id LOOP
    PERFORM inv.stock_apply(t.from_loc, k.batch_id, 'RELEASED', -k.qty, 'XFER_OUT', 'TRANSFER', t.number, p_actor, 'dikirim ke transit');
    PERFORM inv.stock_apply(v_transit, k.batch_id, 'RELEASED', k.qty, 'XFER_TRANSIT', 'TRANSFER', t.number, p_actor, 'dalam perjalanan');
    v_n := v_n + 1;
  END LOOP;
  UPDATE inv.transfer SET status = 'IN_TRANSIT', shipped_by = p_actor, shipped_at = now() WHERE id = p_transfer;
  RETURN v_n;
END $f$;

-- Terima transfer (scan di depo). p_recv = [{pick_id, qty, note}]; selisih tetap di TRANSIT sampai diselesaikan (inv.resolve_pick)
CREATE OR REPLACE FUNCTION inv.receive_transfer(p_transfer uuid, p_actor integer, p_recv jsonb) RETURNS boolean LANGUAGE plpgsql AS $f$
DECLARE t record; k record; v_transit uuid; v_q numeric; v_note text; v_diff boolean := false;
BEGIN
  SELECT * INTO t FROM inv.transfer WHERE id = p_transfer FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'INV-TRF: transfer tidak ditemukan.'; END IF;
  IF t.status <> 'IN_TRANSIT' THEN RAISE EXCEPTION 'INV-TRF: transfer berstatus % — hanya yang dalam perjalanan yang dapat diterima.', t.status; END IF;
  SELECT id INTO v_transit FROM inv.location WHERE kind = 'TRANSIT' ORDER BY created_at LIMIT 1;
  FOR k IN SELECT * FROM inv.transfer_pick WHERE transfer_id = p_transfer ORDER BY id LOOP
    SELECT COALESCE((x->>'qty')::numeric, k.qty), COALESCE(x->>'note', '') INTO v_q, v_note FROM jsonb_array_elements(p_recv) x WHERE x->>'pick_id' = k.id::text LIMIT 1;
    IF NOT FOUND THEN v_q := k.qty; v_note := ''; END IF;
    IF v_q < 0 OR v_q > k.qty THEN RAISE EXCEPTION 'INV-TRF: jumlah diterima di luar jumlah dikirim.'; END IF;
    IF v_q > 0 THEN
      PERFORM inv.stock_apply(v_transit, k.batch_id, 'RELEASED', -v_q, 'XFER_TRANSIT', 'TRANSFER', t.number, p_actor, 'diterima depo');
      PERFORM inv.stock_apply(t.to_loc, k.batch_id, 'RELEASED', v_q, 'XFER_IN', 'TRANSFER', t.number, p_actor, '', k.bin);
    END IF;
    UPDATE inv.transfer_pick SET qty_received = v_q, recv_note = left(v_note, 200) WHERE id = k.id;
    IF v_q < k.qty THEN v_diff := true; END IF;
  END LOOP;
  UPDATE inv.transfer SET status = 'RECEIVED', received_by = p_actor, received_at = now(), discrepancy = v_diff WHERE id = p_transfer;
  RETURN v_diff;
END $f$;

-- Selesaikan selisih transit: RETURN = kembali ke gudang asal; WRITEOFF = dihapus (hilang/rusak di perjalanan)
CREATE OR REPLACE FUNCTION inv.resolve_pick(p_pick uuid, p_action text, p_actor integer, p_note text) RETURNS numeric LANGUAGE plpgsql AS $f$
DECLARE k record; t record; v_transit uuid; v_short numeric;
BEGIN
  SELECT * INTO k FROM inv.transfer_pick WHERE id = p_pick FOR UPDATE;
  IF k.id IS NULL THEN RAISE EXCEPTION 'INV-TRF: baris transfer tidak ditemukan.'; END IF;
  SELECT * INTO t FROM inv.transfer WHERE id = k.transfer_id;
  IF t.status <> 'RECEIVED' OR k.qty_received IS NULL THEN RAISE EXCEPTION 'INV-TRF: selisih hanya dapat diselesaikan setelah transfer diterima.'; END IF;
  IF k.resolution IS NOT NULL THEN RAISE EXCEPTION 'INV-TRF: selisih sudah diselesaikan.'; END IF;
  v_short := k.qty - k.qty_received;
  IF v_short <= 0 THEN RAISE EXCEPTION 'INV-TRF: tidak ada selisih pada baris ini.'; END IF;
  SELECT id INTO v_transit FROM inv.location WHERE kind = 'TRANSIT' ORDER BY created_at LIMIT 1;
  IF p_action = 'RETURN' THEN
    PERFORM inv.stock_apply(v_transit, k.batch_id, 'RELEASED', -v_short, 'XFER_TRANSIT', 'TRANSFER', t.number, p_actor, 'selisih kembali ke asal');
    PERFORM inv.stock_apply(t.from_loc, k.batch_id, 'RELEASED', v_short, 'XFER_RETURN', 'TRANSFER', t.number, p_actor, left(COALESCE(p_note, ''), 300));
  ELSE
    PERFORM inv.stock_apply(v_transit, k.batch_id, 'RELEASED', -v_short, 'LOSS', 'TRANSFER', t.number, p_actor, left('selisih dihapus: ' || COALESCE(p_note, ''), 300));
  END IF;
  UPDATE inv.transfer_pick SET resolution = p_action, resolved_by = p_actor, resolved_at = now(), resolve_note = left(COALESCE(p_note, ''), 300) WHERE id = p_pick;
  RETURN v_short;
END $f$;
`;

/* Pengaturan & lokasi awal. Lokasi ditanam SEKALI (penanda app_migration_marks) agar perubahan/nonaktif oleh admin tidak ditimpa. */
export const INV_LOCATIONS = [
  // [kode, nama, jenis, melayani pasien?, melayani (AMB/EMER/IMP/CHEMO/OR), urutan]
  ['GFP', 'Gudang Farmasi Pusat (Logistik Induk)', 'GUDANG', false, '', 10],
  ['DRJ-BPJS', 'Depo Rawat Jalan Reguler (BPJS)', 'DEPO', true, 'AMB', 20],
  ['DRJ-EKS', 'Depo Rawat Jalan Eksekutif / Non-JKN', 'DEPO', true, 'AMB', 30],
  ['DIGD', 'Depo Instalasi Gawat Darurat (IGD)', 'DEPO', true, 'EMER', 40],
  ['DRI-UTM', 'Depo Rawat Inap Utama (Gedung Medikal/Bedah)', 'DEPO', true, 'IMP', 50],
  ['DRI-VIP', 'Depo Rawat Inap Paviliun / VIP', 'DEPO', true, 'IMP', 60],
  ['DIBS', 'Depo Instalasi Bedah Sentral (IBS / Kamar Operasi)', 'DEPO', true, 'OR', 70],
  ['DICU', 'Depo Intensive Care (ICU / ICCU / PICU / NICU)', 'DEPO', true, 'IMP', 80],
  ['DOBG', 'Depo Kebidanan & Kandungan (PONEK / VK)', 'DEPO', true, 'IMP', 90],
  ['DONK', 'Depo Kemoterapi & Onkologi (Sitostatika)', 'DEPO', true, 'CHEMO', 100],
  ['DHD', 'Depo Hemodialisis & Penunjang Diagnostik', 'DEPO', true, '', 110],
  ['TRANSIT', 'Dalam Perjalanan (virtual transit ledger)', 'TRANSIT', false, '', 900],
];
