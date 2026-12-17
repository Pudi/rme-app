/* SIM-Farmasi — logika murni persediaan & pengadaan (tanpa akses DB, tanpa impor) agar dapat diuji otomatis dan dipakai klien.
   Sumber: Master Blueprint SIM-Farmasi RSUD R.T. Notopuro Bab 1–3 (FEFO, ED bertingkat, karantina, three-way matching,
   dynamic safety stock & ROP, skor PBF). Semua ambang di sini adalah BAWAAN yang dapat diubah di pengaturan (inv.setting);
   nilai selain yang tertulis eksplisit di blueprint (mis. matriks tingkat layanan VEN×ABC selain V-A) = ASUMSI, wajib disahkan KFT. */

export const INV_DEFAULTS = {
  mode: 'off',                    // off = stok belum dipotong saat penyerahan | warn = potong bila ada (masa paralel/shadow run) | strict = tolak bila stok batch tidak cukup
  ed_tiers: [12, 6, 3],           // bulan: 12 = rencana retur/relokasi, 6 = prioritas distribusi, 3 = blokir distribusi reguler (near-ED)
  cold_range: [2, 8],             // °C rantai dingin
  min_shelf_months: 24,           // sisa masa kedaluwarsa minimal saat diterima (obat reguler) — blueprint 1.5
  qty_tol_pct: 0, price_tol_pct: 0, total_tol: 1,   // toleransi three-way matching (persen / rupiah)
  window_days: 90, short_window_days: 30, review_days: 7, default_lead_days: 7, default_lead_sd: 2,
  service: { 'V-A': 0.995, 'V-B': 0.99, 'V-C': 0.98, 'E-A': 0.975, 'E-B': 0.95, 'E-C': 0.9, 'N-A': 0.9, 'N-B': 0.85, 'N-C': 0.8 },
  abc_cuts: [70, 90],             // Pareto nilai pemakaian: A sampai 70 %, B sampai 90 %, sisanya C
  weights: { lead: 30, fill: 25, quality: 20, price: 15, legal: 10 }, // skor PBF — blueprint 1.5
  routing: { AMB: '', EMER: '', IMP: '', CHEMO: '' },                 // kode depo bawaan per jenis kunjungan (kosong = pilih manual)
  fm_quorum: 2,                   // jumlah suara KFT minimal sebelum keputusan formularium dapat ditandatangani (ASUMSI — sesuaikan dengan SK KFT)
  adjust_limit: 5000000,              // nilai (Rp) pengurangan/koreksi stok yang memerlukan hak persetujuan Kepala Instalasi
  abc_cost: { labor_per_min: 900, overhead_pct: 20, minutes: { review: 2, ready_item: 1, compound_item: 3, label_item: 0.5, dispense: 2 } }, // unit cost ABC (ASUMSI — lib/inv-cost-calc.js)
  ekat_tol_pct: 0,                // toleransi (%) harga PO di atas harga acuan e-Katalog sebelum ditandai
  bud_facility: 'cat1',           // kategori ruang peracikan sitostatika menurut USP <797>: cat1 (BSC area tidak terpisah) | cat2 (ruang bersih) — ASUMSI, sahkan Kepala Instalasi
  bcma: 'optional',               // pindai di sisi tempat tidur: optional = tersedia tetapi tidak wajib | required = pemberian wajib dipindai atau beralasan
  tat: { ready: 15, compound: 30 },   // target waktu tunggu resep (menit): obat jadi / racikan — blueprint bab 6 (SPM Kemenkes: 30/60)
};
export const MODES = { off: 'Belum dipakai (stok tidak dipotong)', warn: 'Pantau / paralel (potong bila ada, tidak memblokir)', strict: 'Ketat (blokir bila stok batch tidak cukup)' };

const D = 86400000;
const dayOf = d => (d instanceof Date ? d : new Date(`${String(d).slice(0, 10)}T00:00:00Z`));
export const today = () => new Date(new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }) + 'T00:00:00Z');
export const daysBetween = (a, b) => Math.round((dayOf(b) - dayOf(a)) / D);
export function monthsLeft(expiry, now = today()) {
  const e = dayOf(expiry), n = dayOf(now);
  let m = (e.getUTCFullYear() - n.getUTCFullYear()) * 12 + (e.getUTCMonth() - n.getUTCMonth());
  if (e.getUTCDate() < n.getUTCDate()) m -= 1;
  return m;
}

/* ---------- ED bertingkat (blueprint 2.2) ---------- */
export const ED_LABEL = {
  EXPIRED: ['Kedaluwarsa', 'bad'], ED3: ['≤ 3 bulan · blokir distribusi reguler', 'bad'], ED6: ['≤ 6 bulan · prioritas distribusi', 'warn'], ED12: ['≤ 12 bulan · rencana retur/relokasi', 'info'], OK: ['Aman', 'ok'],
};
export function edTier(expiry, now = today(), tiers = INV_DEFAULTS.ed_tiers) {
  const days = daysBetween(now, expiry);
  if (days < 0) return { key: 'EXPIRED', days, months: monthsLeft(expiry, now) };
  const [t12, t6, t3] = [...tiers].sort((a, b) => b - a);
  const m = monthsLeft(expiry, now);
  const exact = (n) => { const lim = new Date(dayOf(now)); lim.setUTCMonth(lim.getUTCMonth() + n); return dayOf(expiry) <= lim; };
  const key = exact(t3) ? 'ED3' : exact(t6) ? 'ED6' : exact(t12) ? 'ED12' : 'OK';
  return { key, days, months: m };
}

/* ---------- FEFO (blueprint 2.2 & ADR-003): ED terdekat dulu, lalu tanggal terima tertua ---------- */
export const fefoSort = (a, b) => (dayOf(a.expiry) - dayOf(b.expiry)) || (new Date(a.received_at || 0) - new Date(b.received_at || 0)) || String(a.batch_id).localeCompare(String(b.batch_id));
/* rows: [{batch_id, expiry, received_at, qty, status}] — hanya RELEASED dan belum kedaluwarsa yang dapat dialokasikan.
   forTransfer: batch ≤ ambang terkecil (near-ED) tidak boleh didistribusikan reguler antar-unit (pelayanan pasien tetap boleh). */
export function fefoPlan(rows, need, { now = today(), forTransfer = false, tiers = INV_DEFAULTS.ed_tiers } = {}) {
  const picks = []; let left = Number(need) || 0;
  const eligible = rows.filter(r => r.status === 'RELEASED' && Number(r.qty) > 0 && edTier(r.expiry, now, tiers).key !== 'EXPIRED' && !(forTransfer && edTier(r.expiry, now, tiers).key === 'ED3'));
  for (const r of eligible.sort(fefoSort)) {
    if (left <= 0) break;
    const take = Math.min(left, Number(r.qty));
    picks.push({ batch_id: r.batch_id, qty: round3(take), expiry: r.expiry, batch_no: r.batch_no, bin: r.bin || '' });
    left = round3(left - take);
  }
  return { picks, short: Math.max(0, round3(left)), available: round3(eligible.reduce((n, r) => n + Number(r.qty), 0)) };
}
const round3 = n => Math.round(n * 1000) / 1000;
export const round2 = n => Math.round(n * 100) / 100;

/* ---------- Penerimaan: rantai dingin, karantina, three-way matching (blueprint 2.1, 2.3) ---------- */
export function coldChainState(temp, range = INV_DEFAULTS.cold_range) {
  if (temp == null || temp === '' || Number.isNaN(Number(temp))) return 'MISSING';
  const t = Number(temp);
  return t >= range[0] && t <= range[1] ? 'OK' : 'EXCURSION';
}
/* Satu baris penerimaan: kembalikan keputusan disposisi + alasan. Batch & ED wajib (blueprint 2.2). */
export function evaluateReceiptLine(l, item = {}, cfg = INV_DEFAULTS, now = today()) {
  const errors = [], reasons = [], variances = [];
  if (!String(l.batch_no || '').trim()) errors.push({ field: 'batch_no', msg: 'Nomor batch (lot) wajib diisi.' });
  if (!l.expiry || Number.isNaN(dayOf(l.expiry).getTime())) errors.push({ field: 'expiry', msg: 'Tanggal kedaluwarsa (ED) wajib diisi.' });
  else if (daysBetween(now, l.expiry) < 0) errors.push({ field: 'expiry', msg: 'Barang sudah kedaluwarsa — tidak dapat diterima.' });
  const q = Number(l.qty); if (!(q > 0)) errors.push({ field: 'qty', msg: 'Jumlah fisik harus > 0.' });
  if (item.cold_chain) {
    const c = coldChainState(l.temp_c, cfg.cold_range);
    if (c === 'MISSING') errors.push({ field: 'temp_c', msg: 'Produk rantai dingin: pembacaan data logger suhu wajib diisi.' });
    else if (c === 'EXCURSION') reasons.push(`Suhu ${l.temp_c}°C di luar rentang ${cfg.cold_range[0]}–${cfg.cold_range[1]}°C (temperature excursion)`);
  }
  if (l.pack_ok === false) reasons.push('Kemasan rusak / segel tidak utuh');
  if (!errors.length) {
    const min = Number(item.shelf_min_months ?? cfg.min_shelf_months);
    const m = monthsLeft(l.expiry, now);
    if (min > 0 && m < min) variances.push({ field: 'shelf', msg: `Sisa masa kedaluwarsa ${m} bulan < minimal ${min} bulan` });
  }
  for (const v of l.match?.variances || []) variances.push(v);
  const disposition = errors.length ? null : (reasons.length || variances.length ? 'QUARANTINE' : 'RELEASED');
  return { errors, reasons: [...reasons, ...variances.map(v => v.msg)], variances, disposition };
}
/* Three-way matching per baris: PO ↔ faktur ↔ fisik */
export function threeWayMatch(l, po, cfg = INV_DEFAULTS) {
  const v = [];
  const qty = Number(l.qty), qInv = l.qty_invoice == null || l.qty_invoice === '' ? qty : Number(l.qty_invoice);
  if (po) {
    const remaining = Math.max(0, Number(po.qty) - Number(po.qty_received || 0));
    if (qty > remaining * (1 + cfg.qty_tol_pct / 100) + 1e-9) v.push({ field: 'qty_over', msg: `Fisik ${qty} melebihi sisa PO ${remaining}` });
    const price = Number(l.unit_price), pp = Number(po.unit_price);
    if (pp > 0 && Math.abs(price - pp) / pp * 100 > cfg.price_tol_pct + 1e-9) v.push({ field: 'price', msg: `Harga faktur ${fmtRp(price)} ≠ harga PO ${fmtRp(pp)}` });
    const disc = Number(l.discount_pct || 0), pd = Number(po.discount_pct || 0);
    if (Math.abs(disc - pd) > 1e-9 + cfg.price_tol_pct) v.push({ field: 'discount', msg: `Diskon faktur ${disc}% ≠ diskon PO ${pd}%` });
  }
  if (Math.abs(qInv - qty) > 1e-9) v.push({ field: 'qty_invoice', msg: `Jumlah faktur ${qInv} ≠ fisik ${qty}` });
  return { status: v.length ? 'VARIANCE' : 'MATCH', variances: v };
}
export const fmtRp = n => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;
export const lineTotal = l => round2(Number(l.qty_invoice ?? l.qty) * Number(l.unit_price) * (1 - Number(l.discount_pct || 0) / 100));

/* ---------- Permintaan otomatis dari par level (blueprint 3.1) ---------- */
export function parRequest(onHand, min, max) {
  const h = Number(onHand) || 0, lo = Number(min) || 0, hi = Number(max) || 0;
  if (hi <= 0 || h > lo) return 0;
  return Math.max(0, Math.ceil(hi - h));
}

/* ---------- Dynamic safety stock & ROP (blueprint 1.4) ---------- */
export const mean = a => (a.length ? a.reduce((n, x) => n + x, 0) / a.length : 0);
export const stdev = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(a.reduce((n, x) => n + (x - m) ** 2, 0) / (a.length - 1)); };
/* Rata-rata bergerak berbobot: hari terbaru berbobot hingga 2× hari tertua (pembobotan tren terkini) */
export function weightedAvg(series) {
  const n = series.length; if (!n) return 0;
  let sw = 0, s = 0;
  series.forEach((x, i) => { const w = 1 + (n > 1 ? i / (n - 1) : 0); sw += w; s += w * x; });
  return s / sw;
}
/* Invers CDF normal baku (aproksimasi Acklam) untuk Z-score tingkat layanan; 0,995 → ≈ 2,58 */
export function zScore(p) {
  if (!(p > 0 && p < 1)) return p >= 1 ? 3.9 : 0;
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const pl = 0.02425;
  let q, r;
  if (p < pl) { q = Math.sqrt(-2 * Math.log(p)); return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  if (p > 1 - pl) { q = Math.sqrt(-2 * Math.log(1 - p)); return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1); }
  q = p - 0.5; r = q * q;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}
export const serviceLevel = (ven, abc, cfg = INV_DEFAULTS) => cfg.service?.[`${ven || 'E'}-${abc || 'C'}`] ?? INV_DEFAULTS.service[`${ven || 'E'}-${abc || 'C'}`] ?? 0.95;
/* daily: pemakaian harian (urut lama → baru, termasuk hari nol); lead: daftar lama tunggu aktual (hari) */
export function reorderCalc({ daily, lead = [], ven = 'E', abc = 'C', onHand = 0, onOrder = 0, reserved = 0, packSize = 1 }, cfg = INV_DEFAULTS) {
  const dAvg = weightedAvg(daily), sd = stdev(daily);
  const ltAvg = lead.length ? mean(lead) : cfg.default_lead_days, ltSd = lead.length > 1 ? stdev(lead) : (lead.length ? 0 : cfg.default_lead_sd);
  const level = serviceLevel(ven, abc, cfg), z = zScore(level);
  const ss = z * Math.sqrt(ltAvg * sd ** 2 + dAvg ** 2 * ltSd ** 2);
  const rop = dAvg * ltAvg + ss;
  const effective = Number(onHand) + Number(onOrder) - Number(reserved);
  const target = rop + dAvg * cfg.review_days;
  const pack = Math.max(1, Number(packSize) || 1);
  const need = effective <= rop && dAvg > 0 ? Math.max(0, Math.ceil((target - effective) / pack) * pack) : 0;
  return { d_avg: round2(dAvg), sigma_d: round2(sd), lt_avg: round2(ltAvg), sigma_lt: round2(ltSd), service: level, z: round2(z), safety: round2(ss), rop: round2(rop), effective: round2(effective), target: round2(target),
    suggest: need, trigger: dAvg > 0 && effective <= rop, days_cover: dAvg > 0 ? round2(Number(onHand) / dAvg) : null };
}

/* ---------- ABC (Pareto nilai pemakaian) & VEN ---------- */
export function abcClassify(rows, cuts = INV_DEFAULTS.abc_cuts) {
  const total = rows.reduce((n, r) => n + Math.max(0, Number(r.value) || 0), 0);
  const out = {};
  let cum = 0;
  for (const r of [...rows].sort((a, b) => (b.value || 0) - (a.value || 0))) {
    const v = Math.max(0, Number(r.value) || 0);
    cum += v;
    out[r.id] = total <= 0 || v <= 0 ? 'C' : (cum - v) / total * 100 < cuts[0] ? 'A' : (cum - v) / total * 100 < cuts[1] ? 'B' : 'C';
  }
  return out;
}

/* ---------- Skor PBF (blueprint 1.5): lead time 30, fill rate 25, mutu/shelf-life 20, harga & termin 15, legalitas/CDOB 10 ---------- */
const clamp01 = x => Math.max(0, Math.min(1, x));
export function vendorScore(m, cfg = INV_DEFAULTS) {
  const w = cfg.weights || INV_DEFAULTS.weights;
  const neutral = 0.5; // belum ada riwayat → netral, ditandai "data kurang"
  const p = {
    lead: m.on_time_rate == null ? neutral : clamp01(m.on_time_rate),
    fill: m.fill_rate == null ? neutral : clamp01(m.fill_rate),
    quality: m.avg_shelf_months == null ? neutral : clamp01((m.avg_shelf_months / (cfg.min_shelf_months || 24)) * (1 - clamp01(m.reject_rate || 0)) * (1 - clamp01(m.excursion_rate || 0))),
    price: m.price_index == null && m.pay_term_days == null ? neutral : clamp01(0.7 * (m.price_index ?? neutral) + 0.3 * clamp01((m.pay_term_days ?? 30) / 60)),
    legal: clamp01(0.4 * (m.license_valid ? 1 : 0) + 0.4 * (m.cdob_valid ? 1 : 0) + 0.2 * (m.tax_invoice_rate == null ? neutral : clamp01(m.tax_invoice_rate))),
  };
  const sum = Object.values(w).reduce((n, x) => n + x, 0) || 100;
  const score = Object.keys(p).reduce((n, k) => n + p[k] * (w[k] || 0), 0) / sum * 100;
  return { score: round2(score), parts: Object.fromEntries(Object.entries(p).map(([k, v]) => [k, round2(v * 100)])), thin: m.n_deliveries === 0 || m.n_deliveries == null };
}
export const rankVendors = list => [...list].sort((a, b) => b.score - a.score).map((v, i) => ({ ...v, rank: i + 1 }));
/* Pecah pesanan: PBF peringkat 1 diberi sebanyak stok yang dapat dipenuhi, sisanya ke peringkat berikutnya (split-order) */
export function splitOrder(qty, ranked, capacity = {}) {
  const out = []; let left = Number(qty);
  for (const v of ranked) {
    if (left <= 0) break;
    const cap = capacity[v.supplier_id] == null ? Infinity : Number(capacity[v.supplier_id]);
    const take = Math.min(left, cap);
    if (take > 0) { out.push({ supplier_id: v.supplier_id, qty: take }); left -= take; }
  }
  return { lines: out, unmet: Math.max(0, left) };
}

/* ---------- Status kepatuhan Fornas (blueprint 1.2): Hijau / Kuning / Merah ---------- */
export function fornasStatus({ fornas, restriction, ekatalog_code } = {}) {
  if (!fornas) return { key: 'MERAH', label: 'Non-Fornas — perlu persetujuan khusus Komite Medik & Direktur Pelayanan Medik', tone: 'bad' };
  if (String(restriction || '').trim()) return { key: 'KUNING', label: 'Sesuai Fornas dengan restriksi khusus / protokol terapi', tone: 'warn' };
  return ekatalog_code ? { key: 'HIJAU', label: 'Sesuai Fornas & e-Katalog', tone: 'ok' } : { key: 'HIJAU', label: 'Sesuai Fornas (kode e-Katalog belum diisi)', tone: 'ok', note: true };
}

/* ---------- Tall Man Lettering untuk obat LASA (daftar contoh ISMP; wajib diverifikasi Komite Farmasi & Terapi) ---------- */
export const TALL_MAN = ['hydrOXYzine', 'hydrALAZINE', 'predniSONE', 'prednisoLONE', 'glipiZIDE', 'glyBURIDE', 'metFORMIN', 'metroNIDAZOLE', 'cloNIDine', 'clonazePAM', 'LORazepam', 'ALPRAZolam', 'carBAMazepine', 'OXcarbazepine',
  'DOPamine', 'DOBUTamine', 'vinBLAStine', 'vinCRIStine', 'NIFEdipine', 'niMODipine', 'sulfADIAZINE', 'sulfaSALAzine', 'busPIRone', 'buPROPion', 'chlorproMAZINE', 'chlorproPAMIDE', 'medroxyPROGESTERone', 'methylPREDNISolone',
  'CISplatin', 'CARBOplatin', 'fentaNYL', 'SUFentanil', 'TOLAZamide', 'TOLBUTamide', 'zolmitriptan', 'sumatriptan'];
const TM = Object.fromEntries(TALL_MAN.map(t => [t.toLowerCase(), t]));
const ID_TM = { hidroksizin: 'hidrOKSIzin', hidralazin: 'hidrALAZIN', prednison: 'predNISON', prednisolon: 'predniSOLON', glipizid: 'glipiZID', glibenklamid: 'gliBENKLAMID', metformin: 'metFORMIN', metronidazol: 'metroNIDAZOL', klonidin: 'kloNIDIN', klonazepam: 'klonazePAM', lorazepam: 'LORazepam', alprazolam: 'ALPRAZolam', karbamazepin: 'karBAMazepin', dopamin: 'DOPamin', dobutamin: 'DOBUTamin', nifedipin: 'NIFEdipin', nimodipin: 'niMODipin', sisplatin: 'SISplatin', karboplatin: 'KARBOplatin', vinblastin: 'vinBLAStin', vinkristin: 'vinKRIStin', fentanil: 'fentaNIL' };
export function tallManSuggest(name) {
  const t = String(name || '');
  const low = t.toLowerCase();
  for (const [k, v] of Object.entries({ ...TM, ...ID_TM })) { const i = low.indexOf(k); if (i >= 0) return t.slice(0, i) + v + t.slice(i + k.length); }
  return null;
}
/* Pecah nama tall-man menjadi segmen { t, up } agar huruf kapital ditebalkan di antarmuka */
export function tallManParts(s) { return String(s || '').split(/([A-Z]+)/).filter(Boolean).map(t => ({ t, up: /^[A-Z]+$/.test(t) && t.length < String(s).length })); }

/* ---------- Pelabelan ringkas ---------- */
export const LOC_KIND = { GUDANG: 'Gudang', DEPO: 'Depo', TRANSIT: 'Dalam perjalanan' };
export const STOCK_STATUS = { RELEASED: ['Layak pakai', 'ok'], QUARANTINE: ['Karantina', 'warn'], REJECTED: ['Ditolak (retur PBF)', 'bad'], RECALL: ['Ditarik (recall)', 'bad'] };
export const TRANSFER_STATUS = { REQUESTED: 'Diminta', PICKING: 'Picking', PACKED: 'Dikemas', IN_TRANSIT: 'Dalam perjalanan', RECEIVED: 'Diterima', CANCELLED: 'Dibatalkan' };
/* Urutan lokasi rak alfanumerik ("A-2-10" setelah "A-2-3") untuk Digital Picking List */
export const binCompare = (a, b) => (!a && !b ? 0 : !a ? 1 : !b ? -1 : String(a).localeCompare(String(b), 'id', { numeric: true, sensitivity: 'base' }));
