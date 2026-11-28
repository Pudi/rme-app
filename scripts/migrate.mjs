// Membuat tabel & data awal (idempoten). Dijalankan otomatis saat `npm run build`.
import { pool, hashPassword } from './_db.mjs';

const db = pool();
if (!db) {
  console.warn('[migrate] DATABASE_URL belum diset, migrasi dilewati.');
  process.exit(0);
}

const ALL = ['pendaftaran', 'rekam_medis', 'resep', 'lab', 'radiologi', 'kasir', 'laporan', 'master_user'];
const GROUPS = [
  ['ADMIN', 'Administrator Sistem', 'Pengelola sistem & master user', ALL, true],
  ['DOKTER', 'Dokter', 'Dokter umum / spesialis (DPJP)', ['pendaftaran', 'rekam_medis', 'resep', 'lab', 'radiologi', 'laporan'], false],
  ['PERAWAT', 'Perawat', 'Perawat & asuhan keperawatan', ['pendaftaran', 'rekam_medis', 'lab'], false],
  ['BIDAN', 'Bidan', 'Bidan / KIA', ['pendaftaran', 'rekam_medis', 'lab'], false],
  ['APOTEKER', 'Apoteker / Farmasi', 'Instalasi farmasi', ['resep', 'rekam_medis'], false],
  ['ANALIS', 'Analis Laboratorium', 'Petugas laboratorium', ['lab'], false],
  ['RADIOGRAFER', 'Radiografer', 'Petugas radiologi', ['radiologi'], false],
  ['PENDAFTARAN', 'Petugas Pendaftaran', 'Admisi / loket pendaftaran', ['pendaftaran'], false],
  ['KASIR', 'Kasir', 'Billing & pembayaran', ['kasir'], false],
  ['MANAJEMEN', 'Manajemen', 'Direksi / manajemen (laporan)', ['laporan'], false],
];

const SCHEMA = `
CREATE TABLE IF NOT EXISTS user_groups (
  id SERIAL PRIMARY KEY,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  deskripsi TEXT NOT NULL DEFAULT '',
  permissions JSONB NOT NULL DEFAULT '[]',
  is_system BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  nama TEXT NOT NULL,
  nip TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  group_id INTEGER NOT NULL REFERENCES user_groups(id),
  password_hash TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT true,
  must_change BOOLEAN NOT NULL DEFAULT false,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  face_descriptor JSONB,
  last_login TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower ON users (lower(username));
CREATE TABLE IF NOT EXISTS credentials (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cred_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0,
  transports JSONB NOT NULL DEFAULT '[]',
  label TEXT NOT NULL DEFAULT 'Sidik jari / biometrik perangkat',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT,
  expires TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS challenges (
  id TEXT PRIMARY KEY,
  challenge TEXT NOT NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  username TEXT NOT NULL DEFAULT '',
  expires TIMESTAMPTZ NOT NULL
);
CREATE TABLE IF NOT EXISTS login_log (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT '',
  method TEXT NOT NULL,
  success BOOLEAN NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  ip TEXT NOT NULL DEFAULT '',
  ua TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS login_log_ip_time ON login_log (ip, created_at);
CREATE TABLE IF NOT EXISTS notifications (
  id SERIAL PRIMARY KEY,
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
  level TEXT NOT NULL DEFAULT 'warning',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);`;

try {
  await db.query(SCHEMA);

  for (const [kode, nama, desk, perms, sys] of GROUPS) {
    await db.query(
      `INSERT INTO user_groups (kode, nama, deskripsi, permissions, is_system)
       VALUES ($1, $2, $3, $4, $5) ON CONFLICT (kode) DO NOTHING`,
      [kode, nama, desk, JSON.stringify(perms), sys],
    );
  }

  const { rows } = await db.query('SELECT COUNT(*)::int AS n FROM users');
  if (rows[0].n === 0) {
    const pw = process.env.ADMIN_PASSWORD;
    if (!pw || pw.length < 8) {
      console.warn('[migrate] Belum ada user. Set ADMIN_PASSWORD (min. 8 karakter) lalu jalankan ulang untuk membuat akun "admin".');
    } else {
      await db.query(
        `INSERT INTO users (username, nama, group_id, password_hash, must_change)
         VALUES ('admin', 'Administrator', (SELECT id FROM user_groups WHERE kode = 'ADMIN'), $1, true)`,
        [hashPassword(pw)],
      );
      console.log('[migrate] Akun "admin" dibuat (password dari ADMIN_PASSWORD, wajib diganti saat login pertama).');
    }
  }
  console.log('[migrate] Selesai.');
} finally {
  await db.end();
}
