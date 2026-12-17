/* Resep: obat racik, template campuran, dan paket operasi (v0.98.0). Seluruhnya additive & idempoten (tanpa DROP/TRUNCATE).
   - cws.prescription_item: obat racik = beberapa baris item yang berbagi racik_no; qty = racik_dose × racik_qty (dihitung server)
     sehingga cek alergi / DDD / duplikasi / telaah apoteker / eMAR tetap bekerja per komponen.
   - cws.prescription.prep: bagian non-obat dari paket operasi (instrumen, alkes/BMHP, persiapan pasien) — tidak masuk eMAR.
   - cws.order_template: jenis template (obat | racik | campuran | operasi) + prep untuk paket operasi.
   v0.104.0: racik_note (pembawa/catatan sirup racik) dan orms_request_id (resep/paket operasi yang ditautkan ke permintaan operasi ORMS;
   tanpa FOREIGN KEY lintas skema — keutuhan dicek aplikasi). */
export const RX_TPL_SCHEMA = `
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS racik_no smallint;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS racik_form varchar(12);
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS racik_qty numeric(8,2);
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS racik_dose numeric(8,3);
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS prep jsonb;
ALTER TABLE cws.order_template ADD COLUMN IF NOT EXISTS tpl_type varchar(10) NOT NULL DEFAULT 'obat';
ALTER TABLE cws.order_template ADD COLUMN IF NOT EXISTS prep jsonb;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS racik_note varchar(80);
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS orms_request_id uuid;
CREATE INDEX IF NOT EXISTS ix_cws_rx_orms ON cws.prescription (orms_request_id) WHERE orms_request_id IS NOT NULL;
`;
