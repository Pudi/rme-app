/* SIM-Farmasi — peramalan epidemiologi → kebutuhan obat (v0.107.0). Logika murni (tanpa DB) agar dapat diuji otomatis.
   Deret mingguan jumlah kasus (diagnosis utama per episode) dikelompokkan menurut klaster ICD-10 penyakit musiman/menular, diramalkan beberapa minggu ke depan,
   lalu dikalikan "obat per kasus" historis untuk memperkirakan kebutuhan. Metode dipilih otomatis menurut panjang data:
     < 8 minggu → rata-rata level (SES) · 8..(2×periode−1) minggu → Holt teredam (level+tren) · ≥ 2 periode (mis. 104 minggu) → Holt-Winters aditif musiman.
   Ini alat bantu perencanaan, bukan pengganti surveilans Dinas Kesehatan: klaster, ambang lonjakan, dan rasio obat per kasus wajib ditinjau KFT/Komite PPI. */

export const CLUSTERS = [
  { key: 'DBD', label: 'DBD / demam dengue', ranges: [['A90', 'A91']] },
  { key: 'INFLUENZA', label: 'Influenza & COVID-19', ranges: [['J09', 'J11'], ['U07', 'U07']] },
  { key: 'ISPA', label: 'ISPA & pneumonia', ranges: [['J00', 'J06'], ['J12', 'J22']] },
  { key: 'DIARE', label: 'Diare & gastroenteritis infeksi', ranges: [['A00', 'A09']] },
  { key: 'TB', label: 'Tuberkulosis', ranges: [['A15', 'A19']] },
  { key: 'MALARIA', label: 'Malaria', ranges: [['B50', 'B54']] },
  { key: 'LEPTO', label: 'Leptospirosis', ranges: [['A27', 'A27']] },
  { key: 'HIPERTENSI', label: 'Hipertensi', ranges: [['I10', 'I15']] },
  { key: 'DM', label: 'Diabetes melitus', ranges: [['E10', 'E14']] },
  { key: 'ASMA', label: 'Asma & PPOK', ranges: [['J40', 'J47']] },
  { key: 'KULIT', label: 'Dermatitis & infeksi kulit', ranges: [['L00', 'L08'], ['L20', 'L30']] },
];
export const clusterOf = code => {
  const c = String(code || '').toUpperCase().slice(0, 3);
  if (!/^[A-Z]\d\d$/.test(c)) return null;
  for (const cl of CLUSTERS) if (cl.ranges.some(([a, b]) => c >= a && c <= b)) return cl.key;
  return null;
};

const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => (a.length ? sum(a) / a.length : 0);
const sd = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };
const r1 = n => Math.round(n * 10) / 10;

function fitSES(y, a) { let l = y[0], sse = 0; const fit = [l]; for (let t = 1; t < y.length; t++) { sse += (y[t] - l) ** 2; l = a * y[t] + (1 - a) * l; fit.push(l); } return { sse, level: l, fc: h => Array(h).fill(l), k: 1 }; }
function fitHolt(y, a, b, phi = 0.9) {
  let l = y[0], t = y.length > 1 ? (y[1] - y[0]) : 0, sse = 0;
  for (let i = 1; i < y.length; i++) {
    const pred = l + phi * t; sse += (y[i] - pred) ** 2;
    const ln = a * y[i] + (1 - a) * pred; t = b * (ln - l) + (1 - b) * phi * t; l = ln;
  }
  return { sse, level: l, fc: h => Array.from({ length: h }, (_, i) => { let s = 0; for (let j = 1; j <= i + 1; j++) s += phi ** j; return l + s * t; }), k: 2 };
}
function fitHW(y, m, a, b, g) {
  const n = y.length, first = mean(y.slice(0, m)), second = mean(y.slice(m, 2 * m));
  let l = first, t = (second - first) / m; const s = Array.from({ length: m }, (_, i) => y[i] - first); let sse = 0;
  for (let i = m; i < n; i++) {
    const pred = l + t + s[i % m]; sse += (y[i] - pred) ** 2;
    const ln = a * (y[i] - s[i % m]) + (1 - a) * (l + t); t = b * (ln - l) + (1 - b) * t; s[i % m] = g * (y[i] - ln) + (1 - g) * s[i % m]; l = ln;
  }
  return { sse, level: l, fc: h => Array.from({ length: h }, (_, i) => l + (i + 1) * t * 0.5 + s[(n + i) % m]), k: 3, seasonal: true };
}
const grid = [0.1, 0.3, 0.5, 0.7, 0.9];

/* y: deret mingguan (angka ≥ 0). Hasil: { method, forecast: [{ lo, mid, hi }], sigma } — interval 80 % dari galat satu-langkah */
export function forecast(y0, h = 4, { period = 52 } = {}) {
  const y = (y0 || []).map(v => Math.max(0, Number(v) || 0));
  const n = y.length;
  if (n < 3) return { method: 'MEAN', forecast: Array.from({ length: h }, () => ({ lo: 0, mid: r1(mean(y)), hi: r1(mean(y) * 1.5) })), sigma: 0, n };
  let best = null, method = 'SES';
  const consider = (f, name) => { if (!best || f.sse < best.sse * 0.98) { best = f; method = name; } };
  if (n >= 2 * period) { let bf = null; for (const a of grid) for (const b of [0.05, 0.2]) for (const g of [0.1, 0.3, 0.6]) { const f = fitHW(y, period, a, b, g); if (!bf || f.sse < bf.sse) bf = f; } best = bf; method = 'HW'; }
  else {
    let bs = null; for (const a of grid) { const f = fitSES(y, a); if (!bs || f.sse < bs.sse) bs = f; } best = bs; method = 'SES';
    if (n >= 8) { let bh = null; for (const a of grid) for (const b of [0.1, 0.3, 0.5]) { const f = fitHolt(y, a, b); if (!bh || f.sse < bh.sse) bh = f; } consider(bh, 'HOLT'); }
  }
  const eff = Math.max(1, n - (method === 'HW' ? period : 1) - best.k);
  const sigma = Math.sqrt(best.sse / eff);
  const mid = best.fc(h);
  return { method, sigma: r1(sigma), n, forecast: mid.map((m, i) => { const w = 1.28 * sigma * Math.sqrt(i + 1); const v = Math.max(0, m); return { lo: r1(Math.max(0, v - w)), mid: r1(v), hi: r1(v + w) }; }) };
}

/* Sinyal lonjakan: rata-rata `recent` minggu terakhir dibanding dasar `base` minggu sebelumnya (galat baku minimal = akar rata-rata, pendekatan Poisson) */
export function outbreakSignal(y, { base = 8, recent = 2, minCases = 5 } = {}) {
  const n = y.length;
  if (n < recent + 4) return { level: 'na', z: null, recent: null, baseline: null };
  const rec = y.slice(n - recent), bas = y.slice(Math.max(0, n - recent - base), n - recent);
  const m = mean(bas), s = Math.max(sd(bas), Math.sqrt(Math.max(m, 0)), 1), r = mean(rec);
  const z = (r - m) / (s / Math.sqrt(recent));
  const level = r >= minCases && z >= 3 ? 'alert' : r >= minCases && z >= 2 ? 'watch' : 'normal';
  return { level, z: r1(z), recent: r1(r), baseline: r1(m), ratio: m > 0 ? r1(r / m) : null };
}

/* Kebutuhan obat: kasus ramalan × obat per kasus. perCase = jumlah obat / jumlah kasus pada jendela historis */
export function drugNeed(forecastMid, perCase, onHand) {
  const total = sum(forecastMid) * perCase;
  const weekly = forecastMid.length ? total / forecastMid.length : 0;
  const cover = weekly > 0 ? onHand / weekly : null;
  return { need: Math.ceil(total), weekly: r1(weekly), weeks_cover: cover == null ? null : r1(cover), short: Math.max(0, Math.ceil(total - onHand)) };
}

/* Awal minggu (Senin) dari sebuah tanggal ISO; dan deret minggu berurutan terisi nol */
export const weekStart = iso => { const d = new Date(`${String(iso).slice(0, 10)}T00:00:00Z`); const k = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - k); return d.toISOString().slice(0, 10); };
export function weekSeries(counts, endWeek, n) {
  const out = []; const end = new Date(`${endWeek}T00:00:00Z`);
  for (let i = n - 1; i >= 0; i--) { const d = new Date(end.getTime() - i * 7 * 86400000).toISOString().slice(0, 10); out.push({ wk: d, n: counts.get(d) || 0 }); }
  return out;
}
export const addWeeks = (wk, k) => new Date(new Date(`${wk}T00:00:00Z`).getTime() + k * 7 * 86400000).toISOString().slice(0, 10);
export const trendPct = y => { const n = y.length; if (n < 8) return null; const a = mean(y.slice(n - 4)), b = mean(y.slice(n - 8, n - 4)); return b > 0 ? Math.round((a - b) / b * 100) : (a > 0 ? 100 : 0); };
