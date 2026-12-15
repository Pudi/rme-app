/* Laporan & Statistik (v0.92.0) — schema `rpt`.
   Tidak menyimpan data klinis tandingan: semua angka dihitung langsung dari tabel modul (reg, rwm, cws, triage, icu, ews, orms, ppi, hcs).
   Yang disimpan di sini hanya:
   - period_lock  : snapshot laporan bulanan yang dikunci (hash SHA-256) sebelum dikirim ke SIRS/Dinkes; buka kunci = revisi + alasan
   - manual_value : indikator yang belum punya sumber data di RME (mis. INM kepuasan pasien), diinput Komite Mutu
   - log          : jejak kunci/buka kunci/input manual/ekspor (append-only)
   Semua DDL additive & idempoten. */
export const RPT_SCHEMA = `
CREATE SCHEMA IF NOT EXISTS rpt;

CREATE TABLE IF NOT EXISTS rpt.period_lock (
  report_code varchar(20) NOT NULL, period char(7) NOT NULL,
  status varchar(10) NOT NULL DEFAULT 'LOCKED' CHECK (status IN ('LOCKED','REOPENED')),
  snapshot jsonb NOT NULL, sha256 char(64) NOT NULL, revision integer NOT NULL DEFAULT 1, note text NOT NULL DEFAULT '',
  locked_by integer REFERENCES users(id) ON DELETE SET NULL, locked_at timestamptz NOT NULL DEFAULT now(),
  reopened_by integer REFERENCES users(id) ON DELETE SET NULL, reopened_at timestamptz, reopen_reason text,
  PRIMARY KEY (report_code, period));

CREATE TABLE IF NOT EXISTS rpt.manual_value (
  indicator_code varchar(20) NOT NULL, period char(7) NOT NULL,
  numerator numeric(14,2) NOT NULL CHECK (numerator >= 0), denominator numeric(14,2) NOT NULL CHECK (denominator > 0),
  note text NOT NULL DEFAULT '', updated_by integer REFERENCES users(id) ON DELETE SET NULL, updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (indicator_code, period));

CREATE TABLE IF NOT EXISTS rpt.log (
  id bigserial PRIMARY KEY, actor_id integer REFERENCES users(id) ON DELETE SET NULL,
  action varchar(20) NOT NULL, report_code varchar(20), period varchar(30), detail jsonb, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS ix_rpt_log_time ON rpt.log (created_at DESC);
`;
