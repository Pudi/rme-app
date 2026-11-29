// Modul / hak akses RME (dipakai server & client)
export const MODULES = [
  ['pendaftaran', 'Pendaftaran Pasien'],
  ['rekam_medis', 'Rekam Medis (SOAP)'],
  ['resep', 'Resep & Farmasi'],
  ['lab', 'Laboratorium'],
  ['radiologi', 'Radiologi'],
  ['kasir', 'Kasir / Billing'],
  ['laporan', 'Laporan & Statistik'],
  ['master_user', 'Master Manajemen User'],
  ['akses_ppds', 'Manajemen Akses PPDS'],
];
export const moduleName = k => MODULES.find(m => m[0] === k)?.[1] || k;

// Saring daftar hak akses agar hanya berisi kode modul yang valid
export const validPerms = p => (Array.isArray(p) ? [...new Set(p)].filter(x => MODULES.some(m => m[0] === x)) : []);
