/* Seed nilai rujukan laboratorium per jenis kelamin & kelompok umur (v0.84.0).
   Nilai di bawah adalah CONTOH umum — wajib diverifikasi Instalasi Laboratorium; rentang yang sudah
   diubah di master layanan (cws.service.ref_ranges) tidak ditimpa seed. */

/* [jenis kelamin | null = semua, umur min (th, inklusif), umur maks (th, eksklusif), batas bawah, batas atas] */
export const REF_RANGES = {
  'PK-HB': [[null, 0, 1, 10, 14], [null, 1, 12, 11.5, 15.5], ['male', 12, 200, 13, 17], ['female', 12, 200, 12, 15]],
  'PK-HCT': [[null, 0, 12, 35, 45], ['male', 12, 200, 40, 50], ['female', 12, 200, 36, 46]],
  'PK-RBC': [[null, 0, 12, 4, 5.2], ['male', 12, 200, 4.5, 5.9], ['female', 12, 200, 4, 5.2]],
  'PK-CREA': [[null, 0, 12, 0.3, 0.7], ['male', 12, 200, 0.7, 1.3], ['female', 12, 200, 0.6, 1.1]],
  'PK-UA': [[null, 0, 12, 2, 5.5], ['male', 12, 200, 3.4, 7], ['female', 12, 200, 2.4, 6]],
};
/* bentuk tersimpan di DB (jsonb) */
export const toJson = rows => rows.map(([sex, min_y, max_y, low, high]) => ({ sex, min_y, max_y, low, high }));
