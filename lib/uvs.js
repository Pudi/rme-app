import 'server-only';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, userUnits } from './worklist';
import { evaluate, eligibility, ageAt, levelOf, validateConfig, inputFromRow, PRIORITY } from './ews';

/* UVS-EWS — layanan server. Observasi tetap di cws.vital_sign (ditulis lib/cws.addVital); modul ini:
   konteks & eligibility, skor berversi, alert + routing PPA aktif + eskalasi berjenjang, monitor unit, analitik, rulebook. */

export const ROLE_LABEL = { TEAM_PPA: 'PPA tim asuhan', TEAM_ATTENDING: 'Dokter jaga/attending', DPJP: 'DPJP utama', CONSULTANT: 'DPJP konsultan', UNIT_STAFF: 'Staf unit', SUPERVISOR: 'Kepala ruang/supervisor', RRT: 'Tim respons cepat', FALLBACK: 'Penerima cadangan' };
const PR_RANK = { SEDANG: 1, TINGGI: 2, KRITIS: 3 };
const OPEN = `('NEW','SENT','ACKNOWLEDGED','IN_REVIEW','ACTIONED','ESCALATED')`;
const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);

export async function settings() {
  const rows = await q(`SELECT key, value, version FROM ews.setting`);
  const m = Object.fromEntries(rows.map(r => [r.key, r.value]));
  return { policy: m.policy || {}, routing: m.routing || {}, tick: m.tick || {}, versions: Object.fromEntries(rows.map(r => [r.key, r.version])) };
}
export async function master() {
  const rows = await q(`SELECT * FROM ews.parameter WHERE is_active ORDER BY sort`);
  return Object.fromEntries(rows.map(r => [r.code, { ...r, lo: r.lo == null ? null : Number(r.lo), hi: r.hi == null ? null : Number(r.hi), step: Number(r.step) }]));
}
/* Rule set: metadata semua versi + config. ACTIVE hanya yang berlaku pada waktu `at`. */
export async function rulesets(at = new Date()) {
  const rows = await q(`SELECT id, instrument, band_code, band_label, age_min_days, age_max_days, phase, version, version_label, status, config, effective_from, effective_to, approval_ref
    FROM ews.rule_set WHERE status <> 'RETIRED' ORDER BY instrument, band_code, version DESC`);
  const t = new Date(at);
  return rows.map(r => (r.status === 'ACTIVE' && ((r.effective_from && new Date(r.effective_from) > t) || (r.effective_to && new Date(r.effective_to) <= t)) ? { ...r, status: 'APPROVED' } : r));
}

/* Konteks klinis episode: umur saat observasi, lokasi/unit, status maternal eksplisit, instrumen sebelumnya */
export async function context(encounterId, at = new Date()) {
  const e = await one(`SELECT e.encounter_id, e.patient_id, e.encounter_class, e.service_type_code, e.status, p.birth_date, p.gender_code, p.full_name, p.mrn,
      (SELECT json_build_object('ward_id', w.ward_id, 'ward', w.name, 'care_type', w.care_type, 'bed', b.label, 'room', rm.code) FROM rwm.assignment a JOIN rwm.bed b USING (bed_id)
        JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id WHERE a.encounter_id = e.encounter_id AND a.status = 'active' ORDER BY a.started_at DESC LIMIT 1) AS loc
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id WHERE e.encounter_id = $1`, [encounterId]);
  if (!e) throw new WlError('Episode tidak ditemukan.', 404);
  const [pc, last, odx] = await Promise.all([
    one(`SELECT c.*, u.nama AS spo2_scale_by_name, cu.nama AS confirmed_by_name FROM ews.patient_context c LEFT JOIN users u ON u.id = c.spo2_scale_by LEFT JOIN users cu ON cu.id = c.confirmed_by WHERE c.encounter_id = $1`, [encounterId]),
    one(`SELECT ews_instrument FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' AND ews_instrument IS NOT NULL AND measured_at <= $2 ORDER BY measured_at DESC LIMIT 1`, [encounterId, new Date(at).toISOString()]),
    one(`SELECT code, display FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND code LIKE 'O%' ORDER BY rank = 'primary' DESC, created_at DESC LIMIT 1`, [encounterId]).catch(() => null),
  ]);
  /* v0.82.0: status maternal tersirat dari diagnosa kode O (bila belum diatur eksplisit di Konteks klinis). Tidak mengubah pilihan instrumen
     otomatis (agar skor tidak hilang karena transisi), tetapi ditampilkan sebagai saran dan mengaktifkan jaring pengaman hipertensi berat. */
  const derivedMaternal = !pc?.maternal_phase && e.gender_code === 'female' && odx
    ? { code: odx.code, display: odx.display, phase: /^O(8[0-4])/.test(odx.code) ? 'INTRAPARTUM' : /^O(8[5-9]|9[0-2])/.test(odx.code) ? 'POSTPARTUM' : 'ANTENATAL' } : null;
  const careType = e.loc?.care_type || (e.encounter_class === 'EMER' ? 'igd' : null);
  const unitKey = e.loc ? (e.loc.care_type === 'igd' ? `igd:${e.service_type_code || 'IGD'}` : `ri:${e.loc.ward_id}`) : e.encounter_class === 'EMER' ? `igd:${e.service_type_code || 'IGD'}` : e.encounter_class === 'AMB' ? `rj:${e.service_type_code}` : null;
  const age = ageAt(e.birth_date, at);
  return { e, pc, careType, unitKey, age, lastInstrument: last?.ews_instrument || null, derivedMaternal };
}
export async function evalContext(encounterId, at = new Date()) {
  const [ctx, rs, st, m] = await Promise.all([context(encounterId, at), rulesets(at), settings(), master()]);
  const elig = eligibility({ ageDays: ctx.age.days, ageYears: ctx.age.years, maternalPhase: ctx.pc?.maternal_phase, careType: ctx.careType,
    confirmed: ctx.pc?.instrument_confirmed, lastInstrument: ctx.lastInstrument }, rs, st.policy);
  return { ...ctx, elig, rulesets: rs, policy: st.policy, master: m, spo2Scale: ctx.pc?.spo2_scale || 1 };
}

/* Untuk form TTV di EHR: konteks + rule aktif (pratinjau klien memakai engine yang sama) + alert aktif */
export async function vitalContext(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  const c = await evalContext(encounterId);
  const alerts = await alertsQuery(`a.encounter_id = $1 AND a.status IN ${OPEN}`, [encounterId]);
  return {
    eligibility: { ...c.elig, ruleset: c.elig.ruleset ? pickRs(c.elig.ruleset) : null }, master: c.master, policy: c.policy,
    context: c.pc ? { maternal_phase: c.pc.maternal_phase, gestation_weeks: c.pc.gestation_weeks, spo2_scale: c.pc.spo2_scale, spo2_scale_reason: c.pc.spo2_scale_reason, spo2_scale_by_name: c.pc.spo2_scale_by_name,
      instrument_confirmed: c.pc.instrument_confirmed, confirmed_by_name: c.pc.confirmed_by_name, confirmed_at: c.pc.confirmed_at, history: c.pc.history } : { spo2_scale: 1 },
    age: c.age, care_type: c.careType, sex: c.e.gender_code, last_instrument: c.lastInstrument, alerts, derived_maternal: c.derivedMaternal,
    rulesets: c.rulesets.map(r => ({ id: r.id, instrument: r.instrument, band_code: r.band_code, band_label: r.band_label, status: r.status, version_label: r.version_label, age_min_days: r.age_min_days, age_max_days: r.age_max_days })),
  };
}
const pickRs = r => ({ id: r.id, instrument: r.instrument, band_code: r.band_code, band_label: r.band_label, version: r.version, version_label: r.version_label, config: r.config, approval_ref: r.approval_ref, status: r.status });

/* Skor resmi untuk observasi yang disimpan (dipanggil addVital). Mengembalikan kolom ews_* + info alert. */
export async function scoreObservation(encounterId, input, measured) {
  const c = await evalContext(encounterId, measured);
  const rs = c.elig.ruleset;
  let r;
  if (rs) r = evaluate(rs, input, { master: c.master, spo2Scale: c.spo2Scale });
  else r = { instrument: c.elig.instrument, band: c.elig.band, status: c.elig.status === 'OK' ? 'NOT_CONFIGURED' : c.elig.status, score: null, level: null, contributions: [], missing: [], invalid: [], singles: [] };
  const lv = rs && r.level ? levelOf(rs, r.level) : null;
  if (lv) r.level_info = { label: lv.label, tone: lv.tone, response: lv.response, freq_min: lv.freq_min, alert: lv.alert };
  r.eligibility = { status: c.elig.status, reason: c.elig.reason, note: c.elig.note };
  r.input = input;
  const nextDue = lv?.freq_min ? new Date(new Date(measured).getTime() + lv.freq_min * 60000).toISOString() : null;
  return { c, r, rs, lv, nextDue };
}

/* ================= Routing PPA aktif (bab 14.1) ================= */
export async function recipients(encounterId, unitKey, roles, routing) {
  const out = new Map();
  const add = (rows, role) => rows.forEach(x => { if (x.user_id && !out.has(x.user_id)) out.set(x.user_id, role); });
  const team = await q(`SELECT user_id, assignment_role FROM wl.provider_assignment WHERE encounter_id = $1 AND valid_to IS NULL`, [encounterId]);
  const byRole = r => team.filter(t => t.assignment_role === r);
  for (const role of roles) {
    if (role === 'TEAM_PPA') add(byRole('PPA'), role);
    else if (role === 'TEAM_ATTENDING') add(byRole('ATTENDING'), role);
    else if (role === 'DPJP') add(byRole('PRIMARY_DPJP'), role);
    else if (role === 'CONSULTANT') add(byRole('CONSULTANT'), role);
    else if (role === 'UNIT_STAFF' && unitKey) add(await unitMembers(unitKey), role);
    else if (role === 'SUPERVISOR') {
      add((routing.supervisor_users || []).map(user_id => ({ user_id })), role);
      if (unitKey) add(await q(`SELECT user_id FROM wl.user_unit_membership WHERE unit_key = $1 AND status = 'active' AND valid_from <= CURRENT_DATE AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
        AND care_role ~* '(kepala|karu|supervisor|kasie|katim)'`, [unitKey]), role);
    } else if (role === 'RRT') add((routing.rrt_users || []).map(user_id => ({ user_id })), role);
  }
  if (!out.size && routing.unit_staff_fallback !== false && unitKey) add(await unitMembers(unitKey), 'UNIT_STAFF');
  if (!out.size) add((routing.fallback_users || []).map(user_id => ({ user_id })), 'FALLBACK');
  if (!out.size) return [];
  const active = await q(`SELECT id FROM users WHERE id = ANY($1::int[]) AND active`, [[...out.keys()]]).catch(() => [...out.keys()].map(id => ({ id })));
  return active.map(u => ({ user_id: u.id, role: out.get(u.id) }));
}
const unitMembers = key => q(`SELECT user_id FROM wl.user_unit_membership WHERE unit_key = $1 AND status = 'active' AND valid_from <= CURRENT_DATE AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)`, [key]);
const rulesFor = (instrument, priority) => q(`SELECT * FROM ews.escalation_rule WHERE is_active AND priority = $2 AND instrument IN ($1, '*') ORDER BY (instrument = $1) DESC, tier`, [instrument || '*', priority])
  .then(rows => { const seen = new Set(); return rows.filter(r => !seen.has(r.tier) && seen.add(r.tier)); });
const due = min => (min ? new Date(Date.now() + min * 60000).toISOString() : null);
const notifyQ = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) VALUES ($1,$2,$3,$4)`, [userId, level, title, message]];
const evQ = (alertId, type, actor, tier, note, detail) => [`INSERT INTO ews.alert_event (alert_id, type, actor_id, tier, note, detail) VALUES ($1,$2,$3,$4,$5,$6)`, [alertId, type, actor, tier ?? null, note || null, detail ? JSON.stringify(detail) : null]];
const logQ = (actor, encounterId, patientId, alertId, action, detail) => [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'ews_alert',$4,$5,$6)`,
  [actor, encounterId, patientId, alertId, action, detail ? JSON.stringify(detail) : null]];
const where = c => [c.e.loc?.ward, c.e.loc ? `${c.e.loc.room || ''}/${c.e.loc.bed || ''}` : null].filter(Boolean).join(' · ') || 'Lokasi belum tercatat';

/* Buat / perbarui alert (dedup per episode + jenis + instrumen selama aktif; level naik → upgrade & kirim ulang) */
export async function raiseAlert({ c, kind = 'TRIGGER', instrument, level, priority, score, title, detail, vitalId = null, actor = null }) {
  const st = await settings();
  const key = `${c.e.encounter_id}:${kind}:${instrument || '-'}`;
  const cur = await one(`SELECT * FROM ews.alert WHERE dedup_key = $1 AND status NOT IN ('CLOSED','CANCELLED')`, [key]);
  if (cur && PR_RANK[priority] <= PR_RANK[cur.priority]) {
    await tx([evQ(cur.alert_id, 'REPEAT', actor, cur.tier, title, { vital_id: vitalId, score, level })]);
    return { alert_id: cur.alert_id, deduplicated: true };
  }
  const rules = await rulesFor(instrument, priority);
  const t1 = rules.find(r => r.tier === 1) || { tier: 1, roles: ['TEAM_PPA', 'TEAM_ATTENDING', 'DPJP'] };
  const rc = await recipients(c.e.encounter_id, c.unitKey, t1.roles, st.routing);
  const lvl = priority === 'KRITIS' ? 'danger' : priority === 'TINGGI' ? 'danger' : 'warning';
  const msg = `${c.e.mrn} · ${where(c)}. ${detail?.response || 'Buka Monitor EWS untuk menilai.'}`.slice(0, 480);
  const qs = [];
  let alertId;
  if (cur) { // upgrade prioritas
    alertId = cur.alert_id;
    qs.push([`UPDATE ews.alert SET priority = $2, level = $3, score = $4, title = $5, detail = $6, vital_id = COALESCE($7, vital_id), tier = 1, status = 'SENT', ack_due_at = $8, review_due_at = $9, updated_at = now() WHERE alert_id = $1`,
      [alertId, priority, level, score, title, JSON.stringify(detail || {}), vitalId, due(t1.ack_min), due(t1.review_min)]], evQ(alertId, 'UPGRADE', actor, 1, `${PRIORITY[cur.priority]} → ${PRIORITY[priority]}`, { score, level }));
  } else {
    const r = await one(`INSERT INTO ews.alert (encounter_id, patient_id, vital_id, kind, instrument, level, priority, score, title, detail, status, tier, ack_due_at, review_due_at, dedup_key, unit_key, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'SENT',1,$11,$12,$13,$14,$15) ON CONFLICT DO NOTHING RETURNING alert_id`,
      [c.e.encounter_id, c.e.patient_id, vitalId, kind, instrument, level, priority, score, title, JSON.stringify(detail || {}), due(t1.ack_min), due(t1.review_min), key, c.unitKey, actor]);
    if (!r) return raiseAlert({ c, kind, instrument, level, priority, score, title, detail, vitalId, actor });
    alertId = r.alert_id;
    qs.push(evQ(alertId, 'CREATED', actor, 1, title, { score, level, priority }), logQ(actor, c.e.encounter_id, c.e.patient_id, alertId, 'EWS_ALERT', { kind, priority, score, level }));
  }
  for (const x of rc) {
    qs.push([`INSERT INTO ews.alert_recipient (alert_id, user_id, role, tier) VALUES ($1,$2,$3,1) ON CONFLICT (alert_id, user_id) DO UPDATE SET sent_at = now(), ack_at = NULL, tier = 1`, [alertId, x.user_id, x.role]]);
    if (x.user_id !== actor) qs.push(notifyQ(x.user_id, lvl, `EWS ${PRIORITY[priority]}: ${title}`, msg));
  }
  qs.push(evQ(alertId, rc.length ? 'SENT' : 'NO_RECIPIENT', null, 1, rc.length ? `${rc.length} penerima: ${[...new Set(rc.map(x => ROLE_LABEL[x.role]))].join(', ')}` : 'Tidak ada PPA aktif/penerima cadangan — perlu tindak lanjut unit.', { recipients: rc }));
  await tx(qs);
  return { alert_id: alertId, recipients: rc.length };
}

/* Alert dari observasi tersimpan (dipanggil addVital setelah insert) */
export async function alertFromObservation(sc, vitalId, actor) {
  const { c, r, lv } = sc;
  if (!lv?.alert) return null;
  const parts = r.contributions.filter(x => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4).map(x => `${x.label} ${x.value}${x.unit ? ` ${x.unit}` : ''} (+${x.score})`);
  const title = `${r.instrument} ${r.score ?? `parsial ${r.partial}`} · ${lv.label}`;
  return raiseAlert({ c, kind: 'TRIGGER', instrument: r.instrument, level: r.level, priority: lv.alert, score: r.score ?? r.partial, title, vitalId, actor,
    detail: { response: lv.response, freq_min: lv.freq_min, status: r.status, contributors: parts, singles: r.singles, rule_set_id: r.rule_set_id, version: r.version } });
}

/* v0.82.0: jaring pengaman maternal — hipertensi berat pada kehamilan/nifas (TD ≥ 160/110) memicu alert TINGGI terlepas dari instrumen
   (NEWS2 tidak dirancang untuk kehamilan dan MEOWS bisa belum aktif). Status maternal: eksplisit (Konteks klinis) atau dari diagnosa kode O. */
export const MATERNAL_HTN = { sbp: 160, dbp: 110 };
export async function maternalSafety(sc, vitalId, actor) {
  const { c, r } = sc;
  const phase = c.pc?.maternal_phase || c.derivedMaternal?.phase;
  const sbp = Number(r.input?.sbp), dbp = Number(r.input?.dbp);
  if (!phase || !((sbp >= MATERNAL_HTN.sbp) || (dbp >= MATERNAL_HTN.dbp))) return null;
  return raiseAlert({ c, kind: 'CONCERN', instrument: 'MATERNAL', level: 'MATERNAL_HTN', priority: 'TINGGI', score: null, vitalId, actor,
    title: `Hipertensi berat pada pasien maternal (TD ${r.input.sbp ?? '-'}/${r.input.dbp ?? '-'})`,
    detail: { response: 'Lapor DPJP/SpOG segera; ulangi TD dalam 15 menit dan tatalaksana sesuai protokol preeklamsia berat (antihipertensi, MgSO4).',
      phase, source: c.pc?.maternal_phase ? 'konteks klinis' : `diagnosa ${c.derivedMaternal.code}` } });
}

/* Clinical concern (FR-011): eskalasi tanpa bergantung skor */
export const CONCERNS = [['GUT', 'Perasaan klinis "pasien tidak baik"'], ['FAMILY', 'Kekhawatiran pasien/keluarga/orang tua'], ['AIRWAY', 'Masalah jalan napas'], ['BREATH', 'Distres napas'],
  ['CIRC', 'Gangguan sirkulasi / perdarahan'], ['NEURO', 'Penurunan kesadaran / kejang'], ['PAIN', 'Nyeri tidak terkontrol'], ['OTHER', 'Lainnya']];
export async function raiseConcern(user, encounterId, b) {
  await authorizeEncounter(user, encounterId);
  const priority = PR_RANK[b.priority] ? b.priority : 'TINGGI';
  const cats = (Array.isArray(b.categories) ? b.categories : []).filter(x => CONCERNS.some(c => c[0] === x));
  const note = txt(b.note, 1000);
  if (!cats.length) throw new WlError('Pilih minimal satu jenis kekhawatiran.', 400, { field: 'categories' });
  if (note.length < 5) throw new WlError('Alasan clinical concern wajib diisi.', 400, { field: 'note' });
  const c = await evalContext(encounterId);
  const labels = cats.map(x => CONCERNS.find(c2 => c2[0] === x)[1]);
  return raiseAlert({ c, kind: 'CONCERN', instrument: null, level: 'CONCERN', priority, score: null, title: `Clinical concern: ${labels[0]}${labels.length > 1 ? ` +${labels.length - 1}` : ''}`, actor: user.id,
    detail: { categories: cats, labels, note, response: 'Eskalasi atas penilaian klinis PPA (tidak bergantung skor).', by: user.nama } });
}

/* ================= Aksi alert ================= */
async function alertForUser(user, alertId, access) {
  const a = await one(`SELECT * FROM ews.alert WHERE alert_id = $1`, [alertId]);
  if (!a) throw new WlError('Alert tidak ditemukan.', 404);
  const rc = await one(`SELECT 1 FROM ews.alert_recipient WHERE alert_id = $1 AND user_id = $2`, [alertId, user.id]);
  if (!rc) await authorizeEncounter(user, a.encounter_id);
  return a;
}
export async function alertAction(user, alertId, b) {
  const a = await alertForUser(user, alertId);
  if (['CLOSED', 'CANCELLED'].includes(a.status)) throw new WlError('Alert sudah ditutup.', 409);
  const qs = []; const act = b.action;
  const log = (action, d) => logQ(user.id, a.encounter_id, a.patient_id, a.alert_id, action, d);
  if (act === 'ack') {
    qs.push([`UPDATE ews.alert_recipient SET ack_at = COALESCE(ack_at, now()) WHERE alert_id = $1 AND user_id = $2`, [a.alert_id, user.id]],
      [`INSERT INTO ews.alert_recipient (alert_id, user_id, role, tier, ack_at) VALUES ($1,$2,'UNIT_STAFF',$3, now()) ON CONFLICT (alert_id, user_id) DO NOTHING`, [a.alert_id, user.id, a.tier]],
      [`UPDATE ews.alert SET status = CASE WHEN status IN ('NEW','SENT','ESCALATED') THEN 'ACKNOWLEDGED' ELSE status END, first_ack_at = COALESCE(first_ack_at, now()), ack_due_at = NULL, updated_at = now() WHERE alert_id = $1`, [a.alert_id]],
      evQ(a.alert_id, 'ACK', user.id, a.tier, 'Diterima (acknowledgment ≠ penyelesaian klinis)'), log('EWS_ACK'));
  } else if (act === 'review') {
    qs.push([`UPDATE ews.alert SET status = 'IN_REVIEW', first_ack_at = COALESCE(first_ack_at, now()), reviewed_at = COALESCE(reviewed_at, now()), ack_due_at = NULL, updated_at = now() WHERE alert_id = $1`, [a.alert_id]],
      [`UPDATE ews.alert_recipient SET ack_at = COALESCE(ack_at, now()) WHERE alert_id = $1 AND user_id = $2`, [a.alert_id, user.id]],
      evQ(a.alert_id, 'REVIEW', user.id, a.tier, 'Penilaian klinis dimulai'), log('EWS_REVIEW'));
  } else if (act === 'respond') {
    const r = { assessment: txt(b.assessment, 2000), action: txt(b.action_taken, 2000), plan: txt(b.plan, 2000), communication: txt(b.communication, 500), disposition: txt(b.disposition, 40), monitor_min: Number(b.monitor_min) || null };
    if (r.assessment.length < 3 || r.action.length < 3) throw new WlError('Asesmen dan tindakan wajib diisi.', 400, { field: 'assessment' });
    qs.push([`UPDATE ews.alert SET status = 'ACTIONED', first_ack_at = COALESCE(first_ack_at, now()), reviewed_at = COALESCE(reviewed_at, now()), ack_due_at = NULL, review_due_at = NULL, updated_at = now() WHERE alert_id = $1`, [a.alert_id]],
      [`UPDATE ews.alert_recipient SET ack_at = COALESCE(ack_at, now()) WHERE alert_id = $1 AND user_id = $2`, [a.alert_id, user.id]],
      evQ(a.alert_id, 'RESPONSE', user.id, a.tier, r.action, r), log('EWS_RESPONSE', { disposition: r.disposition }));
  } else if (act === 'escalate') {
    const reason = txt(b.reason, 500); if (reason.length < 3) throw new WlError('Alasan eskalasi wajib diisi.', 400, { field: 'reason' });
    const res = await escalate(a, user.id, reason, b.priority);
    return { ok: true, ...res };
  } else if (act === 'close' || act === 'cancel') {
    const note = txt(b.note, 1000);
    if (act === 'close' && a.status !== 'ACTIONED') throw new WlError('Catat respons klinis (asesmen & tindakan) sebelum menutup alert.', 409, { code: 'EWS-NORESP' });
    if (note.length < 3) throw new WlError(act === 'cancel' ? 'Alasan pembatalan wajib diisi.' : 'Catatan penutupan wajib diisi.', 400, { field: 'note' });
    const outcome = act === 'cancel' ? 'CANCELLED' : txt(b.outcome, 24) || 'STABIL';
    qs.push([`UPDATE ews.alert SET status = $2, closed_at = now(), closed_by = $3, outcome = $4, close_note = $5, ack_due_at = NULL, review_due_at = NULL, updated_at = now() WHERE alert_id = $1`,
      [a.alert_id, act === 'cancel' ? 'CANCELLED' : 'CLOSED', user.id, outcome, note]], evQ(a.alert_id, act === 'cancel' ? 'CANCEL' : 'CLOSE', user.id, a.tier, note, { outcome }), log(act === 'cancel' ? 'EWS_CANCEL' : 'EWS_CLOSE', { outcome }));
  } else throw new WlError('Aksi tidak dikenal.', 400);
  await tx(qs);
  return { ok: true };
}

/* Eskalasi ke tier berikutnya (otomatis oleh timer atau manual) */
async function escalate(a, actor, reason, newPriority) {
  const st = await settings();
  const priority = PR_RANK[newPriority] > PR_RANK[a.priority] ? newPriority : a.priority;
  const rules = await rulesFor(a.instrument, priority);
  const next = rules.find(r => r.tier > a.tier) || null;
  const c = await context(a.encounter_id);
  let roles = next?.roles || ['SUPERVISOR', 'RRT'];
  const tier = next?.tier || a.tier + 1;
  const rc = await recipients(a.encounter_id, c.unitKey, roles, st.routing);
  const qs = [[`UPDATE ews.alert SET status = 'ESCALATED', tier = $2, priority = $3, ack_due_at = $4, review_due_at = $5, updated_at = now() WHERE alert_id = $1`, [a.alert_id, tier, priority, due(next?.ack_min), due(next?.review_min)]],
    evQ(a.alert_id, 'ESCALATE', actor, tier, reason, { roles, recipients: rc, priority }), logQ(actor, a.encounter_id, a.patient_id, a.alert_id, 'EWS_ESCALATE', { tier, reason })];
  for (const x of rc) {
    qs.push([`INSERT INTO ews.alert_recipient (alert_id, user_id, role, tier) VALUES ($1,$2,$3,$4) ON CONFLICT (alert_id, user_id) DO UPDATE SET tier = EXCLUDED.tier, sent_at = now(), ack_at = NULL`, [a.alert_id, x.user_id, x.role, tier]]);
    if (x.user_id !== actor) qs.push(notifyQ(x.user_id, 'danger', `Eskalasi EWS tier ${tier}: ${a.title}`, `${c.e.mrn} · ${where(c)}. ${reason}`.slice(0, 480)));
  }
  if (!rc.length) qs.push(evQ(a.alert_id, 'NO_RECIPIENT', null, tier, 'Tidak ada penerima pada tier berikutnya — atur matriks/penerima cadangan.'));
  await tx(qs);
  return { tier, recipients: rc.length };
}

/* Timer eskalasi (FR-014). Tanpa cron: dijalankan lazy (maks. 1×/menit) dari polling lonceng & Monitor. */
export async function tick() {
  const r = await one(`UPDATE ews.setting SET value = jsonb_build_object('last', now()) WHERE key = 'tick' AND (value->>'last' IS NULL OR (value->>'last')::timestamptz < now() - interval '60 seconds') RETURNING 1`).catch(() => null);
  if (!r) return 0;
  const late = await q(`SELECT * FROM ews.alert WHERE status IN ('NEW','SENT','ESCALATED','ACKNOWLEDGED','IN_REVIEW')
    AND ((ack_due_at IS NOT NULL AND ack_due_at < now() AND status IN ('NEW','SENT','ESCALATED')) OR (review_due_at IS NOT NULL AND review_due_at < now() AND status <> 'ACTIONED')) LIMIT 20`);
  for (const a of late) await escalate(a, null, a.ack_due_at && new Date(a.ack_due_at) < new Date() && ['NEW', 'SENT', 'ESCALATED'].includes(a.status) ? 'Batas waktu acknowledgment terlewati (otomatis).' : 'Batas waktu review klinis terlewati (otomatis).').catch(() => {});
  return late.length;
}

/* ================= Konteks pasien (maternal, SpO2 scale, konfirmasi instrumen) ================= */
export async function saveContext(user, encounterId, b, { isDoctor }) {
  await authorizeEncounter(user, encounterId);
  const cur = await one(`SELECT * FROM ews.patient_context WHERE encounter_id = $1`, [encounterId]);
  const next = { maternal_phase: cur?.maternal_phase ?? null, gestation_weeks: cur?.gestation_weeks ?? null, spo2_scale: cur?.spo2_scale ?? 1, spo2_scale_reason: cur?.spo2_scale_reason ?? null, spo2_scale_by: cur?.spo2_scale_by ?? null,
    instrument_confirmed: cur?.instrument_confirmed ?? null, confirmed_by: cur?.confirmed_by ?? null, confirmed_at: cur?.confirmed_at ?? null };
  const reason = txt(b.reason, 300);
  const changes = {};
  if ('maternal_phase' in b) {
    const ph = ['ANTENATAL', 'INTRAPARTUM', 'POSTPARTUM'].includes(b.maternal_phase) ? b.maternal_phase : null;
    if (ph !== next.maternal_phase) { changes.maternal_phase = [next.maternal_phase, ph]; next.maternal_phase = ph; }
    const gw = Number(b.gestation_weeks); next.gestation_weeks = gw >= 4 && gw <= 45 ? gw : null;
  }
  if ('spo2_scale' in b) {
    const s = Number(b.spo2_scale) === 2 ? 2 : 1;
    if (s !== next.spo2_scale) {
      if (!isDoctor) throw new WlError('Penetapan SpO₂ Skala 2 hanya oleh dokter yang berwenang (NEWS2).', 403, { field: 'spo2_scale' });
      if (s === 2 && reason.length < 5) throw new WlError('Alasan klinis Skala 2 wajib diisi (mis. gagal napas hiperkapnik, target SpO₂ 88–92%).', 400, { field: 'reason' });
      changes.spo2_scale = [next.spo2_scale, s]; next.spo2_scale = s; next.spo2_scale_reason = s === 2 ? reason : null; next.spo2_scale_by = user.id;
    }
  }
  if ('instrument_confirmed' in b) {
    const ins = ['NEWS2', 'PEWS', 'MEOWS', 'NEWTT2'].includes(b.instrument_confirmed) ? b.instrument_confirmed : null;
    if (ins !== next.instrument_confirmed) { changes.instrument_confirmed = [next.instrument_confirmed, ins]; next.instrument_confirmed = ins; next.confirmed_by = user.id; next.confirmed_at = new Date().toISOString(); }
  }
  if (!Object.keys(changes).length) return { ok: true, unchanged: true };
  const hist = { at: new Date().toISOString(), by: user.nama, changes, reason: reason || null };
  const e = await one(`SELECT patient_id FROM reg.encounter WHERE encounter_id = $1`, [encounterId]);
  await tx([[`INSERT INTO ews.patient_context (encounter_id, maternal_phase, gestation_weeks, spo2_scale, spo2_scale_reason, spo2_scale_by, instrument_confirmed, confirmed_by, confirmed_at, history, updated_by, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, jsonb_build_array($10::jsonb), $11, now())
      ON CONFLICT (encounter_id) DO UPDATE SET maternal_phase = $2, gestation_weeks = $3, spo2_scale = $4, spo2_scale_reason = $5, spo2_scale_by = $6, instrument_confirmed = $7, confirmed_by = $8, confirmed_at = $9,
        history = ews.patient_context.history || $10::jsonb, updated_by = $11, updated_at = now()`,
    [encounterId, next.maternal_phase, next.gestation_weeks, next.spo2_scale, next.spo2_scale_reason, next.spo2_scale_by, next.instrument_confirmed, next.confirmed_by, next.confirmed_at, JSON.stringify(hist), user.id]],
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'ews_context',$2,'UPDATE',$4)`, [user.id, encounterId, e.patient_id, JSON.stringify(hist)]]]);
  return { ok: true };
}

/* ================= Query alert & monitor ================= */
async function alertsQuery(whereSql, params, limit = 200) {
  return q(`SELECT a.*, p.full_name, p.mrn, p.birth_date, p.gender_code, cu.nama AS created_by_name, xu.nama AS closed_by_name,
      (SELECT json_build_object('ward', w.name, 'room', rm.code, 'bed', b.label) FROM rwm.assignment x JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
        WHERE x.encounter_id = a.encounter_id AND x.status = 'active' ORDER BY x.started_at DESC LIMIT 1) AS loc,
      COALESCE((SELECT json_agg(json_build_object('user_id', r.user_id, 'nama', u.nama, 'role', r.role, 'tier', r.tier, 'sent_at', r.sent_at, 'ack_at', r.ack_at) ORDER BY r.tier, u.nama)
        FROM ews.alert_recipient r JOIN users u ON u.id = r.user_id WHERE r.alert_id = a.alert_id), '[]') AS recipients
    FROM ews.alert a JOIN reg.patient p ON p.patient_id = a.patient_id LEFT JOIN users cu ON cu.id = a.created_by LEFT JOIN users xu ON xu.id = a.closed_by
    WHERE ${whereSql} ORDER BY (a.status IN ${OPEN}) DESC, CASE a.priority WHEN 'KRITIS' THEN 0 WHEN 'TINGGI' THEN 1 ELSE 2 END, a.created_at DESC LIMIT ${limit}`, params);
}
export async function alertDetail(user, alertId) {
  const a = await alertForUser(user, alertId);
  const [rows, events, vital] = await Promise.all([
    alertsQuery('a.alert_id = $1', [alertId]),
    q(`SELECT e.*, u.nama AS actor_name FROM ews.alert_event e LEFT JOIN users u ON u.id = e.actor_id WHERE e.alert_id = $1 ORDER BY e.at`, [alertId]),
    a.vital_id ? one(`SELECT v.*, u.nama AS recorded_by_name FROM cws.vital_sign v LEFT JOIN users u ON u.id = v.recorded_by WHERE v.id = $1`, [a.vital_id]) : null,
  ]);
  const trend = await q(`SELECT measured_at, ews_score, ews_level, ews_instrument, ews_status FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' ORDER BY measured_at DESC LIMIT 24`, [a.encounter_id]);
  return { alert: rows[0], events, vital, trend: trend.reverse() };
}

/* Cakupan pengguna: admin = semua; lainnya = unit kerja (Worklist) ∪ alert yang ditujukan kepadanya */
async function scope(user) {
  const { units, admin } = await userUnits(user);
  return { admin, keys: units.map(u => u.key), units };
}
export async function monitor(user, { unit = '', instrument = '', level = '' } = {}) {
  tick().catch(() => {});
  const sc = await scope(user);
  const wardIds = sc.units.filter(u => u.type === 'RI' && u.ward_id).map(u => String(u.ward_id));
  const igdKey = sc.keys.find(k => k.startsWith('igd:'));
  // Pasien terpantau: penempatan bed aktif (RI + ruang IGD) sesuai unit; data vital terakhir dari repositori tunggal
  const rows = await q(`WITH pts AS (
      SELECT DISTINCT ON (a.encounter_id) a.encounter_id, w.ward_id, w.name AS ward, w.care_type, rm.code AS room, b.label AS bed, a.started_at
      FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      WHERE a.status = 'active' AND ($1 OR w.ward_id = ANY($2::uuid[]) OR (w.care_type = 'igd' AND $3))
      ORDER BY a.encounter_id, a.started_at DESC)
    SELECT pts.*, e.encounter_number, e.encounter_class, p.patient_id, p.full_name, p.mrn, p.birth_date, p.gender_code,
      lv.id AS vital_id, lv.measured_at, lv.sbp, lv.dbp, lv.hr, lv.rr, lv.temp, lv.spo2, lv.o2_supplement, lv.consciousness, lv.ews_instrument, lv.ews_score, lv.ews_level, lv.ews_status, lv.ews_band,
      lv.ews_detail->'level_info' AS level_info, lv.ews_detail->'missing' AS missing, lv.next_due_at, lv.late_entry,
      COALESCE((SELECT json_agg(json_build_object('t', s.measured_at, 'v', s.ews_score, 'l', s.ews_level) ORDER BY s.measured_at) FROM (SELECT measured_at, ews_score, ews_level FROM cws.vital_sign
        WHERE encounter_id = pts.encounter_id AND status = 'final' ORDER BY measured_at DESC LIMIT 12) s), '[]') AS spark,
      (SELECT json_build_object('alert_id', x.alert_id, 'priority', x.priority, 'status', x.status, 'title', x.title, 'created_at', x.created_at, 'tier', x.tier, 'kind', x.kind, 'ack_due_at', x.ack_due_at)
        FROM ews.alert x WHERE x.encounter_id = pts.encounter_id AND x.status IN ${OPEN} ORDER BY CASE x.priority WHEN 'KRITIS' THEN 0 WHEN 'TINGGI' THEN 1 ELSE 2 END, x.created_at DESC LIMIT 1) AS alert,
      (SELECT count(*)::int FROM ews.alert x WHERE x.encounter_id = pts.encounter_id AND x.status IN ${OPEN}) AS alerts_open
    FROM pts JOIN reg.encounter e ON e.encounter_id = pts.encounter_id JOIN reg.patient p ON p.patient_id = e.patient_id
    LEFT JOIN LATERAL (SELECT * FROM cws.vital_sign v WHERE v.encounter_id = pts.encounter_id AND v.status = 'final' ORDER BY v.measured_at DESC LIMIT 1) lv ON true
    WHERE e.status IS DISTINCT FROM 'cancelled'`, [sc.admin, wardIds, !!igdKey || sc.admin]);
  const now = Date.now();
  let pts = rows.map(r => ({ ...r, overdue: r.next_due_at ? new Date(r.next_due_at).getTime() < now : !r.measured_at, unit_key: r.care_type === 'igd' ? 'igd' : `ri:${r.ward_id}` }));
  const units = [...new Map(pts.map(p => [p.unit_key, { key: p.unit_key, name: p.care_type === 'igd' ? 'IGD' : p.ward }])).values()].sort((a, b) => a.name.localeCompare(b.name));
  if (unit) pts = pts.filter(p => p.unit_key === unit);
  if (instrument) pts = pts.filter(p => p.ews_instrument === instrument || (instrument === 'NONE' && !p.ews_instrument));
  const tone = p => p.level_info?.tone;
  if (level) pts = pts.filter(p => (level === 'alert' ? p.alerts_open > 0 : level === 'overdue' ? p.overdue : level === 'incomplete' ? ['INCOMPLETE', 'INVALID', 'VERIFY', 'NOT_CONFIGURED'].includes(p.ews_status) : tone(p) === level));
  const RANK = { high: 5, med: 4, warn: 3, low: 2, ok: 1 };
  pts.sort((a, b) => (b.alert ? PR_RANK[b.alert.priority] * 10 : 0) - (a.alert ? PR_RANK[a.alert.priority] * 10 : 0) || (RANK[tone(b)] || 0) - (RANK[tone(a)] || 0) || (b.ews_score ?? -1) - (a.ews_score ?? -1) || Number(b.overdue) - Number(a.overdue));
  const encs = rows.map(r => r.encounter_id);
  const alerts = await alertsQuery(`a.status IN ${OPEN} AND ($1 OR a.encounter_id = ANY($2::uuid[]) OR EXISTS (SELECT 1 FROM ews.alert_recipient r WHERE r.alert_id = a.alert_id AND r.user_id = $3))`, [sc.admin, encs, user.id]);
  const mine = alerts.filter(a => a.recipients.some(r => r.user_id === user.id && !r.ack_at)).length;
  const kpi = {
    patients: rows.length, high: rows.filter(r => r.level_info?.tone === 'high').length, med: rows.filter(r => ['med', 'warn'].includes(r.level_info?.tone)).length,
    alerts: alerts.length, unack: alerts.filter(a => ['NEW', 'SENT', 'ESCALATED'].includes(a.status)).length, mine,
    overdue: rows.filter(r => (r.next_due_at ? new Date(r.next_due_at).getTime() < now : !r.measured_at)).length,
    incomplete: rows.filter(r => ['INCOMPLETE', 'INVALID', 'VERIFY', 'NOT_CONFIGURED'].includes(r.ews_status)).length,
    late_ack: alerts.filter(a => a.ack_due_at && new Date(a.ack_due_at).getTime() < now && ['NEW', 'SENT', 'ESCALATED'].includes(a.status)).length,
  };
  return { patients: pts, alerts, kpi, units, synced_at: new Date().toISOString() };
}

/* ================= Analitik (bab 16) ================= */
export async function analytics(user, { from, to, unit = '' }) {
  const f = `${from}T00:00:00+07:00`, t = `${to}T23:59:59+07:00`;
  const [obs, al, byDay, byUnit, byIns, ackDist, conc] = await Promise.all([
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE ews_status = 'COMPLETE')::int AS complete, count(*) FILTER (WHERE ews_status IN ('INCOMPLETE','INVALID'))::int AS incomplete,
        count(*) FILTER (WHERE ews_status IN ('NOT_CONFIGURED','VERIFY','NOT_ELIGIBLE'))::int AS unscored, count(*) FILTER (WHERE ews_rule_set_id IS NOT NULL)::int AS versioned,
        count(*) FILTER (WHERE late_entry)::int AS late, count(*) FILTER (WHERE source_type = 'DEVICE')::int AS device, count(DISTINCT encounter_id)::int AS patients,
        count(*) FILTER (WHERE ews_detail->'level_info'->>'tone' = 'high')::int AS high, count(*) FILTER (WHERE ews_detail->'level_info'->>'tone' IN ('med','warn'))::int AS med,
        count(*) FILTER (WHERE ews_detail->'level_info'->>'tone' IN ('ok','low'))::int AS low
      FROM cws.vital_sign WHERE status = 'final' AND measured_at BETWEEN $1 AND $2`, [f, t]),
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE kind = 'CONCERN')::int AS concern, count(*) FILTER (WHERE priority = 'KRITIS')::int AS kritis,
        count(*) FILTER (WHERE status IN ${OPEN})::int AS open, count(*) FILTER (WHERE status = 'CANCELLED')::int AS cancelled,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM first_ack_at - created_at) / 60) AS ack_median,
        percentile_cont(0.9) WITHIN GROUP (ORDER BY extract(epoch FROM first_ack_at - created_at) / 60) AS ack_p90,
        percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM reviewed_at - created_at) / 60) AS review_median,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ews.alert_event e WHERE e.alert_id = a.alert_id AND e.type = 'ESCALATE'))::int AS escalated,
        count(*) FILTER (WHERE EXISTS (SELECT 1 FROM ews.alert_event e WHERE e.alert_id = a.alert_id AND e.type = 'ESCALATE' AND e.actor_id IS NULL))::int AS auto_escalated,
        count(*) FILTER (WHERE status = 'CLOSED' AND EXISTS (SELECT 1 FROM ews.alert_event e WHERE e.alert_id = a.alert_id AND e.type = 'RESPONSE'))::int AS actioned
      FROM ews.alert a WHERE created_at BETWEEN $1 AND $2`, [f, t]),
    q(`SELECT d::date AS date, (SELECT count(*)::int FROM cws.vital_sign v WHERE v.status = 'final' AND v.measured_at >= d AND v.measured_at < d + interval '1 day') AS obs,
        (SELECT count(*)::int FROM ews.alert a WHERE a.created_at >= d AND a.created_at < d + interval '1 day') AS alerts,
        (SELECT count(*)::int FROM ews.alert a WHERE a.created_at >= d AND a.created_at < d + interval '1 day' AND a.priority = 'KRITIS') AS kritis
      FROM generate_series(($1::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, ($2::timestamptz AT TIME ZONE 'Asia/Jakarta')::date, interval '1 day') d`, [f, t]),
    q(`SELECT COALESCE(w.name, 'Tanpa lokasi') AS unit, count(v.*)::int AS obs, count(*) FILTER (WHERE v.ews_status = 'COMPLETE')::int AS complete,
        count(*) FILTER (WHERE v.ews_detail->'level_info'->>'tone' IN ('med','warn','high'))::int AS trig
      FROM cws.vital_sign v LEFT JOIN LATERAL (SELECT rm.ward_id FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id
        WHERE a.encounter_id = v.encounter_id AND a.started_at <= v.measured_at AND (a.ended_at IS NULL OR a.ended_at > v.measured_at) ORDER BY a.started_at DESC LIMIT 1) x ON true
      LEFT JOIN rwm.ward w ON w.ward_id = x.ward_id WHERE v.status = 'final' AND v.measured_at BETWEEN $1 AND $2 GROUP BY 1 ORDER BY obs DESC LIMIT 20`, [f, t]),
    q(`SELECT COALESCE(ews_instrument, 'Tanpa skor') AS instrument, count(*)::int AS n, count(*) FILTER (WHERE ews_status = 'COMPLETE')::int AS complete,
        round(avg(ews_score)::numeric, 1) AS avg_score FROM cws.vital_sign WHERE status = 'final' AND measured_at BETWEEN $1 AND $2 GROUP BY 1 ORDER BY n DESC`, [f, t]),
    q(`SELECT b.label, count(a.*)::int AS n FROM (VALUES (0,'≤ 5'),(1,'6–15'),(2,'16–30'),(3,'31–60'),(4,'> 60'),(5,'Belum ack')) b(i,label)
      LEFT JOIN ews.alert a ON a.created_at BETWEEN $1 AND $2 AND (CASE WHEN a.first_ack_at IS NULL THEN 5 ELSE width_bucket(extract(epoch FROM a.first_ack_at - a.created_at) / 60, ARRAY[5.0001, 15.0001, 30.0001, 60.0001]) END) = b.i
      GROUP BY b.i, b.label ORDER BY b.i`, [f, t]),
    q(`SELECT x AS code, count(*)::int AS n FROM ews.alert a, jsonb_array_elements_text(a.detail->'categories') x WHERE a.kind = 'CONCERN' AND a.created_at BETWEEN $1 AND $2 GROUP BY 1 ORDER BY n DESC`, [f, t]),
  ]);
  const days = Math.max(1, byDay.length);
  const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
  const kpi = {
    completeness: pct(obs.complete, obs.n), version_coverage: pct(obs.versioned, obs.n), late_rate: pct(obs.late, obs.n),
    ack_median: al.ack_median != null ? Math.round(al.ack_median * 10) / 10 : null, ack_p90: al.ack_p90 != null ? Math.round(al.ack_p90 * 10) / 10 : null,
    review_median: al.review_median != null ? Math.round(al.review_median * 10) / 10 : null,
    escalation_rate: pct(al.escalated, al.n), override_rate: obs.n ? Math.round((al.concern / obs.n) * 1000) / 10 : null,
    alert_burden: obs.patients ? Math.round((al.n / (obs.patients * days)) * 100) / 100 : null, actioned_rate: pct(al.actioned, al.n - al.open - al.cancelled),
  };
  return { obs, alerts: al, kpi, by_day: byDay, by_unit: byUnit, by_instrument: byIns, ack_dist: ackDist, concerns: conc.map(c => ({ ...c, label: CONCERNS.find(x => x[0] === c.code)?.[1] || c.code })) };
}

/* ================= Rulebook & konfigurasi ================= */
const auditQ = (actor, action, entity, id, before, after, reason) => [`INSERT INTO ews.audit_log (actor_id, action, entity, entity_id, before, after, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
  [actor, action, entity, id == null ? null : String(id), before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason || null]];
export async function configData() {
  const [instruments, sets, golden, esc, st, m, audit, users] = await Promise.all([
    q(`SELECT * FROM ews.instrument ORDER BY sort`),
    q(`SELECT r.*, a.nama AS approved_by_name, v.nama AS reviewed_by_name, c.nama AS created_by_name,
        (SELECT count(*)::int FROM ews.golden_case g WHERE g.rule_set_id = r.id) AS golden_n, (SELECT count(*)::int FROM ews.golden_case g WHERE g.rule_set_id = r.id AND g.last_pass) AS golden_pass,
        (SELECT count(*)::int FROM cws.vital_sign v WHERE v.ews_rule_set_id = r.id) AS used_n
      FROM ews.rule_set r LEFT JOIN users a ON a.id = r.approved_by LEFT JOIN users v ON v.id = r.reviewed_by LEFT JOIN users c ON c.id = r.created_by ORDER BY r.instrument, r.band_code, r.version DESC`),
    q(`SELECT * FROM ews.golden_case ORDER BY rule_set_id, id`),
    q(`SELECT e.*, u.nama AS updated_by_name FROM ews.escalation_rule e LEFT JOIN users u ON u.id = e.updated_by ORDER BY instrument, CASE priority WHEN 'KRITIS' THEN 0 WHEN 'TINGGI' THEN 1 ELSE 2 END, tier`),
    settings(), master(),
    q(`SELECT l.*, u.nama AS actor_name FROM ews.audit_log l LEFT JOIN users u ON u.id = l.actor_id ORDER BY l.at DESC LIMIT 80`),
    q(`SELECT u.id, u.nama, g.nama AS group_name FROM users u LEFT JOIN user_groups g ON g.id = u.group_id WHERE u.active ORDER BY u.nama LIMIT 2000`).catch(() => []),
  ]);
  return { instruments, rulesets: sets, golden, escalation: esc, settings: st, master: m, audit, users, roles: ROLE_LABEL };
}
export async function runGolden(ruleSetId) {
  const rs = await one(`SELECT * FROM ews.rule_set WHERE id = $1`, [ruleSetId]);
  if (!rs) throw new WlError('Rule set tidak ditemukan.', 404);
  const m = await master(); const cases = await q(`SELECT * FROM ews.golden_case WHERE rule_set_id = $1`, [ruleSetId]);
  const qs = []; const results = [];
  for (const g of cases) {
    const { __scale, ...inp } = g.input || {};
    const r = evaluate(rs, inp, { master: m, spo2Scale: Number(__scale) === 2 ? 2 : 1 });
    const pass = (g.expect_status ? r.status === g.expect_status : true) && (g.expect_score == null ? r.score == null : r.score === g.expect_score) && (g.expect_level ? r.level === g.expect_level : g.expect_score == null ? true : !r.level);
    results.push({ id: g.id, pass, score: r.score, level: r.level, status: r.status });
    qs.push([`UPDATE ews.golden_case SET last_pass = $2, last_result = $3, last_run_at = now() WHERE id = $1`, [g.id, pass, JSON.stringify({ score: r.score, level: r.level, status: r.status, partial: r.partial })]]);
  }
  if (qs.length) await tx(qs);
  return { results, pass: results.filter(r => r.pass).length, total: results.length };
}
export async function configAction(user, b) {
  const k = b.kind;
  if (k === 'ruleset_save') { // simpan DRAFT (config, sumber, catatan)
    const rs = await one(`SELECT * FROM ews.rule_set WHERE id = $1`, [b.id]);
    if (!rs) throw new WlError('Rule set tidak ditemukan.', 404);
    if (!['DRAFT', 'REVIEW'].includes(rs.status)) throw new WlError('Hanya versi DRAFT/REVIEW yang dapat diubah. Buat versi baru untuk mengubah rule aktif.', 409);
    const cfg = sanitizeConfig(b.config);
    await tx([[`UPDATE ews.rule_set SET config = $2, source = $3, notes = $4, version_label = $5, status = 'DRAFT', reviewed_by = NULL, reviewed_at = NULL, updated_at = now() WHERE id = $1`,
      [rs.id, JSON.stringify(cfg), txt(b.source, 500) || rs.source, txt(b.notes, 1000), txt(b.version_label, 40) || rs.version_label]], auditQ(user.id, 'RULESET_SAVE', 'rule_set', rs.id, rs.config, cfg)]);
    return { ok: true };
  }
  if (k === 'ruleset_clone') {
    const rs = await one(`SELECT * FROM ews.rule_set WHERE id = $1`, [b.id]);
    const v = await one(`SELECT max(version)::int AS v FROM ews.rule_set WHERE instrument = $1 AND band_code = $2`, [rs.instrument, rs.band_code]);
    const r = await one(`INSERT INTO ews.rule_set (instrument, band_code, band_label, age_min_days, age_max_days, phase, version, version_label, status, config, source, notes, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'DRAFT',$9,$10,$11,$12) RETURNING id`, [rs.instrument, rs.band_code, rs.band_label, rs.age_min_days, rs.age_max_days, rs.phase, v.v + 1, `DRAFT-${v.v + 1}`, JSON.stringify(rs.config), rs.source, `Disalin dari v${rs.version}`, user.id]);
    await tx([[`INSERT INTO ews.golden_case (rule_set_id, name, input, expect_score, expect_level, expect_status, created_by) SELECT $2, name, input, expect_score, expect_level, expect_status, $3 FROM ews.golden_case WHERE rule_set_id = $1`, [rs.id, r.id, user.id]],
      auditQ(user.id, 'RULESET_CLONE', 'rule_set', r.id, null, { from: rs.id })]);
    return { ok: true, id: r.id };
  }
  if (k === 'ruleset_status') { // DRAFT → REVIEW → APPROVED → ACTIVE → RETIRED
    const rs = await one(`SELECT * FROM ews.rule_set WHERE id = $1`, [b.id]);
    if (!rs) throw new WlError('Rule set tidak ditemukan.', 404);
    const to = b.to; const qs = [];
    const FLOW = { DRAFT: ['REVIEW'], REVIEW: ['APPROVED', 'DRAFT'], APPROVED: ['ACTIVE', 'DRAFT'], ACTIVE: ['RETIRED'], RETIRED: [] };
    if (!FLOW[rs.status]?.includes(to)) throw new WlError(`Perubahan status ${rs.status} → ${to} tidak diizinkan.`, 409);
    if (['REVIEW', 'APPROVED', 'ACTIVE'].includes(to)) {
      const errs = validateConfig(rs.config, await master());
      if (errs.length) throw new WlError(`Rule belum valid: ${errs.slice(0, 3).join(' ')}`, 400, { errors: errs });
    }
    if (to === 'REVIEW') qs.push([`UPDATE ews.rule_set SET status = 'REVIEW', reviewed_by = $2, reviewed_at = now(), updated_at = now() WHERE id = $1`, [rs.id, user.id]]);
    if (to === 'APPROVED') {
      const g = await runGolden(rs.id);
      if (!g.total) throw new WlError('Tambahkan golden test set (kasus acuan klinisi) sebelum pengesahan.', 400);
      if (g.pass !== g.total) throw new WlError(`Golden test belum lulus (${g.pass}/${g.total}).`, 400);
      const ref = txt(b.approval_ref, 300); if (ref.length < 3) throw new WlError('Nomor/rujukan pengesahan Komite wajib diisi.', 400, { field: 'approval_ref' });
      qs.push([`UPDATE ews.rule_set SET status = 'APPROVED', approval_ref = $2, approved_by = $3, approved_at = now(), updated_at = now() WHERE id = $1`, [rs.id, ref, user.id]]);
    }
    if (to === 'ACTIVE') {
      const eff = b.effective_from ? new Date(b.effective_from) : new Date();
      if (Number.isNaN(eff.getTime())) throw new WlError('Tanggal efektif tidak valid.', 400);
      qs.push([`UPDATE ews.rule_set SET status = 'RETIRED', effective_to = $3, updated_at = now() WHERE instrument = $1 AND band_code = $2 AND status = 'ACTIVE'`, [rs.instrument, rs.band_code, eff.toISOString()]],
        [`UPDATE ews.rule_set SET status = 'ACTIVE', effective_from = $2, effective_to = NULL, updated_at = now() WHERE id = $1`, [rs.id, eff.toISOString()]]);
    }
    if (to === 'RETIRED') qs.push([`UPDATE ews.rule_set SET status = 'RETIRED', effective_to = now(), updated_at = now() WHERE id = $1`, [rs.id]]);
    if (to === 'DRAFT') qs.push([`UPDATE ews.rule_set SET status = 'DRAFT', reviewed_by = NULL, reviewed_at = NULL, approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = $1`, [rs.id]]);
    qs.push(auditQ(user.id, `RULESET_${to}`, 'rule_set', rs.id, { status: rs.status }, { status: to, approval_ref: b.approval_ref || null, effective_from: b.effective_from || null }, txt(b.reason, 300)));
    await tx(qs);
    return { ok: true };
  }
  if (k === 'golden_add' || k === 'golden_update') {
    const rs = await one(`SELECT status FROM ews.rule_set WHERE id = $1`, [b.rule_set_id]);
    if (!rs) throw new WlError('Rule set tidak ditemukan.', 404);
    if (['ACTIVE', 'RETIRED'].includes(rs.status)) throw new WlError('Golden test versi aktif/pensiun tidak dapat diubah.', 409);
    const name = txt(b.name, 200); if (!name) throw new WlError('Nama kasus wajib diisi.', 400, { field: 'name' });
    const vals = [name, JSON.stringify(b.input || {}), b.expect_score === '' || b.expect_score == null ? null : Number(b.expect_score), txt(b.expect_level, 16) || null, txt(b.expect_status, 16) || null];
    if (k === 'golden_add') await tx([[`INSERT INTO ews.golden_case (rule_set_id, name, input, expect_score, expect_level, expect_status, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [b.rule_set_id, ...vals, user.id]], auditQ(user.id, 'GOLDEN_ADD', 'golden_case', b.rule_set_id, null, { name })]);
    else await tx([[`UPDATE ews.golden_case SET name = $2, input = $3, expect_score = $4, expect_level = $5, expect_status = $6, last_pass = NULL WHERE id = $1`, [b.id, ...vals]], auditQ(user.id, 'GOLDEN_UPDATE', 'golden_case', b.id, null, { name })]);
    return { ok: true };
  }
  if (k === 'golden_delete') {
    const g = await one(`SELECT g.*, r.status FROM ews.golden_case g JOIN ews.rule_set r ON r.id = g.rule_set_id WHERE g.id = $1`, [b.id]);
    if (!g || ['ACTIVE', 'RETIRED'].includes(g.status)) throw new WlError('Golden test tidak dapat dihapus.', 409);
    await tx([[`DELETE FROM ews.golden_case WHERE id = $1`, [b.id]], auditQ(user.id, 'GOLDEN_DELETE', 'golden_case', b.id, g, null)]);
    return { ok: true };
  }
  if (k === 'golden_run') return runGolden(b.rule_set_id);
  if (k === 'escalation') {
    const rows = Array.isArray(b.rows) ? b.rows : [];
    const valid = Object.keys(ROLE_LABEL);
    const qs = [];
    for (const r of rows) {
      const roles = (r.roles || []).filter(x => valid.includes(x));
      const ack = r.ack_min === '' || r.ack_min == null ? null : Math.max(1, Math.min(1440, Number(r.ack_min)));
      const rev = r.review_min === '' || r.review_min == null ? null : Math.max(1, Math.min(2880, Number(r.review_min)));
      if (!PR_RANK[r.priority] || !(r.tier >= 1 && r.tier <= 5)) continue;
      qs.push([`INSERT INTO ews.escalation_rule (instrument, priority, tier, roles, ack_min, review_min, notes, is_active, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
        ON CONFLICT (instrument, priority, tier) DO UPDATE SET roles = $4, ack_min = $5, review_min = $6, notes = $7, is_active = $8, updated_by = $9, updated_at = now(), version = ews.escalation_rule.version + 1`,
        [r.instrument || '*', r.priority, r.tier, roles, ack, rev, txt(r.notes, 300), r.is_active !== false, user.id]]);
    }
    qs.push(auditQ(user.id, 'ESCALATION_SAVE', 'escalation', null, null, rows, txt(b.reason, 300)));
    await tx(qs);
    return { ok: true };
  }
  if (k === 'setting') {
    const key = b.key; if (!['policy', 'routing'].includes(key)) throw new WlError('Pengaturan tidak dikenal.', 400);
    const cur = await one(`SELECT value FROM ews.setting WHERE key = $1`, [key]);
    const v = key === 'policy' ? {
      pews_max_age_years: Math.max(12, Math.min(21, Number(b.value.pews_max_age_years) || 18)), pews_upper_inclusive: !!b.value.pews_upper_inclusive,
      newborn_max_days: Math.max(1, Math.min(60, Number(b.value.newborn_max_days) || 28)), newtt2_in_nicu: !!b.value.newtt2_in_nicu,
      icu_mode: b.value.icu_mode === 'NONE' ? 'NONE' : 'COMPLEMENT', maternal_minor: b.value.maternal_minor === 'MEOWS' ? 'MEOWS' : 'VERIFY',
      late_entry_min: Math.max(5, Math.min(1440, Number(b.value.late_entry_min) || 60)), verified: !!b.value.verified,
    } : { rrt_users: ids(b.value.rrt_users), supervisor_users: ids(b.value.supervisor_users), fallback_users: ids(b.value.fallback_users), unit_staff_fallback: b.value.unit_staff_fallback !== false };
    await tx([[`UPDATE ews.setting SET value = $2, version = version + 1, updated_by = $3, updated_at = now() WHERE key = $1`, [key, JSON.stringify(v), user.id]], auditQ(user.id, 'SETTING', 'setting', key, cur?.value, v, txt(b.reason, 300))]);
    return { ok: true };
  }
  throw new WlError('Jenis konfigurasi tidak dikenal.', 400);
}
const ids = a => [...new Set((Array.isArray(a) ? a : []).map(Number).filter(n => Number.isInteger(n) && n > 0))].slice(0, 50);
function sanitizeConfig(c = {}) {
  const n = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
  return {
    params: (c.params || []).slice(0, 30).map(p => ({ code: txt(p.code, 24), required: p.required !== false,
      bands: (p.bands || []).slice(0, 12).map(b => ({ hi: n(b.hi), score: n(b.score) ?? 0, ...(b.o2 === true || b.o2 === false ? { o2: b.o2 } : {}) })),
      ...(p.bands_scale2?.length ? { bands_scale2: p.bands_scale2.slice(0, 12).map(b => ({ hi: n(b.hi), score: n(b.score) ?? 0, ...(b.o2 === true || b.o2 === false ? { o2: b.o2 } : {}) })) } : {}),
      options: (p.options || []).slice(0, 12).map(o => ({ v: o.v === true || o.v === false ? o.v : txt(o.v, 20), score: n(o.score) ?? 0 })) })),
    extras: (c.extras || []).map(x => txt(x, 24)).slice(0, 20),
    single_trigger: n(c.single_trigger), single_level: txt(c.single_level, 16) || null, incomplete: c.incomplete === 'PARTIAL' ? 'PARTIAL' : 'NO_SCORE', spo2_scale: !!c.spo2_scale,
    levels: (c.levels || []).slice(0, 8).map(l => ({ code: txt(l.code, 16), label: txt(l.label, 60), min: l.single ? null : n(l.min), tone: ['ok', 'low', 'warn', 'med', 'high'].includes(l.tone) ? l.tone : 'low',
      freq_min: n(l.freq_min), alert: ['SEDANG', 'TINGGI', 'KRITIS'].includes(l.alert) ? l.alert : null, single: !!l.single, response: txt(l.response, 600) })),
  };
}
export { inputFromRow };
