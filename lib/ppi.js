import 'server-only';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import { PPI_SETTING } from '../scripts/ppi-schema.mjs';
import { visible, bundleOf, evalLogic, ruleKeys } from './ppi-logic';

export { bundleOf, evalLogic };

/* PPI Integrated (Blueprint Final PPI Integrated RSUD R.T. Notopuro v1.0).
   Engine domain PPI: episode paparan → monitoring/bundle → rules engine → kandidat → validasi IPCN → indikator → tindak lanjut.
   Data klinis TIDAK diduplikasi: TTV, diagnosis, lab/kultur, antibiotik, operasi & lokasi dibaca dari modul sumber (ADR-001/002)
   dan ditampilkan sebagai nilai bawaan bersumber (prefill) yang tetap dapat dikoreksi petugas. Kandidat ≠ diagnosis (BR-005):
   masuk numerator hanya bila dikonfirmasi IPCN/Komite PPI dengan rasional & jejak audit (BR-006/007). */

const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const fail = (m, status = 400, extra) => { throw new WlError(m, status, extra); };
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const ymd = (d = new Date()) => new Date(d).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
const dOnly = v => v == null ? null : v instanceof Date ? v.toLocaleDateString('sv-SE') : String(v).slice(0, 10);
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));
const addDays = (d, n) => { const x = new Date(`${String(d).slice(0, 10)}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const localTs = v => {
  const s = txt(v, 25); if (!s) return null;
  const d = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s) ? new Date(`${s}:00+07:00`) : new Date(s);
  return Number.isNaN(+d) ? null : d;
};
const NAME = `COALESCE(NULLIF(concat_ws(' ', NULLIF(u.gelar_depan, ''), u.nama), '') || COALESCE(', ' || NULLIF(u.gelar_belakang, ''), ''), u.nama)`;
const userName = alias => `(SELECT ${NAME} FROM users u WHERE u.id = ${alias})`;
const DAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;
const logQ = (actor, entity, id, action, oldV = null, newV = null, reason = null) =>
  [`INSERT INTO ppi.log (actor_id, entity, entity_id, action, old_value, new_value, reason) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, entity, id == null ? null : String(id), action, oldV == null ? null : JSON.stringify(oldV), newV == null ? null : JSON.stringify(newV), reason]];

export const STATUS = { ACTIVE: 'Aktif', CLOSED: 'Selesai', CANCELLED: 'Dibatalkan' };
export const CAND_STATUS = { OPEN: 'Menunggu validasi', PENDING_EVIDENCE: 'Menunggu bukti', CONFIRMED: 'Terkonfirmasi HAIs', NOT_CASE: 'Bukan kasus' };
export const ACTION_STATUS = { OPEN: 'Terbuka', IN_PROGRESS: 'Berjalan', DONE: 'Selesai', VERIFIED: 'Terverifikasi', CANCELLED: 'Dibatalkan' };
export const PHASE_LABEL = { insert: 'Pemasangan', pre: 'Pra operasi', durante: 'Durante operasi', daily: 'Monitoring harian', audit: 'Audit' };

/* ---------- Konfigurasi ---------- */
export async function settings() {
  const r = await one(`SELECT config FROM ppi.setting WHERE id = 1`).catch(() => null);
  const c = { ...PPI_SETTING, ...(r?.config || {}) };
  c.lab = { ...PPI_SETTING.lab, ...(r?.config?.lab || {}) };
  return c;
}
export const types = () => q(`SELECT * FROM ppi.surv_type ORDER BY sort, code`);
async function activeForms() {
  const rows = await q(`SELECT id, type_code, phase, version, title, items, effective_from, approval_ref FROM ppi.form_def WHERE status = 'ACTIVE'`);
  const m = {};
  for (const f of rows) (m[f.type_code] ||= {})[f.phase] = f;
  return m;
}

/* ---------- Resolver sumber data (prefill bersumber, tanpa duplikasi master) ---------- */
const COMORB = [['DM', /^E1[0-4]/], ['Hipertensi', /^I1[0-5]/], ['GGK', /^N18/]];
async function resolveSources(ep, obsDate, cfg) {
  const out = {}; const set = (k, v, from, at = null) => { if (v != null && v !== '') out[k] = { v, from, at }; };
  const day = isDate(obsDate) ? obsDate : ymd();
  const enc = await one(`SELECT period_start FROM reg.encounter WHERE encounter_id = $1`, [ep.encounter_id]);
  if (enc?.period_start) set('enc.arrival', enc.period_start, 'Pendaftaran');
  // Diagnosis (cws.diagnosis)
  const dx = await q(`SELECT code, display, rank FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY (rank = 'primary') DESC, created_at`, [ep.encounter_id]).catch(() => []);
  if (dx[0]) set('dx.primary', `${dx[0].code ? `${dx[0].code} — ` : ''}${dx[0].display}`, 'Diagnosa EHR');
  if (dx.length) { const c = COMORB.filter(([, re]) => dx.some(d => re.test(d.code || ''))).map(([l]) => l); set('dx.comorb', c.length ? c : ['Tidak ada'], 'Diagnosa EHR'); }
  // TTV harian (cws.vital_sign) — ekstrem pada tanggal observasi
  const v = await one(`SELECT max(temp) AS tmax, min(temp) AS tmin, min(sbp) AS sbp, min(hr) AS hr, min(spo2) AS spo2, max(measured_at) AS at
    FROM cws.vital_sign WHERE encounter_id = $1 AND status <> 'entered-in-error' AND (measured_at AT TIME ZONE 'Asia/Jakarta')::date = $2::date`, [ep.encounter_id, day]).catch(() => null);
  const w = await one(`SELECT weight, measured_at FROM cws.vital_sign WHERE patient_id = $1 AND weight IS NOT NULL AND status <> 'entered-in-error' ORDER BY measured_at DESC LIMIT 1`, [ep.patient_id]).catch(() => null);
  if (w) set('vital.weight', Number(w.weight), 'TTV', w.measured_at);
  if (v?.at) {
    const T = 'TTV hari ini', tmax = v.tmax == null ? null : Number(v.tmax), tmin = v.tmin == null ? null : Number(v.tmin);
    if (tmax != null) {
      set('vital.temp_cat38', tmax >= cfg.fever ? '≥ 38 °C' : '< 38 °C', T, v.at);
      set('vital.temp_cat', tmax > cfg.fever ? '> 38 °C' : tmin < cfg.hypothermia ? '< 36 °C' : '36–38 °C', T, v.at);
      set('vital.fever', tmax > cfg.fever ? 'ya' : 'tidak', T, v.at);
      set('vital.hypo', tmin < cfg.hypothermia ? 'ya' : 'tidak', T, v.at);
      set('vital.hypo_hap', tmin < cfg.hypothermia_hap ? 'ya' : 'tidak', T, v.at);
    }
    if (v.sbp != null) set('vital.hypotension', Number(v.sbp) < cfg.sbp_low ? 'ya' : 'tidak', T, v.at);
    if (v.hr != null) set('vital.brady', Number(v.hr) < cfg.hr_low ? 'ya' : 'tidak', T, v.at);
    if (v.spo2 != null) set('vital.spo2_low', Number(v.spo2) < cfg.spo2_low ? 'ya' : 'tidak', T, v.at);
  }
  // Lab & kultur (cws.result) — hasil terakhir s.d. tanggal observasi; kultur hanya selama episode
  const L = cfg.lab;
  const codes = [L.wbc, L.alb, L.gds, L.cult_blood, L.cult_urine, L.cult_sputum].filter(Boolean);
  const labs = await q(`SELECT DISTINCT ON (i.service_code) i.service_code AS code, r.value_num, r.value_text, r.report_text, r.flag, COALESCE(r.validated_at, r.created_at) AS at
    FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
    WHERE o.patient_id = $1 AND i.service_code = ANY($2::text[]) AND r.status IN ('final','validated','amended','corrected','preliminary')
      AND (COALESCE(r.validated_at, r.created_at) AT TIME ZONE 'Asia/Jakarta')::date <= $3::date
    ORDER BY i.service_code, COALESCE(r.validated_at, r.created_at) DESC`, [ep.patient_id, codes, day]).catch(() => []);
  const lab = c => labs.find(x => x.code === c);
  const numOf = x => x == null ? null : x.value_num != null ? Number(x.value_num) : Number(String(x.value_text || '').replace(',', '.'));
  const wbc = numOf(lab(L.wbc));
  if (Number.isFinite(wbc)) {
    const at = lab(L.wbc).at, k = wbc * 1000;
    set('lab.wbc_cat', k >= cfg.wbc_high * 1000 ? '≥ 12.000/mm³' : k <= cfg.wbc_low * 1000 ? '≤ 4.000/mm³' : '4.000–11.999/mm³', 'Lab leukosit', at);
    set('lab.wbc_low', k <= cfg.wbc_low * 1000 ? 'ya' : 'tidak', 'Lab leukosit', at);
    set('lab.wbc_high', k >= cfg.wbc_high * 1000 ? 'ya' : 'tidak', 'Lab leukosit', at);
  }
  const alb = numOf(lab(L.alb)); if (Number.isFinite(alb)) set('lab.alb', alb, 'Lab albumin', lab(L.alb).at);
  const gds = numOf(lab(L.gds)); if (Number.isFinite(gds)) set('lab.gds_cat', gds > cfg.gds_high ? '> 200' : '≤ 200', 'Lab gula darah', lab(L.gds).at);
  const pos = new RegExp(cfg.culture_positive, 'i'), neg = new RegExp(cfg.culture_negative, 'i');
  for (const [key, code, label] of [['lab.cult_blood', L.cult_blood, 'Kultur darah'], ['lab.cult_urine', L.cult_urine, 'Kultur urine'], ['lab.cult_sputum', L.cult_sputum, 'Kultur sputum']]) {
    const x = lab(code); if (!x || new Date(x.at) < new Date(ep.start_at)) continue;
    const s = `${x.value_text || ''} ${x.report_text || ''}`;
    const r = neg.test(s) ? 'tidak' : pos.test(s) || ['A', 'AA', 'H', 'HH', 'POS'].includes(String(x.flag || '').toUpperCase()) ? 'ya' : null;
    if (r) set(key, r, label, x.at);
  }
  // Ventilator (Observasi Intensif): PEEP & FiO₂ terendah harian dari setting ventilator invasif — dasar deteksi VAE
  if (ep.type_code === 'VAP') {
    const vs = await one(`SELECT min((s.params->>'peep')::numeric) AS peep, min((s.params->>'fio2')::numeric) AS fio2, max(s.recorded_at) AS at FROM icu.vent_setting s
      WHERE s.encounter_id = $1 AND s.device = 'VENT' AND s.status = 'FINAL' AND (s.recorded_at AT TIME ZONE 'Asia/Jakarta')::date = $2::date`, [ep.encounter_id, day]).catch(() => null);
    if (vs?.at) { if (vs.peep != null) set('icu.peep_min', Number(vs.peep), 'Setting ventilator', vs.at); if (vs.fio2 != null) set('icu.fio2_min', Number(vs.fio2), 'Setting ventilator', vs.at); }
  }
  // Antibiotik (cws.prescription_item ATC J01)
  const ab = await q(`SELECT DISTINCT i.name FROM cws.prescription_item i JOIN cws.prescription p ON p.id = i.prescription_id
    WHERE p.encounter_id = $1 AND p.status NOT IN ('cancelled','draft') AND i.atc_code LIKE 'J01%' AND (p.created_at AT TIME ZONE 'Asia/Jakarta')::date <= $2::date ORDER BY 1`, [ep.encounter_id, day]).catch(() => []);
  if (ab.length) set('rx.antibiotic', ab.map(x => x.name).join(', '), 'Resep (ATC J01)');
  // Operasi (ORMS)
  if (ep.type_code === 'IDO' && ep.detail?.case_id) {
    const c = await one(`SELECT k.times, k.anesthesia, k.urgency, k.room_code, r.name AS room_name,
        (SELECT string_agg(p.name, '; ' ORDER BY p.seq) FROM orms.procedure p WHERE p.case_id = k.case_id AND p.status <> 'NOT_PERFORMED') AS procs,
        (SELECT ck.items->'antibiotic' FROM orms.checklist ck WHERE ck.case_id = k.case_id AND ck.phase = 'TIME_OUT') AS ab
      FROM orms.surgical_case k LEFT JOIN orms.room r ON r.code = k.room_code WHERE k.case_id = $1`, [ep.detail.case_id]).catch(() => null);
    if (c) {
      const t = c.times || {}, S = 'IBS (ORMS)';
      set('orms.date', t.first_incision || t.in_or, S);
      if (c.anesthesia?.asa) set('orms.asa', String(c.anesthesia.asa).replace(/\D.*$/, ''), S);
      set('orms.procedure', c.procs, S); set('orms.room', c.room_name || c.room_code, S);
      if (c.urgency) set('orms.urgency', c.urgency === 'ELECTIVE' ? 'Elektif' : 'Darurat', S);
      if (t.first_incision && t.last_close) set('orms.duration', Math.max(1, Math.round((new Date(t.last_close) - new Date(t.first_incision)) / 60000)), S);
      if (c.ab && typeof c.ab === 'object' && 'v' in c.ab) set('orms.antibiotic', c.ab.v ? 'ya' : 'tidak', 'Time Out IBS');
    }
  }
  return out;
}
/* v0.91.0: item form baseline tanpa src yang kini punya sumber otomatis (PEEPmin/FiO₂min harian dari setting ventilator Observasi Intensif) */
const IMPLICIT_SRC = { peep_min: 'icu.peep_min', fio2_min: 'icu.fio2_min' };
/* Prefill: jawaban petugas diutamakan; nilai bersumber hanya mengisi yang kosong */
function prefill(items, src) {
  const ans = {}, auto = {};
  for (const it of items || []) { const k = it.src || IMPLICIT_SRC[it.k]; if (!k || !src[k]) continue;
    let v = src[k].v;
    if (it.t === 'datetime' && v) v = new Date(v).toLocaleString('sv-SE', { timeZone: 'Asia/Jakarta' }).slice(0, 16).replace(' ', 'T');
    ans[it.k] = v; auto[it.k] = { from: src[k].from, at: src[k].at };
  }
  return { ans, auto };
}

/* ---------- Lokasi & isolasi (Bed Management) ---------- */
async function locationOf(encounterId) {
  return one(`SELECT w.name AS ward, rm.name AS room, b.label AS bed, NULLIF(rm.isolation, 'none') AS isolation, rm.negative_pressure
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = $1 ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1`, [encounterId]).catch(() => null);
}
const unitLabel = loc => loc ? `${loc.ward}${loc.room ? ` · ${loc.room}` : ''}` : '';

/* ---------- Housekeeping: episode IDO otomatis dari IBS & penutupan otomatis ---------- */
let lastHk = 0;
export async function housekeep(force = false) {
  if (!force && Date.now() - lastHk < 60e3) return;
  lastHk = Date.now();
  const cfg = await settings();
  // IDO: satu episode per kasus operasi yang benar-benar dilaksanakan (insisi tercatat) — BR-002/BR-003, idempoten
  await q(`INSERT INTO ppi.episode (patient_id, encounter_id, type_code, status, start_at, followup_until, source, source_ref, unit_label, detail)
    SELECT k.patient_id, k.encounter_id, 'IDO', 'ACTIVE', (k.times->>'first_incision')::timestamptz,
      ((k.times->>'first_incision')::timestamptz AT TIME ZONE 'Asia/Jakarta')::date + $1::int, 'ORMS', k.case_id::text,
      COALESCE(r.name, k.room_code, 'IBS'), jsonb_build_object('case_id', k.case_id, 'case_number', k.number)
    FROM orms.surgical_case k LEFT JOIN orms.room r ON r.code = k.room_code
    WHERE k.status IN ('SIGNED_OUT','RECOVERY','COMPLETED') AND k.times ? 'first_incision' AND k.encounter_id IS NOT NULL
      AND EXISTS (SELECT 1 FROM ppi.surv_type t WHERE t.code = 'IDO' AND t.active)
    ON CONFLICT DO NOTHING`, [cfg.ido_followup_days]).catch(() => {});
  // IDO selesai follow-up → ditutup otomatis (tetap dapat dibuka kandidat bila ada temuan sebelumnya)
  await q(`UPDATE ppi.episode SET status = 'CLOSED', end_at = (followup_until::timestamp + interval '23 hours 59 minutes') AT TIME ZONE 'Asia/Jakarta',
      close_reason = 'Masa follow-up IDO selesai (otomatis)', updated_at = now()
    WHERE type_code = 'IDO' AND status = 'ACTIVE' AND followup_until < ${DAY}`).catch(() => {});
  // Alat/kondisi pada episode yang sudah pulang → ditutup pada waktu pulang (agar hari pemakaian tidak terus bertambah)
  await q(`UPDATE ppi.episode p SET status = 'CLOSED', end_at = GREATEST(e.period_end, p.start_at), close_reason = 'Pasien pulang — dilepas saat pulang (otomatis)', updated_at = now()
    FROM reg.encounter e WHERE e.encounter_id = p.encounter_id AND p.type_code <> 'IDO' AND p.status = 'ACTIVE' AND e.period_end IS NOT NULL
      AND e.status IN ('finished','cancelled','entered-in-error')`).catch(() => {});
}

/* ---------- Ringkasan per episode (untuk EHR & daftar pasien) ---------- */
const EP_SQL = `SELECT p.*, t.sort AS type_sort, t.name AS type_name, t.short, t.kind, t.color, t.max_days, t.start_label, t.end_label, t.phases, t.classes,
  ((COALESCE(p.end_at, now()) AT TIME ZONE 'Asia/Jakarta')::date - (p.start_at AT TIME ZONE 'Asia/Jakarta')::date + 1) AS days,
  (SELECT max(m.obs_date) FROM ppi.monitoring m WHERE m.episode_id = p.id AND m.status = 'FINAL' AND m.phase = 'daily') AS last_daily,
  EXISTS (SELECT 1 FROM ppi.monitoring m WHERE m.episode_id = p.id AND m.status = 'FINAL' AND m.phase = 'daily' AND m.obs_date = ${DAY}) AS today_done,
  (SELECT count(*)::int FROM ppi.candidate c WHERE c.episode_id = p.id AND c.status IN ('OPEN','PENDING_EVIDENCE')) AS cand_open,
  (SELECT count(*)::int FROM ppi.candidate c WHERE c.episode_id = p.id AND c.status = 'CONFIRMED') AS cand_confirmed,
  (SELECT e.status FROM reg.encounter e WHERE e.encounter_id = p.encounter_id) AS enc_status,
  ${userName('p.created_by')} AS created_name
  FROM ppi.episode p JOIN ppi.surv_type t ON t.code = p.type_code`;

export async function encounterPpi(encounterId) {
  await housekeep();
  const e = await one(`SELECT e.encounter_id, e.patient_id, e.status, e.period_start, p.full_name, p.mrn FROM reg.encounter e JOIN reg.patient p USING (patient_id) WHERE e.encounter_id = $1`, [encounterId]);
  if (!e) fail('Episode tidak ditemukan.', 404);
  const [tps, forms, eps, loc, cfg] = await Promise.all([types(), activeForms(), q(`${EP_SQL} WHERE p.encounter_id = $1 AND p.status <> 'CANCELLED' ORDER BY p.status, p.start_at DESC`, [encounterId]), locationOf(encounterId), settings()]);
  const ids = eps.map(x => x.id);
  const [mons, cands] = ids.length ? await Promise.all([
    q(`SELECT m.id, m.episode_id, m.phase, m.obs_date::text AS obs_date, m.answers, m.auto, m.bundle_eligible, m.bundle_met, m.note, m.form_id, m.created_at, m.updated_at, f.version,
         ${userName('m.author_id')} AS author_name FROM ppi.monitoring m JOIN ppi.form_def f ON f.id = m.form_id
       WHERE m.episode_id = ANY($1::uuid[]) AND m.status = 'FINAL' ORDER BY m.obs_date DESC, m.created_at DESC`, [ids]),
    q(`SELECT c.id, c.episode_id, c.rule_code, c.trigger, c.severity, c.status, c.event_date::text AS event_date, c.classification, c.rationale, c.detected_at, r.name AS rule_name
       FROM ppi.candidate c LEFT JOIN ppi.rule r ON r.id = c.rule_id WHERE c.episode_id = ANY($1::uuid[]) ORDER BY c.detected_at DESC`, [ids]),
  ]) : [[], []];
  // Prefill per episode aktif untuk fase yang belum diisi hari ini (atau fase berikutnya untuk IDO)
  const today = ymd();
  const pre = {};
  for (const ep of eps.filter(x => x.status === 'ACTIVE')) {
    const src = await resolveSources(ep, today, cfg);
    pre[ep.id] = {};
    for (const ph of ep.phases || []) { const f = forms[ep.type_code]?.[ph]; if (f) pre[ep.id][ph] = prefill(f.items, src); }
  }
  // Prefill untuk mulai episode baru (fase insert) — sumber dari episode pasien
  const base = { patient_id: e.patient_id, encounter_id: encounterId, start_at: e.period_start, type_code: '', detail: {} };
  const src0 = await resolveSources(base, today, cfg);
  const startPre = {};
  for (const t of tps) { const f = forms[t.code]?.insert; if (f) startPre[t.code] = prefill(f.items, src0); }
  return { encounter: e, location: loc, today, types: tps.filter(t => t.active && t.kind !== 'PROGRAM'), forms, episodes: eps, monitoring: mons, candidates: cands, prefill: pre, startPrefill: startPre };
}

/* ---------- Episode ---------- */
export async function startEpisode(user, encounterId, b) {
  const t = await one(`SELECT * FROM ppi.surv_type WHERE code = $1 AND active`, [txt(b.type, 10)]);
  if (!t || !['DEVICE', 'CONDITION'].includes(t.kind)) fail('Jenis surveilans tidak valid. IDO dibuat otomatis dari jadwal operasi (IBS).', 400, { field: 'type' });
  const e = await one(`SELECT encounter_id, patient_id, period_start, status FROM reg.encounter WHERE encounter_id = $1`, [encounterId]);
  if (!e) fail('Episode tidak ditemukan.', 404);
  if (['finished', 'cancelled', 'entered-in-error'].includes(e.status)) fail('Kunjungan sudah selesai — episode PPI baru tidak dapat dibuat.', 409);
  const start = localTs(b.start_at) || new Date();
  if (start > new Date(Date.now() + 5 * 60e3)) fail('Waktu mulai tidak boleh di masa depan.', 400, { field: 'start_at' });
  if (e.period_start && start < new Date(new Date(e.period_start).getTime() - 3600e3)) fail('Waktu mulai sebelum awal kunjungan.', 400, { field: 'start_at' });
  // Cegah episode ganda: satu alat/kondisi aktif per jenis (infus perifer boleh > 1 bila lokasinya berbeda)
  const dup = await q(`SELECT id, detail FROM ppi.episode WHERE encounter_id = $1 AND type_code = $2 AND status = 'ACTIVE'`, [encounterId, t.code]);
  const ans = typeof b.answers === 'object' && b.answers ? b.answers : {};
  if (dup.length && (t.code !== 'PHLEB' || dup.some(d => (d.detail?.lokasi || '') === (ans.lokasi || '')))) fail(`${t.short} masih aktif pada pasien ini. Tutup episode sebelumnya terlebih dahulu.`, 409, { code: 'PPI-DUP' });
  const form = await one(`SELECT id, items FROM ppi.form_def WHERE type_code = $1 AND phase = 'insert' AND status = 'ACTIVE'`, [t.code]);
  const bun = form ? bundleOf(form.items, ans) : { eligible: 0, met: 0 };
  const loc = await locationOf(encounterId);
  const detail = { lokasi: txt(ans.lokasi, 80) || undefined };
  const ep = await one(`INSERT INTO ppi.episode (patient_id, encounter_id, type_code, start_at, unit_label, detail, form_id, bundle_eligible, bundle_met, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [e.patient_id, encounterId, t.code, start, unitLabel(loc), JSON.stringify(detail), form?.id || null, bun.eligible, bun.met, user.id]);
  const qs = [logQ(user.id, 'episode', ep.id, 'START', null, { type: t.code, start_at: start })];
  if (form) qs.push([`INSERT INTO ppi.monitoring (episode_id, form_id, phase, obs_date, answers, auto, bundle_eligible, bundle_met, note, author_id)
    VALUES ($1,$2,'insert',$3,$4,$5,$6,$7,$8,$9)`, [ep.id, form.id, ymd(start), JSON.stringify(clean(form.items, ans)), JSON.stringify(b.auto || {}), bun.eligible, bun.met, txt(b.note, 1000), user.id]]);
  await tx(qs);
  return { id: ep.id, bundle: bun };
}

export async function closeEpisode(user, id, b) {
  if (!isUuid(id)) fail('Episode tidak valid.', 400);
  const ep = await one(`SELECT p.*, t.kind FROM ppi.episode p JOIN ppi.surv_type t ON t.code = p.type_code WHERE p.id = $1`, [id]);
  if (!ep) fail('Episode PPI tidak ditemukan.', 404);
  if (ep.status !== 'ACTIVE') fail('Episode sudah tidak aktif.', 409);
  const cancel = b.cancel === true;
  const reason = txt(b.reason, 300);
  if (cancel && reason.length < 5) fail('Alasan pembatalan wajib diisi (episode dibuat karena salah input).', 400, { field: 'reason' });
  const end = cancel ? null : localTs(b.end_at) || new Date();
  if (end && end < new Date(ep.start_at)) fail('Waktu lepas/selesai tidak boleh sebelum waktu mulai.', 400, { field: 'end_at' });
  if (end && end > new Date(Date.now() + 5 * 60e3)) fail('Waktu lepas tidak boleh di masa depan.', 400, { field: 'end_at' });
  await tx([
    [`UPDATE ppi.episode SET status = $2, end_at = $3, close_reason = $4, closed_by = $5, updated_at = now() WHERE id = $1`, [id, cancel ? 'CANCELLED' : 'CLOSED', end, reason || null, user.id]],
    logQ(user.id, 'episode', id, cancel ? 'CANCEL' : 'CLOSE', { status: ep.status }, { end_at: end }, reason || null),
  ]);
  return { ok: true };
}

/* Simpan hanya kunci item form yang sah (nilai teks dipangkas) */
function clean(items, ans) {
  const o = {};
  for (const it of items || []) {
    const v = ans?.[it.k]; if (v == null || v === '' || !visible(it, ans)) continue;
    if (it.t === 'multi') { const arr = (Array.isArray(v) ? v : [v]).map(x => txt(x, 80)).filter(x => !it.o || it.o.includes(x)); if (arr.length) o[it.k] = arr; continue; }
    if (it.t === 'num') { const n = Number(String(v).replace(',', '.')); if (Number.isFinite(n)) o[it.k] = n; continue; }
    if ((it.t === 'choice' || it.t === 'yn') && it.o && !it.o.includes(String(v)) && !(it.na && v === 'na')) continue;
    if (it.t === 'yn' && !['ya', 'tidak', 'na'].includes(String(v))) continue;
    o[it.k] = txt(v, 500);
  }
  return o;
}

/* ---------- Monitoring (pra/durante/harian) + rules engine ---------- */
export async function saveMonitoring(user, episodeId, b) {
  if (!isUuid(episodeId)) fail('Episode tidak valid.', 400);
  const ep = await one(`SELECT p.*, t.phases, t.short FROM ppi.episode p JOIN ppi.surv_type t ON t.code = p.type_code WHERE p.id = $1`, [episodeId]);
  if (!ep) fail('Episode PPI tidak ditemukan.', 404);
  if (ep.status === 'CANCELLED') fail('Episode dibatalkan.', 409);
  const phase = txt(b.phase, 10);
  if (!(ep.phases || []).includes(phase) || phase === 'insert') fail('Fase monitoring tidak valid.', 400, { field: 'phase' });
  const date = isDate(b.obs_date) ? b.obs_date : ymd();
  if (date > ymd()) fail('Tanggal observasi tidak boleh di masa depan.', 400, { field: 'obs_date' });
  if (date < ymd(ep.start_at)) fail('Tanggal observasi sebelum episode dimulai.', 400, { field: 'obs_date' });
  const endDay = ep.end_at ? ymd(ep.end_at) : ep.followup_until ? dOnly(ep.followup_until) : null;
  if (endDay && date > endDay) fail('Tanggal observasi setelah episode berakhir.', 400, { field: 'obs_date' });
  const form = await one(`SELECT id, items FROM ppi.form_def WHERE type_code = $1 AND phase = $2 AND status = 'ACTIVE'`, [ep.type_code, phase]);
  if (!form) fail('Form monitoring belum aktif. Hubungi Komite PPI.', 409);
  const ans = clean(form.items, b.answers || {});
  if (!Object.keys(ans).length) fail('Isi minimal satu item monitoring.', 400);
  const bun = bundleOf(form.items, ans);
  const prev = await one(`SELECT id, answers FROM ppi.monitoring WHERE episode_id = $1 AND phase = $2 AND obs_date = $3 AND status = 'FINAL'`, [episodeId, phase, date]);
  const qs = [];
  let monId = prev?.id;
  if (prev) {
    qs.push([`UPDATE ppi.monitoring SET answers = $2, auto = $3, bundle_eligible = $4, bundle_met = $5, note = $6, form_id = $7, author_id = $8, updated_at = now() WHERE id = $1`,
      [prev.id, JSON.stringify(ans), JSON.stringify(b.auto || {}), bun.eligible, bun.met, txt(b.note, 1000), form.id, user.id]]);
    qs.push(logQ(user.id, 'monitoring', prev.id, 'AMEND', prev.answers, ans, txt(b.note, 300) || null));
  } else {
    const r = await one(`INSERT INTO ppi.monitoring (episode_id, form_id, phase, obs_date, answers, auto, bundle_eligible, bundle_met, note, author_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [episodeId, form.id, phase, date, JSON.stringify(ans), JSON.stringify(b.auto || {}), bun.eligible, bun.met, txt(b.note, 1000), user.id]);
    monId = r.id;
  }
  // Agregat bundle episode
  qs.push([`UPDATE ppi.episode SET bundle_eligible = COALESCE((SELECT sum(bundle_eligible) FROM ppi.monitoring WHERE episode_id = $1 AND status = 'FINAL'), 0),
      bundle_met = COALESCE((SELECT sum(bundle_met) FROM ppi.monitoring WHERE episode_id = $1 AND status = 'FINAL'), 0), updated_at = now() WHERE id = $1`, [episodeId]]);
  // Rules engine → kandidat (hanya pada monitoring harian/pasca; kandidat bukan diagnosis)
  const hits = [];
  if (phase === 'daily') {
    const rules = await q(`SELECT DISTINCT ON (code) id, code, name, logic, severity FROM ppi.rule WHERE type_code = $1 AND status = 'ACTIVE' AND effective_from <= $2::date ORDER BY code, version DESC`, [ep.type_code, date]);
    for (const r of rules) if (evalLogic(r.logic, ans)) {
      const trig = { date, evidence: Object.fromEntries(ruleKeys(r.logic).filter(k => ans[k] != null).map(k => [k, ans[k]])), monitoring_id: monId };
      hits.push(r.code);
      qs.push([`INSERT INTO ppi.candidate (episode_id, rule_id, rule_code, trigger, severity, event_date, unit_label) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (episode_id, rule_code) DO UPDATE SET trigger = CASE WHEN ppi.candidate.status IN ('OPEN','PENDING_EVIDENCE') THEN EXCLUDED.trigger ELSE ppi.candidate.trigger END,
          updated_at = CASE WHEN ppi.candidate.status IN ('OPEN','PENDING_EVIDENCE') THEN now() ELSE ppi.candidate.updated_at END`,
        [episodeId, r.id, r.code, JSON.stringify(trig), r.severity, date, ep.unit_label]]);
      qs.push(logQ(null, 'candidate', `${episodeId}:${r.code}`, 'TRIGGER', null, trig, `Aturan ${r.code} v terpenuhi`));
    }
  }
  await tx(qs);
  // Kandidat baru → notifikasi IPCN (in-app)
  if (hits.length) await q(`INSERT INTO notifications (user_id, level, title, message)
      SELECT DISTINCT u.id, 'warn', 'Kandidat HAIs baru', $1 FROM users u JOIN user_groups g ON g.id = u.group_id WHERE g.kode IN ('IPCN','KOMITE_PPI') AND u.active`,
    [`${ep.short}: ${hits.join(', ')} — ${ep.unit_label || 'ruangan'} (${date}). Mohon validasi di menu Surveilans PPI › Validasi.`]).catch(() => {});
  return { id: monId, bundle: bun, candidates: hits };
}
export async function retractMonitoring(user, monId, reason) {
  if (!isUuid(monId)) fail('Data tidak valid.', 400);
  const r = txt(reason, 300); if (r.length < 5) fail('Alasan koreksi wajib diisi.', 400, { field: 'reason' });
  const m = await one(`SELECT id, episode_id, answers FROM ppi.monitoring WHERE id = $1 AND status = 'FINAL'`, [monId]);
  if (!m) fail('Catatan monitoring tidak ditemukan.', 404);
  await tx([[`UPDATE ppi.monitoring SET status = 'ERROR', error_reason = $2, updated_at = now() WHERE id = $1`, [monId, r]],
    [`UPDATE ppi.episode SET bundle_eligible = COALESCE((SELECT sum(bundle_eligible) FROM ppi.monitoring WHERE episode_id = $1 AND status = 'FINAL'), 0),
      bundle_met = COALESCE((SELECT sum(bundle_met) FROM ppi.monitoring WHERE episode_id = $1 AND status = 'FINAL'), 0) WHERE id = $1`, [m.episode_id]],
    logQ(user.id, 'monitoring', monId, 'ENTERED_IN_ERROR', m.answers, null, r)]);
  return { ok: true };
}

/* ---------- Daftar pasien dalam surveilans (lintas ruangan) ---------- */
export async function patients({ type, status = 'ACTIVE', search, unit, attention } = {}) {
  await housekeep();
  const w = ['1=1'], p = [];
  if (['ACTIVE', 'CLOSED'].includes(status)) { p.push(status); w.push(`x.status = $${p.length}`); } else w.push(`x.status <> 'CANCELLED'`);
  if (type) { p.push(txt(type, 10)); w.push(`x.type_code = $${p.length}`); }
  if (unit) { p.push(`%${txt(unit, 80)}%`); w.push(`x.unit_label ILIKE $${p.length}`); }
  if (search) { p.push(`%${txt(search, 60)}%`); w.push(`(pt.full_name ILIKE $${p.length} OR pt.mrn ILIKE $${p.length})`); }
  const rows = await q(`SELECT x.*, pt.full_name, pt.mrn, pt.gender_code, pt.birth_date::text AS birth_date, e.encounter_number,
      (SELECT jsonb_build_object('ward', w.name, 'room', rm.name, 'bed', b.label, 'isolation', NULLIF(rm.isolation, 'none')) FROM rwm.assignment a JOIN rwm.bed b USING (bed_id)
        JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id WHERE a.encounter_id = x.encounter_id AND a.status = 'active' LIMIT 1) AS loc
    FROM (${EP_SQL}) x JOIN reg.patient pt ON pt.patient_id = x.patient_id JOIN reg.encounter e ON e.encounter_id = x.encounter_id
    WHERE ${w.join(' AND ')} ORDER BY x.cand_open DESC, x.start_at DESC LIMIT 500`, p);
  const out = rows.map(r => ({ ...r, overdue: r.max_days && r.status === 'ACTIVE' && Number(r.days) > r.max_days, missing: r.status === 'ACTIVE' && (r.phases || []).includes('daily') && !r.today_done && !['finished', 'cancelled'].includes(r.enc_status) }));
  return attention ? out.filter(r => r.overdue || r.missing || r.cand_open) : out;
}

/* ---------- Validasi kandidat (IPCN / Komite PPI) ---------- */
export async function candidates({ status = 'OPEN', type } = {}) {
  const w = [], p = [];
  if (status === 'OPEN') w.push(`c.status IN ('OPEN','PENDING_EVIDENCE')`); else if (CAND_STATUS[status]) { p.push(status); w.push(`c.status = $${p.length}`); }
  if (type) { p.push(txt(type, 10)); w.push(`ep.type_code = $${p.length}`); }
  return q(`SELECT c.*, c.event_date::text AS event_date, r.name AS rule_name, r.version AS rule_version, ep.type_code, ep.start_at, ep.end_at, ep.encounter_id, ep.status AS ep_status,
      t.short, t.color, t.classes, pt.full_name, pt.mrn, ${userName('c.decided_by')} AS decided_name,
      ((c.event_date - (ep.start_at AT TIME ZONE 'Asia/Jakarta')::date) + 1) AS device_day
    FROM ppi.candidate c JOIN ppi.episode ep ON ep.id = c.episode_id JOIN ppi.surv_type t ON t.code = ep.type_code JOIN reg.patient pt ON pt.patient_id = ep.patient_id
    LEFT JOIN ppi.rule r ON r.id = c.rule_id ${w.length ? `WHERE ${w.join(' AND ')}` : ''}
    ORDER BY (c.severity = 'TINGGI') DESC, c.detected_at DESC LIMIT 300`, p);
}
export async function candidateDetail(id) {
  if (!isUuid(id)) fail('Data tidak valid.', 400);
  const c = (await q(`SELECT c.*, c.event_date::text AS event_date, r.name AS rule_name, r.logic, ep.type_code, ep.encounter_id, ep.patient_id, ep.start_at, ep.end_at, ep.unit_label AS ep_unit,
      t.short, t.classes, pt.full_name, pt.mrn FROM ppi.candidate c JOIN ppi.episode ep ON ep.id = c.episode_id JOIN ppi.surv_type t ON t.code = ep.type_code
      JOIN reg.patient pt ON pt.patient_id = ep.patient_id LEFT JOIN ppi.rule r ON r.id = c.rule_id WHERE c.id = $1`, [id]))[0];
  if (!c) fail('Kandidat tidak ditemukan.', 404);
  const cfg = await settings();
  const [mons, log, src] = await Promise.all([
    q(`SELECT m.phase, m.obs_date::text AS obs_date, m.answers, m.bundle_eligible, m.bundle_met, ${userName('m.author_id')} AS author_name FROM ppi.monitoring m
       WHERE m.episode_id = $1 AND m.status = 'FINAL' ORDER BY m.obs_date DESC LIMIT 14`, [c.episode_id]),
    q(`SELECT l.action, l.reason, l.at, l.new_value, ${userName('l.actor_id')} AS actor FROM ppi.log l WHERE l.entity = 'candidate' AND (l.entity_id = $1 OR l.entity_id = $2) ORDER BY l.at DESC LIMIT 20`, [c.id, `${c.episode_id}:${c.rule_code}`]),
    resolveSources({ ...c, id: c.episode_id, detail: {} }, c.event_date, cfg),
  ]);
  return { ...c, monitoring: mons, log, evidence: src };
}
export async function decide(user, id, b) {
  if (!isUuid(id)) fail('Data tidak valid.', 400);
  const c = await one(`SELECT c.*, ep.type_code FROM ppi.candidate c JOIN ppi.episode ep ON ep.id = c.episode_id WHERE c.id = $1`, [id]);
  if (!c) fail('Kandidat tidak ditemukan.', 404);
  const st = txt(b.status, 16);
  if (!['PENDING_EVIDENCE', 'CONFIRMED', 'NOT_CASE', 'OPEN'].includes(st)) fail('Keputusan tidak valid.', 400, { field: 'status' });
  const rationale = txt(b.rationale, 2000);
  if (st !== 'OPEN' && rationale.length < 10) fail('Rasional keputusan wajib diisi (min. 10 karakter) — dasar definisi kasus & bukti.', 400, { field: 'rationale' });
  if (st === 'OPEN' && c.status !== 'OPEN' && rationale.length < 10) fail('Membuka ulang keputusan wajib disertai alasan revisi.', 400, { field: 'rationale' });
  const cls = st === 'CONFIRMED' ? txt(b.classification, 60) || null : null;
  const t = await one(`SELECT classes FROM ppi.surv_type WHERE code = $1`, [c.type_code]);
  if (st === 'CONFIRMED' && (t?.classes || []).length && !cls) fail('Pilih klasifikasi kasus.', 400, { field: 'classification' });
  const ev = isDate(b.event_date) ? b.event_date : dOnly(c.event_date);
  const lock = await one(`SELECT period FROM ppi.period_lock WHERE period = $1`, [ev.slice(0, 7)]);
  if (lock && (st === 'CONFIRMED' || c.status === 'CONFIRMED') && !b.revision) fail(`Periode ${lock.period} sudah dikunci. Perubahan hanya melalui revisi resmi (centang "Revisi periode terkunci").`, 409, { code: 'PPI-LOCK' });
  await tx([
    [`UPDATE ppi.candidate SET status = $2, classification = $3, site = $4, rationale = $5, def_ref = $6, event_date = $7, decided_by = $8, decided_at = now(), updated_at = now() WHERE id = $1`,
      [id, st, cls, txt(b.site, 80) || null, rationale || null, txt(b.def_ref, 200) || null, ev, user.id]],
    logQ(user.id, 'candidate', id, st === 'OPEN' ? 'REOPEN' : `DECIDE_${st}`, { status: c.status, classification: c.classification }, { status: st, classification: cls, event_date: ev, revision: !!b.revision }, rationale),
  ]);
  return { ok: true };
}

/* ---------- Tindak lanjut (CAPA) ---------- */
export async function actions({ status } = {}) {
  const p = [], w = [];
  if (status === 'OPEN') w.push(`a.status IN ('OPEN','IN_PROGRESS')`); else if (ACTION_STATUS[status]) { p.push(status); w.push(`a.status = $1`); }
  return q(`SELECT a.*, a.due_date::text AS due_date, t.short, c.rule_code, c.classification, pt.full_name, pt.mrn, ${userName('a.created_by')} AS created_name, ${userName('a.verified_by')} AS verified_name,
      (a.due_date < ${DAY} AND a.status IN ('OPEN','IN_PROGRESS')) AS overdue
    FROM ppi.action a LEFT JOIN ppi.surv_type t ON t.code = a.type_code LEFT JOIN ppi.candidate c ON c.id = a.candidate_id
    LEFT JOIN ppi.episode ep ON ep.id = c.episode_id LEFT JOIN reg.patient pt ON pt.patient_id = ep.patient_id
    ${w.length ? `WHERE ${w.join(' AND ')}` : ''} ORDER BY (a.status IN ('OPEN','IN_PROGRESS')) DESC, a.due_date NULLS LAST, a.created_at DESC LIMIT 300`, p);
}
export async function saveAction(user, id, b, canVerify) {
  const title = txt(b.title, 200);
  if (!id) {
    if (title.length < 5) fail('Judul/temuan wajib diisi.', 400, { field: 'title' });
    if (b.candidate_id && !isUuid(b.candidate_id)) fail('Kandidat tidak valid.', 400);
    const cand = b.candidate_id ? await one(`SELECT c.id, c.unit_label, ep.type_code FROM ppi.candidate c JOIN ppi.episode ep ON ep.id = c.episode_id WHERE c.id = $1`, [b.candidate_id]) : null;
    const type = cand?.type_code || (txt(b.type_code, 10) || null);
    const yymm = ymd().slice(0, 7).replace('-', '');
    const n = await one(`SELECT count(*)::int + 1 AS n FROM ppi.action WHERE number LIKE $1`, [`RTL-${yymm}-%`]);
    const number = `RTL-${yymm}-${String(n.n).padStart(3, '0')}`;
    const r = await one(`INSERT INTO ppi.action (number, candidate_id, type_code, unit_label, title, analysis, recommendation, pic, due_date, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`, [number, cand?.id || null, type, txt(b.unit_label, 160) || cand?.unit_label || '', title,
      txt(b.analysis, 4000), txt(b.recommendation, 4000), txt(b.pic, 120), isDate(b.due_date) ? b.due_date : null, user.id]);
    await tx([logQ(user.id, 'action', r.id, 'CREATE', null, { number, title })]);
    return { id: r.id, number };
  }
  if (!isUuid(id)) fail('Data tidak valid.', 400);
  const a = await one(`SELECT * FROM ppi.action WHERE id = $1`, [id]);
  if (!a) fail('Tindak lanjut tidak ditemukan.', 404);
  if (['VERIFIED', 'CANCELLED'].includes(a.status)) fail('Tindak lanjut sudah final.', 409);
  const st = ACTION_STATUS[b.status] ? b.status : a.status;
  if (st === 'VERIFIED') {
    if (!canVerify) fail('Verifikasi efektivitas hanya oleh IPCN/Komite PPI.', 403);
    if (!['YA', 'SEBAGIAN', 'TIDAK'].includes(b.effective)) fail('Pilih hasil evaluasi efektivitas.', 400, { field: 'effective' });
  }
  if (st === 'DONE' && txt(b.result ?? a.result).length < 5) fail('Uraikan hasil pelaksanaan.', 400, { field: 'result' });
  await tx([
    [`UPDATE ppi.action SET title = $2, analysis = $3, recommendation = $4, pic = $5, due_date = $6, status = $7, result = $8, effective = $9,
        verified_by = CASE WHEN $7 = 'VERIFIED' THEN $10::int ELSE verified_by END, verified_at = CASE WHEN $7 = 'VERIFIED' THEN now() ELSE verified_at END, unit_label = $11, updated_at = now() WHERE id = $1`,
      [id, title || a.title, txt(b.analysis ?? a.analysis, 4000), txt(b.recommendation ?? a.recommendation, 4000), txt(b.pic ?? a.pic, 120),
        isDate(b.due_date) ? b.due_date : dOnly(a.due_date), st, txt(b.result ?? a.result, 4000), st === 'VERIFIED' ? b.effective : a.effective, user.id, txt(b.unit_label ?? a.unit_label, 160)]],
    logQ(user.id, 'action', id, `STATUS_${st}`, { status: a.status }, { status: st }, txt(b.result, 300) || null),
  ]);
  return { ok: true };
}

/* ---------- Audit program (kebersihan tangan, APD) ---------- */
export async function audits({ type, from, to } = {}) {
  const p = [isDate(from) ? from : addDays(ymd(), -30), isDate(to) ? to : ymd()];
  const tw = type ? (p.push(txt(type, 10)), `AND a.type_code = $3`) : '';
  const rows = await q(`SELECT a.id, a.type_code, a.unit_label, a.observed_at, a.answers, a.bundle_eligible, a.bundle_met, a.note, t.short, ${userName('a.observer_id')} AS observer
    FROM ppi.audit_obs a JOIN ppi.surv_type t ON t.code = a.type_code WHERE a.status = 'FINAL' AND (a.observed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2 ${tw}
    ORDER BY a.observed_at DESC LIMIT 500`, p);
  const sum = {};
  for (const r of rows) {
    const k = `${r.type_code}|${r.unit_label}`;
    const s = (sum[k] ||= { type_code: r.type_code, short: r.short, unit_label: r.unit_label, n: 0, eligible: 0, met: 0, byKey: {} });
    s.n++; s.eligible += r.bundle_eligible; s.met += r.bundle_met;
    const g = r.answers?.profesi || '—'; (s.byKey[g] ||= { eligible: 0, met: 0 }); s.byKey[g].eligible += r.bundle_eligible; s.byKey[g].met += r.bundle_met;
  }
  return { rows, summary: Object.values(sum), from: p[0], to: p[1] };
}
export async function saveAudit(user, b) {
  const t = await one(`SELECT code FROM ppi.surv_type WHERE code = $1 AND kind = 'PROGRAM' AND active`, [txt(b.type, 10)]);
  if (!t) fail('Jenis audit tidak valid.', 400, { field: 'type' });
  const unit = txt(b.unit_label, 160); if (unit.length < 2) fail('Unit/ruangan yang diaudit wajib diisi.', 400, { field: 'unit_label' });
  const form = await one(`SELECT id, items FROM ppi.form_def WHERE type_code = $1 AND phase = 'audit' AND status = 'ACTIVE'`, [t.code]);
  if (!form) fail('Form audit belum aktif.', 409);
  const ans = clean(form.items, b.answers || {});
  const bun = bundleOf(form.items, ans);
  if (!bun.eligible) fail('Isi minimal satu komponen kepatuhan.', 400);
  const at = localTs(b.observed_at) || new Date();
  if (at > new Date(Date.now() + 5 * 60e3)) fail('Waktu observasi tidak boleh di masa depan.', 400);
  const r = await one(`INSERT INTO ppi.audit_obs (type_code, form_id, unit_label, observed_at, answers, bundle_eligible, bundle_met, note, observer_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`, [t.code, form.id, unit, at, JSON.stringify(ans), bun.eligible, bun.met, txt(b.note, 1000), user.id]);
  return { id: r.id, bundle: bun };
}
export async function retractAudit(user, id, reason) {
  if (!isUuid(id)) fail('Data tidak valid.', 400);
  const r = txt(reason, 300); if (r.length < 5) fail('Alasan koreksi wajib diisi.', 400);
  await tx([[`UPDATE ppi.audit_obs SET status = 'ERROR' WHERE id = $1`, [id]], logQ(user.id, 'audit', id, 'ENTERED_IN_ERROR', null, null, r)]);
  return { ok: true };
}
export async function units() {
  return q(`SELECT DISTINCT w.name FROM rwm.ward w WHERE w.is_active ORDER BY 1`).then(r => r.map(x => x.name)).catch(() => []);
}

/* ---------- Indikator (numerator / denominator dinamis per definisi) ---------- */
const monthRange = period => { const s = `${period}-01`; const d = new Date(`${s}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + 1); d.setUTCDate(0); return [s, d.toISOString().slice(0, 10)]; };
export async function computeIndicators(period, unit = '') {
  if (!/^\d{4}-\d{2}$/.test(period)) fail('Periode tidak valid (YYYY-MM).', 400);
  const [s, e] = monthRange(period);
  const u = unit ? `%${txt(unit, 80)}%` : null;
  const defs = await q(`SELECT * FROM ppi.indicator_def WHERE active ORDER BY sort, code`);
  // Hari paparan: jumlah hari kalender episode yang beririsan dengan periode (BR-004)
  const days = await q(`SELECT type_code, COALESCE(sum(GREATEST(0, LEAST(COALESCE((end_at AT TIME ZONE 'Asia/Jakarta')::date, ${DAY}), $2::date) - GREATEST((start_at AT TIME ZONE 'Asia/Jakarta')::date, $1::date) + 1)), 0)::int AS d,
      count(*) FILTER (WHERE (start_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2)::int AS started
    FROM ppi.episode WHERE status <> 'CANCELLED' AND (start_at AT TIME ZONE 'Asia/Jakarta')::date <= $2 AND COALESCE((end_at AT TIME ZONE 'Asia/Jakarta')::date, ${DAY}) >= $1
      AND ($3::text IS NULL OR unit_label ILIKE $3) GROUP BY type_code`, [s, e, u]);
  const conf = await q(`SELECT ep.type_code, count(DISTINCT c.episode_id)::int AS n,
      count(DISTINCT c.episode_id) FILTER (WHERE (ep.start_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2)::int AS n_by_start
    FROM ppi.candidate c JOIN ppi.episode ep ON ep.id = c.episode_id WHERE c.status = 'CONFIRMED' AND ep.status <> 'CANCELLED'
      AND (c.event_date BETWEEN $1 AND $2 OR (ep.type_code = 'IDO' AND (ep.start_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2))
      AND ($3::text IS NULL OR COALESCE(NULLIF(c.unit_label, ''), ep.unit_label) ILIKE $3) GROUP BY ep.type_code`, [s, e, u]);
  const pdays = await one(`SELECT COALESCE(sum(GREATEST(0, LEAST(COALESCE((a.ended_at AT TIME ZONE 'Asia/Jakarta')::date, ${DAY}), $2::date) - GREATEST((a.started_at AT TIME ZONE 'Asia/Jakarta')::date, $1::date) + 1)), 0)::int AS d
    FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE w.care_type <> 'igd' AND COALESCE(a.end_reason, '') <> 'cancel' AND (a.started_at AT TIME ZONE 'Asia/Jakarta')::date <= $2
      AND COALESCE((a.ended_at AT TIME ZONE 'Asia/Jakarta')::date, ${DAY}) >= $1 AND ($3::text IS NULL OR (w.name || ' · ' || rm.name) ILIKE $3)`, [s, e, u]).catch(() => ({ d: 0 }));
  const bundle = await q(`SELECT ep.type_code, COALESCE(sum(m.bundle_eligible), 0)::int AS el, COALESCE(sum(m.bundle_met), 0)::int AS met
    FROM ppi.monitoring m JOIN ppi.episode ep ON ep.id = m.episode_id WHERE m.status = 'FINAL' AND m.obs_date BETWEEN $1 AND $2 AND ep.status <> 'CANCELLED'
      AND ($3::text IS NULL OR ep.unit_label ILIKE $3) GROUP BY ep.type_code`, [s, e, u]);
  const aud = await q(`SELECT type_code, COALESCE(sum(bundle_eligible), 0)::int AS el, COALESCE(sum(bundle_met), 0)::int AS met, count(*)::int AS n FROM ppi.audit_obs
    WHERE status = 'FINAL' AND (observed_at AT TIME ZONE 'Asia/Jakarta')::date BETWEEN $1 AND $2 AND ($3::text IS NULL OR unit_label ILIKE $3) GROUP BY type_code`, [s, e, u]);
  const D = Object.fromEntries(days.map(x => [x.type_code, x])), C = Object.fromEntries(conf.map(x => [x.type_code, x]));
  const types0 = await q(`SELECT code, denominator FROM ppi.surv_type`);
  const den = Object.fromEntries(types0.map(t => [t.code, t.denominator]));
  const out = defs.map(d => {
    let num = 0, dn = 0;
    if (d.measure === 'RATE') {
      if (den[d.type_code] === 'PROCEDURES') { num = C[d.type_code]?.n_by_start || 0; dn = D[d.type_code]?.started || 0; }
      else { num = C[d.type_code]?.n || 0; dn = D[d.type_code]?.d || 0; }
    } else if (d.measure === 'DUR') { num = D[d.type_code]?.d || 0; dn = pdays?.d || 0; }
    else if (d.measure === 'BUNDLE') { const rows = d.type_code ? bundle.filter(x => x.type_code === d.type_code) : bundle; num = rows.reduce((a, x) => a + x.met, 0); dn = rows.reduce((a, x) => a + x.el, 0); }
    else if (d.measure === 'AUDIT') { const a = aud.find(x => x.type_code === d.type_code); num = a?.met || 0; dn = a?.el || 0; }
    const value = dn ? Math.round((num / dn) * d.multiplier * 100) / 100 : null;
    const target = d.target == null ? null : Number(d.target);
    const ok = value == null || target == null ? null : d.direction === 'lower' ? value <= target : value >= target;
    return { code: d.code, name: d.name, type_code: d.type_code, measure: d.measure, numerator_label: d.numerator, denominator_label: d.denominator, num, den: dn, multiplier: d.multiplier, unit: d.unit, target, direction: d.direction, value, ok, version: d.version, approval_ref: d.approval_ref };
  });
  return { period, from: s, to: e, unit: unit || '', patient_days: pdays?.d || 0, bundle_by_type: bundle, indicators: out };
}
export async function report(period, unit = '') {
  const lock = unit ? null : await one(`SELECT p.*, ${userName('p.locked_by')} AS locked_name FROM ppi.period_lock p WHERE period = $1`, [period]);
  const live = await computeIndicators(period, unit);
  return { ...(lock ? lock.snapshot : live), live: lock ? live : null, lock: lock ? { locked_at: lock.locked_at, locked_name: lock.locked_name, revision: lock.revision, note: lock.note } : null };
}
export async function lockPeriod(user, period, note, revision) {
  if (!/^\d{4}-\d{2}$/.test(period)) fail('Periode tidak valid.', 400);
  if (period >= ymd().slice(0, 7)) fail('Periode berjalan belum dapat dikunci.', 400);
  const cur = await one(`SELECT * FROM ppi.period_lock WHERE period = $1`, [period]);
  if (cur && !revision) fail('Periode sudah dikunci. Gunakan revisi resmi bila ada koreksi.', 409);
  const n = txt(note, 1000); if (cur && n.length < 10) fail('Alasan revisi wajib diisi.', 400, { field: 'note' });
  const pend = await one(`SELECT count(*)::int AS n FROM ppi.candidate WHERE status IN ('OPEN','PENDING_EVIDENCE') AND event_date BETWEEN $1 AND $2`, monthRange(period));
  if (pend.n && !revision) fail(`Masih ada ${pend.n} kandidat periode ini yang belum divalidasi.`, 409, { code: 'PPI-PENDING' });
  const snap = await computeIndicators(period);
  await tx([
    cur ? [`UPDATE ppi.period_lock SET snapshot = $2, note = $3, locked_by = $4, locked_at = now(), revision = revision + 1 WHERE period = $1`, [period, JSON.stringify(snap), n, user.id]]
      : [`INSERT INTO ppi.period_lock (period, snapshot, note, locked_by) VALUES ($1,$2,$3,$4)`, [period, JSON.stringify(snap), n, user.id]],
    logQ(user.id, 'period', period, cur ? 'REVISE' : 'LOCK', cur?.snapshot || null, snap, n || null),
  ]);
  return { ok: true };
}

/* ---------- Dashboard ---------- */
export async function dashboard() {
  await housekeep();
  const period = ymd().slice(0, 7);
  const [act, cand, act2, curr, aud] = await Promise.all([
    q(`SELECT x.type_code, x.short, x.color, count(*)::int AS n, count(*) FILTER (WHERE x.max_days IS NOT NULL AND x.days > x.max_days)::int AS overdue,
         count(*) FILTER (WHERE 'daily' = ANY(x.phases) AND NOT x.today_done AND x.enc_status NOT IN ('finished','cancelled'))::int AS missing, sum(x.cand_open)::int AS cand
       FROM (${EP_SQL} WHERE p.status = 'ACTIVE') x GROUP BY 1, 2, 3, x.type_sort ORDER BY x.type_sort`),
    one(`SELECT count(*) FILTER (WHERE status IN ('OPEN','PENDING_EVIDENCE'))::int AS open, count(*) FILTER (WHERE status = 'OPEN' AND severity = 'TINGGI')::int AS high,
         count(*) FILTER (WHERE status = 'CONFIRMED' AND event_date >= date_trunc('month', ${DAY})::date)::int AS confirmed_month FROM ppi.candidate`),
    one(`SELECT count(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS'))::int AS open, count(*) FILTER (WHERE status IN ('OPEN','IN_PROGRESS') AND due_date < ${DAY})::int AS overdue FROM ppi.action`),
    computeIndicators(period),
    one(`SELECT count(*)::int AS n FROM ppi.audit_obs WHERE status = 'FINAL' AND observed_at >= date_trunc('month', now())`),
  ]);
  // Tren 6 bulan (angka HAIs & kepatuhan)
  const months = [];
  for (let i = 5; i >= 0; i--) { const d = new Date(`${period}-15T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - i); months.push(d.toISOString().slice(0, 7)); }
  const trend = [];
  for (const m of months) {
    const lock = await one(`SELECT snapshot FROM ppi.period_lock WHERE period = $1`, [m]);
    const r = m === period ? curr : lock ? lock.snapshot : await computeIndicators(m);
    trend.push({ period: m, locked: !!lock, values: Object.fromEntries(r.indicators.map(x => [x.code, x.value])) });
  }
  const tps = await types();
  return { period, active: act, candidates: cand, actions: act2, indicators: curr.indicators, audits_month: aud.n, trend, types: tps };
}

/* ---------- Konfigurasi (Komite PPI) ---------- */
export async function config() {
  const [tps, forms, rules, inds, cfg, log] = await Promise.all([
    types(),
    q(`SELECT f.id, f.type_code, f.phase, f.version, f.title, f.items, f.status, f.effective_from::text AS effective_from, f.approval_ref, f.note, f.created_at, ${userName('f.approved_by')} AS approved_name,
         (SELECT count(*)::int FROM ppi.monitoring m WHERE m.form_id = f.id) AS used FROM ppi.form_def f ORDER BY f.type_code, f.phase, f.version DESC`),
    q(`SELECT r.*, r.effective_from::text AS effective_from FROM ppi.rule r ORDER BY r.type_code, r.code, r.version DESC`),
    q(`SELECT * FROM ppi.indicator_def ORDER BY sort, code`),
    settings(),
    q(`SELECT l.entity, l.entity_id, l.action, l.reason, l.at, ${userName('l.actor_id')} AS actor FROM ppi.log l WHERE l.entity IN ('config','form','rule','indicator','type','period') ORDER BY l.at DESC LIMIT 40`),
  ]);
  return { types: tps, forms, rules, indicators: inds, setting: cfg, log };
}
const validItems = items => {
  if (!Array.isArray(items) || !items.length) fail('Item form harus berupa daftar (JSON array) dan tidak boleh kosong.', 400, { field: 'items' });
  const keys = new Set();
  for (const it of items) {
    if (!it || typeof it !== 'object' || !/^[a-z0-9_]{1,40}$/.test(it.k || '')) fail(`Kunci item tidak valid: ${JSON.stringify(it?.k)} (huruf kecil/angka/garis bawah).`, 400, { field: 'items' });
    if (keys.has(it.k)) fail(`Kunci item ganda: ${it.k}.`, 400, { field: 'items' });
    keys.add(it.k);
    if (!txt(it.l)) fail(`Label item ${it.k} kosong.`, 400, { field: 'items' });
    if (!['yn', 'choice', 'multi', 'num', 'text', 'datetime', 'time'].includes(it.t)) fail(`Tipe item ${it.k} tidak dikenal.`, 400, { field: 'items' });
    if (['choice', 'multi'].includes(it.t) && (!Array.isArray(it.o) || !it.o.length)) fail(`Opsi item ${it.k} wajib diisi.`, 400, { field: 'items' });
  }
  return items;
};
export async function saveConfig(user, b) {
  const kind = txt(b.kind, 20);
  if (kind === 'setting') {
    const cur = await settings(); const n = { ...cur };
    for (const k of ['fever', 'hypothermia', 'hypothermia_hap', 'wbc_high', 'wbc_low', 'spo2_low', 'sbp_low', 'hr_low', 'gds_high', 'ido_followup_days', 'ido_implant_days', 'monitor_window_h']) {
      if (b.value?.[k] == null) continue; const v = Number(b.value[k]); if (!Number.isFinite(v) || v < 0 || v > 1000) fail(`Nilai ${k} tidak valid.`, 400, { field: k }); n[k] = v;
    }
    if (b.value?.lab) for (const k of Object.keys(PPI_SETTING.lab)) if (b.value.lab[k] != null) n.lab[k] = txt(b.value.lab[k], 120);
    for (const k of ['culture_positive', 'culture_negative']) if (b.value?.[k] != null) { try { new RegExp(b.value[k]); } catch { fail(`Pola ${k} tidak valid.`, 400); } n[k] = txt(b.value[k], 300); }
    await tx([[`INSERT INTO ppi.setting (id, config, updated_by, updated_at) VALUES (1,$1,$2,now()) ON CONFLICT (id) DO UPDATE SET config = EXCLUDED.config, updated_by = EXCLUDED.updated_by, updated_at = now()`, [JSON.stringify(n), user.id]],
      logQ(user.id, 'config', 'setting', 'UPDATE', cur, n, txt(b.reason, 300) || null)]);
    return { ok: true };
  }
  if (kind === 'type') {
    const t = await one(`SELECT * FROM ppi.surv_type WHERE code = $1`, [txt(b.code, 10)]); if (!t) fail('Jenis tidak ditemukan.', 404);
    const md = b.max_days === '' || b.max_days == null ? null : Math.round(Number(b.max_days));
    if (md != null && (!Number.isFinite(md) || md < 1 || md > 365)) fail('Batas hari tidak valid.', 400, { field: 'max_days' });
    await tx([[`UPDATE ppi.surv_type SET active = $2, max_days = $3, name = $4, updated_by = $5, updated_at = now() WHERE code = $1`, [t.code, b.active !== false, md, txt(b.name, 120) || t.name, user.id]],
      logQ(user.id, 'type', t.code, 'UPDATE', { active: t.active, max_days: t.max_days, name: t.name }, { active: b.active !== false, max_days: md }, txt(b.reason, 300) || null)]);
    return { ok: true };
  }
  if (kind === 'form') {
    // Perubahan form = versi baru (DRAFT). Aktivasi memensiunkan versi aktif lama; data lama tetap merujuk versinya (BR-015)
    if (b.activate) {
      if (!isUuid(b.id)) fail('Form tidak valid.', 400);
      const f = await one(`SELECT * FROM ppi.form_def WHERE id = $1`, [b.id]); if (!f || f.status !== 'DRAFT') fail('Hanya versi draf yang dapat diaktifkan.', 409);
      const ref = txt(b.approval_ref, 200); if (ref.length < 5) fail('Nomor/tanggal pengesahan Komite PPI wajib diisi.', 400, { field: 'approval_ref' });
      await tx([[`UPDATE ppi.form_def SET status = 'RETIRED' WHERE type_code = $1 AND phase = $2 AND status = 'ACTIVE'`, [f.type_code, f.phase]],
        [`UPDATE ppi.form_def SET status = 'ACTIVE', approval_ref = $2, approved_by = $3, approved_at = now(), effective_from = ${DAY} WHERE id = $1`, [f.id, ref, user.id]],
        logQ(user.id, 'form', f.id, 'ACTIVATE', null, { type: f.type_code, phase: f.phase, version: f.version }, ref)]);
      return { ok: true };
    }
    const base = await one(`SELECT * FROM ppi.form_def WHERE type_code = $1 AND phase = $2 ORDER BY version DESC LIMIT 1`, [txt(b.type_code, 10), txt(b.phase, 10)]);
    if (!base) fail('Form dasar tidak ditemukan.', 404);
    const items = validItems(typeof b.items === 'string' ? (() => { try { return JSON.parse(b.items); } catch { return fail('Format JSON item tidak valid.', 400, { field: 'items' }); } })() : b.items);
    const draft = await one(`SELECT id FROM ppi.form_def WHERE type_code = $1 AND phase = $2 AND status = 'DRAFT'`, [base.type_code, base.phase]);
    if (draft) await tx([[`UPDATE ppi.form_def SET items = $2, title = $3, note = $4 WHERE id = $1`, [draft.id, JSON.stringify(items), txt(b.title, 160) || base.title, txt(b.note, 1000)]],
      logQ(user.id, 'form', draft.id, 'EDIT_DRAFT', null, { items: items.length })]);
    else await tx([[`INSERT INTO ppi.form_def (type_code, phase, version, title, items, status, note, created_by) VALUES ($1,$2,$3,$4,$5,'DRAFT',$6,$7)`,
      [base.type_code, base.phase, base.version + 1, txt(b.title, 160) || base.title, JSON.stringify(items), txt(b.note, 1000), user.id]],
      logQ(user.id, 'form', `${base.type_code}:${base.phase}`, 'NEW_VERSION', null, { version: base.version + 1 })]);
    return { ok: true };
  }
  if (kind === 'rule') {
    const type = txt(b.type_code, 10), code = txt(b.code, 30).toUpperCase();
    if (!/^[A-Z0-9-]{3,30}$/.test(code)) fail('Kode aturan tidak valid.', 400, { field: 'code' });
    if (!(await one(`SELECT 1 FROM ppi.surv_type WHERE code = $1`, [type]))) fail('Jenis tidak valid.', 400);
    let logic = b.logic; if (typeof logic === 'string') { try { logic = JSON.parse(logic); } catch { fail('Format logika JSON tidak valid.', 400, { field: 'logic' }); } }
    if (!logic || typeof logic !== 'object' || !ruleKeys(logic).length) fail('Logika aturan harus memakai operator any/all/min/eq/in/gte/and/or dengan kunci item.', 400, { field: 'logic' });
    const ref = txt(b.approval_ref, 200); if (ref.length < 5) fail('Referensi pengesahan Komite PPI wajib diisi.', 400, { field: 'approval_ref' });
    const cur = await one(`SELECT * FROM ppi.rule WHERE type_code = $1 AND code = $2 ORDER BY version DESC LIMIT 1`, [type, code]);
    const sev = ['RENDAH', 'SEDANG', 'TINGGI'].includes(b.severity) ? b.severity : 'SEDANG';
    const active = b.active !== false;
    await tx([
      ...(cur ? [[`UPDATE ppi.rule SET status = 'INACTIVE', updated_at = now() WHERE type_code = $1 AND code = $2`, [type, code]]] : []),
      [`INSERT INTO ppi.rule (type_code, code, name, logic, severity, version, status, source, approval_ref, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [type, code, txt(b.name, 200) || cur?.name || code, JSON.stringify(logic), sev, (cur?.version || 0) + 1, active ? 'ACTIVE' : 'INACTIVE', txt(b.source, 300) || cur?.source || '', ref, user.id]],
      logQ(user.id, 'rule', `${type}:${code}`, cur ? 'NEW_VERSION' : 'CREATE', cur ? { version: cur.version, logic: cur.logic } : null, { version: (cur?.version || 0) + 1, logic, active }, ref),
    ]);
    return { ok: true };
  }
  if (kind === 'indicator') {
    const d = await one(`SELECT * FROM ppi.indicator_def WHERE code = $1`, [txt(b.code, 20)]); if (!d) fail('Indikator tidak ditemukan.', 404);
    const target = b.target === '' || b.target == null ? null : Number(b.target);
    if (target != null && !Number.isFinite(target)) fail('Target tidak valid.', 400, { field: 'target' });
    const ref = txt(b.approval_ref, 200) || d.approval_ref;
    await tx([[`UPDATE ppi.indicator_def SET target = $2, active = $3, approval_ref = $4, version = version + 1, updated_by = $5, updated_at = now() WHERE code = $1`, [d.code, target, b.active !== false, ref, user.id]],
      logQ(user.id, 'indicator', d.code, 'UPDATE', { target: d.target, active: d.active }, { target, active: b.active !== false }, ref)]);
    return { ok: true };
  }
  fail('Jenis konfigurasi tidak dikenal.', 400);
}
