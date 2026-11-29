// Menghapus vektor wajah hasil fitur kamera versi lama (v0.2).
// Blueprint: database TIDAK boleh menyimpan template wajah/sidik jari. Login biometrik kini memakai passkey (WebAuthn).
// Jalankan sekali secara manual: npm run db:purge-face
import { pool } from './_db.mjs';

const db = pool();
if (!db) { console.error('DATABASE_URL belum diset.'); process.exit(1); }
try {
  const r = await db.query('UPDATE users SET face_descriptor = NULL WHERE face_descriptor IS NOT NULL');
  console.log(`[purge-face] ${r.rowCount} data wajah dihapus. Akun & password tidak berubah.`);
} finally { await db.end(); }
