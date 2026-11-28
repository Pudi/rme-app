// Membuat akun DUMMY per golongan untuk uji coba. Jangan dipakai di produksi.
// Pakai: DEMO_PASSWORD='<isi-sendiri>' npm run seed:demo
import { pool, hashPassword } from './_db.mjs';

const pw = process.env.DEMO_PASSWORD;
if (!pw || pw.length < 8) {
  console.error('Set DEMO_PASSWORD (min. 8 karakter) di .env.local atau environment.');
  process.exit(1);
}
const db = pool();
if (!db) {
  console.error('DATABASE_URL belum diset.');
  process.exit(1);
}

const demo = [
  ['dokter.demo', 'dr. Contoh Dokter', 'DOKTER'],
  ['perawat.demo', 'Ns. Contoh Perawat', 'PERAWAT'],
  ['bidan.demo', 'Bd. Contoh Bidan', 'BIDAN'],
  ['apoteker.demo', 'apt. Contoh Apoteker', 'APOTEKER'],
  ['analis.demo', 'Contoh Analis Lab', 'ANALIS'],
  ['radiografer.demo', 'Contoh Radiografer', 'RADIOGRAFER'],
  ['loket.demo', 'Contoh Petugas Loket', 'PENDAFTARAN'],
  ['kasir.demo', 'Contoh Kasir', 'KASIR'],
  ['manajemen.demo', 'Contoh Manajemen', 'MANAJEMEN'],
];

try {
  for (const [username, nama, kode] of demo) {
    const r = await db.query(
      `INSERT INTO users (username, nama, group_id, password_hash)
       SELECT $1, $2, id, $4 FROM user_groups WHERE kode = $3
       ON CONFLICT DO NOTHING RETURNING username`,
      [username, nama, kode, hashPassword(pw)],
    );
    if (r.rowCount) console.log('dibuat:', username);
  }
} finally {
  await db.end();
}
