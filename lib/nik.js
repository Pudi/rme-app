/* Validasi struktur NIK (dipakai di server & klien).
   16 digit: 2 provinsi · 2 kab/kota · 2 kecamatan · 6 tanggal lahir (DDMMYY, perempuan DD+40) · 4 nomor urut.
   Ini hanya pemeriksaan format & konsistensi, bukan verifikasi ke Dukcapil. */
// Kode provinsi Dukcapil (termasuk provinsi Papua hasil pemekaran)
const PROVINCES = new Set([11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 31, 32, 33, 34, 35, 36, 51, 52, 53, 61, 62, 63, 64, 65, 71, 72, 73, 74, 75, 76, 81, 82, 91, 92, 93, 94, 95, 96]);
export function parseNik(raw, today = new Date()) {
  const nik = String(raw || '').replace(/\D/g, '');
  const errors = [];
  if (nik.length !== 16) return { nik, valid: false, errors: ['NIK harus 16 digit angka.'] };
  const prov = Number(nik.slice(0, 2));
  if (!PROVINCES.has(prov)) errors.push('Kode provinsi pada NIK tidak dikenal.');
  let dd = Number(nik.slice(6, 8));
  const mm = Number(nik.slice(8, 10));
  const yy = Number(nik.slice(10, 12));
  const gender = dd > 40 ? 'female' : 'male';
  if (dd > 40) dd -= 40;
  const curYY = today.getFullYear() % 100;
  const year = yy > curYY ? 1900 + yy : 2000 + yy;
  const d = new Date(Date.UTC(year, mm - 1, dd));
  const okDate = mm >= 1 && mm <= 12 && dd >= 1 && d.getUTCDate() === dd && d.getUTCMonth() === mm - 1;
  if (!okDate) errors.push('Bagian tanggal lahir pada NIK tidak valid.');
  if (nik.slice(12) === '0000') errors.push('Nomor urut NIK tidak valid.');
  const birthDate = okDate ? `${year}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}` : null;
  return { nik, valid: errors.length === 0, errors, gender, birthDate, regionCode: nik.slice(0, 6) };
}

/* Bandingkan NIK dengan data yang diisi → daftar ketidaksesuaian (untuk konfirmasi petugas). */
export function nikMismatch(nik, { birthDate, gender }) {
  const p = parseNik(nik);
  if (!p.valid) return [];
  const out = [];
  if (birthDate && p.birthDate && p.birthDate.slice(5) !== String(birthDate).slice(5, 10)) out.push(`tanggal lahir menurut NIK ${p.birthDate.slice(8)}-${p.birthDate.slice(5, 7)}`);
  if (gender && ['male', 'female'].includes(gender) && gender !== p.gender) out.push(`jenis kelamin menurut NIK ${p.gender === 'female' ? 'perempuan' : 'laki-laki'}`);
  return out;
}

export const maskNik = nik => { const n = String(nik || ''); return n.length === 16 ? `${n.slice(0, 4)}${'x'.repeat(8)}${n.slice(12)}` : ''; };
export const maskPhone = v => { const n = String(v || '').replace(/\D/g, ''); return n.length > 6 ? `${n.slice(0, 4)}${'x'.repeat(n.length - 7)}${n.slice(-3)}` : n; };

export const GENDER_LABEL = { male: 'Laki-laki', female: 'Perempuan', other: 'Lainnya', unknown: 'Tidak diketahui' };
export const ageOf = (birth, at = new Date()) => {
  if (!birth) return null;
  const b = new Date(birth);
  let a = at.getFullYear() - b.getFullYear();
  if (at.getMonth() < b.getMonth() || (at.getMonth() === b.getMonth() && at.getDate() < b.getDate())) a--;
  return a;
};
