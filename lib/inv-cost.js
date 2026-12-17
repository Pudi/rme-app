import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { getSettings, auditQ, bad, txt, num, uid, isUuid, assertLoc } from './inv';
import { rxCost, aggregate, groupLabel, mergeAbc, ACTIVITIES } from './inv-cost-calc';

/* Unit cost ABC & umpan konsumsi BMHP (v0.107.0). Rumus & asumsi: lib/inv-cost-calc.js. Sumber HPP: batch yang benar-benar dipotong (inv.ledger DISPENSE),
   cadangan = HNA batch terbaru; harga jual = bil.item_price (Master Tarif). Tidak ada data yang disalin. */
export async function unitCostReport({ days = 30 } = {}) {
  const cfg = await getSettings();
  const D = Math.min(365, Math.max(7, Math.round(Number(days) || 30)));
  const rxs = await q(`SELECT p.id, p.number, e.encounter_class AS klass, (p.chemo_session_id IS NOT NULL) AS chemo, p.depo_id FROM cws.prescription p JOIN reg.encounter e ON e.encounter_id = p.encounter_id
    WHERE p.status = 'dispensed' AND p.dispensed_at >= now() - make_interval(days => $1) ORDER BY p.dispensed_at DESC LIMIT 5000`, [D]);
  if (!rxs.length) return { days: D, n: 0, groups: [], total: null, abc: mergeAbc(cfg.abc_cost), activities: ACTIVITIES, limited: false };
  const ids = rxs.map(r => r.id);
  const [items, real, last, prices] = await Promise.all([
    q(`SELECT i.id, i.prescription_id, i.drug_id, i.qty::float8 AS qty, (i.racik_no IS NOT NULL) AS racik, d.code FROM cws.prescription_item i LEFT JOIN cws.drug d ON d.id = i.drug_id
      WHERE i.prescription_id = ANY($1::uuid[]) AND NOT i.excluded`, [ids]),
    q(`SELECT g.ref_id, sum(-g.delta * b.unit_cost)::float8 AS cost FROM inv.ledger g JOIN inv.batch b ON b.id = g.batch_id WHERE g.kind = 'DISPENSE' AND g.ref_type = 'RXITEM' AND g.at >= now() - make_interval(days => $1) GROUP BY 1`, [D]),
    q(`SELECT DISTINCT ON (item_id) item_id, unit_cost::float8 AS cost FROM inv.batch WHERE unit_cost > 0 ORDER BY item_id, created_at DESC`),
    q(`SELECT DISTINCT ON (item_code) item_code, price::float8 AS price FROM bil.item_price WHERE kind = 'OBAT' AND is_active AND effective_from <= current_date ORDER BY item_code, effective_from DESC`).catch(() => []),
  ]);
  const R = new Map(real.map(r => [r.ref_id, r.cost])), L = new Map(last.map(r => [r.item_id, r.cost])), P = new Map(prices.map(r => [r.item_code, r.price]));
  const byRx = new Map();
  for (const it of items) {
    const cost = R.has(it.id) ? R.get(it.id) : L.has(it.drug_id) ? L.get(it.drug_id) * it.qty : null;
    (byRx.get(it.prescription_id) || byRx.set(it.prescription_id, []).get(it.prescription_id)).push({ qty: it.qty, racik: it.racik, cost, price: it.code && P.has(it.code) ? P.get(it.code) : null, real: R.has(it.id) });
  }
  const rows = [];
  for (const rx of rxs) {
    const its = byRx.get(rx.id) || [];
    if (!its.length || rx.chemo) continue; // sitostatika punya alur racik aseptik sendiri (biaya tidak mengikuti menit standar ini)
    rows.push({ group: groupLabel(rx.klass, its.some(i => i.racik)), klass: rx.klass, ...rxCost(its, cfg.abc_cost), real: its.every(i => i.real) });
  }
  const groups = aggregate(rows);
  const all = aggregate(rows, () => 'Semua')[0] || null;
  return { days: D, n: rows.length, groups, total: all, real_share: rows.length ? Math.round(rows.filter(r => r.real).length / rows.length * 100) : null, abc: mergeAbc(cfg.abc_cost), activities: ACTIVITIES, limited: rxs.length >= 5000 };
}

/* ---------- Pemakaian BMHP / obat di ruangan (umpan konsumsi ROP) ---------- */
export async function recordUsage(user, ip, b) {
  const cfg = await getSettings();
  const loc = await assertLoc(user, b.location_id, { label: 'Lokasi stok' });
  const itemId = uid(b.item_id, 'item_id', 'Item');
  const item = await one('SELECT item_id, kind, code, name, unit FROM inv.v_item WHERE item_id = $1', [itemId]);
  if (!item) throw bad('Item tidak ditemukan.', 'item_id', 404);
  const qty = num(b.qty);
  if (!(qty > 0 && qty <= 100000)) throw bad('Jumlah harus lebih dari 0.', 'qty');
  const unitName = txt(b.unit_name, 80);
  if (!unitName) throw bad('Isi unit/ruangan yang memakai (mis. IBS, ICU, Bangsal Melati).', 'unit_name');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(String(b.day || '')) ? String(b.day) : null;
  if (day && day > new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' })) throw bad('Tanggal pemakaian tidak boleh di masa depan.', 'day');
  const id = randomUUID();
  const take = cfg.mode !== 'off';
  const qs = [[`INSERT INTO inv.usage (id, location_id, item_id, qty, day, unit_name, encounter_id, ref, note, actor_id, stock_taken) VALUES ($1,$2,$3,$4,COALESCE($5::date, (now() AT TIME ZONE 'Asia/Jakarta')::date),$6,$7,$8,$9,$10,$11)`,
    [id, loc.id, itemId, qty, day, unitName, isUuid(b.encounter_id) ? b.encounter_id : null, txt(b.ref, 60), txt(b.note, 300), user.id, take]]];
  if (take) qs.push([`SELECT inv.take_fefo($1,$2,$3,'USE','USAGE',$4,$5,$6)`, [loc.id, itemId, qty, id, user.id, cfg.mode === 'strict']]);
  qs.push(auditQ(user, ip, 'USAGE', 'usage', id, null, { item: item.code, qty, unit: unitName, location: loc.code, stock: take }, txt(b.note, 300)));
  await tx(qs);
  return { ok: true, id, stock_taken: take };
}
export async function voidUsage(user, ip, b) {
  const u = await one('SELECT * FROM inv.usage WHERE id = $1', [uid(b.id)]);
  if (!u) throw bad('Catatan pemakaian tidak ditemukan.', 'id', 404);
  if (u.voided) throw bad('Catatan sudah dibatalkan.', null, 409);
  const reason = txt(b.reason, 200);
  if (reason.length < 5) throw bad('Tulis alasan pembatalan (min. 5 karakter).', 'reason');
  await assertLoc(user, u.location_id, { label: 'Lokasi stok' });
  const qs = [[`UPDATE inv.usage SET voided = true WHERE id = $1 AND NOT voided`, [u.id]]];
  // kembalikan stok ke batch yang tadi dipotong (ledger USE untuk catatan ini) — hanya bila stok dipotong dan baris ledger-nya ada
  if (u.stock_taken) qs.push([`SELECT inv.stock_apply(g.location_id, g.batch_id, g.status, -g.delta, 'USE_VOID', 'USAGE', g.ref_id, $2, left($3, 300)) FROM inv.ledger g WHERE g.kind = 'USE' AND g.ref_type = 'USAGE' AND g.ref_id = $1 AND NOT EXISTS (SELECT 1 FROM inv.ledger h WHERE h.kind = 'USE_VOID' AND h.ref_type = 'USAGE' AND h.ref_id = g.ref_id AND h.batch_id = g.batch_id)`, [u.id, user.id, `Batal pemakaian: ${reason}`]]);
  qs.push(auditQ(user, ip, 'USAGE_VOID', 'usage', u.id, { qty: Number(u.qty) }, null, reason));
  await tx(qs);
  return { ok: true };
}
export async function listUsage({ loc = '', q: s = '', days = 30 } = {}) {
  const t = txt(s, 60);
  return q(`SELECT u.id, u.at, u.day::text AS day, u.qty::float8 AS qty, u.unit_name, u.note, u.stock_taken, u.voided, v.name, v.code, v.unit, v.kind, l.code AS loc_code, a.nama AS actor_name
    FROM inv.usage u JOIN inv.v_item v ON v.item_id = u.item_id JOIN inv.location l ON l.id = u.location_id LEFT JOIN users a ON a.id = u.actor_id
    WHERE u.day >= (now() AT TIME ZONE 'Asia/Jakarta')::date - $1::int AND ($2 = '' OR u.location_id = $2::uuid) AND ($3 = '' OR v.name ILIKE $4 OR v.code ILIKE $4 OR u.unit_name ILIKE $4)
    ORDER BY u.at DESC LIMIT 200`, [Math.min(365, Math.max(1, Number(days) || 30)), isUuid(loc) ? loc : '', t, `%${t}%`]);
}

/* Deret harian konsumsi tambahan untuk ROP: pemakaian manual + BMHP yang ditagihkan lewat Kasir (bil.charge ALKES, kode sama dengan master BMHP) */
export async function extraConsumption(W) {
  const [usage, charged] = await Promise.all([
    q(`SELECT item_id, day::text AS d, sum(qty)::float8 AS qty FROM inv.usage WHERE NOT voided AND day >= (now() AT TIME ZONE 'Asia/Jakarta')::date - $1::int GROUP BY 1, 2`, [W]),
    q(`SELECT v.item_id, c.service_date::text AS d, sum(c.qty)::float8 AS qty FROM bil.charge c JOIN inv.v_item v ON v.code = c.item_code AND v.kind = 'BMHP'
      WHERE c.status = 'ACTIVE' AND c.kind = 'ALKES' AND c.service_date >= (now() AT TIME ZONE 'Asia/Jakarta')::date - $1::int GROUP BY 1, 2`, [W]).catch(() => []),
  ]);
  return { usage, charged };
}
