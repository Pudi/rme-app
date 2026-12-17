/* SIM-Farmasi — aturan depo (v0.107.0): logika murni (tanpa DB/impor) agar dapat diuji otomatis dan dipakai klien.
   Satu aturan = kombinasi syarat → satu depo. Syarat kosong = "apa saja". Aturan diperiksa berurutan menurut prioritas
   (angka kecil lebih dulu), lalu yang lebih spesifik, lalu nama; aturan pertama yang cocok menang.
   Dimensi: jenis kunjungan (AMB/EMER/IMP), jalur layanan (reguler/eksekutif/igd), penjamin (kelompok atau kode), poli/unit (kode klinik),
   ruang rawat (kode bangsal), dan sesi kemoterapi. Bila tidak ada aturan yang cocok → depo bawaan per jenis kunjungan (pengaturan lama). */

export const KLASS = { AMB: 'Rawat jalan', EMER: 'IGD', IMP: 'Rawat inap' };
export const LINE = { reguler: 'Reguler (poli spesialis)', eksekutif: 'Eksekutif', igd: 'IGD' };
export const PAYER_GROUP = { umum: 'Umum / pribadi', jkn: 'BPJS Kesehatan (JKN)', asuransi: 'Asuransi lain', kso: 'KSO / perusahaan' };
export const CHEMO = { '': 'Semua resep', yes: 'Hanya sitostatika', no: 'Bukan sitostatika' };
const DIMS = ['klass', 'line', 'payer', 'clinic', 'ward'];

/* "AMB, EMER" | ['AMB'] → ['AMB','EMER'] (huruf besar, unik) */
export const toList = v => [...new Set((Array.isArray(v) ? v : String(v ?? '').split(/[,;\s]+/)).map(x => String(x).trim().toUpperCase()).filter(Boolean))];
export const listText = v => toList(v).join(',');

/* Konteks resep: { klass, line, payer_group, payer_code, clinic, ward, chemo } — nilai tidak diketahui = '' */
export function normCtx(c = {}) {
  return { klass: String(c.klass || '').toUpperCase(), line: String(c.line || '').toUpperCase(), payer_group: String(c.payer_group || '').toUpperCase(), payer_code: String(c.payer_code || '').toUpperCase(),
    clinic: String(c.clinic || '').toUpperCase(), ward: String(c.ward || '').toUpperCase(), chemo: !!c.chemo };
}

/* Alasan sebuah dimensi tidak cocok (null = cocok) — dipakai simulator "mengapa aturan ini dilewati" */
export function mismatch(rule, ctx0) {
  const ctx = normCtx(ctx0);
  const bad = [];
  const need = (field, label, has) => { const l = toList(rule[field]); if (l.length && !has(l)) bad.push(`${label} harus ${l.join(' / ')}`); };
  need('klass', 'Jenis kunjungan', l => l.includes(ctx.klass));
  need('line', 'Jalur layanan', l => l.includes(ctx.line));
  need('payer', 'Penjamin', l => l.includes(ctx.payer_group) || (ctx.payer_code && l.includes(ctx.payer_code)));
  need('clinic', 'Poli/unit', l => l.includes(ctx.clinic));
  need('ward', 'Ruang rawat', l => l.includes(ctx.ward));
  if (rule.chemo === 'yes' && !ctx.chemo) bad.push('hanya untuk sitostatika');
  if (rule.chemo === 'no' && ctx.chemo) bad.push('bukan untuk sitostatika');
  return bad.length ? bad : null;
}
export const ruleMatches = (rule, ctx) => rule.is_active !== false && !mismatch(rule, ctx);
export const specificity = rule => DIMS.filter(d => toList(rule[d]).length).length + (rule.chemo === 'yes' || rule.chemo === 'no' ? 1 : 0);
export const sortRules = rules => [...rules].sort((a, b) => (Number(a.priority) - Number(b.priority)) || (specificity(b) - specificity(a)) || String(a.name || '').localeCompare(String(b.name || ''), 'id'));

/* Aturan pertama yang cocok (setelah diurutkan) atau null */
export function pickRule(rules, ctx) { return sortRules(rules).find(r => ruleMatches(r, ctx)) || null; }

/* Rantai keputusan: aturan → depo bawaan (routing: { AMB, EMER, IMP, CHEMO } berisi KODE depo) → tidak ada.
   depoByCode/depoById: peta depo aktif. Mengembalikan { depo, via: 'rule'|'routing'|null, rule } */
export function resolveDepo({ rules = [], routing = {}, ctx: c0, depoById = new Map(), depoByCode = new Map() }) {
  const ctx = normCtx(c0);
  const rule = pickRule(rules.filter(r => depoById.get(r.depo_id)), ctx);
  if (rule) return { depo: depoById.get(rule.depo_id), via: 'rule', rule: { id: rule.id, name: rule.name, priority: rule.priority } };
  const key = ctx.chemo ? 'CHEMO' : ctx.klass === 'EMER' ? 'EMER' : ctx.klass === 'IMP' ? 'IMP' : 'AMB';
  const code = routing?.[key];
  const d = code ? depoByCode.get(code) : null;
  return d ? { depo: d, via: 'routing', rule: null } : { depo: null, via: null, rule: null };
}

/* Jejak simulator: setiap aturan berurutan + status (cocok/dilewati + alasan) dan pemenangnya */
export function trace(rules, ctx) {
  const sorted = sortRules(rules);
  const winner = sorted.find(r => ruleMatches(r, ctx));
  return sorted.map(r => ({ id: r.id, name: r.name, priority: r.priority, active: r.is_active !== false, depo_id: r.depo_id, win: winner?.id === r.id,
    match: r.is_active !== false && !mismatch(r, ctx), why: r.is_active === false ? ['aturan nonaktif'] : mismatch(r, ctx) || [] }));
}

/* Semesta konteks untuk pemeriksa cakupan: poli aktif (rawat jalan & IGD) × penjamin; bangsal × penjamin (rawat inap).
   universe = { clinics: [{code, line}], wards: [{code}], payers: [{code, group}] } */
export function buildUniverse({ clinics = [], wards = [], payers = [] }) {
  const out = [];
  const pays = payers.length ? payers : [{ code: '', group: '' }];
  for (const c of clinics) for (const p of pays) out.push({ klass: c.line === 'igd' ? 'EMER' : 'AMB', line: c.line, payer_group: p.group, payer_code: p.code, clinic: c.code, ward: '', chemo: false });
  for (const w of wards) for (const p of pays) out.push({ klass: 'IMP', line: '', payer_group: p.group, payer_code: p.code, clinic: '', ward: w.code, chemo: false });
  return out;
}

/* Cakupan: setiap konteks → depo (atau tidak ada). Hasil dikelompokkan per (jenis × jalur × penjamin):
   { total, covered, cells: [{ klass, line, payer_group, total, covered, uncovered: [kode…], depos: [{id,n}] }], unused: [aturan yang tidak pernah menang], hits: { [ruleId]: n } } */
export function coverage({ rules = [], routing = {}, universe = [], depoById = new Map(), depoByCode = new Map() }) {
  const cells = new Map(), hits = {};
  let covered = 0;
  for (const c of universe) {
    const r = resolveDepo({ rules, routing, ctx: c, depoById, depoByCode });
    const key = [c.klass, c.line, c.payer_group].join('|');
    const cell = cells.get(key) || { klass: c.klass, line: c.line, payer_group: c.payer_group, total: 0, covered: 0, uncovered: [], depos: new Map(), via: new Set() };
    cell.total++;
    const unit = c.clinic || c.ward;
    if (r.depo) { cell.covered++; covered++; cell.depos.set(r.depo.id, (cell.depos.get(r.depo.id) || 0) + 1); cell.via.add(r.via); if (r.rule) hits[r.rule.id] = (hits[r.rule.id] || 0) + 1; }
    else if (!cell.uncovered.includes(unit)) cell.uncovered.push(unit);
    cells.set(key, cell);
  }
  const list = [...cells.values()].map(c => ({ klass: c.klass, line: c.line, payer_group: c.payer_group, total: c.total, covered: c.covered, uncovered: c.uncovered, via: [...c.via],
    depos: [...c.depos].map(([id, n]) => ({ id, n })) }));
  const order = { AMB: 0, EMER: 1, IMP: 2 };
  list.sort((a, b) => (order[a.klass] - order[b.klass]) || String(a.line).localeCompare(b.line) || String(a.payer_group).localeCompare(b.payer_group));
  return { total: universe.length, covered, cells: list, hits, unused: rules.filter(r => r.is_active !== false && !hits[r.id]).map(r => r.id) };
}

/* Validasi masukan aturan (server & klien); mengembalikan { ok, error, value } */
export function cleanRule(b = {}) {
  const klass = toList(b.klass).filter(x => KLASS[x]), line = toList(b.line).map(x => x.toLowerCase()).filter(x => LINE[x]).map(x => x.toUpperCase());
  const asked = k => toList(b[k]);
  if (asked('klass').length !== klass.length) return { ok: false, error: 'Jenis kunjungan harus AMB, EMER, atau IMP.', field: 'klass' };
  if (asked('line').length !== line.length) return { ok: false, error: 'Jalur layanan harus reguler, eksekutif, atau igd.', field: 'line' };
  const name = String(b.name ?? '').trim().slice(0, 120);
  if (!name) return { ok: false, error: 'Nama aturan wajib diisi.', field: 'name' };
  const pri = Number(b.priority);
  if (!Number.isInteger(pri) || pri < 1 || pri > 999) return { ok: false, error: 'Prioritas harus bilangan bulat 1–999.', field: 'priority' };
  const chemo = ['yes', 'no'].includes(b.chemo) ? b.chemo : '';
  const lim = (k, n) => toList(b[k]).slice(0, n).join(',');
  return { ok: true, value: { name, priority: pri, klass: klass.join(','), line: line.join(','), payer: lim('payer', 10), clinic: lim('clinic', 40), ward: lim('ward', 40), chemo, note: String(b.note ?? '').trim().slice(0, 300) } };
}

/* Ringkasan satu aturan dalam kalimat (daftar & simulator) */
export function describeRule(r, { clinicName = {}, wardName = {} } = {}) {
  const parts = [];
  const k = toList(r.klass); if (k.length) parts.push(k.map(x => KLASS[x] || x).join(' / '));
  const l = toList(r.line); if (l.length) parts.push(l.map(x => LINE[x.toLowerCase()] || x).join(' / '));
  const p = toList(r.payer); if (p.length) parts.push(`penjamin ${p.map(x => PAYER_GROUP[x.toLowerCase()] || x).join(' / ')}`);
  const c = toList(r.clinic); if (c.length) parts.push(`poli ${c.map(x => clinicName[x] || x).join(', ')}`);
  const w = toList(r.ward); if (w.length) parts.push(`ruang ${w.map(x => wardName[x] || x).join(', ')}`);
  if (r.chemo === 'yes') parts.push('sitostatika'); if (r.chemo === 'no') parts.push('bukan sitostatika');
  return parts.length ? parts.join(' · ') : 'Semua resep';
}
