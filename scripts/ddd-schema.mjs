/* ATC/DDD — Defined Daily Dose (WHO Collaborating Centre for Drug Statistics Methodology) untuk alert peresepan & evaluasi penggunaan obat.
   Prinsip tanpa data ganda:
     Hierarki & nama ATC     -> cts_concepts (system ATC; DDD hasil impor indeks WHO tetap di properties.ddd sebagai rujukan)
     Aturan DDD + batas aman -> cts_atc_ddd (dikelola Komite Farmasi & Terapi; tidak ditimpa impor/seed)
     Obat formularium        -> cws.drug (+ atc_code, kekuatan per satuan, batas jumlah per resep)
     Hasil cek per item resep-> cws.prescription_item (ddd_value, ddd_ratio, ddd_alerts) untuk telaah farmasi & analitik DU90% */
export const DDD_SCHEMA = `
CREATE TABLE IF NOT EXISTS cts_atc_ddd (
  atc_code varchar(10) NOT NULL, route varchar(8) NOT NULL, ddd numeric NOT NULL CHECK (ddd > 0), uom varchar(8) NOT NULL,
  max_daily numeric CHECK (max_daily IS NULL OR max_daily > 0), note varchar(300) NOT NULL DEFAULT '', source varchar(10) NOT NULL DEFAULT 'WHO',
  is_active boolean NOT NULL DEFAULT true, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (atc_code, route));
CREATE TABLE IF NOT EXISTS cts_ddd_setting (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1), warn_ratio numeric NOT NULL DEFAULT 2, low_ratio numeric NOT NULL DEFAULT 0,
  adult_age smallint NOT NULL DEFAULT 18, dup_class boolean NOT NULL DEFAULT true, dup_exclude varchar(200) NOT NULL DEFAULT 'B05,V',
  updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO cts_ddd_setting (id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE cws.drug ADD COLUMN IF NOT EXISTS atc_code varchar(10);
ALTER TABLE cws.drug ADD COLUMN IF NOT EXISTS dose_per_unit numeric;
ALTER TABLE cws.drug ADD COLUMN IF NOT EXISTS dose_uom varchar(8);
ALTER TABLE cws.drug ADD COLUMN IF NOT EXISTS max_qty numeric;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS atc_code varchar(10);
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS ddd_value numeric;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS ddd_ratio numeric;
ALTER TABLE cws.prescription_item ADD COLUMN IF NOT EXISTS ddd_alerts jsonb;
ALTER TABLE cws.prescription ADD COLUMN IF NOT EXISTS ddd_override_reason text;
CREATE INDEX IF NOT EXISTS ix_cws_rxi_atc ON cws.prescription_item (atc_code) WHERE atc_code IS NOT NULL;
`;

/* DDD resmi WHO (indeks ATC/DDD WHOCC) untuk zat yang ada di data contoh. [atc, rute WHO, ddd, satuan, catatan]
   Rute: O oral · P parenteral · R rektal · Inhal inhalasi · SL sublingual · N nasal · TD transdermal · V vaginal */
export const WHO_DDD = [
  ['A02BC01', 'O', 20, 'mg'], ['A02BC01', 'P', 20, 'mg'], ['A02BC02', 'O', 40, 'mg'], ['A02BC02', 'P', 40, 'mg'], ['A02BC03', 'O', 30, 'mg'],
  ['A03FA01', 'O', 30, 'mg'], ['A03FA01', 'P', 30, 'mg'], ['A04AA01', 'O', 16, 'mg'], ['A04AA01', 'P', 16, 'mg'],
  ['A10AB01', 'P', 40, 'U'], ['A10AB05', 'P', 40, 'U'], ['A10AE04', 'P', 40, 'U'], ['A10BA02', 'O', 2, 'g'], ['A10BB12', 'O', 2, 'mg'],
  ['B01AB01', 'P', 10, 'TU'], ['B01AC04', 'O', 75, 'mg'], ['B01AC06', 'O', 100, 'mg', 'antiplatelet dosis rendah (lokal; WHO: 1 tablet UD) — verifikasi KFT'], ['B02AA02', 'O', 2, 'g'], ['B02AA02', 'P', 1, 'g'],
  ['C03CA01', 'O', 40, 'mg'], ['C03CA01', 'P', 40, 'mg'], ['C07AB07', 'O', 10, 'mg'], ['C08CA01', 'O', 5, 'mg'], ['C09AA01', 'O', 50, 'mg'], ['C09CA01', 'O', 50, 'mg'],
  ['C10AA01', 'O', 30, 'mg'], ['C10AA05', 'O', 20, 'mg'], ['H02AB02', 'O', 1.5, 'mg'], ['H02AB02', 'P', 1.5, 'mg'], ['H02AB04', 'O', 7.5, 'mg'], ['H02AB04', 'P', 20, 'mg'],
  ['J01CA04', 'O', 1.5, 'g'], ['J01CA04', 'P', 3, 'g'], ['J01DD04', 'P', 2, 'g'], ['J01DD08', 'O', 0.4, 'g'], ['J01FA10', 'O', 0.3, 'g'], ['J01FA10', 'P', 0.5, 'g'],
  ['J01MA02', 'O', 1, 'g'], ['J01MA02', 'P', 0.8, 'g'], ['J01XD01', 'P', 1.5, 'g'],
  ['M01AB05', 'O', 0.1, 'g'], ['M01AB05', 'P', 0.1, 'g'], ['M01AB05', 'R', 0.1, 'g'], ['M01AB15', 'O', 30, 'mg'], ['M01AB15', 'P', 30, 'mg'],
  ['M01AE01', 'O', 1.2, 'g'], ['M01AE01', 'P', 1.2, 'g'], ['N02AA01', 'O', 0.1, 'g'], ['N02AA01', 'P', 30, 'mg'], ['N02AX02', 'O', 0.3, 'g'], ['N02AX02', 'P', 0.3, 'g'],
  ['N02BE01', 'O', 3, 'g'], ['N02BE01', 'P', 3, 'g'], ['N02BE01', 'R', 3, 'g'], ['R03AC02', 'O', 12, 'mg'], ['R03AC02', 'Inhal', 10, 'mg', 'larutan inhalasi (nebul)'],
  ['R05CB06', 'O', 90, 'mg'], ['R06AE07', 'O', 10, 'mg'],
];
/* Contoh batas dosis harian maksimum dewasa (bukan bagian DDD WHO) — wajib diverifikasi Komite Farmasi & Terapi. [atc, rute, max, satuan] */
export const MAX_DAILY = [['N02BE01', 'O', 4, 'g'], ['N02BE01', 'P', 4, 'g'], ['N02AX02', 'O', 0.4, 'g'], ['N02AX02', 'P', 0.4, 'g'],
  ['M01AB15', 'P', 120, 'mg'], ['M01AB15', 'O', 40, 'mg'], ['M01AE01', 'O', 3.2, 'g']];
/* Pemetaan ATC untuk obat data contoh formularium (hanya mengisi yang masih kosong) */
export const DRUG_ATC = {
  'OB-PCT500': 'N02BE01', 'OB-PCTINF': 'N02BE01', 'OB-ONDINJ': 'A04AA01', 'OB-ONDTAB': 'A04AA01', 'OB-OMEINJ': 'A02BC01', 'OB-OMECAP': 'A02BC01', 'OB-LANSO': 'A02BC03',
  'OB-CEFTRI': 'J01DD04', 'OB-CEFIX': 'J01DD08', 'OB-AMOX': 'J01CA04', 'OB-METRO': 'J01XD01', 'OB-CIPRO': 'J01MA02', 'OB-AMLO5': 'C08CA01', 'OB-AMLO10': 'C08CA01',
  'OB-CAPTO': 'C09AA01', 'OB-FUROTAB': 'C03CA01', 'OB-FUROINJ': 'C03CA01', 'OB-BISO': 'C07AB07', 'OB-METF': 'A10BA02', 'OB-GLIM': 'A10BB12', 'OB-INSASP': 'A10AB05',
  'OB-INSGLA': 'A10AE04', 'OB-SIMVA': 'C10AA01', 'OB-ATORVA': 'C10AA05', 'OB-ASA80': 'B01AC06', 'OB-CLOPI': 'B01AC04', 'OB-KETOR': 'M01AB15', 'OB-MORF': 'N02AA01',
  'OB-HEPA': 'B01AB01', 'OB-KCL': 'B05XA01', 'OB-DEXA': 'H02AB02', 'OB-MPRED': 'H02AB04', 'OB-SALBNEB': 'R03AC02', 'OB-AMBRO': 'R05CB06', 'OB-CETIR': 'R06AE07',
  'OB-DIPHEN': 'R06AA02', 'OB-NACL': 'B05BB01', 'OB-RL': 'B05BB01', 'OB-D5': 'B05BA03', 'OB-TXA': 'B02AA02',
};
