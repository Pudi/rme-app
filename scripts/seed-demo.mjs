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
  // v0.90.0: alat medis DEMO ber-mode simulator untuk mencoba konektivitas alat (TTV, lab, EKG, radiologi) tanpa perangkat keras
  const devs = [
    ['DEMO-PMON', 'Patient monitor (DEMO simulator)', 'Peralatan Kardiologi', 'VITAL', 'HL7V2', 'DEMO-MON-01', 'SIM-MON-01'],
    ['DEMO-HEMA', 'Hematology & chemistry analyzer (DEMO simulator)', 'Diagnostik In Vitro', 'LAB', 'ASTM', 'DEMO-LAB-01', 'SIM-LAB-01'],
    ['DEMO-EKG', 'Elektrokardiograf 12 lead (DEMO simulator)', 'Peralatan Kardiologi', 'EKG', 'HL7V2', 'DEMO-EKG-01', 'SIM-EKG-01'],
    ['DEMO-CR', 'Digital radiography / CT (DEMO simulator)', 'Peralatan Radiologi', 'RAD', 'DICOM', 'DEMO-RAD-01', 'SIMRAD01'],
  ];
  const hasMdc = (await db.query(`SELECT to_regclass('mdc.connection') AS t`)).rows[0].t;
  if (hasMdc) for (const [code, name, cat, domain, protocol, asset, station] of devs) {
    const d = await db.query(`INSERT INTO cws.device (code, name, category, device_kind, risk_class, uom, electromedic, calibration_months, source, notes)
      VALUES ($1,$2,$3,'ALAT','B','unit',true,12,'CONTOH','Data DEMO untuk uji konektivitas alat') ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name RETURNING id`, [code, name, cat]);
    const u = await db.query(`INSERT INTO cws.device_unit (device_id, asset_code, location, status, last_calibration, next_calibration)
      VALUES ($1,$2,'DEMO','active', current_date, current_date + 365) ON CONFLICT (asset_code) DO UPDATE SET status = 'active' RETURNING id`, [d.rows[0].id, asset]);
    await db.query(`INSERT INTO mdc.connection (unit_id, domain, protocol, transport, station_id, simulator, notes) VALUES ($1,$2,$3,$4,$5,true,'DEMO simulator')
      ON CONFLICT (unit_id) DO NOTHING`, [u.rows[0].id, domain, protocol, domain === 'RAD' ? 'DICOM' : 'GATEWAY', station]);
    console.log('alat demo:', asset);
  }
} finally {
  await db.end();
}
