import { parseKtp, provinceCode } from './ktp-parse';
import { parseNik } from './nik';

/* Mesin OCR e-KTP di browser (Tesseract) — berlapis agar tahan kondisi lapangan:
   1) normalisasi pencahayaan (latar biru, motif guilloche, silau, bayangan) → abu-abu bersih
   2) baris direkonstruksi dari posisi kata (kolom label & isian tidak terpisah) + koreksi kemiringan
   3) pass "zoom": area teks KTP dipotong ulang, diluruskan, diperbesar
   4) pass biner (ambang adaptif) bila hasil belum lengkap
   5) NIK dibaca ulang khusus angka bila struktur NIK belum valid
   Hasil tiap pass digabung per field (NIK valid & cocok dengan tgl lahir diutamakan). */

const TEXT_W = 2200; // lebar target area teks untuk OCR

/* ---------- Pengolahan citra ---------- */
function integral(gray, W, H) {
  const I = new Float64Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += gray[y * W + x]; I[(y + 1) * (W + 1) + x + 1] = I[y * (W + 1) + x + 1] + row; }
  }
  return I;
}
const boxMean = (I, W, H, x, y, r) => {
  const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
  const s = I[y1 * (W + 1) + x1] - I[y0 * (W + 1) + x1] - I[y1 * (W + 1) + x0] + I[y0 * (W + 1) + x0];
  return s / ((x1 - x0) * (y1 - y0));
};

/* Gambar sumber (sudah dipotong/diputar di ctx) → kanvas abu-abu ternormalisasi; binary=true → ambang adaptif (Bradley) */
function enhance(canvas, binary) {
  const W = canvas.width, H = canvas.height;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  const img = g.getImageData(0, 0, W, H); const d = img.data;
  const gray = new Float32Array(W * H);
  // kanal maksimum: latar biru/hijau KTP menjadi terang, tinta hitam tetap gelap
  for (let i = 0, p = 0; i < d.length; i += 4, p++) gray[p] = Math.max(d[i], d[i + 1], d[i + 2]) * 0.7 + (d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11) * 0.3;
  const I = integral(gray, W, H);
  const r = Math.max(8, Math.round(W / 28));
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const p = y * W + x; const m = boxMean(I, W, H, x, y, r);
    out[p] = binary ? (gray[p] < m * 0.84 ? 0 : 255) : Math.min(255, (gray[p] / Math.max(1, m)) * 235);
  }
  if (!binary) { // regangkan kontras 1%–99%
    const hist = new Uint32Array(256); for (const v of out) hist[v | 0]++;
    let lo = 0, hi = 255, acc = 0; const n = W * H;
    for (let v = 0; v < 256; v++) { acc += hist[v]; if (acc > n * 0.01) { lo = v; break; } }
    acc = 0; for (let v = 255; v >= 0; v--) { acc += hist[v]; if (acc > n * 0.01) { hi = v; break; } }
    const k = 255 / Math.max(1, hi - lo);
    for (let p = 0; p < out.length; p++) out[p] = Math.max(0, Math.min(255, (out[p] - lo) * k));
  }
  for (let i = 0, p = 0; i < d.length; i += 4, p++) d[i] = d[i + 1] = d[i + 2] = out[p];
  g.putImageData(img, 0, 0);
  return canvas;
}

/* Potong area (dalam piksel sumber), putar −angle di sekitar pusatnya, skala ke lebar target */
function crop(src, rect, angle = 0, targetW = TEXT_W) {
  const s = targetW / rect.w;
  const c = document.createElement('canvas');
  c.width = Math.round(rect.w * s); c.height = Math.round(rect.h * s);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.translate(c.width / 2, c.height / 2); g.rotate(-angle); g.scale(s, s);
  g.drawImage(src, -(rect.x + rect.w / 2), -(rect.y + rect.h / 2));
  return c;
}

/* ---------- Baris dari kata ---------- */
function wordsOf(data) {
  const words = [], lines = [];
  for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
    lines.push(l);
    for (const w of l.words || []) if (w.text?.trim()) words.push({ text: w.text, conf: w.confidence, ...w.bbox });
  }
  return { words, lines };
}
// sudut kemiringan dari garis dasar baris yang panjang (median)
function skewOf(lines) {
  const a = lines.filter(l => l.baseline && (l.baseline.x1 - l.baseline.x0) > 150)
    .map(l => Math.atan2(l.baseline.y1 - l.baseline.y0, l.baseline.x1 - l.baseline.x0)).filter(v => Math.abs(v) < 0.26).sort((x, y) => x - y);
  return a.length ? a[a.length >> 1] : 0;
}
export function rowsOf(words, angle = 0) {
  if (!words.length) return [];
  const cos = Math.cos(-angle), sin = Math.sin(-angle);
  const ws = words.map(w => { const cx = (w.x0 + w.x1) / 2, cy = (w.y0 + w.y1) / 2; return { ...w, rx: cx * cos - cy * sin, ry: cx * sin + cy * cos, h: w.y1 - w.y0 }; })
    .sort((a, b) => a.ry - b.ry);
  const hs = ws.map(w => w.h).sort((a, b) => a - b); const mh = hs[hs.length >> 1] || 20;
  const rows = [];
  for (const w of ws) {
    const r = rows.find(r => Math.abs(r.y - w.ry) < mh * 0.55);
    if (r) { r.w.push(w); r.y = (r.y * (r.w.length - 1) + w.ry) / r.w.length; } else rows.push({ y: w.ry, w: [w] });
  }
  return rows.sort((a, b) => a.y - b.y).map(r => {
    r.w.sort((a, b) => a.rx - b.rx);
    let text = ''; let prev = null;
    for (const w of r.w) { text += prev ? (w.rx - prev.rx > mh * 6 ? '   ' : ' ') : ''; text += w.text; prev = w; }
    return { text, confidence: Math.round(r.w.reduce((a, w) => a + w.conf, 0) / r.w.length), words: r.w };
  });
}

/* ---------- Skor & penggabungan ---------- */
function score(r) {
  const f = r.fields; const pn = parseNik(f.nik);
  return (pn.valid ? 4 : 0) + (pn.valid && f.birth_date === pn.birthDate && r.confidence.birth_date > 50 ? 2 : 0) + (f.full_name.length >= 3 ? 2 : 0)
    + (f.birth_place ? 1 : 0) + (f.gender_code ? 0.5 : 0) + (f.address ? 0.5 : 0);
}
const complete = r => score(r) >= 9.5;
export function mergeResults(list) {
  const ok = list.filter(Boolean);
  if (!ok.length) return null;
  const best = [...ok].sort((a, b) => score(b) - score(a))[0];
  const out = { ...best, fields: { ...best.fields }, confidence: { ...best.confidence } };
  // NIK: valid & cocok dengan tanggal lahir terbaca mana pun > valid > lainnya
  const dates = new Set(ok.map(r => r.confidence.birth_date > 50 && r.fields.birth_date).filter(Boolean));
  const prov = ok.map(r => provinceCode(r.province)).find(Boolean);
  const niks = ok.map(r => ({ v: r.fields.nik, c: r.confidence.nik, pn: parseNik(r.fields.nik) })).filter(x => x.v);
  // dua digit awal NIK salah baca (mis. 35 → 39) tetapi nama provinsi di kepala KTP terbaca → koreksi
  if (prov) for (const x of [...niks]) if (x.v.length === 16 && x.v.slice(0, 2) !== prov) {
    const v = prov + x.v.slice(2); const pn = parseNik(v);
    if (pn.valid) niks.push({ v, c: Math.min(x.c, 65), pn, fixed: true });
  }
  // suara terbanyak antar-pass (NIK yang sama terbaca berulang lebih dipercaya), lalu kecocokan tgl lahir, lalu confidence
  const votes = {}; for (const x of niks) votes[x.v] = (votes[x.v] || 0) + 1;
  const rank = x => (x.pn.valid ? 1000 : 0) + (prov && x.v.startsWith(prov) ? 200 : 0) + (dates.has(x.pn.birthDate) ? 100 : 0) + (votes[x.v] || 0) * 20 + x.c / 10;
  const nikBest = niks.filter(x => x.pn.valid).sort((a, b) => rank(b) - rank(a))[0];
  if (nikBest) { out.fields.nik = nikBest.v; out.confidence.nik = Math.max(nikBest.c, out.confidence.nik || 0); }
  for (const k of ['full_name', 'birth_place', 'address', 'city']) {
    const c = ok.filter(r => r.fields[k]).sort((a, b) => b.confidence[k] - a.confidence[k] || b.fields[k].length - a.fields[k].length)[0];
    if (c && (!out.fields[k] || c.confidence[k] > out.confidence[k] + 8)) { out.fields[k] = c.fields[k]; out.confidence[k] = c.confidence[k]; }
  }
  for (const k of ['birth_date', 'gender_code']) {
    const c = ok.filter(r => r.fields[k] && r.confidence[k] > 50).sort((a, b) => b.confidence[k] - a.confidence[k])[0];
    if (c && (!out.fields[k] || out.confidence[k] <= 50)) { out.fields[k] = c.fields[k]; out.confidence[k] = c.confidence[k]; }
  }
  return parseKtp.finalize(out);
}

/* ---------- Alur utama ---------- */
async function recognize(worker, canvas, params) {
  if (params) await worker.setParameters(params);
  const { data } = await worker.recognize(canvas, {}, { blocks: true, text: true });
  return data;
}
const BASE = { tessedit_pageseg_mode: '11', preserve_interword_spaces: '0', tessedit_char_whitelist: '' };

/* src: video/gambar; rect: area kartu/teks di sumber (px); onStage(teks, langkah, total) */
export async function scanKtp(worker, src, rect, { onStage = () => {}, isUpload = false } = {}) {
  const results = []; let rowsUsed = null;
  const run = async (canvas, angleHint = 0, label) => {
    const data = await recognize(worker, canvas, BASE);
    const { words, lines } = wordsOf(data);
    const angle = angleHint || skewOf(lines);
    const rows = rowsOf(words.filter(w => w.conf > 20 || /\d{4,}/.test(w.text)), angle);
    const r = parseKtp(rows); r.pass = label; r.words = words; r.canvas = canvas; r.angle = angle; r.rows = rows;
    results.push(r); rowsUsed = rows;
    return r;
  };
  // Pass 1: area panduan (kamera) / seluruh foto (unggah)
  onStage('Membaca teks KTP…', 1, 4);
  const c1 = enhance(crop(src, rect, 0, isUpload ? Math.min(2600, Math.max(TEXT_W, rect.w)) : TEXT_W), false);
  const r1 = await run(c1, 0, 'awal');
  // Pass 2: zoom ke area teks + luruskan kemiringan
  if (!complete(r1)) {
    const good = r1.words.filter(w => w.conf > 55 && w.text.replace(/[^A-Za-z0-9]/g, '').length >= 2);
    if (good.length >= 6) {
      const sx = rect.w / c1.width, sy = rect.h / c1.height;
      const xs = good.flatMap(w => [w.x0, w.x1]).sort((a, b) => a - b), ys = good.flatMap(w => [w.y0, w.y1]).sort((a, b) => a - b);
      const q = (arr, p) => arr[Math.min(arr.length - 1, Math.max(0, Math.round(p * (arr.length - 1))))];
      const x0 = q(xs, 0.02), x1 = q(xs, 0.98), y0 = q(ys, 0.01), y1 = q(ys, 0.99);
      const padX = (x1 - x0) * 0.06, padY = (y1 - y0) * 0.08;
      const zr = { x: rect.x + Math.max(0, x0 - padX) * sx, y: rect.y + Math.max(0, y0 - padY) * sy, w: (x1 - x0 + 2 * padX) * sx, h: (y1 - y0 + 2 * padY) * sy };
      if (zr.w > 40 && zr.h > 30 && (zr.w < rect.w * 0.85 || Math.abs(r1.angle) > 0.012)) {
        onStage('Memperbesar & meluruskan area teks…', 2, 4);
        await run(enhance(crop(src, zr, r1.angle), false), 0.0001, 'zoom');
      }
    }
  }
  let best = mergeResults(results);
  // Pass 3: ambang adaptif (biner) pada potongan terbaik bila belum lengkap
  if (!complete(best)) {
    onStage('Menajamkan teks (mode kontras)…', 3, 4);
    const base = results[results.length - 1];
    const bin = document.createElement('canvas'); bin.width = base.canvas.width; bin.height = base.canvas.height;
    bin.getContext('2d').drawImage(base.canvas, 0, 0);
    await run(enhance(bin, true), base.pass === 'zoom' ? 0.0001 : 0, 'biner');
    best = mergeResults(results);
  }
  // Pass 4: NIK dibaca ulang khusus angka bila belum valid / tidak cocok dengan tgl lahir
  const pn = parseNik(best.fields.nik);
  if (!pn.valid || best.fields.birth_date !== pn.birthDate) {
    onStage('Membaca ulang NIK…', 4, 4);
    for (const r of [...results].sort((a, b) => b.pass === 'zoom' ? 1 : -1)) {
      const row = r.rows.find(x => /^\W*N[I1l|]K/i.test(x.text)) || r.rows.find(x => (x.text.match(/[\dOoIlSB]/g) || []).length >= 12);
      if (!row) continue;
      const ws = row.words.filter(w => /[\dOoIlSBZ]{3,}/.test(w.text) || w.rx > row.words[0].rx + (row.words[0].x1 - row.words[0].x0) * 1.5);
      const pick = ws.length ? ws : row.words;
      const x0 = Math.min(...pick.map(w => w.x0)), x1 = Math.max(...pick.map(w => w.x1)), y0 = Math.min(...pick.map(w => w.y0)), y1 = Math.max(...pick.map(w => w.y1));
      const h = y1 - y0; const nr = { x: Math.max(0, x0 - h * 0.6), y: Math.max(0, y0 - h * 0.45), w: x1 - x0 + h * 1.2, h: h * 1.9 };
      const nc = enhance(crop(r.canvas, nr, 0, Math.min(1800, Math.max(600, nr.w * 1.6))), false);
      const data = await recognize(worker, nc, { tessedit_pageseg_mode: '7', tessedit_char_whitelist: '0123456789' });
      const digits = (data.text || '').replace(/\D/g, '');
      for (let i = 0; i + 16 <= digits.length; i++) {
        const cand = digits.slice(i, i + 16); const p = parseNik(cand);
        if (p.valid) { results.push({ ...parseKtp([]), fields: { ...parseKtp([]).fields, nik: cand }, confidence: { ...parseKtp([]).confidence, nik: Math.round(data.confidence || 70) }, pass: 'nik' }); break; }
      }
      break;
    }
    await worker.setParameters(BASE);
    best = mergeResults(results);
  }
  best.passes = results.map(r => r.pass);
  best.rows = rowsUsed;
  return best;
}
