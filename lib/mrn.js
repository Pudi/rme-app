/* Tampilan No. RM: 7 digit angka tanpa prefix, mis. "RM-000001" → "0000001" (nilai di database tidak diubah).
   Pencarian tetap menerima kedua bentuk (lihat normMrn di lib/registration.js). Aman dipakai di server & klien. */
export const rm7 = m => { const d = String(m || '').replace(/\D/g, ''); return d ? d.slice(-7).padStart(7, '0') : ''; };
