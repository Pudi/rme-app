import 'server-only';
import { createHash, randomBytes } from 'crypto';
import { q, one, tx } from '@/lib/db';
import { allUnits, userUnits } from '@/lib/worklist';
import { SAK_SETTINGS, SAK_SHEETS } from '../scripts/sak-schema.mjs';

/* ===== MPP – Evaluasi SAK (Blueprint MPP – Evaluasi SAK v1.0) =====
   Audit mutu dokumentasi asuhan keperawatan lintas layanan (IGD, rawat jalan, rawat inap).
   - Populasi episode diambil OTOMATIS dari Pendaftaran (reg) & Bed Management (rwm), sampel dinamis bersemai.
   - Bukti dibaca READ-ONLY dari EHR (cws.assessment, cws.nursing_care, cws.clinical_note, cws.vital_sign, wl.provider_assignment).
   - Mesin aturan memberi status awal; skor biner (Ya = 1, Tidak = 0) hanya sah setelah validasi auditor (FR-017, BR-001/002).
   - Hasil final dikunci + snapshot; perubahan lewat pembukaan kembali berotorisasi (BR-012/013). */

export class SakError extends Error { constructor(msg, status = 400, extra = {}) { super(msg); this.status = status; this.extra = extra; } }
const fail = (m, s = 400, x = {}) => { throw new SakError(m, s, x); };

export const MENU = { view: 'svc.mpp.sak', audit: 'svc.mpp.sak.audit', rtl: 'svc.mpp.sak.rtl', instrument: 'svc.mpp.sak.instrument', approve: 'svc.mpp.sak.approve' };
export const SAK_MENUS = Object.values(MENU);
export const TYPE_LABEL = { IGD: 'IGD', RJ: 'Rawat Jalan', RI: 'Rawat Inap' };
const ALGO = 'SAK-SAMPLER-1';
const jkDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d ? new Date(d) : new Date());
export const today = () => jkDate();
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const sha = s => createHash('sha256').update(s).digest('hex');
const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const isDate = v => /^\d{4}-\d{2}-\d{2}$/.test(v || '');

/* ---------- audit trail append-only ---------- */
export const alog = (actor, { session = null, finding = null, entity, id = null, action, before = null, after = null, reason = null }) =>
  [`INSERT INTO sak.audit_log (session_id, finding_id, entity, entity_id, action, before_json, after_json, reason, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [session, finding, entity, id == null ? null : String(id), action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null, actor]];

/* ---------- pengaturan (default usulan blueprint bab 9; perlu pengesahan) ---------- */
const DEF = Object.fromEntries(SAK_SETTINGS);
export async function settings() {
  const rows = await q('SELECT key, value, updated_at FROM sak.setting');
  const m = Object.fromEntries(rows.map(r => [r.key, r.value]));
  const out = {};
  for (const k of Object.keys(DEF)) out[k] = { ...DEF[k], ...(m[k] || {}) };
  out.sampling.strata = { ...DEF.sampling.strata, ...(m.sampling?.strata || {}) };
  return out;
}

/* ---------- lingkup data (BR-016, ADR-009/010) ---------- */
export async function scopeOf(user, can) {
  const sys = !!user.group_is_system;
  const audit = sys || can(MENU.audit, 'write');
  const approve = sys || can(MENU.approve, 'write');
  const instrument = sys || can(MENU.instrument, 'write');
  const rtl = sys || can(MENU.rtl, 'write');
  const all = sys || audit || approve || can(MENU.audit) || can(MENU.approve);
  let units = null;
  if (!all) units = new Set((await userUnits(user)).units.map(u => u.key));
  return {
    actor: user.id, sys, audit, approve, instrument, rtl, all,
    identity: sys || audit || approve,           // identitas pasien hanya untuk auditor/approver
    inScope: key => all || !!units?.has(key),
    units: units ? [...units] : null,
  };
}
const maskName = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0] + '•'.repeat(Math.min(4, Math.max(1, w.length - 1)))).join(' ');
const maskMrn = m => (m ? `${String(m).slice(0, 2)}••••${String(m).slice(-2)}` : '');

/* ---------- unit layanan (semua jenis layanan) + pemetaan 14 worksheet ---------- */
const guessSheet = name => {
  const n = String(name || '').toUpperCase();
  return SAK_SHEETS.find(s => n.includes(s)) || (n.startsWith('POLI EKSEKUTIF') ? 'POLI EKSEKUTIF' : n.startsWith('POLI') ? 'POLI SPESIALIS' : '');
};
export async function sakUnits() {
  const [units, cfg] = await Promise.all([allUnits(), q('SELECT unit_key, enabled, sheet_label FROM sak.unit_setting')]);
  const m = Object.fromEntries(cfg.map(c => [c.unit_key, c]));
  return units.map(u => ({ key: u.key, type: u.type, code: u.code, ward_id: u.ward_id || null, name: u.name, sub: u.sub,
    enabled: m[u.key] ? m[u.key].enabled : true, sheet: m[u.key]?.sheet_label || guessSheet(u.name), configured: !!m[u.key] }));
}

/* ---------- periode ---------- */
export async function periods() {
  return q(`SELECT p.*, (SELECT count(*)::int FROM sak.session s WHERE s.period_id = p.id AND s.status <> 'CANCELLED') AS sessions FROM sak.period p ORDER BY p.end_date DESC, p.id DESC`);
}
export async function createPeriod(user, b) {
  const name = txt(b.name, 80); const s = b.start_date; const e = b.end_date;
  if (!name) fail('Nama periode wajib diisi.', 400, { field: 'name' });
  if (!isDate(s) || !isDate(e)) fail('Tanggal mulai dan akhir wajib diisi.', 400, { field: 'start_date' });
  if (e < s) fail('Tanggal akhir harus sesudah tanggal mulai.', 400, { field: 'end_date' });
  if (await one('SELECT 1 FROM sak.period WHERE start_date = $1 AND end_date = $2', [s, e])) fail('Periode dengan rentang tanggal yang sama sudah ada.', 409);
  const r = await one('INSERT INTO sak.period (name, start_date, end_date, created_by) VALUES ($1,$2,$3,$4) RETURNING id', [name, s, e, user.id]);
  await tx([alog(user.id, { entity: 'period', id: r.id, action: 'PERIOD_CREATE', after: { name, s, e } })]);
  return r;
}

/* ---------- instrumen ---------- */
export async function versionFor(date) {
  return (await one(`SELECT v.* FROM sak.instrument_version v JOIN sak.instrument i ON i.id = v.instrument_id WHERE i.code = 'SAK-A' AND v.status IN ('PUBLISHED','RETIRED')
    AND (v.effective_from IS NULL OR v.effective_from <= $1) AND (v.effective_to IS NULL OR v.effective_to >= $1) ORDER BY (v.status = 'PUBLISHED') DESC, v.version_no DESC LIMIT 1`, [date]))
    || one(`SELECT v.* FROM sak.instrument_version v WHERE v.status = 'PUBLISHED' ORDER BY v.version_no DESC LIMIT 1`);
}
export async function instrumentOf(versionId) {
  const [v, domains, indicators] = await Promise.all([
    one(`SELECT v.*, i.code AS instrument_code, i.name AS instrument_name, cu.nama AS created_name, su.nama AS submitted_name, au.nama AS approved_name,
      (SELECT count(*)::int FROM sak.session s WHERE s.version_id = v.id AND s.status <> 'CANCELLED') AS used
      FROM sak.instrument_version v JOIN sak.instrument i ON i.id = v.instrument_id LEFT JOIN users cu ON cu.id = v.created_by LEFT JOIN users su ON su.id = v.submitted_by LEFT JOIN users au ON au.id = v.approved_by WHERE v.id = $1`, [versionId]),
    q('SELECT id, code, name, seq FROM sak.domain WHERE version_id = $1 ORDER BY seq', [versionId]),
    q(`SELECT x.id, x.code, x.text, x.definition, x.guidance, x.mode, x.rule, x.service_types, x.na_allowed, x.seq, d.code AS domain_code FROM sak.indicator x JOIN sak.domain d ON d.id = x.domain_id WHERE x.version_id = $1 ORDER BY x.seq`, [versionId]),
  ]);
  return v ? { ...v, domains, indicators } : null;
}

/* ---------- POPULASI eligible (UC-03, BR-004/005) ---------- */
const D = col => `(${col} AT TIME ZONE 'Asia/Jakarta')::date`;
export async function population(unit, period, elig) {
  const c = elig[unit.type] || {};
  const s = period.start_date instanceof Date ? jkDate(period.start_date) : String(period.start_date).slice(0, 10);
  const e = period.end_date instanceof Date ? jkDate(period.end_date) : String(period.end_date).slice(0, 10);
  let rows = [];
  if (unit.type === 'RI') {
    rows = await q(`SELECT DISTINCT ON (a.encounter_id) a.encounter_id, a.patient_id, 'Kelas ' || COALESCE(NULLIF(rm.class_code, 'NONE'), NULLIF(w.class_code, 'NONE'), '-') AS stratum
      FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      JOIN reg.encounter en ON en.encounter_id = a.encounter_id JOIN reg.registration r ON r.registration_id = en.registration_id JOIN reg.patient p ON p.patient_id = en.patient_id
      WHERE w.ward_id = $1 AND r.registration_status <> 'cancelled' AND en.status <> 'cancelled' AND COALESCE(a.end_reason, '') <> 'cancel' AND p.patient_status <> 'merged'
        AND ${c.finished_only !== false ? `a.status = 'ended' AND ${D('a.ended_at')} BETWEEN $2 AND $3` : `${D('a.started_at')} <= $3 AND (a.ended_at IS NULL OR ${D('a.ended_at')} >= $2)`}
      ORDER BY a.encounter_id, a.started_at DESC`, [unit.ward_id, s, e]);
  } else if (unit.type === 'RJ') {
    rows = await q(`SELECT DISTINCT ON (en.encounter_id) en.encounter_id, en.patient_id, COALESCE(py.name, r.payer_code, 'Umum') AS stratum
      FROM reg.encounter en JOIN reg.registration r USING (registration_id) JOIN reg.patient p ON p.patient_id = en.patient_id LEFT JOIN reg.payer py ON py.code = r.payer_code
      WHERE en.encounter_class = 'AMB' AND en.service_type_code = $1 AND r.service_date BETWEEN $2 AND $3 AND r.registration_status <> 'cancelled' AND en.status <> 'cancelled'
        AND p.patient_status <> 'merged' ${c.finished_only ? `AND en.status = 'finished'` : ''}`, [unit.code, s, e]);
  } else {
    rows = await q(`SELECT DISTINCT ON (en.encounter_id) en.encounter_id, en.patient_id, CASE WHEN en.triage_level IS NULL THEN 'Tanpa triase' ELSE 'ESI ' || en.triage_level END AS stratum
      FROM reg.encounter en JOIN reg.registration r USING (registration_id) JOIN reg.patient p ON p.patient_id = en.patient_id
      WHERE en.encounter_class = 'EMER' AND ${D('COALESCE(r.arrival_at, en.period_start, en.created_at)')} BETWEEN $1 AND $2 AND r.registration_status <> 'cancelled' AND en.status <> 'cancelled'
        AND p.patient_status <> 'merged' ${c.finished_only ? `AND en.status = 'finished'` : ''}`, [s, e]);
  }
  const frame = rows.map(r => ({ e: r.encounter_id, p: r.patient_id, s: r.stratum })).sort((a, b) => (a.e < b.e ? -1 : 1));
  return { frame, N: frame.length, hash: sha(JSON.stringify(frame.map(x => [x.e, x.s]))), criteria: { ...c, type: unit.type, version: elig.version, from: s, to: e } };
}

/* ---------- SAMPLING dinamis (bab 9) ---------- */
export function sampleSize(N, { z = 1.96, p = 0.5, e = 0.1, census_ratio = 0.9, min_n = null, max_n = null } = {}) {
  if (!N) return { n0: 0, n: 0, census: false };
  const n0 = (z * z * p * (1 - p)) / (e * e);
  let n = Math.ceil(n0 / (1 + (n0 - 1) / N));
  if (min_n) n = Math.max(n, Number(min_n));
  if (max_n) n = Math.min(n, Number(max_n));
  n = Math.min(n, N);
  const census = n >= Math.ceil(N * census_ratio);
  return { n0: Math.round(n0 * 100) / 100, n: census ? N : n, census };
}
/* PRNG deterministik: uint32 dari SHA-256(seed|label|i) — reproduksibel dari seed + snapshot (UAT-04) */
const rnd = (seed, label, i) => parseInt(sha(`${seed}|${label}|${i}`).slice(0, 8), 16) / 0x100000000;
function shuffle(list, seed, label) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd(seed, label, i) * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
export function draw(frame, n, reserveN, seed, stratified) {
  if (!stratified) { const s = shuffle(frame, seed, 'ALL'); return { sample: s.slice(0, n), reserve: s.slice(n, n + reserveN), alloc: null }; }
  const groups = {};
  for (const x of frame) (groups[x.s] = groups[x.s] || []).push(x);
  const keys = Object.keys(groups).sort();
  const N = frame.length;
  // alokasi proporsional — metode sisa terbesar, total tepat n (UAT-05)
  const base = keys.map(k => { const ex = (groups[k].length / N) * n; return { k, f: Math.floor(ex), r: ex - Math.floor(ex) }; });
  let left = n - base.reduce((t, x) => t + x.f, 0);
  [...base].sort((a, b) => b.r - a.r || (a.k < b.k ? -1 : 1)).forEach(x => { if (left > 0 && x.f < groups[x.k].length) { x.f++; left--; } });
  const alloc = Object.fromEntries(base.map(x => [x.k, x.f]));
  const sample = []; const rest = [];
  for (const k of keys) { const s = shuffle(groups[k], seed, `S:${k}`); sample.push(...s.slice(0, alloc[k])); rest.push(...s.slice(alloc[k])); }
  return { sample, reserve: shuffle(rest, seed, 'RESERVE').slice(0, reserveN), alloc };
}

/* ---------- sesi ---------- */
async function loadSession(id) {
  const s = await one(`SELECT s.*, p.name AS period_name, p.start_date, p.end_date FROM sak.session s JOIN sak.period p ON p.id = s.period_id WHERE s.id = $1`, [id]);
  if (!s) fail('Sesi evaluasi tidak ditemukan.', 404);
  return s;
}
const editable = s => { if (s.status === 'FINAL') fail('Hasil sudah final dan terkunci. Gunakan "Buka kembali" yang berotorisasi untuk mengubah.', 409, { code: 'SAK-FINAL' }); if (s.status === 'CANCELLED') fail('Sesi sudah dibatalkan.', 409); };

export async function createSessions(user, { period_id, unit_keys = [] }) {
  const period = await one('SELECT * FROM sak.period WHERE id = $1', [Number(period_id) || 0]);
  if (!period) fail('Periode tidak ditemukan.', 404, { field: 'period_id' });
  if (period.status !== 'OPEN') fail('Periode sudah ditutup.', 409);
  const [units, cfg] = await Promise.all([sakUnits(), settings()]);
  const want = unit_keys.length ? units.filter(u => unit_keys.includes(u.key)) : units.filter(u => u.enabled);
  if (!want.length) fail('Pilih minimal satu unit layanan.', 400, { field: 'unit_keys' });
  const ver = await versionFor(jkDate(period.end_date));
  if (!ver) fail('Belum ada versi instrumen SAK yang terbit.', 409);
  const existing = new Set((await q(`SELECT unit_key FROM sak.session WHERE period_id = $1 AND status <> 'CANCELLED'`, [period.id])).map(r => r.unit_key));
  const made = []; const skipped = [];
  for (const u of want) {
    if (existing.has(u.key)) { skipped.push(u.name); continue; }
    const pop = await population(u, period, cfg.eligibility);
    const r = await one(`INSERT INTO sak.session (period_id, unit_key, unit_name, service_type, version_id, criteria, population, population_n, population_hash, population_at, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),$10) ON CONFLICT DO NOTHING RETURNING id`,
      [period.id, u.key, u.name, u.type, ver.id, JSON.stringify(pop.criteria), JSON.stringify(pop.frame), pop.N, pop.hash, user.id]);
    if (r) { made.push({ id: r.id, unit: u.name, N: pop.N }); await tx([alog(user.id, { session: r.id, entity: 'session', id: r.id, action: 'SESSION_CREATE', after: { unit: u.key, N: pop.N, version: ver.version_no } })]); }
  }
  return { made, skipped };
}

export async function refreshPopulation(user, id) {
  const s = await loadSession(id); editable(s);
  if (s.sampled_at) fail('Populasi tidak dapat diubah setelah sampling. Daftar sampel bersumber dari snapshot populasi.', 409);
  const u = (await sakUnits()).find(x => x.key === s.unit_key);
  if (!u) fail('Unit tidak lagi tersedia di master.', 409);
  const pop = await population(u, s, (await settings()).eligibility);
  await tx([[`UPDATE sak.session SET population = $2, population_n = $3, population_hash = $4, population_at = now(), criteria = $5, updated_at = now() WHERE id = $1`,
    [id, JSON.stringify(pop.frame), pop.N, pop.hash, JSON.stringify(pop.criteria)]],
  alog(user.id, { session: id, entity: 'session', id, action: 'POPULATION_REFRESH', before: { N: s.population_n }, after: { N: pop.N } })]);
  return { N: pop.N };
}

export async function runSampling(user, id, b = {}) {
  const s = await loadSession(id); editable(s);
  if (s.sampled_at) fail('Sampling sudah dilakukan. Gunakan penggantian sampel dari daftar cadangan bila perlu (BR-008).', 409);
  const N = s.population_n || 0;
  if (!N) fail('Tidak ada populasi episode eligible pada unit dan periode ini, sehingga sampling tidak dapat dilakukan (UAT-02).', 409, { code: 'SAK-NOPOP' });
  const cfg = (await settings()).sampling;
  const { n0, n, census } = sampleSize(N, cfg);
  const frame = s.population;
  const strataN = new Set(frame.map(x => x.s)).size;
  const method = census ? 'CENSUS' : b.method === 'STRATIFIED' && strataN > 1 ? 'STRATIFIED' : 'SRS';
  const reserveN = census ? 0 : Math.min(N - n, Math.max(cfg.reserve_min || 0, Math.ceil(n * (cfg.reserve_pct || 0))));
  const seed = randomBytes(16).toString('hex');
  const { sample, reserve, alloc } = draw(frame, n, reserveN, seed, method === 'STRATIFIED');
  const ins = [...sample.map((x, i) => [x, i + 1, false]), ...reserve.map((x, i) => [x, n + i + 1, true])];
  await tx([
    [`UPDATE sak.session SET method = $2, strata_key = $3, z = $4, p = $5, e = $6, n0 = $7, sample_n = $8, reserve_n = $9, seed = $10, algorithm_version = $11,
      sampled_by = $12, sampled_at = now(), status = 'SAMPLED', updated_at = now() WHERE id = $1 AND sampled_at IS NULL`,
      [id, method, method === 'STRATIFIED' ? cfg.strata[s.service_type] || 'stratum' : null, cfg.z, cfg.p, cfg.e, n0, n, reserveN, seed, ALGO, user.id]],
    ...ins.map(([x, o, r]) => [`INSERT INTO sak.sample (session_id, encounter_id, patient_id, order_no, reserve, stratum, status) VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
      [id, x.e, x.p, o, r, x.s, r ? 'RESERVE' : 'ACTIVE']]),
    alog(user.id, { session: id, entity: 'session', id, action: 'SAMPLING_RUN', after: { N, n, n0, method, reserveN, seed, alloc, algorithm: ALGO, population_hash: s.population_hash } }),
  ]);
  await autoEvaluate(id);
  return { N, n, n0, method, reserve: reserveN, alloc };
}

/* Reproduksi sampling: seed + snapshot + versi algoritma harus menghasilkan daftar yang sama (UAT-04) */
export async function verifySampling(id) {
  const s = await loadSession(id);
  if (!s.sampled_at) fail('Sesi belum disampling.', 409);
  const { sample, reserve } = draw(s.population, s.sample_n, s.reserve_n, s.seed, s.method === 'STRATIFIED');
  const rows = await q(`SELECT encounter_id, order_no, reserve FROM sak.sample WHERE session_id = $1 ORDER BY order_no`, [id]);
  const orig = rows.map(r => r.encounter_id).join(',');
  const re = [...sample, ...reserve].map(x => x.e).join(',');
  return { match: orig === re && sha(JSON.stringify(s.population.map(x => [x.e, x.s]))) === s.population_hash, algorithm: s.algorithm_version, seed: s.seed, n: s.sample_n };
}

export async function replaceSample(user, sampleId, reason) {
  const smp = await one('SELECT * FROM sak.sample WHERE id = $1', [sampleId]);
  if (!smp) fail('Sampel tidak ditemukan.', 404);
  const s = await loadSession(smp.session_id); editable(s);
  if (smp.status !== 'ACTIVE') fail('Hanya sampel aktif yang dapat diganti.', 409);
  if (txt(reason).length < 10) fail('Alasan penggantian wajib diisi (min. 10 karakter), mis. episode terbukti tidak eligible/tidak dapat diakses.', 400, { field: 'reason' });
  const rsv = await one(`SELECT * FROM sak.sample WHERE session_id = $1 AND status = 'RESERVE' ${s.method === 'STRATIFIED' ? 'ORDER BY (stratum = $2) DESC, order_no' : 'AND $2::text IS NOT NULL ORDER BY order_no'} LIMIT 1`, [s.id, smp.stratum]);
  if (!rsv) fail('Daftar cadangan sudah habis. Penggantian hanya boleh dari cadangan hasil sampling yang sama (BR-008).', 409);
  await tx([
    [`UPDATE sak.sample SET status = 'REPLACED', replaced_by = $2, replace_reason = $3 WHERE id = $1`, [smp.id, rsv.id, txt(reason, 500)]],
    [`UPDATE sak.sample SET status = 'ACTIVE' WHERE id = $1`, [rsv.id]],
    alog(user.id, { session: s.id, entity: 'sample', id: smp.id, action: 'SAMPLE_REPLACE', before: { encounter: smp.encounter_id }, after: { encounter: rsv.encounter_id, reserve_order: rsv.order_no }, reason }),
  ]);
  await autoEvaluate(s.id, [rsv.id]);
  return { replaced_by: rsv.id };
}

/* ---------- BUKTI RME (read-only, ADR-004) ---------- */
const filled = v => (Array.isArray(v) ? v.length > 0 : v && typeof v === 'object' ? Object.values(v).some(filled) : String(v ?? '').trim() !== '');
const fmt = d => (d ? new Date(d).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
async function loadEvidence(encIds) {
  const P = [encIds];
  const [enc, asm, notes, nc, vit, team, stay] = await Promise.all([
    q(`SELECT e.encounter_id, e.encounter_class, e.status, e.period_start, e.period_end, r.arrival_at, r.registered_at FROM reg.encounter e JOIN reg.registration r USING (registration_id) WHERE e.encounter_id = ANY($1::uuid[])`, P),
    q(`SELECT a.id, a.encounter_id, a.form_code, a.form_version, a.data, a.completeness, a.status, a.version, a.amend_reason, a.supersedes_id, u.nama AS author, g.kode AS grp, a.finalized_at, a.created_at, a.updated_at
       FROM cws.assessment a LEFT JOIN users u ON u.id = a.author_id LEFT JOIN user_groups g ON g.id = u.group_id WHERE a.encounter_id = ANY($1::uuid[]) AND a.status <> 'entered-in-error'`, P),
    q(`SELECT n.id, n.encounter_id, n.note_type, n.note_format, n.s, n.o, n.a, n.p, n.status, n.version, n.amend_reason, u.nama AS author, g.kode AS grp, n.signed_at, n.created_at, n.updated_at
       FROM cws.clinical_note n LEFT JOIN users u ON u.id = n.author_id LEFT JOIN user_groups g ON g.id = u.group_id WHERE n.encounter_id = ANY($1::uuid[]) AND n.status <> 'entered-in-error'`, P),
    q(`SELECT x.id, x.encounter_id, x.sdki_code, x.sdki_name, x.outcomes, x.interventions, x.implementation, x.status, x.created_at, x.updated_at, x.resolved_at, u.nama AS author, sd.diagnosis_type
       FROM cws.nursing_care x LEFT JOIN users u ON u.id = x.author_id
       LEFT JOIN LATERAL (SELECT s.diagnosis_type FROM nursing_sdki s WHERE s.code = x.sdki_code ORDER BY (s.status = 'published') DESC, s.version_id DESC LIMIT 1) sd ON true
       WHERE x.encounter_id = ANY($1::uuid[]) AND x.status <> 'entered-in-error'`, P),
    q(`SELECT encounter_id, count(*)::int AS n, min(measured_at) AS first_at, max(measured_at) AS last_at FROM cws.vital_sign WHERE encounter_id = ANY($1::uuid[]) GROUP BY 1`, P),
    q(`SELECT t.encounter_id, t.assignment_role, g.kode AS grp, u.nama FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id LEFT JOIN user_groups g ON g.id = u.group_id WHERE t.encounter_id = ANY($1::uuid[])`, P),
    q(`SELECT encounter_id, min(started_at) AS start_at, max(ended_at) AS end_at, bool_or(status = 'active') AS active FROM rwm.assignment WHERE encounter_id = ANY($1::uuid[]) AND COALESCE(end_reason, '') <> 'cancel' GROUP BY 1`, P),
  ]);
  const by = (rows, k = 'encounter_id') => rows.reduce((m, r) => ((m[r[k]] = m[r[k]] || []).push(r), m), {});
  const A = by(asm), N = by(notes), C = by(nc), T = by(team);
  const V = Object.fromEntries(vit.map(r => [r.encounter_id, r])); const S = Object.fromEntries(stay.map(r => [r.encounter_id, r]));
  return Object.fromEntries(enc.map(e => [e.encounter_id, { enc: e, asm: A[e.encounter_id] || [], notes: N[e.encounter_id] || [], nc: C[e.encounter_id] || [], vit: V[e.encounter_id] || null, team: T[e.encounter_id] || [], stay: S[e.encounter_id] || null }]));
}
export const evidenceHash = E => sha(JSON.stringify([
  E.asm.map(a => [a.id, a.status, a.updated_at]), E.notes.map(n => [n.id, n.status, n.updated_at]), E.nc.map(c => [c.id, c.status, c.updated_at]), E.vit?.n || 0, E.vit?.last_at || null, E.team.length,
]));

/* ---------- MESIN ATURAN (bab 14) — hanya menyimpulkan yang deterministik; mutu klinis → PERLU REVIEW ---------- */
const FORM_LABEL = { UMUM: 'Pengkajian Umum', NYERI: 'Pengkajian Nyeri', MORSE: 'Risiko Jatuh Dewasa', HUMPTY: 'Risiko Jatuh Anak', GCS: 'GCS', GIZI: 'Skrining Gizi' };
export function evaluateRule(type, E, ctx) {
  const { cfg, encId, serviceType } = ctx;
  const nurseRe = new RegExp(cfg.nurse_groups || '^(PERAWAT|BIDAN)');
  const isNurse = r => nurseRe.test(r.grp || '');
  const link = `/rme/ehr/${encId}`;
  const evA = a => ({ module: 'Pengkajian', ref: a.id, label: `${FORM_LABEL[a.form_code] || a.form_code} v${a.version} · ${a.status}${a.completeness != null ? ` · lengkap ${a.completeness}%` : ''}`, at: a.finalized_at || a.updated_at, by: a.author, link });
  const evN = n => ({ module: `Catatan ${n.note_format || 'SOAP'}`, ref: n.id, label: `${n.note_type} ${n.note_format || 'SOAP'} · ${n.status === 'signed' ? 'ditandatangani' : n.status}`, at: n.signed_at || n.updated_at, by: n.author, link });
  const evC = c => ({ module: 'Asuhan Keperawatan', ref: c.id, label: `${c.sdki_code} ${c.sdki_name}${c.diagnosis_type ? ` (${c.diagnosis_type})` : ''} · ${c.outcomes?.length || 0} luaran · ${c.interventions?.length || 0} intervensi`, at: c.updated_at, by: c.author, link });
  const R = (status, note, evidence = []) => ({ status, note, evidence: evidence.slice(0, 12) });
  const nAsm = E.asm.filter(isNurse);
  const nNotes = E.notes.filter(isNurse);
  const docs = nAsm.length + nNotes.length + E.nc.length;
  const forms = cfg.assessment_forms || ['UMUM'];
  const start = new Date(E.stay?.start_at || E.enc.arrival_at || E.enc.period_start || E.enc.registered_at);
  const end = E.stay ? (E.stay.active ? null : E.stay.end_at) : E.enc.period_end;
  const noDx = () => (docs ? R('AUTO_TIDAK', 'Diagnosis keperawatan (SDKI) tidak tercatat pada episode ini.', [...nAsm, ...nNotes].slice(0, 3).map(x => (x.form_code ? evA(x) : evN(x)))) : R('NO_DATA', 'Tidak ditemukan dokumentasi keperawatan di RME. Bukan otomatis "Tidak" — periksa berkas/sumber lain (BR-010).'));
  const items = c => (c.interventions || []).flatMap(i => i.items || []);
  switch (type) {
    case 'ASSESSMENT_COMPLETE': {
      const mine = nAsm.filter(a => forms.includes(a.form_code));
      if (!mine.length) {
        const other = E.asm.filter(a => forms.includes(a.form_code));
        return other.length ? R('NEEDS_REVIEW', 'Pengkajian hanya ditemukan dari PPA non-perawat — periksa pengkajian keperawatan.', other.map(evA)) : R('NO_DATA', 'Pengkajian keperawatan awal tidak ditemukan di RME (BR-010).');
      }
      const fin = mine.filter(a => a.status !== 'draft');
      if (!fin.length) return R('AUTO_TIDAK', 'Pengkajian masih berstatus draft (belum final).', mine.map(evA));
      const best = Math.max(...fin.map(a => a.completeness || 0));
      return best >= (cfg.completeness_min || 80) ? R('AUTO_YA', `Pengkajian final, kelengkapan ${best}% (ambang ${cfg.completeness_min || 80}%).`, fin.map(evA))
        : R('AUTO_TIDAK', `Kelengkapan pengkajian ${best}% di bawah ambang ${cfg.completeness_min || 80}%.`, fin.map(evA));
    }
    case 'HOLISTIC_GROUPS': {
      const list = [...nAsm, ...E.asm.filter(a => !isNurse(a))].filter(a => a.form_code === 'UMUM' && a.status !== 'draft');
      if (!list.length) return R('NO_DATA', 'Pengkajian umum final tidak ditemukan di RME.');
      const d = list[0].data || {};
      const g = { Biologis: filled(d.keadaan_umum) || filled(d.kesadaran) || filled(d.fungsional) || !!E.vit?.n, Psikologis: filled(d.psikologis), Sosial: filled(d.tinggal) || filled(d.bahasa) || filled(d.ekonomi), Spiritual: filled(d.spiritual) };
      const miss = Object.keys(g).filter(k => !g[k]);
      return miss.length ? R('AUTO_TIDAK', `Kelompok data belum terisi: ${miss.join(', ')}.`, [evA(list[0])]) : R('AUTO_YA', 'Keempat kelompok data (bio-psiko-sosial-spiritual) terisi.', [evA(list[0])]);
    }
    case 'ASSESSMENT_TIMELINE': {
      const times = [...nAsm.map(a => a.created_at), ...nNotes.map(n => n.created_at), ...(E.vit ? [E.vit.first_at, E.vit.last_at] : [])].filter(Boolean).map(t => new Date(t));
      if (!times.length) return R('NO_DATA', 'Tidak ada pengkajian/observasi keperawatan di RME.');
      const first = new Date(Math.min(...times)); const last = new Date(Math.max(...times));
      const wIn = (cfg.admit_window_h || 24) * 3600000; const wOut = (cfg.discharge_window_h || 24) * 3600000;
      const okIn = !Number.isNaN(start.getTime()) && first - start <= wIn;
      const ev = [...nAsm.slice(0, 2).map(evA), ...(E.vit ? [{ module: 'TTV', ref: 'vital', label: `${E.vit.n} pengukuran TTV`, at: E.vit.last_at, by: '', link }] : [])];
      if (serviceType !== 'RI') return okIn ? R('AUTO_YA', `Pengkajian/observasi tercatat ${Math.max(0, Math.round((first - start) / 60000))} menit setelah datang.`, ev) : R('AUTO_TIDAK', `Pengkajian awal melewati ${cfg.admit_window_h || 24} jam sejak datang.`, ev);
      const okOut = !end || new Date(end) - last <= wOut;
      if (okIn && okOut) return R('AUTO_YA', `Pengkajian awal ≤ ${cfg.admit_window_h || 24} jam masuk dan observasi berlanjut sampai ${end ? 'pulang/pindah' : 'saat ini'} (${times.length} titik data).`, ev);
      return R('AUTO_TIDAK', [!okIn && `pengkajian awal > ${cfg.admit_window_h || 24} jam setelah masuk`, !okOut && `tidak ada pengkajian/observasi ${cfg.discharge_window_h || 24} jam terakhir sebelum pulang`].filter(Boolean).join('; ').replace(/^./, c => c.toUpperCase()) + '.', ev);
    }
    case 'PROBLEM_LINKED': {
      if (!E.nc.length) return E.asm.length ? R('AUTO_TIDAK', 'Masalah keperawatan belum dirumuskan walau pengkajian tersedia.', E.asm.slice(0, 2).map(evA)) : R('NO_DATA', 'Pengkajian dan masalah keperawatan tidak ditemukan.');
      const fa = E.asm.length ? Math.min(...E.asm.map(a => +new Date(a.created_at))) : null;
      const before = fa ? E.nc.filter(c => +new Date(c.created_at) < fa).length : 0;
      return R('NEEDS_REVIEW', `${E.nc.length} masalah tercatat${fa ? (before ? `; ${before} dirumuskan sebelum pengkajian` : ' setelah pengkajian') : ' tanpa pengkajian'} — nilai ketepatan rumusan terhadap temuan.`, [...E.asm.slice(0, 1).map(evA), ...E.nc.map(evC)]);
    }
    case 'DX_PRESENT':
      if (!E.nc.length) return noDx();
      return E.asm.length ? R('AUTO_YA', `${E.nc.length} diagnosis keperawatan SDKI tercatat dan didahului pengkajian.`, E.nc.map(evC)) : R('NEEDS_REVIEW', 'Diagnosis tercatat tetapi pengkajian tidak ditemukan.', E.nc.map(evC));
    case 'DX_PES':
      if (!E.nc.length) return noDx();
      return R('NEEDS_REVIEW', 'Diagnosis memakai kode SDKI; komponen etiologi/gejala belum tersimpan terstruktur — periksa narasi.', E.nc.map(evC));
    case 'DX_CLASSIFIED': {
      if (!E.nc.length) return noDx();
      const miss = E.nc.filter(c => !c.diagnosis_type);
      const cnt = E.nc.reduce((m, c) => ((m[c.diagnosis_type || 'tanpa klasifikasi'] = (m[c.diagnosis_type || 'tanpa klasifikasi'] || 0) + 1), m), {});
      const s = Object.entries(cnt).map(([k, v]) => `${k} ${v}`).join(', ');
      return miss.length ? R('NEEDS_REVIEW', `Sebagian diagnosis tanpa klasifikasi SDKI (${s}).`, E.nc.map(evC)) : R('AUTO_YA', `Semua diagnosis terklasifikasi: ${s}.`, E.nc.map(evC));
    }
    case 'PLAN_PER_DX': {
      if (!E.nc.length) return noDx();
      const miss = E.nc.filter(c => !(c.interventions || []).length);
      return miss.length ? R('AUTO_TIDAK', `${miss.length} dari ${E.nc.length} diagnosis belum memiliki rencana intervensi (SIKI): ${miss.map(c => c.sdki_code).join(', ')}.`, E.nc.map(evC))
        : R('AUTO_YA', `Setiap diagnosis (${E.nc.length}) memiliki rencana intervensi SIKI yang terhubung.`, E.nc.map(evC));
    }
    case 'OUTCOME_CRITERIA': {
      if (!E.nc.length) return noDx();
      const miss = E.nc.filter(c => !(c.outcomes || []).some(o => (o.items || []).length));
      return miss.length ? R('AUTO_TIDAK', `${miss.length} diagnosis belum memiliki luaran SLKI dengan kriteria hasil.`, E.nc.map(evC)) : R('AUTO_YA', 'Setiap diagnosis memiliki luaran SLKI beserta kriteria hasil.', E.nc.map(evC));
    }
    case 'PLAN_DETAIL': {
      if (!E.nc.length) return noDx();
      const all = E.nc.flatMap(items);
      if (!all.length) return R('AUTO_TIDAK', 'Rencana tindakan belum terinci.', E.nc.map(evC));
      const edu = all.filter(i => /^(ajarkan|anjurkan|jelaskan|informasikan|libatkan|edukasi|latih|diskusikan)/i.test(i.trim()));
      const thin = E.nc.filter(c => items(c).length < 3);
      if (!edu.length) return R('AUTO_TIDAK', 'Rencana tidak memuat unsur edukasi/pelibatan pasien-keluarga.', E.nc.map(evC));
      return R(thin.length ? 'NEEDS_REVIEW' : 'AUTO_YA', `${all.length} butir tindakan terinci; ${edu.length} butir edukasi/pelibatan pasien${thin.length ? `; ${thin.length} diagnosis < 3 butir` : ''}.`, E.nc.map(evC));
    }
    case 'TEAM_INVOLVED': {
      const col = E.nc.flatMap(items).filter(i => /kolaborasi/i.test(i));
      const profs = new Set(E.team.map(t => (/^(DOKTER|PPDS)/.test(t.grp || '') ? 'dokter' : nurseRe.test(t.grp || '') ? 'perawat' : (t.grp || 'lain').toLowerCase())));
      const sbar = E.notes.filter(n => n.note_format === 'SBAR');
      const ev = [...E.nc.map(evC), ...sbar.slice(0, 2).map(evN), ...(E.team.length ? [{ module: 'Tim PPA', ref: 'team', label: `${E.team.length} penugasan: ${[...profs].join(', ')}`, at: null, by: '', link }] : [])];
      if (!E.nc.length && !E.team.length) return R('NO_DATA', 'Rencana dan tim PPA tidak ditemukan.');
      if (col.length || profs.size > 1 || sbar.length) return R('AUTO_YA', [col.length && `${col.length} butir kolaborasi`, profs.size > 1 && `tim lintas profesi (${[...profs].join(', ')})`, sbar.length && `${sbar.length} komunikasi SBAR`].filter(Boolean).join('; ') + '.', ev);
      return R('AUTO_TIDAK', 'Tidak ditemukan butir kolaborasi atau keterlibatan tim lintas profesi.', ev);
    }
    case 'IMPLEMENTATION': {
      const impl = E.nc.filter(c => txt(c.implementation));
      const fc = E.nc.length ? Math.min(...E.nc.map(c => +new Date(c.created_at))) : null;
      const after = fc ? nNotes.filter(n => +new Date(n.created_at) >= fc) : [];
      if (!E.nc.length) return nNotes.length ? R('NEEDS_REVIEW', 'Ada catatan tindakan perawat, tetapi rencana asuhan tidak tercatat.', nNotes.slice(0, 3).map(evN)) : R('NO_DATA', 'Rencana dan implementasi keperawatan tidak ditemukan.');
      if (impl.length || after.length) return R('AUTO_YA', [impl.length && `${impl.length} diagnosis memiliki catatan implementasi`, after.length && `${after.length} CPPT perawat setelah rencana dibuat`].filter(Boolean).join('; ') + '.', [...impl.map(evC), ...after.slice(0, 3).map(evN)]);
      return R('AUTO_TIDAK', 'Implementasi tindakan belum tercatat setelah rencana dibuat.', E.nc.map(evC));
    }
    case 'RESULT_NOTED': {
      const res = nNotes.filter(n => txt(n.o) || (n.note_format !== 'SOAP' && (txt(n.s) || txt(n.a))));
      if (res.length) return R('AUTO_YA', `${res.length} catatan perawat memuat hasil tindakan/observasi beserta waktu.`, res.slice(0, 4).map(evN));
      return docs ? R('AUTO_TIDAK', 'Hasil tindakan belum dicatat pada CPPT perawat.', E.nc.map(evC)) : R('NO_DATA', 'Tidak ditemukan catatan perawat di RME.');
    }
    case 'EVALUATION': {
      const fc = E.nc.length ? Math.min(...E.nc.map(c => +new Date(c.created_at))) : 0;
      const evals = nNotes.filter(n => txt(n.a) && +new Date(n.created_at) >= fc);
      const solved = E.nc.filter(c => c.status === 'resolved');
      if (evals.length || solved.length) return R('AUTO_YA', [evals.length && `${evals.length} evaluasi (A) pada CPPT perawat`, solved.length && `${solved.length} diagnosis dinyatakan teratasi`].filter(Boolean).join('; ') + '.', [...evals.slice(0, 3).map(evN), ...solved.map(evC)]);
      return docs ? R('AUTO_TIDAK', 'Hasil evaluasi keperawatan belum dicatat.', E.nc.map(evC)) : R('NO_DATA', 'Tidak ditemukan dokumentasi keperawatan di RME.');
    }
    case 'STANDARD_FORMAT':
      if (!docs) return R('NO_DATA', 'Tidak ditemukan dokumentasi keperawatan di RME.');
      return R('AUTO_YA', `Dokumentasi memakai template RME baku: ${nNotes.length} catatan (${[...new Set(nNotes.map(n => n.note_format || 'SOAP'))].join('/') || '-'}), ${nAsm.length} form pengkajian, ${E.nc.length} rencana SDKI/SLKI/SIKI.`, [...nAsm.slice(0, 2).map(evA), ...nNotes.slice(0, 2).map(evN), ...E.nc.slice(0, 2).map(evC)]);
    case 'STANDARD_TERMS':
      if (!docs) return R('NO_DATA', 'Tidak ditemukan dokumentasi keperawatan di RME.');
      return R('NEEDS_REVIEW', `Mutu bahasa perlu dinilai auditor. Petunjuk: ${E.nc.length} diagnosis memakai kode SDKI baku; ${nNotes.length} catatan naratif perawat.`, [...nNotes.slice(0, 4).map(evN), ...E.nc.slice(0, 2).map(evC)]);
    case 'SIGNED': {
      const list = [...nAsm, ...nNotes];
      if (!list.length) return R('NO_DATA', 'Tidak ditemukan catatan keperawatan di RME.');
      const unsigned = list.filter(x => x.status === 'draft');
      const noAuthor = list.filter(x => !x.author);
      if (unsigned.length || noAuthor.length) return R('AUTO_TIDAK', `${unsigned.length} catatan belum ditandatangani/final${noAuthor.length ? `, ${noAuthor.length} tanpa nama penulis` : ''}.`, [...unsigned, ...noAuthor].slice(0, 6).map(x => (x.form_code ? evA(x) : evN(x))));
      return R('AUTO_YA', `Semua ${list.length} catatan keperawatan bernama, bertanggal-jam, dan bertanda tangan elektronik.`, list.slice(0, 6).map(x => (x.form_code ? evA(x) : evN(x))));
    }
    case 'STORED': {
      const list = [...nAsm, ...nNotes];
      if (!list.length && !E.nc.length) return R('NO_DATA', 'Tidak ditemukan berkas keperawatan di RME.');
      const bad = list.filter(x => x.status === 'amended' && !txt(x.amend_reason));
      return bad.length ? R('AUTO_TIDAK', `${bad.length} amandemen tanpa alasan koreksi.`, bad.map(x => (x.form_code ? evA(x) : evN(x))))
        : R('AUTO_YA', `Berkas tersimpan di RME dengan jejak versi (${list.length + E.nc.length} dokumen).`, list.slice(0, 4).map(x => (x.form_code ? evA(x) : evN(x))));
    }
    default: return R('NEEDS_REVIEW', 'Belum ada aturan otomatis untuk indikator ini.');
  }
}

/* Evaluasi otomatis sampel aktif: status mesin + bukti; jawaban akhir auditor tidak ditimpa (BR-011) */
export async function autoEvaluate(sessionId, sampleIds = null) {
  const s = await loadSession(sessionId);
  const [samples, inds, cfg] = await Promise.all([
    q(`SELECT id, encounter_id FROM sak.sample WHERE session_id = $1 AND status = 'ACTIVE' ${sampleIds ? 'AND id = ANY($2::uuid[])' : ''}`, sampleIds ? [sessionId, sampleIds] : [sessionId]),
    q('SELECT id, code, mode, rule, service_types FROM sak.indicator WHERE version_id = $1 ORDER BY seq', [s.version_id]),
    settings(),
  ]);
  if (!samples.length) return 0;
  const ev = await loadEvidence(samples.map(x => x.encounter_id));
  const qs = [];
  for (const smp of samples) {
    const E = ev[smp.encounter_id];
    if (!E) continue;
    for (const ind of inds) {
      let r;
      if (!(ind.service_types || []).includes(s.service_type)) r = { status: 'NOT_APPLICABLE', note: `Tidak berlaku untuk layanan ${TYPE_LABEL[s.service_type]} (applicability instrumen terbit).`, evidence: [] };
      else {
        r = evaluateRule(ind.rule?.type, E, { cfg: cfg.rules, encId: smp.encounter_id, serviceType: s.service_type });
        if (ind.mode === 'MANUAL' && ['AUTO_YA', 'AUTO_TIDAK'].includes(r.status)) r = { ...r, status: 'NEEDS_REVIEW', note: `Indikator manual — usulan mesin: ${r.status === 'AUTO_YA' ? 'Ya' : 'Tidak'}. ${r.note}` };
      }
      const na = r.status === 'NOT_APPLICABLE';
      qs.push([`INSERT INTO sak.result (sample_id, indicator_id, machine_status, machine_note, evidence, final_answer, updated_at) VALUES ($1,$2,$3,$4,$5,$6,now())
        ON CONFLICT (sample_id, indicator_id) DO UPDATE SET machine_status = EXCLUDED.machine_status, machine_note = CASE WHEN sak.result.final_answer IS NOT NULL AND sak.result.machine_status <> EXCLUDED.machine_status
          THEN 'Data sumber berubah setelah validasi — tinjau kembali. ' || EXCLUDED.machine_note ELSE EXCLUDED.machine_note END,
          evidence = EXCLUDED.evidence, final_answer = COALESCE(sak.result.final_answer, EXCLUDED.final_answer), updated_at = now()`,
        [smp.id, ind.id, r.status, r.note, JSON.stringify(r.evidence), na ? 'NA' : null]]);
    }
    qs.push([`UPDATE sak.sample SET source_hash = $2, auto_at = now() WHERE id = $1`, [smp.id, evidenceHash(E)]]);
  }
  for (let i = 0; i < qs.length; i += 200) await tx(qs.slice(i, i + 200));
  return samples.length;
}
export async function rerunSample(user, sampleId) {
  const smp = await one('SELECT * FROM sak.sample WHERE id = $1', [sampleId]);
  if (!smp) fail('Sampel tidak ditemukan.', 404);
  const s = await loadSession(smp.session_id); editable(s);
  await autoEvaluate(s.id, [smp.id]);
  await tx([alog(user.id, { session: s.id, entity: 'sample', id: smp.id, action: 'AUTO_RERUN' })]);
  return { ok: true };
}

/* ---------- validasi auditor (UC-05, BR-011) ---------- */
export async function answer(user, resultId, b) {
  const r = await one(`SELECT r.*, x.code, x.na_allowed, smp.session_id, smp.status AS sample_status FROM sak.result r JOIN sak.indicator x ON x.id = r.indicator_id JOIN sak.sample smp ON smp.id = r.sample_id WHERE r.id = $1`, [resultId]);
  if (!r) fail('Hasil indikator tidak ditemukan.', 404);
  const s = await loadSession(r.session_id); editable(s);
  if (r.sample_status !== 'ACTIVE') fail('Sampel ini sudah diganti.', 409);
  const ans = b.answer === null ? null : String(b.answer || '').toUpperCase();
  if (ans !== null && !['YA', 'TIDAK', 'NA'].includes(ans)) fail('Jawaban harus Ya atau Tidak.');
  if (ans === 'NA' && !r.na_allowed && r.machine_status !== 'NOT_APPLICABLE') fail('Indikator ini tidak memiliki aturan "tidak berlaku" yang disahkan (BR-009).', 409);
  const sug = r.machine_status === 'AUTO_YA' ? 'YA' : r.machine_status === 'AUTO_TIDAK' ? 'TIDAK' : null;
  const override = !!(sug && ans && ans !== sug);
  const reason = txt(b.reason, 1000);
  if (override && reason.length < 5) fail(`Anda mengubah hasil mesin (${sug === 'YA' ? 'Ya' : 'Tidak'} → ${ans === 'YA' ? 'Ya' : 'Tidak'}). Alasan wajib diisi.`, 400, { field: 'reason', code: 'SAK-REASON' });
  if (ans && ['NO_DATA', 'CONFLICT'].includes(r.machine_status) && reason.length < 5) fail('Data RME tidak tersedia/konflik: tuliskan sumber yang Anda verifikasi (mis. berkas fisik) sebagai alasan.', 400, { field: 'reason', code: 'SAK-REASON' });
  const qs = [[`UPDATE sak.result SET final_answer = $2::text, score = $3, overridden = $4, override_reason = $5, reviewer_id = $6, reviewed_at = CASE WHEN $2::text IS NULL THEN NULL ELSE now() END, updated_at = now() WHERE id = $1`,
    [r.id, ans, ans === 'YA' ? 1 : ans === 'TIDAK' ? 0 : null, override, reason || null, ans ? user.id : null]],
  alog(user.id, { session: s.id, entity: 'result', id: r.id, action: override ? 'RESULT_OVERRIDE' : 'RESULT_VALIDATE', before: { machine: r.machine_status, final: r.final_answer }, after: { final: ans, indicator: r.code }, reason })];
  if (s.status === 'SAMPLED') qs.push([`UPDATE sak.session SET status = 'IN_REVIEW', locked_at = now(), updated_at = now() WHERE id = $1`, [s.id]], alog(user.id, { session: s.id, entity: 'session', id: s.id, action: 'SAMPLE_LOCK' }));
  await tx(qs);
  return { ok: true, override };
}
/* Konfirmasi massal hanya untuk indikator mode AUTO dengan hasil deterministik (bab 15.5) */
export async function bulkConfirm(user, { session_id, sample_id = null }) {
  const s = await loadSession(session_id); editable(s);
  const rows = await q(`SELECT r.id, r.machine_status, x.code FROM sak.result r JOIN sak.indicator x ON x.id = r.indicator_id JOIN sak.sample smp ON smp.id = r.sample_id
    WHERE smp.session_id = $1 AND smp.status = 'ACTIVE' ${sample_id ? 'AND smp.id = $2' : ''} AND x.mode = 'AUTO' AND r.final_answer IS NULL AND r.machine_status IN ('AUTO_YA','AUTO_TIDAK')`, sample_id ? [s.id, sample_id] : [s.id]);
  if (!rows.length) return { confirmed: 0 };
  const qs = rows.map(r => [`UPDATE sak.result SET final_answer = $2, score = $3, reviewer_id = $4, reviewed_at = now(), updated_at = now() WHERE id = $1 AND final_answer IS NULL`,
    [r.id, r.machine_status === 'AUTO_YA' ? 'YA' : 'TIDAK', r.machine_status === 'AUTO_YA' ? 1 : 0, user.id]]);
  qs.push(alog(user.id, { session: s.id, entity: 'session', id: s.id, action: 'BULK_CONFIRM', after: { count: rows.length, sample: sample_id } }));
  if (s.status === 'SAMPLED') qs.push([`UPDATE sak.session SET status = 'IN_REVIEW', locked_at = now(), updated_at = now() WHERE id = $1`, [s.id]]);
  await tx(qs);
  return { confirmed: rows.length };
}

/* ---------- skor (bab 10, BR-014) ---------- */
async function domainScores(sessionIds) {
  if (!sessionIds.length) return [];
  return q(`SELECT smp.session_id, d.code, d.name, d.seq, count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den,
      count(*)::int AS total, count(r.final_answer)::int AS done
    FROM sak.result r JOIN sak.sample smp ON smp.id = r.sample_id JOIN sak.indicator x ON x.id = r.indicator_id JOIN sak.domain d ON d.id = x.domain_id
    WHERE smp.session_id = ANY($1::uuid[]) AND smp.status = 'ACTIVE' GROUP BY smp.session_id, d.code, d.name, d.seq ORDER BY d.seq`, [sessionIds]);
}

export async function finalize(user, id) {
  const s = await loadSession(id); editable(s);
  if (!s.sampled_at) fail('Sesi belum disampling.', 409);
  const [{ pending, active }] = await q(`SELECT count(*) FILTER (WHERE r.final_answer IS NULL)::int AS pending, count(DISTINCT smp.id)::int AS active
    FROM sak.sample smp LEFT JOIN sak.result r ON r.sample_id = smp.id WHERE smp.session_id = $1 AND smp.status = 'ACTIVE'`, [id]);
  if (pending) fail(`Masih ada ${pending} indikator tanpa status akhir. Finalisasi hanya bila semua indikator sampel sudah divalidasi.`, 409, { code: 'SAK-PENDING' });
  if (active !== s.sample_n) fail(`Jumlah sampel aktif (${active}) tidak sama dengan n (${s.sample_n}).`, 409);
  const [inst, doms, smps, inds] = await Promise.all([
    instrumentOf(s.version_id), domainScores([id]),
    q(`SELECT smp.encounter_id, smp.order_no, smp.stratum, count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den FROM sak.sample smp JOIN sak.result r ON r.sample_id = smp.id
       WHERE smp.session_id = $1 AND smp.status = 'ACTIVE' GROUP BY 1, 2, 3 ORDER BY smp.order_no`, [id]),
    q(`SELECT x.code, x.text, d.code AS domain, count(*) FILTER (WHERE r.score = 1)::int AS num, count(*) FILTER (WHERE r.score = 0)::int AS no, count(r.score)::int AS den
       FROM sak.result r JOIN sak.sample smp ON smp.id = r.sample_id JOIN sak.indicator x ON x.id = r.indicator_id JOIN sak.domain d ON d.id = x.domain_id
       WHERE smp.session_id = $1 AND smp.status = 'ACTIVE' GROUP BY x.code, x.text, d.code, x.seq ORDER BY x.seq`, [id]),
  ]);
  const num = doms.reduce((t, d) => t + d.num, 0); const den = doms.reduce((t, d) => t + d.den, 0);
  const snap = {
    instrument: { code: inst.instrument_code, version: inst.version_no, domains: inst.domains.map(d => ({ code: d.code, name: d.name })), indicators: inst.indicators.map(x => ({ code: x.code, domain: x.domain_code, text: x.text, mode: x.mode })) },
    sampling: { N: s.population_n, n: s.sample_n, method: s.method, z: +s.z, p: +s.p, e: +s.e, seed: s.seed, algorithm: s.algorithm_version, population_hash: s.population_hash, criteria: s.criteria },
    samples: smps.map(x => ({ encounter_id: x.encounter_id, order: x.order_no, stratum: x.stratum, num: x.num, den: x.den })),
    domains: doms.map(d => ({ code: d.code, name: d.name, num: d.num, den: d.den, pct: pct(d.num, d.den) })),
    indicators: inds.map(x => ({ code: x.code, domain: x.domain, num: x.num, no: x.no, den: x.den, pct: pct(x.num, x.den) })),
    total: { num, den, pct: pct(num, den) }, formula: 'Skor (%) = Σ jawaban YA ÷ Σ (indikator applicable × sampel applicable) × 100; YA = 1, TIDAK = 0',
    finalized_at: new Date().toISOString(),
  };
  const qs = [[`UPDATE sak.session SET status = 'FINAL', numerator = $2, denominator = $3, score_pct = $4, snapshot = $5, finalized_by = $6, finalized_at = now(), updated_at = now() WHERE id = $1`,
    [id, num, den, pct(num, den), JSON.stringify(snap), user.id]],
  alog(user.id, { session: id, entity: 'session', id, action: 'FINALIZE', after: snap.total })];
  const cfg = await settings();
  if (cfg.rtl.auto_findings) {
    const due = addDays(today(), cfg.rtl.default_due_days || 30);
    for (const x of inds.filter(i => i.no > 0)) {
      const p = pct(x.no, x.den);
      const sev = p >= cfg.rtl.severity_high_pct ? 'HIGH' : p >= cfg.rtl.severity_medium_pct ? 'MEDIUM' : 'LOW';
      qs.push([`INSERT INTO sak.finding (session_id, period_id, unit_key, unit_name, domain_code, indicator_code, severity, title, description, sample_count, sample_total, due_date, auto_generated, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,true,$13) ON CONFLICT DO NOTHING`,
        [id, s.period_id, s.unit_key, s.unit_name, x.domain, x.code, sev, `${x.code} · ${x.text}`, `${x.no} dari ${x.den} berkas (${p}%) tidak memenuhi indikator pada ${s.unit_name}, periode ${s.period_name}.`, x.no, x.den, due, user.id]]);
    }
  }
  await tx(qs);
  return snap.total;
}
export async function reopen(user, id, reason) {
  const s = await loadSession(id);
  if (s.status !== 'FINAL') fail('Hanya sesi final yang dapat dibuka kembali.', 409);
  if (txt(reason).length < 10) fail('Alasan pembukaan kembali wajib diisi (min. 10 karakter).', 400, { field: 'reason' });
  await tx([[`UPDATE sak.session SET status = 'IN_REVIEW', reopen_count = reopen_count + 1, updated_at = now() WHERE id = $1`, [id]],
    alog(user.id, { session: id, entity: 'session', id, action: 'REOPEN', before: s.snapshot?.total || null, reason })]);
  return { ok: true };
}
export async function cancelSession(user, id, reason) {
  const s = await loadSession(id);
  if (s.status === 'FINAL') fail('Sesi final tidak dapat dibatalkan.', 409);
  if (txt(reason).length < 5) fail('Alasan pembatalan wajib diisi.', 400, { field: 'reason' });
  await tx([[`UPDATE sak.session SET status = 'CANCELLED', updated_at = now() WHERE id = $1`, [id]], alog(user.id, { session: id, entity: 'session', id, action: 'CANCEL', reason })]);
  return { ok: true };
}

/* ---------- tampilan sesi & sampel ---------- */
const progressSql = `(SELECT json_build_object('total', count(r.id), 'done', count(r.final_answer), 'num', count(*) FILTER (WHERE r.score = 1), 'den', count(r.score),
    'review', count(*) FILTER (WHERE r.final_answer IS NULL AND r.machine_status IN ('NEEDS_REVIEW','NO_DATA','CONFLICT')), 'nodata', count(*) FILTER (WHERE r.machine_status = 'NO_DATA'))
  FROM sak.sample smp JOIN sak.result r ON r.sample_id = smp.id WHERE smp.session_id = s.id AND smp.status = 'ACTIVE')`;
export async function sessions(sc, { period_id = null, type = '', status = '' } = {}) {
  const rows = await q(`SELECT s.id, s.period_id, s.unit_key, s.unit_name, s.service_type, s.status, s.population_n, s.sample_n, s.method, s.score_pct, s.created_at, s.updated_at, s.finalized_at,
      p.name AS period_name, v.version_no, ${progressSql} AS progress
    FROM sak.session s JOIN sak.period p ON p.id = s.period_id JOIN sak.instrument_version v ON v.id = s.version_id
    WHERE s.status <> 'CANCELLED' ${period_id ? 'AND s.period_id = $1' : 'AND $1::int IS NULL'} ORDER BY p.end_date DESC, s.service_type, s.unit_name`, [period_id || null]);
  return rows.filter(r => sc.inScope(r.unit_key) && (!type || r.service_type === type) && (!status || r.status === status));
}
export async function sessionDetail(sc, id) {
  const s = await loadSession(id);
  if (!sc.inScope(s.unit_key)) fail('Unit ini di luar lingkup akses Anda.', 403, { code: 'ACC-403' });
  const [inst, smps, doms, logs, ver] = await Promise.all([
    instrumentOf(s.version_id),
    q(`SELECT smp.id, smp.encounter_id, smp.order_no, smp.reserve, smp.stratum, smp.status, smp.replace_reason, smp.auto_at,
        en.encounter_number, en.period_start, en.period_end, p.full_name, p.mrn,
        count(r.id)::int AS total, count(r.final_answer)::int AS done, count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den,
        count(*) FILTER (WHERE r.final_answer IS NULL AND r.machine_status IN ('NEEDS_REVIEW','NO_DATA','CONFLICT'))::int AS review,
        count(*) FILTER (WHERE r.machine_status = 'AUTO_YA')::int AS auto_ya, count(*) FILTER (WHERE r.machine_status = 'AUTO_TIDAK')::int AS auto_tidak, count(*) FILTER (WHERE r.machine_status = 'NO_DATA')::int AS nodata
      FROM sak.sample smp JOIN reg.encounter en ON en.encounter_id = smp.encounter_id JOIN reg.patient p ON p.patient_id = smp.patient_id
      LEFT JOIN sak.result r ON r.sample_id = smp.id WHERE smp.session_id = $1 GROUP BY smp.id, en.encounter_id, p.patient_id ORDER BY smp.reserve, smp.order_no`, [id]),
    domainScores([id]),
    q(`SELECT l.action, l.reason, l.after_json, l.created_at, u.nama AS actor FROM sak.audit_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.session_id = $1 ORDER BY l.created_at DESC LIMIT 60`, [id]),
    verifyMeta(s),
  ]);
  const strata = s.population.reduce((m, x) => ((m[x.s] = (m[x.s] || 0) + 1), m), {});
  const cfg = await settings();
  return {
    session: { ...s, population: undefined, strata, sampling_cfg: cfg.sampling, ...ver },
    instrument: { id: inst.id, version_no: inst.version_no, domains: inst.domains, indicators: inst.indicators.map(({ rule, ...x }) => x) },
    samples: smps.map(x => ({ ...x, full_name: sc.identity ? x.full_name : maskName(x.full_name), mrn: sc.identity ? x.mrn : maskMrn(x.mrn) })),
    domains: doms, log: logs, identity: sc.identity,
  };
}
const verifyMeta = s => ({ preview: s.sampled_at ? null : { N: s.population_n || 0, ...sampleSize(s.population_n || 0, {}) } });
export async function sampleDetail(sc, sampleId) {
  const smp = await one(`SELECT smp.*, en.encounter_number, en.encounter_class, en.status AS enc_status, en.period_start, en.period_end, p.full_name, p.mrn, p.gender_code, p.birth_date
    FROM sak.sample smp JOIN reg.encounter en ON en.encounter_id = smp.encounter_id JOIN reg.patient p ON p.patient_id = smp.patient_id WHERE smp.id = $1`, [sampleId]);
  if (!smp) fail('Sampel tidak ditemukan.', 404);
  const s = await loadSession(smp.session_id);
  if (!sc.inScope(s.unit_key)) fail('Unit ini di luar lingkup akses Anda.', 403, { code: 'ACC-403' });
  const [results, ev, siblings] = await Promise.all([
    q(`SELECT r.id, r.indicator_id, r.machine_status, r.machine_note, r.evidence, r.final_answer, r.score, r.overridden, r.override_reason, r.reviewed_at, u.nama AS reviewer,
        x.code, x.text, x.definition, x.guidance, x.mode, x.na_allowed, d.code AS domain_code, d.name AS domain_name
      FROM sak.result r JOIN sak.indicator x ON x.id = r.indicator_id JOIN sak.domain d ON d.id = x.domain_id LEFT JOIN users u ON u.id = r.reviewer_id WHERE r.sample_id = $1 ORDER BY x.seq`, [sampleId]),
    smp.status === 'ACTIVE' ? loadEvidence([smp.encounter_id]) : Promise.resolve({}),
    q(`SELECT id, order_no FROM sak.sample WHERE session_id = $1 AND status = 'ACTIVE' ORDER BY order_no`, [s.id]),
  ]);
  const E = ev[smp.encounter_id];
  const changed = !!(E && smp.source_hash && evidenceHash(E) !== smp.source_hash);
  const idx = siblings.findIndex(x => x.id === smp.id);
  const summary = E ? { assessments: E.asm.length, notes: E.notes.length, nurse_notes: E.notes.filter(n => /^(PERAWAT|BIDAN)/.test(n.grp || '')).length, diagnoses: E.nc.length, vitals: E.vit?.n || 0, team: E.team.length,
    stay: E.stay ? { start: E.stay.start_at, end: E.stay.end_at, active: E.stay.active } : null } : null;
  if (sc.identity) await tx([alog(sc.actor, { session: s.id, entity: 'sample', id: smp.id, action: 'SAMPLE_VIEW' })]);
  return {
    session: { id: s.id, status: s.status, unit_name: s.unit_name, service_type: s.service_type, period_name: s.period_name },
    sample: { ...smp, full_name: sc.identity ? smp.full_name : maskName(smp.full_name), mrn: sc.identity ? smp.mrn : maskMrn(smp.mrn), birth_date: sc.identity ? smp.birth_date : null },
    results, changed, summary, identity: sc.identity,
    nav: { index: idx + 1, total: siblings.length, prev: siblings[idx - 1]?.id || null, next: siblings[idx + 1]?.id || null },
  };
}

/* ---------- temuan & RTL (bab 16) ---------- */
export const FINDING_STATUS = { OPEN: 'Terbuka', ASSIGNED: 'PIC ditetapkan', IN_PROGRESS: 'Dalam proses', SUBMITTED: 'Menunggu verifikasi', NEEDS_REVISION: 'Perlu revisi', VERIFIED_CLOSED: 'Selesai terverifikasi', CANCELLED: 'Dibatalkan' };
export const ROOT_CAUSES = ['SDM', 'Proses', 'Sistem/Aplikasi', 'Sarana', 'Kebijakan', 'Edukasi/Pelatihan', 'Lainnya'];
const CLOSED = ['VERIFIED_CLOSED', 'CANCELLED'];
export async function findings(sc, { status = '', unit = '', severity = '', period_id = null, overdue = false } = {}) {
  const rows = await q(`SELECT f.*, pu.nama AS pic_name, p.name AS period_name,
      (SELECT count(*)::int FROM sak.action a WHERE a.finding_id = f.id AND a.status <> 'CANCELLED') AS actions,
      (SELECT count(*)::int FROM sak.action a WHERE a.finding_id = f.id AND a.status = 'DONE') AS actions_done
    FROM sak.finding f LEFT JOIN users pu ON pu.id = f.pic_id LEFT JOIN sak.period p ON p.id = f.period_id
    WHERE ($1::int IS NULL OR f.period_id = $1) ORDER BY (f.status IN ('VERIFIED_CLOSED','CANCELLED')), CASE f.severity WHEN 'HIGH' THEN 0 WHEN 'MEDIUM' THEN 1 ELSE 2 END, f.due_date NULLS LAST, f.created_at DESC LIMIT 500`, [period_id || null]);
  const t = today();
  return rows.map(f => ({ ...f, overdue: !CLOSED.includes(f.status) && f.due_date && jkDate(f.due_date) < t, due_soon: !CLOSED.includes(f.status) && f.due_date && jkDate(f.due_date) >= t && jkDate(f.due_date) <= addDays(t, 3) }))
    .filter(f => sc.inScope(f.unit_key) && (!status || (status === 'open' ? !CLOSED.includes(f.status) : f.status === status)) && (!unit || f.unit_key === unit) && (!severity || f.severity === severity) && (!overdue || f.overdue));
}
export async function findingDetail(sc, id) {
  const f = await one(`SELECT f.*, pu.nama AS pic_name, su.nama AS submitted_name, vu.nama AS verified_name, cu.nama AS created_name, p.name AS period_name, p.end_date
    FROM sak.finding f LEFT JOIN users pu ON pu.id = f.pic_id LEFT JOIN users su ON su.id = f.submitted_by LEFT JOIN users vu ON vu.id = f.verified_by LEFT JOIN users cu ON cu.id = f.created_by LEFT JOIN sak.period p ON p.id = f.period_id WHERE f.id = $1`, [id]);
  if (!f) fail('Temuan tidak ditemukan.', 404);
  if (!sc.inScope(f.unit_key)) fail('Temuan ini di luar lingkup unit Anda.', 403, { code: 'ACC-403' });
  const [actions, log, effect] = await Promise.all([
    q(`SELECT a.*, u.nama AS owner_name FROM sak.action a LEFT JOIN users u ON u.id = a.owner_id WHERE a.finding_id = $1 ORDER BY a.created_at`, [id]),
    q(`SELECT l.action, l.reason, l.after_json, l.created_at, u.nama AS actor FROM sak.audit_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.finding_id = $1 ORDER BY l.created_at DESC LIMIT 40`, [id]),
    // efektivitas: bandingkan hasil indikator yang sama pada periode berikutnya (jangan hanya karena RTL ditandai selesai)
    f.indicator_code && f.end_date ? q(`SELECT p.name, s.status, count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den
        FROM sak.session s JOIN sak.period p ON p.id = s.period_id JOIN sak.sample smp ON smp.session_id = s.id AND smp.status = 'ACTIVE' JOIN sak.result r ON r.sample_id = smp.id JOIN sak.indicator x ON x.id = r.indicator_id
        WHERE s.unit_key = $1 AND x.code = $2 AND p.end_date > $3 AND s.status <> 'CANCELLED' GROUP BY p.name, p.end_date, s.status ORDER BY p.end_date LIMIT 3`, [f.unit_key, f.indicator_code, f.end_date]) : Promise.resolve([]),
  ]);
  const t = today();
  return { finding: { ...f, overdue: !CLOSED.includes(f.status) && f.due_date && jkDate(f.due_date) < t, baseline_pct: f.sample_total ? pct(f.sample_total - f.sample_count, f.sample_total) : null },
    actions, log, effect: effect.map(e => ({ ...e, pct: pct(e.num, e.den) })) };
}
export async function createFinding(user, sc, b) {
  const units = await sakUnits();
  const u = units.find(x => x.key === b.unit_key);
  if (!u) fail('Pilih unit layanan.', 400, { field: 'unit_key' });
  if (!sc.inScope(u.key)) fail('Unit di luar lingkup Anda.', 403);
  const title = txt(b.title, 300);
  if (title.length < 5) fail('Judul temuan wajib diisi.', 400, { field: 'title' });
  const sev = ['HIGH', 'MEDIUM', 'LOW'].includes(b.severity) ? b.severity : 'MEDIUM';
  const cfg = await settings();
  const r = await one(`INSERT INTO sak.finding (session_id, period_id, unit_key, unit_name, domain_code, indicator_code, category, severity, title, description, due_date, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
    [b.session_id || null, Number(b.period_id) || null, u.key, u.name, txt(b.domain_code, 4) || null, txt(b.indicator_code, 8) || null, txt(b.category, 30) || 'DOKUMENTASI', sev, title, txt(b.description), isDate(b.due_date) ? b.due_date : addDays(today(), cfg.rtl.default_due_days || 30), user.id]);
  await tx([alog(user.id, { finding: r.id, entity: 'finding', id: r.id, action: 'FINDING_CREATE', after: { title, sev, unit: u.key } })]);
  return r;
}
export async function updateFinding(user, sc, id, b) {
  const { finding: f } = await findingDetail(sc, id);
  const act = b.action;
  const can = { rtl: sc.rtl || sc.audit || sc.approve, verify: sc.approve || sc.audit };
  const qs = [];
  const set = (status, extra = {}) => { qs.push([`UPDATE sak.finding SET status = $2, updated_at = now() ${Object.keys(extra).map((k, i) => `, ${k} = $${i + 3}`).join('')} WHERE id = $1`, [id, status, ...Object.values(extra)]]); };
  if (CLOSED.includes(f.status) && act !== 'reopen') fail('Temuan sudah ditutup.', 409);
  if (act === 'update') {
    if (!can.rtl) fail('Anda tidak berwenang mengubah temuan.', 403);
    const pic = b.pic_id === undefined ? f.pic_id : Number(b.pic_id) || null;
    const roots = Array.isArray(b.root_causes) ? b.root_causes.filter(x => ROOT_CAUSES.includes(x)) : f.root_causes;
    qs.push([`UPDATE sak.finding SET pic_id = $2, due_date = $3, root_causes = $4, root_analysis = $5, success_indicator = $6, severity = $7,
      status = CASE WHEN status = 'OPEN' AND $2::int IS NOT NULL THEN 'ASSIGNED' ELSE status END, updated_at = now() WHERE id = $1`,
      [id, pic, isDate(b.due_date) ? b.due_date : f.due_date, roots, b.root_analysis != null ? txt(b.root_analysis) : f.root_analysis, b.success_indicator != null ? txt(b.success_indicator, 500) : f.success_indicator,
        ['HIGH', 'MEDIUM', 'LOW'].includes(b.severity) && (sc.audit || sc.approve) ? b.severity : f.severity]]);
    qs.push(alog(user.id, { finding: id, entity: 'finding', id, action: 'FINDING_UPDATE', before: { pic: f.pic_id, due: f.due_date }, after: { pic, due: b.due_date, roots } }));
  } else if (act === 'action_add') {
    if (!can.rtl) fail('Anda tidak berwenang menyusun RTL.', 403);
    const plan = txt(b.plan, 1000);
    if (plan.length < 5) fail('Uraian tindakan wajib diisi.', 400, { field: 'plan' });
    qs.push([`INSERT INTO sak.action (finding_id, plan, owner_id, due_date, created_by) VALUES ($1,$2,$3,$4,$5)`, [id, plan, Number(b.owner_id) || f.pic_id || null, isDate(b.due_date) ? b.due_date : f.due_date, user.id]]);
    if (['OPEN', 'ASSIGNED', 'NEEDS_REVISION'].includes(f.status)) set('IN_PROGRESS');
    qs.push(alog(user.id, { finding: id, entity: 'action', action: 'ACTION_ADD', after: { plan } }));
  } else if (act === 'action_done' || act === 'action_undo' || act === 'action_cancel') {
    if (!can.rtl) fail('Anda tidak berwenang.', 403);
    const a = await one('SELECT * FROM sak.action WHERE id = $1 AND finding_id = $2', [b.action_id, id]);
    if (!a) fail('Tindakan tidak ditemukan.', 404);
    if (act === 'action_done' && txt(b.evidence_note).length < 5) fail('Tuliskan bukti penyelesaian (mis. notulen pelatihan, SPO baru, hasil audit ulang).', 400, { field: 'evidence_note' });
    qs.push([`UPDATE sak.action SET status = $2::text, evidence_note = COALESCE($3::text, evidence_note), done_at = CASE WHEN $2::text = 'DONE' THEN now() END, updated_at = now() WHERE id = $1`,
      [a.id, act === 'action_done' ? 'DONE' : act === 'action_cancel' ? 'CANCELLED' : 'OPEN', act === 'action_done' ? txt(b.evidence_note, 1000) : null]]);
    qs.push(alog(user.id, { finding: id, entity: 'action', id: a.id, action: act.toUpperCase() }));
  } else if (act === 'submit') {
    if (!can.rtl) fail('Anda tidak berwenang.', 403);
    const acts = await q(`SELECT status FROM sak.action WHERE finding_id = $1 AND status <> 'CANCELLED'`, [id]);
    if (!f.pic_id) fail('Tetapkan PIC terlebih dahulu.', 409, { field: 'pic_id' });
    if (!acts.length) fail('Tambahkan minimal satu rencana tindakan.', 409);
    if (acts.some(a => a.status !== 'DONE')) fail('Semua tindakan harus selesai dengan bukti sebelum diajukan verifikasi.', 409);
    set('SUBMITTED', { submitted_by: user.id, submitted_at: new Date().toISOString() });
    qs.push(alog(user.id, { finding: id, entity: 'finding', id, action: 'SUBMIT' }));
  } else if (act === 'verify' || act === 'revise') {
    if (!can.verify) fail('Verifikasi RTL hanya untuk auditor/approver.', 403);
    if (f.status !== 'SUBMITTED') fail('Temuan belum diajukan untuk verifikasi.', 409);
    const cfg = await settings();
    if (cfg.rtl.independent_verify && f.submitted_by === user.id && !sc.sys) fail('Verifikator harus berbeda dari pengaju RTL (pemisahan tugas).', 409);
    const note = txt(b.note, 1000);
    if (act === 'revise' && note.length < 5) fail('Tuliskan catatan revisi.', 400, { field: 'note' });
    set(act === 'verify' ? 'VERIFIED_CLOSED' : 'NEEDS_REVISION', { verified_by: user.id, verified_at: new Date().toISOString(), verify_note: note || null });
    qs.push(alog(user.id, { finding: id, entity: 'finding', id, action: act === 'verify' ? 'VERIFY_CLOSE' : 'NEEDS_REVISION', reason: note }));
  } else if (act === 'cancel') {
    if (!can.verify) fail('Pembatalan temuan hanya untuk auditor/approver.', 403);
    if (txt(b.note).length < 5) fail('Alasan pembatalan wajib diisi.', 400, { field: 'note' });
    set('CANCELLED'); qs.push(alog(user.id, { finding: id, entity: 'finding', id, action: 'CANCEL', reason: b.note }));
  } else fail('Aksi tidak dikenal.');
  await tx(qs);
  return { ok: true };
}

/* ---------- dashboard agregat (tanpa identitas pasien) ---------- */
export async function dashboard(sc, { period_id = null, type = '' } = {}) {
  const [ps, units, cfg] = await Promise.all([periods(), sakUnits(), settings()]);
  const period = ps.find(p => p.id === Number(period_id)) || ps.find(p => p.sessions > 0) || ps[0] || null;
  const enabled = units.filter(u => u.enabled && (!type || u.type === type));
  if (!period) return { periods: ps, period: null, units: enabled.length, cfg: pub(cfg) };
  const list = (await sessions(sc, { period_id: period.id, type }));
  const ids = list.map(s => s.id);
  const [doms, trendRows, fnd, integ, metrics] = await Promise.all([
    domainScores(ids),
    q(`SELECT p.id, p.name, p.end_date, count(DISTINCT s.id)::int AS sessions, count(DISTINCT s.id) FILTER (WHERE s.status = 'FINAL')::int AS final,
        count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den
      FROM sak.period p JOIN sak.session s ON s.period_id = p.id AND s.status <> 'CANCELLED' ${type ? 'AND s.service_type = $2' : 'AND $2::text IS NULL'}
      LEFT JOIN sak.sample smp ON smp.session_id = s.id AND smp.status = 'ACTIVE' LEFT JOIN sak.result r ON r.sample_id = smp.id
      WHERE p.end_date <= $1 GROUP BY p.id ORDER BY p.end_date DESC LIMIT 6`, [period.end_date, type || null]),
    findings(sc, { period_id: null, status: 'open' }),
    q(`SELECT (SELECT max(updated_at) FROM cws.clinical_note) AS notes_at, (SELECT max(updated_at) FROM cws.nursing_care) AS nc_at, (SELECT max(updated_at) FROM cws.assessment) AS asm_at`).then(r => r[0]).catch(() => null),
    ids.length ? one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE r.machine_status IN ('AUTO_YA','AUTO_TIDAK'))::int AS auto, count(r.final_answer)::int AS done,
        count(*) FILTER (WHERE r.machine_status = 'NO_DATA')::int AS nodata, count(*) FILTER (WHERE r.overridden)::int AS overridden,
        count(*) FILTER (WHERE jsonb_array_length(r.evidence) > 0)::int AS evidence, count(*) FILTER (WHERE r.machine_status <> 'NOT_APPLICABLE')::int AS applicable
      FROM sak.result r JOIN sak.sample smp ON smp.id = r.sample_id WHERE smp.session_id = ANY($1::uuid[]) AND smp.status = 'ACTIVE'`, [ids]) : null,
  ]);
  const visibleFindings = fnd.filter(f => !type || enabled.some(u => u.key === f.unit_key));
  const num = list.reduce((t, s) => t + (s.progress?.num || 0), 0); const den = list.reduce((t, s) => t + (s.progress?.den || 0), 0);
  const dom = Object.values(doms.reduce((m, d) => { const k = d.code; m[k] = m[k] || { code: k, name: d.name, seq: d.seq, num: 0, den: 0, done: 0, total: 0 }; m[k].num += d.num; m[k].den += d.den; m[k].done += d.done; m[k].total += d.total; return m; }, {}))
    .sort((a, b) => a.seq - b.seq).map(d => ({ ...d, pct: pct(d.num, d.den) }));
  const trend = trendRows.reverse().map(t => ({ ...t, pct: pct(t.num, t.den) }));
  const prev = trend.length > 1 ? trend[trend.length - 2] : null;
  const samplesDone = ids.length ? (await one(`SELECT count(*)::int AS n FROM sak.sample smp WHERE smp.session_id = ANY($1::uuid[]) AND smp.status = 'ACTIVE'
    AND NOT EXISTS (SELECT 1 FROM sak.result r WHERE r.sample_id = smp.id AND r.final_answer IS NULL) AND EXISTS (SELECT 1 FROM sak.result r WHERE r.sample_id = smp.id)`, [ids])).n : 0;
  const allFindings = await q(`SELECT count(*)::int AS due, count(*) FILTER (WHERE status = 'VERIFIED_CLOSED')::int AS closed FROM sak.finding WHERE due_date <= $1 AND status <> 'CANCELLED'`, [today()]).then(r => r[0]);
  const lastData = integ ? [integ.notes_at, integ.nc_at, integ.asm_at].filter(Boolean).sort().pop() : null;
  return {
    periods: ps, period, cfg: pub(cfg),
    kpi: {
      units_total: enabled.length, units_eval: list.length, units_final: list.filter(s => s.status === 'FINAL').length,
      population: list.reduce((t, s) => t + (s.population_n || 0), 0), samples: list.reduce((t, s) => t + (s.sample_n || 0), 0), samples_done: samplesDone,
      score: pct(num, den), num, den, delta: prev && prev.pct != null && pct(num, den) != null ? Math.round((pct(num, den) - prev.pct) * 10) / 10 : null, prev_name: prev?.name || null,
      preliminary: list.some(s => s.status !== 'FINAL'),
      findings_open: visibleFindings.length, findings_high: visibleFindings.filter(f => f.severity === 'HIGH').length, findings_overdue: visibleFindings.filter(f => f.overdue).length,
    },
    sessions: list, domains: dom, trend, findings: visibleFindings.slice(0, 6),
    integration: { ok: !!integ, last_data: lastData, nodata: metrics?.nodata || 0 },
    metrics: metrics ? {
      automation: pct(metrics.auto, metrics.applicable), review: pct(metrics.done, metrics.total), evidence: pct(metrics.evidence, metrics.applicable), override: pct(metrics.overridden, metrics.done),
      closure: pct(allFindings.closed, allFindings.due),
    } : null,
  };
}
const pub = cfg => ({ thresholds: cfg.thresholds, sampling: cfg.sampling, rtl: cfg.rtl });

export async function exportCsv(sc, { period_id }) {
  const list = await sessions(sc, { period_id });
  const doms = await domainScores(list.map(s => s.id));
  const codes = ['A', 'B', 'C', 'D', 'E', 'F'];
  const head = ['Periode', 'Unit', 'Jenis Layanan', 'Status', 'Populasi N', 'Sampel n', 'Metode', 'Skor %', 'Pembilang', 'Penyebut', ...codes.map(c => `Domain ${c} %`)];
  const esc = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = list.map(s => [s.period_name, s.unit_name, TYPE_LABEL[s.service_type], s.status, s.population_n, s.sample_n, s.method, pct(s.progress?.num, s.progress?.den), s.progress?.num, s.progress?.den,
    ...codes.map(c => { const d = doms.find(x => x.session_id === s.id && x.code === c); return d ? pct(d.num, d.den) : ''; })]);
  return { csv: '﻿' + [head, ...rows].map(r => r.map(esc).join(',')).join('\n'), count: rows.length };
}

/* ---------- master instrumen berversi (UC-01) ---------- */
export async function instrumentOverview() {
  const vers = await q(`SELECT v.id, v.version_no, v.status, v.effective_from, v.effective_to, v.notes, v.updated_at, v.submitted_by, u.nama AS approved_name,
      (SELECT count(*)::int FROM sak.session s WHERE s.version_id = v.id AND s.status <> 'CANCELLED') AS used, (SELECT count(*)::int FROM sak.indicator x WHERE x.version_id = v.id) AS indicators
    FROM sak.instrument_version v LEFT JOIN users u ON u.id = v.approved_by ORDER BY v.version_no DESC`);
  return vers;
}
export async function cloneVersion(user, fromId) {
  if (await one(`SELECT 1 FROM sak.instrument_version WHERE status IN ('DRAFT','REVIEW','APPROVED')`)) fail('Masih ada versi draft/review. Selesaikan atau terbitkan dulu.', 409);
  const v = await one('SELECT * FROM sak.instrument_version WHERE id = $1', [fromId]);
  if (!v) fail('Versi sumber tidak ditemukan.', 404);
  const no = (await one('SELECT max(version_no) AS m FROM sak.instrument_version WHERE instrument_id = $1', [v.instrument_id])).m + 1;
  const nv = await one(`INSERT INTO sak.instrument_version (instrument_id, version_no, status, notes, source, created_by) VALUES ($1,$2,'DRAFT',$3,$4,$5) RETURNING id`, [v.instrument_id, no, `Turunan dari v${v.version_no}`, v.source, user.id]);
  const doms = await q('SELECT * FROM sak.domain WHERE version_id = $1', [fromId]);
  for (const d of doms) {
    const nd = await one('INSERT INTO sak.domain (version_id, code, name, seq) VALUES ($1,$2,$3,$4) RETURNING id', [nv.id, d.code, d.name, d.seq]);
    await q(`INSERT INTO sak.indicator (version_id, domain_id, code, text, definition, guidance, mode, rule, service_types, na_allowed, seq)
      SELECT $1, $2, code, text, definition, guidance, mode, rule, service_types, na_allowed, seq FROM sak.indicator WHERE domain_id = $3`, [nv.id, nd.id, d.id]);
  }
  await tx([alog(user.id, { entity: 'instrument', id: nv.id, action: 'VERSION_DRAFT', after: { from: v.version_no, to: no } })]);
  return { id: nv.id, version_no: no };
}
export async function updateIndicator(user, id, b) {
  const x = await one('SELECT x.*, v.status FROM sak.indicator x JOIN sak.instrument_version v ON v.id = x.version_id WHERE x.id = $1', [id]);
  if (!x) fail('Indikator tidak ditemukan.', 404);
  if (x.status !== 'DRAFT') fail('Hanya versi DRAFT yang dapat diubah. Versi terbit bersifat immutable (BR-006).', 409);
  const text = txt(b.text, 500) || x.text;
  const types = Array.isArray(b.service_types) ? b.service_types.filter(t => ['RI', 'RJ', 'IGD'].includes(t)) : x.service_types;
  if (!types.length) fail('Indikator harus berlaku minimal untuk satu jenis layanan.', 400, { field: 'service_types' });
  const mode = ['AUTO', 'HYBRID', 'MANUAL'].includes(b.mode) ? b.mode : x.mode;
  await tx([[`UPDATE sak.indicator SET text = $2, definition = $3, guidance = $4, mode = $5, service_types = $6, na_allowed = $7 WHERE id = $1`,
    [id, text, b.definition != null ? txt(b.definition) : x.definition, b.guidance != null ? txt(b.guidance) : x.guidance, mode, types, b.na_allowed != null ? !!b.na_allowed : x.na_allowed]],
  [`UPDATE sak.instrument_version SET updated_at = now() WHERE id = $1`, [x.version_id]],
  alog(user.id, { entity: 'indicator', id, action: 'INDICATOR_UPDATE', before: { text: x.text, mode: x.mode, types: x.service_types }, after: { text, mode, types } })]);
  return { ok: true };
}
export async function versionAction(user, sc, id, b) {
  const v = await one('SELECT * FROM sak.instrument_version WHERE id = $1', [id]);
  if (!v) fail('Versi tidak ditemukan.', 404);
  const act = b.action;
  if (act === 'notes') {
    if (v.status !== 'DRAFT') fail('Hanya draft yang dapat diubah.', 409);
    await tx([[`UPDATE sak.instrument_version SET notes = $2, effective_from = $3, updated_at = now() WHERE id = $1`, [id, txt(b.notes, 1000), isDate(b.effective_from) ? b.effective_from : null]]]);
    return { ok: true };
  }
  if (act === 'submit') {
    if (!sc.instrument) fail('Hanya admin instrumen.', 403);
    if (v.status !== 'DRAFT') fail('Hanya draft yang dapat diajukan.', 409);
    await tx([[`UPDATE sak.instrument_version SET status = 'REVIEW', submitted_by = $2, updated_at = now() WHERE id = $1`, [id, user.id]], alog(user.id, { entity: 'instrument', id, action: 'VERSION_SUBMIT' })]);
    return { ok: true };
  }
  if (act === 'reject') {
    if (!sc.approve) fail('Hanya approver instrumen.', 403);
    if (v.status !== 'REVIEW') fail('Versi tidak dalam review.', 409);
    if (txt(b.reason).length < 5) fail('Alasan pengembalian wajib diisi.', 400, { field: 'reason' });
    await tx([[`UPDATE sak.instrument_version SET status = 'DRAFT', updated_at = now() WHERE id = $1`, [id]], alog(user.id, { entity: 'instrument', id, action: 'VERSION_RETURN', reason: b.reason })]);
    return { ok: true };
  }
  if (act === 'publish') {
    if (!sc.approve) fail('Pengesahan hanya oleh approver instrumen.', 403);
    if (v.status !== 'REVIEW') fail('Versi harus diajukan (review) sebelum disahkan.', 409);
    if (v.submitted_by === user.id && !sc.sys) fail('Pembuat/pengaju instrumen tidak boleh menjadi approver tunggal (pemisahan tugas).', 409);
    const eff = isDate(b.effective_from) ? b.effective_from : v.effective_from ? jkDate(v.effective_from) : today();
    await tx([
      [`UPDATE sak.instrument_version SET status = 'RETIRED', effective_to = ($2::date - 1), updated_at = now() WHERE instrument_id = $1 AND status = 'PUBLISHED'`, [v.instrument_id, eff]],
      [`UPDATE sak.instrument_version SET status = 'PUBLISHED', effective_from = $2, approved_by = $3, approved_at = now(), published_at = now(), updated_at = now() WHERE id = $1`, [id, eff, user.id]],
      alog(user.id, { entity: 'instrument', id, action: 'VERSION_PUBLISH', after: { effective_from: eff } })]);
    return { ok: true };
  }
  if (act === 'discard') {
    if (v.status !== 'DRAFT') fail('Hanya draft yang dapat dibuang.', 409);
    if (await one('SELECT 1 FROM sak.session WHERE version_id = $1', [id])) fail('Versi sudah dipakai sesi.', 409);
    // draft belum pernah dipakai → aman dibatalkan dengan menandai RETIRED (tanpa hapus, soft-retire)
    await tx([[`UPDATE sak.instrument_version SET status = 'RETIRED', notes = notes || ' [draft dibatalkan]', updated_at = now() WHERE id = $1`, [id]], alog(user.id, { entity: 'instrument', id, action: 'VERSION_DISCARD' })]);
    return { ok: true };
  }
  fail('Aksi tidak dikenal.');
}
export async function saveSetting(user, sc, key, value) {
  if (!['sampling', 'eligibility', 'thresholds', 'rtl', 'rules'].includes(key)) fail('Pengaturan tidak dikenal.');
  const cur = (await settings())[key];
  const v = { ...cur, ...value };
  if (key === 'sampling') {
    const z = Number(v.z), p = Number(v.p), e = Number(v.e);
    if (!(z > 0 && z < 4) || !(p > 0 && p < 1) || !(e > 0 && e < 0.5)) fail('Parameter sampling tidak valid (Z 0–4, p 0–1, e 0–0,5).', 400);
    v.z = z; v.p = p; v.e = e; v.census_ratio = Math.min(1, Math.max(0.5, Number(v.census_ratio) || 0.9)); v.reserve_pct = Math.min(1, Math.max(0, Number(v.reserve_pct) || 0));
    v.min_n = v.min_n ? Math.max(1, parseInt(v.min_n, 10)) : null; v.max_n = v.max_n ? Math.max(1, parseInt(v.max_n, 10)) : null;
  }
  if (key === 'thresholds' && Array.isArray(v.bands)) v.bands = v.bands.slice(0, 5).map(b => ({ min: Math.max(0, Math.min(100, Number(b.min) || 0)), label: txt(b.label, 40), tone: ['ok', 'warn', 'danger'].includes(b.tone) ? b.tone : 'warn' })).sort((a, b) => b.min - a.min);
  if (key === 'rules') { v.completeness_min = Math.min(100, Math.max(0, Number(v.completeness_min) || 80)); v.admit_window_h = Math.max(1, Number(v.admit_window_h) || 24); v.discharge_window_h = Math.max(1, Number(v.discharge_window_h) || 24); }
  // status "disahkan" hanya boleh diubah approver (BR-015)
  if ('approved' in cur && v.approved !== cur.approved && !sc.approve) fail('Status pengesahan parameter hanya dapat diubah oleh approver.', 403);
  await tx([[`INSERT INTO sak.setting (key, value, updated_by, updated_at) VALUES ($1,$2,$3,now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = now()`, [key, JSON.stringify(v), user.id]],
    alog(user.id, { entity: 'setting', id: key, action: 'SETTING_UPDATE', before: cur, after: v })]);
  return v;
}
export async function saveUnit(user, key, b) {
  const u = (await sakUnits()).find(x => x.key === key);
  if (!u) fail('Unit tidak ditemukan.', 404);
  await tx([[`INSERT INTO sak.unit_setting (unit_key, enabled, sheet_label, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (unit_key) DO UPDATE SET enabled = EXCLUDED.enabled, sheet_label = EXCLUDED.sheet_label, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [key, b.enabled != null ? !!b.enabled : u.enabled, b.sheet != null ? txt(b.sheet, 60) : u.sheet, user.id]], alog(user.id, { entity: 'unit', id: key, action: 'UNIT_UPDATE', after: b })]);
  return { ok: true };
}
export async function userSearch(term) {
  const t = txt(term, 60);
  if (t.length < 2) return [];
  return q(`SELECT u.id, u.nama, g.nama AS grp FROM users u LEFT JOIN user_groups g ON g.id = u.group_id WHERE u.active AND u.nama ILIKE $1 ORDER BY u.nama LIMIT 12`, [`%${t}%`]);
}
/* Ringkasan untuk Dashboard MPP (FR-029: lihat tanpa hak ubah) */
export async function mppSummary() {
  const s = await one(`SELECT p.name, count(DISTINCT s.id)::int AS sessions, count(DISTINCT s.id) FILTER (WHERE s.status = 'FINAL')::int AS final, count(*) FILTER (WHERE r.score = 1)::int AS num, count(r.score)::int AS den
    FROM sak.period p JOIN sak.session s ON s.period_id = p.id AND s.status <> 'CANCELLED' LEFT JOIN sak.sample smp ON smp.session_id = s.id AND smp.status = 'ACTIVE' LEFT JOIN sak.result r ON r.sample_id = smp.id
    GROUP BY p.id ORDER BY p.end_date DESC LIMIT 1`).catch(() => null);
  if (!s) return null;
  const f = await one(`SELECT count(*)::int AS open, count(*) FILTER (WHERE due_date < $1)::int AS overdue FROM sak.finding WHERE status NOT IN ('VERIFIED_CLOSED','CANCELLED')`, [today()]);
  return { ...s, pct: pct(s.num, s.den), findings_open: f.open, findings_overdue: f.overdue };
}
