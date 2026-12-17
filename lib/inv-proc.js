import 'server-only';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import { today, monthsLeft, reorderCalc, abcClassify, vendorScore, rankVendors, splitOrder, threeWayMatch, evaluateReceiptLine, lineTotal, round2, fmtRp, edTier } from './inv-calc';
import { extraConsumption } from './inv-cost';
import { mergeConsumption } from './inv-cost-calc';
import { MENU, getSettings, auditQ, assertLoc, txt, num, ymd, uid, isUuid, newId, bad, applyQ } from './inv';

/* SIM-Farmasi — pengadaan (pemasok, skor PBF, ROP dinamis, PR → PO) dan penerimaan barang dengan three-way matching & karantina.
   Perhitungan murni: lib/inv-calc.js. Stok masuk hanya lewat fungsi database inv.receive_line (batch + ledger atomik). */

const stamp = () => today().toISOString().slice(0, 10);

/* ---------- Pemasok ---------- */
const SUP_SQL = `SELECT s.id, s.code, s.name, s.pbf_license, s.license_exp::text AS license_exp, s.cdob_no, s.cdob_exp::text AS cdob_exp, s.npwp, s.address, s.phone, s.email, s.contact, s.pay_term_days, s.lead_days, s.is_active, s.notes,
  (s.license_exp IS NOT NULL AND s.license_exp >= (now() AT TIME ZONE 'Asia/Jakarta')::date) AS license_valid, (s.cdob_exp IS NOT NULL AND s.cdob_exp >= (now() AT TIME ZONE 'Asia/Jakarta')::date) AS cdob_valid
  FROM inv.supplier s`;
export async function listSuppliers({ q: s = '', all = false } = {}) {
  const t = txt(s, 60);
  const rows = await q(`${SUP_SQL} WHERE ($1 OR s.is_active) AND ($2 = '' OR s.name ILIKE $3 OR s.code ILIKE $3) ORDER BY s.is_active DESC, s.name LIMIT 300`, [!!all, t, `%${t}%`]);
  return rows;
}
export async function saveSupplier(user, ip, b) {
  const name = txt(b.name, 200);
  if (!name) throw bad('Nama pemasok (PBF) wajib diisi.', 'name');
  const cur = b.id ? await one('SELECT * FROM inv.supplier WHERE id = $1', [uid(b.id)]) : null;
  if (b.id && !cur) throw bad('Pemasok tidak ditemukan.', 'id', 404);
  const id = cur?.id || newId();
  let code = txt(b.code, 20).toUpperCase().replace(/\s+/g, '-') || cur?.code;
  if (!code) code = `PBF-${String((await one('SELECT count(*)::int + 1 AS n FROM inv.supplier')).n).padStart(3, '0')}`;
  if (await one('SELECT 1 AS x FROM inv.supplier WHERE code = $1 AND id <> $2', [code, id])) throw bad('Kode pemasok sudah dipakai.', 'code', 409);
  const lead = num(b.lead_days ?? cur?.lead_days ?? 7), pay = num(b.pay_term_days ?? cur?.pay_term_days ?? 30);
  if (!(lead >= 0 && lead <= 365)) throw bad('Lead time 0–365 hari.', 'lead_days');
  if (!(pay >= 0 && pay <= 365)) throw bad('Termin bayar 0–365 hari.', 'pay_term_days');
  const v = { code, name, pbf_license: txt(b.pbf_license ?? cur?.pbf_license, 80), license_exp: ymd(b.license_exp) || (b.license_exp === undefined && cur?.license_exp ? String(cur.license_exp).slice(0, 10) : null),
    cdob_no: txt(b.cdob_no ?? cur?.cdob_no, 80), cdob_exp: ymd(b.cdob_exp) || (b.cdob_exp === undefined && cur?.cdob_exp ? String(cur.cdob_exp).slice(0, 10) : null), npwp: txt(b.npwp ?? cur?.npwp, 30),
    address: txt(b.address ?? cur?.address, 300), phone: txt(b.phone ?? cur?.phone, 40), email: txt(b.email ?? cur?.email, 120), contact: txt(b.contact ?? cur?.contact, 120), notes: txt(b.notes ?? cur?.notes, 300),
    pay_term_days: pay, lead_days: lead, is_active: b.is_active === undefined ? cur?.is_active !== false : b.is_active !== false };
  await tx([[`INSERT INTO inv.supplier (id, code, name, pbf_license, license_exp, cdob_no, cdob_exp, npwp, address, phone, email, contact, pay_term_days, lead_days, is_active, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) ON CONFLICT (id) DO UPDATE SET code = $2, name = $3, pbf_license = $4, license_exp = $5, cdob_no = $6, cdob_exp = $7, npwp = $8, address = $9, phone = $10,
        email = $11, contact = $12, pay_term_days = $13, lead_days = $14, is_active = $15, notes = $16, updated_at = now()`,
  [id, v.code, v.name, v.pbf_license, v.license_exp, v.cdob_no, v.cdob_exp, v.npwp, v.address, v.phone, v.email, v.contact, v.pay_term_days, v.lead_days, v.is_active, v.notes, user.id]],
  auditQ(user, ip, cur ? 'SUPPLIER_EDIT' : 'SUPPLIER_ADD', 'supplier', id, cur ? { name: cur.name, is_active: cur.is_active, license_exp: cur.license_exp } : null, { name: v.name, is_active: v.is_active, license_exp: v.license_exp, cdob_exp: v.cdob_exp })]);
  return { id, code };
}
/* Skor PBF 0–100 (bobot di pengaturan): lead time, fill rate, kualitas (ED & penolakan & suhu), harga & termin, legalitas */
export async function supplierScores() {
  const cfg = await getSettings();
  const [sups, met, price, fill] = await Promise.all([
    q(`${SUP_SQL} WHERE s.is_active ORDER BY s.name`),
    q(`SELECT r.supplier_id, count(DISTINCT r.id)::int AS n_deliveries, avg(CASE WHEN r.on_time THEN 1.0 ELSE 0.0 END) FILTER (WHERE r.on_time IS NOT NULL)::float8 AS on_time_rate,
        avg(CASE WHEN r.tax_invoice THEN 1.0 ELSE 0.0 END)::float8 AS tax_invoice_rate,
        avg(((b.expiry - r.received_at::date) / 30.44)::float8)::float8 AS avg_shelf_months,
        (count(*) FILTER (WHERE l.disposition = 'QUARANTINE'))::float8 / NULLIF(count(l.id), 0) AS reject_rate,
        (count(*) FILTER (WHERE l.temp_c IS NOT NULL AND (l.temp_c < $1 OR l.temp_c > $2)))::float8 / NULLIF(count(*) FILTER (WHERE l.temp_c IS NOT NULL), 0) AS excursion_rate
      FROM inv.receipt r JOIN inv.receipt_line l ON l.receipt_id = r.id JOIN inv.batch b ON b.id = l.batch_id WHERE r.received_at > now() - interval '365 days' GROUP BY r.supplier_id`, [cfg.cold_range[0], cfg.cold_range[1]]),
    q(`WITH last AS (SELECT DISTINCT ON (l.item_id, r.supplier_id) l.item_id, r.supplier_id, (l.unit_price * (1 - l.discount_pct / 100))::float8 AS price FROM inv.receipt_line l JOIN inv.receipt r ON r.id = l.receipt_id
        WHERE l.unit_price > 0 ORDER BY l.item_id, r.supplier_id, r.received_at DESC), best AS (SELECT item_id, min(price) AS mp FROM last GROUP BY item_id)
      SELECT last.supplier_id, avg(best.mp / last.price)::float8 AS price_index FROM last JOIN best USING (item_id) GROUP BY last.supplier_id`),
    q(`SELECT po.supplier_id, (sum(LEAST(pl.qty_received, pl.qty)) / NULLIF(sum(pl.qty), 0))::float8 AS fill_rate FROM inv.po po JOIN inv.po_line pl ON pl.po_id = po.id WHERE po.status IN ('PARTIAL', 'CLOSED') GROUP BY po.supplier_id`),
  ]);
  const M = new Map(met.map(r => [r.supplier_id, r])), P = new Map(price.map(r => [r.supplier_id, r.price_index])), F = new Map(fill.map(r => [r.supplier_id, r.fill_rate]));
  const list = sups.map(s => {
    const m = M.get(s.id) || {};
    const sc = vendorScore({ on_time_rate: m.on_time_rate ?? null, fill_rate: F.get(s.id) ?? null, avg_shelf_months: m.avg_shelf_months ?? null, reject_rate: m.reject_rate ?? 0, excursion_rate: m.excursion_rate ?? 0,
      price_index: P.get(s.id) ?? null, pay_term_days: s.pay_term_days, license_valid: s.license_valid, cdob_valid: s.cdob_valid, tax_invoice_rate: m.tax_invoice_rate ?? null, n_deliveries: m.n_deliveries || 0 }, cfg);
    return { supplier_id: s.id, code: s.code, name: s.name, lead_days: s.lead_days, pay_term_days: s.pay_term_days, license_valid: s.license_valid, cdob_valid: s.cdob_valid, n_deliveries: m.n_deliveries || 0,
      on_time_rate: m.on_time_rate ?? null, fill_rate: F.get(s.id) ?? null, ...sc };
  });
  return rankVendors(list);
}
async function rankedFor(itemId, scores) {
  const hist = new Set((await q(`SELECT DISTINCT r.supplier_id FROM inv.receipt_line l JOIN inv.receipt r ON r.id = l.receipt_id WHERE l.item_id = $1`, [itemId])).map(r => r.supplier_id));
  const pool = hist.size ? scores.filter(s => hist.has(s.supplier_id)) : scores;
  return pool.length ? pool : scores;
}

/* ---------- ROP dinamis ---------- */
export async function reorderTable({ q: s = '', only = 'trigger' } = {}) {
  const cfg = await getSettings();
  const W = Math.round(cfg.window_days);
  const t = txt(s, 60);
  const [items, cons, hand, onOrder, leads, cost, openPr] = await Promise.all([
    q(`SELECT v.item_id, v.kind, v.code, v.name, v.unit, v.form, v.strength, COALESCE(a.ven, 'E') AS ven, COALESCE(a.pack_size, 1)::float8 AS pack_size FROM inv.v_item v LEFT JOIN inv.item_attr a ON a.item_id = v.item_id
      WHERE v.is_active AND ($1 = '' OR v.name ILIKE $2 OR v.code ILIKE $2)`, [t, `%${t}%`]),
    q(`SELECT i.drug_id AS item_id, (p.dispensed_at AT TIME ZONE 'Asia/Jakarta')::date::text AS d, sum(i.qty)::float8 AS qty FROM cws.prescription_item i JOIN cws.prescription p ON p.id = i.prescription_id
      WHERE p.status = 'dispensed' AND p.dispensed_at >= now() - make_interval(days => $1) AND NOT i.excluded AND i.drug_id IS NOT NULL GROUP BY 1, 2`, [W]),
    q(`SELECT b.item_id, sum(s.qty)::float8 AS qty FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id WHERE s.status = 'RELEASED' AND s.qty > 0 AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date GROUP BY b.item_id`),
    q(`SELECT l.item_id, sum(l.qty - l.qty_received)::float8 AS qty FROM inv.po_line l JOIN inv.po p ON p.id = l.po_id WHERE p.status IN ('APPROVED', 'SENT', 'PARTIAL') AND l.qty > l.qty_received GROUP BY l.item_id`),
    q(`SELECT l.item_id, (r.received_at::date - po.order_date)::float8 AS days FROM inv.receipt r JOIN inv.po po ON po.id = r.po_id JOIN inv.receipt_line l ON l.receipt_id = r.id WHERE r.received_at > now() - interval '365 days' GROUP BY l.item_id, r.id, r.received_at, po.order_date`),
    q(`SELECT DISTINCT ON (b.item_id) b.item_id, b.unit_cost::float8 AS cost FROM inv.batch b WHERE b.unit_cost > 0 ORDER BY b.item_id, b.created_at DESC`),
    q(`SELECT DISTINCT l.item_id FROM inv.pr_line l JOIN inv.pr p ON p.id = l.pr_id WHERE p.status IN ('DRAFT', 'APPROVED')`),
  ]);
  const days = []; const end = today();
  for (let i = W - 1; i >= 0; i--) days.push(new Date(end.getTime() - i * 86400000).toISOString().slice(0, 10));
  const byItem = new Map();
  // resep diserahkan + pemakaian BMHP (catatan pemakaian ruangan & BMHP yang ditagihkan lewat Kasir) — v0.107.0
  const extra = await extraConsumption(W).catch(() => ({ usage: [], charged: [] }));
  for (const [id, m] of mergeConsumption(cons, extra.usage, extra.charged)) byItem.set(id, m);
  const H = new Map(hand.map(r => [r.item_id, r.qty])), O = new Map(onOrder.map(r => [r.item_id, r.qty])), C = new Map(cost.map(r => [r.item_id, r.cost])), PR = new Set(openPr.map(r => r.item_id));
  const L = new Map();
  for (const r of leads) { if (!L.has(r.item_id)) L.set(r.item_id, []); L.get(r.item_id).push(r.days); }
  const series = new Map(items.map(it => { const m = byItem.get(it.item_id); return [it.item_id, days.map(d => m?.get(d) || 0)]; }));
  const abc = abcClassify(items.map(it => ({ id: it.item_id, value: (series.get(it.item_id).reduce((a, b) => a + b, 0) / W) * 365 * (C.get(it.item_id) || 0) })), cfg.abc_cuts);
  const rows = items.map(it => {
    const daily = series.get(it.item_id);
    const calc = reorderCalc({ daily, lead: (L.get(it.item_id) || []).slice(-8), ven: it.ven, abc: abc[it.item_id], onHand: H.get(it.item_id) || 0, onOrder: O.get(it.item_id) || 0, packSize: it.pack_size }, cfg);
    return { ...it, abc: abc[it.item_id], on_hand: H.get(it.item_id) || 0, on_order: O.get(it.item_id) || 0, unit_cost: C.get(it.item_id) ?? null, in_pr: PR.has(it.item_id), used: daily.reduce((a, b) => a + b, 0), ...calc };
  });
  const out = only === 'all' ? rows : only === 'used' ? rows.filter(r => r.used > 0) : rows.filter(r => r.trigger);
  return { rows: out.sort((a, b) => Number(b.trigger) - Number(a.trigger) || (a.days_cover ?? 1e9) - (b.days_cover ?? 1e9)).slice(0, 300), window_days: W, total_items: rows.length, triggered: rows.filter(r => r.trigger).length };
}

/* ---------- PR (permintaan pembelian) ---------- */
export async function listPr({ status = '' } = {}) {
  return q(`SELECT p.id, p.number, p.status, p.source, p.note, p.created_at, p.decided_at, p.decision_note, u.nama AS created_by_name, d.nama AS decided_by_name, p.created_by,
      (SELECT count(*)::int FROM inv.pr_line l WHERE l.pr_id = p.id) AS lines
    FROM inv.pr p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users d ON d.id = p.decided_by WHERE ($1 = '' OR p.status = $1) ORDER BY p.created_at DESC LIMIT 100`, [txt(status, 10)]);
}
export async function getPr(id) {
  const pr = await one(`SELECT p.*, u.nama AS created_by_name, d.nama AS decided_by_name FROM inv.pr p LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users d ON d.id = p.decided_by WHERE p.id = $1`, [uid(id, 'id', 'PR')]);
  if (!pr) throw bad('PR tidak ditemukan.', 'id', 404);
  const lines = await q(`SELECT l.id, l.item_id, l.qty::float8 AS qty, l.calc, l.supplier_id, sp.name AS supplier_name, i.code, i.name, i.unit, i.kind
    FROM inv.pr_line l JOIN inv.v_item i ON i.item_id = l.item_id LEFT JOIN inv.supplier sp ON sp.id = l.supplier_id WHERE l.pr_id = $1 ORDER BY l.seq, i.name`, [pr.id]);
  return { pr, lines };
}
export async function createPr(user, ip, b) {
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 300);
  if (!lines.length) throw bad('PR belum berisi item.', 'lines');
  const seen = new Set(); const qs = [];
  const id = newId(), number = (await one(`SELECT inv.next_no('PR') AS n`)).n;
  qs.push([`INSERT INTO inv.pr (id, number, status, source, note, created_by) VALUES ($1,$2,'DRAFT',$3,$4,$5)`, [id, number, b.source === 'ROP' ? 'ROP' : 'MANUAL', txt(b.note, 300), user.id]]);
  for (const [i, l] of lines.entries()) {
    const item = uid(l.item_id, 'item_id', 'Item'), qty = num(l.qty);
    if (seen.has(item)) throw bad('Item ganda dalam satu PR.', 'lines');
    seen.add(item);
    if (!(qty > 0)) throw bad('Jumlah tiap item harus > 0.', 'qty');
    qs.push([`INSERT INTO inv.pr_line (pr_id, item_id, qty, calc, supplier_id, seq) VALUES ($1,$2,$3,$4,$5,$6)`, [id, item, qty, l.calc ? JSON.stringify(l.calc) : null, isUuid(l.supplier_id) ? l.supplier_id : null, i]]);
  }
  qs.push(auditQ(user, ip, 'PR_CREATE', 'pr', id, null, { number, lines: lines.length, source: b.source === 'ROP' ? 'ROP' : 'MANUAL' }, b.note || ''));
  await tx(qs);
  return { id, number };
}
/* PR otomatis dari titik pesan ulang: dihitung di server (bukan dari kiriman klien) dan melewatkan item yang sudah ada di PR terbuka */
export async function createPrFromRop(user, ip) {
  const [rop, scores] = await Promise.all([reorderTable({ only: 'trigger' }), supplierScores()]);
  const todo = rop.rows.filter(r => r.suggest > 0 && !r.in_pr);
  if (!todo.length) throw bad(rop.rows.length ? 'Semua item di bawah ROP sudah ada di PR yang belum selesai.' : 'Tidak ada item di bawah titik pesan ulang (ROP) saat ini.', 'lines', 409);
  const lines = [];
  for (const r of todo) {
    const rk = await rankedFor(r.item_id, scores);
    lines.push({ item_id: r.item_id, qty: r.suggest, supplier_id: rk[0]?.supplier_id || null, calc: { d_avg: r.d_avg, sigma_d: r.sigma_d, lt_avg: r.lt_avg, service: r.service, z: r.z, safety: r.safety, rop: r.rop, on_hand: r.on_hand, on_order: r.on_order, ven: r.ven, abc: r.abc } });
  }
  return createPr(user, ip, { source: 'ROP', note: `Otomatis dari ROP — ${lines.length} item`, lines });
}
export async function prSetSupplier(user, ip, b) {
  const l = await one(`SELECT l.id, l.pr_id, p.status FROM inv.pr_line l JOIN inv.pr p ON p.id = l.pr_id WHERE l.id = $1`, [uid(b.line_id, 'line_id', 'Baris PR')]);
  if (!l) throw bad('Baris PR tidak ditemukan.', 'line_id', 404);
  if (!['DRAFT', 'APPROVED'].includes(l.status)) throw bad('PR sudah selesai diproses.', 'line_id', 409);
  const sup = b.supplier_id ? await one('SELECT id FROM inv.supplier WHERE id = $1 AND is_active', [uid(b.supplier_id, 'supplier_id', 'Pemasok')]) : null;
  if (b.supplier_id && !sup) throw bad('Pemasok tidak ditemukan/nonaktif.', 'supplier_id', 404);
  const qty = b.qty == null ? null : num(b.qty);
  if (qty != null && !(qty > 0)) throw bad('Jumlah harus > 0.', 'qty');
  await tx([[`UPDATE inv.pr_line SET supplier_id = $2, qty = COALESCE($3, qty) WHERE id = $1`, [l.id, sup?.id || null, qty]], auditQ(user, ip, 'PR_LINE', 'pr', l.pr_id, null, { line: l.id, supplier: sup?.id || null, qty })]);
  return { ok: true };
}
/* Bagi pesanan ke beberapa pemasok (split order) saat kapasitas pemasok utama terbatas — blueprint 1.5 */
export async function prSplit(user, ip, b) {
  const l = await one(`SELECT l.*, p.status FROM inv.pr_line l JOIN inv.pr p ON p.id = l.pr_id WHERE l.id = $1`, [uid(b.line_id, 'line_id', 'Baris PR')]);
  if (!l) throw bad('Baris PR tidak ditemukan.', 'line_id', 404);
  if (!['DRAFT', 'APPROVED'].includes(l.status)) throw bad('PR sudah selesai diproses.', 'line_id', 409);
  const scores = await supplierScores();
  const rk = (await rankedFor(l.item_id, scores)).filter(s => s.license_valid !== false);
  const cap = {};
  for (const c of Array.isArray(b.capacity) ? b.capacity : []) if (isUuid(c.supplier_id) && num(c.qty) >= 0) cap[c.supplier_id] = num(c.qty);
  const plan = splitOrder(Number(l.qty), rk.length ? rk : scores, cap);
  if (plan.lines.length < 2 && !plan.unmet) throw bad('Satu pemasok sudah mencukupi — tidak perlu dibagi.', 'capacity', 409);
  const qs = [[`DELETE FROM inv.pr_line WHERE id = $1`, [l.id]], ...plan.lines.map((p, i) => [`INSERT INTO inv.pr_line (pr_id, item_id, qty, calc, supplier_id, seq) VALUES ($1,$2,$3,$4,$5,$6)`, [l.pr_id, l.item_id, p.qty, l.calc ? JSON.stringify(l.calc) : null, p.supplier_id, l.seq + i]]),
    ...(plan.unmet > 0 ? [[`INSERT INTO inv.pr_line (pr_id, item_id, qty, calc, supplier_id, seq) VALUES ($1,$2,$3,$4,NULL,$5)`, [l.pr_id, l.item_id, plan.unmet, l.calc ? JSON.stringify(l.calc) : null, l.seq + plan.lines.length]]] : []),
    auditQ(user, ip, 'PR_SPLIT', 'pr', l.pr_id, { qty: Number(l.qty) }, { parts: plan.lines, unmet: plan.unmet })];
  await tx(qs);
  return { ok: true, parts: plan.lines.length, unmet: plan.unmet };
}
const sod = (user, creatorId, what) => { if (!user.group_is_system && creatorId != null && Number(creatorId) === Number(user.id)) throw bad(`Pemisahan tugas: ${what} tidak boleh disetujui oleh pembuatnya sendiri.`, 'id', 403, 'INV-SOD'); };
export async function decidePr(user, ip, b) {
  const pr = await one('SELECT * FROM inv.pr WHERE id = $1', [uid(b.id, 'id', 'PR')]);
  if (!pr) throw bad('PR tidak ditemukan.', 'id', 404);
  if (pr.status !== 'DRAFT') throw bad(`PR berstatus ${pr.status} — hanya PR draf yang dapat diputuskan.`, 'id', 409);
  const approve = b.decision === 'APPROVE';
  if (!approve && txt(b.note, 300).length < 5) throw bad('Alasan penolakan wajib diisi.', 'note');
  sod(user, pr.created_by, 'PR');
  await tx([[`UPDATE inv.pr SET status = $2, decided_by = $3, decided_at = now(), decision_note = $4 WHERE id = $1 AND status = 'DRAFT'`, [pr.id, approve ? 'APPROVED' : 'REJECTED', user.id, txt(b.note, 300)]],
    auditQ(user, ip, approve ? 'PR_APPROVE' : 'PR_REJECT', 'pr', pr.id, { status: 'DRAFT' }, { status: approve ? 'APPROVED' : 'REJECTED' }, b.note || '')]);
  return { ok: true };
}
async function lastPrice(itemId, supplierId) {
  const r = await one(`SELECT l.unit_price::float8 AS price, l.discount_pct::float8 AS disc FROM inv.receipt_line l JOIN inv.receipt r ON r.id = l.receipt_id WHERE l.item_id = $1 AND ($2::uuid IS NULL OR r.supplier_id = $2::uuid) AND l.unit_price > 0 ORDER BY r.received_at DESC LIMIT 1`, [itemId, supplierId]);
  return r || { price: 0, disc: 0 };
}
export async function convertPr(user, ip, id) {
  const { pr, lines } = await getPr(id);
  if (pr.status !== 'APPROVED') throw bad('Hanya PR yang disetujui yang dapat dijadikan PO.', 'id', 409);
  const miss = lines.filter(l => !l.supplier_id);
  if (miss.length) throw bad(`Tentukan pemasok untuk: ${miss.slice(0, 5).map(l => l.name).join(', ')}${miss.length > 5 ? ', …' : ''}.`, 'supplier_id', 409);
  const bySup = new Map();
  for (const l of lines) { if (!bySup.has(l.supplier_id)) bySup.set(l.supplier_id, []); bySup.get(l.supplier_id).push(l); }
  const sups = new Map((await q('SELECT id, name, lead_days, is_active FROM inv.supplier WHERE id = ANY($1::uuid[])', [[...bySup.keys()]])).map(s => [s.id, s]));
  const qs = []; const made = [];
  for (const [sid, ls] of bySup) {
    const sp = sups.get(sid);
    if (!sp?.is_active) throw bad(`Pemasok ${sp?.name || sid} tidak aktif.`, 'supplier_id', 409);
    const poId = newId(), number = (await one(`SELECT inv.next_no('PO') AS n`)).n;
    const promised = new Date(today().getTime() + (sp.lead_days || 7) * 86400000).toISOString().slice(0, 10);
    qs.push([`INSERT INTO inv.po (id, number, supplier_id, status, order_date, promised_date, note, pr_id, created_by) VALUES ($1,$2,$3,'DRAFT',$4,$5,$6,$7,$8)`, [poId, number, sid, stamp(), promised, `Dari ${pr.number}`, pr.id, user.id]]);
    for (const [i, l] of ls.entries()) { const lp = await lastPrice(l.item_id, sid); qs.push([`INSERT INTO inv.po_line (po_id, item_id, qty, unit_price, discount_pct, seq) VALUES ($1,$2,$3,$4,$5,$6)`, [poId, l.item_id, l.qty, lp.price, lp.disc || 0, i]]); }
    made.push({ id: poId, number, supplier: sp.name, lines: ls.length });
  }
  qs.push([`UPDATE inv.pr SET status = 'CONVERTED' WHERE id = $1`, [pr.id]], auditQ(user, ip, 'PR_CONVERT', 'pr', pr.id, { status: 'APPROVED' }, { po: made.map(m => m.number) }));
  await tx(qs);
  return { ok: true, po: made };
}

/* ---------- PO ---------- */
export async function listPo({ status = '', supplier = '', open = false } = {}) {
  return q(`SELECT p.id, p.number, p.status, p.order_date::text AS order_date, p.promised_date::text AS promised_date, p.note, sp.id AS supplier_id, sp.name AS supplier_name, p.created_by, p.created_at, pr.number AS pr_number,
      (SELECT count(*)::int FROM inv.po_line l WHERE l.po_id = p.id) AS lines, (SELECT COALESCE(sum(l.qty * l.unit_price * (1 - l.discount_pct / 100)), 0)::float8 FROM inv.po_line l WHERE l.po_id = p.id) AS total,
      (SELECT COALESCE(sum(LEAST(l.qty_received, l.qty)) / NULLIF(sum(l.qty), 0), 0)::float8 FROM inv.po_line l WHERE l.po_id = p.id) AS received_pct
    FROM inv.po p JOIN inv.supplier sp ON sp.id = p.supplier_id LEFT JOIN inv.pr pr ON pr.id = p.pr_id WHERE ($1 = '' OR p.status = $1) AND ($2 = '' OR p.supplier_id::text = $2) AND (NOT $3 OR p.status IN ('APPROVED', 'SENT', 'PARTIAL'))
    ORDER BY p.created_at DESC LIMIT 150`, [txt(status, 10), isUuid(supplier) ? supplier : '', !!open]);
}
export async function getPo(id) {
  const po = await one(`SELECT p.*, p.order_date::text AS order_date, p.promised_date::text AS promised_date, sp.name AS supplier_name, sp.lead_days, u.nama AS created_by_name, a.nama AS approved_by_name FROM inv.po p JOIN inv.supplier sp ON sp.id = p.supplier_id
    LEFT JOIN users u ON u.id = p.created_by LEFT JOIN users a ON a.id = p.approved_by WHERE p.id = $1`, [uid(id, 'id', 'PO')]);
  if (!po) throw bad('PO tidak ditemukan.', 'id', 404);
  const lines = await q(`SELECT l.id, l.item_id, l.qty::float8 AS qty, l.unit_price::float8 AS unit_price, l.discount_pct::float8 AS discount_pct, l.qty_received::float8 AS qty_received, i.code, i.name, i.unit, i.form, i.strength, i.kind,
      COALESCE(a.cold_chain, false) AS cold_chain FROM inv.po_line l JOIN inv.v_item i ON i.item_id = l.item_id LEFT JOIN inv.item_attr a ON a.item_id = l.item_id WHERE l.po_id = $1 ORDER BY l.seq`, [po.id]);
  // Pembanding harga e-Katalog (informasi saja; gagal tidak boleh menghalangi PO)
  let ekat = null;
  try { const { ekatForItems } = await import('./inv-ekat'); ekat = await ekatForItems(lines.map(l => ({ item_id: l.item_id, unit_price: l.unit_price * (1 - l.discount_pct / 100) }))); } catch { ekat = null; }
  return { po, lines: lines.map(l => ({ ...l, ekat: ekat?.get(l.item_id) || null })) };
}
export async function savePo(user, ip, b) {
  const sup = await one('SELECT id, lead_days, is_active, name FROM inv.supplier WHERE id = $1', [uid(b.supplier_id, 'supplier_id', 'Pemasok')]);
  if (!sup || !sup.is_active) throw bad('Pemasok tidak ditemukan/nonaktif.', 'supplier_id', 404);
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 300);
  if (!lines.length) throw bad('PO belum berisi item.', 'lines');
  const cur = b.id ? await one('SELECT * FROM inv.po WHERE id = $1', [uid(b.id)]) : null;
  if (b.id && !cur) throw bad('PO tidak ditemukan.', 'id', 404);
  if (cur && cur.status !== 'DRAFT') throw bad('Hanya PO draf yang dapat diubah.', 'id', 409);
  const id = cur?.id || newId(), number = cur?.number || (await one(`SELECT inv.next_no('PO') AS n`)).n;
  const promised = ymd(b.promised_date) || new Date(today().getTime() + (sup.lead_days || 7) * 86400000).toISOString().slice(0, 10);
  const qs = [cur ? [`UPDATE inv.po SET supplier_id = $2, promised_date = $3, note = $4 WHERE id = $1`, [id, sup.id, promised, txt(b.note, 300)]]
    : [`INSERT INTO inv.po (id, number, supplier_id, status, order_date, promised_date, note, created_by) VALUES ($1,$2,$3,'DRAFT',$4,$5,$6,$7)`, [id, number, sup.id, stamp(), promised, txt(b.note, 300), user.id]]];
  if (cur) qs.push([`DELETE FROM inv.po_line WHERE po_id = $1`, [id]]);
  const seen = new Set();
  for (const [i, l] of lines.entries()) {
    const item = uid(l.item_id, 'item_id', 'Item'), qty = num(l.qty), price = num(l.unit_price ?? 0), disc = num(l.discount_pct ?? 0);
    if (seen.has(item)) throw bad('Item ganda dalam satu PO.', 'lines');
    seen.add(item);
    if (!(qty > 0)) throw bad('Jumlah tiap item harus > 0.', 'qty');
    if (!(price >= 0)) throw bad('Harga beli harus ≥ 0.', 'unit_price');
    if (!(disc >= 0 && disc <= 100)) throw bad('Diskon 0–100%.', 'discount_pct');
    qs.push([`INSERT INTO inv.po_line (po_id, item_id, qty, unit_price, discount_pct, seq) VALUES ($1,$2,$3,$4,$5,$6)`, [id, item, qty, price, disc, i]]);
  }
  qs.push(auditQ(user, ip, cur ? 'PO_EDIT' : 'PO_CREATE', 'po', id, null, { number, supplier: sup.name, lines: lines.length }));
  await tx(qs);
  return { id, number };
}
export async function poAction(user, ip, b, can) {
  const po = await one('SELECT * FROM inv.po WHERE id = $1', [uid(b.id, 'id', 'PO')]);
  if (!po) throw bad('PO tidak ditemukan.', 'id', 404);
  const act = b.act, note = txt(b.note, 300);
  const set = (status, extra = '', params = []) => [`UPDATE inv.po SET status = $2${extra} WHERE id = $1`, [po.id, status, ...params]];
  let qs;
  if (act === 'approve') {
    if (!can(MENU.approve, 'write')) throw bad('Persetujuan PO memerlukan hak Kepala Instalasi Farmasi.', 'id', 403);
    if (po.status !== 'DRAFT') throw bad('Hanya PO draf yang dapat disetujui.', 'id', 409);
    if (!(await one('SELECT 1 AS x FROM inv.po_line WHERE po_id = $1 AND unit_price > 0 LIMIT 1', [po.id]))) throw bad('Isi harga beli minimal satu item sebelum PO disetujui.', 'unit_price', 409);
    sod(user, po.created_by, 'PO');
    qs = [set('APPROVED', ', approved_by = $3, approved_at = now()', [user.id])];
  } else if (act === 'send') {
    if (po.status !== 'APPROVED') throw bad('PO harus disetujui sebelum dikirim ke pemasok.', 'id', 409);
    qs = [set('SENT', ', sent_at = now()')];
  } else if (act === 'cancel') {
    if (!['DRAFT', 'APPROVED', 'SENT'].includes(po.status)) throw bad('PO tidak dapat dibatalkan pada status ini.', 'id', 409);
    if (note.length < 5) throw bad('Alasan pembatalan wajib diisi.', 'note');
    qs = [set('CANCELLED', ', cancel_reason = $3', [note])];
  } else if (act === 'close') {
    if (!['PARTIAL', 'SENT', 'APPROVED'].includes(po.status)) throw bad('PO tidak dapat ditutup pada status ini.', 'id', 409);
    if (note.length < 5) throw bad('Alasan penutupan (sisa tidak dikirim) wajib diisi.', 'note');
    qs = [set('CLOSED', ', closed_at = now(), cancel_reason = $3', [note])];
  } else throw bad('Aksi PO tidak dikenal.', 'act');
  await tx([...qs, auditQ(user, ip, `PO_${act.toUpperCase()}`, 'po', po.id, { status: po.status }, null, note)]);
  return { ok: true };
}

/* ---------- Penerimaan barang (three-way matching, karantina) ---------- */
export async function receiptList({ limit = 40 } = {}) {
  return q(`SELECT r.id, r.number, r.invoice_no, r.invoice_date::text AS invoice_date, r.match_status, r.variance_note, r.received_at, r.on_time, sp.name AS supplier_name, po.number AS po_number, l.code AS loc_code, u.nama AS received_by_name,
      (SELECT count(*)::int FROM inv.receipt_line x WHERE x.receipt_id = r.id) AS lines, (SELECT count(*)::int FROM inv.receipt_line x WHERE x.receipt_id = r.id AND x.disposition = 'QUARANTINE') AS quarantined
    FROM inv.receipt r JOIN inv.supplier sp ON sp.id = r.supplier_id JOIN inv.location l ON l.id = r.location_id LEFT JOIN inv.po po ON po.id = r.po_id LEFT JOIN users u ON u.id = r.received_by ORDER BY r.received_at DESC LIMIT $1`, [Math.min(100, Math.max(1, Number(limit) || 40))]);
}
export async function receiptDetail(id) {
  const r = await one(`SELECT r.*, sp.name AS supplier_name, po.number AS po_number, l.code AS loc_code FROM inv.receipt r JOIN inv.supplier sp ON sp.id = r.supplier_id JOIN inv.location l ON l.id = r.location_id LEFT JOIN inv.po po ON po.id = r.po_id WHERE r.id = $1`, [uid(id, 'id', 'Penerimaan')]);
  if (!r) throw bad('Penerimaan tidak ditemukan.', 'id', 404);
  const lines = await q(`SELECT x.id, x.qty::float8 AS qty, x.qty_invoice::float8 AS qty_invoice, x.unit_price::float8 AS unit_price, x.discount_pct::float8 AS discount_pct, x.temp_c::float8 AS temp_c, x.pack_ok, x.disposition, x.reason, x.bin,
      b.batch_no, b.expiry::text AS expiry, i.code, i.name, i.unit FROM inv.receipt_line x JOIN inv.batch b ON b.id = x.batch_id JOIN inv.v_item i ON i.item_id = x.item_id WHERE x.receipt_id = $1 ORDER BY i.name`, [r.id]);
  return { receipt: r, lines };
}
export async function receive(user, ip, b) {
  const cfg = await getSettings();
  const loc = await assertLoc(user, b.location_id, { kinds: ['GUDANG', 'DEPO'], label: 'Lokasi penerimaan' });
  const sup = await one(`SELECT id, name, is_active, (license_exp IS NOT NULL AND license_exp >= (now() AT TIME ZONE 'Asia/Jakarta')::date) AS license_valid, (cdob_exp IS NOT NULL AND cdob_exp >= (now() AT TIME ZONE 'Asia/Jakarta')::date) AS cdob_valid FROM inv.supplier WHERE id = $1`, [uid(b.supplier_id, 'supplier_id', 'Pemasok')]);
  if (!sup || !sup.is_active) throw bad('Pemasok tidak ditemukan/nonaktif.', 'supplier_id', 404);
  const invoiceNo = txt(b.invoice_no, 60);
  if (!invoiceNo) throw bad('Nomor faktur pemasok wajib diisi.', 'invoice_no');
  if (await one('SELECT 1 AS x FROM inv.receipt WHERE supplier_id = $1 AND lower(invoice_no) = lower($2)', [sup.id, invoiceNo])) throw bad('Faktur ini sudah pernah diterima (nomor faktur ganda untuk pemasok yang sama).', 'invoice_no', 409, 'INV-DUP');
  let po = null, poLines = new Map();
  if (b.po_id) {
    po = await one('SELECT *, promised_date::text AS promised_text FROM inv.po WHERE id = $1', [uid(b.po_id, 'po_id', 'PO')]);
    if (!po) throw bad('PO tidak ditemukan.', 'po_id', 404);
    if (po.supplier_id !== sup.id) throw bad('Pemasok pada faktur berbeda dengan pemasok PO.', 'supplier_id', 409);
    if (!['APPROVED', 'SENT', 'PARTIAL'].includes(po.status)) throw bad(`PO berstatus ${po.status} — tidak dapat menerima barang.`, 'po_id', 409);
    poLines = new Map((await q('SELECT id, item_id, qty::float8 AS qty, qty_received::float8 AS qty_received, unit_price::float8 AS unit_price, discount_pct::float8 AS discount_pct FROM inv.po_line WHERE po_id = $1', [po.id])).map(l => [l.id, l]));
  } else if (txt(b.no_po_reason, 200).length < 5) throw bad('Penerimaan tanpa PO wajib disertai alasan (mis. pembelian cito/darurat).', 'no_po_reason');
  const raw = (Array.isArray(b.lines) ? b.lines : []).slice(0, 200);
  if (!raw.length) throw bad('Belum ada baris barang yang diterima.', 'lines');
  const ids = raw.map(l => (isUuid(l.po_line_id) && poLines.get(l.po_line_id)?.item_id) || l.item_id).filter(isUuid); // item dari baris PO (bukan hanya dari klien) agar atribut rantai dingin/ED minimal selalu terbaca
  const attrs = new Map((await q(`SELECT item_id, cold_chain, shelf_min_months FROM inv.item_attr WHERE item_id = ANY($1::uuid[])`, [ids])).map(a => [a.item_id, a]));
  const known = new Set((await q(`SELECT item_id FROM inv.v_item WHERE item_id = ANY($1::uuid[])`, [[...ids, ...[...poLines.values()].map(l => l.item_id)]])).map(r => r.item_id));
  const problems = [], prepared = [];
  for (const [i, l] of raw.entries()) {
    const pl = isUuid(l.po_line_id) ? poLines.get(l.po_line_id) : null;
    if (l.po_line_id && !pl) { problems.push({ index: i, errors: [{ field: 'po_line_id', msg: 'Baris PO tidak termasuk PO ini.' }] }); continue; }
    const item = pl?.item_id || (isUuid(l.item_id) ? l.item_id : null);
    if (!item || !known.has(item)) { problems.push({ index: i, errors: [{ field: 'item_id', msg: 'Item tidak dikenal.' }] }); continue; }
    const line = { batch_no: txt(l.batch_no, 60), expiry: ymd(l.expiry), mfg_date: ymd(l.mfg_date), qty: num(l.qty), qty_invoice: l.qty_invoice === '' || l.qty_invoice == null ? num(l.qty) : num(l.qty_invoice), unit_price: num(l.unit_price ?? pl?.unit_price ?? 0),
      discount_pct: num(l.discount_pct ?? pl?.discount_pct ?? 0), temp_c: l.temp_c === '' || l.temp_c == null ? null : num(l.temp_c), pack_ok: l.pack_ok !== false, bin: txt(l.bin, 30).toUpperCase() };
    const match = threeWayMatch(line, pl, cfg);
    const ev = evaluateReceiptLine({ ...line, match }, attrs.get(item) || {}, cfg);
    if (!(line.unit_price >= 0) || !(line.discount_pct >= 0 && line.discount_pct <= 100)) ev.errors.push({ field: 'unit_price', msg: 'Harga/diskon tidak valid.' });
    if (Number.isNaN(line.temp_c)) ev.errors.push({ field: 'temp_c', msg: 'Suhu tidak valid.' });
    if (ev.errors.length) problems.push({ index: i, errors: ev.errors });
    prepared.push({ ...line, item, pl, match, ev });
  }
  if (problems.length) throw new WlError('Periksa isian penerimaan — ada baris yang belum lengkap.', 400, { code: 'INV-RECV', lines: problems });
  const subtotal = b.invoice_subtotal === '' || b.invoice_subtotal == null ? null : num(b.invoice_subtotal);
  const calc = round2(prepared.reduce((n, l) => n + lineTotal(l), 0));
  const headVar = [];
  if (subtotal != null && Math.abs(subtotal - calc) > cfg.total_tol) headVar.push(`Total faktur ${fmtRp(subtotal)} ≠ hitung baris ${fmtRp(calc)}`);
  if (!sup.license_valid) headVar.push('Izin PBF pemasok kedaluwarsa / belum diisi');
  if (!sup.cdob_valid) headVar.push('Sertifikat CDOB pemasok kedaluwarsa / belum diisi');
  const lineVar = prepared.flatMap(l => l.ev.reasons);
  const matchStatus = headVar.length || prepared.some(l => l.match.status === 'VARIANCE') ? 'VARIANCE' : 'MATCH';
  const id = newId(), number = (await one(`SELECT inv.next_no('GR') AS n`)).n;
  const nowD = stamp();
  const onTime = po?.promised_text ? nowD <= po.promised_text : null;
  const qs = [[`INSERT INTO inv.receipt (id, number, po_id, supplier_id, location_id, invoice_no, invoice_date, delivery_note, invoice_subtotal, tax_invoice, no_po_reason, variance_note, match_status, promised_date, on_time, received_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`, [id, number, po?.id || null, sup.id, loc.id, invoiceNo, ymd(b.invoice_date), txt(b.delivery_note, 60), subtotal, b.tax_invoice !== false, txt(b.no_po_reason, 200),
    txt([...headVar, ...lineVar].slice(0, 6).join('; '), 300), matchStatus, po?.promised_text || null, onTime, user.id]]];
  for (const l of prepared) {
    qs.push([`SELECT inv.receive_line($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, l.pl?.id || null, l.item, loc.id, sup.id, l.batch_no, l.expiry, l.mfg_date, l.qty, l.qty_invoice, l.unit_price, l.discount_pct, l.temp_c, l.pack_ok, l.ev.disposition, txt(l.ev.reasons.join('; '), 500), l.bin, user.id]]);
  }
  if (po) qs.push([`UPDATE inv.po SET status = CASE WHEN NOT EXISTS (SELECT 1 FROM inv.po_line WHERE po_id = $1 AND qty_received < qty) THEN 'CLOSED' ELSE 'PARTIAL' END,
      closed_at = CASE WHEN NOT EXISTS (SELECT 1 FROM inv.po_line WHERE po_id = $1 AND qty_received < qty) THEN now() ELSE closed_at END WHERE id = $1`, [po.id]]);
  const quarantined = prepared.filter(l => l.ev.disposition === 'QUARANTINE').length;
  qs.push(auditQ(user, ip, 'RECEIPT', 'receipt', id, null, { number, supplier: sup.name, po: po?.number || null, lines: prepared.length, quarantined, match: matchStatus }, b.no_po_reason || ''));
  await tx(qs);
  return { ok: true, id, number, released: prepared.length - quarantined, quarantined, match_status: matchStatus, variances: [...headVar, ...lineVar] };
}
export async function quarantineList() {
  return q(`SELECT s.location_id, l.code AS loc_code, s.batch_id, s.qty::float8 AS qty, s.hold_reason, s.bin, s.updated_at, b.batch_no, b.expiry::text AS expiry, b.unit_cost::float8 AS unit_cost, i.item_id, i.code, i.name, i.unit, sp.name AS supplier,
      (SELECT r.number FROM inv.receipt_line x JOIN inv.receipt r ON r.id = x.receipt_id WHERE x.batch_id = s.batch_id AND r.location_id = s.location_id ORDER BY r.received_at DESC LIMIT 1) AS receipt_no
    FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.v_item i ON i.item_id = b.item_id JOIN inv.location l ON l.id = s.location_id LEFT JOIN inv.supplier sp ON sp.id = b.supplier_id
    WHERE s.status = 'QUARANTINE' AND s.qty > 0 ORDER BY s.updated_at`);
}
export async function quarantineDecide(user, ip, b) {
  const loc = await assertLoc(user, b.location_id);
  const batch = uid(b.batch_id, 'batch_id', 'Batch');
  const st = await one(`SELECT s.qty::float8 AS qty, s.hold_reason, bt.batch_no, bt.item_id, i.name FROM inv.stock s JOIN inv.batch bt ON bt.id = s.batch_id JOIN inv.v_item i ON i.item_id = bt.item_id WHERE s.location_id = $1 AND s.batch_id = $2 AND s.status = 'QUARANTINE' AND s.qty > 0`, [loc.id, batch]);
  if (!st) throw bad('Stok karantina tidak ditemukan.', 'batch_id', 404);
  const qty = b.qty == null || b.qty === '' ? st.qty : num(b.qty);
  if (!(qty > 0 && qty <= st.qty)) throw bad(`Jumlah harus 0–${st.qty}.`, 'qty');
  const note = txt(b.note, 300);
  if (note.length < 5) throw bad('Catatan keputusan wajib diisi (minimal 5 karakter).', 'note');
  if (!['RELEASE', 'REJECT'].includes(b.decision)) throw bad('Keputusan tidak dikenal.', 'decision');
  if (!user.group_is_system && (await one(`SELECT 1 AS x FROM inv.receipt_line x JOIN inv.receipt r ON r.id = x.receipt_id WHERE x.batch_id = $1 AND r.location_id = $2 AND r.received_by = $3 LIMIT 1`, [batch, loc.id, user.id]))) {
    throw bad('Pemisahan tugas: pelepasan/penolakan karantina tidak boleh dilakukan oleh petugas yang menerima barang tersebut.', 'batch_id', 403, 'INV-SOD');
  }
  const to = b.decision === 'RELEASE' ? 'RELEASED' : 'REJECTED';
  await tx([[`SELECT inv.set_status($1,$2,'QUARANTINE',$3,$4,'QUARANTINE','',$5,$6)`, [loc.id, batch, to, qty, user.id, note]],
    auditQ(user, ip, b.decision === 'RELEASE' ? 'QUARANTINE_RELEASE' : 'QUARANTINE_REJECT', 'stock', `${loc.code}:${st.batch_no}`, { status: 'QUARANTINE', qty }, { status: to, qty }, `${st.name}: ${note}`)]);
  return { ok: true };
}
export { applyQ, edTier, monthsLeft };
