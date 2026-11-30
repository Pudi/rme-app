import pkg from '../package.json';

// Versi aplikasi (sumber tunggal: package.json) — dipakai Panduan/FAQ/Catatan Rilis
export const APP_VERSION = pkg.version;
export const vnum = v => String(v || '0').split('.').map(Number).reduce((a, n) => a * 1000 + (n || 0), 0);
