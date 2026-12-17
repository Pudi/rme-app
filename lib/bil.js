import 'server-only';
import { q, one, tx } from './db';
import { can } from './access';
import { WlError, authorizeEncounter } from './worklist';
import { episodes, scopeOf } from './mpp';
import { BIL_DEFAULTS } from '../scripts/bil-schema.mjs';
import { buildLines, totalsOf, capState, jkDate, payerScope, GOODS_KINDS, KINDS } from './bil-calc';

/* Biaya Pasien / Kasir-Billing: pemuat data + aksi. Perhitungan murni ada di lib/bil-calc.js.
   Satu jalur hitung untuk semua tampilan (chip header EHR, rincian, kasir, dashboard MPP) → total selalu sama di mana pun. */

export const MENU = { kasir: 'svc.kasir.biaya', mppCost: 'svc.mpp.cost', ehrCost: 'svc.rekam_medis.worklist.cost', master: 'master.services.tarif' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const num = v => { const n = Number(String(v ?? '').replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : NaN; };
const ymd = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const code = v => txt(v, 60).toUpperCase().replace(/\s+/g, '-');
const logQ = (actor, enc, entity, key, action, detail) => [`INSERT INTO bil.log (encounter_id, entity, entity_key, action, detail, actor_id) VALUES ($1,$2,$3,$4,$5,$6)`,
  [enc || null, entity, key == null ? null : String(key), action, detail ? JSON.stringify(detail) : null, actor?.id ?? null]];

/* ---------- Pengaturan ---------- */
export async function getSettings() {
  const r = await one('SELECT config FROM bil.setting WHERE id = 1').catch(() => null);
  const c = r?.config || {};
  return { ...BIL_DEFAULTS, ...c, auto: { ...BIL_DEFAULTS.auto, ...(c.auto || {}) }, accommodation: { ...BIL_DEFAULTS.accommodation, ...(c.accommodation || {}) }, vent_items: { ...BIL_DEFAULTS.vent_items, ...(c.vent_items || {}) } };
}
export async function saveSettings(user, b) {
  const cur = await getSettings();
  const bool = (v, d) => (v === undefined ? d : v === true || v === 'true' || v === 1);
  const itemCode = (v, d) => (v === undefined ? d : code(v));
  const next = {
    ...cur,
    fallback_schedule: b.fallback_schedule === undefined ? cur.fallback_schedule : code(b.fallback_schedule),
    auto: Object.fromEntries(Object.keys(BIL_DEFAULTS.auto).map(k => [k, bool(b.auto?.[k], cur.auto[k])])),
    visite_item: itemCode(b.visite_item, cur.visite_item), rj_item: itemCode(b.rj_item, cur.rj_item), igd_item: itemCode(b.igd_item, cur.igd_item),
    accommodation: Object.fromEntries(Object.keys(BIL_DEFAULTS.accommodation).map(k => [k, itemCode(b.accommodation?.[k], cur.accommodation[k])])),
    vent_items: Object.fromEntries(Object.keys(BIL_DEFAULTS.vent_items).map(k => [k, itemCode(b.vent_items?.[k], cur.vent_items[k])])),
    warn_pct: Math.max(50, Math.min(100, Number(b.warn_pct ?? cur.warn_pct) || cur.warn_pct)),
  };
  await tx([[`INSERT INTO bil.setting (id, config, updated_by, updated_at) VALUES (1, $1, $2, now()) ON CONFLICT (id) DO UPDATE SET config = $1, updated_by = $2, updated_at = now()`, [JSON.stringify(next), user.id]],
    logQ(user, null, 'setting', 1, 'update', next)]);
  bookCache = null;
  return next;
}

/* ---------- Buku harga: Master Tarif (hcs.*) + harga obat/BMHP, di-cache 30 detik per instance ---------- */
let bookCache = null;
async function loadBook(s) {
  if (bookCache && Date.now() - bookCache.at < 30_000 && bookCache.fb === s.fallback_schedule) return bookCache.book;
  const schedules = await q(`SELECT id, code, name, payer_scope, status, effective_from::text AS ef, effective_to::text AS et, is_assumption, (approved_at IS NOT NULL) AS approved
    FROM hcs.tariff_schedule WHERE status = 'ACTIVE' OR (status = 'ARCHIVED' AND approved_at IS NOT NULL) OR code = $1`, [s.fallback_schedule || '']);
  const [tariffs, procs, services, prices, maps] = await Promise.all([
    schedules.length ? q(`SELECT schedule_id, item_type, item_code, class_code, total::float8 AS total FROM hcs.tariff WHERE schedule_id = ANY($1::uuid[])`, [schedules.map(x => x.id)]) : [],
    q(`SELECT code, name, charge_unit, cito_allowed, icd9cm, care_settings, kind, sort_order FROM hcs.procedure WHERE is_active`),
    q(`SELECT code, name, charge_unit, clinic_code FROM hcs.service WHERE is_active`),
    q(`SELECT kind, item_code, price::float8 AS price, effective_from::text AS ef FROM bil.item_price WHERE is_active ORDER BY effective_from DESC`),
    q(`SELECT src_code, item_type, item_code FROM bil.item_map`),
  ]);
  const rows = new Map();
  for (const t of tariffs) { const k = `${t.schedule_id}|${t.item_type}|${t.item_code}`; (rows.get(k) || rows.set(k, {}).get(k))[t.class_code] = t.total; }
  const official = schedules.filter(x => x.status === 'ACTIVE' || (x.status === 'ARCHIVED' && x.approved));
  const fb = s.fallback_schedule ? schedules.find(x => x.code === s.fallback_schedule) : null;
  const procMap = new Map(procs.map(p => [p.code, p]));
  const svcMap = new Map(services.map(p => [p.code, p]));
  const byIcd9 = new Map();
  for (const p of procs) for (const c of p.icd9cm || []) (byIcd9.get(c) || byIcd9.set(c, []).get(c)).push(p);
  const goods = new Map();
  for (const p of prices) (goods.get(`${p.kind}|${p.item_code}`) || goods.set(`${p.kind}|${p.item_code}`, []).get(`${p.kind}|${p.item_code}`)).push(p);
  const mapBy = new Map(maps.map(m => [m.src_code, m]));
  const find = (sch, type, c, classes) => {
    const r = rows.get(`${sch.id}|${type}|${c}`);
    if (!r) return null;
    const k = classes.find(x => r[x] != null);
    return k ? { total: r[k], class_used: k, schedule_code: sch.code } : null;
  };
  const book = {
    cito_pct: (await one(`SELECT (config->>'cito_pct')::float8 AS v FROM hcs.setting WHERE id = 1`).catch(() => null))?.v ?? 25,
    schedules, fallback: fb, official: official.length,
    tariff(type, c, date, scope, classes) {
      const eff = official.filter(x => x.ef <= date && (!x.et || x.et >= date) && [scope, 'UMUM'].includes(x.payer_scope))
        .sort((a, b) => (b.payer_scope === scope) - (a.payer_scope === scope) || b.ef.localeCompare(a.ef));
      for (const sch of eff) { const f = find(sch, type, c, classes); if (f) return { ...f, estimate: false }; }
      if (fb) { const f = find(fb, type, c, classes); if (f) return { ...f, estimate: true }; }
      return null;
    },
    meta: (type, c) => (type === 'LAYANAN' ? svcMap.get(c) : procMap.get(c)) || null,
    clinicService: cc => (cc ? services.find(x => x.clinic_code === cc) || null : null),
    procByIcd9(icd, setting) {
      const all = (byIcd9.get(icd) || []).filter(p => p.kind !== 'ADMINISTRASI');
      if (!all.length) return null;
      const ok = all.filter(p => (p.care_settings || []).includes(setting));
      const pool = (ok.length ? ok : all).slice().sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name));
      return { proc: pool[0], ambiguous: pool.length, settingMismatch: !ok.length };
    },
    serviceMap(src) { const m = mapBy.get(src); if (m) return m; return procMap.has(src) ? { item_type: 'TINDAKAN', item_code: src } : null; },
    goods(kind, c, date) { const l = goods.get(`${kind}|${c}`); if (!l) return null; return l.find(x => x.ef <= date) || l[l.length - 1]; },
    goodsAny(c, date) { for (const k of Object.keys(GOODS_KINDS)) { const g = this.goods(k, c, date); if (g) return g; } return null; },
  };
  bookCache = { at: Date.now(), fb: s.fallback_schedule, book };
  return book;
}

/* ---------- Pemuat episode: satu rangkaian kueri untuk SEMUA episode yang diminta ---------- */
export async function ledgers(encIds, { settings = null } = {}) {
  const ids = [...new Set(encIds)].filter(x => UUID.test(String(x)));
  const out = new Map();
  if (!ids.length) return out;
  const s = settings || await getSettings();
  const [book, encs, asg, procs, orders, resp, rx, manual, excl, caps, pRx, pOrd] = await Promise.all([
    loadBook(s),
    q(`SELECT e.encounter_id, e.encounter_number, e.patient_id, e.encounter_class, e.service_type_code, e.status, e.period_start, e.period_end, e.created_at, r.payer_code, r.arrival_at, r.registered_at,
        py.name AS payer_name, py.payer_group, p.full_name, p.mrn
       FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.payer py ON py.code = r.payer_code
       WHERE e.encounter_id = ANY($1::uuid[])`, [ids]),
    q(`SELECT a.encounter_id, a.assignment_id, a.status, a.started_at, a.ended_at, a.end_reason, w.care_type, COALESCE(rm.class_code, w.class_code) AS class_code, w.name AS ward_name, b.label AS bed_label
       FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
       WHERE a.encounter_id = ANY($1::uuid[]) AND COALESCE(a.end_reason, '') <> 'cancel' ORDER BY a.started_at`, [ids]),
    q(`SELECT id, encounter_id, code, display, created_at FROM cws.diagnosis WHERE encounter_id = ANY($1::uuid[]) AND status = 'active' AND code_system = 'ICD-9-CM'`, [ids]),
    q(`SELECT i.id AS item_id, o.encounter_id, i.service_code, i.name, o.ordered_at, o.priority FROM cws.service_order_item i JOIN cws.service_order o ON o.id = i.order_id
       WHERE o.encounter_id = ANY($1::uuid[]) AND o.status <> 'cancelled' AND i.status IN ('collected','received','in_progress','resulted','validated')`, [ids]),
    q(`SELECT id, encounter_id, kind, start_at, COALESCE(end_at, extubation_at) AS end_at FROM icu.resp_support WHERE encounter_id = ANY($1::uuid[]) AND status <> 'ENTERED_IN_ERROR'`, [ids]).catch(() => []),
    q(`SELECT pi.id AS item_id, rx.encounter_id, rx.number, rx.dispensed_at, rx.created_at, pi.name, pi.qty::float8 AS qty, pi.unit, dr.code AS drug_code
       FROM cws.prescription_item pi JOIN cws.prescription rx ON rx.id = pi.prescription_id LEFT JOIN cws.drug dr ON dr.id = pi.drug_id
       WHERE rx.encounter_id = ANY($1::uuid[]) AND rx.status = 'dispensed'`, [ids]),
    q(`SELECT c.*, c.qty::float8 AS qty, c.unit_price::float8 AS unit_price, c.amount::float8 AS amount, c.service_date::text AS service_date, u.nama AS by_name FROM bil.charge c LEFT JOIN users u ON u.id = c.created_by
       WHERE c.encounter_id = ANY($1::uuid[]) ORDER BY c.created_at`, [ids]),
    q(`SELECT encounter_id, line_key, reason FROM bil.exclusion WHERE encounter_id = ANY($1::uuid[])`, [ids]),
    q(`SELECT c.encounter_id, c.cbg_code, c.cbg_tariff::float8 AS cbg_tariff, c.note, c.updated_at, u.nama AS by_name FROM bil.cap c LEFT JOIN users u ON u.id = c.updated_by WHERE c.encounter_id = ANY($1::uuid[])`, [ids]),
    q(`SELECT encounter_id, count(*)::int AS n FROM cws.prescription WHERE encounter_id = ANY($1::uuid[]) AND status IN ('ordered','verified') GROUP BY encounter_id`, [ids]),
    q(`SELECT o.encounter_id, count(*)::int AS n FROM cws.service_order_item i JOIN cws.service_order o ON o.id = i.order_id
       WHERE o.encounter_id = ANY($1::uuid[]) AND o.status <> 'cancelled' AND i.status = 'pending' GROUP BY o.encounter_id`, [ids]),
  ]);
  const grp = rows => { const m = new Map(); for (const r of rows) (m.get(r.encounter_id) || m.set(r.encounter_id, []).get(r.encounter_id)).push(r); return m; };
  const [gA, gP, gO, gR, gX, gM, gE] = [grp(asg), grp(procs), grp(orders), grp(resp), grp(rx), grp(manual), grp(excl)];
  const capBy = new Map(caps.map(c => [c.encounter_id, c]));
  const pRxBy = new Map(pRx.map(r => [r.encounter_id, r.n])), pOrdBy = new Map(pOrd.map(r => [r.encounter_id, r.n]));
  const today = jkDate();
  for (const enc of encs) {
    const id = enc.encounter_id;
    const { lines, los } = buildLines({ enc, today, assignments: gA.get(id) || [], procs: gP.get(id) || [], orders: gO.get(id) || [], resp: gR.get(id) || [], rx: gX.get(id) || [],
      manual: gM.get(id) || [], exclusions: new Map((gE.get(id) || []).map(x => [x.line_key, x.reason])), settings: s, book });
    const totals = totalsOf(lines);
    const cap = capBy.get(id) || null;
    const active = !['finished', 'cancelled'].includes(enc.status);
    const basis = (totals.lines === 0 || (totals.total === 0 && totals.unpriced > 0)) ? 'KOSONG' : totals.is_estimate ? 'ESTIMASI' : 'RESMI';
    out.set(id, { encounter_id: id, enc, active, los, lines, totals, cap, cap_state: capState(totals.total, cap, s.warn_pct), basis,
      pending: { rx: pRxBy.get(id) || 0, orders: pOrdBy.get(id) || 0 }, payer_scope: payerScope(enc.payer_code) });
  }
  return out;
}

/* Gambaran basis tarif untuk ditampilkan di UI (resmi / estimasi simulasi / belum ada) */
export async function priceBasis() {
  const s = await getSettings(), book = await loadBook(s);
  const today = jkDate();
  const cur = book.schedules.filter(x => (x.status === 'ACTIVE' || (x.status === 'ARCHIVED' && x.approved)) && x.ef <= today && (!x.et || x.et >= today));
  return { official: cur.map(x => ({ code: x.code, name: x.name, scope: x.payer_scope })), fallback: book.fallback ? { code: book.fallback.code, name: book.fallback.name, is_assumption: book.fallback.is_assumption } : null,
    mode: cur.length ? 'RESMI' : book.fallback ? 'ESTIMASI' : 'KOSONG' };
}

/* ---------- Otorisasi per episode ----------
   Baca: Kasir/Billing (hak menu) · MPP dalam cakupannya · petugas klinis yang boleh membuka EHR episode itu (bukan Break Glass) khusus pasien UMUM.
   Tulis (entri biaya): hak tulis menu Kasir/Billing. */
export async function authorize(user, access, encId, { write = false } = {}) {
  if (!UUID.test(String(encId || ''))) throw new WlError('Episode tidak ditemukan.', 404);
  const c = (m, a = 'read') => can(access, m, a);
  if (write) { if (!c(MENU.kasir, 'write')) throw new WlError('Anda tidak memiliki kewenangan menginput biaya pasien.', 403, { code: 'ACC-403' }); return { via: 'kasir' }; }
  if (c(MENU.kasir)) return { via: 'kasir' };
  if (c(MENU.mppCost)) {
    const scope = await scopeOf(user, access);
    const { rows } = await episodes({ encounterId: encId });
    const r = rows[0];
    if (r && (scope.full || r.team_ids?.includes(user.id) || (r.ward_unit_id && scope.units.includes(r.ward_unit_id)))) return { via: 'mpp' };
  }
  if (c(MENU.ehrCost)) {
    // petugas klinis hanya melihat biaya pasien UMUM (yang menanggung sendiri); penjamin lain lewat Kasir/MPP
    const pay = await one(`SELECT r.payer_code FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id WHERE e.encounter_id = $1`, [encId]);
    if (pay && String(pay.payer_code || '').toUpperCase() === 'UMUM') {
      const a = await authorizeEncounter(user, encId);
      if (a.via !== 'break_glass') return { via: a.via };
    }
  }
  throw new WlError('Anda tidak memiliki akses ke biaya episode ini.', 403, { code: 'ACC-403' });
}

/* Ringkas untuk chip & kartu: tanpa baris rinci */
export function brief(L) {
  const { enc } = L;
  return { encounter_id: L.encounter_id, active: L.active, payer_code: enc.payer_code, payer: enc.payer_name || enc.payer_code, payer_group: enc.payer_group, total: L.totals.total, by_cat: L.totals.by_cat,
    unpriced: L.totals.unpriced, check: L.totals.check, basis: L.basis, is_estimate: L.totals.is_estimate, los: L.los, cap: L.cap_state, pending: L.pending, lines: L.totals.lines };
}
export async function detail(user, access, encId) {
  const au = await authorize(user, access, encId);
  const L = (await ledgers([encId])).get(encId);
  if (!L) throw new WlError('Episode tidak ditemukan.', 404);
  const [basis, settings] = await Promise.all([priceBasis(), getSettings()]);
  const { enc } = L;
  return { ...brief(L), lines: L.lines, totals: L.totals, cap_row: L.cap, encounter: { encounter_number: enc.encounter_number, class: enc.encounter_class, status: enc.status, name: enc.full_name, mrn: enc.mrn, period_start: enc.period_start, period_end: enc.period_end },
    price_basis: basis, warn_pct: settings.warn_pct,
    can: { write: can(access, MENU.kasir, 'write'), cap: can(access, MENU.kasir, 'write') || can(access, 'svc.mpp.census.claim', 'write'), via: au.via } };
}

/* ---------- Aksi pada satu episode ---------- */
async function encOr404(encId) {
  const e = await one(`SELECT e.encounter_id, e.status, e.period_start, e.created_at, e.encounter_class, r.payer_code, r.service_date::text AS service_date FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id WHERE e.encounter_id = $1`, [encId]);
  if (!e) throw new WlError('Episode tidak ditemukan.', 404);
  if (e.status === 'cancelled') throw new WlError('Episode dibatalkan; biaya tidak dapat ditambahkan.', 409);
  return e;
}
/* Kelas ruang terakhir episode (untuk memilih kolom kelas di matriks tarif) */
async function roomClass(encId) {
  const r = await one(`SELECT COALESCE(rm.class_code, w.class_code) AS k FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = $1 AND w.care_type <> 'igd' AND COALESCE(a.end_reason, '') <> 'cancel' ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1`, [encId]).catch(() => null);
  return r?.k || 'NONE';
}
/* Harga resmi suatu item untuk episode (dipakai entri & pratinjau). ctx dipakai ulang agar pencarian tidak memuat ulang buku harga. */
export async function priceFor(enc, { kind, item_code, date, cito = false }, ctx = null) {
  const s = ctx?.s || await getSettings(), book = ctx?.book || await loadBook(s);
  const scope = payerScope(enc.payer_code);
  const klass = ctx?.klass || await roomClass(enc.encounter_id);
  const classes = [...new Set([klass, 'NONE', s.base_class])];
  if (kind === 'TINDAKAN' || kind === 'LAYANAN') {
    const t = book.tariff(kind, item_code, date, scope, classes);
    if (!t) return null;
    const meta = book.meta(kind, item_code);
    const bump = cito && kind === 'TINDAKAN' && meta?.cito_allowed !== false ? 1 + (book.cito_pct || 0) / 100 : 1;
    return { unit_price: Math.round(t.total * bump * 100) / 100, class_used: t.class_used, schedule_code: t.schedule_code, estimate: t.estimate, meta, source: 'TARIF' };
  }
  const g = book.goods(kind, item_code, date);
  return g ? { unit_price: g.price, source: 'HARGA', meta: null } : null;
}

export async function addCharge(user, encId, b) {
  const enc = await encOr404(encId);
  const kind = Object.keys(KINDS).includes(b.kind) ? b.kind : null;
  if (!kind) throw new WlError('Pilih jenis biaya.', 400, { field: 'kind' });
  const qty = num(b.qty);
  if (!(qty > 0) || qty > 9999) throw new WlError('Jumlah harus lebih dari 0.', 400, { field: 'qty' });
  const today = jkDate();
  const date = ymd(b.service_date) || today;
  if (date > today) throw new WlError('Tanggal pelayanan tidak boleh di masa depan.', 400, { field: 'service_date' });
  const floor = (enc.period_start ? jkDate(enc.period_start) : enc.service_date) || null;
  if (floor && date < floor) throw new WlError(`Tanggal pelayanan tidak boleh sebelum episode dimulai (${floor}).`, 400, { field: 'service_date' });
  const itemCode = b.item_code ? code(b.item_code) : null;
  let name = txt(b.name, 300), unit = txt(b.unit, 20), cito = false;
  let price = null, source = 'MANUAL', schedule = null, klass = null, estimate = false;
  const note = txt(b.note, 300);
  if (kind === 'TINDAKAN' || kind === 'LAYANAN') {
    if (!itemCode) throw new WlError('Pilih item dari Master Tarif.', 400, { field: 'item_code' });
    const meta = (await loadBook(await getSettings())).meta(kind, itemCode);
    if (!meta) throw new WlError('Item tidak ditemukan di Master Tarif.', 404, { field: 'item_code' });
    cito = b.cito === true && kind === 'TINDAKAN';
    price = await priceFor(enc, { kind, item_code: itemCode, date, cito });
    if (!price) throw new WlError(`${meta.name} belum memiliki tarif di Master Tarif. Isi tarifnya dulu di menu Tarif, atau catat sebagai biaya "Lain-lain" dengan harga manual.`, 422, { code: 'BIL-NOTARIF', field: 'item_code' });
    name = meta.name; unit = unit || ({ TINDAKAN: 'tindakan', KUNJUNGAN: 'kunjungan', HARI: 'hari', JAM: 'jam', SESI: 'sesi', PAKET: 'paket' }[meta.charge_unit] || '');
    source = 'TARIF'; schedule = price.schedule_code; klass = price.class_used; estimate = price.estimate;
  } else {
    if (!name) throw new WlError('Nama biaya wajib diisi.', 400, { field: 'name' });
    if (itemCode && (kind === 'OBAT' || kind === 'ALKES')) price = await priceFor(enc, { kind: kind === 'ALKES' ? 'ALKES' : 'OBAT', item_code: itemCode, date })
      || (kind === 'ALKES' ? await priceFor(enc, { kind: 'BHP', item_code: itemCode, date }) : null);
    if (price) source = 'HARGA';
    const manual = num(b.unit_price);
    if (b.unit_price !== undefined && b.unit_price !== '' && Number.isFinite(manual)) {
      if (manual < 0 || manual > 5e9) throw new WlError('Harga satuan tidak wajar.', 400, { field: 'unit_price' });
      if (!price || Math.round(manual * 100) !== Math.round(price.unit_price * 100)) {
        if (price && note.length < 5) throw new WlError('Harga berbeda dari harga master — tulis alasan di catatan (min. 5 huruf).', 400, { field: 'note' });
        price = { unit_price: manual }; source = 'MANUAL';
      }
    }
    if (!price) throw new WlError('Harga satuan belum ada. Isi harga satuan.', 400, { field: 'unit_price' });
  }
  const id = crypto.randomUUID();
  const [rows] = await tx([[`INSERT INTO bil.charge (id, encounter_id, service_date, kind, item_code, name, qty, unit, unit_price, cito, price_source, schedule_code, class_code, estimate, note, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`, [id, encId, date, kind, itemCode, name, qty, unit, price.unit_price, cito, source, schedule, klass, estimate, note, user.id]],
    logQ(user, encId, 'charge', id, 'add', { kind, item_code: itemCode, name, qty, unit_price: price.unit_price, source, date })]);
  return { id: rows[0].id };
}

export async function voidCharge(user, encId, id, reason) {
  const why = txt(reason, 300);
  if (why.length < 5) throw new WlError('Tulis alasan pembatalan (min. 5 huruf).', 400, { field: 'reason' });
  const c = await one(`SELECT id, status FROM bil.charge WHERE id = $1 AND encounter_id = $2`, [id, encId]);
  if (!c) throw new WlError('Baris biaya tidak ditemukan.', 404);
  if (c.status === 'VOID') throw new WlError('Baris biaya sudah dibatalkan.', 409);
  await tx([[`UPDATE bil.charge SET status = 'VOID', void_reason = $2, voided_by = $3, voided_at = now() WHERE id = $1`, [id, why, user.id]], logQ(user, encId, 'charge', id, 'void', { reason: why })]);
}
export async function setExclusion(user, encId, key, reason, exclude = true) {
  const k = txt(key, 120);
  if (!/^(AKM|VIS|KUN|TDK|VEN|PNJ|RSP):/.test(k)) throw new WlError('Baris turunan tidak valid.', 400);
  if (exclude) {
    const why = txt(reason, 300);
    if (why.length < 5) throw new WlError('Tulis alasan baris tidak ditagihkan (min. 5 huruf).', 400, { field: 'reason' });
    await tx([[`INSERT INTO bil.exclusion (encounter_id, line_key, reason, excluded_by) VALUES ($1,$2,$3,$4) ON CONFLICT (encounter_id, line_key) DO UPDATE SET reason = $3, excluded_by = $4, excluded_at = now()`, [encId, k, why, user.id]],
      logQ(user, encId, 'exclusion', k, 'exclude', { reason: why })]);
  } else await tx([[`DELETE FROM bil.exclusion WHERE encounter_id = $1 AND line_key = $2`, [encId, k]], logQ(user, encId, 'exclusion', k, 'include', null)]);
}
export async function setCap(user, encId, b) {
  await encOr404(encId);
  const t = num(b.cbg_tariff);
  if (b.cbg_tariff === '' || b.cbg_tariff == null) {
    await tx([[`DELETE FROM bil.cap WHERE encounter_id = $1`, [encId]], logQ(user, encId, 'cap', encId, 'clear', null)]);
    return;
  }
  if (!(t >= 0) || t > 5e9) throw new WlError('Tarif INA-CBG harus angka ≥ 0.', 400, { field: 'cbg_tariff' });
  const cbg = txt(b.cbg_code, 20).toUpperCase();
  await tx([[`INSERT INTO bil.cap (encounter_id, cbg_code, cbg_tariff, note, updated_by) VALUES ($1,$2,$3,$4,$5)
      ON CONFLICT (encounter_id) DO UPDATE SET cbg_code = $2, cbg_tariff = $3, note = $4, updated_by = $5, updated_at = now()`, [encId, cbg, t, txt(b.note, 300), user.id]],
    logQ(user, encId, 'cap', encId, 'set', { cbg_code: cbg, cbg_tariff: t })]);
}

/* ---------- Pencarian item untuk entri (Master Tarif + harga barang + formularium) ---------- */
export async function searchCatalog(encId, term) {
  const t = txt(term, 60);
  if (t.length < 2) return [];
  const enc = await encOr404(encId);
  const like = `%${t}%`, date = jkDate();
  const sx = await getSettings();
  const pc = { s: sx, book: await loadBook(sx), klass: await roomClass(encId) };
  const [hcs, goods, drugs] = await Promise.all([
    q(`(SELECT 'TINDAKAN' AS kind, code, name, kind AS category, charge_unit FROM hcs.procedure WHERE is_active AND (name ILIKE $1 OR code ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(icd9cm) x WHERE x ILIKE $1)) ORDER BY sort_order, name LIMIT 8)
       UNION ALL (SELECT 'LAYANAN', code, name, category, charge_unit FROM hcs.service WHERE is_active AND (name ILIKE $1 OR code ILIKE $1) ORDER BY sort_order, name LIMIT 5)`, [like]),
    q(`SELECT DISTINCT ON (kind, item_code) kind, item_code AS code, name, unit FROM bil.item_price WHERE is_active AND (name ILIKE $1 OR item_code ILIKE $1) ORDER BY kind, item_code, effective_from DESC LIMIT 8`, [like]),
    q(`SELECT code, name, unit FROM cws.drug WHERE is_active AND (name ILIKE $1 OR code ILIKE $1) ORDER BY name LIMIT 6`, [like]).catch(() => []),
  ]);
  const out = [];
  for (const r of hcs) {
    const p = await priceFor(enc, { kind: r.kind, item_code: r.code, date }, pc).catch(() => null);
    out.push({ kind: r.kind, code: r.code, name: r.name, category: r.category, unit: ({ TINDAKAN: 'tindakan', KUNJUNGAN: 'kunjungan', HARI: 'hari', JAM: 'jam', SESI: 'sesi', PAKET: 'paket' }[r.charge_unit] || ''), unit_price: p?.unit_price ?? null,
      class_used: p?.class_used || null, estimate: !!p?.estimate, cito_allowed: r.kind === 'TINDAKAN' });
  }
  const seen = new Set();
  for (const g of goods) { seen.add(`${g.kind === 'BHP' ? 'ALKES' : g.kind}|${g.code}`); const p = await priceFor(enc, { kind: g.kind, item_code: g.code, date }, pc).catch(() => null); out.push({ kind: g.kind === 'BHP' ? 'ALKES' : g.kind, code: g.code, name: g.name, unit: g.unit, unit_price: p?.unit_price ?? null, category: GOODS_KINDS[g.kind] }); }
  for (const d of drugs) if (!seen.has(`OBAT|${d.code}`)) out.push({ kind: 'OBAT', code: d.code, name: d.name, unit: d.unit, unit_price: null, category: 'Formularium (harga belum diisi)' });
  return out;
}

/* ---------- Master: harga obat/BMHP & pemetaan penunjang (dikelola di Master Tarif) ---------- */
export async function listPrices({ q: s = '', kind = '', missing = '' } = {}) {
  const t = txt(s, 60);
  const rows = await q(`SELECT DISTINCT ON (p.kind, p.item_code) p.id, p.kind, p.item_code, p.name, p.unit, p.price::float8 AS price, p.effective_from::text AS effective_from, p.is_active, p.note, p.source
    FROM bil.item_price p WHERE ($1 = '' OR p.name ILIKE $2 OR p.item_code ILIKE $2) AND ($3 = '' OR p.kind = $3) ORDER BY p.kind, p.item_code, p.effective_from DESC LIMIT 500`, [t, `%${t}%`, txt(kind, 6)]);
  let noPrice = [];
  if (missing === '1') noPrice = await q(`SELECT d.code AS item_code, d.name, d.unit, 'OBAT' AS kind FROM cws.drug d WHERE d.is_active AND NOT EXISTS (SELECT 1 FROM bil.item_price p WHERE p.kind = 'OBAT' AND p.item_code = d.code AND p.is_active)
      AND ($1 = '' OR d.name ILIKE $2 OR d.code ILIKE $2) ORDER BY d.name LIMIT 300`, [t, `%${t}%`]);
  const total = await one(`SELECT count(*) FILTER (WHERE kind = 'OBAT')::int AS obat, count(*) FILTER (WHERE kind <> 'OBAT')::int AS lain FROM (SELECT DISTINCT kind, item_code FROM bil.item_price WHERE is_active) x`);
  const drugs = await one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM bil.item_price p WHERE p.kind = 'OBAT' AND p.item_code = d.code AND p.is_active))::int AS no_price FROM cws.drug d WHERE d.is_active`).catch(() => ({ n: 0, no_price: 0 }));
  return { rows: missing === '1' ? noPrice : rows, summary: { priced_obat: total.obat, priced_other: total.lain, drugs: drugs.n, drugs_no_price: drugs.no_price } };
}
export async function savePrice(user, b) {
  const kind = Object.keys(GOODS_KINDS).includes(b.kind) ? b.kind : 'OBAT';
  const c = code(b.item_code), name = txt(b.name, 300), price = num(b.price);
  if (!c) throw new WlError('Kode barang wajib diisi.', 400, { field: 'item_code' });
  if (!(price >= 0) || price > 5e9) throw new WlError('Harga harus angka ≥ 0.', 400, { field: 'price' });
  const from = ymd(b.effective_from) || jkDate();
  if (kind === 'OBAT' && !name) { /* nama diambil dari formularium bila kosong */ }
  const nm = name || (await one('SELECT name FROM cws.drug WHERE code = $1', [c]).catch(() => null))?.name || c;
  await tx([[`INSERT INTO bil.item_price (kind, item_code, name, unit, price, effective_from, is_active, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6,true,$7,$8)
      ON CONFLICT (kind, item_code, effective_from) DO UPDATE SET name = $3, unit = $4, price = $5, is_active = true, note = $7, updated_by = $8, updated_at = now()`, [kind, c, nm, txt(b.unit, 20), price, from, txt(b.note, 300), user.id]],
    logQ(user, null, 'price', `${kind}:${c}`, 'save', { price, from })]);
  bookCache = null;
}
export async function importPrices(user, text) {
  // Baris: kode;harga[;satuan[;nama]] (pemisah ; , atau tab). Kode OBAT diambil dari formularium bila ada, selain itu dianggap BHP.
  const lines = String(text || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean).slice(0, 2000);
  let ok = 0; const bad = [];
  const drugs = new Map((await q('SELECT code, name, unit FROM cws.drug').catch(() => [])).map(d => [d.code.toUpperCase(), d]));
  const qs = [];
  for (const [i, l] of lines.entries()) {
    if (i === 0 && /kode/i.test(l) && /harga/i.test(l)) continue;
    const [c0, p0, u0, n0] = l.split(/[;\t,]/).map(x => x.trim());
    const c = code(c0), p = num(p0);
    if (!c || !(p >= 0)) { bad.push(`Baris ${i + 1}: kode/harga tidak valid`); continue; }
    const d = drugs.get(c);
    qs.push([`INSERT INTO bil.item_price (kind, item_code, name, unit, price, effective_from, is_active, source, updated_by) VALUES ($1,$2,$3,$4,$5,$6,true,'IMPOR',$7)
      ON CONFLICT (kind, item_code, effective_from) DO UPDATE SET price = $5, name = $3, unit = $4, is_active = true, updated_by = $7, updated_at = now()`, [d ? 'OBAT' : 'BHP', c, txt(n0, 300) || d?.name || c, txt(u0, 20) || d?.unit || '', p, jkDate(), user.id]]);
    ok++;
  }
  if (qs.length) await tx([...qs, logQ(user, null, 'price', 'import', 'import', { rows: ok })]);
  bookCache = null;
  return { saved: ok, errors: bad.slice(0, 20) };
}
export async function deactivatePrice(user, id) {
  const r = await one(`UPDATE bil.item_price SET is_active = false, updated_by = $2, updated_at = now() WHERE id = $1 RETURNING kind, item_code`, [id, user.id]);
  if (!r) throw new WlError('Harga tidak ditemukan.', 404);
  await q(...logQ(user, null, 'price', `${r.kind}:${r.item_code}`, 'deactivate', null));
  bookCache = null;
}

export async function listMappings() {
  const unmapped = await q(`SELECT s.code, s.name, s.category, count(i.id)::int AS used FROM cws.service s JOIN cws.service_order_item i ON i.service_code = s.code
    WHERE s.is_active AND NOT EXISTS (SELECT 1 FROM bil.item_map m WHERE m.src_code = s.code) AND NOT EXISTS (SELECT 1 FROM hcs.procedure p WHERE p.code = s.code AND p.is_active)
    GROUP BY s.code, s.name, s.category ORDER BY count(i.id) DESC, s.name LIMIT 200`);
  const mapped = await q(`SELECT m.src_code AS code, s.name, s.category, m.item_type, m.item_code, COALESCE(p.name, v.name) AS item_name FROM bil.item_map m LEFT JOIN cws.service s ON s.code = m.src_code
    LEFT JOIN hcs.procedure p ON m.item_type = 'TINDAKAN' AND p.code = m.item_code LEFT JOIN hcs.service v ON m.item_type = 'LAYANAN' AND v.code = m.item_code ORDER BY s.name LIMIT 500`);
  return { unmapped, mapped };
}
/* Cari item di Master Tarif (tindakan & layanan) untuk memetakan pemeriksaan penunjang / memilih kode di pengaturan */
export async function findTariffItems(term) {
  const t = txt(term, 60);
  if (t.length < 2) return [];
  const like = `%${t}%`;
  return q(`(SELECT 'TINDAKAN' AS item_type, code, name, kind AS category FROM hcs.procedure WHERE is_active AND (name ILIKE $1 OR code ILIKE $1) ORDER BY sort_order, name LIMIT 10)
    UNION ALL (SELECT 'LAYANAN', code, name, category FROM hcs.service WHERE is_active AND (name ILIKE $1 OR code ILIKE $1) ORDER BY sort_order, name LIMIT 6)`, [like]);
}
export async function saveMapping(user, b) {
  const src = code(b.src_code), item = code(b.item_code), type = b.item_type === 'LAYANAN' ? 'LAYANAN' : 'TINDAKAN';
  if (!src) throw new WlError('Pemeriksaan wajib dipilih.', 400, { field: 'src_code' });
  if (!item) { await tx([[`DELETE FROM bil.item_map WHERE src_code = $1`, [src]], logQ(user, null, 'map', src, 'clear', null)]); bookCache = null; return; }
  const ok = await one(type === 'LAYANAN' ? 'SELECT 1 FROM hcs.service WHERE code = $1' : 'SELECT 1 FROM hcs.procedure WHERE code = $1', [item]);
  if (!ok) throw new WlError('Item tarif tidak ditemukan di Master Tarif.', 404, { field: 'item_code' });
  await tx([[`INSERT INTO bil.item_map (src_code, item_type, item_code, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (src_code) DO UPDATE SET item_type = $2, item_code = $3, updated_by = $4, updated_at = now()`, [src, type, item, user.id]],
    logQ(user, null, 'map', src, 'set', { item_type: type, item_code: item })]);
  bookCache = null;
}
export async function scheduleOptions() { return q(`SELECT code, name, status, payer_scope, is_assumption FROM hcs.tariff_schedule WHERE status IN ('ACTIVE','DRAFT','ARCHIVED') ORDER BY (status = 'ACTIVE') DESC, effective_from DESC LIMIT 50`); }

/* ---------- Daftar pasien untuk Kasir/Billing (semua jenis kunjungan) ---------- */
export async function patientList({ q: s = '', status = 'active', type = '', payer = '', page = 1, limit = 15 } = {}) {
  const t = txt(s, 60), lim = Math.min(50, Math.max(5, Number(limit) || 15));
  const st = ['active', 'done', 'all'].includes(status) ? status : 'active';
  const base = `FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.payer py ON py.code = r.payer_code
    LEFT JOIN reg.clinic c ON c.code = e.service_type_code
    LEFT JOIN LATERAL (SELECT w.name AS ward_name, b.label AS bed_label, w.care_type FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      WHERE a.encounter_id = e.encounter_id AND w.care_type <> 'igd' AND COALESCE(a.end_reason, '') <> 'cancel' ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1) loc ON true
    WHERE e.status <> 'cancelled'
      AND ($1 = '' OR p.full_name ILIKE $2 OR p.mrn ILIKE $2 OR e.encounter_number ILIKE $2 OR r.registration_number ILIKE $2)
      AND (($3 = 'all') OR ($3 = 'active' AND e.status <> 'finished') OR ($3 = 'done' AND e.status = 'finished' AND COALESCE(e.period_end, e.created_at) >= now() - interval '30 days'))
      AND ($4 = '' OR ($4 = 'RI' AND loc.ward_name IS NOT NULL) OR ($4 = 'IGD' AND e.encounter_class = 'EMER' AND loc.ward_name IS NULL) OR ($4 = 'RJ' AND e.encounter_class = 'AMB' AND loc.ward_name IS NULL))
      AND ($5 = '' OR r.payer_code = $5)`;
  const params = [t, `%${t}%`, st, txt(type, 3), txt(payer, 40)];
  const [{ n }, rows, payers] = await Promise.all([
    one(`SELECT count(*)::int AS n ${base}`, params),
    q(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, e.period_start, e.period_end, e.created_at, p.full_name, p.mrn, r.payer_code, py.name AS payer_name, c.name AS clinic_name, loc.ward_name, loc.bed_label
       ${base} ORDER BY (e.status <> 'finished') DESC, COALESCE(e.period_start, e.created_at) DESC LIMIT ${lim} OFFSET ${(Math.max(1, Number(page) || 1) - 1) * lim}`, params),
    q(`SELECT code, name FROM reg.payer ORDER BY sort_order, name`).catch(() => []),
  ]);
  const L = await ledgers(rows.map(r => r.encounter_id));
  return { items: rows.map(r => ({ ...r, ...brief(L.get(r.encounter_id)) , type: r.ward_name ? 'RI' : r.encounter_class === 'EMER' ? 'IGD' : 'RJ' })), total: n, page: Math.max(1, Number(page) || 1), limit: lim, payers };
}

/* ---------- Dashboard biaya riil MPP: pasien rawat inap AKTIF & TIDAK AKTIF (pulang) ---------- */
export async function mppBoard(user, access, { status = 'active', from = null, to = null, ward = '', building = '', payer = '', q: search = '', sort = 'cost', page = 1, limit = 15 } = {}) {
  const scope = await scopeOf(user, access);
  const showIdentity = can(access, 'svc.mpp.census');
  const inScope = r => scope.full || r.team_ids?.includes(scope.userId) || (r.ward_unit_id && scope.units.includes(r.ward_unit_id));
  const today = jkDate();
  const f = ymd(from) || new Date(Date.now() - 29 * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' }), tt = ymd(to) || today;
  const done = status === 'done';
  const { rows: all, ctx } = await episodes(done ? { active: false, from: f, to: tt } : { active: true });
  let rows = all; // agregat untuk seluruh pasien (seperti Dashboard MPP); identitas & tautan rinci hanya untuk pasien dalam cakupan pengguna
  const facets = {
    buildings: [...new Map(rows.filter(r => r.building_id).map(r => [r.building_id, { id: r.building_id, name: r.building_name }])).values()],
    wards: [...new Map(rows.filter(r => r.ward_id).map(r => [r.ward_id, { id: r.ward_id, name: r.ward_name, building_id: r.building_id }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    payers: [...new Map(rows.filter(r => r.payer_code).map(r => [r.payer_code, { code: r.payer_code, name: r.payer_name }])).values()],
  };
  if (building) rows = rows.filter(r => r.building_id === building);
  if (ward) rows = rows.filter(r => r.ward_id === ward);
  if (payer) rows = rows.filter(r => r.payer_code === payer);
  const needle = search.trim().toLowerCase();
  if (needle) rows = rows.filter(r => [r.full_name, r.mrn, r.encounter_number, r.dpjp_name, r.dx_code, r.dx_display, r.bed_label, r.ward_name].some(v => v && String(v).toLowerCase().includes(needle)));
  if (rows.length > 800) rows = rows.slice(0, 800);
  const settings = await getSettings();
  const L = await ledgers(rows.map(r => r.encounter_id), { settings });
  const items = rows.map(r => {
    const l = L.get(r.encounter_id);
    const b = l ? brief(l) : null;
    const total = b?.total || 0;
    const seen = showIdentity && inScope(r);
    return { encounter_id: r.encounter_id, full_name: seen ? r.full_name : (r.full_name || '').split(/\s+/).map(w => w[0]).join('.') + '.', mrn: seen ? r.mrn : '•••', masked: !seen,
      ward_name: r.ward_name, bed_label: r.bed_label, class_code: r.class_code, care_type: r.care_type, payer_code: r.payer_code, payer_name: r.payer_name, payer_group: r.payer_group,
      admitted_at: r.admitted_at, discharged_at: r.discharged_at, active: r.active, actual_los: r.actual_los, expected_los: r.expected_los, variance: r.variance, los_state: r.los_state,
      dpjp_name: r.dpjp_name, dx_code: r.dx_code, dx_display: r.dx_display, cp_name: r.cp_name, case_status: r.case_status,
      total, per_day: r.actual_los ? Math.round(total / r.actual_los) : total, by_cat: b?.by_cat, unpriced: b?.unpriced || 0, check: b?.check || 0, basis: b?.basis, is_estimate: !!b?.is_estimate, cap: b?.cap || null, pending: b?.pending };
  });
  const sum = a => a.reduce((n, x) => n + x.total, 0);
  const jkn = items.filter(i => i.payer_group === 'jkn' || i.payer_code === 'BPJS');
  const catTotals = {}, wardMap = new Map(), payerMap = new Map();
  for (const i of items) {
    for (const [k, v] of Object.entries(i.by_cat || {})) catTotals[k] = (catTotals[k] || 0) + v;
    const w = wardMap.get(i.ward_name || '-') || wardMap.set(i.ward_name || '-', { ward: i.ward_name || '-', n: 0, total: 0, los: 0 }).get(i.ward_name || '-');
    w.n++; w.total += i.total; w.los += i.actual_los;
    const p = payerMap.get(i.payer_name || i.payer_code || '-') || payerMap.set(i.payer_name || i.payer_code || '-', { payer: i.payer_name || i.payer_code || '-', n: 0, total: 0 }).get(i.payer_name || i.payer_code || '-');
    p.n++; p.total += i.total;
  }
  const sorters = {
    cost: (a, b) => b.total - a.total, perday: (a, b) => b.per_day - a.per_day, los: (a, b) => b.actual_los - a.actual_los, name: (a, b) => String(a.full_name).localeCompare(String(b.full_name), 'id'),
    ratio: (a, b) => (b.cap?.ratio ?? -1) - (a.cap?.ratio ?? -1) || b.total - a.total,
  };
  items.sort(sorters[sort] || sorters.cost);
  const lim = Math.min(100, Math.max(5, Number(limit) || 15)), total = items.length;
  const pg = Math.max(1, Math.min(Number(page) || 1, Math.max(1, Math.ceil(total / lim))));
  const capped = jkn.filter(i => i.cap);
  const basis = await priceBasis();
  return {
    status: done ? 'done' : 'active', period: done ? { from: f, to: tt } : null,
    kpi: { patients: total, total_cost: Math.round(sum(items)), avg_cost: total ? Math.round(sum(items) / total) : 0, avg_per_day: total ? Math.round(sum(items) / Math.max(1, items.reduce((n, x) => n + x.actual_los, 0))) : 0,
      max_cost: items.reduce((m, x) => Math.max(m, x.total), 0), unpriced_patients: items.filter(i => i.unpriced > 0).length, estimate_patients: items.filter(i => i.is_estimate).length,
      jkn_patients: jkn.length, jkn_capped: capped.length, jkn_no_cap: jkn.length - capped.length, over_cap: capped.filter(i => i.cap.state === 'OVER').length, warn_cap: capped.filter(i => i.cap.state === 'WARN').length,
      jkn_cost: Math.round(sum(jkn)), jkn_cap_total: Math.round(capped.reduce((n, i) => n + i.cap.cbg_tariff, 0)), jkn_capped_cost: Math.round(sum(capped)) },
    by_cat: Object.fromEntries(Object.entries(catTotals).map(([k, v]) => [k, Math.round(v)])),
    by_ward: [...wardMap.values()].map(w => ({ ...w, total: Math.round(w.total), avg: Math.round(w.total / w.n), avg_los: Math.round((w.los / w.n) * 10) / 10 })).sort((a, b) => b.total - a.total).slice(0, 10),
    by_payer: [...payerMap.values()].map(p => ({ ...p, total: Math.round(p.total) })).sort((a, b) => b.total - a.total),
    items: items.slice((pg - 1) * lim, pg * lim), total, page: pg, limit: lim, facets, price_basis: basis, warn_pct: settings.warn_pct, show_identity: showIdentity, synced_at: new Date().toISOString(), evaluated_at: ctx.cfg.last_eval,
  };
}
