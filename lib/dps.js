import 'server-only';
import { createHash } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { evalLogic } from './ppi-logic';
import { scheduleControl } from './cws-soap';
import { SS_CRITERIA } from '../scripts/dps-schema.mjs';
import { DPS_DOMAINS, READY_DOMAINS, SECTIONS, REQUIRED_SECTIONS, EDU_TOPICS, CX_RANK, computeReadiness, stageOf } from './dps-const';

/* Discharge Planning & Discharge Summary — engine episode rawat inap (Blueprint Final DPS RSUD RTN v1.0).
   Semua akses lewat authorizeEncounter (unit ∪ tim asuhan ∪ Break Glass). Data milik modul lain dibaca dari sumbernya (ADR-004):
   EDD/kebutuhan → mpp.discharge_plan · hambatan → mpp.barrier · keputusan pulang → cws.discharge · rekonsiliasi & konseling → imms.*
   resep pulang → cws.prescription(kind pulang) · SKDP → reg.control_letter. Resume final dicatat juga sebagai cws.clinical_note RESUME. */
export const MENU = { dash: 'svc.pulang.dashboard', plan: 'svc.pulang.dashboard.plan', summary: 'svc.pulang.dashboard.summary', config: 'svc.pulang.config' };

const txt = (v, n = 4000) => String(v ?? '').trim().slice(0, n);
const isDoctor = u => /^DOKTER|^PPDS/.test(u.group_kode || '');
const dOnly = v => (v instanceof Date ? v.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }) : v ? String(v).slice(0, 10) : null);
const fmtDT = v => (v ? new Date(v).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
const fmtD = v => (v ? new Date(`${dOnly(v)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '');
const logQ = (actor, enc, entity, id, action, oldV, newV, reason = null) => [`INSERT INTO dps.log (encounter_id, entity, entity_id, action, old_value, new_value, reason, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
  [enc, entity, id == null ? null : String(id), action, oldV == null ? null : JSON.stringify(oldV), newV == null ? null : JSON.stringify(newV), reason, actor]];
const evQ = (actor, enc, pid, resource, id, action, detail) => [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
  [actor, enc, pid, resource, id, action, detail ? JSON.stringify(detail) : null]];
/* Outbox SATUSEHAT (transactional outbox, BR-021/022): kunci idempoten stabil per resource+versi → retry tidak menggandakan resource */
const outboxQ = (resourceType, localType, localId, key, payload, op = 'POST') => [`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
  VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING`, [resourceType, localType, String(localId), op, resourceType, key, JSON.stringify(payload)]];
const notifyQ = (userId, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,'info',$2,$3 WHERE $1::int IS NOT NULL`, [userId, title, message]];

/* ---------- pengaturan & aturan ---------- */
export async function settings() { return (await one(`SELECT config FROM dps.setting WHERE id = 1`))?.config || {}; }
/* Versi terbaru yang berlaku per kode aturan (tanggal berlaku ≤ hari ini) */
export async function rules({ all = false } = {}) {
  return q(`SELECT DISTINCT ON (code) r.*, u.nama AS created_by_name FROM dps.rule r LEFT JOIN users u ON u.id = r.created_by
    ${all ? '' : `WHERE r.effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date`} ORDER BY code, version DESC`);
}
export function ageGroupOf(birth, groups, at = new Date()) {
  if (!birth) return 'DEWASA';
  const days = Math.floor((new Date(at) - new Date(`${dOnly(birth)}T00:00:00+07:00`)) / 864e5);
  return (groups || []).find(([, , lo, hi]) => days >= lo && days <= hi)?.[0] || 'DEWASA';
}

/* ---------- konteks episode ---------- */
async function episodeCtx(user, encId) {
  const auth = await authorizeEncounter(user, encId);
  const e = await one(`SELECT e.encounter_id, e.encounter_number, e.status, e.period_start, e.period_end, e.patient_id, p.full_name, p.mrn, p.birth_date, p.gender_code, r.payer_code, py.name AS payer_name
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.registration r ON r.registration_id = e.registration_id LEFT JOIN reg.payer py ON py.code = r.payer_code
    WHERE e.encounter_id = $1`, [encId]);
  const locs = await q(`SELECT a.started_at, a.ended_at, a.status, a.end_reason, b.label AS bed, rm.code AS room, w.name AS ward, w.care_type, w.unit_id
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = $1 AND COALESCE(a.end_reason, '') <> 'cancel' ORDER BY a.started_at`, [encId]);
  const ri = locs.filter(l => l.care_type !== 'igd');
  if (!ri.length) throw new WlError('Discharge planning hanya untuk episode rawat inap (pasien belum menempati bed rawat inap).', 409, { code: 'DPS-NOT-RI' });
  const dpjp = await one(`SELECT a.user_id, u.nama FROM wl.provider_assignment a JOIN users u ON u.id = a.user_id WHERE a.encounter_id = $1 AND a.assignment_role = 'PRIMARY_DPJP' AND a.valid_to IS NULL LIMIT 1`, [encId]);
  return { auth, e, locs, ri, active: ri.some(l => l.status === 'active'), admitted_at: ri[0].started_at, discharged_at: ri.some(l => l.status === 'active') ? null : (e.period_end || ri.at(-1).ended_at), dpjp };
}
const canSign = (user, ctx) => !!user.group_is_system || (isDoctor(user) && (!ctx.dpjp || ctx.dpjp.user_id === user.id));

/* ---------- fakta otomatis skrining (Auto Pull, bab 10.2) — setiap fakta membawa sumber & waktu ---------- */
async function autoFacts(ctx, cfg) {
  const enc = ctx.e.encounter_id;
  const safe = p => p.catch(() => null);
  const [dx, vit, fall, gizi, gcs, rx, cont] = await Promise.all([
    q(`SELECT code, display, rank, code_system, kind, created_at FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY rank = 'primary' DESC, created_at`, [enc]),
    safe(one(`SELECT measured_at, ews_level, ews_score, o2_supplement, consciousness FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' ORDER BY measured_at DESC LIMIT 1`, [enc])),
    safe(one(`SELECT form_code, level, finalized_at FROM cws.assessment WHERE encounter_id = $1 AND form_code IN ('MORSE','HUMPTY') AND status IN ('final','amended') ORDER BY finalized_at DESC NULLS LAST LIMIT 1`, [enc])),
    safe(one(`SELECT level, finalized_at FROM cws.assessment WHERE encounter_id = $1 AND form_code = 'GIZI' AND status IN ('final','amended') ORDER BY finalized_at DESC NULLS LAST LIMIT 1`, [enc])),
    safe(one(`SELECT level, finalized_at FROM cws.assessment WHERE encounter_id = $1 AND form_code = 'GCS' AND status IN ('final','amended') ORDER BY finalized_at DESC NULLS LAST LIMIT 1`, [enc])),
    safe(q(`SELECT i.name, p.kind, p.created_at, COALESCE(d.high_alert, false) AS high_alert FROM cws.prescription p JOIN cws.prescription_item i ON i.prescription_id = p.id LEFT JOIN cws.drug d ON d.id = i.drug_id
      WHERE p.encounter_id = $1 AND p.status <> 'cancelled'`, [enc])),
    safe(one(`SELECT count(*)::int AS n FROM onko.protocol WHERE encounter_id = $1 AND status = 'active'`, [enc])),
  ]);
  const f = {}, src = {};
  const set = (k, v, label, at) => { f[k] = v; src[k] = { label, at: at || null }; };
  set('age_group', ageGroupOf(ctx.e.birth_date, cfg.age_groups), 'Master pasien (tanggal lahir)', null);
  if (vit?.ews_level) set('ews', String(vit.ews_level).toUpperCase(), `EWS terakhir (skor ${vit.ews_score ?? '-'})`, vit.measured_at);
  if (fall?.level === 'tinggi') set('fall_high', 'ya', `Pengkajian ${fall.form_code} risiko tinggi`, fall.finalized_at);
  if (gizi?.level === 'berisiko') set('nutrition_risk', 'ya', 'Skrining gizi (MST) berisiko', gizi.finalized_at);
  if (gcs && ['sedang', 'berat'].includes(gcs.level)) set('cognitive', 'ya', `GCS — penurunan ${gcs.level}`, gcs.finalized_at);
  const prim = dx.find(d => d.rank === 'primary');
  if (dx.some(d => /^(M|S[3-9]|T0[2-9]|T1[0-4])/.test(d.code || '') && d.code_system !== 'ICD-9-CM')) set('musculoskeletal', 'ya', 'Diagnosis muskuloskeletal/fraktur (ICD-10)', prim?.created_at);
  if (dx.some(d => /^(N18\.5|N18\.6|Z49|Z99\.2)/.test(d.code || ''))) set('continuing', 'ya', 'Diagnosis butuh hemodialisis berkala', prim?.created_at);
  if (cont?.n) set('continuing', 'ya', 'Protokol kemoterapi aktif', null);
  if (rx?.some(r => r.high_alert)) set('high_alert_med', 'ya', 'Resep memuat obat high-alert', rx.find(r => r.high_alert)?.created_at);
  if (rx?.some(r => /insulin/i.test(r.name))) set('insulin', 'ya', 'Resep insulin', rx.find(r => /insulin/i.test(r.name))?.created_at);
  return { facts: f, sources: src, dx };
}

/* Evaluasi aturan berversi → kategori kompleksitas internal, trigger + alasan, kriteria SATUSEHAT (hanya kode resmi) */
export function evaluateRules(facts, ruleRows) {
  const hit = ruleRows.filter(r => r.active && evalLogic(r.logic, facts));
  let cx = 'STANDARD';
  for (const r of hit) if (CX_RANK[r.complexity] > CX_RANK[cx]) cx = r.complexity;
  const ss = [...new Set(hit.map(r => r.ss_code).filter(c => c && SS_CRITERIA[c]))];
  return { complexity: cx, triggers: hit.map(r => ({ code: r.code, name: r.name, version: r.version, complexity: r.complexity, action: r.action, domains: r.domains, ss_code: r.ss_code })),
    ss_criteria: ss.length ? ss : ['OV000073'], rule_versions: Object.fromEntries(ruleRows.filter(r => r.active).map(r => [r.code, r.version])),
    domains: [...new Set(hit.flatMap(r => r.domains || []))] };
}

/* ---------- Workspace EHR "Pemulangan" ---------- */
export async function workspace(user, encId, { can }) {
  const ctx = await episodeCtx(user, encId);
  const cfg = await settings();
  const enc = encId, pid = ctx.e.patient_id;
  const safe = (p, d = []) => p.catch(() => d);
  const [clinics, ruleRows, auto, screenings, assessments, care, edu, counsel, recon, rxPulang, plan, barriers, cats, readiness, summary, followups, letters, discharge, ewsLast, logs] = await Promise.all([
    safe(q(`SELECT code, name FROM reg.clinic WHERE is_active ORDER BY sort_order, name`)), rules(), autoFacts(ctx, cfg),
    q(`SELECT s.*, u.nama AS performed_by_name FROM dps.screening s LEFT JOIN users u ON u.id = s.performed_by WHERE s.encounter_id = $1 ORDER BY s.performed_at DESC`, [enc]),
    q(`SELECT a.*, u.nama AS assessed_by_name FROM dps.assessment a LEFT JOIN users u ON u.id = a.assessed_by WHERE a.encounter_id = $1 AND a.status = 'CURRENT'`, [enc]),
    q(`SELECT c.*, u.nama AS created_by_name FROM dps.care_item c LEFT JOIN users u ON u.id = c.created_by WHERE c.encounter_id = $1 AND c.status <> 'CANCELLED' ORDER BY c.created_at`, [enc]),
    q(`SELECT x.*, u.nama AS educator_name FROM dps.education x LEFT JOIN users u ON u.id = x.educator_id WHERE x.encounter_id = $1 AND x.status = 'FINAL' ORDER BY x.given_at DESC`, [enc]),
    safe(q(`SELECT c.id, c.trigger, c.topics, c.method, c.recipient, c.teach_back, c.status, c.created_at, u.nama AS by_name FROM imms.counseling c LEFT JOIN users u ON u.id = c.created_by
      WHERE c.encounter_id = $1 ORDER BY c.created_at DESC`, [enc])),
    safe(one(`SELECT r.id, r.status, r.created_at, r.signed_at, u.nama AS by_name, (SELECT count(*)::int FROM imms.recon_item i WHERE i.recon_id = r.id) AS items,
      (SELECT count(*)::int FROM imms.recon_item i WHERE i.recon_id = r.id AND i.status = 'open') AS open_items
      FROM imms.reconciliation r LEFT JOIN users u ON u.id = r.performed_by WHERE r.encounter_id = $1 AND r.transition = 'pulang' ORDER BY r.created_at DESC LIMIT 1`, [enc]), null),
    q(`SELECT p.id, p.number, p.status, p.created_at, u.nama AS prescriber_name,
      COALESCE((SELECT json_agg(json_build_object('name', i.name, 'qty', i.qty, 'unit', i.unit, 'signa', i.signa, 'route', i.route) ORDER BY i.seq) FROM cws.prescription_item i WHERE i.prescription_id = p.id), '[]') AS items
      FROM cws.prescription p LEFT JOIN users u ON u.id = p.prescriber_id WHERE p.encounter_id = $1 AND p.kind = 'pulang' AND p.status <> 'cancelled' ORDER BY p.created_at DESC`, [enc]),
    one(`SELECT pl.*, u.nama AS updated_by_name FROM mpp.discharge_plan pl LEFT JOIN users u ON u.id = pl.updated_by WHERE pl.encounter_id = $1`, [enc]),
    q(`SELECT b.*, bc.label AS category_label, bc.is_discharge, pu.nama AS pic_name, cu.nama AS created_by_name FROM mpp.barrier b LEFT JOIN mpp.barrier_category bc ON bc.code = b.category
      LEFT JOIN users pu ON pu.id = b.pic_user_id LEFT JOIN users cu ON cu.id = b.created_by WHERE b.encounter_id = $1 AND b.status <> 'CANCELLED' ORDER BY b.status IN ('OPEN','IN_PROGRESS') DESC, b.created_at DESC`, [enc]),
    q(`SELECT code, label, owner_hint, is_discharge FROM mpp.barrier_category WHERE is_active ORDER BY sort`),
    q(`SELECT r.*, a.nama AS assessed_by_name, d.nama AS decision_by_name FROM dps.readiness r LEFT JOIN users a ON a.id = r.assessed_by LEFT JOIN users d ON d.id = r.decision_by
      WHERE r.encounter_id = $1 ORDER BY r.assessed_at DESC LIMIT 10`, [enc]),
    summaryOf(enc),
    q(`SELECT f.*, l.letter_number, l.control_date::text AS letter_date, l.status AS letter_status, u.nama AS created_by_name FROM dps.followup f LEFT JOIN reg.control_letter l ON l.letter_id = f.letter_id
      LEFT JOIN users u ON u.id = f.created_by WHERE f.encounter_id = $1 AND f.status <> 'CANCELLED' ORDER BY f.scheduled_date NULLS LAST, f.created_at`, [enc]),
    safe(q(`SELECT l.letter_id, l.letter_number, l.kind, l.control_date::text AS control_date, l.status, c.name AS clinic_name FROM reg.control_letter l JOIN reg.clinic c ON c.code = l.clinic_code
      WHERE l.patient_id = $1 AND l.created_at >= $2 ORDER BY l.created_at DESC LIMIT 10`, [pid, ctx.admitted_at])),
    one(`SELECT c.*, u.nama AS decided_by_name FROM cws.discharge c LEFT JOIN users u ON u.id = c.decided_by WHERE c.encounter_id = $1 AND c.revoked_at IS NULL`, [enc]),
    safe(one(`SELECT measured_at, ews_level, ews_score FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' ORDER BY measured_at DESC LIMIT 1`, [enc]), null),
    q(`SELECT l.action, l.entity, l.at, l.reason, u.nama AS actor FROM dps.log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.encounter_id = $1 ORDER BY l.at DESC LIMIT 40`, [enc]),
  ]);
  const scr = screenings.find(s => s.status === 'FINAL') || null;
  const preview = evaluateRules({ ...auto.facts, ...(scr?.facts || {}), ...auto.facts }, ruleRows);
  // Pemicu skrining ulang (bab 5.1): diagnosis/EWS berubah setelah skrining terakhir
  const reassess = [];
  if (scr) {
    const dxAfter = auto.dx.some(d => new Date(d.created_at) > new Date(scr.performed_at));
    if (dxAfter) reassess.push('Diagnosis berubah setelah skrining terakhir');
    if (auto.facts.ews && auto.facts.ews !== scr.facts?.ews && ['SEDANG', 'TINGGI', 'KRITIS'].includes(auto.facts.ews)) reassess.push(`EWS kini ${auto.facts.ews}`);
  }
  const auto_ready = autoReadiness({ plan, barriers, recon, rxPulang, counsel, edu, care, followups, letters, discharge, assessments, summary });
  const st = stageOf({ scr, assessments, care, plan, edu, readiness: readiness[0], summary, discharge, followups, domains: scr?.triggers?.flatMap(t => t.domains || []) || [] });
  const hrs = Math.round((Date.now() - new Date(ctx.admitted_at)) / 36e5);
  return {
    episode: { encounter_id: enc, number: ctx.e.encounter_number, patient: { name: ctx.e.full_name, mrn: ctx.e.mrn, birth_date: dOnly(ctx.e.birth_date), sex: ctx.e.gender_code },
      admitted_at: ctx.admitted_at, discharged_at: ctx.discharged_at, active: ctx.active, locations: ctx.ri.map(l => ({ ward: l.ward, room: l.room, bed: l.bed, from: l.started_at, to: l.ended_at, status: l.status })),
      dpjp: ctx.dpjp?.nama || null, payer: ctx.e.payer_name || ctx.e.payer_code, los_days: Math.max(0, Math.round(((ctx.discharged_at ? new Date(ctx.discharged_at) : new Date()) - new Date(ctx.admitted_at)) / 864e5)),
      screening_overdue: !scr && hrs > (cfg.screening_hours || 24) },
    can: { plan: can(MENU.plan, 'write'), summary: can(MENU.summary, 'write'), sign: can(MENU.summary, 'write') && canSign(user, ctx), dpjp_decide: canSign(user, ctx) && (isDoctor(user) || !!user.group_is_system) },
    settings: cfg, rules: ruleRows.filter(r => r.active).map(r => ({ code: r.code, name: r.name, version: r.version, complexity: r.complexity, logic: r.logic, domains: r.domains, action: r.action, ss_code: r.ss_code })), clinics,
    auto, preview, reassess, screenings, assessments, care, education: edu, counseling: counsel, recon, rx_pulang: rxPulang, plan, barriers, barrier_categories: cats,
    readiness, auto_ready, summary, followups, letters, discharge, ews: ewsLast, logs, stage: st, ss_criteria: SS_CRITERIA,
  };
}

/* Status domain kesiapan yang dapat dibaca otomatis dari sumber (Clinical Validation tetap oleh PPA) */
function autoReadiness({ plan, barriers, recon, rxPulang, counsel, edu, care, followups, letters, discharge, assessments }) {
  const open = barriers.filter(b => ['OPEN', 'IN_PROGRESS'].includes(b.status));
  const cat = c => open.filter(b => b.category === c).length;
  const eduOk = edu.length > 0 && !edu.some(x => x.result !== 'PAHAM' && !edu.some(y => y.topic === x.topic && y.result === 'PAHAM' && new Date(y.given_at) > new Date(x.given_at)));
  const cg = assessments.find(a => a.domain === 'caregiver')?.payload;
  const alat = assessments.find(a => a.domain === 'alat')?.payload;
  const tr = assessments.find(a => a.domain === 'transport')?.payload;
  return {
    obat: { ok: !!rxPulang.length && (!recon || ['signed', 'resolved'].includes(recon.status)) && !cat('FARMASI'),
      hint: [rxPulang.length ? `Resep pulang ${rxPulang[0].number}` : 'Resep pulang belum ada', recon ? `rekonsiliasi pulang: ${recon.status}` : 'rekonsiliasi pulang belum dibuat', counsel.some(c => c.trigger === 'pulang') ? 'konseling pulang tercatat' : null].filter(Boolean).join(' · ') },
    edukasi: { ok: eduOk, hint: edu.length ? `${edu.length} edukasi · ${edu.filter(x => x.result === 'PAHAM').length} dipahami` : 'Belum ada edukasi tercatat' },
    caregiver: { ok: !!cg && (cg.available === 'ya' || cg.available === 'tidak_perlu') && cg.competent !== 'belum' && !cat('KELUARGA'), hint: cg ? `Caregiver: ${cg.relation || '-'} · ${cg.available === 'ya' ? 'tersedia' : cg.available === 'tidak_perlu' ? 'mandiri' : 'belum tersedia'}${cg.competent ? ` · kompetensi ${cg.competent}` : ''}` : 'Asesmen caregiver belum diisi' },
    alat: { ok: !cat('ALAT') && (!alat || !alat.needed?.length || alat.ready === 'ya'), na: !alat?.needed?.length, hint: alat?.needed?.length ? `${alat.needed.join(', ')} · ${alat.ready === 'ya' ? 'tersedia' : 'belum siap'}` : 'Tidak ada alat medis rumah' },
    followup: { ok: followups.some(f => ['PLANNED', 'SCHEDULED', 'DONE'].includes(f.status)) || letters.length > 0 || ['dirujuk', 'pindah_rs', 'meninggal'].includes(discharge?.disposition), hint: `${followups.length} rencana tindak lanjut · ${letters.length} SKDP` },
    transport: { ok: !!tr?.mode && !cat('TRANSPORTASI'), hint: tr?.mode ? `Moda: ${tr.mode}${tr.companion ? ' · ada pendamping' : ''}` : 'Moda transportasi belum ditentukan' },
    klinis: { ok: null, hint: 'Dinilai DPJP' },
    open_barriers: open.length, care_items: care.length, edd: plan?.edd || null,
  };
}

async function summaryOf(enc) {
  const s = await one(`SELECT * FROM dps.summary WHERE encounter_id = $1`, [enc]);
  if (!s) return null;
  const versions = await q(`SELECT v.id, v.version_no, v.status, v.sections, v.sources, v.header, v.amendment_reason, v.edited_at, v.submitted_at, v.signed_at, v.sign_hash,
      eu.nama AS edited_by_name, su.nama AS signed_by_name, bu.nama AS submitted_by_name,
      COALESCE((SELECT json_agg(json_build_object('id', d.id, 'recipient', d.recipient, 'relation', d.relation, 'method', d.method, 'documents', d.documents, 'note', d.note, 'at', d.delivered_at, 'by', du.nama) ORDER BY d.delivered_at)
        FROM dps.delivery d LEFT JOIN users du ON du.id = d.delivered_by WHERE d.version_id = v.id), '[]') AS deliveries
    FROM dps.summary_version v LEFT JOIN users eu ON eu.id = v.edited_by LEFT JOIN users su ON su.id = v.signed_by LEFT JOIN users bu ON bu.id = v.submitted_by
    WHERE v.summary_id = $1 ORDER BY v.version_no DESC`, [s.id]);
  return { ...s, versions };
}

/* ---------- Penyusun resume (Summary Composer, bab 7.4): tarik data episode + label sumber & waktu ---------- */
export async function compose(user, encId) {
  const ctx = await episodeCtx(user, encId);
  const enc = encId;
  const safe = (p, d = []) => p.catch(() => d);
  const [dx, notes, vFirst, vLast, results, procs, ops, given, rxRi, rxPulang, recon, assess, care, edu, fus, letters, discharge] = await Promise.all([
    q(`SELECT code, display, rank, kind, code_system, created_at FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY rank = 'primary' DESC, created_at`, [enc]),
    q(`SELECT n.id, n.s, n.o, n.a, n.p, n.instruction, n.profession, n.note_type, n.signed_at, n.created_at, u.nama FROM cws.clinical_note n LEFT JOIN users u ON u.id = n.author_id
      WHERE n.encounter_id = $1 AND n.status IN ('signed','amended') AND n.note_type <> 'RESUME' ORDER BY n.created_at`, [enc]),
    safe(one(`SELECT * FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' ORDER BY measured_at LIMIT 1`, [enc]), null),
    safe(one(`SELECT * FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' ORDER BY measured_at DESC LIMIT 1`, [enc]), null),
    safe(q(`SELECT i.name, r.value_num, r.value_text, r.unit, r.flag, r.critical, r.report_text, r.validated_at, s.category FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id
      JOIN cws.service_order o ON o.id = r.order_id JOIN cws.service s ON s.code = i.service_code
      WHERE o.encounter_id = $1 AND r.status IN ('final','amended') AND (r.critical OR COALESCE(r.flag, '') NOT IN ('', 'N', 'normal') OR s.category IN ('RAD','PA','LAB_PA','EKG','ECHO','ENDO')) ORDER BY r.validated_at DESC LIMIT 25`, [enc])),
    q(`SELECT code, display, created_at FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND code_system = 'ICD-9-CM' ORDER BY created_at`, [enc]),
    safe(q(`SELECT c.number, p.name, p.code, p.ended_at, p.report_status, c.status FROM orms.procedure p JOIN orms.surgical_case c ON c.case_id = p.case_id
      WHERE c.encounter_id = $1 AND p.status NOT IN ('cancelled','CANCELLED') ORDER BY p.started_at NULLS LAST`, [enc])),
    safe(q(`SELECT name, count(*)::int AS n, min(actual_at) AS first_at, max(actual_at) AS last_at FROM imms.administration WHERE encounter_id = $1 AND status = 'given' AND NOT COALESCE(voided, false) GROUP BY name ORDER BY min(actual_at)`, [enc])),
    q(`SELECT DISTINCT ON (i.name) i.name, i.signa, i.route, p.created_at FROM cws.prescription p JOIN cws.prescription_item i ON i.prescription_id = p.id
      WHERE p.encounter_id = $1 AND p.kind <> 'pulang' AND p.status NOT IN ('cancelled','ordered') ORDER BY i.name, p.created_at`, [enc]),
    q(`SELECT i.name, i.qty, i.unit, i.signa, i.route, p.number, p.created_at FROM cws.prescription p JOIN cws.prescription_item i ON i.prescription_id = p.id
      WHERE p.encounter_id = $1 AND p.kind = 'pulang' AND p.status <> 'cancelled' ORDER BY p.created_at DESC, i.seq`, [enc]),
    safe(q(`SELECT i.name, i.decision, i.classification, i.home_text, i.order_text FROM imms.recon_item i JOIN imms.reconciliation r ON r.id = i.recon_id
      WHERE r.encounter_id = $1 AND r.transition = 'pulang' ORDER BY r.created_at DESC, i.seq`, [enc])),
    q(`SELECT domain, payload, summary, assessed_at FROM dps.assessment WHERE encounter_id = $1 AND status = 'CURRENT'`, [enc]),
    q(`SELECT need, goal, intervention, frequency, responsible, equipment, education, followup FROM dps.care_item WHERE encounter_id = $1 AND status IN ('ACTIVE','COMPLETED','DRAFT') ORDER BY created_at`, [enc]),
    q(`SELECT topic, recipient, method, result, teach_back, given_at FROM dps.education WHERE encounter_id = $1 AND status = 'FINAL' ORDER BY given_at`, [enc]),
    q(`SELECT kind, target, scheduled_date, instruction, status FROM dps.followup WHERE encounter_id = $1 AND status <> 'CANCELLED' ORDER BY scheduled_date NULLS LAST`, [enc]),
    safe(q(`SELECT l.letter_number, l.control_date, c.name AS clinic FROM reg.control_letter l JOIN reg.clinic c ON c.code = l.clinic_code WHERE l.patient_id = $1 AND l.created_at >= $2 AND l.status <> 'cancelled' ORDER BY l.control_date`, [ctx.e.patient_id, ctx.admitted_at])),
    one(`SELECT disposition, note, refer_to, followup_date, decided_at FROM cws.discharge WHERE encounter_id = $1 AND revoked_at IS NULL`, [enc]),
  ]);
  const doc = n => /dokter|DPJP/i.test(n.profession || '') || n.profession === 'doctor' || n.profession === 'DOKTER';
  const dNotes = notes.filter(doc);
  const firstDoc = dNotes[0] || notes[0], lastDoc = dNotes.at(-1) || notes.at(-1);
  const vs = v => (v ? [v.sbp && `TD ${v.sbp}/${v.dbp} mmHg`, v.hr && `Nadi ${v.hr}x/m`, v.rr && `RR ${v.rr}x/m`, v.temp && `Suhu ${v.temp}°C`, v.spo2 && `SpO₂ ${v.spo2}%`, v.consciousness && `Kesadaran ${v.consciousness}`, v.ews_level && `EWS ${v.ews_level}`].filter(Boolean).join(', ') : '');
  const asm = Object.fromEntries(assess.map(a => [a.domain, a]));
  const EDU = Object.fromEntries(EDU_TOPICS);
  const S = {}, src = {};
  const put = (k, lines, sources) => { S[k] = lines.filter(Boolean).join('\n'); src[k] = sources.filter(Boolean); };
  put('B', [firstDoc?.s && `Keluhan/alasan masuk: ${firstDoc.s}`, firstDoc?.a && `Penilaian awal: ${firstDoc.a}`, dx.find(d => d.rank === 'primary') && `Indikasi rawat inap: ${dx.find(d => d.rank === 'primary').display}`],
    [firstDoc && { label: `CPPT ${firstDoc.nama || ''}`, at: firstDoc.signed_at || firstDoc.created_at }]);
  const icd10 = dx.filter(d => d.code_system !== 'ICD-9-CM');
  put('C', [icd10.find(d => d.rank === 'primary') && `Diagnosis utama: ${icd10.find(d => d.rank === 'primary').code} ${icd10.find(d => d.rank === 'primary').display}`,
    ...icd10.filter(d => d.rank !== 'primary').map(d => `Diagnosis sekunder${d.kind && d.kind !== 'working' ? ` (${d.kind})` : ''}: ${d.code} ${d.display}`)],
    [icd10.length && { label: 'Diagnosa episode (ICD-10)', at: icd10.at(-1).created_at }]);
  put('D', [vFirst && `TTV saat masuk: ${vs(vFirst)}`, firstDoc?.o && `Pemeriksaan fisik: ${firstDoc.o}`,
    ...results.slice(0, 12).map(r => `${r.name}: ${r.value_num ?? r.value_text ?? (r.report_text || '').slice(0, 160)} ${r.unit || ''}${r.flag && !['N', 'normal'].includes(r.flag) ? ` (${r.flag})` : ''}${r.critical ? ' — KRITIS' : ''}`.trim()),
    lastDoc && lastDoc !== firstDoc && lastDoc.a && `Perjalanan klinis: ${lastDoc.a}`],
    [vFirst && { label: 'TTV', at: vFirst.measured_at }, results.length && { label: `Hasil penunjang (${results.length})`, at: results[0].validated_at }, lastDoc && { label: 'CPPT terakhir', at: lastDoc.created_at }]);
  put('E', [...ops.map(o => `Operasi ${o.number}: ${o.name}${o.code ? ` (${o.code})` : ''}${o.ended_at ? ` — ${fmtD(o.ended_at)}` : ''}`), ...procs.map(p => `Tindakan: ${p.code} ${p.display}`),
    ...results.filter(r => ['RAD', 'EKG', 'ECHO', 'ENDO'].includes(r.category)).slice(0, 6).map(r => `Pemeriksaan ${r.name}: ${(r.report_text || r.value_text || '').slice(0, 200)}`)],
    [ops.length && { label: 'Laporan operasi (IBS)', at: ops.at(-1).ended_at }, procs.length && { label: 'Prosedur ICD-9-CM', at: procs.at(-1).created_at }]);
  const recMap = Object.fromEntries(recon.map(r => [r.name, r]));
  put('F', [given.length ? `Obat selama rawat inap: ${given.map(g => g.name).join(', ')}` : rxRi.length ? `Terapi selama rawat inap: ${rxRi.map(r => r.name).join(', ')}` : '',
    ...recon.filter(r => r.decision && r.decision !== 'lanjut').map(r => `Perubahan (${r.decision}): ${r.name}${r.classification ? ` — ${r.classification}` : ''}`),
    rxPulang.length ? 'Obat pulang:' : '', ...rxPulang.map(r => `• ${r.name} ${r.qty ?? ''} ${r.unit || ''} — ${r.signa || ''}${r.route ? ` (${r.route})` : ''}${recMap[r.name]?.decision ? ` [${recMap[r.name].decision}]` : ''}`.replace(/\s+/g, ' ').trim())],
    [given.length && { label: 'eMAR (pemberian obat)', at: given.at(-1).last_at }, rxPulang.length && { label: `Resep pulang ${rxPulang[0].number}`, at: rxPulang[0].created_at }, recon.length && { label: 'Rekonsiliasi pulang (Farmasi)', at: null }]);
  put('G', [vLast && `TTV terakhir (${fmtDT(vLast.measured_at)}): ${vs(vLast)}`, lastDoc?.o && `Kondisi umum: ${lastDoc.o}`, asm.fungsi?.summary && `Status fungsional: ${asm.fungsi.summary}`, asm.alat?.summary && `Alat/kebutuhan khusus: ${asm.alat.summary}`],
    [vLast && { label: 'TTV terakhir', at: vLast.measured_at }, lastDoc && { label: 'CPPT terakhir', at: lastDoc.created_at }, asm.fungsi && { label: 'Asesmen fungsional', at: asm.fungsi.assessed_at }]);
  put('H', [...care.map(c => `• ${c.need}: ${c.intervention}${c.frequency ? ` (${c.frequency})` : ''}`), asm.nutrisi?.summary && `Diet: ${asm.nutrisi.summary}`, lastDoc?.instruction && `Instruksi DPJP: ${lastDoc.instruction}`,
    'Segera kembali ke IGD bila: sesak napas, demam tinggi, nyeri hebat, perdarahan, penurunan kesadaran, atau keluhan memberat.'],
    [care.length && { label: 'Care plan rumah', at: null }, asm.nutrisi && { label: 'Asesmen nutrisi', at: asm.nutrisi.assessed_at }]);
  put('I', [...fus.map(f => `${f.kind}: ${f.target}${f.scheduled_date ? ` — ${fmtD(f.scheduled_date)}` : ''}${f.instruction ? ` · ${f.instruction}` : ''}`), ...letters.map(l => `Kontrol ${l.clinic} ${fmtD(l.control_date)} (SKDP ${l.letter_number})`),
    discharge?.refer_to && `Rujukan ke: ${discharge.refer_to}`],
    [fus.length && { label: 'Rencana tindak lanjut', at: null }, letters.length && { label: 'Surat kontrol (SKDP)', at: null }]);
  put('J', [...edu.map(x => `Edukasi ${EDU[x.topic] || x.topic} kepada ${x.recipient.toLowerCase()} (${x.method.toLowerCase()}${x.teach_back ? ', teach-back' : ''}): ${x.result === 'PAHAM' ? 'paham' : x.result === 'PERLU_ULANG' ? 'perlu edukasi ulang' : 'tidak mampu — caregiver pengganti'}`)],
    [edu.length && { label: 'Log edukasi', at: edu.at(-1).given_at }]);
  const header = { name: ctx.e.full_name, mrn: ctx.e.mrn, birth_date: dOnly(ctx.e.birth_date), sex: ctx.e.gender_code, encounter_number: ctx.e.encounter_number,
    admitted_at: ctx.admitted_at, discharged_at: ctx.discharged_at, wards: [...new Set(ctx.ri.map(l => l.ward))], dpjp: ctx.dpjp?.nama || null, payer: ctx.e.payer_name || ctx.e.payer_code,
    disposition: discharge?.disposition || null };
  return { sections: S, sources: src, header };
}

/* ---------- Aksi ---------- */
export async function act(user, encId, b, { can }) {
  const ctx = await episodeCtx(user, encId);
  const enc = encId, pid = ctx.e.patient_id;
  const a = b.action;
  const W = MENU.plan, needPlan = () => { if (!can(W, 'write')) throw new WlError('Anda tidak memiliki kewenangan menyusun discharge planning.', 403); };
  const needOpen = () => { if (!ctx.active && !['sum_save', 'sum_submit', 'sum_sign', 'sum_amend', 'deliver', 'fu_add', 'fu_update', 'fu_skdp', 'edu_add'].includes(a)) throw new WlError('Episode rawat inap sudah selesai; data perencanaan tidak dapat diubah.', 409); };
  needOpen();
  const cfg = await settings();
  switch (a) {
    case 'screen': {
      needPlan();
      const ruleRows = await rules();
      const auto = await autoFacts(ctx, cfg);
      const manual = {};
      for (const [k, v] of Object.entries(b.facts || {})) if (/^[a-z_]{2,30}$/.test(k) && v != null && v !== '') manual[k] = txt(v, 30);
      const facts = { ...manual, ...Object.fromEntries(Object.entries(auto.facts).filter(([k]) => !(k in manual) || k === 'age_group')) };
      const r = evaluateRules(facts, ruleRows);
      const sources = { ...Object.fromEntries(Object.keys(manual).map(k => [k, { label: `Input ${user.nama}`, at: new Date().toISOString() }])), ...auto.sources };
      const prev = await one(`SELECT id, complexity FROM dps.screening WHERE encounter_id = $1 AND status = 'FINAL' ORDER BY performed_at DESC LIMIT 1`, [enc]);
      const row = (await tx([[`INSERT INTO dps.screening (encounter_id, patient_id, facts, sources, age_group, complexity, triggers, ss_criteria, rule_versions, reason, performed_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [enc, pid, JSON.stringify(facts), JSON.stringify(sources), facts.age_group, r.complexity, JSON.stringify(r.triggers), r.ss_criteria,
        JSON.stringify(r.rule_versions), txt(b.reason, 500) || (prev ? 'Skrining ulang' : 'Skrining awal'), user.id]]]))[0][0];
      const qs = [[`INSERT INTO mpp.discharge_plan (encounter_id, complexity, dp_status, updated_by) VALUES ($1,$2,'SCREENING',$3)
          ON CONFLICT (encounter_id) DO UPDATE SET complexity = EXCLUDED.complexity, dp_status = CASE WHEN mpp.discharge_plan.dp_status IS NULL OR mpp.discharge_plan.dp_status = 'REASSESS' THEN 'SCREENING' ELSE mpp.discharge_plan.dp_status END, updated_at = now()`, [enc, r.complexity, user.id]],
        logQ(user.id, enc, 'screening', row.id, prev ? 'RESCREEN' : 'SCREEN', prev ? { complexity: prev.complexity } : null, { complexity: r.complexity, triggers: r.triggers.map(t => `${t.code}@v${t.version}`), ss: r.ss_criteria }),
        evQ(user.id, enc, pid, 'dps_screening', row.id, 'CREATE', { complexity: r.complexity })];
      // SATUSEHAT Observation OC000055 (survey) — satu per nilai kriteria resmi
      for (const c of r.ss_criteria) qs.push(outboxQ('Observation', 'dps_screening', row.id, `dps:obs:${row.id}:${c}`, {
        resourceType: 'Observation', status: 'final', category: [{ coding: [{ system: 'http://terminology.hl7.org/CodeSystem/observation-category', code: 'survey', display: 'Survey' }] }],
        code: { coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/clinical-term', code: 'OC000055', display: 'Kriteria Pasien yang dilakukan Rencana Pemulangan' }] },
        subject: { reference: 'Patient/{ihs}' }, encounter: { reference: `Encounter/{${enc}}` }, effectiveDateTime: new Date().toISOString(),
        valueCodeableConcept: { coding: [{ system: SS_CRITERIA[c][0], code: c, display: SS_CRITERIA[c][1] }] } }));
      // Kasus kompleks → beri tahu MPP yang menangani (MPP mengoordinasikan, bukan menggantikan DPJP — BR-014)
      if (r.complexity === 'COMPLEX') {
        const c = await one(`SELECT assigned_mpp_id FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')`, [enc]);
        if (c?.assigned_mpp_id) qs.push(notifyQ(c.assigned_mpp_id, 'Discharge planning kompleks', `${ctx.e.full_name} (${ctx.e.encounter_number}): ${r.triggers.filter(t => t.complexity === 'COMPLEX').map(t => t.name).join('; ')}`));
      }
      await tx(qs);
      return { ok: true, id: row.id, ...r };
    }
    case 'screen_error': {
      needPlan();
      const reason = txt(b.reason, 300); if (reason.length < 5) throw new WlError('Alasan koreksi wajib diisi.', 400, { field: 'reason' });
      const s = await one(`SELECT id FROM dps.screening WHERE id = $1 AND encounter_id = $2 AND status = 'FINAL'`, [b.id, enc]); if (!s) throw new WlError('Skrining tidak ditemukan.', 404);
      await tx([[`UPDATE dps.screening SET status = 'ERROR', error_reason = $2 WHERE id = $1`, [s.id, reason]], logQ(user.id, enc, 'screening', s.id, 'ENTERED_IN_ERROR', null, null, reason)]);
      return { ok: true };
    }
    case 'assess': {
      needPlan();
      const dom = DPS_DOMAINS.find(d => d[0] === b.domain); if (!dom) throw new WlError('Domain asesmen tidak dikenal.');
      const payload = {};
      for (const [k, v] of Object.entries(b.payload || {})) if (/^[a-z_]{2,30}$/.test(k)) payload[k] = Array.isArray(v) ? v.map(x => txt(x, 60)).slice(0, 20) : txt(v, 600);
      const summary = txt(b.summary, 600);
      if (!summary && !Object.values(payload).some(v => (Array.isArray(v) ? v.length : v))) throw new WlError('Isi minimal satu temuan asesmen.');
      const cur = await one(`SELECT id, version, payload FROM dps.assessment WHERE encounter_id = $1 AND domain = $2 AND status = 'CURRENT'`, [enc, dom[0]]);
      const qs = [];
      if (cur) qs.push([`UPDATE dps.assessment SET status = 'SUPERSEDED' WHERE id = $1`, [cur.id]]);
      qs.push([`INSERT INTO dps.assessment (encounter_id, domain, payload, summary, version, assessed_by) VALUES ($1,$2,$3,$4,$5,$6)`, [enc, dom[0], JSON.stringify(payload), summary, (cur?.version || 0) + 1, user.id]]);
      qs.push(logQ(user.id, enc, 'assessment', dom[0], cur ? 'UPDATE' : 'CREATE', cur?.payload || null, payload));
      qs.push([`UPDATE mpp.discharge_plan SET dp_status = 'ASSESSMENT', updated_at = now() WHERE encounter_id = $1 AND dp_status IN ('SCREENING')`, [enc]]);
      await tx(qs);
      return { ok: true };
    }
    case 'care_add': case 'care_update': {
      needPlan();
      if (a === 'care_update' && b.status && !b.need) {
        const c = await one(`SELECT id, status FROM dps.care_item WHERE id = $1 AND encounter_id = $2`, [b.id, enc]); if (!c) throw new WlError('Item care plan tidak ditemukan.', 404);
        const st = ['DRAFT', 'ACTIVE', 'ON_HOLD', 'COMPLETED', 'CANCELLED'].includes(b.status) ? b.status : c.status;
        await tx([[`UPDATE dps.care_item SET status = $2, updated_by = $3, updated_at = now() WHERE id = $1`, [c.id, st, user.id]], logQ(user.id, enc, 'care_item', c.id, 'STATUS', { status: c.status }, { status: st })]);
        return { ok: true };
      }
      const v = { need: txt(b.need, 300), goal: txt(b.goal, 300), intervention: txt(b.intervention, 600), frequency: txt(b.frequency, 120), responsible: ['PASIEN', 'CAREGIVER', 'NAKES', 'HOMECARE', 'FKTP'].includes(b.responsible) ? b.responsible : 'CAREGIVER',
        equipment: txt(b.equipment, 300), education: txt(b.education, 300), followup: txt(b.followup, 300) };
      if (!v.need || !v.goal || !v.intervention) throw new WlError('Care plan wajib memuat kebutuhan/masalah, tujuan, dan intervensi (BR-010).', 400, { field: !v.need ? 'need' : !v.goal ? 'goal' : 'intervention' });
      if (a === 'care_add') {
        const r = (await tx([[`INSERT INTO dps.care_item (encounter_id, need, goal, intervention, frequency, responsible, equipment, education, followup, source, created_by, updated_by)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$11) RETURNING id`, [enc, v.need, v.goal, v.intervention, v.frequency, v.responsible, v.equipment, v.education, v.followup, txt(b.source, 40) || 'MANUAL', user.id]]]))[0][0];
        await tx([logQ(user.id, enc, 'care_item', r.id, 'CREATE', null, v), [`UPDATE mpp.discharge_plan SET dp_status = 'ACTIVE', updated_at = now() WHERE encounter_id = $1 AND dp_status IN ('SCREENING','ASSESSMENT')`, [enc]]]);
        return { ok: true, id: r.id };
      }
      const c = await one(`SELECT * FROM dps.care_item WHERE id = $1 AND encounter_id = $2`, [b.id, enc]); if (!c) throw new WlError('Item care plan tidak ditemukan.', 404);
      await tx([[`UPDATE dps.care_item SET need = $2, goal = $3, intervention = $4, frequency = $5, responsible = $6, equipment = $7, education = $8, followup = $9, updated_by = $10, updated_at = now() WHERE id = $1`,
        [c.id, v.need, v.goal, v.intervention, v.frequency, v.responsible, v.equipment, v.education, v.followup, user.id]], logQ(user.id, enc, 'care_item', c.id, 'UPDATE', { need: c.need, goal: c.goal, intervention: c.intervention }, v)]);
      return { ok: true };
    }
    case 'edd': {
      needPlan();
      const edd = /^\d{4}-\d{2}-\d{2}$/.test(b.edd || '') ? b.edd : null; if (!edd) throw new WlError('Isi estimasi tanggal pulang (EDD).', 400, { field: 'edd' });
      const cur = await one(`SELECT edd, edd_history FROM mpp.discharge_plan WHERE encounter_id = $1`, [enc]);
      const old = cur?.edd ? dOnly(cur.edd) : null;
      if (old === edd) return { ok: true };
      if (old && txt(b.reason, 300).length < 3) throw new WlError('Tuliskan alasan perubahan EDD.', 400, { field: 'reason' });
      const hist = [...(cur?.edd_history || []), { edd, at: new Date().toISOString(), by: user.id, reason: txt(b.reason, 300) || 'EDD awal' }].slice(-30);
      const c = await one(`SELECT case_id FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')`, [enc]);
      await tx([[`INSERT INTO mpp.discharge_plan (encounter_id, case_id, edd, edd_history, updated_by) VALUES ($1,$2,$3,$4,$5)
          ON CONFLICT (encounter_id) DO UPDATE SET edd = EXCLUDED.edd, edd_history = EXCLUDED.edd_history, case_id = COALESCE(mpp.discharge_plan.case_id, EXCLUDED.case_id), updated_by = EXCLUDED.updated_by, updated_at = now()`,
        [enc, c?.case_id || null, edd, JSON.stringify(hist), user.id]], logQ(user.id, enc, 'plan', enc, 'EDD', { edd: old }, { edd }, txt(b.reason, 300) || null)]);
      return { ok: true };
    }
    case 'barrier_add': {
      needPlan();
      const cat = await one(`SELECT code, label FROM mpp.barrier_category WHERE code = $1 AND is_active`, [txt(b.category, 30)]); if (!cat) throw new WlError('Pilih kategori hambatan.', 400, { field: 'category' });
      const desc = txt(b.description, 1000); if (desc.length < 3) throw new WlError('Uraikan hambatan.', 400, { field: 'description' });
      const sev = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'].includes(b.severity) ? b.severity : 'SEDANG';
      const due = /^\d{4}-\d{2}-\d{2}/.test(b.due_at || '') ? new Date(`${String(b.due_at).slice(0, 10)}T15:00:00+07:00`).toISOString() : null;
      const c = await one(`SELECT case_id, assigned_mpp_id FROM mpp.case WHERE encounter_id = $1 AND status NOT IN ('CLOSED','REJECTED')`, [enc]);
      const r = (await tx([[`INSERT INTO mpp.barrier (case_id, encounter_id, category, description, severity, due_at, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING barrier_id`,
        [c?.case_id || null, enc, cat.code, desc, sev, due, user.id]]]))[0][0];
      await tx([logQ(user.id, enc, 'barrier', r.barrier_id, 'CREATE', null, { category: cat.code, severity: sev }),
        [`INSERT INTO mpp.audit_log (actor_id, action, entity, entity_id, encounter_id, after) VALUES ($1,'BARRIER_ADD','barrier',$2,$3,$4)`, [user.id, r.barrier_id, enc, JSON.stringify({ category: cat.code, severity: sev, source: 'EHR Pemulangan' })]],
        ...(c?.assigned_mpp_id && c.assigned_mpp_id !== user.id ? [notifyQ(c.assigned_mpp_id, 'Hambatan pulang baru', `${ctx.e.full_name}: ${cat.label} — ${desc.slice(0, 200)}`)] : [])].filter(Boolean)).catch(async () => {
        await tx([logQ(user.id, enc, 'barrier', r.barrier_id, 'CREATE', null, { category: cat.code, severity: sev })]);
      });
      return { ok: true, id: r.barrier_id };
    }
    case 'barrier_update': {
      needPlan();
      const cur = await one(`SELECT * FROM mpp.barrier WHERE barrier_id = $1 AND encounter_id = $2`, [b.id, enc]); if (!cur) throw new WlError('Hambatan tidak ditemukan.', 404);
      const st = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CANCELLED'].includes(b.status) ? b.status : cur.status;
      const res = txt(b.resolution, 1000);
      if (['RESOLVED', 'CANCELLED'].includes(st) && !res) throw new WlError('Tuliskan hasil penyelesaian / alasan pembatalan.', 400, { field: 'resolution' });
      await tx([[`UPDATE mpp.barrier SET status = $2::text, resolution = COALESCE(NULLIF($3::text,''), resolution), resolved_by = CASE WHEN $2::text IN ('RESOLVED','CANCELLED') THEN $4::int ELSE NULL END,
          resolved_at = CASE WHEN $2::text IN ('RESOLVED','CANCELLED') THEN now() ELSE NULL END, updated_at = now() WHERE barrier_id = $1`, [cur.barrier_id, st, res, user.id]],
        logQ(user.id, enc, 'barrier', cur.barrier_id, 'STATUS', { status: cur.status }, { status: st }, res || null)]);
      return { ok: true };
    }
    case 'edu_add': {
      needPlan();
      const topic = EDU_TOPICS.find(t => t[0] === b.topic)?.[0]; if (!topic) throw new WlError('Pilih materi edukasi.', 400, { field: 'topic' });
      const recipient = ['PASIEN', 'KELUARGA', 'CAREGIVER', 'WALI'].includes(b.recipient) ? b.recipient : null; if (!recipient) throw new WlError('Pilih penerima edukasi.', 400, { field: 'recipient' });
      const method = ['LISAN', 'DEMONSTRASI', 'LEAFLET', 'VIDEO'].includes(b.method) ? b.method : 'LISAN';
      const result = ['PAHAM', 'PERLU_ULANG', 'TIDAK_MAMPU'].includes(b.result) ? b.result : null; if (!result) throw new WlError('Catat hasil pemahaman (BR-011).', 400, { field: 'result' });
      const mitigation = txt(b.mitigation, 600);
      if (result === 'TIDAK_MAMPU' && mitigation.length < 5) throw new WlError('Pasien/keluarga tidak mampu: catat caregiver pengganti & rencana mitigasi.', 400, { field: 'mitigation' });
      const r = (await tx([[`INSERT INTO dps.education (encounter_id, topic, detail, recipient, method, result, teach_back, mitigation, educator_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [enc, topic, txt(b.detail, 600), recipient, method, result, !!b.teach_back, mitigation, user.id]]]))[0][0];
      await tx([logQ(user.id, enc, 'education', r.id, 'CREATE', null, { topic, recipient, method, result, teach_back: !!b.teach_back }), evQ(user.id, enc, pid, 'dps_education', r.id, 'CREATE', { topic, result }),
        // Edukasi → SATUSEHAT Procedure (pemetaan edukasi playbook; kode final divalidasi integrator)
        outboxQ('Procedure', 'dps_education', r.id, `dps:edu:${r.id}`, { resourceType: 'Procedure', status: 'completed', category: { coding: [{ system: 'http://snomed.info/sct', code: '409073007', display: 'Education' }] },
          code: { text: EDU_TOPICS.find(t => t[0] === topic)[1] }, subject: { reference: 'Patient/{ihs}' }, encounter: { reference: `Encounter/{${enc}}` }, performedDateTime: new Date().toISOString() })]);
      return { ok: true, id: r.id };
    }
    case 'edu_error': {
      needPlan();
      const reason = txt(b.reason, 300); if (reason.length < 5) throw new WlError('Alasan koreksi wajib diisi.', 400);
      const x = await one(`SELECT id FROM dps.education WHERE id = $1 AND encounter_id = $2 AND status = 'FINAL'`, [b.id, enc]); if (!x) throw new WlError('Data edukasi tidak ditemukan.', 404);
      await tx([[`UPDATE dps.education SET status = 'ERROR', error_reason = $2 WHERE id = $1`, [x.id, reason]], logQ(user.id, enc, 'education', x.id, 'ENTERED_IN_ERROR', null, null, reason)]);
      return { ok: true };
    }
    case 'ready_assess': {
      needPlan();
      const ws = await workspace(user, enc, { can });
      const manual = {};
      for (const [k] of READY_DOMAINS) { const v = b.domains?.[k]; if (['OK', 'PENDING', 'NA'].includes(v)) manual[k] = v; }
      const r = computeReadiness(ws.auto_ready, manual, cfg.readiness_required || []);
      const row = (await tx([[`INSERT INTO dps.readiness (encounter_id, domains, result, open_barriers, note, assessed_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [enc, JSON.stringify(r.domains), r.result, ws.auto_ready.open_barriers, txt(b.note, 1000), user.id]]]))[0][0];
      const qs = [logQ(user.id, enc, 'readiness', row.id, 'ASSESS', null, { result: r.result, pending: r.pending }),
        [`INSERT INTO mpp.discharge_plan (encounter_id, ready_for_dpjp, dp_status, updated_by) VALUES ($1,$2,$3,$4)
          ON CONFLICT (encounter_id) DO UPDATE SET ready_for_dpjp = EXCLUDED.ready_for_dpjp, dp_status = EXCLUDED.dp_status, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [enc, r.result === 'READY_FOR_DPJP_REVIEW', r.result, user.id]]];
      if (r.result === 'READY_FOR_DPJP_REVIEW' && ctx.dpjp?.user_id && ctx.dpjp.user_id !== user.id) qs.push(notifyQ(ctx.dpjp.user_id, 'Pasien siap review pulang', `${ctx.e.full_name} (${ctx.e.encounter_number}) — kesiapan pulang lengkap, menunggu keputusan DPJP.`));
      await tx(qs);
      return { ok: true, ...r };
    }
    case 'ready_decide': {
      if (!canSign(user, ctx) || !(isDoctor(user) || user.group_is_system)) throw new WlError('Keputusan klinis pemulangan ditetapkan DPJP (BR-013).', 403);
      const r = await one(`SELECT * FROM dps.readiness WHERE encounter_id = $1 ORDER BY assessed_at DESC LIMIT 1`, [enc]); if (!r) throw new WlError('Nilai kesiapan pulang terlebih dahulu.', 409);
      const dec = ['APPROVED', 'DEFERRED', 'SPECIAL'].includes(b.decision) ? b.decision : null; if (!dec) throw new WlError('Pilih keputusan.');
      const note = txt(b.note, 1000);
      if (dec !== 'APPROVED' && note.length < 5) throw new WlError('Tuliskan alasan penundaan / jalur khusus.', 400, { field: 'note' });
      const qs = [[`UPDATE dps.readiness SET decision = $2, decision_note = $3, decision_by = $4, decision_at = now() WHERE id = $1`, [r.id, dec, note, user.id]],
        [`UPDATE mpp.discharge_plan SET dp_status = $2, updated_at = now() WHERE encounter_id = $1`, [enc, dec === 'APPROVED' ? 'APPROVED_BY_DPJP' : dec === 'DEFERRED' ? 'DEFERRED' : 'SPECIAL_PATHWAY']],
        logQ(user.id, enc, 'readiness', r.id, `DECIDE_${dec}`, { result: r.result }, { decision: dec }, note || null), evQ(user.id, enc, pid, 'dps_readiness', r.id, `DECIDE_${dec}`, null)];
      // Rencana pemulangan final → SATUSEHAT CarePlan (SNOMED 736372004 Discharge care plan)
      if (dec === 'APPROVED') {
        const care = await q(`SELECT need, intervention, frequency FROM dps.care_item WHERE encounter_id = $1 AND status IN ('ACTIVE','COMPLETED') ORDER BY created_at`, [enc]);
        const n = (await one(`SELECT count(*)::int AS n FROM dps.readiness WHERE encounter_id = $1 AND decision = 'APPROVED'`, [enc])).n + 1;
        qs.push(outboxQ('CarePlan', 'dps_careplan', enc, `dps:careplan:${enc}:${n}`, { resourceType: 'CarePlan', status: 'active', intent: 'plan', title: 'Rencana Pemulangan',
          category: [{ coding: [{ system: 'http://snomed.info/sct', code: '736372004', display: 'Discharge care plan' }] }],
          description: care.map(c => `${c.need}: ${c.intervention}${c.frequency ? ` (${c.frequency})` : ''}`).join('; ').slice(0, 2000) || 'Perawatan standar di rumah',
          subject: { reference: 'Patient/{ihs}' }, encounter: { reference: `Encounter/{${enc}}` }, created: new Date().toISOString(), author: { reference: 'Practitioner/{dpjp}' } }));
      }
      await tx(qs);
      return { ok: true };
    }
    case 'compose': { if (!can(MENU.summary, 'read') && !can(MENU.summary, 'write')) throw new WlError('Tidak memiliki hak menyusun resume pulang.', 403); return compose(user, enc); }
    case 'sum_save': case 'sum_submit': {
      if (!can(MENU.summary, 'write')) throw new WlError('Anda tidak memiliki kewenangan menyusun resume pulang.', 403);
      const s = await ensureSummary(user, ctx);
      const v = await one(`SELECT * FROM dps.summary_version WHERE summary_id = $1 AND version_no = $2`, [s.id, s.current_version]);
      if (['FINAL', 'SUPERSEDED'].includes(v.status)) throw new WlError('Resume final tidak dapat diubah langsung. Buat addendum/koreksi (BR-017).', 409, { code: 'DPS-FINAL' });
      const sections = {};
      for (const [k] of SECTIONS) if (b.sections?.[k] != null) sections[k] = txt(b.sections[k], 6000);
      const merged = { ...v.sections, ...sections };
      const sources = b.sources && typeof b.sources === 'object' ? b.sources : v.sources;
      const header = b.header && typeof b.header === 'object' ? b.header : v.header;
      const pathway = ['REGULER', 'APS', 'RUJUK', 'MENINGGAL', 'MELARIKAN_DIRI', 'LAIN'].includes(b.pathway) ? b.pathway : s.pathway;
      if (a === 'sum_submit') { const miss = missingSections(merged, pathway); if (miss.length) throw new WlError(`Lengkapi komponen AKP 5.1: ${miss.join(', ')}.`, 400, { code: 'DPS-AKP51', missing: miss }); }
      await tx([[`UPDATE dps.summary_version SET sections = $2, sources = $3, header = $4, edited_by = $5, edited_at = now(), status = $6::text, submitted_by = CASE WHEN $6::text = 'PENDING' THEN $5::int ELSE submitted_by END,
          submitted_at = CASE WHEN $6::text = 'PENDING' THEN now() ELSE submitted_at END WHERE id = $1`, [v.id, JSON.stringify(merged), JSON.stringify(sources || {}), JSON.stringify(header || {}), user.id, a === 'sum_submit' ? 'PENDING' : 'DRAFT']],
        [`UPDATE dps.summary SET status = CASE WHEN status IN ('FINAL','AMENDED') THEN status ELSE $2::text END, pathway = $3, updated_at = now() WHERE id = $1`, [s.id, a === 'sum_submit' ? 'PENDING' : 'DRAFT', pathway]],
        logQ(user.id, enc, 'summary', v.id, a === 'sum_submit' ? 'SUBMIT' : 'SAVE', null, { version: v.version_no, sections: Object.keys(sections) })]);
      if (a === 'sum_submit' && ctx.dpjp?.user_id && ctx.dpjp.user_id !== user.id) await tx([notifyQ(ctx.dpjp.user_id, 'Resume pulang menunggu pengesahan', `${ctx.e.full_name} (${ctx.e.encounter_number}) — resume pulang v${v.version_no} siap ditinjau & ditandatangani.`)]);
      return { ok: true, version: v.version_no };
    }
    case 'sum_sign': {
      if (!can(MENU.summary, 'write') || !canSign(user, ctx)) throw new WlError('Resume pulang disahkan oleh DPJP utama (BR-016).', 403, { code: 'DPS-SIGN' });
      if (!b.confirm) throw new WlError('Centang pernyataan verifikasi DPJP sebelum menandatangani.', 400, { field: 'confirm' });
      const s = await one(`SELECT * FROM dps.summary WHERE encounter_id = $1`, [enc]); if (!s) throw new WlError('Resume belum disusun.', 409);
      const v = await one(`SELECT * FROM dps.summary_version WHERE summary_id = $1 AND version_no = $2`, [s.id, s.current_version]);
      if (v.status === 'FINAL') throw new WlError('Versi ini sudah ditandatangani.', 409);
      const miss = missingSections(v.sections, s.pathway);
      if (miss.length) throw new WlError(`Resume belum memenuhi 6 komponen AKP 5.1: ${miss.join(', ')}.`, 400, { code: 'DPS-AKP51', missing: miss });
      const signedAt = new Date().toISOString();
      const hash = createHash('sha256').update(JSON.stringify([enc, v.version_no, v.sections, v.header, user.id, signedAt])).digest('hex');
      const sec = v.sections;
      const note = (await tx([[`INSERT INTO cws.clinical_note (encounter_id, patient_id, note_type, profession, s, o, a, p, instruction, status, author_id, signed_at, dpjp_verified_by, dpjp_verified_at, extra)
        VALUES ($1,$2,'RESUME','Dokter',$3,$4,$5,$6,$7,'signed',$8,now(),$8,now(),$9) RETURNING id`,
        [enc, pid, sec.B || '', [sec.D, sec.E].filter(Boolean).join('\n\n'), sec.C || '', [sec.F, sec.I].filter(Boolean).join('\n\n'), [sec.G, sec.H].filter(Boolean).join('\n\n'), user.id,
          JSON.stringify({ dps_summary_version_id: v.id, version: v.version_no, sign_hash: hash })]]]).catch(() => [[null]]))[0][0];
      const prevFinal = await one(`SELECT id, version_no, resume_note_id FROM dps.summary_version WHERE summary_id = $1 AND status = 'FINAL'`, [s.id]);
      const qs = [];
      if (prevFinal) {
        qs.push([`UPDATE dps.summary_version SET status = 'SUPERSEDED' WHERE id = $1`, [prevFinal.id]]);
        if (prevFinal.resume_note_id) qs.push([`UPDATE cws.clinical_note SET status = 'amended', amend_reason = $2 WHERE id = $1 AND status = 'signed'`, [prevFinal.resume_note_id, `Digantikan addendum resume v${v.version_no}`]]);
      }
      qs.push([`UPDATE dps.summary_version SET status = 'FINAL', signed_by = $2, signed_at = $3, sign_hash = $4, resume_note_id = $5 WHERE id = $1`, [v.id, user.id, signedAt, hash, note?.id || null]],
        [`UPDATE dps.summary SET status = $2, updated_at = now() WHERE id = $1`, [s.id, prevFinal ? 'AMENDED' : 'FINAL']],
        logQ(user.id, enc, 'summary', v.id, prevFinal ? 'SIGN_ADDENDUM' : 'SIGN', null, { version: v.version_no, hash }),
        evQ(user.id, enc, pid, 'dps_summary', v.id, 'SIGN', { version: v.version_no }),
        // SATUSEHAT Composition — Resume Medis (LOINC 34105-7, kategori LP173421-1)
        outboxQ('Composition', 'dps_summary', v.id, `dps:composition:${v.id}`, { resourceType: 'Composition', status: 'final',
          type: { coding: [{ system: 'http://loinc.org', code: '34105-7', display: 'Hospital Discharge summary' }] },
          category: [{ coding: [{ system: 'http://loinc.org', code: 'LP173421-1', display: 'Report' }] }],
          subject: { reference: 'Patient/{ihs}' }, encounter: { reference: `Encounter/{${enc}}` }, date: signedAt, author: [{ reference: 'Practitioner/{dpjp}' }],
          title: 'Resume Medis Pasien Pulang', section: SECTIONS.filter(([k]) => sec[k]).map(([k, l]) => ({ title: l, text: { status: 'generated', div: `<div xmlns="http://www.w3.org/1999/xhtml">${String(sec[k]).replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</div>` } })) },
          prevFinal ? 'PUT' : 'POST'));
      await tx(qs);
      await audit(user.id, 'SIGN_DISCHARGE_SUMMARY', { patientId: pid, encounterId: enc, resource: 'dps_summary', detail: { version: v.version_no } }).catch(() => {});
      return { ok: true, hash, version: v.version_no };
    }
    case 'sum_amend': {
      if (!can(MENU.summary, 'write')) throw new WlError('Anda tidak memiliki kewenangan mengoreksi resume pulang.', 403);
      const reason = txt(b.reason, 600); if (reason.length < 10) throw new WlError('Alasan addendum/koreksi wajib (min. 10 karakter).', 400, { field: 'reason' });
      const s = await one(`SELECT * FROM dps.summary WHERE encounter_id = $1`, [enc]); if (!s) throw new WlError('Resume belum ada.', 404);
      const v = await one(`SELECT * FROM dps.summary_version WHERE summary_id = $1 AND version_no = $2`, [s.id, s.current_version]);
      if (v.status !== 'FINAL') throw new WlError('Addendum hanya untuk resume yang sudah final; versi saat ini masih dapat diedit.', 409);
      const n = v.version_no + 1;
      await tx([[`INSERT INTO dps.summary_version (summary_id, version_no, sections, sources, header, status, amendment_reason, edited_by) VALUES ($1,$2,$3,$4,$5,'DRAFT',$6,$7)`,
        [s.id, n, JSON.stringify(v.sections), JSON.stringify(v.sources), JSON.stringify(v.header), reason, user.id]],
        [`UPDATE dps.summary SET current_version = $2, updated_at = now() WHERE id = $1`, [s.id, n]], logQ(user.id, enc, 'summary', s.id, 'AMEND_START', { version: v.version_no }, { version: n }, reason)]);
      return { ok: true, version: n };
    }
    case 'deliver': {
      needPlanOrSummary(can);
      const v = await one(`SELECT v.id, v.status FROM dps.summary_version v JOIN dps.summary s ON s.id = v.summary_id WHERE s.encounter_id = $1 AND v.id = $2`, [enc, b.version_id]);
      if (!v || v.status !== 'FINAL') throw new WlError('Hanya resume final yang dapat diserahkan.', 409);
      const recipient = ['PASIEN', 'KELUARGA', 'WALI', 'FASKES_RUJUKAN', 'PETUGAS_RM'].includes(b.recipient) ? b.recipient : null; if (!recipient) throw new WlError('Pilih penerima dokumen.', 400, { field: 'recipient' });
      const docs = (Array.isArray(b.documents) ? b.documents : []).map(x => txt(x, 60)).filter(Boolean).slice(0, 10);
      const r = (await tx([[`INSERT INTO dps.delivery (version_id, recipient, relation, method, documents, note, delivered_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [v.id, recipient, txt(b.relation, 60), ['CETAK', 'PHR', 'EMAIL', 'SATUSEHAT'].includes(b.method) ? b.method : 'CETAK', docs.length ? docs : ['Resume pulang'], txt(b.note, 400), user.id]]]))[0][0];
      await tx([logQ(user.id, enc, 'delivery', r.id, 'DELIVER', null, { recipient, documents: docs }), evQ(user.id, enc, pid, 'dps_summary', v.id, 'DELIVER', { recipient })]);
      await audit(user.id, 'DELIVER_DISCHARGE_SUMMARY', { patientId: pid, encounterId: enc, resource: 'dps_summary', detail: { recipient } }).catch(() => {});
      return { ok: true };
    }
    case 'fu_add': {
      needPlanOrSummary(can);
      const kind = ['KONTROL', 'RUJUKAN', 'REHAB', 'HOMECARE', 'PERIKSA', 'LAIN'].includes(b.kind) ? b.kind : null; if (!kind) throw new WlError('Pilih jenis tindak lanjut.', 400, { field: 'kind' });
      const target = txt(b.target, 200); if (target.length < 2) throw new WlError('Isi tujuan (poli/fasilitas/layanan).', 400, { field: 'target' });
      const date = /^\d{4}-\d{2}-\d{2}$/.test(b.scheduled_date || '') ? b.scheduled_date : null;
      const r = (await tx([[`INSERT INTO dps.followup (encounter_id, kind, target, scheduled_date, instruction, status, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
        [enc, kind, target, date, txt(b.instruction, 600), date ? 'SCHEDULED' : 'PLANNED', user.id]]]))[0][0];
      await tx([logQ(user.id, enc, 'followup', r.id, 'CREATE', null, { kind, target, date }),
        outboxQ('ServiceRequest', 'dps_followup', r.id, `dps:fu:${r.id}`, { resourceType: 'ServiceRequest', status: 'active', intent: 'order', code: { text: `${kind} — ${target}` },
          subject: { reference: 'Patient/{ihs}' }, encounter: { reference: `Encounter/{${enc}}` }, occurrenceDateTime: date || undefined, note: [{ text: txt(b.instruction, 600) }] })]);
      return { ok: true, id: r.id };
    }
    case 'fu_update': {
      needPlanOrSummary(can);
      const f = await one(`SELECT id, status FROM dps.followup WHERE id = $1 AND encounter_id = $2`, [b.id, enc]); if (!f) throw new WlError('Tindak lanjut tidak ditemukan.', 404);
      const st = ['PLANNED', 'SCHEDULED', 'DONE', 'NO_SHOW', 'CANCELLED'].includes(b.status) ? b.status : f.status;
      await tx([[`UPDATE dps.followup SET status = $2, updated_at = now() WHERE id = $1`, [f.id, st]], logQ(user.id, enc, 'followup', f.id, 'STATUS', { status: f.status }, { status: st })]);
      return { ok: true };
    }
    case 'fu_skdp': {
      // Kontrol → terbitkan SKDP lewat layanan yang sama dengan menu SOAP (reg.control_letter), lalu tautkan
      needPlanOrSummary(can);
      const f = await one(`SELECT * FROM dps.followup WHERE id = $1 AND encounter_id = $2`, [b.id, enc]); if (!f || f.kind !== 'KONTROL') throw new WlError('Hanya tindak lanjut kontrol yang dapat dibuatkan SKDP.', 409);
      if (f.letter_id) throw new WlError('SKDP sudah diterbitkan untuk rencana ini.', 409);
      if (!f.scheduled_date) throw new WlError('Isi tanggal kontrol terlebih dahulu.', 400);
      const r = await scheduleControl(user, enc, { control_date: dOnly(f.scheduled_date), reason: f.instruction || f.target, kind: 'kontrol', clinic_code: b.clinic_code || undefined });
      await tx([[`UPDATE dps.followup SET letter_id = $2, status = 'SCHEDULED', updated_at = now() WHERE id = $1`, [f.id, r.letter_id]], logQ(user.id, enc, 'followup', f.id, 'SKDP', null, { letter: r.letter_number })]);
      return { ok: true, letter_number: r.letter_number };
    }
    default: throw new WlError('Aksi tidak dikenal.', 400);
  }
}
function needPlanOrSummary(can) { if (!can(MENU.plan, 'write') && !can(MENU.summary, 'write')) throw new WlError('Anda tidak memiliki kewenangan untuk aksi ini.', 403); }
export function missingSections(sec, pathway) {
  return REQUIRED_SECTIONS.filter(k => !(k === 'I' && ['MENINGGAL'].includes(pathway)) && String(sec?.[k] || '').trim().length < 3).map(k => SECTIONS.find(s => s[0] === k)[1]);
}
async function ensureSummary(user, ctx) {
  let s = await one(`SELECT * FROM dps.summary WHERE encounter_id = $1`, [ctx.e.encounter_id]);
  if (s) return s;
  const d = await one(`SELECT disposition FROM cws.discharge WHERE encounter_id = $1 AND revoked_at IS NULL`, [ctx.e.encounter_id]);
  const pathway = { aps: 'APS', dirujuk: 'RUJUK', pindah_rs: 'RUJUK', meninggal: 'MENINGGAL', melarikan_diri: 'MELARIKAN_DIRI' }[d?.disposition] || 'REGULER';
  s = (await tx([[`INSERT INTO dps.summary (encounter_id, patient_id, pathway, created_by) VALUES ($1,$2,$3,$4) ON CONFLICT (encounter_id) DO NOTHING RETURNING *`, [ctx.e.encounter_id, ctx.e.patient_id, pathway, user.id]]]))[0][0]
    || await one(`SELECT * FROM dps.summary WHERE encounter_id = $1`, [ctx.e.encounter_id]);
  await tx([[`INSERT INTO dps.summary_version (summary_id, version_no, edited_by) VALUES ($1, 1, $2) ON CONFLICT (summary_id, version_no) DO NOTHING`, [s.id, user.id]],
    logQ(user.id, ctx.e.encounter_id, 'summary', s.id, 'CREATE', null, { pathway })]);
  return s;
}

/* Data cetak resume (versi final/terakhir) */
export async function printable(user, encId, versionNo) {
  const ctx = await episodeCtx(user, encId);
  const s = await summaryOf(encId); if (!s) throw new WlError('Resume belum disusun.', 404);
  const v = versionNo ? s.versions.find(x => x.version_no === Number(versionNo)) : s.versions.find(x => x.status === 'FINAL') || s.versions[0];
  if (!v) throw new WlError('Versi tidak ditemukan.', 404);
  await tx([logQ(user.id, encId, 'summary', v.id, 'PRINT', null, { version: v.version_no })]);
  await audit(user.id, 'PRINT_DISCHARGE_SUMMARY', { patientId: ctx.e.patient_id, encounterId: encId, resource: 'dps_summary', detail: { version: v.version_no } }).catch(() => {});
  return { summary: s, version: v, ctx: { dpjp: ctx.dpjp?.nama, number: ctx.e.encounter_number } };
}

/* ---------- Dashboard & indikator mutu (bab 17) ---------- */
export async function dashboard(user, access, { from, to, ward = '', filter = '' } = {}) {
  const { episodes, scopeOf } = await import('./mpp');
  const scope = await scopeOf(user, access);
  const inScope = r => scope.full || r.team_ids?.includes(user.id) || (r.ward_unit_id && scope.units.includes(r.ward_unit_id));
  const cfg = await settings();
  const [act, done] = await Promise.all([episodes({ active: true }), episodes({ active: false, from, to })]);
  const rows = [...act.rows, ...done.rows].filter(inScope).filter(r => !ward || String(r.ward_id) === String(ward));
  const ids = rows.map(r => r.encounter_id);
  const [scr, care, edu, rd, sm, fu, dlv, recon] = ids.length ? await Promise.all([
    q(`SELECT DISTINCT ON (encounter_id) encounter_id, complexity, performed_at, ss_criteria FROM dps.screening WHERE encounter_id = ANY($1) AND status = 'FINAL' ORDER BY encounter_id, performed_at DESC`, [ids]),
    q(`SELECT encounter_id, count(*)::int AS n FROM dps.care_item WHERE encounter_id = ANY($1) AND status IN ('ACTIVE','COMPLETED') GROUP BY 1`, [ids]),
    q(`SELECT encounter_id, count(*)::int AS n, count(*) FILTER (WHERE result = 'PAHAM')::int AS ok FROM dps.education WHERE encounter_id = ANY($1) AND status = 'FINAL' GROUP BY 1`, [ids]),
    q(`SELECT DISTINCT ON (encounter_id) encounter_id, result, decision FROM dps.readiness WHERE encounter_id = ANY($1) ORDER BY encounter_id, assessed_at DESC`, [ids]),
    q(`SELECT s.encounter_id, s.status, s.pathway, (SELECT min(v.signed_at) FROM dps.summary_version v WHERE v.summary_id = s.id AND v.signed_at IS NOT NULL) AS first_signed,
        (SELECT v.sections FROM dps.summary_version v WHERE v.summary_id = s.id ORDER BY v.version_no DESC LIMIT 1) AS sections FROM dps.summary s WHERE s.encounter_id = ANY($1)`, [ids]),
    q(`SELECT encounter_id, count(*)::int AS n, count(*) FILTER (WHERE status = 'DONE')::int AS done, count(*) FILTER (WHERE status IN ('DONE','NO_SHOW'))::int AS evaluable FROM dps.followup WHERE encounter_id = ANY($1) AND status <> 'CANCELLED' GROUP BY 1`, [ids]),
    q(`SELECT s.encounter_id, count(*)::int AS n FROM dps.delivery d JOIN dps.summary_version v ON v.id = d.version_id JOIN dps.summary s ON s.id = v.summary_id WHERE s.encounter_id = ANY($1) GROUP BY 1`, [ids]),
    q(`SELECT encounter_id, bool_or(status = 'signed') AS signed FROM imms.reconciliation WHERE encounter_id = ANY($1) AND transition = 'pulang' GROUP BY 1`, [ids]).catch(() => []),
  ]) : [[], [], [], [], [], [], [], []];
  const by = arr => Object.fromEntries(arr.map(x => [x.encounter_id, x]));
  const S = by(scr), C = by(care), E = by(edu), R = by(rd), M = by(sm), F = by(fu), D = by(dlv), RC = by(recon);
  const list = rows.map(r => {
    const s = S[r.encounter_id], sum = M[r.encounter_id], rdy = R[r.encounter_id];
    const hrs = (Date.now() - new Date(r.admitted_at)) / 36e5;
    const st = !s ? (hrs > (cfg.screening_hours || 24) ? 'SCREEN_OVERDUE' : 'SCREEN_PENDING')
      : rdy?.decision === 'APPROVED' ? 'APPROVED' : rdy?.result === 'READY_FOR_DPJP_REVIEW' ? 'READY_REVIEW' : r.discharge_barriers > 0 ? 'BARRIER' : C[r.encounter_id]?.n ? 'PREPARATION' : 'PLANNING';
    return { encounter_id: r.encounter_id, number: r.encounter_number, name: r.full_name, mrn: r.mrn, ward: r.ward_name, room: r.room_code, bed: r.bed_label, ward_id: r.ward_id, dpjp: r.dpjp_name,
      admitted_at: r.admitted_at, discharged_at: r.discharged_at, active: r.active, los: r.actual_los, edd: r.edd, edd_passed: r.edd_passed, barriers: r.discharge_barriers, disposition: r.dpjp_disposition,
      complexity: s?.complexity || null, screened_at: s?.performed_at || null, care: C[r.encounter_id]?.n || 0, edu: E[r.encounter_id]?.n || 0, edu_ok: E[r.encounter_id]?.ok || 0,
      readiness: rdy?.result || null, decision: rdy?.decision || null, summary: sum?.status || null, summary_signed_at: sum?.first_signed || null, delivered: !!D[r.encounter_id], followups: F[r.encounter_id]?.n || 0, stage: st };
  });
  // Indikator (definisi operasional awal; target ditetapkan Komite Mutu/PMKP setelah baseline — bab 17)
  const pct = (n, d) => (d ? Math.round((n / d) * 1000) / 10 : null);
  const disc = list.filter(r => !r.active);
  const needPlan = list.filter(r => r.complexity && r.complexity !== 'STANDARD');
  const sumOk = disc.filter(r => ['FINAL', 'AMENDED'].includes(r.summary) && !missingSections(M[r.encounter_id]?.sections || {}, M[r.encounter_id]?.pathway).length);
  const timely = disc.filter(r => r.summary_signed_at && r.discharged_at && new Date(r.summary_signed_at) <= new Date(r.discharged_at));
  const needRec = list.filter(r => (S[r.encounter_id]?.ss_criteria || []).length && r.complexity);
  const prep = list.filter(r => r.active && ['PREPARATION', 'BARRIER', 'READY_REVIEW', 'APPROVED'].includes(r.stage));
  const fuAll = list.reduce((a, r) => a + (F[r.encounter_id]?.evaluable || 0), 0), fuDone = list.reduce((a, r) => a + (F[r.encounter_id]?.done || 0), 0);
  const eduAll = list.reduce((a, r) => a + r.edu, 0), eduOk = list.reduce((a, r) => a + r.edu_ok, 0);
  const kpi = [
    ['screening', 'Screening Coverage', pct(list.filter(r => r.complexity).length, list.length), `${list.filter(r => r.complexity).length}/${list.length} episode`],
    ['dp', 'Discharge Planning Compliance', pct(needPlan.filter(r => r.care > 0).length, needPlan.length), `${needPlan.filter(r => r.care > 0).length}/${needPlan.length} butuh perencanaan`],
    ['summary', 'Summary Completion', pct(sumOk.length, disc.length), `${sumOk.length}/${disc.length} pasien pulang`],
    ['timely', 'Summary Timeliness', pct(timely.length, disc.length), `${timely.length}/${disc.length} final sebelum keluar`],
    ['recon', 'Medication Reconciliation', pct(needRec.filter(r => RC[r.encounter_id]?.signed).length, needRec.length), `${needRec.filter(r => RC[r.encounter_id]?.signed).length}/${needRec.length} rekonsiliasi pulang`],
    ['edu', 'Education Verification', pct(eduOk, eduAll), `${eduOk}/${eduAll} edukasi dipahami`],
    ['barrier', 'Discharge Barrier Rate', pct(prep.filter(r => r.barriers > 0).length, prep.length), `${prep.filter(r => r.barriers > 0).length}/${prep.length} dalam persiapan`],
    ['delayed', 'Delayed Discharge', list.filter(r => r.active && r.edd_passed).length, 'aktif melewati EDD'],
    ['followup', 'Follow-up Completion', pct(fuDone, fuAll), `${fuDone}/${fuAll} dapat dievaluasi`],
  ].map(([code, label, value, note]) => ({ code, label, value, note }));
  const counts = { all: list.filter(r => r.active).length, SCREEN_OVERDUE: 0, SCREEN_PENDING: 0, PLANNING: 0, PREPARATION: 0, BARRIER: 0, READY_REVIEW: 0, APPROVED: 0, no_summary: 0, undelivered: 0 };
  for (const r of list) { if (r.active) counts[r.stage]++; if (!r.active && !['FINAL', 'AMENDED'].includes(r.summary)) counts.no_summary++; if (!r.active && ['FINAL', 'AMENDED'].includes(r.summary) && !r.delivered) counts.undelivered++; }
  const filt = filter === 'no_summary' ? list.filter(r => !r.active && !['FINAL', 'AMENDED'].includes(r.summary)) : filter === 'undelivered' ? list.filter(r => !r.active && ['FINAL', 'AMENDED'].includes(r.summary) && !r.delivered)
    : filter === 'discharged' ? disc : filter ? list.filter(r => r.active && r.stage === filter) : list.filter(r => r.active);
  const wards = [...new Map(rows.filter(r => r.ward_id).map(r => [r.ward_id, r.ward_name])).entries()].map(([id, name]) => ({ id, name }));
  return { kpi, counts, rows: filt.sort((x, y) => (y.edd_passed - x.edd_passed) || String(x.ward).localeCompare(String(y.ward))), wards, period: { from, to } };
}

/* ---------- Konfigurasi (rule berversi, pengaturan) ---------- */
export async function config() {
  const [cfg, all] = await Promise.all([settings(), q(`SELECT r.*, u.nama AS created_by_name FROM dps.rule r LEFT JOIN users u ON u.id = r.created_by ORDER BY code, version DESC`)]);
  return { settings: cfg, rules: all, ss_criteria: SS_CRITERIA };
}
export async function saveConfig(user, b) {
  if (b.kind === 'settings') {
    const cur = await settings();
    const groups = Array.isArray(b.settings?.age_groups) ? b.settings.age_groups.filter(g => Array.isArray(g) && g.length === 4).map(([c, l, lo, hi]) => [txt(c, 12).toUpperCase(), txt(l, 40), Number(lo) || 0, Number(hi) || 0]) : cur.age_groups;
    const next = { ...cur, age_groups: groups, screening_hours: Math.min(168, Math.max(1, Number(b.settings?.screening_hours) || cur.screening_hours || 24)),
      require_summary_before_discharge: !!b.settings?.require_summary_before_discharge,
      readiness_required: (b.settings?.readiness_required || cur.readiness_required).filter(k => READY_DOMAINS.some(d => d[0] === k)) };
    await tx([[`UPDATE dps.setting SET config = $1, updated_by = $2, updated_at = now() WHERE id = 1`, [JSON.stringify(next), user.id]], logQ(user.id, null, 'setting', 1, 'UPDATE', cur, next, txt(b.reason, 300) || null)]);
    return { ok: true };
  }
  if (b.kind === 'rule') {
    const code = txt(b.code, 40).toUpperCase().replace(/[^A-Z0-9_]/g, '_'); if (code.length < 3) throw new WlError('Kode aturan minimal 3 karakter.', 400, { field: 'code' });
    let logic; try { logic = typeof b.logic === 'string' ? JSON.parse(b.logic) : b.logic; } catch { throw new WlError('Logika aturan bukan JSON yang valid.', 400, { field: 'logic' }); }
    if (!logic || typeof logic !== 'object') throw new WlError('Logika aturan wajib diisi.', 400, { field: 'logic' });
    const reason = txt(b.change_reason, 500); if (reason.length < 5) throw new WlError('Tuliskan alasan perubahan/pengesahan aturan.', 400, { field: 'change_reason' });
    const ss = b.ss_code && SS_CRITERIA[b.ss_code] ? b.ss_code : null;
    const prev = await one(`SELECT max(version) AS v FROM dps.rule WHERE code = $1`, [code]);
    const ver = (prev?.v || 0) + 1;
    await tx([[`INSERT INTO dps.rule (code, name, logic, complexity, action, domains, ss_code, version, active, effective_from, owner, change_reason, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
      [code, txt(b.name, 200) || code, JSON.stringify(logic), ['STANDARD', 'ENHANCED', 'COMPLEX'].includes(b.complexity) ? b.complexity : 'ENHANCED', txt(b.action, 200),
        (b.domains || []).filter(d => DPS_DOMAINS.some(x => x[0] === d)), ss, ver, b.active !== false, /^\d{4}-\d{2}-\d{2}$/.test(b.effective_from || '') ? b.effective_from : dOnly(new Date()),
        txt(b.owner, 120) || 'Komite Medis & Keperawatan', reason, user.id]], logQ(user.id, null, 'rule', code, ver === 1 ? 'CREATE' : 'NEW_VERSION', null, { code, version: ver, active: b.active !== false }, reason)]);
    return { ok: true, version: ver };
  }
  throw new WlError('Jenis konfigurasi tidak dikenal.');
}

/* Peringatan untuk tab Status (keputusan pulang DPJP): resume final sebelum pasien keluar (AKP 5.1, KPI Summary Timeliness) */
export async function dischargeGate(encId) {
  const [cfg, s] = await Promise.all([settings().catch(() => ({})), one(`SELECT status FROM dps.summary WHERE encounter_id = $1`, [encId]).catch(() => null)]);
  const final = ['FINAL', 'AMENDED'].includes(s?.status);
  return { final, block: !final && !!cfg.require_summary_before_discharge };
}
