/* SIM-Farmasi — unit cost berbasis aktivitas (Activity-Based Costing, v0.107.0). Logika murni (tanpa DB) agar dapat diuji.
   Biaya satu resep = harga pokok obat (HPP, dari batch yang benar-benar dipotong) + biaya aktivitas apoteker/TTK (menit standar × tarif tenaga per menit)
   + biaya tidak langsung (persentase dari biaya tenaga: utilitas, penyusutan, administrasi). Menit standar & tarif adalah ASUMSI AWAL yang WAJIB
   diganti hasil studi waktu-gerak / data SDM-keuangan RS (pengaturan › Unit cost); angka di sini hanya agar laporan langsung berjalan. */

export const ABC_DEFAULTS = {
  labor_per_min: 900,          // Rp/menit tenaga farmasi (ASUMSI ≈ gaji+tunjangan Rp8 juta / 8.820 menit kerja per bulan) — ganti dengan data keuangan RS
  overhead_pct: 20,            // % dari biaya tenaga untuk biaya tidak langsung (ASUMSI)
  minutes: { review: 2, ready_item: 1, compound_item: 3, label_item: 0.5, dispense: 2 },   // menit standar per aktivitas (ASUMSI)
};
export const ACTIVITIES = [['review', 'Telaah resep (per resep)'], ['ready_item', 'Menyiapkan obat jadi (per item)'], ['compound_item', 'Meracik (per item racikan)'], ['label_item', 'Etiket (per item)'], ['dispense', 'Verifikasi akhir & serah/PIO (per resep)']];

export const mergeAbc = c => ({ ...ABC_DEFAULTS, ...(c || {}), minutes: { ...ABC_DEFAULTS.minutes, ...((c || {}).minutes || {}) } });
const r2 = n => Math.round(n * 100) / 100;

/* Menit aktivitas satu resep: items = [{ racik: bool }] */
export function activityMinutes(items, cfg = ABC_DEFAULTS) {
  const m = cfg.minutes || ABC_DEFAULTS.minutes;
  const n = items.length, rac = items.filter(i => i.racik).length;
  const parts = { review: m.review, ready_item: (n - rac) * m.ready_item, compound_item: rac * m.compound_item, label_item: n * m.label_item, dispense: m.dispense };
  return { parts, total: r2(Object.values(parts).reduce((a, b) => a + Number(b || 0), 0)) };
}

/* Biaya satu resep. items: [{ qty, racik, cost?: total HPP baris (null = tidak diketahui), price?: harga jual per satuan }]
   → { cogs, cogs_known, lines, labor, overhead, total, minutes, revenue, margin } */
export function rxCost(items, cfg = ABC_DEFAULTS) {
  const c = mergeAbc(cfg);
  const act = activityMinutes(items, c);
  const known = items.filter(i => i.cost != null);
  const cogs = known.reduce((a, i) => a + Number(i.cost), 0);
  const labor = act.total * Number(c.labor_per_min);
  const overhead = labor * (Number(c.overhead_pct) / 100);
  const priced = items.filter(i => i.price != null);
  const revenue = priced.length === items.length && items.length ? items.reduce((a, i) => a + Number(i.qty) * Number(i.price), 0) : null;
  const total = cogs + labor + overhead;
  return { cogs: r2(cogs), cogs_known: known.length, lines: items.length, labor: r2(labor), overhead: r2(overhead), total: r2(total), minutes: act.total, parts: act.parts,
    revenue: revenue == null ? null : r2(revenue), margin: revenue == null ? null : r2(revenue - total) };
}

/* Agregasi laporan. rows = [{ group, ...rxCost }] → per grup: n, rata-rata tiap komponen, persen HPP terisi, margin */
export function aggregate(rows, key = r => r.group) {
  const g = new Map();
  for (const r of rows) {
    const k = key(r);
    const x = g.get(k) || { group: k, n: 0, lines: 0, cogs_known: 0, cogs: 0, labor: 0, overhead: 0, total: 0, minutes: 0, rev_n: 0, revenue: 0, margin: 0 };
    x.n++; x.lines += r.lines; x.cogs_known += r.cogs_known; x.cogs += r.cogs; x.labor += r.labor; x.overhead += r.overhead; x.total += r.total; x.minutes += r.minutes;
    if (r.revenue != null) { x.rev_n++; x.revenue += r.revenue; x.margin += r.margin; }
    g.set(k, x);
  }
  return [...g.values()].map(x => ({ group: x.group, n: x.n, avg_cogs: r2(x.cogs / x.n), avg_labor: r2(x.labor / x.n), avg_overhead: r2(x.overhead / x.n), avg_total: r2(x.total / x.n), avg_minutes: r2(x.minutes / x.n),
    cost_coverage: x.lines ? Math.round(x.cogs_known / x.lines * 100) : null, avg_revenue: x.rev_n ? r2(x.revenue / x.rev_n) : null, avg_margin: x.rev_n ? r2(x.margin / x.rev_n) : null,
    margin_pct: x.rev_n && x.revenue ? Math.round(x.margin / x.revenue * 1000) / 10 : null, total: r2(x.total), labor_share: x.total ? Math.round((x.labor + x.overhead) / x.total * 100) : null }))
    .sort((a, b) => b.n - a.n);
}

/* Kelompok laporan: jenis kunjungan × (racikan | obat jadi) */
export const groupLabel = (klass, racik) => `${({ AMB: 'Rawat jalan', EMER: 'IGD', IMP: 'Rawat inap' }[klass] || klass || '–')} · ${racik ? 'ada racikan' : 'obat jadi'}`;

/* ---------- Umpan konsumsi BMHP ke ROP ---------- */
/* Gabungkan deret harian dari beberapa sumber ({ item_id, d: 'YYYY-MM-DD', qty }) menjadi Map item → Map(hari → qty) */
export function mergeConsumption(...sources) {
  const out = new Map();
  for (const rows of sources) for (const r of rows || []) {
    let m = out.get(r.item_id); if (!m) out.set(r.item_id, m = new Map());
    m.set(r.d, (m.get(r.d) || 0) + Number(r.qty || 0));
  }
  return out;
}
