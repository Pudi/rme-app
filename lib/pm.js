/* Penunjang Medis — daftar instalasi (dipakai server & klien). Urutan = urutan kartu permintaan di EHR (mengikuti RME RTN).
   [kode, nama singkat, nama lengkap, kategori katalog, sufiks menu svc.penunjang_medis.*] */
export const DEPTS = [
  ['LAB_PK', 'Lab PK', 'Laboratorium Patologi Klinik', ['LAB_PK'], 'lab_pk'], ['RAD', 'Radiologi', 'Radiologi', ['RAD'], 'rad'],
  ['LAB_PA', 'PA', 'Patologi Anatomi', ['LAB_PA'], 'lab_pa'], ['MIKRO', 'Mikrobiologi', 'Mikrobiologi', ['MIKRO'], 'mikro'],
  ['ENDO', 'Endoskopi', 'Endoskopi', ['ENDO'], 'endo'], ['HD', 'HD', 'Hemodialisis', ['HD'], 'hd'],
  ['KARDIO', 'EKG & Echo', 'Kardiologi (EKG & Ekokardiografi)', ['EKG', 'ECHO'], 'kardio'], ['LAIN', 'Lainnya', 'Penunjang Lain', ['LAIN'], 'lain'],
];
export const deptOfCategory = c => DEPTS.find(d => d[3].includes(c))?.[0] || 'LAIN';
