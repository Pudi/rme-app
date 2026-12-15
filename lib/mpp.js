import 'server-only';
import { q, one, tx } from '@/lib/db';
import { can } from '@/lib/access';

/* ===== MPP – Patient Care & Utilization Management (Blueprint MPP v1.0) =====
   Orchestration layer: semua data klinis/transaksi DIBACA dari modul sumber RME —
   Bed Management (episode & lokasi), Worklist (DPJP/tim), EHR (diagnosis, resume, order, resep),
   Penentuan Status Pasien (keputusan pulang DPJP), Clinical Pathway (CP Engine).
   Skema mpp.* hanya menyimpan proses manajemen kasus. MPP tidak mendiagnosis, tidak memutuskan
   kelayakan pulang, tidak membatasi tindakan klinis, dan tidak mengubah coding/grouping (BR-012). */

export class MppError extends Error { constructor(msg, status = 400, extra = {}) { super(msg); this.status = status; this.extra = extra; } }

export const CASE_STATUS = {
  SCREENING: 'Skrining', PENDING_REVIEW: 'Menunggu Validasi', ACTIVE: 'Case Aktif', MONITORING: 'Monitoring',
  ON_HOLD: 'Ditunda', REJECTED: 'Ditolak', CLOSED: 'Ditutup',
};
export const TRANSITIONS = {
  SCREENING: ['PENDING_REVIEW', 'MONITORING'], PENDING_REVIEW: ['ACTIVE', 'MONITORING', 'REJECTED'],
  ACTIVE: ['MONITORING', 'ON_HOLD', 'CLOSED'], MONITORING: ['ACTIVE', 'CLOSED'], ON_HOLD: ['ACTIVE'], REJECTED: [], CLOSED: [],
};
const NEED_REASON = ['REJECTED', 'ON_HOLD', 'CLOSED'];
export const DISCHARGE_STATUS = {
  NOT_STARTED: 'Belum direncanakan', PLANNING: 'Perencanaan', BARRIER_IDENTIFIED: 'Ada hambatan', READY_FOR_DPJP_REVIEW: 'Siap review DPJP',
  MEDICALLY_APPROVED: 'Disetujui DPJP', DISCHARGED: 'Sudah pulang',
};
export const CLAIM_STATUS = {
  INCOMPLETE: 'Belum lengkap', IN_PROGRESS: 'Dalam proses', READY_FOR_CODING: 'Siap coding', READY_FOR_VERIFICATION: 'Siap verifikasi',
  COMPLETED: 'Selesai', RETURNED_FOR_CORRECTION: 'Dikembalikan untuk koreksi',
};
export const DISCHARGE_NEEDS = [
  ['obat', 'Obat pulang & rekonsiliasi'], ['edukasi', 'Edukasi pasien/keluarga'], ['kontrol', 'Jadwal kontrol / surat kontrol'],
  ['alat', 'Alat bantu / oksigen / home care'], ['transport', 'Transportasi pulang'], ['rujukan', 'Rujukan / rujuk balik (PRB)'],
  ['gizi', 'Diet & gizi'], ['sosial', 'Dukungan sosial / keluarga'],
];
const CRITICAL = ['icu', 'hcu', 'nicu', 'picu'];
const LEVELS = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'];

/* ---------- utilitas waktu (Asia/Jakarta) ---------- */
const jkDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d ? new Date(d) : new Date());
export const today = () => jkDate();
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const ageOf = birth => { if (!birth) return null; const b = new Date(birth), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };

/* ---------- pengaturan ---------- */
export async function settings() {
  const rows = await q('SELECT key, value, version FROM mpp.setting');
  const m = Object.fromEntries(rows.map(r => [r.key, { ...r.value, _v: r.version }]));
  return {
    screening: { medium: 3, high: 6, overdue_hours: 24, _v: 1, ...m.screening },
    los: { method: 'MIDNIGHT', warn_pct: 80, escalate_days: 2, default_los: 5, _v: 1, ...m.los },
    task: { default_due_hours: 24, _v: 1, ...m.task },
    last_eval: m.last_eval?.at || null,
  };
}

export function losDays(admittedAt, endAt, method = 'MIDNIGHT') {
  if (!admittedAt) return 0;
  if (method === 'HOURS') return Math.max(1, Math.ceil(((endAt ? new Date(endAt) : new Date()) - new Date(admittedAt)) / 86400000));
  return Math.max(1, dayDiff(jkDate(admittedAt), jkDate(endAt || undefined)));
}

/* ---------- Expected LOS: CP aktif → ICD → jenis perawatan → default (BR-005: sumber & versi selalu dicatat) ---------- */
async function loadTargets() {
  return q(`SELECT id, code, label, scope, icd_prefixes, care_types, expected_los, source, version, effective_from, effective_to, verified
    FROM mpp.los_target WHERE is_active ORDER BY scope, code, version DESC`);
}
function effectiveOn(t, date) { const f = jkDate(t.effective_from); return f <= date && (!t.effective_to || jkDate(t.effective_to) >= date); }
export function resolveTarget(row, targets, cfg) {
  const admit = jkDate(row.admitted_at || undefined);
  if (row.cp_target_los) return { value: row.cp_target_los, source: `Clinical Pathway ${row.cp_code} v${row.cp_version}`, ref: `CP:${row.cp_code}:v${row.cp_version}`, kind: 'CP', verified: true };
  const live = targets.filter(t => effectiveOn(t, admit));
  const pick = list => { const seen = new Set(); return list.filter(t => (seen.has(t.code) ? false : seen.add(t.code))); };
  if (row.dx_code) {
    const code = row.dx_code.toUpperCase().replace('.', '');
    let best = null, len = 0;
    for (const t of pick(live.filter(x => x.scope === 'ICD'))) for (const p of t.icd_prefixes) { const pp = p.toUpperCase().replace('.', ''); if (code.startsWith(pp) && pp.length > len) { best = t; len = pp.length; } }
    if (best) return { value: best.expected_los, source: `${best.label} (${best.source})`, ref: `${best.code}:v${best.version}`, kind: 'ICD', verified: best.verified };
  }
  const care = pick(live.filter(x => x.scope === 'CARE')).find(t => t.care_types.includes(row.care_type));
  if (care) return { value: care.expected_los, source: `${care.label} (${care.source})`, ref: `${care.code}:v${care.version}`, kind: 'CARE', verified: care.verified };
  const def = pick(live.filter(x => x.scope === 'DEFAULT'))[0];
  if (def) return { value: def.expected_los, source: `${def.label} (${def.source})`, ref: `${def.code}:v${def.version}`, kind: 'DEFAULT', verified: def.verified };
  return { value: cfg.los.default_los, source: 'Pengaturan default MPP', ref: `SETTING:v${cfg.los._v}`, kind: 'DEFAULT', verified: false };
}
export function losState(actual, expected, cfg) {
  if (!expected) return 'NORMAL';
  if (actual >= expected + Number(cfg.los.escalate_days || 2)) return 'ESCALATE';
  if (actual > expected) return 'OVER';
  if (actual >= Math.ceil(expected * Number(cfg.los.warn_pct || 80) / 100)) return 'WARNING';
  return 'NORMAL';
}

/* ---------- Cakupan akses (UAT-011): MPP/Casemix/admin = semua; lainnya = tim perawatan atau unit kerja sendiri ---------- */
export async function scopeOf(user, access) {
  const isSys = typeof user.group_is_system === 'boolean' ? user.group_is_system : !!(await one('SELECT is_system FROM user_groups WHERE id = $1', [user.group_id]))?.is_system;
  const full = isSys || can(access, 'svc.mpp.census.case') || can(access, 'svc.mpp.census.claim');
  if (full) return { full: true, userId: user.id, units: [] };
  const units = (await q('SELECT unit_id FROM user_units WHERE user_id = $1', [user.id])).map(r => r.unit_id);
  return { full: false, userId: user.id, units };
}
const inScope = (scope, r) => scope.full || r.team_ids?.includes(scope.userId) || (r.ward_unit_id && scope.units.includes(r.ward_unit_id));

/* ---------- Episode rawat inap (sumber: rwm.assignment non-IGD) ---------- */
const EPISODES = `
  WITH ep AS (
    SELECT a.encounter_id, min(a.started_at) AS admitted_at, bool_or(a.status = 'active') AS active,
      max(a.ended_at) FILTER (WHERE a.status = 'ended') AS last_end, bool_or(w.care_type = ANY($1::text[])) AS had_critical
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE w.care_type <> 'igd' AND COALESCE(a.end_reason, '') <> 'cancel'
    GROUP BY a.encounter_id)
  SELECT ep.encounter_id, ep.admitted_at, ep.active, CASE WHEN ep.active THEN NULL ELSE COALESCE(e.period_end, ep.last_end) END AS discharged_at, ep.had_critical,
    e.encounter_number, e.status AS enc_status, e.patient_id, r.registration_number, r.payer_code, r.sep_number, py.name AS payer_name, py.payer_group,
    p.full_name, p.mrn, p.gender_code, p.birth_date,
    loc.bed_label, loc.room_code, loc.isolation, loc.ward_id, loc.ward_name, loc.care_type, loc.class_code, loc.ward_unit_id, loc.floor_name, loc.building_id, loc.building_name,
    du.nama AS dpjp_name, dp.user_id AS dpjp_id,
    (SELECT count(*)::int FROM wl.provider_assignment t WHERE t.encounter_id = e.encounter_id AND t.valid_to IS NULL AND t.assignment_role IN ('CONSULTANT','ATTENDING')) AS consultants,
    (SELECT array_agg(t.user_id) FROM wl.provider_assignment t WHERE t.encounter_id = e.encounter_id AND t.valid_to IS NULL) AS team_ids,
    dx.code AS dx_code, dx.display AS dx_display, dx.kind AS dx_kind,
    (SELECT count(*)::int FROM cws.diagnosis d2 WHERE d2.encounter_id = e.encounter_id AND d2.status = 'active' AND d2.rank = 'secondary') AS dx_secondary,
    cd.disposition AS dpjp_disposition, cd.decided_at AS dpjp_decided_at,
    cp.ep_id AS cp_ep_id, cp.code AS cp_code, cp.name AS cp_name, cp.version AS cp_version, cp.target_los AS cp_target_los,
    c.case_id, c.status AS case_status, c.risk_level, c.priority, c.assigned_mpp_id, mu.nama AS mpp_name, c.claim_status, c.opened_at AS case_opened_at,
    sc.screened_at, sc.risk_level AS screen_level, sc.score AS screen_score,
    pl.edd, pl.admin_ready, pl.ready_for_dpjp, (pl.encounter_id IS NOT NULL) AS has_plan,
    (SELECT count(*)::int FROM mpp.barrier x WHERE x.encounter_id = e.encounter_id AND x.status IN ('OPEN','IN_PROGRESS')) AS barriers_open,
    (SELECT count(*)::int FROM mpp.barrier x JOIN mpp.barrier_category bc ON bc.code = x.category WHERE x.encounter_id = e.encounter_id AND x.status IN ('OPEN','IN_PROGRESS') AND bc.is_discharge) AS discharge_barriers,
    (SELECT count(*)::int FROM mpp.task x WHERE x.encounter_id = e.encounter_id AND x.status IN ('OPEN','IN_PROGRESS')) AS tasks_open,
    (SELECT count(*)::int FROM mpp.task x WHERE x.encounter_id = e.encounter_id AND x.status IN ('OPEN','IN_PROGRESS') AND x.due_at < now()) AS tasks_overdue,
    EXISTS (SELECT 1 FROM rwm.assignment a3 JOIN rwm.bed b3 USING (bed_id) JOIN rwm.room r3 ON r3.room_id = b3.room_id JOIN rwm.ward w3 ON w3.ward_id = r3.ward_id
      JOIN reg.encounter e3 ON e3.encounter_id = a3.encounter_id
      WHERE e3.patient_id = e.patient_id AND a3.encounter_id <> e.encounter_id AND w3.care_type <> 'igd' AND a3.status = 'ended'
        AND a3.ended_at < ep.admitted_at AND a3.ended_at >= ep.admitted_at - make_interval(days => $2::int)) AS readmission,
    -- sinyal claim readiness (dibaca dari EHR)
    EXISTS (SELECT 1 FROM cws.clinical_note n WHERE n.encounter_id = e.encounter_id AND n.note_type = 'RESUME' AND n.status IN ('signed','amended')) AS has_resume,
    EXISTS (SELECT 1 FROM cws.clinical_note n WHERE n.encounter_id = e.encounter_id AND n.note_type = 'RESUME' AND n.dpjp_verified_at IS NOT NULL) AS resume_verified,
    (SELECT count(*)::int FROM cws.service_order_item oi JOIN cws.service_order so ON so.id = oi.order_id WHERE so.encounter_id = e.encounter_id AND so.status <> 'cancelled' AND oi.status NOT IN ('resulted','validated','cancelled')) AS results_pending,
    EXISTS (SELECT 1 FROM cws.prescription rx WHERE rx.encounter_id = e.encounter_id AND rx.kind = 'pulang' AND rx.status <> 'cancelled') AS has_rx_pulang,
    EXISTS (SELECT 1 FROM dcms.consent_record dc WHERE dc.encounter_id = e.encounter_id AND dc.domain = 'GENERAL' AND dc.lifecycle_status = 'ACTIVE' AND dc.decision_status = 'ACCEPTED') AS has_gc,
    (SELECT json_build_object('n', count(*), 'open', count(*) FILTER (WHERE x.end_at IS NULL), 'draft', count(*) FILTER (WHERE x.status = 'DRAFT'))
       FROM icu.resp_support x WHERE x.encounter_id = e.encounter_id AND x.status <> 'ENTERED_IN_ERROR') AS icu_resp,
    (SELECT count(*)::int FROM cws.pathway_check pc WHERE pc.encounter_pathway_id = cp.ep_id AND (pc.done OR (pc.variance AND COALESCE(pc.variance_reason,'') <> ''))) AS cp_done,
    (SELECT count(*)::int FROM cws.pathway_activity pa WHERE pa.pathway_id = cp.pathway_id AND pa.required) AS cp_total,
    (SELECT count(*)::int FROM cws.pathway_check pc WHERE pc.encounter_pathway_id = cp.ep_id AND pc.variance) AS cp_variance
  FROM ep JOIN reg.encounter e ON e.encounter_id = ep.encounter_id JOIN reg.registration r ON r.registration_id = e.registration_id
  JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.payer py ON py.code = r.payer_code
  LEFT JOIN LATERAL (SELECT b.label AS bed_label, rm.code AS room_code, rm.isolation, w.ward_id, w.name AS ward_name, w.care_type, COALESCE(rm.class_code, w.class_code) AS class_code,
      w.unit_id AS ward_unit_id, f.name AS floor_name, bl.building_id, bl.name AS building_name
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    LEFT JOIN rwm.floor f ON f.floor_id = w.floor_id LEFT JOIN rwm.building bl ON bl.building_id = f.building_id
    WHERE a.encounter_id = e.encounter_id AND w.care_type <> 'igd' ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1) loc ON true
  LEFT JOIN wl.provider_assignment dp ON dp.encounter_id = e.encounter_id AND dp.assignment_role = 'PRIMARY_DPJP' AND dp.valid_to IS NULL
  LEFT JOIN users du ON du.id = dp.user_id
  LEFT JOIN LATERAL (SELECT d.code, d.display, d.kind FROM cws.diagnosis d WHERE d.encounter_id = e.encounter_id AND d.rank = 'primary' AND d.status = 'active' LIMIT 1) dx ON true
  LEFT JOIN cws.discharge cd ON cd.encounter_id = e.encounter_id AND cd.revoked_at IS NULL
  LEFT JOIN LATERAL (SELECT x.id AS ep_id, x.pathway_id, pw.code, pw.name, pw.version, pw.target_los FROM cws.encounter_pathway x JOIN cws.pathway pw ON pw.id = x.pathway_id
    WHERE x.encounter_id = e.encounter_id AND x.status <> 'stopped' ORDER BY (x.status = 'active') DESC, x.started_at DESC LIMIT 1) cp ON true
  LEFT JOIN LATERAL (SELECT * FROM mpp.case c0 WHERE c0.encounter_id = e.encounter_id ORDER BY (c0.status NOT IN ('CLOSED','REJECTED')) DESC, c0.opened_at DESC LIMIT 1) c ON true
  LEFT JOIN users mu ON mu.id = c.assigned_mpp_id
  LEFT JOIN LATERAL (SELECT s.screened_at, s.risk_level, s.score FROM mpp.screening s WHERE s.encounter_id = e.encounter_id ORDER BY s.screened_at DESC LIMIT 1) sc ON true
  LEFT JOIN mpp.discharge_plan pl ON pl.encounter_id = e.encounter_id`;

async function criteria() { return q('SELECT * FROM mpp.screening_criterion WHERE is_active ORDER BY sort, code'); }

/* Evaluasi otomatis kriteria skrining (FR-003-02) — hasil = rekomendasi (BR-004) */
export function autoFactors(row, crit) {
  const out = [];
  for (const c of crit.filter(x => x.kind === 'AUTO')) {
    const p = c.params || {};
    let hit = false, why = '';
    switch (c.code) {
      case 'AGE_ELDERLY': { const a = ageOf(row.birth_date); hit = a != null && a >= (p.age || 65); why = a != null ? `${a} tahun` : ''; break; }
      case 'CRITICAL_CARE': hit = !!row.had_critical || (p.care || CRITICAL).includes(row.care_type); why = row.care_type || ''; break;
      case 'MULTI_DPJP': hit = row.consultants >= (p.min || 1); why = `${row.consultants} konsultan`; break;
      case 'LOS_RISK': hit = ['WARNING', 'OVER', 'ESCALATE'].includes(row.los_state); why = `LOS ${row.actual_los}/${row.expected_los} hari`; break;
      case 'READMISSION': hit = !!row.readmission; break;
      case 'ISOLATION': hit = !!row.isolation && row.isolation !== 'none'; why = row.isolation || ''; break;
      case 'NO_DPJP': hit = !row.dpjp_id; break;
      case 'PAYER_ISSUE': hit = !row.payer_code || (p.payers || ['UMUM']).includes(row.payer_code); why = row.payer_name || 'Belum terisi'; break;
      case 'MULTI_COMORBID': hit = row.dx_secondary >= (p.min || 2); why = `${row.dx_secondary} dx sekunder`; break;
      default: hit = false;
    }
    out.push({ code: c.code, label: c.label, kind: 'AUTO', weight: c.weight, hit, why });
  }
  return out;
}
export function scoreOf(factors, cfg) {
  const score = factors.filter(f => f.hit).reduce((a, f) => a + Number(f.weight || 0), 0);
  const risk_level = score >= cfg.screening.high ? 'TINGGI' : score >= cfg.screening.medium ? 'SEDANG' : 'RENDAH';
  return { score, risk_level, recommendation: risk_level === 'RENDAH' ? 'MONITORING' : 'REVIEW_CASE' };
}

/* ---------- Claim readiness (FR-010): otomatis dari sumber, konfirmasi manual untuk item non-otomatis ---------- */
async function claimDefs() { return q('SELECT * FROM mpp.claim_item_def WHERE is_active ORDER BY sort, code'); }
function autoClaim(rule, r) {
  const jkn = r.payer_group === 'jkn' || r.payer_code === 'BPJS';
  switch (rule) {
    case 'SEP': return !jkn ? ['NA', 'Bukan penjamin JKN'] : r.sep_number ? ['OK', `SEP ${r.sep_number}`] : ['MISSING', 'Nomor SEP belum tercatat di Pendaftaran'];
    case 'DX_PRIMARY': return r.dx_code ? ['OK', `${r.dx_code} ${r.dx_display || ''}`.trim()] : ['MISSING', 'Diagnosis utama belum diisi di EHR'];
    case 'DX_FINAL': return r.dx_kind === 'final' ? ['OK', 'Final'] : ['MISSING', r.dx_code ? 'Masih diagnosis kerja' : 'Belum ada diagnosis'];
    case 'RESUME': return r.has_resume ? ['OK', 'Resume ditandatangani'] : ['MISSING', 'Resume medis belum ditandatangani'];
    case 'DPJP_AUTH': return r.resume_verified ? ['OK', 'Terverifikasi DPJP'] : ['MISSING', 'Belum diverifikasi DPJP'];
    case 'DISCHARGE': return r.dpjp_disposition ? ['OK', `Keputusan: ${r.dpjp_disposition}`] : ['MISSING', 'Keputusan pulang DPJP belum ada'];
    case 'RESULTS': return r.results_pending ? ['MISSING', `${r.results_pending} pemeriksaan belum ada hasil`] : ['OK', 'Semua hasil tersedia'];
    case 'CP_DOC': return !r.cp_ep_id ? ['NA', 'Tidak memakai Clinical Pathway'] : r.cp_total && r.cp_done >= r.cp_total ? ['OK', `${r.cp_done}/${r.cp_total} aktivitas`] : ['MISSING', `${r.cp_done || 0}/${r.cp_total || 0} aktivitas terisi`];
    case 'DCMS_CONSENT': return r.has_gc ? ['OK', 'Persetujuan Umum (DCMS) valid'] : ['MISSING', 'Persetujuan Umum belum ditandatangani di DCMS'];
    case 'ICU_RESP': { const x = r.icu_resp || {}; return !x.n ? ['NA', 'Tidak memakai ventilator/NIV/HFNC'] : x.open ? ['MISSING', `${x.open} alat bantu napas belum tercatat dilepas`] : x.draft ? ['MISSING', `${x.draft} episode belum divalidasi dokter`] : ['OK', `${x.n} episode tervalidasi — rincian di EHR › Observasi Intensif`]; }
    case 'RX_PULANG': return r.has_rx_pulang ? ['OK', 'Ada resep pulang'] : ['MISSING', 'Resep pulang belum ada'];
    default: return null;
  }
}
export function claimItems(r, defs, checks = []) {
  const jkn = r.payer_group === 'jkn' || r.payer_code === 'BPJS';
  const byCode = Object.fromEntries(checks.map(c => [c.item_code, c]));
  return defs.map(d => {
    const auto = d.rule ? autoClaim(d.rule, r) : null;
    let status = auto ? auto[0] : 'MISSING', detail = auto ? auto[1] : 'Perlu konfirmasi manual';
    if (d.payer_scope === 'JKN' && !jkn) { status = 'NA'; detail = 'Hanya untuk penjamin JKN'; }
    const chk = byCode[d.code];
    const manual = !!chk;
    if (chk) { status = chk.status; detail = chk.note || detail; }
    return { code: d.code, label: d.label, owner: d.owner, required: d.required, auto: !!d.rule, status, detail, manual, checked_at: chk?.checked_at, checked_by: chk?.checked_by_name };
  });
}
export function claimSummary(items) {
  const req = items.filter(i => i.required && i.status !== 'NA');
  const ok = req.filter(i => i.status === 'OK').length;
  return { ok, total: req.length, pct: req.length ? Math.round((ok / req.length) * 100) : 100, missing: req.filter(i => i.status !== 'OK').map(i => i.label) };
}

/* ---------- Status discharge (FR-008): keputusan medis dari cws.discharge, kesiapan administratif terpisah ---------- */
export function dischargeState(r) {
  if (!r.active) return 'DISCHARGED';
  if (r.dpjp_disposition) return 'MEDICALLY_APPROVED';
  if (r.discharge_barriers > 0) return 'BARRIER_IDENTIFIED';
  if (r.ready_for_dpjp) return 'READY_FOR_DPJP_REVIEW';
  if (r.has_plan) return 'PLANNING';
  return 'NOT_STARTED';
}

/* ---------- Pengayaan baris: LOS, target, skrining, discharge, klaim ---------- */
function enrich(rows, ctx) {
  const { cfg, targets, crit, defs, checks } = ctx;
  return rows.map(r0 => {
    const r = { ...r0 };
    r.age = ageOf(r.birth_date);
    r.actual_los = losDays(r.admitted_at, r.discharged_at, cfg.los.method);
    const t = resolveTarget(r, targets, cfg);
    r.expected_los = t.value; r.target_source = t.source; r.target_ref = t.ref; r.target_kind = t.kind; r.target_verified = t.verified;
    r.variance = r.actual_los - r.expected_los;
    r.los_state = losState(r.actual_los, r.expected_los, cfg);
    const f = autoFactors(r, crit);
    const s = scoreOf(f, cfg);
    r.auto_score = s.score; r.auto_level = s.risk_level;
    r.discharge_state = dischargeState(r);
    const ci = claimItems(r, defs, checks[r.encounter_id] || []);
    r.claim = claimSummary(ci);
    r.cp_progress = r.cp_total ? Math.round((r.cp_done / r.cp_total) * 100) : null;
    r.edd_passed = !!(r.edd && r.active && jkDate(r.edd) < today());
    delete r.team_ids_raw;
    return r;
  });
}
async function ctxLoad(encIds) {
  const [cfg, targets, crit, defs, checks] = await Promise.all([settings(), loadTargets(), criteria(), claimDefs(),
    encIds?.length ? q('SELECT c.*, u.nama AS checked_by_name FROM mpp.claim_check c LEFT JOIN users u ON u.id = c.checked_by WHERE c.encounter_id = ANY($1::uuid[])', [encIds]) : Promise.resolve([])]);
  const byEnc = {};
  for (const c of checks) (byEnc[c.encounter_id] ||= []).push(c);
  return { cfg, targets, crit, defs, checks: byEnc };
}

/* Sensus (FR-002): aktif (default) atau episode pulang dalam periode */
export async function episodes({ active = true, from = null, to = null, encounterId = null } = {}) {
  const cfg = await settings();
  const readmit = (await one(`SELECT (params->>'days')::int AS d FROM mpp.screening_criterion WHERE code = 'READMISSION'`))?.d || 30;
  let where = '';
  const params = [CRITICAL, readmit];
  if (encounterId) { params.push(encounterId); where = `WHERE ep.encounter_id = $${params.length}`; }
  else if (active) where = 'WHERE ep.active';
  else { params.push(from, to); where = `WHERE NOT ep.active AND (COALESCE(e.period_end, ep.last_end) AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $${params.length - 1}::date AND $${params.length}::date`; }
  const rows = await q(`${EPISODES} ${where} ORDER BY ep.admitted_at`, params);
  const ctx = await ctxLoad(rows.map(r => r.encounter_id));
  ctx.cfg = cfg;
  return { rows: enrich(rows, ctx), ctx };
}

export async function census(user, access, { q: search = '', ward = '', building = '', payer = '', status = '', los = '', mine = false, page = 1, limit = 15, sort = 'variance' } = {}) {
  await maybeEvaluate();
  const scope = await scopeOf(user, access);
  const { rows: all, ctx } = await episodes({ active: true });
  let rows = all.filter(r => inScope(scope, r));
  const facets = {
    wards: [...new Map(rows.filter(r => r.ward_id).map(r => [r.ward_id, { id: r.ward_id, name: r.ward_name, building: r.building_name }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    buildings: [...new Map(rows.filter(r => r.building_id).map(r => [r.building_id, { id: r.building_id, name: r.building_name }])).values()],
    payers: [...new Map(rows.filter(r => r.payer_code).map(r => [r.payer_code, { code: r.payer_code, name: r.payer_name }])).values()],
  };
  const counts = {
    all: rows.length, over: rows.filter(r => ['OVER', 'ESCALATE'].includes(r.los_state)).length, warning: rows.filter(r => r.los_state === 'WARNING').length,
    pending: rows.filter(r => r.case_status === 'PENDING_REVIEW').length, active: rows.filter(r => r.case_status === 'ACTIVE').length,
    noscreen: rows.filter(r => !r.screened_at).length, barrier: rows.filter(r => r.barriers_open > 0).length, edd: rows.filter(r => r.edd_passed).length,
  };
  if (ward) rows = rows.filter(r => r.ward_id === ward);
  if (building) rows = rows.filter(r => r.building_id === building);
  if (payer) rows = rows.filter(r => r.payer_code === payer);
  if (mine) rows = rows.filter(r => r.assigned_mpp_id === user.id);
  if (status === 'over') rows = rows.filter(r => ['OVER', 'ESCALATE'].includes(r.los_state));
  else if (status === 'warning') rows = rows.filter(r => r.los_state === 'WARNING');
  else if (status === 'pending') rows = rows.filter(r => r.case_status === 'PENDING_REVIEW');
  else if (status === 'active') rows = rows.filter(r => r.case_status === 'ACTIVE');
  else if (status === 'noscreen') rows = rows.filter(r => !r.screened_at);
  else if (status === 'barrier') rows = rows.filter(r => r.barriers_open > 0);
  else if (status === 'edd') rows = rows.filter(r => r.edd_passed);
  if (los) rows = rows.filter(r => r.los_state === los);
  const s = search.trim().toLowerCase();
  if (s) rows = rows.filter(r => [r.full_name, r.mrn, r.encounter_number, r.registration_number, r.dpjp_name, r.dx_code, r.dx_display, r.bed_label, r.ward_name].some(v => v && String(v).toLowerCase().includes(s)));
  const sorters = {
    variance: (a, b) => b.variance - a.variance || b.actual_los - a.actual_los,
    los: (a, b) => b.actual_los - a.actual_los, risk: (a, b) => (b.auto_score - a.auto_score) || b.variance - a.variance,
    name: (a, b) => (a.full_name || '').localeCompare(b.full_name || ''), ward: (a, b) => (a.ward_name || '').localeCompare(b.ward_name || '') || (a.bed_label || '').localeCompare(b.bed_label || ''),
    claim: (a, b) => a.claim.pct - b.claim.pct,
  };
  rows.sort(sorters[sort] || sorters.variance);
  const total = rows.length, lim = Math.min(100, Math.max(5, Number(limit) || 15));
  const pg = Math.max(1, Math.min(Number(page) || 1, Math.max(1, Math.ceil(total / lim))));
  return { items: rows.slice((pg - 1) * lim, pg * lim).map(slim), total, page: pg, limit: lim, counts, facets, synced_at: new Date().toISOString(), evaluated_at: ctx.cfg.last_eval, full: scope.full };
}
const slim = r => ({
  encounter_id: r.encounter_id, encounter_number: r.encounter_number, registration_number: r.registration_number, patient_id: r.patient_id, full_name: r.full_name, mrn: r.mrn,
  gender_code: r.gender_code, age: r.age, payer_code: r.payer_code, payer_name: r.payer_name, ward_id: r.ward_id, ward_name: r.ward_name, room_code: r.room_code, bed_label: r.bed_label,
  building_name: r.building_name, floor_name: r.floor_name, care_type: r.care_type, class_code: r.class_code, dpjp_name: r.dpjp_name, dx_code: r.dx_code, dx_display: r.dx_display, dx_kind: r.dx_kind,
  admitted_at: r.admitted_at, discharged_at: r.discharged_at, active: r.active, actual_los: r.actual_los, expected_los: r.expected_los, variance: r.variance, los_state: r.los_state,
  target_source: r.target_source, target_kind: r.target_kind, target_verified: r.target_verified,
  case_id: r.case_id, case_status: r.case_status, risk_level: r.risk_level, mpp_name: r.mpp_name, assigned_mpp_id: r.assigned_mpp_id, claim_status: r.claim_status,
  screened_at: r.screened_at, screen_level: r.screen_level, screen_score: r.screen_score, auto_score: r.auto_score, auto_level: r.auto_level,
  edd: r.edd, edd_passed: r.edd_passed, discharge_state: r.discharge_state, dpjp_disposition: r.dpjp_disposition,
  barriers_open: r.barriers_open, tasks_open: r.tasks_open, tasks_overdue: r.tasks_overdue, claim: r.claim,
  cp_name: r.cp_name, cp_code: r.cp_code, cp_progress: r.cp_progress, cp_variance: r.cp_variance, isolation: r.isolation, readmission: r.readmission,
});

/* ---------- Dashboard (FR-001) ---------- */
export async function dashboard(user, access, { building = '', ward = '', payer = '' } = {}) {
  await maybeEvaluate();
  const scope = await scopeOf(user, access);
  const showIdentity = can(access, 'svc.mpp.census');
  const { rows: all, ctx } = await episodes({ active: true });
  let rows = all;
  if (building) rows = rows.filter(r => r.building_id === building);
  if (ward) rows = rows.filter(r => r.ward_id === ward);
  if (payer) rows = rows.filter(r => r.payer_code === payer);
  const bedParams = []; let bw = `w.care_type <> 'igd'`;
  if (ward) { bedParams.push(ward); bw += ` AND w.ward_id = $${bedParams.length}`; }
  if (building) { bedParams.push(building); bw += ` AND f.building_id = $${bedParams.length}`; }
  const beds = await one(`SELECT count(*) FILTER (WHERE b.is_operational AND b.status NOT IN ('maintenance','closed'))::int AS capacity, count(*) FILTER (WHERE b.status = 'occupied')::int AS occupied
    FROM rwm.bed b JOIN rwm.room r USING (room_id) JOIN rwm.ward w ON w.ward_id = r.ward_id LEFT JOIN rwm.floor f ON f.floor_id = w.floor_id WHERE r.is_active AND ${bw}`, bedParams);
  const from = today().slice(0, 8) + '01';
  const disc = await one(`WITH ep AS (SELECT a.encounter_id, min(a.started_at) s, max(a.ended_at) e, bool_or(a.status='active') act FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id=b.room_id JOIN rwm.ward w ON w.ward_id=rm.ward_id
      WHERE w.care_type <> 'igd' AND COALESCE(a.end_reason,'') <> 'cancel' GROUP BY a.encounter_id)
    SELECT count(*)::int AS n, COALESCE(avg(GREATEST(1, ((e AT TIME ZONE 'Asia/Jakarta')::date - (s AT TIME ZONE 'Asia/Jakarta')::date))),0)::numeric(6,1) AS alos
    FROM ep WHERE NOT act AND (e AT TIME ZONE 'Asia/Jakarta')::date >= $1::date`, [from]);
  const dist = [['1–3', 1, 3], ['4–6', 4, 6], ['7–9', 7, 9], ['10–14', 10, 14], ['≥15', 15, 9999]].map(([label, a, b]) => {
    const inB = rows.filter(r => r.actual_los >= a && r.actual_los <= b);
    return { label, n: inB.length, over: inB.filter(r => r.variance > 0).length };
  });
  const by = (fn, keys) => Object.fromEntries(keys.map(k => [k, rows.filter(r => fn(r) === k).length]));
  const priority = rows.filter(r => r.los_state !== 'NORMAL' || r.case_status === 'PENDING_REVIEW' || r.edd_passed || r.tasks_overdue)
    .sort((a, b) => (b.variance - a.variance) || (b.auto_score - a.auto_score)).slice(0, 8)
    .map(r => {
      const s = slim(r);
      if (!showIdentity || !inScope(scope, r)) { s.full_name = (r.full_name || '').split(/\s+/).map(w => w[0]).join('.') + '.'; s.mrn = '•••'; s.masked = true; }
      return s;
    });
  const tasks = await one(`SELECT count(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS'))::int AS open, count(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS') AND due_at < now())::int AS overdue FROM mpp.task`);
  const alerts = await q(`SELECT severity, count(*)::int AS n FROM mpp.alert WHERE status <> 'RESOLVED' GROUP BY severity`);
  const cpRows = rows.filter(r => r.cp_ep_id);
  const facetsAll = {
    buildings: [...new Map(all.filter(r => r.building_id).map(r => [r.building_id, { id: r.building_id, name: r.building_name }])).values()],
    wards: [...new Map(all.filter(r => r.ward_id).map(r => [r.ward_id, { id: r.ward_id, name: r.ward_name, building_id: r.building_id }])).values()].sort((a, b) => a.name.localeCompare(b.name)),
    payers: [...new Map(all.filter(r => r.payer_code).map(r => [r.payer_code, { code: r.payer_code, name: r.payer_name }])).values()],
  };
  const avgLos = rows.length ? Math.round((rows.reduce((a, r) => a + r.actual_los, 0) / rows.length) * 10) / 10 : 0;
  return {
    kpi: {
      inpatients: rows.length, bor: beds.capacity ? Math.round((beds.occupied / beds.capacity) * 1000) / 10 : 0, capacity: beds.capacity, occupied: beds.occupied,
      avg_los_active: avgLos, alos_month: Number(disc.alos), discharged_month: disc.n,
      over: rows.filter(r => r.variance > 0).length, warning: rows.filter(r => r.los_state === 'WARNING').length,
      screened: rows.filter(r => r.screened_at).length, pending: rows.filter(r => r.case_status === 'PENDING_REVIEW').length, active_cases: rows.filter(r => r.case_status === 'ACTIVE').length,
      monitoring: rows.filter(r => r.case_status === 'MONITORING').length,
      plan_coverage: rows.length ? Math.round((rows.filter(r => r.has_plan).length / rows.length) * 100) : 0,
      barriers: rows.reduce((a, r) => a + r.barriers_open, 0), edd_passed: rows.filter(r => r.edd_passed).length,
      claim_ready: rows.length ? Math.round(rows.reduce((a, r) => a + r.claim.pct, 0) / rows.length) : 0,
      tasks_open: tasks.open, tasks_overdue: tasks.overdue,
    },
    los_states: by(r => r.los_state, ['NORMAL', 'WARNING', 'OVER', 'ESCALATE']),
    risk: by(r => r.screen_level || r.auto_level, ['RENDAH', 'SEDANG', 'TINGGI']),
    cases: by(r => r.case_status || 'NONE', ['NONE', 'SCREENING', 'PENDING_REVIEW', 'ACTIVE', 'MONITORING', 'ON_HOLD']),
    discharge: by(r => r.discharge_state, Object.keys(DISCHARGE_STATUS).filter(k => k !== 'DISCHARGED')),
    dist, priority,
    pathway: { patients: cpRows.length, avg_progress: cpRows.length ? Math.round(cpRows.reduce((a, r) => a + (r.cp_progress || 0), 0) / cpRows.length) : 0, variance: cpRows.reduce((a, r) => a + (r.cp_variance || 0), 0),
      list: cpRows.slice(0, 5).map(r => ({ code: r.cp_code, name: r.cp_name, progress: r.cp_progress, variance: r.cp_variance, ward: r.ward_name })) },
    claim: by(r => (r.claim.pct >= 100 ? 'ready' : r.claim.pct >= 60 ? 'partial' : 'low'), ['ready', 'partial', 'low']),
    alerts: Object.fromEntries(alerts.map(a => [a.severity, a.n])),
    by_ward: Object.values(rows.reduce((m, r) => { const k = r.ward_id || '-'; const o = (m[k] ||= { ward: r.ward_name || '-', n: 0, over: 0, los: 0 }); o.n++; o.los += r.actual_los; if (r.variance > 0) o.over++; return m; }, {}))
      .map(o => ({ ...o, avg: Math.round((o.los / o.n) * 10) / 10 })).sort((a, b) => b.n - a.n).slice(0, 8),
    facets: facetsAll, synced_at: new Date().toISOString(), evaluated_at: ctx.cfg.last_eval, show_identity: showIdentity,
  };
}

/* ---------- Audit (BR-014) ---------- */
export const auditQ = (actor, action, entity, entityId, enc, before = null, after = null) =>
  ['INSERT INTO mpp.audit_log (actor_id, action, entity, entity_id, encounter_id, before, after) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [actor, action, entity, entityId == null ? null : String(entityId), enc || null, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]];
const notifyQ = (userId, level, title, message) => ['INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL', [userId, level, title, message]];

/* ---------- Skrining & case ---------- */
async function openCase(encId) { return one(`SELECT * FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')`, [encId]); }

export async function runScreening(encId, user, { manual = [], decision = null, override_level = null, override_reason = '' } = {}) {
  const { rows } = await episodes({ encounterId: encId });
  const r = rows[0];
  if (!r) throw new MppError('Episode rawat inap tidak ditemukan (pasien belum ditempatkan di bed rawat inap).', 404, { code: 'MPP-404' });
  const cfg = await settings();
  const crit = await criteria();
  const factors = autoFactors(r, crit);
  for (const c of crit.filter(x => x.kind === 'MANUAL')) factors.push({ code: c.code, label: c.label, kind: 'MANUAL', weight: c.weight, hit: manual.includes(c.code), why: '' });
  const s = scoreOf(factors, cfg);
  let level = s.risk_level, dec = user ? 'ACCEPTED' : null;
  if (override_level && override_level !== s.risk_level) {
    if (!String(override_reason || '').trim()) throw new MppError('Alasan override wajib diisi.', 400, { code: 'MPP-REASON', field: 'override_reason' });
    level = override_level; dec = 'OVERRIDDEN';
  }
  const rec = level === 'RENDAH' ? 'MONITORING' : 'REVIEW_CASE';
  let c = await openCase(encId);
  const qs = [];
  let caseId = c?.case_id;
  if (!c) {
    const nc = await one(`INSERT INTO mpp.case (encounter_id, patient_id, status, risk_level, priority, opened_by) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT DO NOTHING RETURNING *`, [encId, r.patient_id, rec === 'MONITORING' ? 'MONITORING' : 'PENDING_REVIEW', level, level === 'TINGGI' ? 1 : level === 'SEDANG' ? 2 : 3, user?.id || null]);
    c = nc || await openCase(encId); caseId = c.case_id;
    qs.push(auditQ(user?.id || null, 'CASE_OPEN', 'case', caseId, encId, null, { status: c.status, risk_level: level }));
  } else {
    const next = c.status === 'SCREENING' ? (rec === 'MONITORING' ? 'MONITORING' : 'PENDING_REVIEW') : (c.status === 'MONITORING' && rec === 'REVIEW_CASE' && level === 'TINGGI' ? 'PENDING_REVIEW' : c.status);
    qs.push([`UPDATE mpp.case SET risk_level = $2, priority = $3, status = $4, updated_at = now() WHERE case_id = $1`, [caseId, level, level === 'TINGGI' ? 1 : level === 'SEDANG' ? 2 : 3, next]]);
    if (next !== c.status) qs.push(auditQ(user?.id || null, 'CASE_STATUS', 'case', caseId, encId, { status: c.status }, { status: next, by: 'skrining' }));
  }
  qs.push([`INSERT INTO mpp.screening (case_id, encounter_id, rule_version, score, risk_level, factors, recommendation, decision, override_level, override_reason, screened_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`, [caseId, encId, cfg.screening._v, s.score, level, JSON.stringify(factors), rec, dec, dec === 'OVERRIDDEN' ? override_level : null, override_reason || null, user?.id || null]]);
  qs.push(auditQ(user?.id || null, dec === 'OVERRIDDEN' ? 'SCREENING_OVERRIDE' : 'SCREENING', 'screening', null, encId, null, { score: s.score, level, auto_level: s.risk_level, rule_version: cfg.screening._v }));
  await tx(qs);
  return { score: s.score, risk_level: level, auto_level: s.risk_level, recommendation: rec, factors };
}

export async function transition(encId, user, { to, reason = '', outcome = null }) {
  const c = await openCase(encId);
  if (!c) throw new MppError('Belum ada case untuk episode ini. Jalankan skrining terlebih dahulu.', 409, { code: 'MPP-NOCASE' });
  if (!(TRANSITIONS[c.status] || []).includes(to)) throw new MppError(`Status ${CASE_STATUS[c.status]} tidak dapat diubah menjadi ${CASE_STATUS[to] || to}.`, 409, { code: 'MPP-STATE' });
  if ((NEED_REASON.includes(to) || (c.status === 'PENDING_REVIEW' && to === 'MONITORING')) && !String(reason).trim()) throw new MppError('Alasan wajib diisi untuk perubahan status ini.', 400, { code: 'MPP-REASON', field: 'reason' });
  if (to === 'CLOSED') {
    const ep = await one(`SELECT bool_or(a.status = 'active') AS active FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id WHERE a.encounter_id = $1 AND w.care_type <> 'igd'`, [encId]);
    if (ep?.active) throw new MppError('Case hanya dapat ditutup setelah episode rawat inap selesai (pasien pulang) — BR-013.', 409, { code: 'MPP-OPEN-EPISODE' });
    if (!outcome) throw new MppError('Pilih hasil (outcome) penutupan case.', 400, { code: 'MPP-OUTCOME', field: 'outcome' });
  }
  const qs = [[`UPDATE mpp.case SET status = $2, status_reason = $3, updated_at = now(),
      activated_at = CASE WHEN $2 = 'ACTIVE' AND activated_at IS NULL THEN now() ELSE activated_at END,
      assigned_mpp_id = CASE WHEN $2 = 'ACTIVE' AND assigned_mpp_id IS NULL THEN $4::int ELSE assigned_mpp_id END,
      closed_at = CASE WHEN $2 IN ('CLOSED','REJECTED') THEN now() ELSE NULL END, closed_by = CASE WHEN $2 IN ('CLOSED','REJECTED') THEN $4::int ELSE NULL END,
      close_outcome = CASE WHEN $2 = 'CLOSED' THEN $5 ELSE close_outcome END WHERE case_id = $1`, [c.case_id, to, reason || null, user.id, outcome]],
    auditQ(user.id, 'CASE_STATUS', 'case', c.case_id, encId, { status: c.status }, { status: to, reason, outcome })];
  if (to === 'CLOSED' && reason) qs.push([`INSERT INTO mpp.note (case_id, encounter_id, note_type, category, body, author_id) VALUES ($1,$2,'CLOSING',$3,$4,$5)`, [c.case_id, encId, outcome, reason, user.id]]);
  await tx(qs);
}

export async function assignCase(encId, user, userId) {
  const c = await openCase(encId);
  if (!c) throw new MppError('Belum ada case untuk episode ini.', 409, { code: 'MPP-NOCASE' });
  await tx([[`UPDATE mpp.case SET assigned_mpp_id = $2, updated_at = now() WHERE case_id = $1`, [c.case_id, userId || null]],
    auditQ(user.id, 'CASE_ASSIGN', 'case', c.case_id, encId, { assigned_mpp_id: c.assigned_mpp_id }, { assigned_mpp_id: userId }),
    notifyQ(userId && userId !== user.id ? userId : null, 'info', 'Penugasan case MPP', 'Anda ditetapkan sebagai MPP/PIC sebuah case rawat inap. Buka menu Manajemen Pelayanan Pasien › Sensus.')]);
}

/* ---------- Detail Patient Case Workspace ---------- */
export async function caseDetail(encId, user, access) {
  const scope = await scopeOf(user, access);
  const { rows, ctx } = await episodes({ encounterId: encId });
  const r = rows[0];
  if (!r) throw new MppError('Episode rawat inap tidak ditemukan.', 404, { code: 'MPP-404' });
  if (!inScope(scope, r)) throw new MppError('Pasien ini di luar cakupan unit/tim Anda.', 403, { code: 'MPP-SCOPE' });
  const [cases, screenings, notes, barriers, tasks, plan, alerts, audit, vitals, allergies, dxAll, cppt, pathway, util, rxs, team, losHist, transfers] = await Promise.all([
    q(`SELECT c.*, u.nama AS mpp_name, ob.nama AS opened_by_name FROM mpp.case c LEFT JOIN users u ON u.id = c.assigned_mpp_id LEFT JOIN users ob ON ob.id = c.opened_by WHERE c.encounter_id = $1 ORDER BY c.opened_at DESC`, [encId]),
    q(`SELECT s.*, u.nama AS by_name FROM mpp.screening s LEFT JOIN users u ON u.id = s.screened_by WHERE s.encounter_id = $1 ORDER BY s.screened_at DESC LIMIT 10`, [encId]),
    q(`SELECT n.*, u.nama AS author_name FROM mpp.note n LEFT JOIN users u ON u.id = n.author_id WHERE n.encounter_id = $1 ORDER BY n.created_at DESC`, [encId]),
    q(`SELECT b.*, bc.label AS category_label, bc.is_discharge, pu.nama AS pic_name, un.nama AS unit_name, cu.nama AS created_by_name
       FROM mpp.barrier b LEFT JOIN mpp.barrier_category bc ON bc.code = b.category LEFT JOIN users pu ON pu.id = b.pic_user_id LEFT JOIN units un ON un.id = b.pic_unit_id LEFT JOIN users cu ON cu.id = b.created_by
       WHERE b.encounter_id = $1 ORDER BY (b.status IN ('OPEN','IN_PROGRESS')) DESC, b.created_at DESC`, [encId]),
    q(`SELECT t.*, au.nama AS assignee_name, un.nama AS unit_name, cu.nama AS created_by_name FROM mpp.task t LEFT JOIN users au ON au.id = t.assignee_id LEFT JOIN units un ON un.id = t.unit_id LEFT JOIN users cu ON cu.id = t.created_by
       WHERE t.encounter_id = $1 ORDER BY (t.status IN ('OPEN','IN_PROGRESS')) DESC, t.due_at NULLS LAST`, [encId]),
    one(`SELECT p.*, u.nama AS updated_by_name FROM mpp.discharge_plan p LEFT JOIN users u ON u.id = p.updated_by WHERE p.encounter_id = $1`, [encId]),
    q(`SELECT * FROM mpp.alert WHERE encounter_id = $1 ORDER BY (status <> 'RESOLVED') DESC, created_at DESC LIMIT 30`, [encId]),
    q(`SELECT l.*, u.nama AS actor_name FROM mpp.audit_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.encounter_id = $1 ORDER BY l.occurred_at DESC LIMIT 100`, [encId]),
    q(`SELECT measured_at, sbp, dbp, hr, rr, temp, spo2, pain, ews_score, ews_level, ews_instrument FROM cws.vital_sign WHERE encounter_id = $1 ORDER BY measured_at DESC LIMIT 6`, [encId]),
    q(`SELECT category, substance, reaction, severity FROM cws.allergy WHERE patient_id = $1 AND status = 'active'`, [r.patient_id]),
    q(`SELECT code, display, rank, kind, created_at FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY (rank = 'primary') DESC, created_at`, [encId]),
    q(`SELECT n.note_type, n.profession, n.a, n.p, n.status, n.created_at, u.nama AS author FROM cws.clinical_note n LEFT JOIN users u ON u.id = n.author_id
       WHERE n.encounter_id = $1 AND n.status IN ('signed','amended') ORDER BY n.created_at DESC LIMIT 5`, [encId]),
    r.cp_ep_id ? q(`SELECT pa.id, pa.day_no, pa.profession, pa.category, pa.activity, pa.required, pc.done, pc.variance, pc.variance_reason, pc.checked_at, u.nama AS checked_by
       FROM cws.pathway_activity pa LEFT JOIN cws.pathway_check pc ON pc.activity_id = pa.id AND pc.encounter_pathway_id = $1 LEFT JOIN users u ON u.id = pc.checked_by
       WHERE pa.pathway_id = (SELECT pathway_id FROM cws.encounter_pathway WHERE id = $1) ORDER BY pa.day_no, pa.seq`, [r.cp_ep_id]) : Promise.resolve([]),
    q(`SELECT so.category, oi.service_code, oi.name, oi.status, so.ordered_at FROM cws.service_order_item oi JOIN cws.service_order so ON so.id = oi.order_id
       WHERE so.encounter_id = $1 AND so.status <> 'cancelled' AND oi.status <> 'cancelled' ORDER BY so.ordered_at`, [encId]),
    q(`SELECT rx.kind, rx.status, rx.created_at, (SELECT count(*)::int FROM cws.prescription_item i WHERE i.prescription_id = rx.id) AS items FROM cws.prescription rx WHERE rx.encounter_id = $1 AND rx.status <> 'cancelled'`, [encId]),
    q(`SELECT t.assignment_role, t.profession, t.care_role, u.nama FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id WHERE t.encounter_id = $1 AND t.valid_to IS NULL ORDER BY t.assignment_role`, [encId]),
    q(`SELECT snap_date, actual_los, expected_los, variance, target_source FROM mpp.los_snapshot WHERE encounter_id = $1 ORDER BY snap_date`, [encId]),
    q(`SELECT a.started_at, a.ended_at, a.end_reason, b.label AS bed, w.name AS ward, w.care_type FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
       WHERE a.encounter_id = $1 ORDER BY a.started_at`, [encId]),
  ]);
  const items = claimItems(r, ctx.defs, ctx.checks[encId] || []);
  // Utilisasi (FR-009): agregasi dari order EHR; pola berulang = informasi, TIDAK memblokir pelayanan (FR-009-04)
  const byCat = {};
  for (const o of util) (byCat[o.category] ||= { category: o.category, n: 0 }).n++;
  const rep = Object.values(util.reduce((m, o) => { const k = o.service_code; (m[k] ||= { code: k, name: o.name, n: 0, times: [] }).n++; m[k].times.push(o.ordered_at); return m; }, {}))
    .filter(x => x.n >= 3).map(x => ({ code: x.code, name: x.name, n: x.n }));
  const crit = await criteria();
  const factorsPreview = autoFactors(r, crit);
  for (const c of crit.filter(x => x.kind === 'MANUAL')) factorsPreview.push({ code: c.code, label: c.label, kind: 'MANUAL', weight: c.weight, hit: false, description: c.description });
  const lastManual = screenings[0]?.factors?.filter?.(f => f.kind === 'MANUAL' && f.hit).map(f => f.code) || [];
  const timeline = [
    ...notes.map(n => ({ at: n.created_at, kind: 'note', type: n.note_type, title: n.note_type, text: n.body || n.problem || '', by: n.author_name })),
    ...barriers.map(b => ({ at: b.created_at, kind: 'barrier', title: `Hambatan: ${b.category_label || b.category}`, text: b.description, by: b.created_by_name })),
    ...tasks.map(t => ({ at: t.created_at, kind: 'task', title: `Tugas: ${t.title}`, text: t.assignee_name ? `PIC ${t.assignee_name}` : '', by: t.created_by_name })),
    ...alerts.map(a => ({ at: a.created_at, kind: 'alert', title: a.title, text: a.message, severity: a.severity })),
    ...screenings.map(s => ({ at: s.screened_at, kind: 'screening', title: `Skrining: risiko ${s.risk_level} (skor ${s.score})`, text: s.decision === 'OVERRIDDEN' ? `Override — ${s.override_reason}` : '', by: s.by_name || 'Sistem' })),
  ].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 60);
  return {
    episode: { ...slim(r), birth_date: r.birth_date, sep_number: r.sep_number, target_ref: r.target_ref, dpjp_decided_at: r.dpjp_decided_at, had_critical: r.had_critical, consultants: r.consultants },
    case: cases[0] || null, case_history: cases.slice(1), screenings, factors_preview: factorsPreview, last_manual: lastManual,
    notes, barriers, tasks, plan, alerts, audit, timeline,
    clinical: { vitals, allergies, diagnoses: dxAll, notes: cppt, team, transfers },
    pathway: r.cp_ep_id ? { code: r.cp_code, name: r.cp_name, version: r.cp_version, target_los: r.cp_target_los, progress: r.cp_progress, done: r.cp_done, total: r.cp_total, variance: r.cp_variance, activities: pathway } : null,
    utilization: { by_category: Object.values(byCat), repeated: rep, prescriptions: rxs, consultations: r.consultants, orders: util.length },
    claim: { items, summary: claimSummary(items), status: cases[0]?.claim_status || 'INCOMPLETE' },
    los: { actual: r.actual_los, expected: r.expected_los, variance: r.variance, state: r.los_state, source: r.target_source, ref: r.target_ref, kind: r.target_kind, verified: r.target_verified, history: losHist },
    full: scope.full,
  };
}

/* ---------- Evaluasi berkala: skrining otomatis, snapshot LOS, alert dengan deduplikasi (FR-011) ---------- */
export async function maybeEvaluate(force = false) {
  const got = await one(`INSERT INTO mpp.setting (key, value) VALUES ('last_eval', jsonb_build_object('at', now())) ON CONFLICT (key) DO UPDATE SET value = jsonb_build_object('at', now()), updated_at = now()
    WHERE mpp.setting.updated_at < now() - interval '3 minutes' OR $1::boolean RETURNING key`, [force]);
  if (!got) return false;
  try { await evaluate(); } catch (e) { console.error('[mpp] evaluasi gagal', e); }
  return true;
}
export async function evaluate() {
  const { rows, ctx } = await episodes({ active: true });
  const cfg = ctx.cfg;
  // FR-003-01: setiap episode diskrining (oleh sistem; aktivasi case tetap divalidasi MPP)
  for (const r of rows.filter(x => !x.screened_at)) await runScreening(r.encounter_id, null).catch(e => console.error('[mpp] skrining otomatis', e.message));
  const t = today();
  const snaps = rows.map(r => [`INSERT INTO mpp.los_snapshot (encounter_id, snap_date, actual_los, expected_los, variance, target_source, target_ref, calc_version)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT (encounter_id, snap_date) DO UPDATE SET actual_los = EXCLUDED.actual_los, expected_los = EXCLUDED.expected_los, variance = EXCLUDED.variance,
    target_source = EXCLUDED.target_source, target_ref = EXCLUDED.target_ref, calc_version = EXCLUDED.calc_version, evaluated_at = now()`,
    [r.encounter_id, t, r.actual_los, r.expected_los, r.variance, r.target_source, r.target_ref, cfg.los._v]]);
  for (let i = 0; i < snaps.length; i += 50) await tx(snaps.slice(i, i + 50));
  const want = [];
  const add = (key, rule, severity, title, message, r) => want.push({ key, rule, severity, title, message, enc: r?.encounter_id || null, case_id: r?.case_id || null, mpp: r?.assigned_mpp_id || null });
  const who = r => `${r.full_name} (${r.mrn}) · ${r.ward_name || ''} ${r.bed_label || ''}`.trim();
  for (const r of rows) {
    if (r.los_state === 'ESCALATE') add(`LOS:${r.encounter_id}:ESC`, 'LOS_ESCALATE', 'KRITIS', `LOS melewati batas eskalasi (+${r.variance} hari)`, `${who(r)} — LOS ${r.actual_los} dari target ${r.expected_los} hari.`, r);
    else if (r.los_state === 'OVER') add(`LOS:${r.encounter_id}:OVER`, 'LOS_OVER', 'TINGGI', `LOS melebihi target (+${r.variance} hari)`, `${who(r)} — LOS ${r.actual_los} dari target ${r.expected_los} hari. Lakukan review, catat alasan perpanjangan.`, r);
    else if (r.los_state === 'WARNING') add(`LOS:${r.encounter_id}:WARN`, 'LOS_WARNING', 'SEDANG', 'LOS mendekati target', `${who(r)} — LOS ${r.actual_los} dari target ${r.expected_los} hari. Mulai/percepat discharge planning.`, r);
    if (r.edd_passed) add(`EDD:${r.encounter_id}:${jkDate(r.edd)}`, 'EDD_PASSED', 'SEDANG', 'Estimasi tanggal pulang terlewati', `${who(r)} — EDD ${jkDate(r.edd)} belum pulang. Perbarui EDD atau catat hambatan.`, r);
    if (r.case_status === 'PENDING_REVIEW' && r.case_opened_at && (Date.now() - new Date(r.case_opened_at)) / 3600000 > Number(cfg.screening.overdue_hours || 24))
      add(`REVIEW:${r.case_id}`, 'REVIEW_OVERDUE', 'SEDANG', 'Rekomendasi case belum divalidasi', `${who(r)} — hasil skrining ${r.screen_level || ''} menunggu validasi MPP > ${cfg.screening.overdue_hours} jam.`, r);
  }
  const overdue = await q(`SELECT t.task_id, t.title, t.encounter_id, t.case_id, t.assignee_id, t.due_at FROM mpp.task t WHERE t.status IN ('OPEN','IN_PROGRESS') AND t.due_at < now()`);
  for (const o of overdue) want.push({ key: `TASK:${o.task_id}`, rule: 'TASK_OVERDUE', severity: 'TINGGI', title: 'Tugas melewati tenggat', message: o.title, enc: o.encounter_id, case_id: o.case_id, mpp: o.assignee_id });
  const bOver = await q(`SELECT b.barrier_id, b.description, b.encounter_id, b.case_id, b.pic_user_id FROM mpp.barrier b WHERE b.status IN ('OPEN','IN_PROGRESS') AND b.due_at < now()`);
  for (const o of bOver) want.push({ key: `BAR:${o.barrier_id}`, rule: 'BARRIER_OVERDUE', severity: 'TINGGI', title: 'Hambatan belum terselesaikan melewati tenggat', message: o.description, enc: o.encounter_id, case_id: o.case_id, mpp: o.pic_user_id });
  // Dokumen klaim kurang setelah pulang (7 hari terakhir)
  const d7 = new Date(Date.now() - 7 * 86400000);
  const { rows: gone } = await episodes({ active: false, from: jkDate(d7), to: t });
  for (const r of gone) if (r.claim.pct < 100 && !['COMPLETED', 'READY_FOR_VERIFICATION'].includes(r.claim_status))
    add(`CLAIM:${r.encounter_id}`, 'CLAIM_INCOMPLETE', 'SEDANG', `Dokumen klaim belum lengkap (${r.claim.pct}%)`, `${who(r)} — kurang: ${r.claim.missing.slice(0, 4).join(', ')}.`, r);
  const rules = ['LOS_ESCALATE', 'LOS_OVER', 'LOS_WARNING', 'EDD_PASSED', 'REVIEW_OVERDUE', 'TASK_OVERDUE', 'BARRIER_OVERDUE', 'CLAIM_INCOMPLETE'];
  const qs = [];
  for (const a of want) {
    qs.push([`INSERT INTO mpp.alert (encounter_id, case_id, rule_code, rule_version, severity, title, message, dedup_key, assignee_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
      ON CONFLICT (dedup_key) WHERE status <> 'RESOLVED' DO UPDATE SET message = EXCLUDED.message, severity = EXCLUDED.severity`, [a.enc, a.case_id, a.rule, rule_ver(a.rule, cfg), a.severity, a.title, a.message, a.key, a.mpp]]);
  }
  qs.push([`UPDATE mpp.alert SET status = 'RESOLVED', resolved_at = now(), resolution = 'Otomatis: kondisi sudah tidak berlaku'
    WHERE status <> 'RESOLVED' AND rule_code = ANY($1::text[]) AND NOT (dedup_key = ANY($2::text[]))`, [rules, want.map(a => a.key)]]);
  // Notifikasi lonceng untuk alert baru berseverity tinggi (sekali per alert)
  qs.push([`INSERT INTO notifications (user_id, level, title, message)
    SELECT a.assignee_id, 'warning', 'MPP: ' || a.title, a.message FROM mpp.alert a
    WHERE a.status = 'OPEN' AND a.severity IN ('TINGGI','KRITIS') AND a.assignee_id IS NOT NULL AND a.created_at > now() - interval '1 minute'`, []]);
  for (let i = 0; i < qs.length; i += 60) await tx(qs.slice(i, i + 60));
  return { evaluated: rows.length, alerts: want.length };
}
const rule_ver = (rule, cfg) => (rule.startsWith('LOS') ? cfg.los._v : rule === 'REVIEW_OVERDUE' ? cfg.screening._v : 1);

/* ---------- Laporan (FR-012) ---------- */
export async function report({ from, to }) {
  const cfg = await settings();
  const { rows } = await episodes({ active: false, from, to });
  const days = Math.max(1, dayDiff(from, to) + 1);
  const bed = await one(`SELECT count(*) FILTER (WHERE b.is_operational AND b.status NOT IN ('maintenance','closed'))::int AS cap FROM rwm.bed b JOIN rwm.room r USING (room_id) JOIN rwm.ward w ON w.ward_id = r.ward_id WHERE r.is_active AND w.care_type <> 'igd'`);
  const bd = await one(`SELECT COALESCE(sum(GREATEST(0, EXTRACT(EPOCH FROM (LEAST(COALESCE(a.ended_at, now()), ($2::date + 1) AT TIME ZONE 'Asia/Jakarta') - GREATEST(a.started_at, $1::date AT TIME ZONE 'Asia/Jakarta'))) / 86400)), 0)::numeric(10,1) AS bed_days
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE w.care_type <> 'igd' AND COALESCE(a.end_reason,'') <> 'cancel' AND a.started_at < ($2::date + 1) AT TIME ZONE 'Asia/Jakarta' AND COALESCE(a.ended_at, now()) > $1::date AT TIME ZONE 'Asia/Jakarta'`, [from, to]);
  const n = rows.length;
  const avg = (arr, f) => (arr.length ? Math.round((arr.reduce((a, r) => a + f(r), 0) / arr.length) * 10) / 10 : 0);
  const withEdd = rows.filter(r => r.edd);
  const delayed = withEdd.filter(r => jkDate(r.discharged_at) > jkDate(r.edd));
  const cases = await one(`SELECT count(*) FILTER (WHERE status = 'CLOSED')::int AS closed, count(*) FILTER (WHERE status = 'CLOSED' AND close_outcome IS NOT NULL AND close_outcome <> 'TIDAK_TERCAPAI')::int AS resolved
    FROM mpp.case WHERE closed_at IS NOT NULL AND (closed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2`, [from, to]);
  const tasks = await one(`SELECT count(*) FILTER (WHERE status = 'COMPLETED')::int AS done, count(*) FILTER (WHERE status = 'COMPLETED' AND (due_at IS NULL OR completed_at <= due_at))::int AS ontime
    FROM mpp.task WHERE completed_at IS NOT NULL AND (completed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2`, [from, to]);
  const cp = rows.filter(r => r.cp_total);
  const byWard = Object.values(rows.reduce((m, r) => { const k = r.ward_name || '-'; const o = (m[k] ||= { ward: k, n: 0, los: 0, var: 0, over: 0, claim: 0 }); o.n++; o.los += r.actual_los; o.var += r.variance; if (r.variance > 0) o.over++; o.claim += r.claim.pct; return m; }, {}))
    .map(o => ({ ward: o.ward, n: o.n, alos: Math.round((o.los / o.n) * 10) / 10, avg_var: Math.round((o.var / o.n) * 10) / 10, over: o.over, claim: Math.round(o.claim / o.n) })).sort((a, b) => b.n - a.n);
  const byDpjp = Object.values(rows.reduce((m, r) => { const k = r.dpjp_name || 'Belum ditetapkan'; const o = (m[k] ||= { dpjp: k, n: 0, los: 0, over: 0 }); o.n++; o.los += r.actual_los; if (r.variance > 0) o.over++; return m; }, {}))
    .map(o => ({ ...o, alos: Math.round((o.los / o.n) * 10) / 10 })).sort((a, b) => b.n - a.n).slice(0, 10);
  const trend = [];
  for (let i = 0; i < days && i < 92; i++) {
    const d = jkDate(new Date(Date.parse(`${from}T05:00:00Z`) + i * 86400000));
    const dr = rows.filter(r => jkDate(r.discharged_at) === d);
    trend.push({ date: d, n: dr.length, alos: avg(dr, r => r.actual_los) });
  }
  const workload = await q(`SELECT u.nama, count(*) FILTER (WHERE c.status IN ('ACTIVE','MONITORING','ON_HOLD'))::int AS open,
      count(*) FILTER (WHERE c.status = 'CLOSED' AND (c.closed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2)::int AS closed,
      (SELECT count(*)::int FROM mpp.task t WHERE t.completed_by = u.id AND (t.completed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2) AS tasks_done
    FROM mpp.case c JOIN users u ON u.id = c.assigned_mpp_id GROUP BY u.id, u.nama ORDER BY open DESC`, [from, to]);
  const reasons = await q(`SELECT COALESCE(n.category, 'Lainnya') AS reason, count(*)::int AS n FROM mpp.note n WHERE n.note_type = 'LOS_REASON' AND (n.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 2 DESC`, [from, to]);
  const barriers = await q(`SELECT bc.label, count(*)::int AS n, count(*) FILTER (WHERE b.status = 'RESOLVED')::int AS resolved FROM mpp.barrier b JOIN mpp.barrier_category bc ON bc.code = b.category
    WHERE (b.created_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2 GROUP BY bc.label ORDER BY n DESC`, [from, to]);
  return {
    period: { from, to, days },
    kpi: {
      discharged: n, alos: avg(rows, r => r.actual_los), avg_variance: avg(rows, r => r.variance), over_target: rows.filter(r => r.variance > 0).length,
      bor: bed.cap ? Math.round((Number(bd.bed_days) / (bed.cap * days)) * 1000) / 10 : 0, bed_days: Number(bd.bed_days), capacity: bed.cap,
      plan_coverage: n ? Math.round((rows.filter(r => r.has_plan).length / n) * 100) : 0,
      delayed_rate: withEdd.length ? Math.round((delayed.length / withEdd.length) * 100) : 0, with_edd: withEdd.length,
      cp_compliance: cp.length ? Math.round((cp.reduce((a, r) => a + r.cp_done, 0) / cp.reduce((a, r) => a + r.cp_total, 0)) * 100) : null, cp_patients: cp.length,
      claim_ready: n ? Math.round((rows.filter(r => r.claim.pct >= 100).length / n) * 100) : 0,
      case_resolution: cases.closed ? Math.round((cases.resolved / cases.closed) * 100) : null, cases_closed: cases.closed,
      task_ontime: tasks.done ? Math.round((tasks.ontime / tasks.done) * 100) : null, tasks_done: tasks.done,
    },
    dist: [['1–3', 1, 3], ['4–6', 4, 6], ['7–9', 7, 9], ['10–14', 10, 14], ['≥15', 15, 9999]].map(([label, a, b]) => ({ label, n: rows.filter(r => r.actual_los >= a && r.actual_los <= b).length })),
    by_ward: byWard, by_dpjp: byDpjp, trend, workload, reasons, barriers,
    rows: rows.map(r => ({ encounter_number: r.encounter_number, mrn: r.mrn, full_name: r.full_name, ward: r.ward_name, dpjp: r.dpjp_name, payer: r.payer_name, dx: r.dx_code,
      admitted: jkDate(r.admitted_at), discharged: jkDate(r.discharged_at), los: r.actual_los, expected: r.expected_los, variance: r.variance, target_source: r.target_source,
      edd: r.edd ? jkDate(r.edd) : '', claim_pct: r.claim.pct, case_status: r.case_status || '' })),
    definitions: {
      method: cfg.los.method === 'HOURS' ? 'LOS = pembulatan ke atas (jam/24), minimal 1 hari' : 'LOS = tanggal pulang − tanggal masuk rawat inap (pergantian tengah malam), minimal 1 hari',
      bor: 'BOR = hari perawatan (jam terisi/24) ÷ (TT operasional saat ini × hari periode) × 100%',
      version: cfg.los._v,
    },
  };
}
