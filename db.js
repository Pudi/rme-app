// Database SQLite (bawaan Node 22+, tanpa dependensi native)
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');

const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'rme.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kode TEXT NOT NULL UNIQUE,
  nama TEXT NOT NULL,
  deskripsi TEXT DEFAULT '',
  permissions TEXT NOT NULL DEFAULT '[]',
  is_system INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nama TEXT NOT NULL,
  nip TEXT DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  group_id INTEGER NOT NULL REFERENCES groups(id),
  password_hash TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until INTEGER NOT NULL DEFAULT 0,
  face_descriptor TEXT,
  last_login TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS credentials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  cred_id TEXT NOT NULL UNIQUE,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL DEFAULT 0,
  transports TEXT DEFAULT '[]',
  label TEXT DEFAULT 'Sidik jari / biometrik perangkat',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT,
  expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS login_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  username TEXT,
  method TEXT,
  success INTEGER NOT NULL,
  reason TEXT,
  ip TEXT,
  ua TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,            -- NULL = untuk semua pengguna yang berhak kelola user
  level TEXT NOT NULL DEFAULT 'warning',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// ---- Modul / hak akses yang tersedia di RME ----
const MODULES = [
  ['pendaftaran', 'Pendaftaran Pasien'],
  ['rekam_medis', 'Rekam Medis (SOAP)'],
  ['resep', 'Resep & Farmasi'],
  ['lab', 'Laboratorium'],
  ['radiologi', 'Radiologi'],
  ['kasir', 'Kasir / Billing'],
  ['laporan', 'Laporan & Statistik'],
  ['master_user', 'Master Manajemen User'],
];

function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  const [alg, saltHex, hashHex] = String(stored).split('$');
  if (alg !== 'scrypt') return false;
  const expect = Buffer.from(hashHex, 'hex');
  const got = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), expect.length);
  return crypto.timingSafeEqual(expect, got);
}

// ---- Seed golongan user & akun admin awal ----
let bootstrapPassword = null;
function seed() {
  const n = db.prepare('SELECT COUNT(*) c FROM groups').get().c;
  if (n === 0) {
    const all = MODULES.map(m => m[0]);
    const groups = [
      ['ADMIN', 'Administrator Sistem', 'Pengelola sistem & master user', all, 1],
      ['DOKTER', 'Dokter', 'Dokter umum / spesialis (DPJP)', ['pendaftaran', 'rekam_medis', 'resep', 'lab', 'radiologi', 'laporan'], 0],
      ['PERAWAT', 'Perawat', 'Perawat & asuhan keperawatan', ['pendaftaran', 'rekam_medis', 'lab'], 0],
      ['BIDAN', 'Bidan', 'Bidan / KIA', ['pendaftaran', 'rekam_medis', 'lab'], 0],
      ['APOTEKER', 'Apoteker / Farmasi', 'Instalasi farmasi', ['resep', 'rekam_medis'], 0],
      ['ANALIS', 'Analis Laboratorium', 'Petugas laboratorium', ['lab'], 0],
      ['RADIOGRAFER', 'Radiografer', 'Petugas radiologi', ['radiologi'], 0],
      ['PENDAFTARAN', 'Petugas Pendaftaran', 'Admisi / loket pendaftaran', ['pendaftaran'], 0],
      ['KASIR', 'Kasir', 'Billing & pembayaran', ['kasir'], 0],
      ['MANAJEMEN', 'Manajemen', 'Direksi / manajemen (laporan)', ['laporan'], 0],
    ];
    const ins = db.prepare('INSERT INTO groups (kode,nama,deskripsi,permissions,is_system) VALUES (?,?,?,?,?)');
    for (const g of groups) ins.run(g[0], g[1], g[2], JSON.stringify(g[3]), g[4]);
  }
  const u = db.prepare('SELECT COUNT(*) c FROM users').get().c;
  if (u === 0) {
    bootstrapPassword = process.env.ADMIN_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const gid = db.prepare("SELECT id FROM groups WHERE kode='ADMIN'").get().id;
    db.prepare('INSERT INTO users (username,nama,group_id,password_hash,must_change) VALUES (?,?,?,?,1)')
      .run('admin', 'Administrator', gid, hashPassword(bootstrapPassword));
  }
}
seed();

module.exports = { db, MODULES, hashPassword, verifyPassword, getBootstrapPassword: () => bootstrapPassword };
