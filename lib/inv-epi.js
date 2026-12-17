import 'server-only';
import { q } from './db';
import { clusterOf, CLUSTERS, forecast, outbreakSignal, drugNeed, weekStart, weekSeries, addWeeks, trendPct } from './inv-forecast';

/* Peramalan epidemiologi (v0.107.0): kasus mingguan per klaster ICD-10 (diagnosis UTAMA per episode, status aktif) → ramalan → kebutuhan obat.
   Obat per kasus = jumlah obat diserahkan pada episode berdiagnosis utama klaster itu ÷ jumlah kasus, jendela 12 minggu terakhir. Minggu berjalan (belum lengkap) tidak ikut dilatih. */
const HIST = 104;      // minggu riwayat yang dibaca (cukup untuk musiman bila data ada)
const RATIO_WEEKS = 12;
export async function epiForecast({ horizon = 4 } = {}) {
  const H = Math.min(8, Math.max(1, Math.round(Number(horizon) || 4)));
  const now = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
  const cur = weekStart(now), last = addWeeks(cur, -1);               // minggu lengkap terakhir
  const from = addWeeks(cur, -HIST);
  const rows = await q(`SELECT date_trunc('week', e.period_start AT TIME ZONE 'Asia/Jakarta')::date::text AS wk, left(upper(d.code), 3) AS c3, count(DISTINCT e.encounter_id)::int AS n
    FROM cws.diagnosis d JOIN reg.encounter e ON e.encounter_id = d.encounter_id WHERE d.rank = 'primary' AND d.status = 'active' AND e.status <> 'cancelled' AND e.period_start >= $1::date
    GROUP BY 1, 2`, [from]).catch(() => []);
  const byCl = new Map();
  for (const r of rows) { const k = clusterOf(r.c3); if (!k) continue; const m = byCl.get(k) || byCl.set(k, new Map()).get(k); m.set(r.wk, (m.get(r.wk) || 0) + r.n); }
  const first = rows.length ? rows.reduce((a, r) => (r.wk < a ? r.wk : a), cur) : cur;
  const weeks = Math.max(0, Math.min(HIST, Math.round((new Date(`${last}T00:00:00Z`) - new Date(`${first}T00:00:00Z`)) / (7 * 86400000)) + 1));
  // obat per kasus & stok
  const ratioFrom = addWeeks(cur, -RATIO_WEEKS);
  const [use, stock] = await Promise.all([
    q(`SELECT left(upper(d.code), 3) AS c3, i.drug_id AS item_id, sum(i.qty)::float8 AS qty FROM cws.prescription p JOIN cws.prescription_item i ON i.prescription_id = p.id
      JOIN cws.diagnosis d ON d.encounter_id = p.encounter_id AND d.rank = 'primary' AND d.status = 'active'
      WHERE p.status = 'dispensed' AND p.dispensed_at >= $1::date AND p.dispensed_at < $2::date AND NOT i.excluded AND i.drug_id IS NOT NULL GROUP BY 1, 2`, [ratioFrom, cur]).catch(() => []),
    q(`SELECT b.item_id, sum(s.qty)::float8 AS qty FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id
      WHERE s.status = 'RELEASED' AND s.qty > 0 AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date AND l.kind <> 'TRANSIT' GROUP BY 1`).catch(() => []),
  ]);
  const hand = new Map(stock.map(s => [s.item_id, s.qty]));
  const perCl = new Map();
  for (const u of use) { const k = clusterOf(u.c3); if (!k) continue; const m = perCl.get(k) || perCl.set(k, new Map()).get(k); m.set(u.item_id, (m.get(u.item_id) || 0) + u.qty); }
  const ids = [...new Set(use.map(u => u.item_id))];
  const names = ids.length ? await q(`SELECT item_id, name, unit, code FROM inv.v_item WHERE item_id = ANY($1::uuid[])`, [ids]) : [];
  const nm = new Map(names.map(n => [n.item_id, n]));
  const out = [];
  for (const cl of CLUSTERS) {
    const counts = byCl.get(cl.key) || new Map();
    const series = weekSeries(counts, last, Math.max(weeks, 0));
    const y = series.map(s => s.n);
    if (!y.length || sum(y) === 0) continue;
    const f = forecast(y, H, { period: 52 });
    const sig = outbreakSignal(y);
    const casesWin = sum(y.slice(-RATIO_WEEKS));
    const mid = f.forecast.map(x => x.mid);
    const drugs = [...(perCl.get(cl.key) || new Map())].map(([id, qty]) => {
      const perCase = casesWin > 0 ? qty / casesWin : 0;
      const n = drugNeed(mid, perCase, hand.get(id) || 0);
      const it = nm.get(id) || {};
      return { item_id: id, name: it.name || '?', code: it.code || '', unit: it.unit || '', per_case: Math.round(perCase * 100) / 100, on_hand: Math.round((hand.get(id) || 0) * 10) / 10, ...n };
    }).filter(d => d.need > 0).sort((a, b) => b.need - a.need).slice(0, 6);
    out.push({ key: cl.key, label: cl.label, total: sum(y), last4: sum(y.slice(-4)), trend_pct: trendPct(y), method: f.method, sigma: f.sigma, weeks: y.length, signal: sig,
      series: series.slice(-26), forecast: f.forecast.map((x, i) => ({ wk: addWeeks(last, i + 1), ...x })), drugs });
  }
  const rank = { alert: 0, watch: 1, normal: 2, na: 3 };
  out.sort((a, b) => (rank[a.signal.level] - rank[b.signal.level]) || b.last4 - a.last4);
  return { as_of: last, horizon: H, clusters: out, history_weeks: weeks, ratio_weeks: RATIO_WEEKS };
}
const sum = a => a.reduce((x, y) => x + y, 0);
