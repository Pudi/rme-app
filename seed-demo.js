// Membuat akun DUMMY per golongan untuk uji coba. Jangan dipakai di produksi.
// Pakai: DEMO_PASSWORD='<isi-sendiri>' npm run seed:demo
const { db, hashPassword } = require('./db');
const pw = process.env.DEMO_PASSWORD;
if (!pw || pw.length < 8) { console.error('Set DEMO_PASSWORD (min. 8 karakter) di .env atau environment.'); process.exit(1); }
const demo = [
  ['dokter.demo', 'dr. Contoh Dokter', 'DOKTER'], ['perawat.demo', 'Ns. Contoh Perawat', 'PERAWAT'],
  ['bidan.demo', 'Bd. Contoh Bidan', 'BIDAN'], ['apoteker.demo', 'apt. Contoh Apoteker', 'APOTEKER'],
  ['analis.demo', 'Contoh Analis Lab', 'ANALIS'], ['radiografer.demo', 'Contoh Radiografer', 'RADIOGRAFER'],
  ['loket.demo', 'Contoh Petugas Loket', 'PENDAFTARAN'], ['kasir.demo', 'Contoh Kasir', 'KASIR'],
  ['manajemen.demo', 'Contoh Manajemen', 'MANAJEMEN'],
];
for (const [username, nama, kode] of demo) {
  const g = db.prepare('SELECT id FROM groups WHERE kode=?').get(kode);
  if (!g || db.prepare('SELECT 1 FROM users WHERE username=?').get(username)) continue;
  db.prepare('INSERT INTO users (username,nama,group_id,password_hash) VALUES (?,?,?,?)').run(username, nama, g.id, hashPassword(pw));
  console.log('dibuat:', username);
}
