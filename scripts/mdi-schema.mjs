/* Master Data Integration (SATUSEHAT): Wilayah, MSI/Fasilitas Kesehatan, Organisasi, Tenaga Kesehatan.
   - Wilayah: kode Kemendagri (bertitik, mis. 35.15.01.2001) dan kode SATUSEHAT tanpa titik (address.extension administrativeCode).
   - Organisasi: hierarki Organization SATUSEHAT — root = faskes (Organization ID dari SATUSEHAT), sub-organisasi type "dept" (partOf).
   - Tenaga kesehatan: Practitioner dicari dengan NIK → Nomor IHS (tidak dibuat lokal). NIK disimpan terenkripsi (lib/pii).
   - STR berlaku seumur hidup, SIP 5 tahun (UU 17/2023) — tanggal tetap dicatat untuk pemantauan. */
export const MDI_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS mdi;
CREATE TABLE IF NOT EXISTS mdi.region (
  code varchar(13) PRIMARY KEY, code_plain varchar(10) NOT NULL UNIQUE, level smallint NOT NULL CHECK (level BETWEEN 1 AND 4),
  name text NOT NULL, parent_code varchar(13) REFERENCES mdi.region(code) ON UPDATE CASCADE, source varchar(12) NOT NULL DEFAULT 'KEMENDAGRI',
  is_active boolean NOT NULL DEFAULT true, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mdi_region_parent ON mdi.region (parent_code, name);
CREATE INDEX IF NOT EXISTS ix_mdi_region_name ON mdi.region USING gin (lower(name) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS mdi.facility (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  kode_kemenkes varchar(20), kode_bpjs varchar(20), kind varchar(12) NOT NULL DEFAULT 'RS'
    CHECK (kind IN ('RS','PUSKESMAS','KLINIK','PRAKTIK','LAB','APOTEK','UTD','LAINNYA')),
  rs_class varchar(12), ownership varchar(40) NOT NULL DEFAULT '', accreditation varchar(40) NOT NULL DEFAULT '',
  address text NOT NULL DEFAULT '', region_code varchar(13) REFERENCES mdi.region(code) ON UPDATE CASCADE, postal_code varchar(10),
  phone varchar(40), email varchar(120), satusehat_org_id varchar(80), is_self boolean NOT NULL DEFAULT false, referral_target boolean NOT NULL DEFAULT true,
  is_active boolean NOT NULL DEFAULT true, source varchar(12) NOT NULL DEFAULT 'RS', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdi_facility_self ON mdi.facility (is_self) WHERE is_self;
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdi_facility_kemenkes ON mdi.facility (kode_kemenkes) WHERE kode_kemenkes IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdi_facility_bpjs ON mdi.facility (kode_bpjs) WHERE kode_bpjs IS NOT NULL;

CREATE TABLE IF NOT EXISTS mdi.organization (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code varchar(60) NOT NULL UNIQUE, name text NOT NULL,
  org_type varchar(8) NOT NULL DEFAULT 'dept' CHECK (org_type IN ('prov','dept','team','other')),
  parent_id uuid REFERENCES mdi.organization(id), facility_id uuid REFERENCES mdi.facility(id), unit_id integer REFERENCES units(id) ON DELETE SET NULL,
  phone varchar(40), email varchar(120), satusehat_id varchar(80), sync_status varchar(12) NOT NULL DEFAULT 'local' CHECK (sync_status IN ('local','queued','synced','error')),
  is_active boolean NOT NULL DEFAULT true, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE UNIQUE INDEX IF NOT EXISTS uq_mdi_org_unit ON mdi.organization (unit_id) WHERE unit_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_mdi_org_parent ON mdi.organization (parent_id);

CREATE TABLE IF NOT EXISTS mdi.practitioner (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id integer UNIQUE REFERENCES users(id) ON DELETE SET NULL, name text NOT NULL,
  nik_enc text, nik_token varchar(64) UNIQUE, nik_masked varchar(20), gender char(1) CHECK (gender IS NULL OR gender IN ('L','P')), birth_date date,
  profession varchar(30) NOT NULL DEFAULT 'lainnya', specialty varchar(120) NOT NULL DEFAULT '',
  str_number varchar(60), str_valid_until date, str_lifetime boolean NOT NULL DEFAULT true, sip_number varchar(80), sip_valid_until date,
  ihs_number varchar(40), ihs_status varchar(12) NOT NULL DEFAULT 'pending' CHECK (ihs_status IN ('pending','found','not_found','multiple','error','no_nik')),
  ihs_checked_at timestamptz, ihs_message text, organization_id uuid REFERENCES mdi.organization(id),
  is_active boolean NOT NULL DEFAULT true, updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_mdi_prac_name ON mdi.practitioner USING gin (lower(name) gin_trgm_ops);

CREATE TABLE IF NOT EXISTS mdi.change_log (
  id bigserial PRIMARY KEY, entity varchar(20) NOT NULL, entity_id text, actor_id integer REFERENCES users(id) ON DELETE SET NULL, action varchar(30) NOT NULL, detail jsonb, at timestamptz NOT NULL DEFAULT now());
`;

/* 38 provinsi (kode Kemendagri) + contoh kabupaten/kota sekitar RS. Kecamatan & desa diimpor dari data resmi Kemendagri atau disinkron dari SATUSEHAT. */
export const PROVINCES = [
  ['11', 'Aceh'], ['12', 'Sumatera Utara'], ['13', 'Sumatera Barat'], ['14', 'Riau'], ['15', 'Jambi'], ['16', 'Sumatera Selatan'], ['17', 'Bengkulu'], ['18', 'Lampung'],
  ['19', 'Kepulauan Bangka Belitung'], ['21', 'Kepulauan Riau'], ['31', 'DKI Jakarta'], ['32', 'Jawa Barat'], ['33', 'Jawa Tengah'], ['34', 'DI Yogyakarta'], ['35', 'Jawa Timur'],
  ['36', 'Banten'], ['51', 'Bali'], ['52', 'Nusa Tenggara Barat'], ['53', 'Nusa Tenggara Timur'], ['61', 'Kalimantan Barat'], ['62', 'Kalimantan Tengah'], ['63', 'Kalimantan Selatan'],
  ['64', 'Kalimantan Timur'], ['65', 'Kalimantan Utara'], ['71', 'Sulawesi Utara'], ['72', 'Sulawesi Tengah'], ['73', 'Sulawesi Selatan'], ['74', 'Sulawesi Tenggara'], ['75', 'Gorontalo'],
  ['76', 'Sulawesi Barat'], ['81', 'Maluku'], ['82', 'Maluku Utara'], ['91', 'Papua'], ['92', 'Papua Barat'], ['93', 'Papua Selatan'], ['94', 'Papua Tengah'], ['95', 'Papua Pegunungan'], ['96', 'Papua Barat Daya'],
];
export const REGENCIES = [['35.15', 'Kabupaten Sidoarjo'], ['35.78', 'Kota Surabaya']];
