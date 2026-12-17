import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import { INV_DEFAULTS, MODES, edTier, fefoPlan, today, round2, fmtRp } from './inv-calc';

/* SIM-Farmasi (v0.106.0) — inti: pengaturan, lokasi, persediaan per batch, kartu stok, koreksi/opname, par level, atribut item,
   hook penyerahan resep (potong stok FEFO) dan dasbor mutu. Perhitungan murni ada di lib/inv-calc.js; skema di scripts/inv-schema.mjs.
   Saldo stok HANYA diubah lewat fungsi database inv.stock_apply / inv.take_fefo (selalu menulis inv.ledger append-only). */

export const MENU = {
  farmasi: 'svc.resep', serah: 'svc.resep.serah', stok: 'svc.resep.stok', gudang: 'svc.resep.gudang', pengadaan: 'svc.resep.pengadaan', approve: 'svc.resep.pengadaan.approve',
  kft: 'svc.resep.kft', propose: 'svc.resep.kft.propose', decide: 'svc.resep.kft.decide', mutu: 'svc.resep.mutu', config: 'svc.resep.config', bcma: 'svc.resep.bcma',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
export const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) && String(v ?? '').trim() !== '' ? n : NaN; };
export const ymd = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
export const uid = (v, field = 'id', label = 'Data') => { if (!UUID.test(String(v || ''))) throw new WlError(`${label} tidak valid.`, 400, { field }); return String(v); };
export const isUuid = v => UUID.test(String(v || ''));
export const newId = () => randomUUID();
const bad = (msg, field, status = 400, code) => new WlError(msg, status, { ...(field ? { field } : {}), ...(code ? { code } : {}) });
export { bad };

/* ---------- Audit berantai (inv.audit: append-only + hash SHA-256) ---------- */
export const auditQ = (user, ip, action, entity, entityId, before, after, reason = '') => [
  `INSERT INTO inv.audit (actor_id, actor_name, role, ip, action, entity, entity_id, before, after, reason) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
  [user?.id ?? null, txt(user?.nama, 120), txt(user?.group_kode, 60), txt(ip, 64), action, entity, String(entityId ?? ''), before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after), txt(reason, 500)]];

export async function auditList({ q: s = '', entity = '', limit = 60, before = 0 } = {}) {
  const t = txt(s, 60);
  const rows = await q(`SELECT id, at, actor_name, role, ip, action, entity, entity_id, before, after, reason, left(record_hash, 12) AS hash FROM inv.audit
    WHERE ($1 = '' OR actor_name ILIKE $2 OR action ILIKE $2 OR entity_id ILIKE $2 OR reason ILIKE $2) AND ($3 = '' OR entity = $3) AND ($4 = 0 OR id < $4) ORDER BY id DESC LIMIT $5`,
    [t, `%${t}%`, txt(entity, 30), Math.max(0, Number(before) || 0), Math.min(200, Math.max(1, Number(limit) || 60))]);
  return { rows, next: rows.length ? rows[rows.length - 1].id : null };
}
export async function auditVerify() {
  const r = await one('SELECT checked, broken_id FROM inv.audit_verify()');
  return { checked: Number(r?.checked || 0), ok: !r?.broken_id, broken_id: r?.broken_id ? Number(r.broken_id) : null };
}

/* ---------- Pengaturan ---------- */
const mergeCfg = c => {
  const D = INV_DEFAULTS;
  const tiers = Array.isArray(c.ed_tiers) && c.ed_tiers.length === 3 ? c.ed_tiers.map(Number) : D.ed_tiers;
  return { ...D, ...c, ed_tiers: tiers, service: { ...D.service, ...(c.service || {}) }, weights: { ...D.weights, ...(c.weights || {}) }, routing: { ...D.routing, ...(c.routing || {}) }, tat: { ...D.tat, ...(c.tat || {}) }, abc_cost: { ...D.abc_cost, ...(c.abc_cost || {}), minutes: { ...D.abc_cost.minutes, ...((c.abc_cost || {}).minutes || {}) } },
    cold_range: Array.isArray(c.cold_range) && c.cold_range.length === 2 ? c.cold_range.map(Number) : D.cold_range, abc_cuts: Array.isArray(c.abc_cuts) && c.abc_cuts.length === 2 ? c.abc_cuts.map(Number) : D.abc_cuts };
};
export async function getSettings() {
  const r = await one('SELECT config FROM inv.setting WHERE id = 1').catch(() => null);
  return mergeCfg(r?.config || {});
}
export async function saveSettings(user, ip, b) {
  const cur = await getSettings();
  const next = { ...cur };
  if (b.mode !== undefined) { if (!MODES[b.mode]) throw bad('Mode stok tidak dikenal.', 'mode'); next.mode = b.mode; }
  const rng = (v, lo, hi, field, label) => { const n = num(v); if (!(n >= lo && n <= hi)) throw bad(`${label} harus ${lo}–${hi}.`, field); return n; };
  if (b.ed_tiers) {
    const t = [0, 1, 2].map(i => Math.round(num(b.ed_tiers[i])));
    if (t.some(n => !(n >= 1 && n <= 60)) || !(t[0] > t[1] && t[1] > t[2])) throw bad('Ambang ED harus tiga angka bulan yang menurun (mis. 12 › 6 › 3).', 'ed_tiers');
    next.ed_tiers = t;
  }
  if (b.cold_range) { const c = [num(b.cold_range[0]), num(b.cold_range[1])]; if (!(c[0] < c[1]) || c.some(n => !(n >= -30 && n <= 40))) throw bad('Rentang suhu rantai dingin tidak valid.', 'cold_range'); next.cold_range = c; }
  for (const [k, lo, hi, label] of [['min_shelf_months', 0, 60, 'Sisa ED minimal'], ['qty_tol_pct', 0, 50, 'Toleransi jumlah'], ['price_tol_pct', 0, 50, 'Toleransi harga'], ['total_tol', 0, 1e6, 'Toleransi total faktur'],
    ['adjust_limit', 0, 1e10, 'Batas nilai penyesuaian'], ['fm_quorum', 1, 15, 'Kuorum suara KFT'], ['window_days', 14, 365, 'Jendela konsumsi'], ['review_days', 1, 60, 'Periode tinjau'], ['default_lead_days', 1, 120, 'Lead time bawaan'], ['default_lead_sd', 0, 60, 'Simpangan lead time'], ['ekat_tol_pct', 0, 100, 'Toleransi harga e-Katalog']]) {
    if (b[k] !== undefined) next[k] = rng(b[k], lo, hi, k, label);
  }
  if (b.weights) {
    const w = Object.fromEntries(Object.keys(INV_DEFAULTS.weights).map(k => [k, rng(b.weights[k] ?? cur.weights[k], 0, 100, 'weights', `Bobot ${k}`)]));
    if (Math.round(Object.values(w).reduce((n, x) => n + x, 0)) !== 100) throw bad('Total bobot skor pemasok harus 100.', 'weights');
    next.weights = w;
  }
  if (b.service) next.service = Object.fromEntries(Object.keys(INV_DEFAULTS.service).map(k => [k, rng(b.service[k] ?? cur.service[k], 0.5, 0.9999, 'service', `Tingkat layanan ${k}`)]));
  if (b.abc_cuts) { const c = [num(b.abc_cuts[0]), num(b.abc_cuts[1])]; if (!(c[0] > 0 && c[0] < c[1] && c[1] <= 100)) throw bad('Batas ABC tidak valid (mis. 70 dan 90).', 'abc_cuts'); next.abc_cuts = c; }
  if (b.tat) next.tat = { ready: rng(b.tat.ready ?? cur.tat.ready, 1, 240, 'tat', 'Target obat jadi'), compound: rng(b.tat.compound ?? cur.tat.compound, 1, 480, 'tat', 'Target racikan') };
  if (b.abc_cost) {
    const a = b.abc_cost, m = a.minutes || {};
    next.abc_cost = { labor_per_min: rng(a.labor_per_min ?? cur.abc_cost.labor_per_min, 0, 100000, 'abc_cost', 'Tarif tenaga per menit'), overhead_pct: rng(a.overhead_pct ?? cur.abc_cost.overhead_pct, 0, 300, 'abc_cost', 'Biaya tidak langsung (%)'),
      minutes: Object.fromEntries(Object.keys(INV_DEFAULTS.abc_cost.minutes).map(k => [k, rng(m[k] ?? cur.abc_cost.minutes[k], 0, 240, 'abc_cost', `Menit ${k}`)])) };
  }
  if (b.bud_facility !== undefined) { if (!['cat1', 'cat2'].includes(b.bud_facility)) throw bad('Kategori ruang racik tidak dikenal.', 'bud_facility'); next.bud_facility = b.bud_facility; }
  if (b.bcma !== undefined) { if (!['optional', 'required'].includes(b.bcma)) throw bad('Mode BCMA tidak dikenal.', 'bcma'); next.bcma = b.bcma; }
  if (b.routing) {
    const codes = new Set((await q(`SELECT code FROM inv.location WHERE kind = 'DEPO' AND is_active`)).map(r => r.code));
    next.routing = Object.fromEntries(Object.keys(INV_DEFAULTS.routing).map(k => { const v = txt(b.routing[k] ?? cur.routing[k], 20); if (v && !codes.has(v)) throw bad(`Depo ${v} tidak ada / nonaktif.`, 'routing'); return [k, v]; }));
  }
  await tx([[`INSERT INTO inv.setting (id, config, updated_by, updated_at) VALUES (1, $1, $2, now()) ON CONFLICT (id) DO UPDATE SET config = $1, updated_by = $2, updated_at = now()`, [JSON.stringify(next), user.id]],
    auditQ(user, ip, 'SETTING_SAVE', 'setting', '1', pickChanged(cur, next, 'before'), pickChanged(cur, next, 'after'), b.reason || '')]);
  return next;
}
const pickChanged = (a, b, side) => Object.fromEntries(Object.keys(b).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map(k => [k, side === 'before' ? a[k] : b[k]]));

/* ---------- Lokasi & penugasan ---------- */
export async function allowedLocations(user) {
  if (user.group_is_system) return null;
  const r = await q('SELECT location_id FROM inv.user_location WHERE user_id = $1', [user.id]);
  return r.length ? new Set(r.map(x => x.location_id)) : null; // tanpa penugasan = semua lokasi
}
export async function locations(user, { all = false } = {}) {
  const rows = await q(`SELECT id, code, name, kind, dispense, serves, sort, is_active, notes FROM inv.location WHERE ($1 OR is_active) ORDER BY sort, code`, [!!all]);
  const a = await allowedLocations(user);
  return { rows, mine: a ? [...a] : null };
}
export async function assertLoc(user, id, { kinds = null, label = 'Lokasi' } = {}) {
  const loc = await one('SELECT id, code, name, kind, dispense, is_active FROM inv.location WHERE id = $1', [uid(id, 'location_id', label)]);
  if (!loc || !loc.is_active) throw bad(`${label} tidak ditemukan atau nonaktif.`, 'location_id', 404);
  if (kinds && !kinds.includes(loc.kind)) throw bad(`${label} harus berjenis ${kinds.join('/')}.`, 'location_id');
  const a = await allowedLocations(user);
  if (a && !a.has(loc.id)) throw bad(`Anda tidak ditugaskan pada ${loc.name}.`, 'location_id', 403);
  return loc;
}
export async function saveLocation(user, ip, b) {
  const code = txt(b.code, 20).toUpperCase().replace(/\s+/g, '-'), name = txt(b.name, 120);
  if (!/^[A-Z0-9-]{2,20}$/.test(code)) throw bad('Kode lokasi 2–20 karakter huruf besar/angka/strip.', 'code');
  if (!name) throw bad('Nama lokasi wajib diisi.', 'name');
  const kind = ['GUDANG', 'DEPO'].includes(b.kind) ? b.kind : 'DEPO';
  const serves = [...new Set(String(b.serves || '').split(/[,\s]+/).map(x => x.toUpperCase()).filter(x => ['AMB', 'EMER', 'IMP', 'CHEMO', 'OR'].includes(x)))].join(',');
  const cur = b.id ? await one('SELECT * FROM inv.location WHERE id = $1', [uid(b.id)]) : null;
  if (b.id && !cur) throw bad('Lokasi tidak ditemukan.', 'id', 404);
  if (cur?.kind === 'TRANSIT') throw bad('Lokasi virtual TRANSIT tidak dapat diubah.', 'id');
  const id = cur?.id || randomUUID();
  const dup = await one('SELECT id FROM inv.location WHERE code = $1 AND id <> $2', [code, id]);
  if (dup) throw bad('Kode lokasi sudah dipakai.', 'code', 409);
  if (cur && b.is_active === false && cur.is_active) {
    const used = await one('SELECT 1 AS x FROM inv.stock WHERE location_id = $1 AND qty > 0 LIMIT 1', [id]);
    if (used) throw bad('Lokasi masih memiliki stok — pindahkan atau musnahkan stok sebelum menonaktifkan.', 'is_active', 409);
  }
  const row = { code, name, kind, dispense: kind === 'DEPO' ? b.dispense !== false : false, serves, notes: txt(b.notes, 300), is_active: b.is_active !== false };
  await tx([[`INSERT INTO inv.location (id, code, name, kind, dispense, serves, notes, is_active, sort) VALUES ($1,$2,$3,$4,$5,$6,$7,$8, COALESCE((SELECT max(sort) + 10 FROM inv.location WHERE kind <> 'TRANSIT'), 10))
      ON CONFLICT (id) DO UPDATE SET code = $2, name = $3, kind = $4, dispense = $5, serves = $6, notes = $7, is_active = $8, updated_at = now()`, [id, code, name, kind, row.dispense, serves, row.notes, row.is_active]],
    auditQ(user, ip, cur ? 'LOCATION_EDIT' : 'LOCATION_ADD', 'location', id, cur ? { code: cur.code, name: cur.name, is_active: cur.is_active } : null, row)]);
  return { id };
}
export async function userLocations(user, ip, b) {
  const target = Number(b.user_id);
  if (!Number.isInteger(target)) throw bad('Pengguna tidak valid.', 'user_id');
  const ids = [...new Set((Array.isArray(b.location_ids) ? b.location_ids : []).map(String))].filter(isUuid);
  await tx([[`DELETE FROM inv.user_location WHERE user_id = $1`, [target]],
    ...(ids.length ? [[`INSERT INTO inv.user_location (user_id, location_id) SELECT $1, id FROM inv.location WHERE id = ANY($2::uuid[]) ON CONFLICT DO NOTHING`, [target, ids]]] : []),
    auditQ(user, ip, 'USER_LOCATIONS', 'user', target, null, { location_ids: ids })]);
  return { ok: true };
}
export async function pharmacyUsers() {
  return q(`SELECT u.id, u.nama, g.kode AS group_kode, COALESCE((SELECT array_agg(ul.location_id) FROM inv.user_location ul WHERE ul.user_id = u.id), '{}') AS location_ids
    FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.active AND g.kode IN ('APOTEKER', 'ASISTEN_APOTEKER') ORDER BY u.nama LIMIT 200`);
}

/* ---------- Pencarian item & atribut ---------- */
export async function searchItems({ q: s = '', kind = '', limit = 20 } = {}) {
  const t = txt(s, 60);
  if (t.length < 2) return [];
  return q(`SELECT v.item_id, v.kind, v.code, v.name, v.form, v.strength, v.unit, v.is_active, COALESCE(a.ven, 'E') AS ven, COALESCE(a.cold_chain, false) AS cold_chain, COALESCE(a.pack_size, 1)::float8 AS pack_size,
      (SELECT COALESCE(sum(s.qty), 0)::float8 FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id
        WHERE b.item_id = v.item_id AND s.status = 'RELEASED' AND l.kind <> 'TRANSIT') AS on_hand
    FROM inv.v_item v LEFT JOIN inv.item_attr a ON a.item_id = v.item_id
    WHERE v.is_active AND ($1 = '' OR v.kind = $1) AND (v.name ILIKE $2 OR v.code ILIKE $2) ORDER BY (v.name ILIKE $3) DESC, v.name LIMIT $4`,
  [txt(kind, 6), `%${t}%`, `${t}%`, Math.min(50, Math.max(1, Number(limit) || 20))]);
}
export async function saveAttr(user, ip, b) {
  const id = uid(b.item_id, 'item_id', 'Item');
  const it = await one('SELECT item_id, name FROM inv.v_item WHERE item_id = $1', [id]);
  if (!it) throw bad('Item tidak ditemukan.', 'item_id', 404);
  const cur = await one('SELECT * FROM inv.item_attr WHERE item_id = $1', [id]);
  const ven = ['V', 'E', 'N'].includes(b.ven) ? b.ven : (cur?.ven || 'E');
  const shelf = b.shelf_min_months === undefined ? undefined : b.shelf_min_months === '' || b.shelf_min_months == null ? null : num(b.shelf_min_months);
  if (shelf != null && !(shelf >= 0 && shelf <= 60)) throw bad('Sisa ED minimal 0–60 bulan.', 'shelf_min_months');
  const pack = b.pack_size === undefined ? Number(cur?.pack_size || 1) : num(b.pack_size);
  if (!(pack > 0 && pack <= 100000)) throw bad('Isi kemasan harus > 0.', 'pack_size');
  const v = { ven, lasa: b.lasa === undefined ? !!cur?.lasa : !!b.lasa, tall_man: b.tall_man === undefined ? (cur?.tall_man || '') : txt(b.tall_man, 120), cold_chain: b.cold_chain === undefined ? !!cur?.cold_chain : !!b.cold_chain,
    psychotropic: b.psychotropic === undefined ? !!cur?.psychotropic : !!b.psychotropic, storage: b.storage === undefined ? (cur?.storage || '') : txt(b.storage, 200),
    ekatalog_code: b.ekatalog_code === undefined ? (cur?.ekatalog_code || '') : txt(b.ekatalog_code, 60), restriction: b.restriction === undefined ? (cur?.restriction || '') : txt(b.restriction, 300), shelf_min_months: shelf === undefined ? cur?.shelf_min_months ?? null : shelf, pack_size: pack };
  await tx([[`INSERT INTO inv.item_attr (item_id, ven, lasa, tall_man, cold_chain, psychotropic, storage, ekatalog_code, restriction, shelf_min_months, pack_size, updated_by, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now()) ON CONFLICT (item_id) DO UPDATE SET ven = $2, lasa = $3, tall_man = $4, cold_chain = $5, psychotropic = $6, storage = $7, ekatalog_code = $8, restriction = $9, shelf_min_months = $10, pack_size = $11, updated_by = $12, updated_at = now()`,
  [id, v.ven, v.lasa, v.tall_man, v.cold_chain, v.psychotropic, v.storage, v.ekatalog_code, v.restriction, v.shelf_min_months, v.pack_size, user.id]],
  auditQ(user, ip, 'ITEM_ATTR', 'item', id, cur ? { ven: cur.ven, lasa: cur.lasa, cold_chain: cur.cold_chain, restriction: cur.restriction } : null, v, it.name)]);
  return { ok: true };
}
export async function savePar(user, ip, b) {
  const loc = await assertLoc(user, b.location_id);
  const item = uid(b.item_id, 'item_id', 'Item');
  const lo = num(b.min_qty), hi = num(b.max_qty);
  if (!(lo >= 0) || !(hi >= lo)) throw bad('Par level: maksimum harus ≥ minimum ≥ 0.', 'max_qty');
  await tx([lo === 0 && hi === 0 ? [`DELETE FROM inv.par_level WHERE location_id = $1 AND item_id = $2`, [loc.id, item]]
    : [`INSERT INTO inv.par_level (location_id, item_id, min_qty, max_qty, updated_by) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (location_id, item_id) DO UPDATE SET min_qty = $3, max_qty = $4, updated_by = $5, updated_at = now()`, [loc.id, item, lo, hi, user.id]],
  auditQ(user, ip, 'PAR_SAVE', 'par', `${loc.code}:${item}`, null, { min: lo, max: hi })]);
  return { ok: true };
}

/* ---------- Persediaan ---------- */
const PRICE_KINDS = `(CASE WHEN v.kind = 'OBAT' THEN ARRAY['OBAT'] ELSE ARRAY['BHP', 'ALKES'] END)`;
export async function stockList({ loc = '', q: s = '', filter = 'stok', kind = '', limit = 50, offset = 0 } = {}) {
  const cfg = await getSettings();
  const t = txt(s, 60), lim = Math.min(200, Math.max(1, Number(limit) || 50)), off = Math.max(0, Number(offset) || 0);
  const loc_ = isUuid(loc) ? loc : null;
  const monthsLimit = Number(cfg.ed_tiers[1]);
  const AGG = `agg AS (
      SELECT b.item_id,
        COALESCE(sum(s.qty) FILTER (WHERE s.status = 'RELEASED' AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date), 0)::float8 AS ok,
        COALESCE(sum(s.qty) FILTER (WHERE s.status = 'RELEASED' AND b.expiry < (now() AT TIME ZONE 'Asia/Jakarta')::date), 0)::float8 AS expired,
        COALESCE(sum(s.qty) FILTER (WHERE s.status = 'QUARANTINE'), 0)::float8 AS quarantine,
        COALESCE(sum(s.qty) FILTER (WHERE s.status IN ('RECALL', 'REJECTED')), 0)::float8 AS held,
        min(b.expiry) FILTER (WHERE s.status = 'RELEASED' AND s.qty > 0 AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date) AS next_exp,
        count(*) FILTER (WHERE s.qty > 0)::int AS batches
      FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id
      WHERE s.qty > 0 AND (($1::uuid IS NULL AND l.kind <> 'TRANSIT') OR s.location_id = $1::uuid) GROUP BY b.item_id)`;
  const base = `WITH ${AGG}
    SELECT v.item_id, v.kind, v.code, v.name, v.form, v.strength, v.unit, COALESCE(a.ven, 'E') AS ven, COALESCE(a.lasa, false) AS lasa, COALESCE(a.cold_chain, false) AS cold_chain, COALESCE(a.tall_man, '') AS tall_man, v.high_alert, v.narcotic,
      COALESCE(g.ok, 0) AS ok, COALESCE(g.expired, 0) AS expired, COALESCE(g.quarantine, 0) AS quarantine, COALESCE(g.held, 0) AS held, g.next_exp::text AS next_exp, COALESCE(g.batches, 0) AS batches,
      pl.min_qty::float8 AS par_min, pl.max_qty::float8 AS par_max,
      EXISTS (SELECT 1 FROM bil.item_price p WHERE p.item_code = v.code AND p.is_active AND p.kind = ANY(${PRICE_KINDS})) AS has_price
    FROM inv.v_item v LEFT JOIN inv.item_attr a ON a.item_id = v.item_id LEFT JOIN agg g ON g.item_id = v.item_id
    LEFT JOIN inv.par_level pl ON pl.item_id = v.item_id AND pl.location_id = $1::uuid
    WHERE v.is_active AND ($2 = '' OR v.name ILIKE $3 OR v.code ILIKE $3) AND ($4 = '' OR v.kind = $4)`;
  const near = `g.next_exp IS NOT NULL AND g.next_exp <= ((now() AT TIME ZONE 'Asia/Jakarta')::date + make_interval(months => ${monthsLimit}))`;
  const F = {
    stok: ` AND COALESCE(g.batches, 0) > 0`, all: ``, kosong: ` AND COALESCE(g.ok, 0) = 0`,
    low: ` AND pl.min_qty IS NOT NULL AND COALESCE(g.ok, 0) <= pl.min_qty`, karantina: ` AND (COALESCE(g.quarantine, 0) > 0 OR COALESCE(g.held, 0) > 0)`,
    expired: ` AND COALESCE(g.expired, 0) > 0`, near: ` AND ${near}`, v: ` AND COALESCE(a.ven, 'E') = 'V' AND COALESCE(g.ok, 0) = 0`,
  };
  const where = F[filter] ?? F.stok;
  const params = [loc_, t, `%${t}%`, txt(kind, 6)];
  const [rows, total, sum] = await Promise.all([
    q(`${base}${where} ORDER BY v.name LIMIT ${lim} OFFSET ${off}`, params),
    one(`SELECT count(*)::int AS n FROM (${base}${where}) x`, params),
    one(`WITH ${AGG} SELECT count(*) FILTER (WHERE g.batches > 0)::int AS items, count(*) FILTER (WHERE g.quarantine > 0 OR g.held > 0)::int AS held_items,
        count(*) FILTER (WHERE g.expired > 0)::int AS expired_items, count(*) FILTER (WHERE ${near})::int AS near_items,
        count(*) FILTER (WHERE COALESCE(a.ven, 'E') = 'V' AND COALESCE(g.ok, 0) = 0)::int AS v_zero
      FROM inv.v_item v LEFT JOIN inv.item_attr a ON a.item_id = v.item_id LEFT JOIN agg g ON g.item_id = v.item_id WHERE v.is_active`, [loc_]),
  ]);
  const now = today();
  return { rows: rows.map(r => ({ ...r, ed: r.next_exp ? edTier(r.next_exp, now, cfg.ed_tiers) : null, low: r.par_min != null && r.ok <= r.par_min })), total: total.n, summary: sum, mode: cfg.mode };
}

export async function itemDetail(itemId) {
  const id = uid(itemId, 'item_id', 'Item');
  const cfg = await getSettings();
  const item = await one(`SELECT v.*, COALESCE(a.ven, 'E') AS ven, COALESCE(a.lasa, false) AS lasa, COALESCE(a.tall_man, '') AS tall_man, COALESCE(a.cold_chain, false) AS cold_chain, COALESCE(a.psychotropic, false) AS psychotropic,
      COALESCE(a.storage, '') AS storage, COALESCE(a.ekatalog_code, '') AS ekatalog_code, COALESCE(a.restriction, '') AS restriction, a.shelf_min_months, COALESCE(a.pack_size, 1)::float8 AS pack_size
    FROM inv.v_item v LEFT JOIN inv.item_attr a ON a.item_id = v.item_id WHERE v.item_id = $1`, [id]);
  if (!item) throw bad('Item tidak ditemukan.', 'item_id', 404);
  const [batches, par, price] = await Promise.all([
    q(`SELECT s.location_id, l.code AS loc_code, l.name AS loc_name, l.kind AS loc_kind, b.id AS batch_id, b.batch_no, b.expiry::text AS expiry, b.unit_cost::float8 AS unit_cost, sp.name AS supplier,
        s.status, s.qty::float8 AS qty, s.bin, s.hold_reason
      FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id LEFT JOIN inv.supplier sp ON sp.id = b.supplier_id
      WHERE b.item_id = $1 AND s.qty > 0 ORDER BY b.expiry, l.sort, s.status`, [id]),
    q(`SELECT pl.location_id, l.code AS loc_code, pl.min_qty::float8 AS min_qty, pl.max_qty::float8 AS max_qty FROM inv.par_level pl JOIN inv.location l ON l.id = pl.location_id WHERE pl.item_id = $1 ORDER BY l.sort`, [id]),
    one(`SELECT price::float8 AS price, effective_from::text AS effective_from, kind FROM bil.item_price WHERE item_code = $1 AND is_active AND kind = ANY($2) AND effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date
      ORDER BY effective_from DESC LIMIT 1`, [item.code, item.kind === 'OBAT' ? ['OBAT'] : ['BHP', 'ALKES']]),
  ]);
  const now = today();
  return { item, batches: batches.map(b => ({ ...b, ed: edTier(b.expiry, now, cfg.ed_tiers) })), par, price: price || null, mode: cfg.mode };
}

export async function cardLedger({ item, loc = '', from = '', to = '', batch = '', kind = '', limit = 80, before = 0 } = {}) {
  const id = uid(item, 'item_id', 'Item');
  const rows = await q(`SELECT g.id, g.at, g.kind, g.delta::float8 AS delta, g.balance_after::float8 AS balance_after, g.status, g.ref_type, g.ref_id, g.note, l.code AS loc_code, b.batch_no, b.expiry::text AS expiry, u.nama AS actor
    FROM inv.ledger g JOIN inv.location l ON l.id = g.location_id JOIN inv.batch b ON b.id = g.batch_id LEFT JOIN users u ON u.id = g.actor_id
    WHERE g.item_id = $1 AND ($2::uuid IS NULL OR g.location_id = $2::uuid) AND ($3::date IS NULL OR g.at >= $3::date) AND ($4::date IS NULL OR g.at < ($4::date + 1))
      AND ($5::uuid IS NULL OR g.batch_id = $5::uuid) AND ($6 = '' OR g.kind = $6) AND ($7 = 0 OR g.id < $7) ORDER BY g.id DESC LIMIT $8`,
  [id, isUuid(loc) ? loc : null, ymd(from), ymd(to), isUuid(batch) ? batch : null, txt(kind, 16), Math.max(0, Number(before) || 0), Math.min(300, Math.max(1, Number(limit) || 80))]);
  return { rows, next: rows.length ? rows[rows.length - 1].id : null };
}

/* ---------- Koreksi, pemusnahan, retur PBF, opname (setiap perubahan wajib beralasan & masuk audit berantai) ---------- */
const stockRow = (loc, batch, status) => one(`SELECT s.qty::float8 AS qty, b.item_id, b.batch_no, b.expiry::text AS expiry, b.unit_cost::float8 AS unit_cost, i.name FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.v_item i ON i.item_id = b.item_id
  WHERE s.location_id = $1 AND s.batch_id = $2 AND s.status = $3`, [loc, batch, status]);
const apply = (loc, batch, status, delta, kind, refType, refId, actor, note, bin = null) => [`SELECT inv.stock_apply($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [loc, batch, status, delta, kind, refType, refId, actor, txt(note, 300), bin]];
export { apply as applyQ };

export async function adjustStock(user, ip, b, can = () => true) {
  const loc = await assertLoc(user, b.location_id);
  const batch = uid(b.batch_id, 'batch_id', 'Batch');
  const status = ['RELEASED', 'QUARANTINE', 'REJECTED', 'RECALL'].includes(b.status) ? b.status : 'RELEASED';
  const type = b.type;
  const reason = txt(b.reason, 300);
  if (reason.length < 5) throw bad('Alasan wajib diisi (minimal 5 karakter).', 'reason');
  const cur = await stockRow(loc.id, batch, status);
  if (!cur) throw bad('Stok batch pada lokasi/status ini tidak ditemukan.', 'batch_id', 404);
  if (type === 'bin') {
    const bin = txt(b.bin, 30).toUpperCase();
    await tx([[`UPDATE inv.stock SET bin = $4, updated_at = now() WHERE location_id = $1 AND batch_id = $2 AND status = $3`, [loc.id, batch, status, bin]],
      auditQ(user, ip, 'BIN_SET', 'stock', `${loc.code}:${cur.batch_no}`, { bin: null }, { bin }, reason)]);
    return { ok: true };
  }
  let delta, kind, note;
  if (type === 'koreksi') {
    delta = num(b.delta); if (!Number.isFinite(delta) || delta === 0) throw bad('Selisih koreksi harus angka ≠ 0.', 'delta');
    kind = 'ADJUST'; note = `Koreksi: ${reason}`;
  } else if (type === 'musnah' || type === 'retur_pbf' || type === 'hilang') {
    const n = num(b.qty); if (!(n > 0)) throw bad('Jumlah harus > 0.', 'qty');
    delta = -n;
    const ref = txt(b.ref_no, 60);
    if (type === 'musnah') { if (!ref) throw bad('Nomor berita acara pemusnahan wajib diisi.', 'ref_no'); kind = 'DISPOSE'; note = `Pemusnahan BA ${ref}: ${reason}`; }
    else if (type === 'retur_pbf') { if (!ref) throw bad('Nomor nota retur ke PBF wajib diisi.', 'ref_no'); kind = 'RETURN_SUP'; note = `Retur PBF ${ref}: ${reason}`; }
    else { kind = 'LOSS'; note = `Hilang/rusak: ${reason}`; }
  } else throw bad('Jenis penyesuaian tidak dikenal.', 'type');
  if (cur.qty + delta < 0) throw bad(`Saldo ${cur.qty} tidak cukup untuk dikurangi ${-delta}.`, 'qty', 409);
  // pemisahan tugas: koreksi/pengurangan bernilai besar hanya oleh pemegang hak persetujuan (Kepala Instalasi)
  const value = Math.abs(delta) * (cur.unit_cost || 0);
  const cfg = await getSettings();
  if (value > cfg.adjust_limit && !can(MENU.approve, 'write')) throw bad(`Nilai penyesuaian ${fmtRp(value)} melebihi batas ${fmtRp(cfg.adjust_limit)} — perlu persetujuan Kepala Instalasi Farmasi (hak persetujuan PR/PO).`, 'qty', 403, 'INV-LIMIT');
  await tx([apply(loc.id, batch, status, delta, kind, 'ADJUST', '', user.id, note), auditQ(user, ip, kind, 'stock', `${loc.code}:${cur.batch_no}`, { qty: cur.qty }, { qty: cur.qty + delta, delta, value: round2(value) }, note)]);
  return { ok: true, balance: cur.qty + delta };
}

export async function opnameList(locId) {
  const loc = await assertLoc({ group_is_system: true }, locId);
  return q(`SELECT s.batch_id, s.status, s.qty::float8 AS system_qty, s.bin, b.batch_no, b.expiry::text AS expiry, i.item_id, i.code, i.name, i.unit, i.form, i.strength
    FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.v_item i ON i.item_id = b.item_id WHERE s.location_id = $1 AND s.qty > 0 AND s.status IN ('RELEASED', 'QUARANTINE')
    ORDER BY s.bin, i.name, b.expiry LIMIT 1000`, [loc.id]);
}
export async function opnameSubmit(user, ip, b) {
  const loc = await assertLoc(user, b.location_id);
  const lines = (Array.isArray(b.lines) ? b.lines : []).slice(0, 1000);
  if (!lines.length) throw bad('Belum ada baris hasil hitung.', 'lines');
  const qs = []; let diff = 0; const detail = [];
  for (const l of lines) {
    const batch = uid(l.batch_id, 'batch_id', 'Batch'), status = ['RELEASED', 'QUARANTINE'].includes(l.status) ? l.status : 'RELEASED';
    const counted = num(l.counted); if (!(counted >= 0)) throw bad('Hasil hitung harus angka ≥ 0.', 'counted');
    const cur = await stockRow(loc.id, batch, status);
    if (!cur) continue;
    const d = round2(counted - cur.qty);
    if (d !== 0) {
      diff++; detail.push({ batch: cur.batch_no, item: cur.name, system: cur.qty, counted, delta: d });
      if (txt(l.note, 200).length < 3 && Math.abs(d) > 0) throw bad(`Catatan penyebab selisih wajib untuk ${cur.name} (batch ${cur.batch_no}).`, 'note');
      qs.push(apply(loc.id, batch, status, d, 'OPNAME', 'OPNAME', '', user.id, `Opname: ${txt(l.note, 200)}`));
    }
  }
  const id = randomUUID();
  await tx([[`INSERT INTO inv.opname (id, location_id, by, lines, diff_lines, note) VALUES ($1,$2,$3,$4,$5,$6)`, [id, loc.id, user.id, lines.length, diff, txt(b.note, 300)]], ...qs,
    auditQ(user, ip, 'OPNAME', 'opname', id, null, { location: loc.code, lines: lines.length, diff_lines: diff, detail: detail.slice(0, 50) }, b.note || '')]);
  return { ok: true, lines: lines.length, diff_lines: diff };
}

/* ---------- Hook penyerahan resep (TRES → stok) ---------- */
/* Depo untuk sebuah resep: aturan depo (jenis kunjungan × jalur layanan × penjamin × poli/ruang) → depo bawaan per jenis kunjungan → tidak ada.
   Impor dinamis agar tidak melingkar (lib/inv-depo.js memakai pengaturan & audit dari berkas ini). */
export async function routeDepo(rxId, cfg = null) {
  const { routeDepoRx } = await import('./inv-depo');
  return routeDepoRx(rxId, cfg);
}
/* Pratinjau untuk dialog Serahkan/Etiket: depo bawaan, daftar depo, kecukupan stok & batch FEFO per item */
export async function dispensePreview(user, rxId, depoId = '') {
  const cfg = await getSettings();
  const rx = await one(`SELECT p.id, p.number, p.status, p.depo_id, p.chemo_session_id, e.encounter_class FROM cws.prescription p JOIN reg.encounter e ON e.encounter_id = p.encounter_id WHERE p.id = $1`, [uid(rxId, 'rx', 'Resep')]);
  if (!rx) throw bad('Resep tidak ditemukan.', 'rx', 404);
  const { rows: locs, mine } = await locations(user);
  const depos = locs.filter(l => l.kind === 'DEPO' && l.dispense && (!mine || mine.includes(l.id)));
  if (cfg.mode === 'off') return { mode: 'off', depos: [], items: [] };
  const auto = await routeDepo(rx.id, cfg); // aturan depo → depo bawaan
  const def = isUuid(depoId) ? depos.find(d => d.id === depoId) : (rx.depo_id && depos.find(d => d.id === rx.depo_id)) || auto;
  const depo = def ? depos.find(d => d.id === def.id) || null : null;
  const items = await q(`SELECT pi.id, pi.drug_id, pi.name, pi.qty::float8 AS qty, pi.unit, dr.code, COALESCE(a.ven, 'E') AS ven, COALESCE(a.cold_chain, false) AS cold_chain
    FROM cws.prescription_item pi LEFT JOIN cws.drug dr ON dr.id = pi.drug_id LEFT JOIN inv.item_attr a ON a.item_id = pi.drug_id WHERE pi.prescription_id = $1 AND NOT pi.excluded ORDER BY pi.seq`, [rx.id]);
  let stock = [];
  if (depo) stock = await q(`SELECT b.item_id, s.batch_id, b.batch_no, b.expiry::text AS expiry, s.qty::float8 AS qty, s.status, s.bin, b.created_at AS received_at FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id
    WHERE s.location_id = $1 AND b.item_id = ANY($2::uuid[]) AND s.qty > 0 AND s.status = 'RELEASED'`, [depo.id, items.map(i => i.drug_id).filter(Boolean)]);
  const now = today();
  const out = items.map(it => {
    if (!it.drug_id) return { ...it, linked: false, plan: [], short: 0 };
    const plan = fefoPlan(stock.filter(s => s.item_id === it.drug_id), it.qty, { now, tiers: cfg.ed_tiers });
    return { ...it, linked: true, plan: plan.picks.map(p => ({ ...p, ed: edTier(p.expiry, now, cfg.ed_tiers) })), short: plan.short, available: plan.available };
  });
  return { mode: cfg.mode, depo: depo || null, auto: auto ? { id: auto.id, code: auto.code, name: auto.name, via: auto.via, rule: auto.rule?.name || null } : null, depos, items: out, ok: !!depo && out.every(i => !i.linked || i.short === 0) };
}
/* Daftar query tx untuk penyerahan: panggil inv.take_fefo per item (atomik di DB). Dipanggil dari cws.pharmacyAction setelah semua validasi resep. */
export async function dispenseStockQueries(user, p, b, served = {}) {
  const cfg = await getSettings();
  if (cfg.mode === 'off') return { qs: [], mode: 'off' };
    let depo = null;
  if (isUuid(b.depo_id)) depo = await assertLoc(user, b.depo_id, { kinds: ['DEPO'], label: 'Depo' });
  else { const r = await routeDepo(p.id, cfg); if (r) depo = await assertLoc(user, r.id, { kinds: ['DEPO'], label: 'Depo' }).catch(() => null); }
  if (!depo) {
    if (cfg.mode === 'strict') throw bad('Pilih depo yang menyerahkan obat agar stok dapat dipotong.', 'depo_id', 400, 'INV-DEPO');
    return { qs: [], mode: cfg.mode, skipped: 'depo' };
  }
  if (!depo.dispense) throw bad(`${depo.name} bukan depo pelayanan resep.`, 'depo_id');
  const items = await q(`SELECT id, drug_id, name, qty::float8 AS qty FROM cws.prescription_item WHERE prescription_id = $1 AND NOT excluded AND drug_id IS NOT NULL ORDER BY seq`, [p.id]);
  const need = items.map(it => ({ it, n: served[it.id] == null ? it.qty : Number(served[it.id]) })).filter(x => Number.isFinite(x.n) && x.n > 0);
  if (cfg.mode === 'strict' && need.length) {
    const have = await q(`SELECT b.item_id, COALESCE(sum(s.qty), 0)::float8 AS ok FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id WHERE s.location_id = $1 AND b.item_id = ANY($2::uuid[]) AND s.status = 'RELEASED'
      AND s.qty > 0 AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date GROUP BY b.item_id`, [depo.id, need.map(x => x.it.drug_id)]);
    const map = new Map(have.map(h => [h.item_id, h.ok]));
    const need2 = new Map();
    for (const x of need) need2.set(x.it.drug_id, (need2.get(x.it.drug_id) || 0) + x.n);
    const short = need.filter((x, i) => need.findIndex(y => y.it.drug_id === x.it.drug_id) === i && (map.get(x.it.drug_id) || 0) < need2.get(x.it.drug_id));
    if (short.length) throw bad(`Stok layak pakai di ${depo.name} tidak cukup: ${short.map(x => `${x.it.name} (butuh ${need2.get(x.it.drug_id)}, ada ${map.get(x.it.drug_id) || 0})`).join('; ')}.`, 'depo_id', 409, 'INV-SHORT');
  }
  // Hanya transaksi yang benar-benar mengubah status resep (dispensed_at = now() dalam transaksi ini) yang memotong stok → klik ganda/permintaan paralel tidak memotong dua kali
  const mine = `EXISTS (SELECT 1 FROM cws.prescription WHERE id = $7 AND status = 'dispensed' AND dispensed_at = now())`;
  const qs = need.map(x => [`SELECT inv.take_fefo($1,$2,$3,'DISPENSE','RXITEM',$4,$5,$6) WHERE ${mine}`, [depo.id, x.it.drug_id, x.n, x.it.id, user.id, cfg.mode === 'strict', p.id]]);
  qs.push([`UPDATE cws.prescription SET depo_id = $2 WHERE id = $1 AND status = 'dispensed' AND dispensed_at = now()`, [p.id, depo.id]]);
  return { qs, mode: cfg.mode, depo: depo.code };
}
/* Batch & ED untuk etiket: dari ledger bila sudah diserahkan, selain itu usulan FEFO (batch yang akan diambil) di depo resep */
export async function etiketBatches(rxId, items) {
  const cfg = await getSettings();
  if (cfg.mode === 'off' || !items?.length) return {};
  const led = await q(`SELECT g.ref_id, b.batch_no, b.expiry::text AS expiry, -g.delta::float8 AS qty FROM inv.ledger g JOIN inv.batch b ON b.id = g.batch_id WHERE g.kind = 'DISPENSE' AND g.ref_type = 'RXITEM' AND g.ref_id = ANY($1::text[]) ORDER BY g.id`, [items.map(i => String(i.id))]);
  const out = {};
  for (const r of led) (out[r.ref_id] ||= []).push({ batch_no: r.batch_no, expiry: r.expiry, qty: r.qty, planned: false });
  const pending = items.filter(i => !out[i.id] && i.drug_id);
  if (!pending.length) return out;
  const rx = await one(`SELECT p.depo_id FROM cws.prescription p WHERE p.id = $1`, [rxId]);
  const depoId = rx?.depo_id || (await routeDepo(rxId, cfg))?.id;
  if (!depoId) return out;
  const stock = await q(`SELECT b.item_id, s.batch_id, b.batch_no, b.expiry::text AS expiry, s.qty::float8 AS qty, s.status, s.bin, b.created_at AS received_at FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id
    WHERE s.location_id = $1 AND b.item_id = ANY($2::uuid[]) AND s.qty > 0 AND s.status = 'RELEASED'`, [depoId, pending.map(i => i.drug_id)]);
  for (const it of pending) {
    const plan = fefoPlan(stock.filter(s => s.item_id === it.drug_id), Number(it.qty), { tiers: cfg.ed_tiers });
    if (plan.picks.length) out[it.id] = plan.picks.map(p => ({ batch_no: p.batch_no, expiry: p.expiry, qty: p.qty, planned: true }));
  }
  return out;
}

/* ---------- Beranda modul & dasbor mutu ---------- */
export async function boot(user) {
  const { ensureAnchor } = await import('./inv-integrity');
  await ensureAnchor(); // jangkar hash harian dibuat pada pemakaian pertama setiap hari (tanpa penjadwal)
  const [cfg, locs, c] = await Promise.all([getSettings(), locations(user), one(`SELECT
      (SELECT count(DISTINCT (location_id, batch_id)) FROM inv.stock WHERE status = 'QUARANTINE' AND qty > 0)::int AS quarantine,
      (SELECT count(*) FROM inv.transfer WHERE status IN ('REQUESTED', 'PICKING', 'PACKED', 'IN_TRANSIT'))::int AS transfers,
      (SELECT count(*) FROM inv.transfer WHERE status = 'IN_TRANSIT')::int AS in_transit,
      (SELECT count(*) FROM inv.pr WHERE status IN ('DRAFT'))::int AS pr_draft,
      (SELECT count(*) FROM inv.po WHERE status IN ('DRAFT', 'APPROVED', 'SENT', 'PARTIAL'))::int AS po_open,
      (SELECT count(*) FROM inv.fm_proposal WHERE status IN ('SUBMITTED', 'SCREENING', 'REVIEW'))::int AS proposals,
      (SELECT count(*) FROM inv.recall WHERE status = 'OPEN')::int AS recalls`)]);
  return { settings: { mode: cfg.mode, mode_label: MODES[cfg.mode], ed_tiers: cfg.ed_tiers, cold_range: cfg.cold_range, min_shelf_months: cfg.min_shelf_months, tat: cfg.tat, routing: cfg.routing, bcma: cfg.bcma, bud_facility: cfg.bud_facility, ekat_tol_pct: cfg.ekat_tol_pct }, locations: locs.rows, mine: locs.mine, counts: c, modes: MODES };
}

export async function qualityDashboard() {
  const cfg = await getSettings();
  const tiers = cfg.ed_tiers;
  const [ed, v, opn, writeoff, tat, cover, quarantine, priceGap, audit] = await Promise.all([
    one(`SELECT count(*) FILTER (WHERE b.expiry < d.today)::int AS expired, count(*) FILTER (WHERE b.expiry >= d.today AND b.expiry <= d.today + make_interval(months => $1))::int AS ed3,
        count(*) FILTER (WHERE b.expiry > d.today + make_interval(months => $1) AND b.expiry <= d.today + make_interval(months => $2))::int AS ed6,
        count(*) FILTER (WHERE b.expiry > d.today + make_interval(months => $2) AND b.expiry <= d.today + make_interval(months => $3))::int AS ed12
      FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id, (SELECT (now() AT TIME ZONE 'Asia/Jakarta')::date AS today) d
      WHERE s.qty > 0 AND s.status = 'RELEASED' AND l.kind <> 'TRANSIT'`, [tiers[2], tiers[1], tiers[0]]),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE COALESCE((SELECT sum(s.qty) FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id JOIN inv.location l ON l.id = s.location_id
        WHERE b.item_id = a.item_id AND s.status = 'RELEASED' AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date AND l.kind <> 'TRANSIT'), 0) <= 0)::int AS zero
      FROM inv.item_attr a JOIN inv.v_item v ON v.item_id = a.item_id WHERE a.ven = 'V' AND v.is_active`),
    one(`SELECT COALESCE(sum(lines), 0)::int AS lines, COALESCE(sum(diff_lines), 0)::int AS diff, count(*)::int AS n, max(at) AS last_at FROM inv.opname WHERE at > now() - interval '90 days'`),
    one(`SELECT COALESCE(sum(-g.delta * b.unit_cost) FILTER (WHERE g.kind = 'DISPOSE'), 0)::float8 AS disposed, COALESCE(sum(g.delta * b.unit_cost) FILTER (WHERE g.kind = 'RECEIPT'), 0)::float8 AS received
      FROM inv.ledger g JOIN inv.batch b ON b.id = g.batch_id WHERE g.at > now() - interval '365 days'`),
    q(`SELECT (EXISTS (SELECT 1 FROM cws.prescription_item i WHERE i.prescription_id = p.id AND i.racik_no IS NOT NULL)) AS racik, EXTRACT(EPOCH FROM (p.dispensed_at - p.created_at)) / 60 AS minutes
      FROM cws.prescription p WHERE p.status = 'dispensed' AND p.dispensed_at > now() - interval '30 days' AND p.chemo_session_id IS NULL`),
    one(`SELECT count(DISTINCT i.id)::int AS lines, count(DISTINCT i.id) FILTER (WHERE EXISTS (SELECT 1 FROM inv.ledger g WHERE g.kind = 'DISPENSE' AND g.ref_type = 'RXITEM' AND g.ref_id = i.id::text))::int AS covered
      FROM cws.prescription_item i JOIN cws.prescription p ON p.id = i.prescription_id WHERE p.status = 'dispensed' AND p.dispensed_at > now() - interval '30 days' AND NOT i.excluded AND i.drug_id IS NOT NULL
        AND p.dispensed_at >= COALESCE((SELECT min(at) FROM inv.ledger WHERE kind = 'DISPENSE'), 'infinity')`),
    one(`SELECT count(DISTINCT (location_id, batch_id))::int AS n, COALESCE(max(EXTRACT(EPOCH FROM (now() - s.updated_at)) / 86400), 0)::int AS oldest_days FROM inv.stock s WHERE status = 'QUARANTINE' AND qty > 0`),
    one(`SELECT count(*)::int AS n FROM cws.drug d WHERE d.is_active AND NOT EXISTS (SELECT 1 FROM bil.item_price p WHERE p.kind = 'OBAT' AND p.item_code = d.code AND p.is_active)`).catch(() => ({ n: null })),
    auditVerify().catch(() => ({ ok: null, checked: 0 })),
  ]);
  const stat = (arr, limit) => { const n = arr.length; return { n, within: n ? Math.round(arr.filter(r => r.minutes <= limit).length / n * 100) : null, avg: n ? Math.round(arr.reduce((a, r) => a + Number(r.minutes), 0) / n) : null }; };
  const ready = stat(tat.filter(r => !r.racik), cfg.tat.ready), compound = stat(tat.filter(r => r.racik), cfg.tat.compound);
  return {
    mode: cfg.mode, ed, v_items: v, opname: { ...opn, accuracy: opn.lines ? Math.round((1 - opn.diff / opn.lines) * 1000) / 10 : null },
    writeoff: { ...writeoff, pct: writeoff.received > 0 ? Math.round(writeoff.disposed / writeoff.received * 1000) / 10 : null },
    tat: { ready, compound, target: cfg.tat }, coverage: { ...cover, pct: cover.lines ? Math.round(cover.covered / cover.lines * 100) : null }, quarantine, no_price: priceGap.n, audit,
  };
}

/* ---------- Teks etiket (signa) final dari apoteker ---------- */
export async function saveSignaFinal(user, ip, b) {
  const it = await one(`SELECT pi.id, pi.name, pi.signa, pi.signa_final, p.status, p.number FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id WHERE pi.id = $1`, [uid(b.item_id, 'item_id', 'Item resep')]);
  if (!it) throw bad('Item resep tidak ditemukan.', 'item_id', 404);
  if (!['ordered', 'verified'].includes(it.status)) throw bad('Teks etiket hanya dapat diubah sebelum obat diserahkan.', 'item_id', 409);
  const text = txt(b.text, 400);
  if (text && text.length < 5) throw bad('Teks etiket terlalu pendek.', 'text');
  await tx([[`UPDATE cws.prescription_item SET signa_final = $2, signa_final_by = $3, signa_final_at = now() WHERE id = $1`, [it.id, text || null, text ? user.id : null]],
    auditQ(user, ip, 'SIGNA_FINAL', 'rx_item', it.id, { signa: it.signa, final: it.signa_final }, { final: text || null }, `${it.number} · ${it.name}`)]);
  return { ok: true };
}
