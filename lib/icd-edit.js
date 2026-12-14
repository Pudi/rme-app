/* Edit konsistensi diagnosa ICD-10 terhadap jenis kelamin & usia (v0.82.0) — murni, dipakai addDiagnosis dan uji otomatis.
   Mengacu daftar kode terbatas jenis kelamin/usia pada ICD-10 WHO (Volume 2) yang juga dipakai edit grouper klaim.
   Hasil berupa temuan yang wajib dikonfirmasi dengan alasan (bukan pemblokir mutlak: data jenis kelamin/umur bisa salah). */

const rng = (code, from, to) => { const c = code.slice(0, 3); return c >= from && c <= to; };
const FEMALE = [['O00', 'O9A'], ['N70', 'N98'], ['C51', 'C58'], ['D06', 'D06'], ['D25', 'D28'], ['Z32', 'Z37'], ['Z39', 'Z39'], ['N99', 'N99', ['N99.2', 'N99.3']], ['E28', 'E28'], ['F53', 'F53']];
const MALE = [['C60', 'C63'], ['N40', 'N51'], ['D29', 'D29'], ['D40', 'D40'], ['E29', 'E29'], ['Z12.5'], ['Q53', 'Q55']];

export function sexOnly(code) {
  const c = String(code || '').toUpperCase();
  const hit = list => list.some(([a, b, subs]) => (b ? rng(c, a, b) && (!subs || subs.some(s => c.startsWith(s))) : c.startsWith(a)));
  return hit(FEMALE) ? 'female' : hit(MALE) ? 'male' : null;
}

/* ageDays: umur pasien dalam hari pada tanggal diagnosa */
export function dxEdits(code, { sex, ageDays } = {}) {
  const c = String(code || '').toUpperCase();
  const out = [];
  const only = sexOnly(c);
  if (only && ['male', 'female'].includes(sex) && only !== sex)
    out.push({ code: 'SEX', title: `Kode ${c} khusus pasien ${only === 'female' ? 'perempuan' : 'laki-laki'}`, detail: `Data pasien tercatat ${sex === 'female' ? 'perempuan' : 'laki-laki'}. Periksa kode atau koreksi data pasien.` });
  if (ageDays != null) {
    const y = ageDays / 365.25;
    if (c.startsWith('P') && y >= 1) out.push({ code: 'AGE', title: `Kode ${c} untuk kondisi periode perinatal`, detail: `Pasien berumur ${Math.floor(y)} th. Bab P hanya untuk kondisi yang bermula pada periode perinatal.` });
    if (c.startsWith('O') && (y < 10 || y > 55)) out.push({ code: 'AGE', title: `Kode kehamilan ${c} pada umur ${Math.floor(y)} th`, detail: 'Umur di luar rentang usia reproduksi yang lazim (10–55 th). Periksa kode atau tanggal lahir.' });
    if (/^Z38/.test(c) && y >= 1) out.push({ code: 'AGE', title: `Kode ${c} (bayi lahir hidup) pada umur ${Math.floor(y)} th`, detail: 'Kode Z38 hanya untuk episode kelahiran.' });
    if (/^(R54|F03|G30)/.test(c) && y < 40) out.push({ code: 'AGE', title: `Kode ${c} tidak lazim pada umur ${Math.floor(y)} th`, detail: 'Periksa kembali kode diagnosa.' });
  }
  return out;
}
