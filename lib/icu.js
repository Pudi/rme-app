import 'server-only';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { writable } from './cws';
import { addProcedure } from './cws-soap';
import { startEpisode as ppiStart, closeEpisode as ppiClose } from './ppi';
import {
  UNIT_KIND, CARE_TO_KIND, INTENSIVE_CARE, ADMIT_PRIORITY, DISCHARGE_TO, INDICATIONS, DEVICE_OF, PARAM, MODES, modeParams, IE_RE,
  OBS_FIELDS, PUPIL_MIN, PUPIL_MAX, PUPIL_REFLEX, BLOOD, FLUID_DIR, balance, countWindow, codesFor, losDays, RESP_SHORT, CODE_ASSUMED,
} from './icu-const';
import { ICU_SETTING } from '../scripts/icu-schema.mjs';

/* Observasi Intensif & Alat Bantu Napas (v0.91.0) — journey pasien ICU/ICCU/PICU/NICU/HCU dalam satu episode.
   Data inti dibaca dari modul sumber (bed, TTV/EWS, resep, BDRS, PPI); modul ini menyimpan hanya data domain intensif.
   Klaim: jam ventilasi, LOS intensif & usulan kode ICD-9-CM dihitung dari waktu terdokumentasi (lihat lib/icu-const.js — ASUMSI kerja). */

export const MENU_ICU = { monitor: 'svc.icu.monitor', chart: 'svc.icu.monitor.chart', validate: 'svc.icu.monitor.validate', claim: 'svc.icu.claim' };
const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const fail = (m, status = 400, extra) => { throw new WlError(m, status, extra); };
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const num = v => (v === '' || v == null || Number.isNaN(Number(String(v).replace(',', '.'))) ? null : Number(String(v).replace(',', '.')));
const localTs = v => { const s = txt(v, 30); if (!s) return null; const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(`${s}:00+07:00`) : new Date(s); return Number.isNaN(+d) ? null : d; };
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
const NAME = `COALESCE(NULLIF(concat_ws(' ', NULLIF(u.gelar_depan, ''), u.nama), '') || COALESCE(', ' || NULLIF(u.gelar_belakang, ''), ''), u.nama)`;
const userName = alias => `(SELECT ${NAME} FROM users u WHERE u.id = ${alias})`;
const logQ = (actor, enc, res, id, action, before = null, after = null, reason = null) =>
  [`INSERT INTO icu.log (encounter_id, resource, resource_id, action, before, after, reason, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [enc, res, id, action, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason, actor]];
const evQ = (actor, enc, pid, resource, id, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`, [actor, enc, pid, resource, id, action, detail ? JSON.stringify(detail) : null]];
const notFuture = (d, field, label) => { if (d && d > new Date(Date.now() + 5 * 60e3)) fail(`${label} tidak boleh di masa depan.`, 400, { field }); };

/* ---------- Konfigurasi ---------- */
export async function settings() {
  const r = await one(`SELECT config FROM icu.setting WHERE id = 1`).catch(() => null);
  const c = { ...ICU_SETTING, ...(r?.config || {}) };
  c.balance = { ...ICU_SETTING.balance, ...(r?.config?.balance || {}) };
  return c;
}
/* Hari observasi (pergantian hari = day_start WIB, default 07:00) */
const dayStartMin = cfg => { const [h, m] = String(cfg.day_start || '07:00').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function obsDateOf(ts, cfg) {
  const d = new Date(new Date(ts).getTime() + 7 * 3600e3 - dayStartMin(cfg) * 60e3); // geser ke WIB lalu mundur sebesar jam pergantian
  return d.toISOString().slice(0, 10);
}
export function dayWindow(date, cfg) {
  const m = dayStartMin(cfg); const hh = String(Math.floor(m / 60)).padStart(2, '0'), mm = String(m % 60).padStart(2, '0');
  const from = new Date(`${date}T${hh}:${mm}:00+07:00`); return { from, to: new Date(from.getTime() + 24 * 3600e3) };
}
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

/* ---------- Konteks episode ---------- */
async function encounterCtx(encounterId) {
  const e = await one(`SELECT e.encounter_id, e.encounter_number, e.patient_id, e.status, e.encounter_class, COALESCE(e.period_start, e.created_at) AS arrival_at, e.period_end,
      p.full_name, p.mrn, p.gender_code, p.birth_date, r.payer_code, r.sep_number, py.name AS payer_name, py.payer_group
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.registration r ON r.registration_id = e.registration_id
    LEFT JOIN reg.payer py ON py.code = r.payer_code WHERE e.encounter_id = $1`, [encounterId]);
  if (!e) fail('Episode tidak ditemukan.', 404);
  const closedAt = ['finished', 'cancelled', 'entered-in-error'].includes(e.status) ? e.period_end || null : null;
  return { ...e, closed_at: closedAt };
}
async function beds(encounterId) {
  return q(`SELECT a.assignment_id, a.status, a.started_at, a.ended_at, b.label AS bed, rm.code AS room, w.ward_id, w.code AS ward_code, w.name AS ward, w.care_type
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = $1 AND COALESCE(a.end_reason, '') <> 'cancel' ORDER BY a.started_at`, [encounterId]).catch(() => []);
}
const kindOfWard = w => (!w ? null : /ICCU|CVCU|JANTUNG/i.test(`${w.ward_code} ${w.ward}`) && w.care_type === 'icu' ? 'ICCU' : CARE_TO_KIND[w.care_type] || null);
/* Saran awal episode intensif dari Bed Management: bed intensif pertama yang belum punya episode + ruang asal sebelumnya */
function suggestion(bs, e, stays) {
  const lastStayEnd = stays.filter(s => s.status !== 'ENTERED_IN_ERROR').reduce((m, s) => Math.max(m, new Date(s.discharge_at || s.admit_at).getTime()), 0);
  const idx = bs.findIndex(b => INTENSIVE_CARE.includes(b.care_type) && new Date(b.started_at).getTime() >= lastStayEnd - 60e3);
  const icuBed = idx >= 0 ? bs[idx] : null;
  const prev = idx > 0 ? bs[idx - 1] : !icuBed && bs.length ? bs[bs.length - 1] : null;
  const origin = prev ? (prev.care_type === 'igd' ? `IGD (${prev.ward})` : `Rawat inap · ${prev.ward}`) : e.encounter_class === 'EMER' ? 'IGD' : e.encounter_class === 'AMB' ? 'Rawat jalan' : '';
  return { unit_kind: kindOfWard(icuBed) || 'ICU', admit_at: icuBed?.started_at || null, ward_id: icuBed?.ward_id || null, ward_name: icuBed ? `${icuBed.ward} · ${icuBed.room}/${icuBed.bed}` : '', origin, from_bed: !!icuBed };
}

const RESP_SQL = `SELECT r.*, ${userName('r.created_by')} AS created_by_name, ${userName('r.validated_by')} AS validated_by_name, ${userName('r.prolong_eval_by')} AS prolong_eval_by_name,
  (SELECT count(*)::int FROM icu.vent_setting s WHERE s.support_id = r.id AND s.status = 'FINAL') AS settings_count FROM icu.resp_support r`;
function decorate(r, e, cfg) {
  const w = countWindow(r, { arrivalAt: e.arrival_at, closedAt: e.closed_at });
  const codes = r.status === 'ENTERED_IN_ERROR' ? [] : codesFor(r, w.hours);
  return { ...r, hours: Math.round(w.hours * 100) / 100, count_start: w.start ? new Date(w.start).toISOString() : null, count_end: w.end ? new Date(w.end).toISOString() : null,
    running: r.status !== 'ENTERED_IN_ERROR' && !r.end_at && w.running, prolonged: w.hours > (cfg.prolong_hours || 72), codes: codes.map(([code, display]) => ({ code, display, assumed: CODE_ASSUMED.includes(code) })) };
}

/* ---------- Journey satu episode (tab EHR "Observasi Intensif") ---------- */
export async function journey(user, encounterId, { date = null, canWrite = false, canValidate = false, crossUnit = false } = {}) {
  if (!crossUnit) await authorizeEncounter(user, encounterId);
  const [e, cfg] = await Promise.all([encounterCtx(encounterId), settings()]);
  const today = obsDateOf(new Date(), cfg);
  const day = isDate(date) ? date : today;
  const win = dayWindow(day, cfg);
  const since = new Date(Date.now() - 72 * 3600e3);
  const [bs, stays, respRaw, settingsRows, vitals, obs, dx, dpjp, rxItems, medNotes, admins, trfManual, trfBdrs, fluid, fday, signoffs, vap, lastWeight] = await Promise.all([
    beds(encounterId),
    q(`SELECT s.*, ${userName('s.created_by')} AS created_by_name FROM icu.stay s WHERE s.encounter_id = $1 AND s.status <> 'ENTERED_IN_ERROR' ORDER BY s.admit_at`, [encounterId]),
    q(`${RESP_SQL} WHERE r.encounter_id = $1 ORDER BY r.start_at`, [encounterId]),
    q(`SELECT s.*, ${userName('s.recorded_by')} AS recorded_by_name FROM icu.vent_setting s WHERE s.encounter_id = $1 AND s.status = 'FINAL' ORDER BY s.recorded_at DESC LIMIT 200`, [encounterId]),
    q(`SELECT v.id, v.measured_at, v.sbp, v.dbp, v.hr, v.rr, v.temp, v.spo2, v.o2_supplement, v.consciousness, v.gcs_e, v.gcs_v, v.gcs_m, v.weight, v.obs, v.ews_score, v.ews_level, v.ews_instrument, v.source_type,
         ${userName('v.recorded_by')} AS recorded_by_name FROM cws.vital_sign v WHERE v.encounter_id = $1 AND v.status = 'final' AND v.measured_at >= $2 ORDER BY v.measured_at DESC LIMIT 150`, [encounterId, since]),
    q(`SELECT o.*, ${userName('o.recorded_by')} AS recorded_by_name FROM icu.obs o WHERE o.encounter_id = $1 AND o.status = 'FINAL' AND o.measured_at >= $2 ORDER BY o.measured_at DESC LIMIT 150`, [encounterId, since]),
    q(`SELECT id, code_system, code, display, rank, kind FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY (rank = 'primary') DESC, created_at`, [encounterId]).catch(() => []),
    one(`SELECT ${userName('t.user_id')} AS name FROM wl.provider_assignment t WHERE t.encounter_id = $1 AND t.assignment_role = 'PRIMARY_DPJP' AND t.valid_to IS NULL LIMIT 1`, [encounterId]).catch(() => null),
    q(`SELECT i.id, i.name, i.qty, i.unit, i.signa, i.route, i.note, p.number, p.status, p.created_at, p.cito FROM cws.prescription_item i JOIN cws.prescription p ON p.id = i.prescription_id
       WHERE p.encounter_id = $1 AND p.kind = 'regular' AND p.status <> 'cancelled' ORDER BY p.created_at DESC, i.seq LIMIT 80`, [encounterId]).catch(() => []),
    q(`SELECT m.*, ${userName('m.recorded_by')} AS recorded_by_name FROM icu.med_note m WHERE m.encounter_id = $1 AND m.status = 'FINAL' ORDER BY m.noted_at DESC LIMIT 100`, [encounterId]),
    q(`SELECT a.id, a.name, a.dose_qty, a.unit, a.route, a.actual_at, a.status, ${userName('a.performer_id')} AS performer_name FROM imms.administration a
       WHERE a.encounter_id = $1 AND NOT a.voided AND a.actual_at >= $2 ORDER BY a.actual_at DESC LIMIT 60`, [encounterId, new Date(Date.now() - 48 * 3600e3)]).catch(() => []),
    q(`SELECT t.*, ${userName('t.recorded_by')} AS recorded_by_name FROM icu.transfusion t WHERE t.encounter_id = $1 AND t.status = 'FINAL' ORDER BY t.given_at DESC`, [encounterId]),
    q(`SELECT u.id, u.component, u.bag_no, u.volume_ml, u.volume_given_ml, u.started_at, u.ended_at, u.status, u.reaction FROM cws.blood_unit u
       WHERE u.encounter_id = $1 AND u.status IN ('transfusing','transfused') ORDER BY COALESCE(u.ended_at, u.started_at) DESC`, [encounterId]).catch(() => []),
    q(`SELECT f.*, ${userName('f.recorded_by')} AS recorded_by_name FROM icu.fluid f WHERE f.encounter_id = $1 AND f.status = 'FINAL' AND f.recorded_at >= $2 AND f.recorded_at < $3 ORDER BY f.recorded_at`, [encounterId, win.from, win.to]),
    one(`SELECT weight_kg FROM icu.fluid_day WHERE encounter_id = $1 AND obs_date = $2`, [encounterId, day]),
    q(`SELECT s.id, s.obs_date::text AS obs_date, s.signer_name, s.signer_relation, s.signed_at, s.doc_hash, s.summary, ${userName('s.nurse_id')} AS nurse_name FROM icu.signoff s
       WHERE s.encounter_id = $1 AND s.status = 'FINAL' ORDER BY s.obs_date DESC`, [encounterId]),
    q(`SELECT id, status, start_at, end_at FROM ppi.episode WHERE encounter_id = $1 AND type_code = 'VAP' AND status <> 'CANCELLED' ORDER BY start_at`, [encounterId]).catch(() => []),
    one(`SELECT weight, measured_at FROM cws.vital_sign WHERE patient_id = $1 AND weight IS NOT NULL AND status = 'final' AND measured_at < $2 ORDER BY measured_at DESC LIMIT 1`, [e.patient_id, win.to]).catch(() => null),
  ]);
  const resp = respRaw.map(r => decorate(r, e, cfg));
  const stay = stays.find(s => s.status === 'ACTIVE') || stays[stays.length - 1] || null;
  const icuStart = stays[0]?.admit_at || null;
  const dayNo = stay ? Math.floor((Date.now() - new Date(stays[0].admit_at).getTime()) / 864e5) + 1 : null;
  // Balance cairan hari terpilih: entri manual + otomatis (volume obat IV dari keterangan obat, transfusi manual & BDRS)
  const inWin = t => t && new Date(t) >= win.from && new Date(t) < win.to;
  const auto = {
    obat_iv: medNotes.filter(m => inWin(m.noted_at) && m.volume_ml != null).reduce((a, m) => a + Number(m.volume_ml), 0),
    transfusi: trfManual.filter(t => inWin(t.given_at)).reduce((a, t) => a + Number(t.volume_ml), 0)
      + trfBdrs.filter(u => inWin(u.ended_at || u.started_at)).reduce((a, u) => a + Number(u.volume_given_ml ?? u.volume_ml ?? 0), 0),
  };
  const inputs = {}, outputs = {};
  for (const f of fluid) { const o = f.direction === 'IN' ? inputs : outputs; o[f.category] = (o[f.category] || 0) + Number(f.volume_ml); }
  for (const [k, v] of Object.entries(auto)) if (v) inputs[k] = (inputs[k] || 0) + v;
  const weight = fday?.weight_kg != null ? Number(fday.weight_kg) : lastWeight?.weight != null ? Number(lastWeight.weight) : null;
  const kind = stay?.unit_kind || 'ICU';
  const [amK, iwlK] = cfg.balance[kind] || [5, 15];
  const hoursIn = day === today ? Math.max(0, Math.min(24, (Date.now() - win.from.getTime()) / 3600e3)) : 24;
  const bal = balance({ inputs, outputs, weight, am_per_kg: amK, iwl_per_kg: iwlK, hours: hoursIn });
  const claim = await claimCheck(encounterId, { e, cfg, stays, resp, vap, dx, settings: settingsRows });
  return {
    encounter: { id: e.encounter_id, number: e.encounter_number, status: e.status, arrival_at: e.arrival_at, closed_at: e.closed_at, payer: e.payer_name || e.payer_code, payer_group: e.payer_group, sep: e.sep_number },
    patient: { name: e.full_name, mrn: e.mrn, sex: e.gender_code, birth_date: e.birth_date },
    dpjp: dpjp?.name || null, diagnoses: dx.filter(d => d.code_system !== 'ICD-9-CM'), procedures: dx.filter(d => d.code_system === 'ICD-9-CM'),
    location: bs.find(b => b.status === 'active') || null, suggest: suggestion(bs, e, stays),
    stays, stay, day_no: dayNo, icu_start: icuStart, resp, settings: settingsRows, vitals, obs,
    meds: { items: rxItems, notes: medNotes, administrations: admins }, transfusions: { manual: trfManual, bdrs: trfBdrs },
    fluid: { date: day, today, window: win, entries: fluid, auto, weight, weight_source: fday?.weight_kg != null ? 'manual' : lastWeight ? 'ttv' : null, coef: { am: amK, iwl: iwlK }, hours: Math.round(hoursIn * 10) / 10, balance: bal },
    signoffs, vap, claim, config: cfg, can: { write: canWrite, validate: canValidate },
  };
}

/* ---------- Claim protection: kelengkapan dokumentasi & isian E-Klaim (dibaca juga oleh MPP & Rekap Klaim) ---------- */
export async function claimCheck(encounterId, pre = {}) {
  const cfg = pre.cfg || await settings();
  const e = pre.e || await encounterCtx(encounterId);
  const stays = pre.stays || await q(`SELECT * FROM icu.stay WHERE encounter_id = $1 AND status <> 'ENTERED_IN_ERROR' ORDER BY admit_at`, [encounterId]);
  const resp = pre.resp || (await q(`${RESP_SQL} WHERE r.encounter_id = $1 ORDER BY r.start_at`, [encounterId])).map(r => decorate(r, e, cfg));
  const vap = pre.vap || await q(`SELECT id, status, start_at, end_at FROM ppi.episode WHERE encounter_id = $1 AND type_code = 'VAP' AND status <> 'CANCELLED'`, [encounterId]).catch(() => []);
  const dx = pre.dx || await q(`SELECT code_system, code FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active'`, [encounterId]).catch(() => []);
  const live = resp.filter(r => r.status !== 'ENTERED_IN_ERROR');
  const setAll = pre.settings || await q(`SELECT support_id, recorded_at FROM icu.vent_setting WHERE encounter_id = $1 AND status = 'FINAL'`, [encounterId]);
  if (!stays.length && !live.length) return { applicable: false, items: [], eklaim: { icu_indikator: 0, icu_los: 0, ventilator_hour: 0, procedures: [] }, pct: 100 };
  const now = Date.now();
  const stayHours = s => Math.max(0, ((s.discharge_at ? new Date(s.discharge_at).getTime() : e.closed_at ? new Date(e.closed_at).getTime() : now) - new Date(s.admit_at).getTime()) / 3600e3);
  const items = [];
  const add = (code, label, status, detail, required = true) => items.push({ code, label, status, detail, required });
  // Episode intensif
  if (stays.length) {
    const noCrit = stays.filter(s => !s.admit_priority || !txt(s.admit_reason));
    add('ICU_ADMIT', 'Indikasi & prioritas masuk intensif terdokumentasi', noCrit.length ? 'MISSING' : 'OK', noCrit.length ? `${noCrit.length} episode belum berisi prioritas/indikasi` : `${stays.length} episode`);
    const open = stays.filter(s => !s.discharge_at);
    add('ICU_OUT', 'Waktu keluar ruang intensif tercatat', open.length ? (e.closed_at ? 'MISSING' : 'NA') : 'OK', open.length ? (e.closed_at ? 'Kunjungan sudah selesai tetapi episode intensif belum ditutup' : 'Pasien masih dirawat di ruang intensif') : 'Semua episode ditutup');
  } else add('ICU_ADMIT', 'Episode rawat intensif tercatat (ICU/ICCU/PICU/NICU/HCU)', 'WARN', 'Alat bantu napas tercatat tanpa episode intensif — bila di luar ICU, LOS ICU = 0', false);
  // Alat bantu napas
  if (live.length) {
    const running = live.filter(r => r.running);
    add('RESP_TIMES', 'Waktu mulai & selesai alat bantu napas lengkap', running.length ? (e.closed_at ? 'MISSING' : 'WARN') : 'OK',
      running.length ? `${running.map(r => RESP_SHORT[r.kind]).join(', ')} masih berjalan${e.closed_at ? ' padahal kunjungan selesai' : ''}` : `${live.length} episode lengkap`);
    const unval = live.filter(r => r.status !== 'VALIDATED');
    add('RESP_VALID', 'Divalidasi & ditandatangani dokter (QR)', unval.length ? 'MISSING' : 'OK', unval.length ? `${unval.length} episode menunggu validasi dokter` : 'Semua tervalidasi');
    const have = new Set(dx.filter(d => d.code_system === 'ICD-9-CM').map(d => d.code));
    const need = [...new Set(live.filter(r => !r.running).flatMap(r => r.codes.map(c => c.code)))];
    const miss = need.filter(c => !have.has(c));
    add('RESP_CODE', 'Kode ICD-9-CM tindakan tercatat di Diagnosa/Tindakan', !need.length ? 'NA' : miss.length ? 'MISSING' : 'OK', !need.length ? 'Kode diusulkan setelah alat dilepas' : miss.length ? `Belum tercatat: ${miss.join(', ')}` : need.join(', '));
    const gaps = live.map(r => ({ r, gap: settingGap(r, setAll) })).filter(x => x.gap > cfg.setting_max_gap_h);
    add('RESP_SETTING', `Setting alat tercatat minimal tiap ${cfg.setting_max_gap_h} jam`, gaps.length ? 'MISSING' : 'OK', gaps.length ? `${gaps.length} episode punya jeda setting > ${cfg.setting_max_gap_h} jam` : 'Setting lengkap', true);
    const prol = live.filter(r => r.prolonged && !txt(r.prolong_eval));
    add('RESP_PROLONG', `Evaluasi ventilator prolong (> ${cfg.prolong_hours} jam)`, !live.some(r => r.prolonged) ? 'NA' : prol.length ? 'MISSING' : 'OK', prol.length ? `${prol.length} episode > ${cfg.prolong_hours} jam belum dievaluasi` : live.some(r => r.prolonged) ? 'Evaluasi tercatat' : 'Tidak ada pemakaian > 72 jam');
    const inv = live.filter(r => r.kind === 'INVASIVE');
    if (inv.length) {
      const noVap = inv.filter(r => !vap.some(v => new Date(v.start_at) <= new Date(r.count_end || now) && (!v.end_at || new Date(v.end_at) >= new Date(r.start_at))));
      add('RESP_VAP', 'Surveilans VAP (PPI) berjalan selama ventilasi invasif', noVap.length ? 'WARN' : 'OK', noVap.length ? 'Belum ada episode VAP di tab Pengkajian PPI' : 'Episode VAP tercatat', false);
    }
  }
  // Observasi & balance per hari intensif
  if (stays.length) {
    const days = [];
    for (const s of stays) { let d = obsDateOf(s.admit_at, cfg); const end = obsDateOf(s.discharge_at || e.closed_at || new Date(), cfg); for (let i = 0; d <= end && i < 120; i++, d = addDays(d, 1)) if (!days.includes(d)) days.push(d); }
    const today = obsDateOf(new Date(), cfg);
    const done = days.filter(d => d < today);
    if (done.length) {
      const [vs, fl, so] = await Promise.all([
        q(`SELECT measured_at FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final'`, [encounterId]),
        q(`SELECT recorded_at FROM icu.fluid WHERE encounter_id = $1 AND status = 'FINAL'`, [encounterId]),
        q(`SELECT obs_date::text AS d FROM icu.signoff WHERE encounter_id = $1 AND status = 'FINAL'`, [encounterId]),
      ]);
      const per = rows => rows.reduce((m, r) => { const k = obsDateOf(r.measured_at || r.recorded_at, cfg); m[k] = (m[k] || 0) + 1; return m; }, {});
      const pv = per(vs), pf = per(fl), sd = new Set(so.map(x => x.d));
      const lowV = done.filter(d => (pv[d] || 0) < cfg.obs_min_per_day), noF = done.filter(d => !pf[d]), noS = done.filter(d => !sd.has(d));
      add('OBS_DAILY', `TTV intensif ≥ ${cfg.obs_min_per_day}×/hari`, lowV.length ? 'MISSING' : 'OK', lowV.length ? `Kurang pada ${lowV.length} dari ${done.length} hari` : `${done.length} hari lengkap`);
      add('FLUID_DAILY', 'Balance cairan setiap hari rawat intensif', noF.length ? 'MISSING' : 'OK', noF.length ? `Kosong pada ${noF.length} dari ${done.length} hari` : `${done.length} hari lengkap`);
      add('SIGNOFF', 'Lembar observasi harian diselesaikan (TTD pasien/keluarga)', noS.length ? 'WARN' : 'OK', noS.length ? `${noS.length} hari belum diselesaikan` : 'Lengkap', false);
    }
  }
  // Resume medis menyebut alat bantu napas (verifikator membaca resume)
  if (cfg.resume_keyword && live.length) {
    const r = await one(`SELECT concat_ws(' ', n.s, n.o, n.a, n.p, n.instruction) AS t FROM cws.clinical_note n WHERE n.encounter_id = $1 AND n.note_type = 'RESUME' AND n.status IN ('signed','amended') ORDER BY n.signed_at DESC NULLS LAST LIMIT 1`, [encounterId]).catch(() => null);
    const kw = /ventilat|intubas|ett|trakeostom|niv|cpap|bipap|hfnc|high flow/i;
    add('RESUME', 'Resume medis menyebut alat bantu napas & durasinya', !r ? (e.closed_at ? 'MISSING' : 'NA') : kw.test(r.t || '') ? 'OK' : 'WARN', !r ? 'Resume belum ditandatangani' : kw.test(r.t || '') ? 'Disebut di resume' : 'Resume tidak menyebut ventilator/NIV/HFNC', false);
  }
  const invasiveH = live.filter(r => r.kind === 'INVASIVE').reduce((a, r) => a + r.hours, 0);
  const losH = stays.reduce((a, s) => a + stayHours(s), 0);
  const eklaim = {
    icu_indikator: stays.length ? 1 : 0, icu_los: stays.reduce((a, s) => a + losDays(stayHours(s)), 0), icu_hours: Math.round(losH * 10) / 10,
    ventilator_hour: Math.floor(invasiveH), ventilator_hour_exact: Math.round(invasiveH * 100) / 100,
    procedures: [...new Map(live.filter(r => r.end_at).flatMap(r => r.codes).map(c => [c.code, c])).values()], // hanya alat yang sudah dilepas (kode final)
  };
  const req = items.filter(i => i.required && i.status !== 'NA');
  return { applicable: true, items, eklaim, pct: req.length ? Math.round((req.filter(i => i.status === 'OK').length / req.length) * 100) : 100, missing: req.filter(i => i.status !== 'OK').length };
}
/* Jeda terpanjang (jam) antar catatan setting dalam satu episode alat, termasuk mulai→setting pertama dan setting terakhir→selesai/sekarang */
function settingGap(r, all) {
  const times = ((all || []).filter(s => s.support_id === r.id).map(s => s.recorded_at)).map(t => new Date(t).getTime()).sort((a, b) => a - b);
  const start = new Date(r.start_at).getTime(), end = r.end_at ? new Date(r.end_at).getTime() : Date.now();
  const pts = [start, ...times.filter(t => t >= start - 3600e3 && t <= end), end];
  let gap = 0; for (let i = 1; i < pts.length; i++) gap = Math.max(gap, (pts[i] - pts[i - 1]) / 3600e3);
  return gap;
}

/* ---------- Aksi ---------- */
const isDoctor = user => /^DOKTER/.test(user.group_kode || '') || user.group_is_system === true;
async function ownedResp(encounterId, id) {
  if (!isUuid(id)) fail('Data alat bantu napas tidak valid.');
  const r = await one(`SELECT * FROM icu.resp_support WHERE id = $1`, [id]);
  if (!r || r.encounter_id !== encounterId) fail('Data alat bantu napas tidak ditemukan pada kunjungan ini.', 404);
  return r;
}
function respInput(b, e, prev = {}) {
  const v = {
    kind: prev.kind || (['INVASIVE', 'NIV', 'HFNC'].includes(b.kind) ? b.kind : null),
    indications: Array.isArray(b.indications) ? b.indications.filter(x => INDICATIONS.some(i => i[0] === x)) : prev.indications || [],
    indication_other: b.indication_other !== undefined ? txt(b.indication_other, 300) : prev.indication_other || '',
    diagnosis_text: b.diagnosis_text !== undefined ? txt(b.diagnosis_text, 500) : prev.diagnosis_text || '',
    airway: b.airway !== undefined ? (['ETT', 'TRAKEOSTOMI'].includes(b.airway) ? b.airway : null) : prev.airway ?? null,
    airway_facility: b.airway_facility !== undefined ? (['RSUD', 'RS_PERUJUK'].includes(b.airway_facility) ? b.airway_facility : null) : prev.airway_facility ?? null,
    airway_at: b.airway_at !== undefined ? localTs(b.airway_at) : prev.airway_at ?? null,
    start_at: b.start_at !== undefined ? localTs(b.start_at) : prev.start_at ?? null,
    extubation_at: b.extubation_at !== undefined ? localTs(b.extubation_at) : prev.extubation_at ?? null,
    end_at: b.end_at !== undefined ? localTs(b.end_at) : prev.end_at ?? null,
    end_reason: b.end_reason !== undefined ? txt(b.end_reason, 300) : prev.end_reason || '',
    note: b.note !== undefined ? txt(b.note, 2000) : prev.note || '',
  };
  if (!v.kind) fail('Pilih jenis alat bantu napas (Ventilator invasif, NIV, atau HFNC).', 400, { field: 'kind' });
  if (!v.indications.length && !v.indication_other) fail('Pilih minimal satu indikasi pemasangan.', 400, { field: 'indications' });
  if (!v.start_at) fail('Tanggal & jam mulai wajib diisi.', 400, { field: 'start_at' });
  if (v.kind === 'INVASIVE') {
    if (!v.airway) fail('Pilih jalan napas: intubasi atau trakeostomi.', 400, { field: 'airway' });
    if (!v.airway_facility) fail('Pilih fasilitas tempat intubasi/trakeostomi dilakukan.', 400, { field: 'airway_facility' });
    if (!v.airway_at) fail(`Tanggal & jam ${v.airway === 'ETT' ? 'intubasi' : 'trakeostomi'} wajib diisi.`, 400, { field: 'airway_at' });
    if (v.start_at < v.airway_at && v.airway === 'ETT') fail('Ventilator tidak dapat dimulai sebelum intubasi.', 400, { field: 'start_at' });
  } else { v.airway = null; v.airway_facility = null; v.airway_at = null; v.extubation_at = null; }
  for (const [k, l] of [['airway_at', 'Waktu intubasi/trakeostomi'], ['start_at', 'Waktu mulai'], ['extubation_at', 'Waktu ekstubasi'], ['end_at', 'Waktu selesai/pelepasan']]) notFuture(v[k], k, l);
  if (v.end_at && v.end_at < v.start_at) fail('Tanggal selesai tidak boleh lebih awal dari tanggal mulai.', 400, { field: 'end_at' });
  if (v.extubation_at && v.airway_at && v.extubation_at < v.airway_at) fail('Waktu ekstubasi tidak boleh sebelum intubasi.', 400, { field: 'extubation_at' });
  if (v.extubation_at && v.airway !== 'ETT') v.extubation_at = null;
  const arr = new Date(e.arrival_at).getTime();
  if (!(v.kind === 'INVASIVE' && v.airway_facility === 'RS_PERUJUK') && v.start_at.getTime() < arr - 3600e3) fail('Waktu mulai lebih awal dari kedatangan pasien. Bila alat dipasang di RS perujuk, pilih fasilitas "RS perujuk".', 400, { field: 'start_at' });
  return v;
}
const canonical = (r, e, extra) => JSON.stringify({ id: r.id, encounter: e.encounter_number, mrn: e.mrn, kind: r.kind, airway: r.airway, facility: r.airway_facility,
  airway_at: r.airway_at && new Date(r.airway_at).toISOString(), start_at: new Date(r.start_at).toISOString(), extubation_at: r.extubation_at && new Date(r.extubation_at).toISOString(),
  end_at: r.end_at && new Date(r.end_at).toISOString(), technique: r.technique, indications: r.indications, ...extra });
// Durasi & kode hanya ikut di-hash bila alat sudah dilepas (saat masih terpasang durasinya terus bertambah)
const signExtra = (r, d, by, at) => ({ hours: r.end_at ? d.hours : null, codes: r.end_at ? d.codes.map(c => c.code) : null, validated_by: by, validated_at: at });
async function signQ(user, r, e, cfg) {
  const d = decorate(r, e, cfg);
  const at = new Date();
  const hash = createHash('sha256').update(canonical(r, e, signExtra(r, d, user.id, at.toISOString()))).digest('hex');
  const token = r.verify_token || randomBytes(12).toString('base64url');
  const qs = [[`UPDATE icu.resp_support SET status = 'VALIDATED', validated_by = $2, validated_at = $3, sign_hash = $4, verify_token = $5, updated_at = now() WHERE id = $1`, [r.id, user.id, at, hash, token]],
    logQ(user.id, r.encounter_id, 'resp', r.id, 'VALIDATE', null, { hash, hours: d.hours, codes: d.codes.map(c => c.code) })];
  // SATUSEHAT (outbox): Procedure ICD-9-CM dengan performedPeriod — hanya setelah alat dilepas; worker integrasi yang mengirim
  if (r.end_at) for (const c of d.codes) qs.push([`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
    VALUES ('Procedure','icu_resp_support',$1,'POST','Procedure',$2,$3) ON CONFLICT (idempotency_key) DO NOTHING`, [r.id, `icu_resp:${r.id}:${c.code}:${hash.slice(0, 16)}`,
    JSON.stringify({ resourceType: 'Procedure', status: 'completed', category: { system: 'http://snomed.info/sct', code: '277132007', display: 'Therapeutic procedure' },
      code: { coding: [{ system: 'http://hl7.org/fhir/sid/icd-9-cm', code: c.code, display: c.display }] }, subject: e.patient_id, encounter: e.encounter_id,
      performedPeriod: { start: d.count_start, end: d.count_end }, note: [{ text: `${RESP_SHORT[r.kind]} ${d.hours} jam` }] })]]);
  return qs;
}

export async function act(user, encounterId, b, { canValidate = false } = {}) {
  const { e: base } = await writable(user, encounterId, { allowClosed: true });
  const e = await encounterCtx(encounterId);
  const cfg = await settings();
  const pid = base.patient_id;
  const a = txt(b.action, 30);
  const reasonReq = (min = 5) => { const r = txt(b.reason, 300); if (r.length < min) fail('Alasan wajib diisi (minimal 5 karakter).', 400, { field: 'reason' }); return r; };

  if (a === 'stay_start') {
    if (await one(`SELECT 1 FROM icu.stay WHERE encounter_id = $1 AND status = 'ACTIVE'`, [encounterId])) fail('Episode rawat intensif masih aktif.', 409);
    const kind = UNIT_KIND[b.unit_kind] ? b.unit_kind : fail('Pilih jenis ruang intensif.', 400, { field: 'unit_kind' });
    const at = localTs(b.admit_at) || new Date(); notFuture(at, 'admit_at', 'Waktu masuk');
    if (at.getTime() < new Date(e.arrival_at).getTime() - 3600e3) fail('Waktu masuk intensif lebih awal dari kedatangan pasien.', 400, { field: 'admit_at' });
    const prio = ADMIT_PRIORITY.some(p => p[0] === b.admit_priority) ? b.admit_priority : fail('Pilih prioritas masuk.', 400, { field: 'admit_priority' });
    const reason = txt(b.admit_reason, 1000); if (reason.length < 5) fail('Tuliskan indikasi/alasan masuk ruang intensif.', 400, { field: 'admit_reason' });
    const s = await one(`INSERT INTO icu.stay (encounter_id, patient_id, unit_kind, ward_id, ward_name, origin, admit_at, admit_priority, admit_reason, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [encounterId, pid, kind, isUuid(b.ward_id) ? b.ward_id : null, txt(b.ward_name, 160), txt(b.origin, 160), at, prio, reason, user.id]);
    await tx([logQ(user.id, encounterId, 'stay', s.id, 'START', null, { kind, at }), evQ(user.id, encounterId, pid, 'icu_stay', s.id, 'CREATE', { kind })]);
    return { id: s.id };
  }
  if (a === 'stay_close') {
    const s = await one(`SELECT * FROM icu.stay WHERE encounter_id = $1 AND status = 'ACTIVE'`, [encounterId]) || fail('Tidak ada episode intensif aktif.', 404);
    const at = localTs(b.discharge_at) || new Date(); notFuture(at, 'discharge_at', 'Waktu keluar');
    if (at < new Date(s.admit_at)) fail('Waktu keluar tidak boleh sebelum waktu masuk.', 400, { field: 'discharge_at' });
    const to = DISCHARGE_TO.some(d => d[0] === b.discharge_to) ? b.discharge_to : fail('Pilih tujuan keluar.', 400, { field: 'discharge_to' });
    await tx([[`UPDATE icu.stay SET status = 'CLOSED', discharge_at = $2, discharge_to = $3, discharge_note = $4, closed_by = $5, updated_at = now() WHERE id = $1`, [s.id, at, to, txt(b.discharge_note, 1000), user.id]],
      logQ(user.id, encounterId, 'stay', s.id, 'CLOSE', null, { at, to })]);
    const open = await q(`SELECT kind FROM icu.resp_support WHERE encounter_id = $1 AND end_at IS NULL AND status <> 'ENTERED_IN_ERROR'`, [encounterId]);
    return { ok: true, warning: open.length ? `${open.map(o => RESP_SHORT[o.kind]).join(', ')} masih tercatat berjalan — lepaskan bila alat sudah tidak dipakai.` : null };
  }
  if (a === 'stay_update') {
    const s = await one(`SELECT * FROM icu.stay WHERE id = $1 AND encounter_id = $2 AND status <> 'ENTERED_IN_ERROR'`, [b.id, encounterId]) || fail('Episode intensif tidak ditemukan.', 404);
    const reason = reasonReq();
    const at = b.admit_at ? localTs(b.admit_at) : new Date(s.admit_at); notFuture(at, 'admit_at', 'Waktu masuk');
    const out = b.discharge_at ? localTs(b.discharge_at) : s.discharge_at ? new Date(s.discharge_at) : null;
    if (out && out < at) fail('Waktu keluar tidak boleh sebelum waktu masuk.', 400, { field: 'discharge_at' });
    const prio = ADMIT_PRIORITY.some(p => p[0] === b.admit_priority) ? b.admit_priority : s.admit_priority;
    await tx([[`UPDATE icu.stay SET admit_at = $2, discharge_at = $3, admit_priority = $4, admit_reason = $5, unit_kind = $6, updated_at = now() WHERE id = $1`,
      [s.id, at, out, prio, txt(b.admit_reason ?? s.admit_reason, 1000), UNIT_KIND[b.unit_kind] ? b.unit_kind : s.unit_kind]],
      logQ(user.id, encounterId, 'stay', s.id, 'UPDATE', { admit_at: s.admit_at, discharge_at: s.discharge_at, admit_priority: s.admit_priority }, { admit_at: at, discharge_at: out, admit_priority: prio }, reason)]);
    return { ok: true };
  }

  if (a === 'resp_start' || a === 'resp_reinstall') {
    let prev = null;
    if (a === 'resp_reinstall') {
      prev = await ownedResp(encounterId, b.of);
      if (prev.kind !== 'INVASIVE' || !prev.end_at || prev.status === 'ENTERED_IN_ERROR') fail('Terpasang kembali hanya untuk ventilator invasif yang sudah dilepas.', 409);
      b = { ...b, kind: 'INVASIVE', indications: b.indications || prev.indications, indication_other: b.indication_other ?? prev.indication_other, diagnosis_text: b.diagnosis_text ?? prev.diagnosis_text,
        airway: b.airway || prev.airway, airway_facility: 'RSUD', airway_at: b.airway_at || (prev.airway === 'TRAKEOSTOMI' ? new Date(prev.airway_at).toISOString() : b.start_at) };
    }
    const v = respInput(b, e);
    if (prev && v.start_at < new Date(prev.end_at)) fail('Waktu terpasang kembali harus setelah pelepasan sebelumnya.', 400, { field: 'start_at' });
    const open = await q(`SELECT * FROM icu.resp_support WHERE encounter_id = $1 AND end_at IS NULL AND status <> 'ENTERED_IN_ERROR'`, [encounterId]);
    if (open.length && !b.end_open) fail(`${open.map(o => RESP_SHORT[o.kind]).join(', ')} masih berjalan. Akhiri lebih dulu, atau centang "Akhiri alat yang sedang berjalan".`, 409, { code: 'ICU-OPEN', field: 'end_open' });
    const stay = await one(`SELECT id FROM icu.stay WHERE encounter_id = $1 AND status = 'ACTIVE'`, [encounterId]);
    const qs = [];
    for (const o of open) {
      if (v.start_at < new Date(o.start_at)) fail(`Waktu mulai lebih awal dari ${RESP_SHORT[o.kind]} yang sedang berjalan.`, 400, { field: 'start_at' });
      qs.push([`UPDATE icu.resp_support SET end_at = $2, end_reason = $3, status = CASE WHEN status = 'VALIDATED' THEN 'DRAFT' ELSE status END, validated_at = NULL, validated_by = NULL, updated_by = $4, updated_at = now() WHERE id = $1`,
        [o.id, v.start_at, `Beralih ke ${RESP_SHORT[v.kind]}`, user.id]], logQ(user.id, encounterId, 'resp', o.id, 'END', null, { end_at: v.start_at, switch_to: v.kind }));
    }
    // Satu transaksi: tutup alat lama lalu simpan alat baru (unique index uq_icu_resp_open mencegah dua alat aktif bila dua petugas menyimpan bersamaan)
    const r = { id: randomUUID(), encounter_id: encounterId, patient_id: pid, stay_id: stay?.id || null, kind: v.kind, indications: v.indications, indication_other: v.indication_other, diagnosis_text: v.diagnosis_text,
      airway: v.airway, airway_facility: v.airway_facility, airway_at: v.airway_at, start_at: v.start_at, technique: prev ? 'REINSTALLED' : 'CONTINUOUS', reinstall_of: prev?.id || null,
      extubation_at: v.extubation_at, end_at: v.end_at, end_reason: v.end_reason, note: v.note, status: 'DRAFT', verify_token: null };
    qs.push([`INSERT INTO icu.resp_support (id, encounter_id, patient_id, stay_id, kind, indications, indication_other, diagnosis_text, airway, airway_facility, airway_at, start_at, technique, reinstall_of, extubation_at, end_at, end_reason, note, created_by, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$19)`,
      [r.id, encounterId, pid, r.stay_id, v.kind, v.indications, v.indication_other, v.diagnosis_text, v.airway, v.airway_facility, v.airway_at, v.start_at, r.technique, r.reinstall_of, v.extubation_at, v.end_at, v.end_reason, v.note, user.id]]);
    qs.push(logQ(user.id, encounterId, 'resp', r.id, prev ? 'REINSTALL' : 'START', null, { kind: v.kind, start_at: v.start_at }), evQ(user.id, encounterId, pid, 'icu_resp', r.id, 'CREATE', { kind: v.kind }));
    if (b.sign && canValidate && isDoctor(user)) qs.push(...await signQ(user, r, e, cfg));
    try { await tx(qs); }
    catch (err) { if (err?.code === '23505') fail('Alat bantu napas lain baru saja dicatat oleh petugas lain. Muat ulang halaman lalu periksa kembali.', 409, { code: 'ICU-OPEN' }); throw err; }
    // Ventilator invasif yang diakhiri otomatis (beralih alat): tutup juga episode surveilans VAP-nya
    for (const o of open) if (o.ppi_episode_id) await ppiClose(user, o.ppi_episode_id, { end_at: (o.extubation_at ? new Date(o.extubation_at) : v.start_at).toISOString() }).catch(() => null);
    // Surveilans VAP otomatis saat ventilasi invasif dimulai (PPI: episode dimulai dari dokumentasi pelaksanaan)
    let vap = null;
    if (v.kind === 'INVASIVE' && !v.end_at) {
      try {
        const act0 = await one(`SELECT id FROM ppi.episode WHERE encounter_id = $1 AND type_code = 'VAP' AND status = 'ACTIVE'`, [encounterId]);
        const id = act0?.id || (await ppiStart(user, encounterId, { type: 'VAP', start_at: (v.airway_at && v.airway_facility === 'RSUD' ? v.airway_at : v.start_at).toISOString(), answers: { jalan_napas: v.airway === 'TRAKEOSTOMI' ? 'Trakeostomi' : 'ETT oral' }, note: 'Otomatis dari Observasi Intensif' })).id;
        await q(`UPDATE icu.resp_support SET ppi_episode_id = $2, ppi_auto = $3 WHERE id = $1`, [r.id, id, !act0]); vap = { id, created: !act0 };
      } catch (err) { vap = { error: err.message }; }
    }
    return { id: r.id, vap };
  }
  if (a === 'resp_update' || a === 'resp_end') {
    const r = await ownedResp(encounterId, b.id);
    if (r.status === 'ENTERED_IN_ERROR') fail('Data sudah ditandai salah input.', 409);
    if (a === 'resp_end' && r.end_at) fail('Alat sudah tercatat dilepas. Gunakan "Koreksi" untuk mengubah waktunya.', 409);
    if (a === 'resp_end' && !b.end_at) fail('Tanggal & jam pelepasan wajib diisi.', 400, { field: 'end_at' });
    const reason = a === 'resp_update' ? reasonReq() : txt(b.reason, 300);
    const v = respInput(a === 'resp_end' ? { end_at: b.end_at, extubation_at: b.extubation_at, end_reason: b.end_reason, note: b.note } : b, e, r);
    if (a === 'resp_end' && r.airway === 'ETT' && !v.extubation_at && !txt(b.end_reason)) fail('Pasien terintubasi: isi waktu ekstubasi, atau tuliskan keterangan (mis. meninggal/dirujuk dalam keadaan terintubasi).', 400, { field: 'extubation_at' });
    const wasValid = r.status === 'VALIDATED';
    const qs = [[`UPDATE icu.resp_support SET indications = $2, indication_other = $3, diagnosis_text = $4, airway = $5, airway_facility = $6, airway_at = $7, start_at = $8, extubation_at = $9, end_at = $10, end_reason = $11, note = $12,
        status = 'DRAFT', validated_at = NULL, validated_by = NULL, updated_by = $13, updated_at = now() WHERE id = $1`,
      [r.id, v.indications, v.indication_other, v.diagnosis_text, v.airway, v.airway_facility, v.airway_at, v.start_at, v.extubation_at, v.end_at, v.end_reason, v.note, user.id]],
      logQ(user.id, encounterId, 'resp', r.id, a === 'resp_end' ? 'END' : 'UPDATE', { start_at: r.start_at, end_at: r.end_at, airway_at: r.airway_at, extubation_at: r.extubation_at, status: r.status },
        { start_at: v.start_at, end_at: v.end_at, airway_at: v.airway_at, extubation_at: v.extubation_at }, reason || null)];
    if (b.sign && canValidate && isDoctor(user)) qs.push(...await signQ(user, { ...r, ...v }, e, cfg));
    await tx(qs);
    if (a === 'resp_end' && r.ppi_episode_id) await ppiClose(user, r.ppi_episode_id, { end_at: (v.extubation_at || v.end_at).toISOString() }).catch(() => null);
    return { ok: true, revalidate: wasValid && !(b.sign && canValidate && isDoctor(user)) };
  }
  if (a === 'resp_validate') {
    if (!canValidate || !isDoctor(user)) fail('Validasi & tanda tangan hanya oleh dokter (DPJP/dokter jaga) yang diberi hak validasi.', 403);
    const r = await ownedResp(encounterId, b.id);
    if (r.status === 'ENTERED_IN_ERROR') fail('Data sudah ditandai salah input.', 409);
    if (r.status === 'VALIDATED') fail('Sudah tervalidasi.', 409);
    await tx(await signQ(user, r, e, cfg));
    return { ok: true };
  }
  if (a === 'resp_prolong') {
    const r = await ownedResp(encounterId, b.id);
    const t = txt(b.text, 2000); if (t.length < 10) fail('Tuliskan hasil evaluasi (kesiapan weaning/SBT, rencana trakeostomi, dsb.).', 400, { field: 'text' });
    await tx([[`UPDATE icu.resp_support SET prolong_eval = $2, prolong_eval_at = now(), prolong_eval_by = $3 WHERE id = $1`, [r.id, t, user.id]], logQ(user.id, encounterId, 'resp', r.id, 'PROLONG_EVAL', null, { text: t })]);
    return { ok: true };
  }
  if (a === 'resp_code') {
    const r = await ownedResp(encounterId, b.id);
    if (!r.end_at) fail('Kode durasi diusulkan setelah alat dilepas.', 409);
    const d = decorate(r, e, cfg); const done = [], errors = [];
    for (const c of d.codes) {
      try { await addProcedure(user, encounterId, { code: c.code, display: c.display }); done.push(c.code); }
      catch (err) { if (err.extra?.code === 'CWS-PROC-DUP') done.push(c.code); else errors.push(`${c.code}: ${err.message}`); }
    }
    return { done, errors };
  }

  if (a === 'setting') {
    const r = await ownedResp(encounterId, b.support_id);
    if (r.status === 'ENTERED_IN_ERROR') fail('Alat ini ditandai salah input.', 409);
    const device = DEVICE_OF[r.kind];
    const mode = txt(b.mode, 12), sub = txt(b.submode, 12) || null;
    const pp = modeParams(device, mode, sub) || fail('Pilih mode/submode yang sesuai.', 400, { field: 'mode' });
    const at = localTs(b.recorded_at) || new Date(); notFuture(at, 'recorded_at', 'Waktu setting');
    if (at < new Date(new Date(r.start_at).getTime() - 3600e3) || (r.end_at && at > new Date(r.end_at))) fail('Waktu setting di luar masa pemakaian alat.', 400, { field: 'recorded_at' });
    const params = {};
    for (const k of [...pp.req, ...pp.opt]) {
      const raw = b.params?.[k];
      if (raw === '' || raw == null) { if (pp.req.includes(k)) fail(`${PARAM[k][0]} wajib diisi.`, 400, { field: k }); continue; }
      if (k === 'ie') { const s = String(raw).replace(/\s/g, '').replace(',', '.'); if (!IE_RE.test(s)) fail('Format I:E contoh 1:2 atau 1:1.5.', 400, { field: 'ie' }); params.ie = s; continue; }
      const n = num(raw); const [l, , lo, hi] = PARAM[k];
      if (n == null || (lo != null && n < lo) || (hi != null && n > hi)) fail(`${l} ${raw} di luar rentang yang mungkin (${lo}–${hi}).`, 400, { field: k });
      params[k] = n;
    }
    const s = await one(`INSERT INTO icu.vent_setting (support_id, encounter_id, device, mode, submode, params, recorded_at, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [r.id, encounterId, device, mode, MODES[device][mode].sub ? sub : null, JSON.stringify(params), at, txt(b.note, 300), user.id]);
    await q(...logQ(user.id, encounterId, 'setting', s.id, 'CREATE', null, { mode, sub, params }));
    return { id: s.id };
  }
  if (a === 'obs') {
    const at = localTs(b.measured_at) || new Date(); notFuture(at, 'measured_at', 'Waktu observasi');
    const v = {};
    for (const [k, [l, , lo, hi]] of Object.entries(OBS_FIELDS)) { const n = num(b[k]); if (n == null) continue; if (n < lo || n > hi) fail(`${l} ${n} di luar rentang yang mungkin (${lo}–${hi}).`, 400, { field: k }); v[k] = n; }
    const ram = num(b.ramsay); if (ram != null && !(ram >= 1 && ram <= 6)) fail('Skala Ramsay 1–6.', 400, { field: 'ramsay' });
    for (const k of ['pupil_l', 'pupil_r']) { const n = num(b[k]); if (n == null) continue; if (n < PUPIL_MIN || n > PUPIL_MAX) fail(`Ukuran pupil ${PUPIL_MIN}–${PUPIL_MAX} mm.`, 400, { field: k }); v[k] = n; }
    const rl = PUPIL_REFLEX[b.reflex_l] ? b.reflex_l : null, rr = PUPIL_REFLEX[b.reflex_r] ? b.reflex_r : null;
    if (!Object.keys(v).length && ram == null) fail('Isi minimal satu parameter observasi intensif.');
    const o = await one(`INSERT INTO icu.obs (encounter_id, patient_id, measured_at, gda, vte, mv, ppeak, ramsay, pupil_l, pupil_r, reflex_l, reflex_r, note, recorded_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`, [encounterId, pid, at, v.gda ?? null, v.vte ?? null, v.mv ?? null, v.ppeak ?? null, ram, v.pupil_l ?? null, v.pupil_r ?? null, rl, rr, txt(b.note, 300), user.id]);
    await q(...logQ(user.id, encounterId, 'obs', o.id, 'CREATE'));
    return { id: o.id };
  }
  if (a === 'med_note') {
    const it = isUuid(b.rx_item_id) ? await one(`SELECT i.id, i.name, i.signa, i.route FROM cws.prescription_item i JOIN cws.prescription p ON p.id = i.prescription_id WHERE i.id = $1 AND p.encounter_id = $2`, [b.rx_item_id, encounterId]) : null;
    if (!it) fail('Pilih obat dari resep aktif pasien ini.', 400, { field: 'rx_item_id' });
    const at = localTs(b.noted_at) || new Date(); notFuture(at, 'noted_at', 'Waktu');
    const vol = num(b.volume_ml); if (vol != null && (vol < 0 || vol > 5000)) fail('Volume 0–5000 mL.', 400, { field: 'volume_ml' });
    const note = txt(b.note, 500), dr = txt(b.dose_route, 160) || [it.signa, it.route].filter(Boolean).join(' · ');
    if (!note && vol == null) fail('Isi keterangan atau volume cairan obat.', 400, { field: 'note' });
    const m = await one(`INSERT INTO icu.med_note (encounter_id, rx_item_id, drug_name, dose_route, note, volume_ml, noted_at, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [encounterId, it.id, it.name, dr, note, vol, at, user.id]);
    await q(...logQ(user.id, encounterId, 'med_note', m.id, 'CREATE'));
    return { id: m.id };
  }
  if (a === 'transfusion') {
    const comp = BLOOD[b.component] ? b.component : fail('Pilih jenis darah.', 400, { field: 'component' });
    const vol = num(b.volume_ml); if (!(vol > 0 && vol <= 2000)) fail('Volume transfusi 1–2000 cc.', 400, { field: 'volume_ml' });
    const at = localTs(b.given_at) || new Date(); notFuture(at, 'given_at', 'Waktu transfusi');
    const t = await one(`INSERT INTO icu.transfusion (encounter_id, component, volume_ml, given_at, bag_no, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [encounterId, comp, vol, at, txt(b.bag_no, 40), txt(b.note, 300), user.id]);
    await q(...logQ(user.id, encounterId, 'transfusion', t.id, 'CREATE', null, { comp, vol }));
    return { id: t.id };
  }
  if (a === 'fluid') {
    const dir = FLUID_DIR[b.category] || fail('Pilih jenis cairan.', 400, { field: 'category' });
    const vol = num(b.volume_ml); if (vol == null || vol < 0 || vol > 10000) fail('Volume 0–10.000 mL.', 400, { field: 'volume_ml' });
    const at = localTs(b.recorded_at) || new Date(); notFuture(at, 'recorded_at', 'Waktu');
    const f = await one(`INSERT INTO icu.fluid (encounter_id, recorded_at, direction, category, volume_ml, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [encounterId, at, dir, b.category, vol, txt(b.note, 300), user.id]);
    await q(...logQ(user.id, encounterId, 'fluid', f.id, 'CREATE', null, { cat: b.category, vol }));
    return { id: f.id, date: obsDateOf(at, cfg) };
  }
  if (a === 'weight') {
    if (!isDate(b.date)) fail('Tanggal tidak valid.');
    const w = num(b.weight_kg); if (w != null && !(w > 0.3 && w <= 400)) fail('Berat badan 0,3–400 kg.', 400, { field: 'weight_kg' });
    await q(`INSERT INTO icu.fluid_day (encounter_id, obs_date, weight_kg, updated_by) VALUES ($1,$2,$3,$4) ON CONFLICT (encounter_id, obs_date) DO UPDATE SET weight_kg = EXCLUDED.weight_kg, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [encounterId, b.date, w, user.id]);
    return { ok: true };
  }
  if (a === 'signoff') {
    if (!isDate(b.date)) fail('Tanggal tidak valid.');
    const name = txt(b.signer_name, 120), rel = txt(b.signer_relation, 40);
    if (name.length < 2) fail('Nama pasien/keluarga yang menandatangani wajib diisi.', 400, { field: 'signer_name' });
    if (!rel) fail('Pilih hubungan dengan pasien.', 400, { field: 'signer_relation' });
    const sig = txt(b.signature, 400000);
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(sig)) fail('Tanda tangan belum dibuat.', 400, { field: 'signature' });
    if (await one(`SELECT 1 FROM icu.signoff WHERE encounter_id = $1 AND obs_date = $2 AND status = 'FINAL'`, [encounterId, b.date])) fail('Lembar observasi tanggal ini sudah diselesaikan.', 409);
    const j = await journey(user, encounterId, { date: b.date, crossUnit: true });
    const dw = dayWindow(b.date, cfg);
    const summary = { balance: j.fluid.balance, weight: j.fluid.weight, resp: j.resp.filter(r => r.status !== 'ENTERED_IN_ERROR').map(r => ({ kind: r.kind, hours: r.hours, running: r.running })),
      vitals: Number((await one(`SELECT count(*)::int AS n FROM cws.vital_sign WHERE encounter_id = $1 AND status = 'final' AND measured_at >= $2 AND measured_at < $3`, [encounterId, dw.from, dw.to]))?.n || 0),
      obs: Number((await one(`SELECT count(*)::int AS n FROM icu.obs WHERE encounter_id = $1 AND status = 'FINAL' AND measured_at >= $2 AND measured_at < $3`, [encounterId, dw.from, dw.to]))?.n || 0) };
    const hash = createHash('sha256').update(JSON.stringify({ enc: e.encounter_number, date: b.date, name, rel, summary, sig: createHash('sha256').update(sig).digest('hex') })).digest('hex');
    const s = await one(`INSERT INTO icu.signoff (encounter_id, obs_date, signer_name, signer_relation, signature, nurse_id, summary, doc_hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [encounterId, b.date, name, rel, sig, user.id, JSON.stringify(summary), hash]);
    await q(...logQ(user.id, encounterId, 'signoff', s.id, 'CREATE', null, { date: b.date, hash }));
    return { id: s.id, hash };
  }
  if (a === 'void') {
    const reason = reasonReq();
    const T = { setting: 'vent_setting', obs: 'obs', med_note: 'med_note', transfusion: 'transfusion', fluid: 'fluid', resp: 'resp_support', stay: 'stay', signoff: 'signoff' };
    const t = T[b.resource] || fail('Jenis data tidak valid.');
    if (!isUuid(b.id)) fail('Data tidak valid.');
    const owner = t === 'resp_support' || t === 'stay' ? 'created_by' : t === 'signoff' ? 'nurse_id' : 'recorded_by';
    const row = await one(`SELECT id, encounter_id, status, ${owner} AS owner FROM icu.${t} WHERE id = $1`, [b.id]);
    if (!row || row.encounter_id !== encounterId) fail('Data tidak ditemukan pada kunjungan ini.', 404);
    if (row.status === 'ENTERED_IN_ERROR') fail('Sudah ditandai salah input.', 409);
    if (row.owner !== user.id && !(canValidate && isDoctor(user))) fail('Hanya perekam atau dokter validator yang dapat menandai salah input.', 403);
    await tx([[`UPDATE icu.${t} SET status = 'ENTERED_IN_ERROR', error_reason = $2 WHERE id = $1`, [b.id, reason]], logQ(user.id, encounterId, b.resource, b.id, 'ENTERED_IN_ERROR', { status: row.status }, null, reason)]);
    // Ventilator salah input: batalkan episode VAP yang dibuat otomatis untuknya (episode PPI yang sudah ada sebelumnya dibiarkan)
    if (t === 'resp_support') {
      const ep = await one(`SELECT r.ppi_episode_id AS id FROM icu.resp_support r JOIN ppi.episode p ON p.id = r.ppi_episode_id
        WHERE r.id = $1 AND r.ppi_auto AND p.status = 'ACTIVE' AND NOT EXISTS (SELECT 1 FROM icu.resp_support o WHERE o.ppi_episode_id = r.ppi_episode_id AND o.id <> r.id AND o.status <> 'ENTERED_IN_ERROR')`, [b.id]).catch(() => null);
      if (ep) await ppiClose(user, ep.id, { cancel: true, reason: `Ventilator ditandai salah input di Observasi Intensif: ${reason}`.slice(0, 300) }).catch(() => null);
    }
    return { ok: true };
  }
  fail('Aksi tidak dikenal.');
}

/* ---------- Monitor lintas unit & rekap klaim ---------- */
export async function monitor({ unit = '' } = {}) {
  const cfg = await settings();
  const rows = await q(`SELECT s.*, e.encounter_number, e.status AS enc_status, COALESCE(e.period_start, e.created_at) AS arrival_at, e.period_end, p.full_name, p.mrn, p.gender_code, p.birth_date,
      r.payer_code, py.name AS payer_name, py.payer_group,
      (SELECT ${NAME} FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id WHERE t.encounter_id = s.encounter_id AND t.assignment_role = 'PRIMARY_DPJP' AND t.valid_to IS NULL LIMIT 1) AS dpjp,
      (SELECT d.code || ' ' || d.display FROM cws.diagnosis d WHERE d.encounter_id = s.encounter_id AND d.status = 'active' AND d.code_system <> 'ICD-9-CM' ORDER BY (d.rank = 'primary') DESC, d.created_at LIMIT 1) AS dx,
      (SELECT max(v.measured_at) FROM cws.vital_sign v WHERE v.encounter_id = s.encounter_id AND v.status = 'final') AS last_vital,
      (SELECT v.ews_level FROM cws.vital_sign v WHERE v.encounter_id = s.encounter_id AND v.status = 'final' ORDER BY v.measured_at DESC LIMIT 1) AS ews_level,
      (SELECT loc.label FROM (SELECT w.name || ' · ' || rm.code || '/' || b.label AS label FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
         WHERE a.encounter_id = s.encounter_id AND a.status = 'active' LIMIT 1) loc) AS bed
    FROM icu.stay s JOIN reg.encounter e ON e.encounter_id = s.encounter_id JOIN reg.patient p ON p.patient_id = s.patient_id
    LEFT JOIN reg.registration r ON r.registration_id = e.registration_id LEFT JOIN reg.payer py ON py.code = r.payer_code
    WHERE s.status = 'ACTIVE' ${UNIT_KIND[unit] ? `AND s.unit_kind = $1` : ''} ORDER BY s.admit_at`, UNIT_KIND[unit] ? [unit] : []);
  const ids = rows.map(r => r.encounter_id);
  const resp = ids.length ? await q(`${RESP_SQL} WHERE r.encounter_id = ANY($1::uuid[]) AND r.status <> 'ENTERED_IN_ERROR' ORDER BY r.start_at`, [ids]) : [];
  const lastSet = ids.length ? await q(`SELECT DISTINCT ON (support_id) support_id, recorded_at, mode, submode, params FROM icu.vent_setting WHERE encounter_id = ANY($1::uuid[]) AND status = 'FINAL' ORDER BY support_id, recorded_at DESC`, [ids]) : [];
  const today = obsDateOf(new Date(), cfg); const win = dayWindow(today, cfg);
  const fl = ids.length ? await q(`SELECT encounter_id, direction, sum(volume_ml)::float AS v FROM icu.fluid WHERE encounter_id = ANY($1::uuid[]) AND status = 'FINAL' AND recorded_at >= $2 AND recorded_at < $3 GROUP BY 1, 2`, [ids, win.from, win.to]) : [];
  return {
    today, at: new Date().toISOString(), counts: Object.fromEntries(Object.keys(UNIT_KIND).map(k => [k, rows.filter(r => r.unit_kind === k).length])),
    rows: rows.map(s => {
      const e = { arrival_at: s.arrival_at, closed_at: null };
      const rs = resp.filter(r => r.encounter_id === s.encounter_id).map(r => decorate(r, e, cfg));
      const cur = rs.find(r => r.running) || null;
      const ls = cur ? lastSet.find(x => x.support_id === cur.id) : null;
      const tin = fl.find(f => f.encounter_id === s.encounter_id && f.direction === 'IN')?.v || 0, tout = fl.find(f => f.encounter_id === s.encounter_id && f.direction === 'OUT')?.v || 0;
      return { id: s.id, encounter_id: s.encounter_id, encounter_number: s.encounter_number, name: s.full_name, mrn: s.mrn, sex: s.gender_code, birth_date: s.birth_date, unit_kind: s.unit_kind,
        bed: s.bed || s.ward_name, origin: s.origin, admit_at: s.admit_at, day_no: Math.floor((Date.now() - new Date(s.admit_at)) / 864e5) + 1, dpjp: s.dpjp, dx: s.dx, payer: s.payer_name || s.payer_code, jkn: s.payer_group === 'jkn' || s.payer_code === 'BPJS',
        last_vital: s.last_vital, ews_level: s.ews_level, current: cur ? { kind: cur.kind, hours: cur.hours, prolonged: cur.prolonged, eval: !!txt(cur.prolong_eval), setting_at: ls?.recorded_at || null, mode: ls ? `${ls.mode}${ls.submode ? ` ${ls.submode}` : ''}` : null, fio2: ls?.params?.fio2 ?? null, peep: ls?.params?.peep ?? null } : null,
        vent_hours: rs.filter(r => r.kind === 'INVASIVE').reduce((a, r) => a + r.hours, 0), unvalidated: rs.filter(r => r.status !== 'VALIDATED').length, fluid_today: { in: tin, out: tout } };
    }),
  };
}
const CLAIM_MAX = 300;
export async function claims({ from, to, unit = '' } = {}) {
  const f = isDate(from) ? from : new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), t = isDate(to) ? to : new Date().toISOString().slice(0, 10);
  const encs = await q(`SELECT DISTINCT e.encounter_id FROM reg.encounter e WHERE EXISTS (SELECT 1 FROM icu.stay s WHERE s.encounter_id = e.encounter_id AND s.status <> 'ENTERED_IN_ERROR'
      AND (s.admit_at AT TIME ZONE 'Asia/Jakarta')::date <= $2::date AND COALESCE((s.discharge_at AT TIME ZONE 'Asia/Jakarta')::date, CURRENT_DATE) >= $1::date ${UNIT_KIND[unit] ? `AND s.unit_kind = $3` : ''})
    OR EXISTS (SELECT 1 FROM icu.resp_support r WHERE r.encounter_id = e.encounter_id AND r.status <> 'ENTERED_IN_ERROR' AND (r.start_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1::date AND $2::date ${UNIT_KIND[unit] ? 'AND false' : ''})
    LIMIT ${CLAIM_MAX + 1}`, UNIT_KIND[unit] ? [f, t, unit] : [f, t]);
  const truncated = encs.length > CLAIM_MAX;
  if (truncated) encs.length = CLAIM_MAX;
  const cfg = await settings();
  const out = [];
  for (const { encounter_id } of encs) {
    const e = await encounterCtx(encounter_id);
    const stays = await q(`SELECT * FROM icu.stay WHERE encounter_id = $1 AND status <> 'ENTERED_IN_ERROR' ORDER BY admit_at`, [encounter_id]);
    const settingsRows = await q(`SELECT support_id, recorded_at FROM icu.vent_setting WHERE encounter_id = $1 AND status = 'FINAL'`, [encounter_id]);
    const c = await claimCheck(encounter_id, { e, cfg, stays, settings: settingsRows });
    out.push({ encounter_id, encounter_number: e.encounter_number, name: e.full_name, mrn: e.mrn, payer: e.payer_name || e.payer_code, jkn: e.payer_group === 'jkn' || e.payer_code === 'BPJS', sep: e.sep_number,
      status: e.status, units: [...new Set(stays.map(s => s.unit_kind))], admit_at: stays[0]?.admit_at || null, discharge_at: stays[stays.length - 1]?.discharge_at || null, ...c.eklaim, pct: c.pct, missing: c.missing,
      gaps: c.items.filter(i => i.required && ['MISSING'].includes(i.status)).map(i => i.label) });
  }
  return { from: f, to: t, truncated, max: CLAIM_MAX, rows: out.sort((a, b) => String(b.admit_at).localeCompare(String(a.admit_at))) };
}

/* Verifikasi publik QR validasi dokter: data minimum (tanpa isi rekam medis) + cek integritas hash */
export async function publicVerify(token) {
  if (!/^[\w-]{10,40}$/.test(String(token || ''))) return { found: false };
  const r = await one(`SELECT r.*, e.encounter_number, COALESCE(e.period_start, e.created_at) AS arrival_at, e.status AS enc_status, e.period_end, p.full_name, p.mrn, ${userName('r.validated_by')} AS signer
    FROM icu.resp_support r JOIN reg.encounter e ON e.encounter_id = r.encounter_id JOIN reg.patient p ON p.patient_id = r.patient_id WHERE r.verify_token = $1`, [token]);
  if (!r) return { found: false };
  const initials = String(r.full_name || '').split(/\s+/).filter(Boolean).map(w => `${w[0]}.`).join(' ');
  const cfg = await settings();
  const e = { encounter_number: r.encounter_number, mrn: r.mrn, arrival_at: r.arrival_at, closed_at: ['finished', 'cancelled', 'entered-in-error'].includes(r.enc_status) ? r.period_end : null };
  let integrity = false;
  if (r.status === 'VALIDATED' && r.sign_hash) {
    const d = decorate(r, e, cfg);
    integrity = createHash('sha256').update(canonical(r, e, signExtra(r, d, r.validated_by, new Date(r.validated_at).toISOString()))).digest('hex') === r.sign_hash;
  }
  return { found: true, integrity, status: r.status, kind: r.kind, initials, start_at: r.start_at, end_at: r.end_at, signer: r.signer, validated_at: r.validated_at, hash: r.sign_hash };
}
