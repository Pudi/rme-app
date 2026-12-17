import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { getSettings, auditQ, bad, uid, txt, isUuid } from './inv';
import { resolveDepo, coverage, buildUniverse, trace, cleanRule, normCtx, describeRule, sortRules, ruleMatches } from './inv-depo-calc';

/* Aturan depo (v0.107.0): resep → depo pelayanan secara otomatis menurut jenis kunjungan, jalur layanan (reguler/eksekutif/IGD), penjamin,
   poli/unit, ruang rawat, dan sitostatika. Tanpa aturan yang cocok → depo bawaan per jenis kunjungan (inv.setting.routing), seperti sebelumnya.
   Logika pencocokan murni ada di lib/inv-depo-calc.js (diuji tests/inv-depo.test.mjs). */

const RULE_COLS = `r.id, r.name, r.priority, r.depo_id, r.klass, r.line, r.payer, r.clinic, r.ward, r.chemo, r.note, r.is_active, r.updated_at`;
export async function listRules() {
  return q(`SELECT ${RULE_COLS}, l.code AS depo_code, l.name AS depo_name, l.is_active AS depo_active, l.dispense AS depo_dispense FROM inv.depo_rule r JOIN inv.location l ON l.id = r.depo_id ORDER BY r.priority, r.name`).catch(() => []);
}
const activeRules = () => q(`SELECT ${RULE_COLS} FROM inv.depo_rule r WHERE r.is_active ORDER BY r.priority, r.name`).catch(() => []);
const depoMaps = async () => {
  const rows = await q(`SELECT id, code, name, dispense FROM inv.location WHERE kind = 'DEPO' AND is_active`);
  return { depoById: new Map(rows.map(d => [d.id, d])), depoByCode: new Map(rows.map(d => [d.code, d])), rows };
};

/* Konteks resep dari data kunjungan (satu query untuk banyak resep) */
const CTX_SQL = `SELECT p.id AS rx_id, e.encounter_class AS klass, COALESCE(NULLIF(rg.service_line, ''), c.service_line, '') AS line, COALESCE(py.payer_group, '') AS payer_group, COALESCE(rg.payer_code, '') AS payer_code,
    COALESCE(e.service_type_code, rg.clinic_code, '') AS clinic, COALESCE(w.code, '') AS ward, (p.chemo_session_id IS NOT NULL) AS chemo
  FROM cws.prescription p JOIN reg.encounter e ON e.encounter_id = p.encounter_id LEFT JOIN reg.registration rg ON rg.registration_id = e.registration_id
  LEFT JOIN reg.payer py ON py.code = rg.payer_code LEFT JOIN reg.clinic c ON c.code = e.service_type_code
  LEFT JOIN LATERAL (SELECT wd.code FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward wd ON wd.ward_id = rm.ward_id
    WHERE a.encounter_id = e.encounter_id ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1) w ON true
  WHERE p.id = ANY($1::uuid[])`;
export async function rxContexts(ids) {
  const list = [...new Set((ids || []).filter(isUuid))];
  if (!list.length) return new Map();
  const rows = await q(CTX_SQL, [list]).catch(() => []);
  return new Map(rows.map(r => [r.rx_id, normCtx(r)]));
}

/* Depo untuk banyak resep sekaligus: Map rxId → { depo: {id,code,name}|null, via, rule } */
export async function resolveForRx(ids, cfg = null) {
  const [ctxs, rules, maps, c] = await Promise.all([rxContexts(ids), activeRules(), depoMaps(), cfg ? Promise.resolve(cfg) : getSettings()]);
  const out = new Map();
  for (const [id, ctx] of ctxs) out.set(id, { ...resolveDepo({ rules, routing: c.routing, ctx, depoById: maps.depoById, depoByCode: maps.depoByCode }), ctx });
  return out;
}
/* Satu resep → depo (id, code, name) atau null; dipakai dialog Serahkan, penyerahan, dan etiket */
export async function routeDepoRx(rxId, cfg = null) {
  if (!isUuid(rxId)) return null;
  const r = (await resolveForRx([rxId], cfg)).get(rxId);
  return r?.depo ? { id: r.depo.id, code: r.depo.code, name: r.depo.name, via: r.via, rule: r.rule } : null;
}

/* Tambahkan `depo` (+ alasan) ke baris antrean TRES; filter depo: '<id>' | 'mine' | 'none' */
export async function annotateQueue(rows, user, filter = '') {
  const m = await resolveForRx(rows.map(r => r.id));
  let mine = null;
  if (filter === 'mine' && !user?.group_is_system) { const a = await q('SELECT location_id FROM inv.user_location WHERE user_id = $1', [user.id]).catch(() => []); mine = new Set(a.map(x => x.location_id)); }
  const out = [];
  for (const r of rows) {
    const x = m.get(r.id);
    const depo = x?.depo ? { id: x.depo.id, code: x.depo.code, name: x.depo.name, via: x.via, rule: x.rule?.name || null } : null;
    if (filter === 'none' && depo) continue;
    if (isUuid(filter) && depo?.id !== filter) continue;
    if (filter === 'mine' && mine && mine.size && !(depo && mine.has(depo.id))) continue;
    out.push({ ...r, depo });
  }
  return out;
}

/* ---------- Pengelolaan aturan ---------- */
async function checkDepo(depoId) {
  const d = await one(`SELECT id, code, name, kind, dispense, is_active FROM inv.location WHERE id = $1`, [uid(depoId, 'depo_id', 'Depo')]);
  if (!d || d.kind !== 'DEPO' || !d.is_active) throw bad('Depo tujuan tidak ditemukan atau nonaktif.', 'depo_id', 404);
  if (!d.dispense) throw bad(`${d.name} bukan depo pelayanan resep (aktifkan "Depo pelayanan resep" di lokasi).`, 'depo_id');
  return d;
}
export async function saveRule(user, ip, b) {
  const c = cleanRule(b);
  if (!c.ok) throw bad(c.error, c.field);
  const depo = await checkDepo(b.depo_id);
  const cur = b.id ? await one('SELECT * FROM inv.depo_rule WHERE id = $1', [uid(b.id)]) : null;
  if (b.id && !cur) throw bad('Aturan tidak ditemukan.', 'id', 404);
  const id = cur?.id || randomUUID(), v = c.value;
  const dup = await one(`SELECT id FROM inv.depo_rule WHERE lower(name) = lower($1) AND id <> $2`, [v.name, id]);
  if (dup) throw bad('Nama aturan sudah dipakai.', 'name', 409);
  const q1 = cur
    ? [`UPDATE inv.depo_rule SET name = $2, priority = $3, depo_id = $4, klass = $5, line = $6, payer = $7, clinic = $8, ward = $9, chemo = $10, note = $11, is_active = $12, updated_at = now() WHERE id = $1`,
      [id, v.name, v.priority, depo.id, v.klass, v.line, v.payer, v.clinic, v.ward, v.chemo, v.note, b.is_active !== false]]
    : [`INSERT INTO inv.depo_rule (id, name, priority, depo_id, klass, line, payer, clinic, ward, chemo, note, is_active, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [id, v.name, v.priority, depo.id, v.klass, v.line, v.payer, v.clinic, v.ward, v.chemo, v.note, b.is_active !== false, user.id]];
  await tx([q1, auditQ(user, ip, cur ? 'DEPO_RULE_EDIT' : 'DEPO_RULE_ADD', 'depo_rule', id, cur && { name: cur.name, priority: cur.priority, depo_id: cur.depo_id, klass: cur.klass, line: cur.line, payer: cur.payer, clinic: cur.clinic, ward: cur.ward, chemo: cur.chemo, is_active: cur.is_active },
    { ...v, depo: depo.code, is_active: b.is_active !== false }, b.reason || '')]);
  return { ok: true, id };
}
export async function deleteRule(user, ip, b) {
  const cur = await one('SELECT * FROM inv.depo_rule WHERE id = $1', [uid(b.id)]);
  if (!cur) throw bad('Aturan tidak ditemukan.', 'id', 404);
  await tx([[`DELETE FROM inv.depo_rule WHERE id = $1`, [cur.id]], auditQ(user, ip, 'DEPO_RULE_DEL', 'depo_rule', cur.id, { name: cur.name, priority: cur.priority, klass: cur.klass, line: cur.line, payer: cur.payer, clinic: cur.clinic, ward: cur.ward }, null, txt(b.reason, 300))]);
  return { ok: true };
}

/* Semesta untuk pemeriksa cakupan & pilihan formulir */
export async function universe() {
  const [clinics, wards, payers] = await Promise.all([
    q(`SELECT code, name, service_line AS line FROM reg.clinic WHERE is_active ORDER BY sort_order, code`),
    q(`SELECT code, name FROM rwm.ward WHERE is_active ORDER BY code`).catch(() => []),
    q(`SELECT code, name, payer_group AS "group" FROM reg.payer WHERE is_active ORDER BY sort_order, code`)]);
  return { clinics, wards, payers };
}
export async function ruleAdmin() {
  const [rules, u, maps, cfg] = await Promise.all([listRules(), universe(), depoMaps(), getSettings()]);
  const cname = Object.fromEntries(u.clinics.map(c => [c.code.toUpperCase(), c.name])), wname = Object.fromEntries(u.wards.map(w => [w.code.toUpperCase(), w.name]));
  const cov = coverage({ rules: rules.filter(r => r.is_active && r.depo_active), routing: cfg.routing, universe: buildUniverse(u), depoById: maps.depoById, depoByCode: maps.depoByCode });
  const names = Object.fromEntries(maps.rows.map(d => [d.id, d.code]));
  return { rules: rules.map(r => ({ ...r, summary: describeRule(r, { clinicName: cname, wardName: wname }), hits: cov.hits[r.id] || 0, unused: r.is_active && r.depo_active && !cov.hits[r.id] })), universe: u,
    coverage: { total: cov.total, covered: cov.covered, cells: cov.cells.map(c => ({ ...c, depos: c.depos.map(d => ({ ...d, code: names[d.id] || '?' })) })) }, depos: maps.rows.filter(d => d.dispense), routing: cfg.routing };
}

/* Simulator: konteks isian pengguna (atau nomor resep nyata) → depo + jejak aturan */
export async function simulate(b) {
  let ctx = b;
  if (b.rx_number) {
    const rx = await one(`SELECT id FROM cws.prescription WHERE number = $1`, [txt(b.rx_number, 40)]);
    if (!rx) throw bad('Nomor resep tidak ditemukan.', 'rx_number', 404);
    ctx = (await rxContexts([rx.id])).get(rx.id) || {};
  }
  const [rules, maps, cfg] = await Promise.all([activeRules(), depoMaps(), getSettings()]);
  const r = resolveDepo({ rules, routing: cfg.routing, ctx, depoById: maps.depoById, depoByCode: maps.depoByCode });
  const names = Object.fromEntries(maps.rows.map(d => [d.id, `${d.code} · ${d.name}`]));
  return { ctx: normCtx(ctx), depo: r.depo ? { id: r.depo.id, code: r.depo.code, name: r.depo.name } : null, via: r.via, rule: r.rule,
    trace: trace(rules.filter(x => maps.depoById.has(x.depo_id)), ctx).map(t => ({ ...t, depo: names[t.depo_id] || '' })) };
}
export { sortRules, ruleMatches };
