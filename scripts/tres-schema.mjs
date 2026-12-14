/* TRES Farmasi (v0.86): Terima/Telaah → Racik → Etiket → Serah.
   Status resep tetap ('ordered','verified','dispensed','cancelled'); tahap Racik & Etiket berjalan di dalam status 'verified'
   dan dilacak lewat kolom compounded_* / labeled_*. Perubahan obat oleh apoteker disimpan per item (nilai asli di kolom orig)
   agar dokter penulis resep dapat melihat & menanggapi (imms.intervention). Seluruhnya additive & idempoten. */
export const TRES_SCHEMA = `
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS compounded_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS compounded_at timestamptz;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS compound_note varchar(500);
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS labeled_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS labeled_at timestamptz;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS label_count integer NOT NULL DEFAULT 0;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS pharmacy_changed boolean NOT NULL DEFAULT false;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS orig jsonb;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS change_reason varchar(300);
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS changed_by integer REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS changed_at timestamptz;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS excluded boolean NOT NULL DEFAULT false;
CREATE INDEX IF NOT EXISTS ix_rx_tres_stage ON cws.prescription (status, compounded_at, labeled_at) WHERE status = 'verified';
`;
