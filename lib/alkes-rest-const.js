/* Konstanta REST client unit alat (v0.100.0) — murni tanpa impor, aman dipakai di klien maupun server. */
export const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH'];
export const AUTH = { NONE: 'Tanpa autentikasi', BEARER: 'Bearer token', BASIC: 'Basic (pengguna & kata sandi)', APIKEY: 'API key' };
/* Isian unit yang boleh diisi dari respons REST (identitas unit seperti nomor aset sengaja tidak termasuk) */
export const MAP_TARGETS = { serial_number: 'Nomor seri', udi: 'UDI', location: 'Lokasi detail', acquired_on: 'Tanggal perolehan', last_calibration: 'Kalibrasi terakhir',
  next_calibration: 'Kalibrasi berikutnya', calibration_cert: 'No. sertifikat kalibrasi', calibration_by: 'Lembaga penguji', notes: 'Catatan' };
export const LIMITS = { timeoutMin: 1000, timeoutMax: 15000, timeoutDefault: 8000, body: 8000, rows: 20, maps: 12, response: 256 * 1024, excerpt: 6000 };
