import 'server-only';
import { randomUUID } from 'crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { verifyPassword } from './auth';
import { STAGES, PREP_ITEMS, CHECKLIST, PHASES, ALDRETE, ALDRETE_OK, ACTIVE_CASE, IN_ROOM, URGENCY, aldreteTotal, KIT_REQUIRED, kitSummary } from './orms-const';
import { kitsFor, linksFor } from './orms-kit';

/* ORMS — layanan Instalasi Bedah Sentral (Blueprint IMSMP/ORMS v1.0).
   Encounter → Surgical Care Episode → Surgical Case (sesi kamar) → Procedure (per operator).
   Prinsip: keputusan klinis tetap pada PPA; sistem memberi readiness, konflik, dan hard-stop keselamatan yang dapat dikecualikan hanya dengan alasan + audit. */
export const MENU = { view: 'svc.ibs.jadwal', request: 'svc.ibs.jadwal.request', manage: 'svc.ibs.jadwal.manage', periop: 'svc.ibs.jadwal.periop', override: 'svc.ibs.jadwal.override', room: 'svc.ibs.jadwal.room' };
export const ALL_MENUS = Object.values(MENU);

const txt = (v, n = 2000) => (v == null ? '' : String(v).trim().slice(0, n));
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const int = (v, lo, hi, d) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const pick = (v, list, d) => (list.includes(v) ? v : d);
const fail = (m, status = 400, extra) => { throw new WlError(m, status, extra); };
const jkt = d => new Date(new Date(d).toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
const ymd = (d = new Date()) => jkt(d).toLocaleDateString('sv-SE');
const localTs = v => { const s = txt(v, 20); if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s)) return null; const d = new Date(`${s}:00+07:00`); return Number.isNaN(+d) ? null : d; };
const NAME = `COALESCE(NULLIF(concat_ws(' ', NULLIF(u.gelar_depan, ''), u.nama), '') || COALESCE(', ' || NULLIF(u.gelar_belakang, ''), ''), u.nama)`;
const userName = alias => `(SELECT ${NAME} FROM users u WHERE u.id = ${alias})`;

async function nextNo(prefix) {
  const r = await one(`SELECT nextval('orms.seq') AS n`);
  return `${prefix}-${ymd().slice(2).replaceAll('-', '')}-${String(r.n).padStart(4, '0')}`;
}
const evQ = (e) => [`INSERT INTO orms.event (request_id, case_id, procedure_id, encounter_id, event_type, occurred_at, actor_id, note, payload) VALUES ($1,$2,$3,$4,$5,COALESCE($6, now()),$7,$8,$9)`,
  [e.request_id || null, e.case_id || null, e.procedure_id || null, e.encounter_id || null, e.type, e.at || null, e.actor || null, e.note || null, JSON.stringify(e.payload || {})]];
const ehrQ = (actor, encounterId, patientId, resourceId, action, detail) => [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'surgery',$4,$5,$6)`,
  [actor, encounterId, patientId, resourceId, action, JSON.stringify(detail || {})]];

/* ---------- Otorisasi: tim/unit klinis encounter; staf IBS (hak Jadwal Operasi) untuk pasien yang punya permintaan operasi ---------- */
async function authorize(user, encounterId, c) {
  if (!isUuid(encounterId)) fail('Episode tidak valid.');
  try { return await authorizeEncounter(user, encounterId); } catch (e) {
    if (e instanceof WlError && e.status === 403 && c(MENU.view, 'read') && await one(`SELECT 1 FROM orms.request WHERE encounter_id = $1 LIMIT 1`, [encounterId])) {
      return { e: await one(`SELECT * FROM reg.encounter WHERE encounter_id = $1`, [encounterId]), via: 'ibs' };
    }
    throw e;
  }
}
async function encSource(encounterId) {
  const r = await one(`SELECT e.encounter_class, e.patient_id, c.name AS clinic, p.full_name, p.mrn,
      (SELECT w.name FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
        WHERE a.encounter_id = e.encounter_id AND a.status = 'active' AND w.care_type <> 'igd' LIMIT 1) AS ward
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code WHERE e.encounter_id = $1`, [encounterId]);
  if (!r) fail('Episode tidak ditemukan.', 404);
  r.source = r.ward ? 'RWI' : r.encounter_class === 'EMER' ? 'IGD' : 'RWJ';
  r.unit = r.ward || (r.source === 'IGD' ? 'Instalasi Gawat Darurat' : r.clinic || 'Rawat Jalan');
  return r;
}

/* ---------- Readiness: dihitung dari RME (consent DCMS, penunjang) + persiapan & penandaan ---------- */
async function consentState(encounterIds) {
  if (!encounterIds.length) return {};
  const rows = await q(`SELECT encounter_id, purpose_code, lifecycle_status, verification_status, procedure_label, finalized_at FROM dcms.consent_record
    WHERE encounter_id = ANY($1) AND purpose_code IN ('SC-TINDAKAN','SC-ANESTESI') ORDER BY created_at DESC`, [encounterIds]).catch(() => []);
  const out = {};
  for (const r of rows) {
    const k = `${r.encounter_id}|${r.purpose_code}`;
    const st = r.lifecycle_status === 'ACTIVE' && r.verification_status === 'VALID' ? 'ok' : r.lifecycle_status === 'DRAFT' ? 'pending' : null;
    if (st === 'ok' || (st && !out[k])) out[k] = { state: st, label: r.procedure_label, at: r.finalized_at };
  }
  return out;
}
async function labState(encounterIds) {
  if (!encounterIds.length) return {};
  const rows = await q(`SELECT encounter_id, count(*) FILTER (WHERE status IN ('ordered','accepted','in_progress'))::int AS open, count(*) FILTER (WHERE status = 'completed')::int AS done
    FROM cws.service_order WHERE encounter_id = ANY($1) AND status <> 'cancelled' GROUP BY encounter_id`, [encounterIds]).catch(() => []);
  return Object.fromEntries(rows.map(r => [r.encounter_id, r]));
}
function readinessOf(k, { consent, lab, procs = [], kit = null }) {
  const needs = k.needs || {};
  const items = [];
  const push = (key, label, state, hint, critical = true) => items.push({ key, label, state, hint, critical });
  const ct = consent[`${k.encounter_id}|SC-TINDAKAN`];
  push('consent', 'Persetujuan tindakan (DCMS)', ct?.state === 'ok' ? 'ok' : ct?.state === 'pending' ? 'pending' : 'missing', ct?.state === 'ok' ? 'Valid & aktif' : ct?.state === 'pending' ? 'Draft belum final' : 'Belum ada');
  if (!['LOCAL'].includes(k.anesthesia_type || k.anesthesia_plan)) {
    const ca = consent[`${k.encounter_id}|SC-ANESTESI`];
    push('consent_anes', 'Persetujuan anestesi / sedasi', ca?.state === 'ok' ? 'ok' : ca?.state === 'pending' ? 'pending' : 'missing', ca?.state === 'ok' ? 'Valid & aktif' : ca?.state === 'pending' ? 'Draft belum final' : 'Belum ada');
    const a = k.anesthesia || {};
    push('preanesth', 'Asesmen pra-anestesi (ASA)', a.asa ? 'ok' : 'missing', a.asa ? `ASA ${a.asa}${a.emergency ? 'E' : ''} · ${a.by_name || ''}` : 'Oleh dokter anestesi');
  }
  const l = lab[k.encounter_id];
  push('lab', 'Pemeriksaan penunjang', !l ? 'na' : l.open ? 'pending' : 'ok', !l ? 'Tidak ada order' : l.open ? `${l.open} order belum selesai` : `${l.done} order selesai`, false);
  const lat = procs.filter(p => ['RIGHT', 'LEFT', 'BILATERAL'].includes(p.laterality));
  if (lat.length) {
    const ok = lat.every(p => p.marking?.status === 'PHYSICAL_VERIFIED');
    const part = lat.some(p => p.marking?.status);
    const planned = lat.filter(p => p.marking?.plan?.status === 'CONFIRMED').length;
    push('marking', 'Penandaan lokasi operasi', ok ? 'ok' : part ? 'pending' : 'missing', ok ? 'Fisik terverifikasi' : `${lat.length} prosedur berlateralitas · rencana digital ${planned}/${lat.length} · fisik belum terverifikasi`);
  } else if (procs.length) push('marking', 'Penandaan lokasi operasi', 'na', 'Tidak berlaku (tanpa lateralitas)', false);
  /* Paket operasi dari Resep (v0.99): kesiapan instrumen/alat (ditandai IBS) & obat (mengikuti Farmasi). Non-kritis kecuali KIT_REQUIRED. */
  if (kit?.rx) {
    const planned = !!k.case_id;
    push('kit_gear', 'Instrumen & alat paket operasi', !kit.gear_total ? 'na' : kit.gear_done === kit.gear_total ? 'ok' : planned && !kit.gear_done ? 'missing' : 'pending',
      !kit.gear_total ? 'Paket tanpa instrumen/alkes' : planned ? `${kit.gear_done}/${kit.gear_total} item disiapkan` : `${kit.gear_total} item · disiapkan IBS setelah dijadwalkan`, KIT_REQUIRED);
    push('kit_drug', 'Obat paket dari Farmasi', kit.drug_state === 'dispensed' ? 'ok' : 'pending', kit.drug_state === 'dispensed' ? `${kit.drug_done} resep diserahkan` : kit.drug_state === 'ordered' ? 'Menunggu telaah farmasi' : 'Sedang disiapkan farmasi', false);
  }
  const prep = k.prep || {};
  for (const [key, label, crit, need] of PREP_ITEMS) {
    if (need === 'blood' && !needs.blood) continue;
    if (need === 'implant' && !needs.implant) continue;
    if (need === 'icu' && !['ICU', 'HCU'].includes(k.destination) && !needs.icu) continue;
    push(`prep.${key}`, label, prep[key]?.v ? 'ok' : 'missing', prep[key]?.v ? `${prep[key].by_name || ''}` : '', crit);
  }
  const crit = items.filter(i => i.critical && i.state !== 'na');
  const done = crit.filter(i => i.state === 'ok').length;
  return { items, done, total: crit.length, ready: done === crit.length, pct: crit.length ? Math.round((done / crit.length) * 100) : 100 };
}

/* ---------- Journey: tahapan untuk satu case / permintaan ---------- */
function journey(r, k, ready, checklists, procs) {
  const ph = Object.fromEntries((checklists || []).map(c => [c.phase, c]));
  const st = {};
  const set = (key, state, at, note) => { st[key] = { state, at: at || null, note: note || '' }; };
  const rDone = r && !['DRAFT'].includes(r.status);
  set('request', rDone ? 'done' : 'current', r?.submitted_at || r?.created_at, r ? `${r.number}` : '');
  const accepted = r && ['ACCEPTED', 'SCHEDULED', 'DONE'].includes(r.status);
  set('triage', r?.status === 'REJECTED' ? 'blocked' : r?.status === 'CLARIFICATION' ? 'warn' : accepted || k ? 'done' : 'current', null,
    r?.status === 'CLARIFICATION' ? 'Perlu klarifikasi' : r?.status === 'REJECTED' ? 'Ditolak' : accepted ? URGENCY[r.urgency]?.label : '');
  if (!k) { for (const [key] of STAGES.slice(2)) set(key, accepted && key === 'schedule' ? 'current' : 'todo'); return STAGES.map(([key, label, hint]) => ({ key, label, hint, ...st[key] })); }
  const s = k.status, t = k.times || {};
  const after = list => list.includes(s);
  const terminal = ['COMPLETED'].includes(s);
  set('schedule', k.scheduled_start ? 'done' : 'current', k.scheduled_start, k.room_code || '');
  // Persiapan baru selesai saat pasien tercatat masuk kamar operasi (bukan sekadar item lengkap) —
  // agar tahap aktif tetap di Persiapan, tempat tombol "Pasien masuk kamar operasi" berada.
  const inOr = after(['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT', 'RECOVERY', 'COMPLETED']);
  set('prep', inOr ? 'done' : 'current', t.in_or, inOr ? 'Masuk kamar' : ready.ready ? 'Siap — catat masuk kamar' : `${ready.done}/${ready.total} siap`);
  const phase = (key, p, cur) => set(key, ph[p]?.status === 'DONE' ? 'done' : cur ? 'current' : 'todo', ph[p]?.completed_at, ph[p]?.status === 'DONE' ? ph[p].by_name : '');
  phase('signin', 'SIGN_IN', inOr);
  phase('timeout', 'TIME_OUT', ph.SIGN_IN?.status === 'DONE');
  const pDone = procs.length && procs.every(p => ['COMPLETED', 'NOT_PERFORMED', 'ABORTED'].includes(p.status));
  const pRun = procs.some(p => p.status === 'IN_PROGRESS');
  set('procedure', pDone ? 'done' : ph.TIME_OUT?.status === 'DONE' || pRun ? 'current' : 'todo', t.first_incision, `${procs.filter(p => p.status === 'COMPLETED').length}/${procs.length} prosedur`);
  phase('signout', 'SIGN_OUT', pDone);
  const last = (k.pacu || []).at(-1);
  set('recovery', terminal || (s === 'RECOVERY' && last && aldreteTotal(last) >= ALDRETE_OK) ? 'done' : s === 'RECOVERY' ? 'current' : 'todo', t.out_or, last ? `Aldrete ${aldreteTotal(last)}/10` : '');
  set('handover', terminal ? 'done' : st.recovery.state === 'done' ? 'current' : 'todo', k.handover?.at, k.handover?.to_unit || '');
  if (['CANCELLED', 'ABORTED'].includes(s)) for (const key of Object.keys(st)) if (st[key].state !== 'done') st[key].state = 'blocked';
  return STAGES.map(([key, label, hint]) => ({ key, label, hint, ...st[key] }));
}

/* ---------- Data episode (tab Operasi di EHR) ---------- */
const CASE_SQL = `SELECT k.*, ${userName('k.anesthesiologist_id')} AS anesthesiologist_name, r.name AS room_name, r.facility, f.name AS facility_name, s.number AS sce_number, s.status AS sce_status,
  p.full_name AS patient_name, p.mrn, p.gender_code FROM orms.surgical_case k JOIN orms.sce s USING (sce_id) JOIN reg.patient p ON p.patient_id = k.patient_id LEFT JOIN orms.room r ON r.code = k.room_code
  LEFT JOIN orms.facility f ON f.code = r.facility`;
const PROC_SQL = `SELECT x.*, ${userName('x.operator_id')} AS operator_name, ${userName('x.signed_by')} AS signed_by_name FROM orms.procedure x`;
const REQ_SQL = `SELECT r.*, ${userName('r.requester_id')} AS requester_name, ${userName('r.operator_id')} AS operator_name, p.full_name AS patient_name, p.mrn, p.birth_date::text AS birth_date, p.gender_code
  FROM orms.request r JOIN reg.patient p ON p.patient_id = r.patient_id`;

async function bundle(cases) {
  if (!cases.length) return { procs: {}, checklists: {} };
  const ids = cases.map(k => k.case_id);
  const [procs, cls] = await Promise.all([
    q(`${PROC_SQL} WHERE x.case_id = ANY($1) ORDER BY x.seq`, [ids]),
    q(`SELECT c.*, ${userName('c.completed_by')} AS by_name FROM orms.checklist c WHERE c.case_id = ANY($1)`, [ids]),
  ]);
  const g = (rows, key) => rows.reduce((m, r) => ((m[r[key]] ||= []).push(r), m), {});
  return { procs: g(procs, 'case_id'), checklists: g(cls, 'case_id') };
}

export async function episode(user, encounterId, c) {
  const auth = await authorize(user, encounterId, c);
  const [src, reqs, cases, sce, events] = await Promise.all([
    encSource(encounterId),
    q(`${REQ_SQL} WHERE r.encounter_id = $1 ORDER BY r.created_at DESC`, [encounterId]),
    q(`${CASE_SQL} WHERE k.encounter_id = $1 ORDER BY COALESCE(k.scheduled_start, k.created_at) DESC`, [encounterId]),
    one(`SELECT * FROM orms.sce WHERE encounter_id = $1 ORDER BY (status = 'ACTIVE') DESC, opened_at DESC LIMIT 1`, [encounterId]),
    q(`SELECT e.id, e.request_id, e.case_id, e.procedure_id, e.event_type, e.occurred_at, e.recorded_at, e.note, e.payload, ${userName('e.actor_id')} AS actor_name
       FROM orms.event e WHERE e.encounter_id = $1 ORDER BY e.occurred_at DESC, e.id DESC LIMIT 200`, [encounterId]),
  ]);
  const pid = cases[0]?.patient_id || reqs[0]?.patient_id || null;
  // Antropometri dari TTV (satu sumber data) — dipakai skala peta 3D/cetak biru; tidak diinput ulang di ORMS
  const kitMap = await kitsFor([...reqs.map(r => r.request_id), ...cases.map(k => k.request_id)]);
  const [consent, lab, b, anthro] = await Promise.all([consentState([encounterId]), labState([encounterId]), bundle(cases),
    pid ? one(`SELECT height::float AS height, weight::float AS weight, measured_at FROM cws.vital_sign WHERE patient_id = $1 AND height BETWEEN 30 AND 250 AND status <> 'entered-in-error'
      ORDER BY measured_at DESC LIMIT 1`, [pid]).catch(() => null) : null]);
  const caseOut = cases.map(k => {
    const procs = b.procs[k.case_id] || [];
    const kit = kitSummary(kitMap[k.request_id] || [], k.prep?._kit);
    const ready = readinessOf(k, { consent, lab, procs, kit });
    const r = reqs.find(x => x.request_id === k.request_id) || null;
    return { ...k, request: r, procedures: procs, checklists: b.checklists[k.case_id] || [], readiness: ready, kit, journey: journey(r, k, ready, b.checklists[k.case_id], procs) };
  });
  const open = reqs.filter(r => !cases.some(k => k.request_id === r.request_id)).map(r => {
    const kit = kitSummary(kitMap[r.request_id] || []);
    const ready = readinessOf({ ...r, anesthesia_type: r.anesthesia_plan }, { consent, lab, procs: (r.procedures || []).map(p => ({ laterality: p.laterality })), kit });
    return { ...r, readiness: ready, kit, journey: journey(r, null, ready, [], []) };
  });
  return {
    source: { type: src.source, unit: src.unit }, sce, requests: open, cases: caseOut, events, anthro: anthro || null,
    can: { request: c(MENU.request, 'write'), manage: c(MENU.manage, 'write'), periop: c(MENU.periop, 'write'), override: c(MENU.override, 'write'), schedule: c(MENU.view, 'read') },
    via: auth.via, me: user.id,
  };
}

/* ---------- Permintaan operasi ---------- */
function cleanProcs(list) {
  const out = (Array.isArray(list) ? list : []).slice(0, 8).map((p, i) => ({
    seq: i + 1, code: txt(p.code, 20) || null, name: txt(p.name, 300), specialty: txt(p.specialty, 80), region: txt(p.region, 80),
    laterality: pick(p.laterality, ['NA', 'RIGHT', 'LEFT', 'BILATERAL', 'MIDLINE'], 'NA'), operator_id: Number(p.operator_id) || null, est_minutes: int(p.est_minutes, 10, 900, 60),
  })).filter(p => p.name);
  if (!out.length) fail('Isi minimal satu rencana tindakan/prosedur.', 400, { field: 'procedures' });
  return out;
}
function reqFields(b) {
  const procedures = cleanProcs(b.procedures);
  const urgency = pick(b.urgency, Object.keys(URGENCY), 'ELECTIVE');
  if (['EMERGENCY', 'URGENT'].includes(urgency) && txt(b.urgency_reason).length < 5) fail('Tuliskan alasan klinis untuk urgensi emergensi/urgen.', 400, { field: 'urgency_reason' });
  return {
    urgency, urgency_reason: txt(b.urgency_reason, 500), pathway: pick(b.pathway, ['ODC', 'RWI', 'RJ'], 'RWI'),
    diagnosis: txt(b.diagnosis, 500), diagnosis_code: txt(b.diagnosis_code, 20) || null, indication: txt(b.indication, 2000),
    procedures, anesthesia_plan: pick(b.anesthesia_plan, ['LOCAL', 'REGIONAL', 'GENERAL', 'COMBINED', 'SEDATION', 'TBD'], 'TBD'),
    est_minutes: int(b.est_minutes, 10, 900, procedures.reduce((n, p) => n + p.est_minutes, 0)), target_date: /^\d{4}-\d{2}-\d{2}$/.test(b.target_date || '') ? b.target_date : null,
    needs: { blood: !!b.needs?.blood, implant: !!b.needs?.implant, imaging: !!b.needs?.imaging, icu: !!b.needs?.icu, isolation: !!b.needs?.isolation, special_tools: txt(b.needs?.special_tools, 300) },
    note: txt(b.note, 2000), operator_id: Number(b.operator_id) || procedures[0].operator_id || null,
  };
}
export async function requestCreate(user, b, c) {
  if (!c(MENU.request, 'write')) fail('Anda tidak berwenang membuat permintaan operasi.', 403);
  await authorize(user, b.encounter_id, c);
  const key = txt(b.idempotency_key, 80) || null;
  if (key) { const prev = await one(`SELECT request_id FROM orms.request WHERE idempotency_key = $1`, [key]); if (prev) return { request_id: prev.request_id, duplicate: true }; }
  const src = await encSource(b.encounter_id);
  const f = reqFields(b);
  if (!f.diagnosis) fail('Diagnosis wajib diisi.', 400, { field: 'diagnosis' });
  if (!b.force) {
    const dup = await one(`SELECT number FROM orms.request WHERE encounter_id = $1 AND status IN ('SUBMITTED','CLARIFICATION','ACCEPTED') AND procedures->0->>'name' ILIKE $2 LIMIT 1`, [b.encounter_id, f.procedures[0].name]);
    if (dup) fail(`Sudah ada permintaan terbuka ${dup.number} untuk tindakan yang sama. Perbarui permintaan itu, atau kirim ulang bila memang tindakan terpisah.`, 409, { code: 'ORMS-DUP' });
  }
  const id = randomUUID(); const number = await nextNo('OP');
  await tx([
    [`INSERT INTO orms.request (request_id, number, patient_id, encounter_id, source, source_unit, urgency, urgency_reason, pathway, diagnosis, diagnosis_code, indication, procedures, anesthesia_plan, est_minutes,
        target_date, needs, note, operator_id, requester_id, status, idempotency_key, submitted_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,'SUBMITTED',$21, now())`,
      [id, number, src.patient_id, b.encounter_id, src.source, src.unit, f.urgency, f.urgency_reason, f.pathway, f.diagnosis, f.diagnosis_code, f.indication, JSON.stringify(f.procedures), f.anesthesia_plan, f.est_minutes,
        f.target_date, JSON.stringify(f.needs), f.note, f.operator_id, user.id, key]],
    evQ({ request_id: id, encounter_id: b.encounter_id, type: 'REQUEST_SUBMITTED', actor: user.id, payload: { number, urgency: f.urgency, source: src.source } }),
    ehrQ(user.id, b.encounter_id, src.patient_id, id, 'SURGERY_REQUESTED', { number, procedure: f.procedures[0].name, urgency: f.urgency }),
  ]);
  return { request_id: id, number };
}
async function getReq(id) { if (!isUuid(id)) fail('Permintaan tidak valid.'); const r = await one(`${REQ_SQL} WHERE r.request_id = $1`, [id]); if (!r) fail('Permintaan tidak ditemukan.', 404); return r; }
export async function requestUpdate(user, b, c) {
  const r = await getReq(b.request_id);
  if (!(r.requester_id === user.id || c(MENU.manage, 'write') || c(MENU.request, 'write'))) fail('Anda tidak berwenang mengubah permintaan ini.', 403);
  await authorize(user, r.encounter_id, c);
  if (!['SUBMITTED', 'CLARIFICATION', 'ACCEPTED'].includes(r.status)) fail('Permintaan yang sudah dijadwalkan/ditutup tidak dapat diubah. Ubah melalui case di Jadwal Operasi.', 409);
  if (b.version && Number(b.version) !== r.version) fail('Permintaan telah diubah pengguna lain. Muat ulang terlebih dulu.', 409, { code: 'ORMS-VERSION' });
  const f = reqFields(b);
  const next = r.status === 'CLARIFICATION' ? 'SUBMITTED' : r.status;
  await tx([
    [`UPDATE orms.request SET urgency=$2, urgency_reason=$3, pathway=$4, diagnosis=$5, diagnosis_code=$6, indication=$7, procedures=$8, anesthesia_plan=$9, est_minutes=$10, target_date=$11, needs=$12, note=$13,
        operator_id=$14, status=$15, version = version + 1, updated_at = now() WHERE request_id = $1`,
      [r.request_id, f.urgency, f.urgency_reason, f.pathway, f.diagnosis || r.diagnosis, f.diagnosis_code, f.indication, JSON.stringify(f.procedures), f.anesthesia_plan, f.est_minutes, f.target_date, JSON.stringify(f.needs), f.note, f.operator_id, next]],
    evQ({ request_id: r.request_id, encounter_id: r.encounter_id, type: 'REQUEST_UPDATED', actor: user.id, note: r.status === 'CLARIFICATION' ? 'Klarifikasi dijawab' : null }),
  ]);
  return { ok: true };
}
export async function requestTriage(user, b, c) {
  if (!c(MENU.manage, 'write')) fail('Verifikasi & triase hanya untuk koordinator IBS / dokter berwenang.', 403);
  const r = await getReq(b.request_id);
  const act = b.decision;
  const reason = txt(b.reason, 500);
  if (!['accept', 'clarify', 'reject', 'priority'].includes(act)) fail('Keputusan tidak dikenal.');
  if (act !== 'accept' && act !== 'priority' && reason.length < 5) fail('Tuliskan alasan (min. 5 karakter).', 400, { field: 'reason' });
  if (act === 'priority') {
    const u = pick(b.urgency, Object.keys(URGENCY), r.urgency);
    if (reason.length < 5) fail('Perubahan prioritas klinis wajib beralasan.', 400, { field: 'reason' });
    await tx([[`UPDATE orms.request SET urgency = $2, priority_by = $3, version = version + 1, updated_at = now() WHERE request_id = $1`, [r.request_id, u, user.id]],
      [`UPDATE orms.surgical_case SET urgency = $2, updated_at = now() WHERE request_id = $1 AND status = ANY($3)`, [r.request_id, u, ACTIVE_CASE]],
      evQ({ request_id: r.request_id, encounter_id: r.encounter_id, type: 'PRIORITY_SET', actor: user.id, note: reason, payload: { from: r.urgency, to: u } })]);
    return { ok: true };
  }
  if (!['SUBMITTED', 'CLARIFICATION', 'ACCEPTED'].includes(r.status)) fail('Status permintaan tidak dapat diverifikasi.', 409);
  const to = { accept: 'ACCEPTED', clarify: 'CLARIFICATION', reject: 'REJECTED' }[act];
  const u = act === 'accept' ? pick(b.urgency, Object.keys(URGENCY), r.urgency) : r.urgency;
  await tx([[`UPDATE orms.request SET status = $2, status_reason = $3, urgency = $4, priority_by = $5, version = version + 1, updated_at = now() WHERE request_id = $1`, [r.request_id, to, reason || null, u, user.id]],
    evQ({ request_id: r.request_id, encounter_id: r.encounter_id, type: { accept: 'REQUEST_ACCEPTED', clarify: 'REQUEST_CLARIFICATION', reject: 'REQUEST_REJECTED' }[act], actor: user.id, note: reason || null, payload: { urgency: u } })]);
  return { ok: true };
}
export async function requestCancel(user, b, c) {
  const r = await getReq(b.request_id);
  if (!(r.requester_id === user.id || c(MENU.manage, 'write'))) fail('Hanya pembuat permintaan atau koordinator IBS yang dapat membatalkan.', 403);
  if (!['SUBMITTED', 'CLARIFICATION', 'ACCEPTED', 'DRAFT'].includes(r.status)) fail('Permintaan yang sudah dijadwalkan dibatalkan melalui case-nya.', 409);
  const reason = txt(b.reason, 500); if (reason.length < 5) fail('Tuliskan alasan pembatalan.', 400, { field: 'reason' });
  await tx([[`UPDATE orms.request SET status = 'CANCELLED', status_reason = $2, version = version + 1, updated_at = now() WHERE request_id = $1`, [r.request_id, reason]],
    evQ({ request_id: r.request_id, encounter_id: r.encounter_id, type: 'REQUEST_CANCELLED', actor: user.id, note: reason })]);
  return { ok: true };
}

/* ---------- Penjadwalan & conflict check (blueprint 5.4 / 7.5) ---------- */
async function conflicts({ room, start, end, caseId = null, operators = [], anesthesiologist = null }) {
  const out = [];
  const rm = await one(`SELECT * FROM orms.room WHERE code = $1`, [room]);
  if (!rm) fail('Kamar operasi tidak ditemukan.', 400, { field: 'room' });
  if (rm.status !== 'ACTIVE') out.push({ kind: 'room', level: 'block', text: `${rm.name} sedang ${rm.status === 'MAINTENANCE' ? 'maintenance' : 'nonaktif'}.` });
  const hm = d => jkt(d).toTimeString().slice(0, 5);
  const o = String(rm.open_time).slice(0, 5), cl = String(rm.close_time).slice(0, 5);
  if (hm(start) < o || hm(end) > cl || ymd(start) !== ymd(end)) out.push({ kind: 'hours', level: 'warn', text: `Di luar jam operasional ${rm.name} (${o}–${cl}).` });
  const turn = Number(rm.turnover_min) || 0;
  const roomHits = await q(`SELECT k.number, k.scheduled_start, k.scheduled_end, p.full_name FROM orms.surgical_case k JOIN reg.patient p ON p.patient_id = k.patient_id
    WHERE k.room_code = $1 AND k.status = ANY($2) AND ($3::uuid IS NULL OR k.case_id <> $3)
      AND tstzrange(k.scheduled_start, k.scheduled_end + make_interval(mins => $6)) && tstzrange($4::timestamptz, $5::timestamptz + make_interval(mins => $6))`,
    [room, ACTIVE_CASE, caseId, start, end, turn]);
  for (const h of roomHits) out.push({ kind: 'room', level: 'block', text: `${rm.name} bentrok dengan ${h.number} (${hm(h.scheduled_start)}–${hm(h.scheduled_end)} + turnover ${turn} mnt).` });
  const people = [...new Set(operators.filter(Boolean).map(Number))];
  if (people.length) {
    const hits = await q(`SELECT DISTINCT k.number, k.room_code, x.operator_id, ${userName('x.operator_id')} AS nama FROM orms.procedure x JOIN orms.surgical_case k USING (case_id)
      WHERE x.operator_id = ANY($1) AND k.status = ANY($2) AND ($3::uuid IS NULL OR k.case_id <> $3) AND tstzrange(k.scheduled_start, k.scheduled_end) && tstzrange($4::timestamptz, $5::timestamptz)`, [people, ACTIVE_CASE, caseId, start, end]);
    for (const h of hits) out.push({ kind: 'operator', level: 'block', text: `Operator ${h.nama} sudah terjadwal di ${h.number} (${h.room_code}) pada jam yang tumpang tindih.` });
  }
  if (anesthesiologist) {
    const hits = await q(`SELECT k.number, k.room_code FROM orms.surgical_case k WHERE k.anesthesiologist_id = $1 AND k.status = ANY($2) AND ($3::uuid IS NULL OR k.case_id <> $3)
      AND tstzrange(k.scheduled_start, k.scheduled_end) && tstzrange($4::timestamptz, $5::timestamptz)`, [anesthesiologist, ACTIVE_CASE, caseId, start, end]);
    for (const h of hits) out.push({ kind: 'anesthesia', level: 'warn', text: `Dokter anestesi juga terjadwal di ${h.number} (${h.room_code}) — pastikan supervisi paralel disahkan.` });
  }
  return out;
}
function schedInput(b, est) {
  const start = localTs(b.start); if (!start) fail('Isi tanggal & jam mulai.', 400, { field: 'start' });
  const minutes = int(b.minutes, 15, 900, est || 60);
  return { start, end: new Date(+start + minutes * 60000), minutes };
}
export async function checkSchedule(user, b, c) {
  if (!c(MENU.manage, 'write')) fail('Tidak berwenang.', 403);
  const { start, end } = schedInput(b, 60);
  return { conflicts: await conflicts({ room: txt(b.room, 12), start, end, caseId: isUuid(b.case_id) ? b.case_id : null, operators: b.operators || [], anesthesiologist: Number(b.anesthesiologist_id) || null }) };
}
function assertConflicts(list, b, c) {
  const blocks = list.filter(x => x.level === 'block');
  if (!list.length) return null;
  if (!b.override) fail(blocks.length ? 'Jadwal bentrok. Selesaikan konflik atau gunakan override terotorisasi.' : 'Ada peringatan jadwal. Konfirmasi untuk melanjutkan.', 409, { code: 'ORMS-CONFLICT', conflicts: list });
  if (blocks.length) {
    if (!c(MENU.override, 'write')) fail('Override konflik jadwal hanya untuk Kepala IBS / pejabat berwenang.', 403, { conflicts: list });
    if (txt(b.override_reason).length < 10) fail('Alasan override minimal 10 karakter.', 400, { field: 'override_reason', conflicts: list });
  }
  return blocks.length ? txt(b.override_reason, 500) : null;
}
/* Tim operasi: anggota dipilih dari pengguna aktif terdaftar (nama diambil dari master user) */
async function teamOf(input) {
  const raw = (Array.isArray(input) ? input : []).slice(0, 12).map(t => ({ role: txt(t.role, 40), name: txt(t.name, 120), user_id: Number(t.user_id) || null })).filter(t => t.role && (t.name || t.user_id));
  const ids = raw.map(t => t.user_id).filter(Boolean);
  const users = ids.length ? await q(`SELECT id, nama FROM users WHERE active AND id = ANY($1::int[])`, [ids]) : [];
  return raw.map(t => { const u = users.find(x => x.id === t.user_id); return u ? { role: t.role, user_id: u.id, name: u.nama } : { role: t.role, name: t.name }; }).filter(t => t.name);
}
export async function schedule(user, b, c) {
  if (!c(MENU.manage, 'write')) fail('Penjadwalan hanya untuk koordinator IBS.', 403);
  const r = await getReq(b.request_id);
  if (!(r.status === 'ACCEPTED' || (r.status === 'SUBMITTED' && r.urgency === 'EMERGENCY'))) fail('Permintaan harus diverifikasi (masuk antrean) sebelum dijadwalkan. Jalur cito dapat langsung dijadwalkan.', 409);
  const { start, end, minutes } = schedInput(b, r.est_minutes);
  const room = txt(b.room, 12);
  const procs = (r.procedures || []).map((p, i) => ({ ...p, operator_id: Number(b.operators?.[i]) || p.operator_id || r.operator_id || null }));
  const anes = Number(b.anesthesiologist_id) || null;
  const list = await conflicts({ room, start, end, operators: procs.map(p => p.operator_id), anesthesiologist: anes });
  const ovr = assertConflicts(list, b, c);
  let sce = await one(`SELECT sce_id FROM orms.sce WHERE encounter_id = $1 AND status = 'ACTIVE'`, [r.encounter_id]);
  const qs = [];
  if (!sce) { sce = { sce_id: randomUUID() }; qs.push([`INSERT INTO orms.sce (sce_id, number, patient_id, encounter_id) VALUES ($1,$2,$3,$4)`, [sce.sce_id, await nextNo('SCE'), r.patient_id, r.encounter_id]]); }
  const caseId = randomUUID(); const number = await nextNo('CASE');
  const destination = pick(b.destination, ['PACU', 'ICU', 'HCU', 'RWI', 'RJ', 'ODC'], r.needs?.icu ? 'ICU' : r.source === 'RWI' ? 'RWI' : r.pathway === 'ODC' ? 'ODC' : 'PACU');
  const team = await teamOf(b.team);
  qs.push([`INSERT INTO orms.surgical_case (case_id, number, sce_id, request_id, patient_id, encounter_id, room_code, scheduled_start, scheduled_end, urgency, status, anesthesia_type, anesthesiologist_id, team, destination, override_reason, override_by, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'CONFIRMED',$11,$12,$13,$14,$15,$16,$17)`,
    [caseId, number, sce.sce_id, r.request_id, r.patient_id, r.encounter_id, room, start, end, r.urgency, r.anesthesia_plan, anes, JSON.stringify(team), destination, ovr, ovr ? user.id : null, user.id]]);
  procs.forEach((p, i) => qs.push([`INSERT INTO orms.procedure (case_id, seq, code, name, specialty, region, laterality, operator_id, est_minutes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [caseId, i + 1, p.code || null, p.name, p.specialty || '', p.region || '', p.laterality || 'NA', p.operator_id, p.est_minutes || 60]]));
  qs.push([`UPDATE orms.request SET status = 'SCHEDULED', version = version + 1, updated_at = now() WHERE request_id = $1`, [r.request_id]]);
  qs.push(evQ({ request_id: r.request_id, case_id: caseId, encounter_id: r.encounter_id, type: 'CASE_SCHEDULED', actor: user.id, payload: { number, room, start, minutes } }));
  if (ovr) qs.push(evQ({ case_id: caseId, encounter_id: r.encounter_id, type: 'SCHEDULE_OVERRIDE', actor: user.id, note: ovr, payload: { conflicts: list } }));
  qs.push(ehrQ(user.id, r.encounter_id, r.patient_id, caseId, 'SURGERY_SCHEDULED', { number, room, start }));
  await tx(qs);
  return { case_id: caseId, number, warnings: list.filter(x => x.level === 'warn') };
}
async function getCase(id) { if (!isUuid(id)) fail('Case tidak valid.'); const k = await one(`${CASE_SQL} WHERE k.case_id = $1`, [id]); if (!k) fail('Case tidak ditemukan.', 404); return k; }
const lockQ = (k, b) => { if (b.version && Number(b.version) !== k.version) fail('Data case telah diubah pengguna lain. Muat ulang terlebih dulu.', 409, { code: 'ORMS-VERSION' }); };
export async function reschedule(user, b, c) {
  if (!c(MENU.manage, 'write')) fail('Tidak berwenang mengubah jadwal.', 403);
  const k = await getCase(b.case_id); lockQ(k, b);
  if (!['PLANNED', 'CONFIRMED', 'PREPARATION'].includes(k.status)) fail('Pasien sudah di kamar operasi — jadwal tidak dapat dipindah.', 409);
  const reason = txt(b.reason, 500); if (reason.length < 5) fail('Tuliskan alasan perubahan jadwal.', 400, { field: 'reason' });
  const est = Math.round((new Date(k.scheduled_end) - new Date(k.scheduled_start)) / 60000) || 60;
  const { start, end, minutes } = schedInput(b, est);
  const room = txt(b.room, 12) || k.room_code;
  const ops = (await q(`SELECT operator_id FROM orms.procedure WHERE case_id = $1`, [k.case_id])).map(x => x.operator_id);
  const anes = b.anesthesiologist_id !== undefined ? Number(b.anesthesiologist_id) || null : k.anesthesiologist_id;
  const list = await conflicts({ room, start, end, caseId: k.case_id, operators: ops, anesthesiologist: anes });
  const ovr = assertConflicts(list, b, c);
  await tx([[`UPDATE orms.surgical_case SET room_code = $2, scheduled_start = $3, scheduled_end = $4, anesthesiologist_id = $5, override_reason = COALESCE($6, override_reason), override_by = CASE WHEN $6::text IS NULL THEN override_by ELSE $7 END,
      version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, room, start, end, anes, ovr, user.id]],
    evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'CASE_RESCHEDULED', actor: user.id, note: reason, payload: { from: { room: k.room_code, start: k.scheduled_start }, to: { room, start, minutes } } }),
    ...(ovr ? [evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'SCHEDULE_OVERRIDE', actor: user.id, note: ovr, payload: { conflicts: list } })] : [])]);
  return { ok: true, warnings: list.filter(x => x.level === 'warn') };
}
export async function caseCancel(user, b, c) {
  const k = await getCase(b.case_id);
  const abort = IN_ROOM.includes(k.status) || k.status === 'RECOVERY';
  if (abort ? !c(MENU.periop, 'write') : !c(MENU.manage, 'write')) fail('Tidak berwenang membatalkan case ini.', 403);
  if (['COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status)) fail('Case sudah ditutup.', 409);
  const reason = txt(b.reason, 500); if (reason.length < 10) fail('Alasan pembatalan/penundaan minimal 10 karakter (dipakai untuk analitik penundaan).', 400, { field: 'reason' });
  const cat = txt(b.category, 40) || 'LAINNYA';
  await tx([[`UPDATE orms.surgical_case SET status = $2, status_reason = $3, version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, abort ? 'ABORTED' : 'CANCELLED', `${cat}: ${reason}`]],
    [`UPDATE orms.procedure SET status = CASE WHEN status IN ('COMPLETED') THEN status WHEN status = 'IN_PROGRESS' THEN 'ABORTED' ELSE 'NOT_PERFORMED' END, status_reason = COALESCE(status_reason, $2), updated_at = now() WHERE case_id = $1`, [k.case_id, reason]],
    ...(b.requeue && k.request_id && !abort ? [[`UPDATE orms.request SET status = 'ACCEPTED', version = version + 1, updated_at = now() WHERE request_id = $1`, [k.request_id]]] : k.request_id ? [[`UPDATE orms.request SET status = 'CANCELLED', status_reason = $2, updated_at = now() WHERE request_id = $1`, [k.request_id, reason]]] : []),
    evQ({ case_id: k.case_id, request_id: k.request_id, encounter_id: k.encounter_id, type: abort ? 'CASE_ABORTED' : 'CASE_CANCELLED', actor: user.id, note: reason, payload: { category: cat, requeue: !!b.requeue } })]);
  return { ok: true };
}

/* ---------- Perioperatif ---------- */
async function periopCase(user, b, c) {
  if (!c(MENU.periop, 'write')) fail('Dokumentasi perioperatif hanya untuk tim operasi/anestesi.', 403);
  const k = await getCase(b.case_id);
  await authorize(user, k.encounter_id, c);
  if (['COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status) && !b._allowClosed) fail('Case sudah ditutup — gunakan addendum untuk koreksi.', 409);
  return k;
}
async function me(user) { return (await one(`SELECT ${NAME} AS n FROM users u WHERE u.id = $1`, [user.id]))?.n || user.nama || ''; }

export async function savePrep(user, b, c) {
  const k = await periopCase(user, b, c);
  const name = await me(user); const at = new Date().toISOString();
  const prep = { ...(k.prep || {}) };
  for (const [key] of PREP_ITEMS) if (b.items && key in b.items) {
    const v = !!b.items[key];
    if (!!prep[key]?.v !== v) prep[key] = { v, by: user.id, by_name: name, at };
  }
  if (b.note !== undefined) prep._note = txt(b.note, 1000);
  const status = k.status === 'CONFIRMED' ? 'PREPARATION' : k.status;
  await tx([[`UPDATE orms.surgical_case SET prep = $2, status = $3, version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, JSON.stringify(prep), status]],
    evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'PREP_SAVED', actor: user.id, payload: { items: Object.keys(b.items || {}) } })]);
  return { ok: true };
}
/* Kesiapan instrumen & alat paket operasi (v0.99): tim periop menandai per item; ticks = { "<no resep>#<urutan>": true|false }, all_gear = tandai semua instrumen & alkes */
export async function saveKit(user, b, c) {
  const k = await periopCase(user, b, c);
  if (!k.request_id) fail('Case ini tidak memiliki permintaan operasi terkait.', 400);
  const kit = kitSummary((await kitsFor([k.request_id]))[k.request_id] || [], k.prep?._kit);
  if (!kit.items.length) fail('Belum ada paket operasi yang ditautkan dokter pada permintaan ini.', 409);
  const name = await me(user); const at = new Date().toISOString();
  const prep = { ...(k.prep || {}) }; const ticks = { ...(prep._kit || {}) };
  const valid = new Set(kit.items.map(x => x.key));
  const set = (key, v) => { if (valid.has(key) && !!ticks[key]?.v !== v) ticks[key] = { v, by: user.id, by_name: name, at }; };
  if (b.all_gear !== undefined) for (const x of kit.items) if (x.cat === 'instrumen' || x.cat === 'alkes') set(x.key, !!b.all_gear);
  for (const [key, v] of Object.entries(b.ticks && typeof b.ticks === 'object' ? b.ticks : {})) set(key, !!v);
  prep._kit = ticks;
  const after = kitSummary(kit.list, ticks);
  const status = k.status === 'CONFIRMED' ? 'PREPARATION' : k.status;
  await tx([[`UPDATE orms.surgical_case SET prep = $2, status = $3, version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, JSON.stringify(prep), status]],
    evQ({ case_id: k.case_id, request_id: k.request_id, encounter_id: k.encounter_id, type: 'KIT_PREPARED', actor: user.id, payload: { gear_done: after.gear_done, gear_total: after.gear_total } })]);
  return { ok: true, gear_done: after.gear_done, gear_total: after.gear_total };
}
/* Permintaan/case operasi terbuka untuk pasien pada encounter ini — pilihan "Untuk operasi" di Resep */
export async function links(user, encounterId, c) {
  const a = await authorize(user, encounterId, c);
  const rows = await linksFor(a.e.patient_id);
  return { rows };
}
export async function savePreAnesthesia(user, b, c) {
  const k = await periopCase(user, b, c);
  const asa = int(b.asa, 1, 6, null); if (!asa) fail('Pilih klasifikasi ASA (ditetapkan dokter anestesi).', 400, { field: 'asa' });
  const a = { asa, emergency: !!b.emergency, airway: txt(b.airway, 300), mallampati: pick(String(b.mallampati || ''), ['1', '2', '3', '4'], ''), plan: pick(b.plan, ['GENERAL', 'REGIONAL', 'LOCAL', 'SEDATION', 'COMBINED'], k.anesthesia_type),
    risk: txt(b.risk, 1000), fasting_since: txt(b.fasting_since, 20), by: user.id, by_name: await me(user), at: new Date().toISOString() };
  await tx([[`UPDATE orms.surgical_case SET anesthesia = $2, anesthesia_type = $3, anesthesiologist_id = COALESCE(anesthesiologist_id, $4), version = version + 1, updated_at = now() WHERE case_id = $1`,
    [k.case_id, JSON.stringify(a), a.plan, user.id]],
    evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'PREANESTH_SAVED', actor: user.id, payload: { asa, plan: a.plan } })]);
  return { ok: true };
}
/* Penandaan lokasi (Blueprint v2.0 bab 15, BR-016/017, FR-021/022): dua status TERPISAH per prosedur —
   (1) Rencana digital (peta 3D: penanda, sisi, versi, snapshot) dan (2) Penandaan fisik (dilakukan → diverifikasi, oleh siapa).
   marking.status dipertahankan untuk kompatibilitas: PHYSICAL_VERIFIED | PHYSICAL_PERFORMED | NOT_REQUIRED | OPERATOR_CONFIRMED (data lama). */
const LAT_SIDES = ['RIGHT', 'LEFT', 'BILATERAL'];
const sig = markers => (markers || []).map(m => `${m.anatomy_code}|${m.side}`).sort().join(',');
function planCheck(lat, markers) {
  const sides = new Set(markers.map(m => m.side));
  if (!markers.length) return 'Tempatkan minimal satu penanda pada model sebelum konfirmasi.';
  if (lat === 'RIGHT' && sides.has('LEFT')) return 'Lateralitas prosedur KANAN, tetapi ada penanda di sisi KIRI.';
  if (lat === 'LEFT' && sides.has('RIGHT')) return 'Lateralitas prosedur KIRI, tetapi ada penanda di sisi KANAN.';
  if (lat === 'BILATERAL' && !(sides.has('RIGHT') && sides.has('LEFT'))) return 'Prosedur BILATERAL memerlukan penanda di sisi kanan dan kiri.';
  return null;
}
async function markingProc(user, b, c) {
  const k = await periopCase(user, b, c);
  if (['SIGNED_OUT', 'RECOVERY', 'COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status)) fail('Penandaan tidak dapat diubah setelah Sign Out.', 409);
  const p = await one(`SELECT * FROM orms.procedure WHERE procedure_id = $1 AND case_id = $2`, [b.procedure_id, k.case_id]); if (!p) fail('Prosedur tidak ditemukan.', 404);
  if (['NOT_PERFORMED', 'ABORTED', 'COMPLETED'].includes(p.status)) fail('Prosedur sudah tidak aktif.', 409);
  return { k, p, prev: p.marking || {} };
}
export async function saveSitePlan(user, b, c) {
  const { k, p, prev } = await markingProc(user, b, c);
  const status = pick(b.status, ['DRAFT', 'CONFIRMED'], 'DRAFT');
  const num = (v, lim = 2) => { const n = Number(v); if (!Number.isFinite(n) || Math.abs(n) > lim) fail('Koordinat penanda tidak valid.'); return Math.round(n * 1000) / 1000; };
  const list = Array.isArray(b.markers) ? b.markers.slice(0, 12) : [];
  const markers = list.map(m => ({ x: num(m.x), y: num(m.y), z: num(m.z), nx: num(m.nx ?? 0, 1.01), ny: num(m.ny ?? 0, 1.01), nz: num(m.nz ?? 1, 1.01),
    side: pick(m.side, ['RIGHT', 'LEFT', 'MIDLINE'], 'MIDLINE'), anatomy: txt(m.anatomy, 80) || 'Lokasi', anatomy_code: txt(m.anatomy_code, 30), layer: pick(m.layer, ['skin', 'organ', 'bone'], 'skin'),
    type: pick(m.type, ['SITE', 'INCISION', 'ACCESS', 'AREA'], 'SITE'), note: txt(m.note, 200) }));
  const thumb = typeof b.thumb === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(b.thumb) && b.thumb.length < 90000 ? b.thumb : null;
  const old = prev.plan || null;
  const reason = txt(b.reason, 300);
  if (old?.status === 'CONFIRMED' && reason.length < 5) fail('Rencana digital sudah dikonfirmasi — tuliskan alasan perubahan (versi lama tetap tersimpan).', 400, { field: 'reason' });
  if (status === 'CONFIRMED') {
    const bad = planCheck(p.laterality, markers); if (bad) fail(bad, 409, { code: 'ORMS-SITE-PLAN', field: 'markers' });
    if (!b.consent_ok) fail('Konfirmasi bahwa rencana digital sesuai rencana klinis dan persetujuan tindakan.', 400, { field: 'consent_ok' });
  }
  const sex = pick(b.model_sex, ['male', 'female'], 'male');
  const plan = { status, markers, model: { kind: 'GENERIC', sex }, thumb, reason: reason || null, by: user.id, by_name: await me(user), at: new Date().toISOString(), version: (old?.version || 0) + 1 };
  const m = { ...prev, plan, laterality: p.laterality, plan_history: [...(prev.plan_history || []), ...(old ? [old] : [])].slice(-8) };
  // Lokasi berubah setelah verifikasi fisik → versi lama dipertahankan, verifikasi ulang wajib (blueprint 15.3 langkah 17)
  const changed = old?.status === 'CONFIRMED' && sig(old.markers) !== sig(markers);
  if (changed && ['PHYSICAL_PERFORMED', 'PHYSICAL_VERIFIED'].includes(prev.status)) { m.status = null; m.physical = null; m.reverify = true; }
  if (!m.status && status === 'CONFIRMED') m.status = 'OPERATOR_CONFIRMED';
  const region = markers[0]?.anatomy || p.region;
  await tx([[`UPDATE orms.procedure SET marking = $2, region = $3, updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, JSON.stringify(m), txt(region, 80)]],
    evQ({ case_id: k.case_id, procedure_id: p.procedure_id, encounter_id: k.encounter_id, type: 'SITE_PLAN_SAVED', actor: user.id, note: reason || null,
      payload: { status, version: plan.version, markers: markers.map(x => `${x.anatomy} (${x.side})`), reverify: !!m.reverify } })]);
  return { ok: true, version: plan.version, reverify: !!m.reverify };
}
export async function saveMarking(user, b, c) {
  const { k, p, prev } = await markingProc(user, b, c);
  const status = pick(b.status, ['NOT_REQUIRED', 'OPERATOR_CONFIRMED', 'PHYSICAL_PERFORMED', 'PHYSICAL_VERIFIED'], null); if (!status) fail('Status penandaan tidak valid.');
  const lat = pick(b.laterality, ['NA', 'RIGHT', 'LEFT', 'BILATERAL', 'MIDLINE'], p.laterality);
  const note = txt(b.note, 500);
  if (status === 'NOT_REQUIRED' && note.length < 5) fail('Tuliskan alasan penandaan tidak diperlukan.', 400, { field: 'note' });
  if (status === 'NOT_REQUIRED' && LAT_SIDES.includes(lat)) fail('Prosedur berlateralitas wajib ditandai.', 409);
  const latChanged = lat !== p.laterality;
  if (latChanged && note.length < 5) fail('Perubahan lateralitas wajib beralasan — re-verifikasi diaktifkan.', 400, { field: 'note' });
  const who = await me(user), at = new Date().toISOString();
  const m = { ...prev, laterality: lat, note, by: user.id, by_name: who, at, version: (prev.version || 0) + 1,
    history: [...(prev.history || []), ...(prev.status ? [{ status: prev.status, laterality: prev.laterality, by_name: prev.by_name, at: prev.at, note: prev.note, version: prev.version }] : [])].slice(-10) };
  if (latChanged) {
    // Lateralitas berubah: status fisik gugur, rencana digital kembali draf, verifikasi ulang wajib
    m.status = null; m.physical = null; m.reverify = true;
    if (m.plan) m.plan = { ...m.plan, status: 'DRAFT' };
  } else if (status === 'PHYSICAL_PERFORMED') {
    m.status = 'PHYSICAL_PERFORMED'; m.physical = { performed_by: user.id, performed_by_name: who, performed_at: at };
  } else if (status === 'PHYSICAL_VERIFIED') {
    m.status = 'PHYSICAL_VERIFIED'; m.physical = { ...(prev.physical || {}), verified_by: user.id, verified_by_name: who, verified_at: at }; m.reverify = false;
  } else m.status = status;
  await tx([[`UPDATE orms.procedure SET marking = $2, laterality = $3, status = CASE WHEN status = 'PLANNED' AND $4 THEN 'VERIFIED' ELSE status END, updated_at = now() WHERE procedure_id = $1`,
    [p.procedure_id, JSON.stringify(m), lat, m.status === 'PHYSICAL_VERIFIED']],
    evQ({ case_id: k.case_id, procedure_id: p.procedure_id, encounter_id: k.encounter_id, type: 'MARKING_SAVED', actor: user.id, note: note || null, payload: { status: m.status, laterality: lat, version: m.version, reverify: !!m.reverify } })]);
  return { ok: true, reverify: !!m.reverify };
}
export async function addProcedure(user, b, c) {
  if (!(c(MENU.manage, 'write') || c(MENU.periop, 'write'))) fail('Tidak berwenang.', 403);
  const k = await getCase(b.case_id);
  if (['SIGNED_OUT', 'RECOVERY', 'COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status)) fail('Prosedur tidak dapat ditambahkan setelah Sign Out.', 409);
  const [p] = cleanProcs([b]);
  if (p.operator_id) {
    const hit = await one(`SELECT k.number FROM orms.procedure x JOIN orms.surgical_case k USING (case_id) WHERE x.operator_id = $1 AND k.case_id <> $2 AND k.status = ANY($3)
      AND tstzrange(k.scheduled_start, k.scheduled_end) && tstzrange($4::timestamptz, $5::timestamptz)`, [p.operator_id, k.case_id, ACTIVE_CASE, k.scheduled_start, k.scheduled_end]);
    if (hit && !b.override) fail(`Operator terjadwal di ${hit.number} pada jam yang sama.`, 409, { code: 'ORMS-CONFLICT', conflicts: [{ kind: 'operator', level: 'block', text: `Operator terjadwal di ${hit.number}.` }] });
  }
  const seq = Number((await one(`SELECT COALESCE(max(seq),0)+1 AS n FROM orms.procedure WHERE case_id = $1`, [k.case_id])).n);
  const inRoom = IN_ROOM.includes(k.status);
  if (inRoom && txt(b.reason).length < 5) fail('Penambahan prosedur saat operasi wajib beralasan; lakukan verifikasi ulang tim.', 400, { field: 'reason' });
  const id = randomUUID();
  await tx([[`INSERT INTO orms.procedure (procedure_id, case_id, seq, code, name, specialty, region, laterality, operator_id, est_minutes) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
    [id, k.case_id, seq, p.code, p.name, p.specialty, p.region, p.laterality, p.operator_id, p.est_minutes]],
    evQ({ case_id: k.case_id, procedure_id: id, encounter_id: k.encounter_id, type: 'PROCEDURE_ADDED', actor: user.id, note: txt(b.reason, 500) || null, payload: { name: p.name, seq } })]);
  return { procedure_id: id };
}

/* Transisi sesi dengan hard-stop keselamatan */
export async function advance(user, b, c) {
  const k = await periopCase(user, b, c); lockQ(k, b);
  const step = b.step;
  const at = b.at ? localTs(b.at) || new Date() : new Date();
  if (+at > Date.now() + 5 * 60000) fail('Waktu kejadian tidak boleh di masa depan.', 400, { field: 'at' });
  const times = { ...(k.times || {}) };
  const procs = await q(`SELECT * FROM orms.procedure WHERE case_id = $1 ORDER BY seq`, [k.case_id]);
  const cls = Object.fromEntries((await q(`SELECT * FROM orms.checklist WHERE case_id = $1`, [k.case_id])).map(x => [x.phase, x]));
  const qs = []; let to = k.status; let type = null; const payload = {};
  if (step === 'in_or') {
    if (!['CONFIRMED', 'PREPARATION'].includes(k.status)) fail('Status case tidak sesuai.', 409);
    const [consent, lab, kits] = await Promise.all([consentState([k.encounter_id]), labState([k.encounter_id]), kitsFor([k.request_id])]);
    const ready = readinessOf(k, { consent, lab, procs, kit: kitSummary(kits[k.request_id] || [], k.prep?._kit) });
    const missing = ready.items.filter(i => i.critical && i.state !== 'ok' && i.state !== 'na');
    if (missing.length) {
      const consentMissing = missing.some(i => i.key.startsWith('consent'));
      if (!b.exception) fail(`Persiapan belum lengkap: ${missing.map(i => i.label).join(', ')}.`, 409, { code: 'ORMS-NOT-READY', missing });
      if (k.urgency !== 'EMERGENCY' && consentMissing) fail('Pengecualian consent hanya untuk case emergensi (cito).', 403);
      if (txt(b.reason).length < 10) fail('Pengecualian wajib beralasan (min. 10 karakter).', 400, { field: 'reason' });
      qs.push(evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'EMERGENCY_EXCEPTION', actor: user.id, note: txt(b.reason, 500), payload: { missing: missing.map(i => i.key) } }));
    }
    to = 'IN_OR'; type = 'PATIENT_IN_OR'; times.in_or = at;
  } else if (step === 'anesthesia_start') {
    if (!['SIGNED_IN', 'IN_PROCEDURE'].includes(k.status)) fail('Induksi dicatat setelah Sign In.', 409);
    type = 'ANESTHESIA_START'; times.anesthesia_start = at;
  } else if (step === 'proc_start' || step === 'proc_end' || step === 'proc_skip') {
    const p = procs.find(x => x.procedure_id === b.procedure_id); if (!p) fail('Prosedur tidak ditemukan.', 404);
    if (step === 'proc_start') {
      if (cls.TIME_OUT?.status !== 'DONE') fail('Time Out wajib selesai sebelum insisi.', 409, { code: 'ORMS-TIMEOUT' });
      if (['RIGHT', 'LEFT', 'BILATERAL'].includes(p.laterality) && p.marking?.status !== 'PHYSICAL_VERIFIED') fail(`Lokasi ${p.name} (${p.laterality}) belum diverifikasi penandaan fisiknya.`, 409, { code: 'ORMS-MARKING' });
      if (!['PLANNED', 'VERIFIED'].includes(p.status)) fail('Prosedur sudah dimulai/selesai.', 409);
      if (p.operator_id) {
        const busy = procs.find(x => x.procedure_id !== p.procedure_id && x.operator_id === p.operator_id && x.status === 'IN_PROGRESS');
        if (busy) fail('Operator yang sama sedang mengerjakan prosedur lain di case ini.', 409);
      }
      qs.push([`UPDATE orms.procedure SET status = 'IN_PROGRESS', started_at = $2, updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, at]]);
      type = 'PROCEDURE_START'; to = 'IN_PROCEDURE'; times.first_incision ||= at;
    } else if (step === 'proc_end') {
      if (p.status !== 'IN_PROGRESS') fail('Prosedur belum dimulai.', 409);
      qs.push([`UPDATE orms.procedure SET status = 'COMPLETED', ended_at = $2, updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, at]]);
      type = 'PROCEDURE_END'; times.last_close = at;
    } else {
      if (!['PLANNED', 'VERIFIED'].includes(p.status)) fail('Hanya prosedur yang belum dimulai.', 409);
      if (txt(b.reason).length < 5) fail('Alasan prosedur tidak dikerjakan wajib diisi.', 400, { field: 'reason' });
      qs.push([`UPDATE orms.procedure SET status = 'NOT_PERFORMED', status_reason = $2, updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, txt(b.reason, 500)]]);
      type = 'PROCEDURE_NOT_PERFORMED';
    }
    payload.procedure = p.name; qs.push(evQ({ case_id: k.case_id, procedure_id: p.procedure_id, encounter_id: k.encounter_id, type, at, actor: user.id, note: txt(b.reason, 500) || null, payload }));
    type = null;
  } else if (step === 'out_or') {
    if (k.status !== 'SIGNED_OUT') fail('Sign Out wajib selesai sebelum pasien keluar kamar operasi.', 409);
    to = 'RECOVERY'; type = 'OUT_OF_OR'; times.out_or = at; times.anesthesia_end ||= at;
  } else fail('Langkah tidak dikenal.');
  if (type) qs.push(evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type, at, actor: user.id, payload }));
  qs.push([`UPDATE orms.surgical_case SET status = $2, times = $3, version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, to, JSON.stringify(times)]]);
  await tx(qs);
  return { ok: true, status: to };
}

export async function saveChecklist(user, b, c) {
  const k = await periopCase(user, b, c);
  const phase = pick(b.phase, PHASES, null); if (!phase) fail('Fase checklist tidak valid.');
  const def = CHECKLIST[phase];
  const prev = await one(`SELECT * FROM orms.checklist WHERE case_id = $1 AND phase = $2`, [k.case_id, phase]);
  if (prev?.status === 'DONE') fail(`${def.label} sudah diselesaikan dan dikunci.`, 409);
  const name = await me(user); const at = new Date().toISOString();
  const items = { ...(prev?.items || {}) };
  for (const [key] of def.items) if (b.items && key in b.items) { const v = !!b.items[key]; if (!!items[key]?.v !== v) items[key] = { v, by: user.id, by_name: name, at }; }
  const complete = !!b.complete;
  const qs = [];
  if (complete) {
    const idx = PHASES.indexOf(phase);
    if (idx > 0) { const before = await one(`SELECT status FROM orms.checklist WHERE case_id = $1 AND phase = $2`, [k.case_id, PHASES[idx - 1]]); if (before?.status !== 'DONE') fail(`${CHECKLIST[PHASES[idx - 1]].label} harus selesai lebih dulu.`, 409); }
    const miss = def.items.filter(([key, , req]) => req && !items[key]?.v);
    if (miss.length) fail(`Item wajib belum dikonfirmasi: ${miss.map(x => x[1]).join('; ')}.`, 409, { code: 'ORMS-CHECKLIST', missing: miss.map(x => x[0]) });
    if (phase === 'SIGN_IN' && !['IN_OR', 'SIGNED_IN'].includes(k.status)) fail('Catat "Pasien masuk kamar operasi" sebelum Sign In.', 409);
    if (phase === 'TIME_OUT') {
      const procs = await q(`SELECT name, laterality, marking FROM orms.procedure WHERE case_id = $1 AND status NOT IN ('NOT_PERFORMED','ABORTED')`, [k.case_id]);
      const bad = procs.filter(p => ['RIGHT', 'LEFT', 'BILATERAL'].includes(p.laterality) && (p.marking?.status !== 'PHYSICAL_VERIFIED' || p.marking?.laterality !== p.laterality));
      if (bad.length) fail(`Hard-stop lateralitas: ${bad.map(p => p.name).join(', ')} belum terverifikasi/berbeda dengan rencana. Klarifikasi sebelum Time Out.`, 409, { code: 'ORMS-LATERALITY' });
    }
    if (phase === 'SIGN_OUT') {
      const open = await one(`SELECT count(*)::int AS n FROM orms.procedure WHERE case_id = $1 AND status IN ('PLANNED','VERIFIED','IN_PROGRESS')`, [k.case_id]);
      if (open.n) fail('Masih ada prosedur yang belum selesai / belum ditandai tidak dikerjakan.', 409);
    }
    const to = { SIGN_IN: 'SIGNED_IN', TIME_OUT: 'IN_PROCEDURE', SIGN_OUT: 'SIGNED_OUT' }[phase];
    qs.push([`UPDATE orms.surgical_case SET status = $2, version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, to]]);
    qs.push(evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: phase, actor: user.id, note: txt(b.note, 500) || null }));
  }
  qs.unshift([`INSERT INTO orms.checklist (case_id, phase, items, note, status, completed_by, completed_at) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (case_id, phase) DO UPDATE SET items = EXCLUDED.items, note = EXCLUDED.note, status = EXCLUDED.status, completed_by = EXCLUDED.completed_by, completed_at = EXCLUDED.completed_at, updated_at = now()`,
    [k.case_id, phase, JSON.stringify(items), txt(b.note, 1000), complete ? 'DONE' : 'DRAFT', complete ? user.id : null, complete ? new Date() : null]]);
  await tx(qs);
  return { ok: true };
}

const REPORT_KEYS = ['pre_dx', 'post_dx', 'findings', 'technique', 'complications', 'blood_loss', 'implants', 'specimens', 'drains', 'plan'];
export async function saveReport(user, b, c) {
  const k = await periopCase(user, { ...b, _allowClosed: true }, c);
  const p = await one(`SELECT * FROM orms.procedure WHERE procedure_id = $1 AND case_id = $2`, [b.procedure_id, k.case_id]); if (!p) fail('Prosedur tidak ditemukan.', 404);
  if (p.report_status === 'SIGNED') {
    const reason = txt(b.reason, 500), text = txt(b.addendum, 4000);
    if (!text || reason.length < 5) fail('Laporan sudah ditandatangani — koreksi melalui addendum dengan alasan.', 409, { code: 'ORMS-SIGNED' });
    const add = [...(p.addenda || []), { text, reason, by: user.id, by_name: await me(user), at: new Date().toISOString() }];
    await tx([[`UPDATE orms.procedure SET addenda = $2, updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, JSON.stringify(add)]],
      evQ({ case_id: k.case_id, procedure_id: p.procedure_id, encounter_id: k.encounter_id, type: 'REPORT_ADDENDUM', actor: user.id, note: reason })]);
    return { ok: true };
  }
  const report = { ...(p.report || {}) };
  for (const key of REPORT_KEYS) if (b.report && key in b.report) report[key] = txt(b.report[key], 6000);
  const qs = [[`UPDATE orms.procedure SET report = $2, report_status = 'DRAFT', updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, JSON.stringify(report)]]];
  if (b.sign) {
    if (p.operator_id && p.operator_id !== user.id) fail('Laporan prosedur ditandatangani oleh operatornya sendiri.', 403, { code: 'ORMS-OPERATOR' });
    if (!['COMPLETED', 'ABORTED'].includes(p.status)) fail('Laporan ditandatangani setelah prosedur selesai.', 409);
    if (!report.findings || !report.technique || !report.post_dx) fail('Diagnosis pascabedah, temuan, dan teknik wajib diisi sebelum tanda tangan.', 400);
    const u = await one(`SELECT password_hash FROM users WHERE id = $1`, [user.id]);
    if (!b.password || !u || !verifyPassword(String(b.password), u.password_hash)) fail('Password tidak sesuai. Tanda tangan dibatalkan.', 401, { code: 'ORMS-AUTH', field: 'password' });
    qs[0] = [`UPDATE orms.procedure SET report = $2, report_status = 'SIGNED', signed_by = $3, signed_at = now(), operator_id = COALESCE(operator_id, $3), updated_at = now() WHERE procedure_id = $1`, [p.procedure_id, JSON.stringify(report), user.id]];
    qs.push(evQ({ case_id: k.case_id, procedure_id: p.procedure_id, encounter_id: k.encounter_id, type: 'REPORT_SIGNED', actor: user.id, payload: { procedure: p.name } }),
      ehrQ(user.id, k.encounter_id, k.patient_id, p.procedure_id, 'OPERATIVE_REPORT_SIGNED', { procedure: p.name, case: k.number }));
  }
  await tx(qs);
  return { ok: true };
}

export async function addPacu(user, b, c) {
  const k = await periopCase(user, b, c);
  if (k.status !== 'RECOVERY') fail('Observasi PACU dicatat setelah pasien keluar kamar operasi.', 409);
  const o = { at: (b.at ? localTs(b.at) : null)?.toISOString() || new Date().toISOString(), by: user.id, by_name: await me(user) };
  for (const [key] of ALDRETE) { const v = Number(b.scores?.[key]); if (![0, 1, 2].includes(v)) fail('Lengkapi semua komponen skor Aldrete.', 400, { field: key }); o[key] = v; }
  o.pain = int(b.pain, 0, 10, null); o.ponv = !!b.ponv; o.sbp = int(b.sbp, 30, 300, null); o.hr = int(b.hr, 20, 250, null); o.spo2_val = int(b.spo2_val, 50, 100, null); o.note = txt(b.note, 500);
  o.total = aldreteTotal(o);
  const list = [...(k.pacu || []), o].slice(-48);
  await tx([[`UPDATE orms.surgical_case SET pacu = $2, times = times || jsonb_build_object('pacu_in', COALESCE(times->>'pacu_in', $3)), version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, JSON.stringify(list), o.at]],
    evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'PACU_SCORE', at: o.at, actor: user.id, payload: { total: o.total, pain: o.pain } })]);
  return { ok: true, total: o.total };
}
export async function handover(user, b, c) {
  const k = await periopCase(user, b, c);
  if (k.status !== 'RECOVERY') fail('Serah terima dilakukan dari fase pemulihan.', 409);
  const last = (k.pacu || []).at(-1);
  const toUnit = pick(b.to_unit, ['RWI', 'ICU', 'HCU', 'ODC', 'RJ', 'IGD'], null); if (!toUnit) fail('Pilih unit penerima.', 400, { field: 'to_unit' });
  if (!['ICU', 'HCU'].includes(toUnit)) {
    if (!last) fail('Belum ada observasi pemulihan (skor Aldrete).', 409, { code: 'ORMS-PACU' });
    if (last.total < ALDRETE_OK && txt(b.reason).length < 10) fail(`Skor Aldrete terakhir ${last.total}/10 (< ${ALDRETE_OK}). Pindah ke ruangan memerlukan alasan klinis tertulis, atau pilih ICU/HCU.`, 409, { code: 'ORMS-ALDRETE', field: 'reason' });
  }
  const receiver = txt(b.receiver, 120); if (receiver.length < 3) fail('Nama petugas penerima wajib diisi.', 400, { field: 'receiver' });
  const h = { to_unit: toUnit, receiver, summary: txt(b.summary, 3000), instructions: txt(b.instructions, 3000), risks: txt(b.risks, 1000), reason: txt(b.reason, 500) || null,
    by: user.id, by_name: await me(user), at: new Date().toISOString(), aldrete: last?.total ?? null };
  const times = { ...(k.times || {}), pacu_out: h.at };
  const remaining = await one(`SELECT count(*)::int AS n FROM orms.surgical_case WHERE sce_id = $1 AND case_id <> $2 AND status = ANY($3)`, [k.sce_id, k.case_id, ACTIVE_CASE]);
  const reqOpen = await one(`SELECT count(*)::int AS n FROM orms.request WHERE encounter_id = $1 AND status IN ('SUBMITTED','CLARIFICATION','ACCEPTED')`, [k.encounter_id]);
  await tx([[`UPDATE orms.surgical_case SET handover = $2, times = $3, status = 'COMPLETED', version = version + 1, updated_at = now() WHERE case_id = $1`, [k.case_id, JSON.stringify(h), JSON.stringify(times)]],
    ...(k.request_id ? [[`UPDATE orms.request SET status = 'DONE', updated_at = now() WHERE request_id = $1`, [k.request_id]]] : []),
    // SCE tetap terbuka bila masih ada case/permintaan lanjutan (blueprint 4.2 langkah 13)
    ...(!remaining.n && !reqOpen.n ? [[`UPDATE orms.sce SET status = 'CLOSED', closed_at = now(), closed_by = $2 WHERE sce_id = $1`, [k.sce_id, user.id]]] : []),
    evQ({ case_id: k.case_id, encounter_id: k.encounter_id, type: 'HANDOVER', actor: user.id, payload: { to_unit: toUnit, receiver } }),
    ehrQ(user.id, k.encounter_id, k.patient_id, k.case_id, 'SURGERY_HANDOVER', { case: k.number, to_unit: toUnit })]);
  return { ok: true };
}

/* ---------- Menu Jadwal Operasi: command center, antrean, planner, kamar ---------- */
export async function rooms() { return q(`SELECT r.*, f.name AS facility_name FROM orms.room r LEFT JOIN orms.facility f ON f.code = r.facility ORDER BY f.sort NULLS LAST, r.sort, r.code`); }
export async function facilities() { return q(`SELECT code, name, note, status FROM orms.facility ORDER BY sort, code`).catch(() => []); }
export async function board(user, c, { day, facility = '' } = {}) {
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day || '') ? day : ymd();
  const from = new Date(`${d}T00:00:00+07:00`), to = new Date(+from + 86400000);
  const [allRooms, allCases, queue, allEvents, fac] = await Promise.all([
    rooms(),
    q(`${CASE_SQL} WHERE (k.scheduled_start < $2 AND k.scheduled_end >= $1) OR (k.status = ANY($3) AND k.scheduled_start < $2 AND $1 <= now() AND now() < $2) ORDER BY k.scheduled_start`, [from, to, ['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT', 'RECOVERY']]),
    queueList(user, c, { status: 'open' }),
    q(`SELECT e.event_type, e.occurred_at, e.note, k.number, k.room_code, ${userName('e.actor_id')} AS actor_name FROM orms.event e LEFT JOIN orms.surgical_case k ON k.case_id = e.case_id
       WHERE e.occurred_at >= $1 AND e.occurred_at < $2 AND e.case_id IS NOT NULL ORDER BY e.occurred_at DESC LIMIT 60`, [from, to]),
    facilities(),
  ]);
  // Satu antrean lintas gedung (blueprint v2 UC-05); filter gedung hanya membatasi kamar, case & aktivitas yang ditampilkan.
  const fcode = fac.some(f => f.code === facility) ? facility : '';
  const rm = fcode ? allRooms.filter(r => r.facility === fcode) : allRooms;
  const inFac = code => !fcode || rm.some(r => r.code === code);
  const cases = allCases.filter(k => inFac(k.room_code));
  const events = allEvents.filter(e => inFac(e.room_code)).slice(0, 25);
  const encs = [...new Set(cases.map(k => k.encounter_id))];
  const [consent, lab, b, kitMap] = await Promise.all([consentState(encs), labState(encs), bundle(cases), kitsFor(cases.map(k => k.request_id))]);
  const now = Date.now();
  const list = cases.map(k => {
    const procs = b.procs[k.case_id] || [];
    const kit = kitSummary(kitMap[k.request_id] || [], k.prep?._kit);
    const ready = readinessOf(k, { consent, lab, procs, kit });
    const late = ['CONFIRMED', 'PREPARATION'].includes(k.status) && now > +new Date(k.scheduled_start) + 15 * 60000;
    const startDelay = k.times?.in_or ? Math.round((new Date(k.times.in_or) - new Date(k.scheduled_start)) / 60000) : null;
    return { ...k, kit: { rx: kit.rx, gear_done: kit.gear_done, gear_total: kit.gear_total, drug_state: kit.drug_state, cito: kit.cito }, procedures: procs, checklists: (b.checklists[k.case_id] || []).map(x => ({ phase: x.phase, status: x.status })), readiness: { done: ready.done, total: ready.total, ready: ready.ready, pct: ready.pct, missing: ready.items.filter(i => i.critical && i.state !== 'ok' && i.state !== 'na').map(i => i.label) },
      late, delay: late ? Math.round((now - new Date(k.scheduled_start)) / 60000) : startDelay > 15 ? startDelay : 0 };
  });
  const alerts = [];
  for (const k of list) {
    if (['CANCELLED', 'ABORTED', 'COMPLETED'].includes(k.status)) continue;
    const mins = (new Date(k.scheduled_start) - now) / 60000;
    if (k.late) alerts.push({ level: 'warn', text: `${k.number} (${k.room_code}) terlambat ${k.delay} mnt dari jadwal.`, case_id: k.case_id });
    if (['CONFIRMED', 'PREPARATION'].includes(k.status) && mins < 120 && !k.readiness.ready) alerts.push({ level: mins < 30 ? 'bad' : 'warn', text: `${k.number}: belum siap — ${k.readiness.missing.slice(0, 3).join(', ')}${k.readiness.missing.length > 3 ? '…' : ''}.`, case_id: k.case_id });
    if (k.urgency === 'EMERGENCY' && ['CONFIRMED', 'PREPARATION'].includes(k.status)) alerts.push({ level: 'bad', text: `Case cito ${k.number} menunggu masuk kamar.`, case_id: k.case_id });
    if (['ICU', 'HCU'].includes(k.destination) && !k.prep?.bed?.v && !['RECOVERY'].includes(k.status)) alerts.push({ level: 'warn', text: `${k.number}: bed ${k.destination} pascaoperasi belum dikonfirmasi.`, case_id: k.case_id });
  }
  for (const r of queue.rows.filter(r => r.urgency === 'EMERGENCY')) alerts.unshift({ level: 'bad', text: `Permintaan cito ${r.number} (${r.source}) belum dijadwalkan.`, request_id: r.request_id });
  const act = s => list.filter(k => s.includes(k.status)).length;
  const kpi = { total: list.filter(k => !['CANCELLED'].includes(k.status)).length, waiting: queue.rows.length, ready: list.filter(k => ['CONFIRMED', 'PREPARATION'].includes(k.status) && k.readiness.ready).length,
    in_or: act(IN_ROOM), pacu: act(['RECOVERY']), done: act(['COMPLETED']), delay: list.filter(k => k.delay > 15).length, emergency: list.filter(k => k.urgency === 'EMERGENCY' && k.status !== 'CANCELLED').length + queue.rows.filter(r => r.urgency === 'EMERGENCY').length,
    cancelled: act(['CANCELLED', 'ABORTED']) };
  const roomState = rm.filter(r => r.kind === 'OR').map(r => {
    const mine = list.filter(k => k.room_code === r.code && !['CANCELLED'].includes(k.status));
    const cur = mine.find(k => IN_ROOM.includes(k.status));
    const lastOut = mine.filter(k => k.times?.out_or).sort((a, z) => new Date(z.times.out_or) - new Date(a.times.out_or))[0];
    const turnover = !cur && lastOut && now - new Date(lastOut.times.out_or) < (r.turnover_min || 0) * 60000;
    const next = mine.filter(k => ['CONFIRMED', 'PREPARATION'].includes(k.status)).sort((a, z) => new Date(a.scheduled_start) - new Date(z.scheduled_start))[0];
    const booked = mine.reduce((n, k) => n + (new Date(k.scheduled_end) - new Date(k.scheduled_start)) / 60000, 0);
    const [oh, om] = String(r.open_time).split(':').map(Number), [ch, cm] = String(r.close_time).split(':').map(Number);
    const avail = Math.max(60, (ch * 60 + cm) - (oh * 60 + om));
    return { code: r.code, name: r.name, facility: r.facility, facility_name: r.facility_name, status: r.status, specialty: r.specialty, emergency_ready: r.emergency_ready, state: r.status !== 'ACTIVE' ? 'MAINTENANCE' : cur ? cur.status : turnover ? 'TURNOVER' : next ? 'READY' : 'IDLE',
      current: cur ? { case_id: cur.case_id, number: cur.number } : null, next: next ? { case_id: next.case_id, number: next.number, at: next.scheduled_start } : null, cases: mine.length, util: Math.min(100, Math.round((booked / avail) * 100)) };
  });
  const pacuBeds = list.filter(k => k.status === 'RECOVERY').length;
  return { day: d, facility: fcode, facilities: fac, rooms: rm, allRooms, roomState, cases: list, queue: queue.rows.slice(0, 50), events, alerts: alerts.slice(0, 20), kpi, pacu: { occupied: pacuBeds },
    can: { manage: c(MENU.manage, 'write'), override: c(MENU.override, 'write'), room: c(MENU.room, 'write'), periop: c(MENU.periop, 'write') } };
}
export async function queueList(user, c, { status = 'open', source = '', urgency = '', q: term = '' } = {}) {
  const st = status === 'open' ? ['SUBMITTED', 'CLARIFICATION', 'ACCEPTED'] : status === 'clarify' ? ['CLARIFICATION'] : status === 'closed' ? ['REJECTED', 'CANCELLED', 'SCHEDULED', 'DONE'] : ['SUBMITTED', 'CLARIFICATION', 'ACCEPTED', 'SCHEDULED'];
  const rows = await q(`${REQ_SQL} WHERE r.status = ANY($1) AND ($2 = '' OR r.source = $2) AND ($3 = '' OR r.urgency = $3)
      AND ($4 = '' OR p.full_name ILIKE '%' || $4 || '%' OR p.mrn ILIKE $4 || '%' OR r.number ILIKE '%' || $4 || '%' OR r.procedures::text ILIKE '%' || $4 || '%')
    ORDER BY array_position(ARRAY['EMERGENCY','URGENT','SEMI','ELECTIVE']::varchar[], r.urgency), COALESCE(r.target_date, r.created_at::date), r.created_at LIMIT 150`,
    [st, pick(source, ['RWJ', 'IGD', 'RWI'], ''), pick(urgency, Object.keys(URGENCY), ''), txt(term, 60)]);
  const encs = [...new Set(rows.map(r => r.encounter_id))];
  const [consent, lab] = await Promise.all([consentState(encs), labState(encs)]);
  const now = Date.now();
  return { rows: rows.map(r => {
    const ready = readinessOf({ ...r, anesthesia_type: r.anesthesia_plan }, { consent, lab, procs: (r.procedures || []).map(p => ({ laterality: p.laterality })) });
    const items = ready.items.filter(i => ['consent', 'consent_anes', 'preanesth', 'lab', 'marking'].includes(i.key));
    return { ...r, wait_h: Math.round((now - new Date(r.submitted_at || r.created_at)) / 3600000), readiness: items };
  }), can: { manage: c(MENU.manage, 'write') } };
}
export async function roomSave(user, b, c) {
  if (!c(MENU.room, 'write')) fail('Pengaturan kamar hanya untuk admin IBS.', 403);
  const code = txt(b.code, 12).toUpperCase(); if (!/^[A-Z0-9-]{2,12}$/.test(code)) fail('Kode kamar 2–12 karakter (huruf, angka, -).', 400, { field: 'code' });
  const t = v => (/^\d{2}:\d{2}$/.test(v || '') ? v : null);
  const fac = await facilities();
  const facility = fac.find(f => f.code === b.facility)?.code; if (!facility) fail('Pilih gedung (facility) kamar.', 400, { field: 'facility' });
  await q(`INSERT INTO orms.room (code, name, kind, specialty, open_time, close_time, turnover_min, emergency_ready, status, note, sort, updated_by, facility)
    VALUES ($1,$2,$3,$4,COALESCE($5,'07:00'),COALESCE($6,'21:00'),$7,$8,$9,$10,$11,$12,$13)
    ON CONFLICT (code) DO UPDATE SET facility = EXCLUDED.facility, name = EXCLUDED.name, kind = EXCLUDED.kind, specialty = EXCLUDED.specialty, open_time = COALESCE($5, orms.room.open_time), close_time = COALESCE($6, orms.room.close_time),
      turnover_min = EXCLUDED.turnover_min, emergency_ready = EXCLUDED.emergency_ready, status = EXCLUDED.status, note = EXCLUDED.note, sort = EXCLUDED.sort, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [code, txt(b.name, 80) || code, pick(b.kind, ['OR', 'PACU'], 'OR'), txt(b.specialty, 80), t(b.open_time), t(b.close_time), int(b.turnover_min, 0, 240, 30), !!b.emergency_ready,
      pick(b.status, ['ACTIVE', 'MAINTENANCE', 'INACTIVE'], 'ACTIVE'), txt(b.note, 300) || null, int(b.sort, 0, 999, 50), user.id, facility]);
  return { ok: true };
}
export async function caseDetail(user, id, c) {
  const k = await getCase(id);
  return episode(user, k.encounter_id, c).then(e => ({ ...e, focus: id }));
}
/* Mutu 30 hari (blueprint bab 13) — agregat, tanpa data individu */
export async function quality(days = 30) {
  const n = [7, 30, 90].includes(Number(days)) ? Number(days) : 30;
  const r = await one(`WITH k AS (SELECT * FROM orms.surgical_case WHERE scheduled_start >= now() - make_interval(days => $1::int) AND scheduled_start < now() + interval '1 day'),
    first AS (SELECT DISTINCT ON (room_code, (scheduled_start AT TIME ZONE 'Asia/Jakarta')::date) * FROM k WHERE status <> 'CANCELLED' ORDER BY room_code, (scheduled_start AT TIME ZONE 'Asia/Jakarta')::date, scheduled_start)
    SELECT (SELECT count(*) FROM k WHERE status <> 'CANCELLED')::int AS volume,
      (SELECT count(*) FROM k WHERE status IN ('CANCELLED','ABORTED'))::int AS cancelled, (SELECT count(*) FROM k)::int AS scheduled,
      (SELECT count(*) FROM first WHERE times ? 'in_or')::int AS first_n,
      (SELECT count(*) FROM first WHERE times ? 'in_or' AND (times->>'in_or')::timestamptz <= scheduled_start + interval '15 minutes')::int AS first_ontime,
      (SELECT count(*) FROM k WHERE status = 'COMPLETED')::int AS completed,
      (SELECT count(*) FROM k WHERE status = 'COMPLETED' AND (SELECT count(*) FROM orms.checklist c WHERE c.case_id = k.case_id AND c.status = 'DONE') = 3)::int AS who_full,
      (SELECT count(*) FROM orms.procedure x JOIN k USING (case_id) WHERE x.status = 'COMPLETED')::int AS proc_done,
      (SELECT count(*) FROM orms.procedure x JOIN k USING (case_id) WHERE x.status = 'COMPLETED' AND x.report_status = 'SIGNED')::int AS proc_signed,
      (SELECT round(avg(EXTRACT(EPOCH FROM (s.created_at - r.submitted_at)) / 3600)::numeric, 1) FROM k s JOIN orms.request r USING (request_id)) AS req_to_sched_h`, [n]);
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return { ...r, days: n, first_ontime_pct: pct(r.first_ontime, r.first_n), cancel_pct: pct(r.cancelled, r.scheduled), who_pct: pct(r.who_full, r.completed), report_pct: pct(r.proc_signed, r.proc_done) };
}
