/* National Early Warning Score 2 (Royal College of Physicians, 2017) — pasien dewasa ≥16 th, bukan hamil.
   Dipakai server (penyimpanan skor) & klien (pratinjau). SpO2 memakai Skala 1; Skala 2 (target 88–92% pada gagal napas
   hiperkapnik) harus diputuskan klinisi dan belum dikonfigurasi. PEWS/MEWS/Newborn mengikuti instrumen RS (belum dikonfigurasi). */
export const NEWS2_VERSION = 'RCP-2017';
const band = (v, rules) => { for (const [test, s] of rules) if (test(v)) return s; return 0; };
const PARAMS = {
  rr: { label: 'Laju napas', rules: [[v => v <= 8, 3], [v => v <= 11, 1], [v => v <= 20, 0], [v => v <= 24, 2], [() => true, 3]] },
  spo2: { label: 'SpO2', rules: [[v => v <= 91, 3], [v => v <= 93, 2], [v => v <= 95, 1], [() => true, 0]] },
  sbp: { label: 'TD sistolik', rules: [[v => v <= 90, 3], [v => v <= 100, 2], [v => v <= 110, 1], [v => v <= 219, 0], [() => true, 3]] },
  hr: { label: 'Nadi', rules: [[v => v <= 40, 3], [v => v <= 50, 1], [v => v <= 90, 0], [v => v <= 110, 1], [v => v <= 130, 2], [() => true, 3]] },
  temp: { label: 'Suhu', rules: [[v => v <= 35.0, 3], [v => v <= 36.0, 1], [v => v <= 38.0, 0], [v => v <= 39.0, 1], [() => true, 2]] },
};
export const NEWS2_LEVEL = {
  low: { label: 'Rendah', cls: 'ews-low', response: 'Pemantauan minimal tiap 4–6 jam (skor 0: tiap 12 jam); penilaian perawat.' },
  low_medium: { label: 'Rendah–Sedang', cls: 'ews-lm', response: 'Satu parameter bernilai 3: pemantauan minimal tiap jam; informasikan dokter jaga untuk menilai.' },
  medium: { label: 'Sedang', cls: 'ews-med', response: 'Pemantauan minimal tiap jam; dokter jaga menilai segera (urgent response).' },
  high: { label: 'Tinggi', cls: 'ews-high', response: 'Pemantauan kontinu; respons darurat oleh tim dengan kompetensi kritis (code blue/RRT), pertimbangkan ICU.' },
};
export function news2(v = {}) {
  const detail = {}; let score = 0, red = false, missing = [];
  for (const [k, p] of Object.entries(PARAMS)) {
    const x = v[k] === '' || v[k] == null ? null : Number(v[k]);
    if (x == null || Number.isNaN(x)) { missing.push(p.label); continue; }
    const s = band(x, p.rules); detail[k] = s; score += s; if (s === 3) red = true;
  }
  detail.o2 = v.o2_supplement ? 2 : 0; score += detail.o2;
  if (!v.consciousness) missing.push('Kesadaran (ACVPU)');
  else { detail.acvpu = v.consciousness === 'A' ? 0 : 3; score += detail.acvpu; if (detail.acvpu === 3) red = true; }
  const level = score >= 7 ? 'high' : score >= 5 ? 'medium' : red ? 'low_medium' : 'low';
  return { instrument: 'NEWS2', version: NEWS2_VERSION, score, level, red, complete: missing.length === 0, missing, detail };
}
/* Rentang masuk akal untuk validasi input (bukan rentang normal) */
export const VITAL_LIMITS = { sbp: [40, 300], dbp: [20, 200], hr: [20, 250], rr: [4, 70], temp: [30, 44], spo2: [50, 100], pain: [0, 10], weight: [0.3, 400], height: [20, 250] };
