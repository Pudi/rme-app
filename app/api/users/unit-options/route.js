import { authed, json } from '@/lib/http';
import { q } from '@/lib/db';
import { allUnits } from '@/lib/worklist';

/* Pilihan penempatan unit untuk form user:
   - u:<id>        unit kerja (master units → atribut ABAC)
   - wl:<unit_key> unit layanan worklist (IGD, poli, ruangan → wl.user_unit_membership)
   ?user_id= → sekalian mengembalikan pilihan aktif user tersebut */
const INST = { IGD: 'Instalasi Gawat Darurat', RJ: 'Instalasi Rawat Jalan', RI: 'Instalasi Rawat Inap' };
const JENIS = { PELAYANAN: 'Unit Kerja · Pelayanan', PENUNJANG: 'Unit Kerja · Penunjang', ADMINISTRASI: 'Unit Kerja · Administrasi', OPERASIONAL: 'Unit Kerja · Operasional' };
export const GET = authed(async req => {
  const uid = Number(req.nextUrl.searchParams.get('user_id')) || null;
  const [units, care, cur, mem] = await Promise.all([
    q(`SELECT id, kode, nama, jenis, instalasi FROM units WHERE is_active ORDER BY (instalasi = ''), instalasi, nama`),
    allUnits(),
    uid ? q('SELECT unit_id FROM user_units WHERE user_id = $1 ORDER BY is_primary DESC', [uid]) : [],
    uid ? q(`SELECT unit_key FROM wl.user_unit_membership WHERE user_id = $1 AND status = 'active' AND (valid_to IS NULL OR valid_to >= current_date)`, [uid]) : [],
  ]);
  const options = [
    ...units.map(u => (u.instalasi ? { key: `u:${u.id}`, kind: 'unit', group: u.instalasi, title: u.instalasi, sub: u.nama, kode: u.kode, nama: u.nama, instalasi: u.instalasi }
      : { key: `u:${u.id}`, kind: 'unit', group: JENIS[u.jenis] || 'Unit Kerja', title: u.nama, sub: u.kode, kode: u.kode, nama: u.nama, instalasi: '' })),
    ...care.map(u => ({ key: `wl:${u.key}`, kind: 'care', type: u.type, group: INST[u.type], title: `Worklist · ${INST[u.type]}`, sub: u.type === 'IGD' ? u.name : u.type === 'RJ' ? u.name.replace(/^Poli\s+/, 'Poli ') : u.name, hint: u.sub, unit: { key: u.key, type: u.type, name: u.name, care_type: u.care_type || null } })),
  ];
  return json({ options, selected: [...cur.map(r => `u:${r.unit_id}`), ...mem.map(r => `wl:${r.unit_key}`)] });
}, 'master.iam.users');
