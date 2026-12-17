import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { roleOf, ROLE_LABEL, encounterAction as immsAction } from './imms';
import { pharmacyAction as rxAction } from './cws';
import { allergyAlerts } from './allergy-match';

/* Kemoterapi / Sitostatika (Form EHR Kemoterapi): Protokol (DPJP) → Order Dispensing (Farmasi) → Jadwal Terapi (Perawat).
   Prinsip keselamatan (praktik onkologi & pedoman penanganan sitostatika):
   - dosis dihitung sistem dari BB/TB (BSA Mosteller/DuBois, batas BSA), mg/kg, flat, atau AUC (Calvert, CrCl Cockcroft-Gault)
   - setiap siklus/hari di-order ulang oleh DPJP setelah cek BB, lab (ambang ANC/leukosit/trombosit/Hb/kreatinin/SGPT) & ECOG
   - dosis maksimum per pemberian & dosis kumulatif seumur hidup (mis. antrasiklin) diperiksa
   - persetujuan tindakan (informed consent) kemoterapi wajib (DCMS)
   - racik aseptik: peracik ≠ verifikator (independent double check), BUD & suhu simpan wajib, serah-terima tercatat
   - pemberian: cek 5 benar + double-check petugas kedua, patensi akses vena/ekstravasasi, reaksi → MESO
   Ambang & aturan disimpan di onko.setting sehingga dapat disesuaikan kebijakan RS tanpa mengubah kode. */

const txt = (v, n = 2000) => String(v ?? '').trim().slice(0, n);
const num = v => { const n = Number(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : NaN; };
const r2 = n => Math.round(n * 100) / 100;
const pick = (v, list, def = null) => (list.includes(v) ? v : def);
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => { const x = new Date(`${String(d).slice(0, 10)}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dayDiff = (a, b) => Math.round((Date.parse(`${String(a).slice(0, 10)}T00:00:00Z`) - Date.parse(`${String(b).slice(0, 10)}T00:00:00Z`)) / 864e5);
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d || '')) && !Number.isNaN(Date.parse(d));

export const INTENT = { neoadjuvan: 'Neoadjuvan', adjuvan: 'Adjuvan', primer: 'Primer (kuratif)', paliatif: 'Paliatif' };
export const BASIS = { m2: 'per m² (BSA)', kg: 'per kg BB', flat: 'dosis tetap', auc: 'AUC (Calvert)' };
export const PHASE = { pre: 'Pre-medikasi', kemo: 'Kemoterapi', post: 'Post-medikasi' };
export const KIND = { sitostatika: 'Obat sitostatika', pelarut: 'Pelarut', infus: 'Cairan infus' };
export const STORAGE = { '2-8': '2–8 °C (lemari es)', kamar: 'Suhu kamar (≤ 25 °C)', lainnya: 'Lainnya (lihat catatan)' };
export const REACTION = { tidak_ada: 'Tidak ada reaksi', ringan: 'Reaksi ringan', sedang: 'Reaksi sedang', berat: 'Reaksi berat / anafilaksis', ekstravasasi: 'Ekstravasasi' };
const LAB_CODES = { wbc: 'PK-WBC', plt: 'PK-PLT', hb: 'PK-HB', crea: 'PK-CREA', sgpt: 'PK-SGPT' };
export const LAB_LABEL = { anc: ['ANC (neutrofil absolut)', '10³/µL'], wbc: ['Leukosit', '10³/µL'], plt: ['Trombosit', '10³/µL'], hb: ['Hemoglobin', 'g/dL'], crea: ['Kreatinin', 'mg/dL'], sgpt: ['SGPT', 'U/L'] };

/* ---------- aturan (dapat diubah) ---------- */
const DEF = { bsa_formula: 'mosteller', bsa_cap: 2.0, dose_tolerance_pct: 5, weight_change_pct: 10, lab_max_age_h: 72,
  lab: { anc_min: 1.5, wbc_min: 3, plt_min: 100, hb_min: 8, crea_max: 1.5, sgpt_max: 120 }, require_consent: true, distinct_compounder: true, crcl_cap: 125, order_ahead_days: 1 };
export async function settings() {
  const r = await one(`SELECT config FROM onko.setting WHERE id = 1`).catch(() => null);
  const c = r?.config || {};
  return { ...DEF, ...c, lab: { ...DEF.lab, ...(c.lab || {}) } };
}

/* ---------- kalkulasi ---------- */
export function bsaCalc(w, h, cfg) {
  if (!(w > 0) || !(h > 0)) return { bsa: null, raw: null, capped: false };
  const raw = cfg.bsa_formula === 'dubois' ? 0.007184 * w ** 0.425 * h ** 0.725 : Math.sqrt((w * h) / 3600);
  const cap = Number(cfg.bsa_cap) > 0 ? Number(cfg.bsa_cap) : null;
  const bsa = cap && raw > cap ? cap : raw;
  return { bsa: Math.round(bsa * 1000) / 1000, raw: Math.round(raw * 1000) / 1000, capped: !!(cap && raw > cap) };
}
/* Cockcroft-Gault (mL/menit), dibatasi (umum 125) untuk dosis karboplatin */
export function crclCalc({ age, sex, weight, crea }, cfg) {
  if (!(age > 0) || !(weight > 0) || !(crea > 0)) return null;
  let v = ((140 - age) * weight) / (72 * crea);
  if (sex === 'female') v *= 0.85;
  const cap = Number(cfg.crcl_cap) || 125;
  return Math.round(Math.min(v, cap) * 10) / 10;
}
export function doseCalc(it, { bsa, weight, crcl }) {
  const d = Number(it.dose);
  let calc = null, note = '';
  if (it.basis === 'm2') calc = bsa ? d * bsa : null;
  else if (it.basis === 'kg') calc = weight ? d * weight : null;
  else if (it.basis === 'auc') { calc = crcl ? d * (crcl + 25) : null; if (!crcl) note = 'Perlu kreatinin untuk CrCl (Calvert)'; }
  else calc = d;
  let capped = false;
  if (calc != null && it.max_dose != null && Number(it.max_dose) > 0 && calc > Number(it.max_dose)) { calc = Number(it.max_dose); capped = true; note = `Dibatasi dosis maksimum ${Number(it.max_dose)} ${it.unit}`; }
  return { calc: calc == null ? null : r2(calc), capped, note };
}
export function parseDays(s) {
  const out = new Set();
  for (const part of String(s || '1').split(/[,;\s]+/).filter(Boolean)) {
    const m = part.match(/^(\d{1,3})(?:-(\d{1,3}))?$/);
    if (!m) throw new WlError(`Format hari "${part}" tidak dikenali. Contoh: 1 · 1,8 · 1-5`, 400, { field: 'days' });
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : a;
    if (a < 1 || b < a || b > 120) throw new WlError(`Hari "${part}" di luar rentang 1–120.`, 400, { field: 'days' });
    for (let i = a; i <= b; i++) out.add(i);
  }
  return [...out].sort((x, y) => x - y);
}
const daysText = arr => { const a = [...arr].sort((x, y) => x - y); const out = []; for (let i = 0; i < a.length; i++) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i + 1 ? `${a[i]}-${a[j]}` : j === i + 1 ? `${a[i]},${a[j]}` : `${a[i]}`); i = j; } return out.join(','); };
/* jumlah kemasan (vial/ampul/tab) dari kekuatan formularium, mis. 150 mg dari vial 100 mg → 2 vial */
const packs = (final, unit, drug) => {
  const m = String(drug?.strength || '').replace(',', '.').match(/([\d.]+)\s*(mg|g|mcg|mL|IU)/i);
  if (!m || !drug?.unit) return null;
  let s = Number(m[1]); const su = m[2].toLowerCase(), du = String(unit).toLowerCase();
  if (su === 'g' && du === 'mg') s *= 1000; else if (su !== du) return null;
  return s > 0 ? Math.max(1, Math.ceil((final - 1e-9) / s)) : null;
};

/* ---------- peran ---------- */
const isSpecialist = user => user.group_is_system || (/^DOKTER/.test(user.group_kode || '') && !/^PPDS/.test(user.group_kode || ''));
const need = (user, roles, what) => {
  const r = roleOf(user);
  if (r === 'admin' || roles.includes(r)) return r;
  throw new WlError(`${what} hanya dapat dilakukan oleh ${roles.map(x => ROLE_LABEL[x]).join(' / ')}.`, 403, { code: 'ONKO-ROLE' });
};
const needDpjp = (user, what) => {
  if (!isSpecialist(user)) throw new WlError(`${what} hanya oleh dokter (DPJP) — PPDS/PPA lain tidak dapat menulis order kemoterapi.`, 403, { code: 'ONKO-DPJP' });
};

/* ---------- konteks klinis pasien ---------- */
async function clinical(patientId, cfg) {
  const [pt, vit, wt, labs, consent, dx] = await Promise.all([
    one(`SELECT patient_id, full_name, mrn, birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [patientId]),
    q(`SELECT measured_at, sbp, dbp, hr, rr, temp, spo2, weight, height FROM cws.vital_sign WHERE patient_id = $1 AND status <> 'entered-in-error' ORDER BY measured_at DESC LIMIT 5`, [patientId]).catch(() => []),
    one(`SELECT (SELECT weight FROM cws.vital_sign WHERE patient_id = $1 AND weight IS NOT NULL ORDER BY measured_at DESC LIMIT 1) AS weight,
                (SELECT height FROM cws.vital_sign WHERE patient_id = $1 AND height IS NOT NULL ORDER BY measured_at DESC LIMIT 1) AS height,
                (SELECT measured_at FROM cws.vital_sign WHERE patient_id = $1 AND weight IS NOT NULL ORDER BY measured_at DESC LIMIT 1) AS weight_at`, [patientId]).catch(() => ({})),
    q(`SELECT DISTINCT ON (i.service_code) i.service_code AS code, r.value_num, r.value_text, r.unit, r.flag, COALESCE(r.validated_at, r.created_at) AS at
       FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
       WHERE o.patient_id = $1 AND i.service_code = ANY($2::text[]) AND r.status IN ('final','validated','amended','corrected','preliminary')
       ORDER BY i.service_code, COALESCE(r.validated_at, r.created_at) DESC`, [patientId, Object.values(LAB_CODES)]).catch(() => []),
    one(`SELECT c.consent_number, c.procedure_label, c.finalized_at, c.valid_until FROM dcms.consent_record c JOIN dcms.consent_template t ON t.template_id = c.template_id
       WHERE c.patient_id = $1 AND c.decision_status = 'ACCEPTED' AND c.lifecycle_status = 'ACTIVE' AND (c.valid_until IS NULL OR c.valid_until > now())
         AND t.template_code = 'SC-TINDAKAN' AND (c.procedure_label ILIKE '%kemo%' OR c.procedure_label ILIKE '%sitostatik%' OR c.procedure_code ILIKE '%kemo%')
       ORDER BY c.created_at DESC LIMIT 1`, [patientId]).catch(() => null),
    q(`SELECT d.code, d.display, d.rank FROM cws.diagnosis d WHERE d.patient_id = $1 AND d.status = 'active' ORDER BY d.rank = 'primary' DESC, d.created_at DESC LIMIT 6`, [patientId]).catch(() => []),
  ]);
  const lab = {};
  for (const [k, code] of Object.entries(LAB_CODES)) { const x = labs.find(l => l.code === code); if (x && x.value_num != null) lab[k] = { value: Number(x.value_num), unit: x.unit, at: x.at, flag: x.flag }; }
  const ageY = pt?.birth_date ? Math.floor((Date.now() - Date.parse(pt.birth_date)) / (365.25 * 864e5)) : null;
  return { patient: pt ? { ...pt, age: ageY } : null, vitals: vit, weight: wt?.weight ? Number(wt.weight) : null, height: wt?.height ? Number(wt.height) : null, weight_at: wt?.weight_at || null,
    lab, consent, diagnoses: dx, settings: cfg };
}

/* dosis kumulatif seumur hidup per obat (mg/m²) dari sesi yang sudah diberikan */
async function cumulative(patientId) {
  const rows = await q(`SELECT lower(sd.name) AS k, COALESCE(sd.drug_id::text, '') AS drug, sum(sd.final_dose / NULLIF(s.bsa, 0)) AS per_m2, sum(sd.final_dose) AS total
    FROM onko.session_dose sd JOIN onko.session s ON s.id = sd.session_id WHERE s.patient_id = $1 AND s.status = 'given' AND sd.phase = 'kemo' GROUP BY 1, 2`, [patientId]);
  return rows.map(r => ({ ...r, per_m2: r.per_m2 == null ? 0 : Number(r.per_m2), total: Number(r.total) }));
}
const cumOf = (cum, it) => cum.filter(c => (it.drug_id && c.drug === String(it.drug_id)) || c.k === String(it.name).toLowerCase()).reduce((a, c) => a + c.per_m2, 0);

/* ================= Tampilan EHR ================= */
export async function chemoView(user, encounterId) {
  const { e } = await authorizeEncounter(user, encounterId);
  const pid = e.patient_id, cfg = await settings();
  const [cl, protocols, items, sessions, regimens, drugs, cum] = await Promise.all([
    clinical(pid, cfg),
    q(`SELECT p.*, p.start_date::text AS start_date, u.nama AS dpjp_name, c.nama AS created_by_name, r.status AS regimen_status FROM onko.protocol p LEFT JOIN users u ON u.id = p.dpjp_id LEFT JOIN users c ON c.id = p.created_by
       LEFT JOIN onko.regimen r ON r.id = p.regimen_id WHERE p.patient_id = $1 ORDER BY p.created_at DESC`, [pid]),
    q(`SELECT i.* FROM onko.protocol_item i JOIN onko.protocol p ON p.id = i.protocol_id WHERE p.patient_id = $1 ORDER BY i.seq`, [pid]),
    q(`SELECT s.*, s.planned_date::text AS planned_date, rx.number AS rx_number, rx.status AS rx_status, cp.status AS comp_status, cp.bud, ob.nama AS ordered_by_name, gb.nama AS given_by_name, dc.nama AS double_check_name,
         (SELECT count(*)::int FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE h.prescription_id = s.prescription_id AND hi.status = 'pending') AS ho_pending,
         (SELECT count(*)::int FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE h.prescription_id = s.prescription_id AND hi.status <> 'pending') AS ho_done,
         COALESCE((SELECT json_agg(d ORDER BY d.seq) FROM onko.session_dose d WHERE d.session_id = s.id), '[]') AS doses
       FROM onko.session s LEFT JOIN cws.prescription rx ON rx.id = s.prescription_id LEFT JOIN onko.compounding cp ON cp.session_id = s.id
       LEFT JOIN users ob ON ob.id = s.ordered_by LEFT JOIN users gb ON gb.id = s.given_by LEFT JOIN users dc ON dc.id = s.double_check_by
       WHERE s.patient_id = $1 ORDER BY s.planned_date, s.cycle_no, s.day_no`, [pid]),
    q(`SELECT r.id, r.code, r.name, r.indication, r.cycle_days, r.default_cycles, r.emetogenic, r.status, r.approval_ref,
         COALESCE((SELECT json_agg(i ORDER BY i.seq) FROM onko.regimen_item i WHERE i.regimen_id = r.id), '[]') AS items
       FROM onko.regimen r WHERE r.status <> 'retired' ORDER BY r.status = 'approved' DESC, r.name`),
    q(`SELECT id, code, name, strength, unit, route, high_alert, atc_code FROM cws.drug WHERE is_active ORDER BY (atc_code LIKE 'L01%') DESC, name`),
    cumulative(pid),
  ]);
  await audit(user.id, 'ONKO_VIEW', { patientId: pid, encounterId, resource: 'chemotherapy' });
  return { encounter: { id: encounterId, status: e.status, encounter_class: e.encounter_class }, role: roleOf(user), can_order: isSpecialist(user), ...cl,
    protocols: protocols.map(p => ({ ...p, items: items.filter(i => i.protocol_id === p.id) })), sessions, regimens, drugs, cumulative: cum,
    labels: { intent: INTENT, basis: BASIS, phase: PHASE, kind: KIND, storage: STORAGE, reaction: REACTION, lab: LAB_LABEL } };
}

/* ---------- validasi item protokol ---------- */
function cleanItems(raw) {
  const items = (Array.isArray(raw) ? raw : []).slice(0, 40).map((i, k) => {
    const name = txt(i.name, 200);
    if (!name) throw new WlError(`Baris obat ${k + 1}: nama obat wajib diisi.`, 400);
    const dose = num(i.dose);
    if (!(dose > 0)) throw new WlError(`${name}: dosis harus > 0.`, 400);
    const basis = pick(i.basis, Object.keys(BASIS), 'flat');
    const phase = pick(i.phase, Object.keys(PHASE), 'kemo');
    if (basis === 'm2' && dose > 5000) throw new WlError(`${name}: dosis ${dose} mg/m² tidak wajar — periksa satuan.`, 400);
    if (basis === 'auc' && dose > 10) throw new WlError(`${name}: target AUC ${dose} tidak wajar (umumnya 2–7).`, 400);
    const max = i.max_dose === '' || i.max_dose == null ? null : num(i.max_dose);
    const cum = i.cum_limit === '' || i.cum_limit == null ? null : num(i.cum_limit);
    return { seq: k, phase, drug_id: i.drug_id || null, name, basis, dose, unit: txt(i.unit, 12) || 'mg', route: txt(i.route, 30) || 'IV', days: parseDays(i.days),
      duration: txt(i.duration, 60), timing: txt(i.timing, 60), diluent: txt(i.diluent, 120), max_dose: Number.isFinite(max) && max > 0 ? max : null,
      cum_limit: Number.isFinite(cum) && cum > 0 ? cum : null, compound: phase === 'kemo' ? i.compound !== false : false, note: txt(i.note, 300) };
  });
  if (!items.some(i => i.phase === 'kemo')) throw new WlError('Regimen harus memuat minimal satu obat kemoterapi.', 400);
  return items;
}

/* ================= Aksi EHR ================= */
export async function chemoAction(user, encounterId, b = {}) {
  const { e } = await authorizeEncounter(user, encounterId);
  if (e.status === 'cancelled') throw new WlError('Episode dibatalkan.', 409);
  const pid = e.patient_id, cfg = await settings();
  const a = String(b.action || '');
  const H = ACTIONS[a];
  if (!H) throw new WlError('Aksi tidak dikenal.');
  const out = await H({ user, e, pid, encounterId, b, cfg });
  await audit(user.id, `ONKO_${a.toUpperCase().replace(/\./g, '_')}`, { patientId: pid, encounterId, resource: a.split('.')[0] });
  return out || { ok: true };
}

async function protocolFields(b, cfg, pid) {
  const weight = num(b.weight), height = num(b.height);
  if (!(weight > 0 && weight < 400)) throw new WlError('Berat badan wajib diisi (kg).', 400, { field: 'weight' });
  if (!(height > 30 && height < 260)) throw new WlError('Tinggi badan wajib diisi (cm).', 400, { field: 'height' });
  const intent = pick(b.intent, Object.keys(INTENT));
  if (!intent) throw new WlError('Pilih sifat kemoterapi (neoadjuvan/adjuvan/primer/paliatif).', 400, { field: 'intent' });
  const diagnosis = txt(b.diagnosis, 300);
  if (diagnosis.length < 3) throw new WlError('Diagnosa utama wajib diisi.', 400, { field: 'diagnosis' });
  const cycles = Math.round(num(b.cycles)), interval = Math.round(num(b.interval_days));
  if (!(cycles >= 1 && cycles <= 60)) throw new WlError('Jumlah siklus 1–60.', 400, { field: 'cycles' });
  if (!(interval >= 1 && interval <= 120)) throw new WlError('Interval siklus 1–120 hari.', 400, { field: 'interval_days' });
  if (!isDate(b.start_date)) throw new WlError('Tanggal mulai siklus 1 wajib diisi.', 400, { field: 'start_date' });
  const ecog = b.ecog === '' || b.ecog == null ? null : Math.round(num(b.ecog));
  if (ecog != null && !(ecog >= 0 && ecog <= 4)) throw new WlError('ECOG 0–4.', 400, { field: 'ecog' });
  const items = cleanItems(b.items);
  const maxDay = Math.max(...items.flatMap(i => i.days));
  if (maxDay > interval) throw new WlError(`Hari pemberian (hari ke-${maxDay}) melebihi panjang siklus ${interval} hari.`, 400, { field: 'interval_days' });
  let regimen = null;
  if (b.regimen_id) {
    regimen = await one(`SELECT id, name, status FROM onko.regimen WHERE id = $1`, [b.regimen_id]);
    if (!regimen) throw new WlError('Regimen tidak ditemukan.', 404);
  }
  const s = bsaCalc(weight, height, cfg);
  const pt = await one(`SELECT birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [pid]);
  const age = pt?.birth_date ? Math.floor((Date.now() - Date.parse(pt.birth_date)) / (365.25 * 864e5)) : null;
  const crea = num(b.crea);
  const crcl = crclCalc({ age, sex: pt?.gender_code, weight, crea }, cfg);
  return { weight, height, intent, diagnosis, cycles, interval, ecog, items, regimen, s, crcl,
    regimen_name: txt(b.regimen_name, 160) || regimen?.name || 'Regimen individual', nonstandard: txt(b.nonstandard_reason, 1000) };
}
function protocolInsert(id, number, f, b, user, pid, encounterId, extra = {}) {
  const qs = [[`INSERT INTO onko.protocol (id, number, patient_id, encounter_id, regimen_id, regimen_name, nonstandard_reason, intent, diagnosis, diagnosis_extra, icd10, weight, height, bsa, bsa_formula, bsa_capped,
      ecog, ecog_note, clinical_note, cycles, interval_days, start_date, start_cycle, status, version, revised_from, root_id, revise_reason, dpjp_id, created_by, activated_at)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$28,$29,$29,$30)`,
  [id, number, pid, encounterId, f.regimen?.id || null, f.regimen_name, f.nonstandard, f.intent, f.diagnosis, txt(b.diagnosis_extra, 300), txt(b.icd10, 12), f.weight, f.height, f.s.bsa, f.s.bsa ? (b.bsa_formula || 'mosteller') : 'mosteller', f.s.capped,
    f.ecog, txt(b.ecog_note, 1000), txt(b.clinical_note, 3000), f.cycles, f.interval, b.start_date, extra.start_cycle || 1, extra.status || 'draft', extra.version || 1, extra.revised_from || null, extra.root_id || id,
    txt(extra.revise_reason, 1000), user.id, extra.status === 'active' ? new Date() : null]]];
  f.items.forEach((i, k) => {
    const c = doseCalc(i, { bsa: f.s.bsa, weight: f.weight, crcl: f.crcl });
    qs.push([`INSERT INTO onko.protocol_item (protocol_id, seq, phase, drug_id, name, basis, dose, unit, calc_dose, route, days, duration, timing, diluent, max_dose, cum_limit, compound, note)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`, [id, k, i.phase, i.drug_id, i.name, i.basis, i.dose, i.unit, c.calc, i.route, i.days, i.duration, i.timing, i.diluent, i.max_dose, i.cum_limit, i.compound, i.note]]);
  });
  return qs;
}
/* jadwal: setiap siklus × hari pemberian (gabungan hari semua obat) */
const sessionRows = (protocolId, pid, items, { fromCycle, toCycle, start, interval }) => {
  const days = [...new Set(items.flatMap(i => i.days))].sort((x, y) => x - y);
  const out = [];
  for (let c = fromCycle; c <= toCycle; c++) for (const d of days)
    out.push([`INSERT INTO onko.session (protocol_id, patient_id, cycle_no, day_no, planned_date) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (protocol_id, cycle_no, day_no) DO NOTHING`,
      [protocolId, pid, c, d, addDays(start, (c - fromCycle) * interval + (d - 1))]]);
  return out;
};
const protoNumber = `'KMO-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMM') || '-' || lpad(nextval('onko.protocol_seq')::text, 4, '0')`;

async function sessionCompute({ user, pid, b, cfg, s, protocol, items }) {
  // BB hari ini → BSA ulang; lab & ECOG pra-siklus → temuan keselamatan
  const weight = num(b.weight) > 0 ? num(b.weight) : Number(protocol.weight);
  const height = num(b.height) > 0 ? num(b.height) : Number(protocol.height);
  const bs = bsaCalc(weight, height, cfg);
  const pt = await one(`SELECT birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [pid]);
  const age = pt?.birth_date ? Math.floor((Date.now() - Date.parse(pt.birth_date)) / (365.25 * 864e5)) : null;
  const lab = {};
  for (const k of Object.keys(LAB_LABEL)) { const v = num(b.lab?.[k]); if (Number.isFinite(v) && b.lab?.[k] !== '' && b.lab?.[k] != null) lab[k] = v; }
  const crcl = crclCalc({ age, sex: pt?.gender_code, weight, crea: lab.crea }, cfg);
  const findings = []; // {level: block|warn|info, code, text}
  const L = cfg.lab;
  const wchg = Number(protocol.weight) ? Math.abs(weight - Number(protocol.weight)) / Number(protocol.weight) * 100 : 0;
  if (wchg >= cfg.weight_change_pct) findings.push({ level: 'warn', code: 'WEIGHT', text: `Perubahan BB ${r2(wchg)}% dari protokol (${Number(protocol.weight)} → ${weight} kg). Dosis dihitung ulang dengan BSA ${bs.bsa} m².` });
  if (bs.capped) findings.push({ level: 'info', code: 'BSA_CAP', text: `BSA ${bs.raw} m² dibatasi ${cfg.bsa_cap} m² sesuai kebijakan.` });
  if (lab.anc == null && lab.wbc == null) findings.push({ level: 'block', code: 'LAB_MISSING', text: 'Isi ANC atau leukosit pra-siklus.' });
  if (lab.plt == null) findings.push({ level: 'block', code: 'LAB_MISSING', text: 'Isi trombosit pra-siklus.' });
  if (lab.anc != null && lab.anc < L.anc_min) findings.push({ level: 'block', code: 'ANC', text: `ANC ${lab.anc} < ${L.anc_min} ×10³/µL.` });
  if (lab.anc == null && lab.wbc != null && lab.wbc < L.wbc_min) findings.push({ level: 'block', code: 'WBC', text: `Leukosit ${lab.wbc} < ${L.wbc_min} ×10³/µL.` });
  if (lab.plt != null && lab.plt < L.plt_min) findings.push({ level: 'block', code: 'PLT', text: `Trombosit ${lab.plt} < ${L.plt_min} ×10³/µL.` });
  if (lab.hb != null && lab.hb < L.hb_min) findings.push({ level: 'warn', code: 'HB', text: `Hb ${lab.hb} < ${L.hb_min} g/dL — pertimbangkan transfusi.` });
  if (lab.crea != null && lab.crea > L.crea_max) findings.push({ level: 'block', code: 'CREA', text: `Kreatinin ${lab.crea} > ${L.crea_max} mg/dL — tinjau penyesuaian dosis.` });
  if (lab.sgpt != null && lab.sgpt > L.sgpt_max) findings.push({ level: 'warn', code: 'SGPT', text: `SGPT ${lab.sgpt} > ${L.sgpt_max} U/L — tinjau fungsi hati.` });
  const labAt = b.lab_at && !Number.isNaN(Date.parse(b.lab_at)) ? new Date(b.lab_at) : null;
  if (labAt && (Date.now() - labAt) / 3600e3 > cfg.lab_max_age_h) findings.push({ level: 'block', code: 'LAB_OLD', text: `Hasil lab lebih dari ${cfg.lab_max_age_h} jam.` });
  const ecog = b.ecog === '' || b.ecog == null ? null : Math.round(num(b.ecog));
  if (ecog == null) findings.push({ level: 'block', code: 'ECOG', text: 'Isi status performa (ECOG) hari ini.' });
  else if (ecog >= 3) findings.push({ level: 'block', code: 'ECOG', text: `ECOG ${ecog} — umumnya bukan kandidat kemoterapi; perlu justifikasi DPJP.` });
  if (cfg.require_consent) {
    const c = await one(`SELECT 1 FROM dcms.consent_record c JOIN dcms.consent_template t ON t.template_id = c.template_id WHERE c.patient_id = $1 AND c.decision_status = 'ACCEPTED' AND c.lifecycle_status = 'ACTIVE'
      AND (c.valid_until IS NULL OR c.valid_until > now()) AND t.template_code = 'SC-TINDAKAN' AND (c.procedure_label ILIKE '%kemo%' OR c.procedure_label ILIKE '%sitostatik%' OR c.procedure_code ILIKE '%kemo%') LIMIT 1`, [pid]).catch(() => null);
    if (!c) findings.push({ level: 'block', code: 'CONSENT', text: 'Belum ada persetujuan tindakan kemoterapi yang sah (menu Persetujuan › Persetujuan Tindakan Kedokteran, prosedur "Kemoterapi").' });
  }
  if (s.planned_date > addDays(today(), cfg.order_ahead_days)) findings.push({ level: 'warn', code: 'EARLY', text: `Jadwal sesi ${s.planned_date} — order lebih awal dari ${cfg.order_ahead_days} hari sebelum jadwal.` });
  const prev = await one(`SELECT count(*)::int AS n FROM onko.session WHERE protocol_id = $1 AND (cycle_no < $2 OR (cycle_no = $2 AND day_no < $3)) AND status IN ('planned','ordered','dispensed','postponed')`, [protocol.id, s.cycle_no, s.day_no]);
  if (prev.n) findings.push({ level: 'warn', code: 'SEQUENCE', text: `${prev.n} sesi sebelumnya belum selesai diberikan.` });
  // dosis per obat hari ini
  const cum = await cumulative(pid);
  const mods = b.doses && typeof b.doses === 'object' ? b.doses : {};
  const drugs = await q(`SELECT id, strength, unit, high_alert, atc_code FROM cws.drug WHERE id = ANY($1::uuid[])`, [items.map(i => i.drug_id).filter(Boolean)]);
  // v0.81.3: obat protokol vs alergi aktif pasien → temuan keselamatan (block: butuh justifikasi DPJP)
  const allergies = await q(`SELECT substance, severity, category, reaction FROM cws.allergy WHERE patient_id = $1 AND status = 'active' AND category <> 'nka'`, [pid]);
  for (const a of allergyAlerts(items.filter(i => (i.days || []).includes(s.day_no)).map((i, idx) => ({ idx, name: i.name, atc: drugs.find(d => d.id === i.drug_id)?.atc_code })), allergies))
    findings.push({ level: a.level === 'danger' ? 'block' : 'warn', code: 'ALLERGY', text: `${a.title}. ${a.detail}` });
  const doses = [];
  for (const it of items.filter(i => (i.days || []).includes(s.day_no))) {
    const c = doseCalc(it, { bsa: bs.bsa, weight, crcl });
    const m = mods[it.id] || {};
    const pct = Math.round(num(m.pct) > 0 ? num(m.pct) : 100);
    if (pct < 10 || pct > 150) throw new WlError(`${it.name}: persentase dosis 10–150%.`, 400);
    const target = c.calc == null ? null : r2(c.calc * pct / 100);
    const final = num(m.final) > 0 ? r2(num(m.final)) : target;
    if (c.note && c.calc == null) findings.push({ level: 'block', code: 'CALC', text: `${it.name}: ${c.note}.` });
    if (c.capped) findings.push({ level: 'info', code: 'MAXDOSE', text: `${it.name}: ${c.note}.` });
    if (target != null && final != null && Math.abs(final - target) / target * 100 > cfg.dose_tolerance_pct)
      findings.push({ level: txt(m.reason).length >= 5 ? 'warn' : 'block', code: 'DEVIATION', text: `${it.name}: dosis akhir ${final} ${it.unit} menyimpang > ${cfg.dose_tolerance_pct}% dari hitungan ${target} ${it.unit}${txt(m.reason) ? ` (alasan: ${txt(m.reason, 120)})` : ' — tuliskan alasan'}.` });
    if (pct !== 100 && txt(m.reason).length < 5) findings.push({ level: 'block', code: 'MODIFY', text: `${it.name}: tulis alasan modifikasi dosis ${pct}%.` });
    if (it.cum_limit && bs.bsa && final) {
      const total = cumOf(cum, it) + final / bs.bsa;
      if (total > Number(it.cum_limit)) findings.push({ level: 'block', code: 'CUMULATIVE', text: `${it.name}: dosis kumulatif ${Math.round(total)} mg/m² melewati batas ${Number(it.cum_limit)} mg/m².` });
      else if (total > Number(it.cum_limit) * 0.8) findings.push({ level: 'warn', code: 'CUMULATIVE', text: `${it.name}: dosis kumulatif ${Math.round(total)} mg/m² (≥ 80% batas ${Number(it.cum_limit)}).` });
    }
    const drug = drugs.find(d => d.id === it.drug_id);
    doses.push({ item_id: it.id, phase: it.phase, name: it.name, drug_id: it.drug_id, basis: it.basis, dose: Number(it.dose), unit: it.unit, calc: c.calc, pct, final, route: it.route,
      duration: it.duration, timing: it.timing, diluent: it.diluent, compound: it.compound, reason: txt(m.reason, 300), packs: final ? packs(final, it.unit, drug) : null, pack_unit: drug?.unit || null });
  }
  if (!doses.some(d => d.phase === 'kemo')) findings.push({ level: 'block', code: 'NO_CHEMO', text: `Tidak ada obat kemoterapi pada hari ke-${s.day_no}.` });
  return { weight, height, bsa: bs.bsa, bsa_raw: bs.raw, bsa_capped: bs.capped, crcl, lab, ecog, findings, doses, age };
}

const ACTIONS = {
  /* ---- Protokol (Dokter) ---- */
  'protocol.save': async ({ user, pid, encounterId, b, cfg }) => {
    needDpjp(user, 'Penulisan protokol kemoterapi');
    const f = await protocolFields(b, cfg, pid);
    if (b.id) {
      const p = await one(`SELECT id, status FROM onko.protocol WHERE id = $1 AND patient_id = $2`, [b.id, pid]);
      if (!p) throw new WlError('Protokol tidak ditemukan.', 404);
      if (p.status !== 'draft') throw new WlError('Protokol aktif tidak dapat diubah langsung — gunakan Revisi.', 409);
      const c0 = f.items.map(i => doseCalc(i, { bsa: f.s.bsa, weight: f.weight, crcl: f.crcl }).calc);
      const qs = [[`UPDATE onko.protocol SET regimen_id = $2, regimen_name = $3, nonstandard_reason = $4, intent = $5, diagnosis = $6, diagnosis_extra = $7, icd10 = $8, weight = $9, height = $10, bsa = $11, bsa_capped = $12,
          ecog = $13, ecog_note = $14, clinical_note = $15, cycles = $16, interval_days = $17, start_date = $18, bsa_formula = $19 WHERE id = $1 AND status = 'draft'`,
      [p.id, f.regimen?.id || null, f.regimen_name, f.nonstandard, f.intent, f.diagnosis, txt(b.diagnosis_extra, 300), txt(b.icd10, 12), f.weight, f.height, f.s.bsa, f.s.capped, f.ecog, txt(b.ecog_note, 1000),
        txt(b.clinical_note, 3000), f.cycles, f.interval, b.start_date, cfg.bsa_formula]],
      ];
      // draf belum dipakai klinis (belum ada sesi/resep) → baris obat draf diganti seluruhnya
      qs.push([`DELETE FROM onko.protocol_item WHERE protocol_id = $1 AND EXISTS (SELECT 1 FROM onko.protocol WHERE id = $1 AND status = 'draft')`, [p.id]]);
      f.items.forEach((i, k) => qs.push([`INSERT INTO onko.protocol_item (protocol_id, seq, phase, drug_id, name, basis, dose, unit, calc_dose, route, days, duration, timing, diluent, max_dose, cum_limit, compound, note)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`, [p.id, k, i.phase, i.drug_id, i.name, i.basis, i.dose, i.unit, c0[k], i.route, i.days, i.duration, i.timing, i.diluent, i.max_dose, i.cum_limit, i.compound, i.note]]));
      await tx(qs);
      return { id: p.id };
    }
    const id = randomUUID();
    const nr = await one(`SELECT ${protoNumber} AS n`);
    await tx([...protocolInsert(id, nr.n, { ...f, s: { ...f.s } }, { ...b, bsa_formula: cfg.bsa_formula }, user, pid, encounterId), ev(user.id, encounterId, pid, 'chemo_protocol', id, 'DRAFT', { regimen: f.regimen_name })]);
    return { id, number: nr.n };
  },
  'protocol.activate': async ({ user, pid, encounterId, b }) => {
    needDpjp(user, 'Aktivasi protokol kemoterapi');
    const p = await one(`SELECT p.*, p.start_date::text AS start_date, r.status AS regimen_status FROM onko.protocol p LEFT JOIN onko.regimen r ON r.id = p.regimen_id WHERE p.id = $1 AND p.patient_id = $2`, [b.id, pid]);
    if (!p) throw new WlError('Protokol tidak ditemukan.', 404);
    if (p.status !== 'draft') throw new WlError('Protokol sudah aktif/selesai.', 409);
    if (p.regimen_id && p.regimen_status !== 'approved' && p.nonstandard_reason.length < 10)
      throw new WlError('Regimen belum disetujui KFT/Tim Onkologi. Tulis justifikasi regimen non-standar (≥ 10 karakter) atau pilih regimen yang disetujui.', 409, { code: 'ONKO-REGIMEN', field: 'nonstandard_reason' });
    if (!p.regimen_id && p.nonstandard_reason.length < 10) throw new WlError('Regimen individual (tanpa template) wajib disertai justifikasi klinis (≥ 10 karakter).', 409, { code: 'ONKO-REGIMEN', field: 'nonstandard_reason' });
    const other = await one(`SELECT number FROM onko.protocol WHERE patient_id = $1 AND status = 'active' AND id <> $2 LIMIT 1`, [pid, p.id]);
    if (other && !b.confirm_parallel) throw new WlError(`Pasien masih memiliki protokol aktif ${other.number}. Selesaikan/hentikan, atau konfirmasi protokol paralel.`, 409, { code: 'ONKO-PARALLEL' });
    const items = await q(`SELECT * FROM onko.protocol_item WHERE protocol_id = $1`, [p.id]);
    await tx([[`UPDATE onko.protocol SET status = 'active', activated_at = now() WHERE id = $1 AND status = 'draft'`, [p.id]],
      ...sessionRows(p.id, pid, items, { fromCycle: 1, toCycle: p.cycles, start: p.start_date, interval: p.interval_days }),
      ev(user.id, encounterId, pid, 'chemo_protocol', p.id, 'ACTIVATE', { cycles: p.cycles })]);
    return { ok: true };
  },
  'protocol.revise': async ({ user, pid, encounterId, b, cfg }) => {
    needDpjp(user, 'Revisi protokol kemoterapi');
    const old = await one(`SELECT * FROM onko.protocol WHERE id = $1 AND patient_id = $2`, [b.id, pid]);
    if (!old || old.status !== 'active') throw new WlError('Hanya protokol aktif yang dapat direvisi.', 409);
    const reason = txt(b.revise_reason, 1000);
    if (reason.length < 10) throw new WlError('Tuliskan alasan revisi (≥ 10 karakter).', 400, { field: 'revise_reason' });
    // siklus berjalan (ada sesi yang sudah di-order/diberikan) tetap pada versi lama; revisi berlaku mulai siklus berikutnya yang belum disentuh
    const done = await one(`SELECT COALESCE(max(cycle_no), 0)::int AS c FROM onko.session WHERE protocol_id = $1 AND status IN ('ordered','dispensed','given')`, [old.id]);
    const fromCycle = done.c + 1;
    const f = await protocolFields({ ...b, start_date: b.start_date || today() }, cfg, pid);
    if (f.cycles < fromCycle) throw new WlError(`Jumlah siklus minimal ${fromCycle} (siklus 1–${done.c} sudah berjalan).`, 400, { field: 'cycles' });
    const firstPlanned = await one(`SELECT min(planned_date)::text AS d FROM onko.session WHERE protocol_id = $1 AND cycle_no >= $2 AND status IN ('planned','postponed')`, [old.id, fromCycle]);
    const start = isDate(b.start_date) ? b.start_date : firstPlanned?.d || today();
    const id = randomUUID();
    const nr = await one(`SELECT ${protoNumber} AS n`);
    const qs = [...protocolInsert(id, nr.n, f, { ...b, start_date: start, bsa_formula: cfg.bsa_formula }, user, pid, encounterId,
      { status: 'active', version: old.version + 1, revised_from: old.id, root_id: old.root_id || old.id, revise_reason: reason, start_cycle: fromCycle })];
    qs.push([`UPDATE onko.session SET status = 'cancelled', cancel_reason = $3 WHERE protocol_id = $1 AND cycle_no >= $2 AND status IN ('planned','postponed')`, [old.id, fromCycle, `Revisi protokol → ${nr.n}`]]);
    qs.push([`UPDATE onko.protocol SET status = 'revised', ended_at = now(), ended_by = $2 WHERE id = $1`, [old.id, user.id]]);
    qs.push(...sessionRows(id, pid, f.items, { fromCycle, toCycle: f.cycles, start, interval: f.interval }));
    qs.push(ev(user.id, encounterId, pid, 'chemo_protocol', id, 'REVISE', { from: old.number, reason, from_cycle: fromCycle }));
    await tx(qs);
    return { id, number: nr.n, from_cycle: fromCycle };
  },
  'protocol.stop': async ({ user, pid, encounterId, b }) => {
    needDpjp(user, 'Penghentian protokol kemoterapi');
    const p = await one(`SELECT * FROM onko.protocol WHERE id = $1 AND patient_id = $2`, [b.id, pid]);
    if (!p || !['draft', 'active'].includes(p.status)) throw new WlError('Protokol tidak dapat dihentikan.', 409);
    const reason = txt(b.reason, 1000);
    if (reason.length < 5) throw new WlError('Tuliskan alasan penghentian.', 400, { field: 'reason' });
    const status = b.completed && p.status === 'active' ? 'completed' : 'stopped';
    await tx([[`UPDATE onko.protocol SET status = $2, stop_reason = $3, ended_at = now(), ended_by = $4 WHERE id = $1`, [p.id, status, reason, user.id]],
      [`UPDATE onko.session SET status = 'cancelled', cancel_reason = $2 WHERE protocol_id = $1 AND status IN ('planned','postponed')`, [p.id, `Protokol ${status === 'completed' ? 'selesai' : 'dihentikan'}: ${reason}`]],
      ev(user.id, encounterId, pid, 'chemo_protocol', p.id, status.toUpperCase(), { reason })]);
  },
  /* ---- Sesi: order siklus/hari (DPJP) ---- */
  'session.preview': async ({ user, pid, b, cfg }) => {
    const { s, protocol, items } = await sessionCtx(pid, b.id);
    return sessionCompute({ user, pid, b, cfg, s, protocol, items });
  },
  'session.order': async ({ user, pid, encounterId, b, cfg }) => {
    needDpjp(user, 'Order kemoterapi');
    const { s, protocol, items } = await sessionCtx(pid, b.id);
    if (!['planned', 'postponed'].includes(s.status)) throw new WlError('Sesi sudah di-order.', 409);
    if (protocol.status !== 'active') throw new WlError('Protokol tidak aktif.', 409);
    const r = await sessionCompute({ user, pid, b, cfg, s, protocol, items });
    const blocks = r.findings.filter(f => f.level === 'block');
    const override = txt(b.override_reason, 1000);
    const hard = blocks.filter(f => ['LAB_MISSING', 'ECOG', 'CONSENT', 'NO_CHEMO', 'CALC', 'MODIFY'].includes(f.code) || (f.code === 'DEVIATION'));
    if (hard.length) throw new WlError(hard.map(f => f.text).join(' '), 409, { code: 'ONKO-CHECK', findings: r.findings });
    if (blocks.length && override.length < 15) throw new WlError('Ada temuan keselamatan yang melewati ambang. Tunda sesi, atau tuliskan justifikasi klinis DPJP (≥ 15 karakter) untuk tetap melanjutkan.', 409, { code: 'ONKO-CHECK', findings: r.findings });
    const rxId = randomUUID();
    const label = `Kemoterapi ${protocol.regimen_name} — siklus ${s.cycle_no} hari ${s.day_no}`;
    const qs = [[`INSERT INTO cws.prescription (id, number, encounter_id, patient_id, kind, cito, note, prescriber_id, chemo_session_id)
      VALUES ($1, 'RX-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('cws.rx_seq')::text, 5, '0'), $2,$3,'regular',false,$4,$5,$6)`,
    [rxId, encounterId, pid, `${label} · BB ${r.weight} kg · TB ${r.height} cm · BSA ${r.bsa} m²${override ? ` · Justifikasi DPJP: ${override}` : ''}`.slice(0, 500), user.id, s.id]]];
    r.doses.forEach((d, k) => {
      const piId = randomUUID(); d.pi = piId;
      const qty = d.packs || 1, unit = d.packs ? d.pack_unit : 'dosis';
      const signa = `${d.final} ${d.unit} ${d.route}${d.duration ? ` · ${d.duration}` : ''}${d.timing ? ` · ${d.timing}` : ''}`.slice(0, 120);
      qs.push([`INSERT INTO cws.prescription_item (id, prescription_id, drug_id, name, qty, unit, signa, route, note, seq) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [piId, rxId, d.drug_id, d.name, qty, unit, signa, d.route, `${PHASE[d.phase]}${d.compound ? ' · racik aseptik' : ''}${d.diluent ? ` · pelarut: ${d.diluent}` : ''}${d.pct !== 100 ? ` · dosis ${d.pct}% (${d.reason})` : ''}`.slice(0, 300), k]]);
      qs.push([`INSERT INTO onko.session_dose (session_id, protocol_item_id, prescription_item_id, phase, name, drug_id, basis, dose, calc_dose, pct, final_dose, unit, route, duration, timing, compound, reason, seq)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`, [s.id, d.item_id, piId, d.phase, d.name, d.drug_id, d.basis, d.dose, d.calc ?? d.final, d.pct, d.final, d.unit, d.route, d.duration, d.timing, d.compound, d.reason, k]]);
    });
    qs.push([`UPDATE onko.session SET status = 'ordered', encounter_id = $2, prescription_id = $3, weight = $4, height = $5, bsa = $6, crcl = $7, lab = $8, ecog = $9, findings = $10, override_reason = $11,
        ordered_by = $12, ordered_at = now() WHERE id = $1 AND status IN ('planned','postponed')`,
    [s.id, encounterId, rxId, r.weight, r.height, r.bsa, r.crcl, JSON.stringify({ ...r.lab, at: b.lab_at || null }), r.ecog, JSON.stringify(r.findings), override, user.id]]);
    qs.push(ev(user.id, encounterId, pid, 'chemo_session', s.id, 'ORDER', { cycle: s.cycle_no, day: s.day_no, bsa: r.bsa, override: override || null }));
    qs.push(ev(user.id, encounterId, pid, 'prescription', rxId, 'ORDER', { items: r.doses.length, chemo: true }));
    await tx(qs);
    return { ok: true, prescription_id: rxId };
  },
  'session.unorder': async ({ user, pid, encounterId, b }) => {
    needDpjp(user, 'Pembatalan order kemoterapi');
    const s = await one(`SELECT s.*, rx.status AS rx_status FROM onko.session s LEFT JOIN cws.prescription rx ON rx.id = s.prescription_id WHERE s.id = $1 AND s.patient_id = $2`, [b.id, pid]);
    if (!s || s.status !== 'ordered') throw new WlError('Order sesi tidak dapat dibatalkan.', 409);
    if (s.rx_status !== 'ordered') throw new WlError('Resep sudah ditelaah/diproses farmasi — hubungi farmasi untuk pembatalan.', 409);
    const reason = txt(b.reason, 300);
    if (reason.length < 5) throw new WlError('Tuliskan alasan pembatalan.', 400, { field: 'reason' });
    await tx([[`UPDATE cws.prescription SET status = 'cancelled', cancel_reason = $2 WHERE id = $1 AND status = 'ordered'`, [s.prescription_id, `Order kemoterapi dibatalkan DPJP: ${reason}`]],
      [`UPDATE onko.session SET status = 'planned', prescription_id = NULL, ordered_by = NULL, ordered_at = NULL WHERE id = $1`, [s.id]],
      ev(user.id, encounterId, pid, 'chemo_session', s.id, 'UNORDER', { reason })]);
  },
  'session.postpone': async ({ user, pid, encounterId, b }) => {
    needDpjp(user, 'Penundaan sesi kemoterapi');
    const s = await one(`SELECT *, planned_date::text AS planned_date FROM onko.session WHERE id = $1 AND patient_id = $2`, [b.id, pid]);
    if (!s || !['planned', 'postponed'].includes(s.status)) throw new WlError('Hanya sesi yang belum di-order yang dapat ditunda.', 409);
    if (!isDate(b.new_date)) throw new WlError('Pilih tanggal baru.', 400, { field: 'new_date' });
    const reason = txt(b.reason, 500);
    if (reason.length < 5) throw new WlError('Tuliskan alasan penundaan (mis. neutropenia, infeksi, permintaan pasien).', 400, { field: 'reason' });
    const old = s.planned_date;
    const delta = dayDiff(b.new_date, old);
    if (delta === 0) throw new WlError('Tanggal baru sama dengan jadwal.', 400);
    const qs = [[`UPDATE onko.session SET planned_date = $2, status = 'postponed', postpone_reason = $3 WHERE id = $1`, [s.id, b.new_date, reason]]];
    // geser sesi berikutnya (adaptif) — interval antarsiklus tetap terjaga
    if (b.shift !== false) qs.push([`UPDATE onko.session SET planned_date = planned_date + $3::int WHERE protocol_id = $1 AND status IN ('planned','postponed') AND id <> $2
        AND (cycle_no > $4 OR (cycle_no = $4 AND day_no > $5))`, [s.protocol_id, s.id, delta, s.cycle_no, s.day_no]]);
    qs.push(ev(user.id, encounterId, pid, 'chemo_session', s.id, 'POSTPONE', { from: old, to: b.new_date, reason, shift: b.shift !== false }));
    await tx(qs);
  },
  /* ---- Pemberian (Perawat) ---- */
  'session.give': async ({ user, pid, b }) => {
    need(user, ['nurse'], 'Konfirmasi pemberian kemoterapi');
    const s = await one(`SELECT s.*, p.regimen_name FROM onko.session s JOIN onko.protocol p ON p.id = s.protocol_id WHERE s.id = $1 AND s.patient_id = $2`, [b.id, pid]);
    if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
    if (s.status !== 'dispensed') throw new WlError(s.status === 'given' ? 'Sesi sudah dikonfirmasi.' : 'Obat sitostatika belum diserahkan farmasi.', 409);
    const encId = s.encounter_id;
    await authorizeEncounter(user, encId);
    const items = await q(`SELECT hi.id, hi.name, hi.status, hi.accepted_qty,
        hi.accepted_qty - COALESCE((SELECT sum(a.dose_qty) FROM imms.administration a WHERE a.handover_item_id = hi.id AND a.status = 'given' AND NOT a.voided), 0)
          - COALESCE((SELECT sum(r.received_qty) FROM imms.med_return r WHERE r.handover_item_id = hi.id AND r.status IN ('received','dispositioned')), 0) AS custody
      FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id WHERE h.prescription_id = $1`, [s.prescription_id]);
    if (items.some(i => i.status === 'pending')) throw new WlError('Terima dulu obat dari farmasi (Obat & Farmasi › Pemberian › Konfirmasi penerimaan).', 409, { code: 'ONKO-HANDOVER' });
    const checks = b.checks || {};
    const miss = [['pasien', 'identitas pasien'], ['obat', 'obat & label'], ['dosis', 'dosis'], ['rute', 'rute'], ['waktu', 'waktu'], ['akses', 'patensi akses vena'], ['apd', 'APD sitostatika']].filter(([k]) => !checks[k]);
    if (miss.length) throw new WlError(`Lengkapi verifikasi: ${miss.map(m => m[1]).join(', ')}.`, 400, { code: 'ONKO-CHECK' });
    const ident = txt(b.double_check, 100);
    if (!ident) throw new WlError('Isi username/NIP perawat kedua (double-check sitostatika).', 400, { field: 'double_check' });
    const dc = await one(`SELECT id, nama FROM users WHERE active AND (lower(username) = lower($1) OR (nip <> '' AND nip = $1)) LIMIT 1`, [ident]);
    if (!dc || dc.id === user.id) throw new WlError('Petugas double-check harus akun aktif yang berbeda.', 400, { field: 'double_check' });
    const startAt = b.start_at && !Number.isNaN(Date.parse(b.start_at)) ? new Date(b.start_at) : new Date();
    const endAt = b.end_at && !Number.isNaN(Date.parse(b.end_at)) ? new Date(b.end_at) : null;
    if (startAt > new Date(Date.now() + 5 * 60000)) throw new WlError('Waktu mulai tidak boleh di masa depan.', 400, { field: 'start_at' });
    if (endAt && endAt < startAt) throw new WlError('Waktu selesai sebelum waktu mulai.', 400, { field: 'end_at' });
    const reaction = pick(b.reaction, Object.keys(REACTION), 'tidak_ada');
    if (reaction !== 'tidak_ada' && txt(b.note).length < 5) throw new WlError('Uraikan reaksi/ekstravasasi dan penanganannya.', 400, { field: 'note' });
    // eMAR IMMS: setiap obat yang diterima ruangan dicatat diberikan (satu sumber data pemberian)
    for (const it of items.filter(i => Number(i.custody) > 0))
      await immsAction(user, encId, { action: 'admin.record', handover_item_id: it.id, status: 'given', dose_qty: Number(it.custody), actual_at: startAt.toISOString(), double_check: ident,
        checks: { pasien: true, obat: true, dosis: true, rute: true, waktu: true } });
    const qs = [[`UPDATE onko.session SET status = 'given', given_by = $2, given_at = now(), start_at = $3, end_at = $4, double_check_by = $5, reaction = $6, given_note = $7 WHERE id = $1 AND status = 'dispensed'`,
      [s.id, user.id, startAt, endAt, dc.id, reaction, txt(b.note, 2000)]], ev(user.id, encId, pid, 'chemo_session', s.id, 'GIVEN', { reaction, double_check: dc.nama })];
    await tx(qs);
    // reaksi sedang/berat/ekstravasasi → laporan dugaan ESO (MESO IMMS) otomatis
    if (['sedang', 'berat', 'ekstravasasi'].includes(reaction)) await immsAction(user, encId, { action: 'meso.add', suspect: s.regimen_name, description: `${REACTION[reaction]} saat kemoterapi siklus ${s.cycle_no} hari ${s.day_no}: ${txt(b.note, 1500)}`,
      onset: startAt.toISOString().slice(0, 16).replace('T', ' '), seriousness: reaction === 'sedang' ? 'tidak_serius' : 'serius', serious_criteria: reaction === 'sedang' ? '' : 'Kondisi medis penting', act: reaction === 'ekstravasasi' ? 'hentikan' : 'lainnya' }).catch(() => null);
    const last = await one(`SELECT count(*) FILTER (WHERE status IN ('planned','ordered','dispensed','postponed'))::int AS left FROM onko.session WHERE protocol_id = $1`, [s.protocol_id]);
    if (!last.left) await q(`UPDATE onko.protocol SET status = 'completed', ended_at = now(), stop_reason = 'Semua siklus selesai diberikan' WHERE id = $1 AND status = 'active'`, [s.protocol_id]);
  },
};
async function sessionCtx(pid, id) {
  const s = await one(`SELECT *, planned_date::text AS planned_date FROM onko.session WHERE id = $1 AND patient_id = $2`, [id, pid]);
  if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
  const protocol = await one(`SELECT * FROM onko.protocol WHERE id = $1`, [s.protocol_id]);
  const items = await q(`SELECT * FROM onko.protocol_item WHERE protocol_id = $1 ORDER BY seq`, [s.protocol_id]);
  return { s, protocol, items };
}

/* ================= Farmasi: Order Dispensing Sitostatika ================= */
const PT = `pt.full_name, pt.mrn, pt.gender_code, pt.birth_date`;
export async function compoundingQueue() {
  const rows = await q(`SELECT s.id, s.cycle_no, s.day_no, s.planned_date::text AS planned_date, s.status, s.bsa, s.weight, s.height, s.encounter_id, s.ordered_at, p.number AS protocol_number, p.regimen_name, p.diagnosis,
      rx.number AS rx_number, rx.status AS rx_status, cp.status AS comp_status, cp.bud, ${PT}, u.nama AS dpjp_name,
      (SELECT string_agg(d.name || ' ' || d.final_dose || ' ' || d.unit, ' · ' ORDER BY d.seq) FROM onko.session_dose d WHERE d.session_id = s.id AND d.phase = 'kemo') AS chemo
    FROM onko.session s JOIN onko.protocol p ON p.id = s.protocol_id JOIN reg.patient pt ON pt.patient_id = s.patient_id LEFT JOIN cws.prescription rx ON rx.id = s.prescription_id
    LEFT JOIN onko.compounding cp ON cp.session_id = s.id LEFT JOIN users u ON u.id = s.ordered_by
    WHERE s.status = 'ordered' OR (s.status IN ('dispensed','given') AND COALESCE(cp.handed_at, s.ordered_at) > now() - interval '3 days')
    ORDER BY s.status <> 'ordered', s.planned_date, s.ordered_at LIMIT 200`);
  const planned = await one(`SELECT count(*)::int AS n FROM onko.session WHERE status IN ('planned','postponed') AND planned_date BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date AND (now() AT TIME ZONE 'Asia/Jakarta')::date + 7`);
  return { rows, planned_7d: planned.n };
}
export async function compoundingDetail(user, sessionId) {
  const s = await one(`SELECT s.*, s.planned_date::text AS planned_date, p.number AS protocol_number, p.regimen_name, p.diagnosis, p.intent, p.interval_days, p.bsa_formula, ${PT}, rx.number AS rx_number, rx.status AS rx_status, u.nama AS dpjp_name
    FROM onko.session s JOIN onko.protocol p ON p.id = s.protocol_id JOIN reg.patient pt ON pt.patient_id = s.patient_id LEFT JOIN cws.prescription rx ON rx.id = s.prescription_id LEFT JOIN users u ON u.id = s.ordered_by WHERE s.id = $1`, [sessionId]);
  if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
  const [doses, comp] = await Promise.all([
    q(`SELECT d.*, dr.strength, dr.unit AS pack_unit FROM onko.session_dose d LEFT JOIN cws.drug dr ON dr.id = d.drug_id WHERE d.session_id = $1 ORDER BY d.seq`, [s.id]),
    one(`SELECT c.*, pb.nama AS prepared_by_name, vb.nama AS verified_by_name, hb.nama AS handed_by_name FROM onko.compounding c LEFT JOIN users pb ON pb.id = c.prepared_by LEFT JOIN users vb ON vb.id = c.verified_by
      LEFT JOIN users hb ON hb.id = c.handed_by WHERE c.session_id = $1`, [s.id]),
  ]);
  const items = comp ? await q(`SELECT * FROM onko.compounding_item WHERE compounding_id = $1 AND NOT removed ORDER BY seq`, [comp.id]) : [];
  const items0 = comp ? items : doses.filter(d => d.compound).flatMap((d, k) => [
    { kind: 'sitostatika', session_dose_id: d.id, drug_id: d.drug_id, name: d.name, dose: `${Number(d.final_dose)} ${d.unit}`, method: [d.route, d.duration].filter(Boolean).join(' '), volume_ml: null, seq: k * 2 },
  ]);
  await audit(user.id, 'ONKO_COMPOUNDING_VIEW', { patientId: s.patient_id, encounterId: s.encounter_id, resource: 'compounding' });
  // Lembar kerja SIM-Farmasi: hitung-ulang BSA/dosis independen + usulan BUD (lib/inv-bud.js). Gagal tidak boleh menghalangi pembukaan order dispensing.
  let worksheet = null;
  try {
    const [{ buildWorksheet, budCalc }, inv] = await Promise.all([import('./inv-bud'), import('./inv').catch(() => null)]);
    const icfg = inv?.getSettings ? await inv.getSettings().catch(() => ({})) : {};
    const comps = items0.filter(i => i.kind === 'sitostatika').map(i => ({ name: i.name, kind: i.kind }));
    const facility = icfg.bud_facility === 'cat2' ? 'cat2' : 'cat1';
    worksheet = { ...buildWorksheet({ s, doses, cfg: await settings() }), facility, bud: { RT: budCalc({ components: comps, storage: 'RT', facility }), FRIDGE: budCalc({ components: comps, storage: 'FRIDGE', facility }) } };
  } catch (e) { console.error('[onko] lembar kerja BSA/BUD gagal dibuat:', e?.message); worksheet = null; }
  return { session: s, doses, compounding: comp, items: items0, role: roleOf(user), labels: { kind: KIND, storage: STORAGE }, worksheet };
}
async function compCtx(sessionId) {
  const s = await one(`SELECT s.*, rx.status AS rx_status, rx.number AS rx_number FROM onko.session s LEFT JOIN cws.prescription rx ON rx.id = s.prescription_id WHERE s.id = $1`, [sessionId]);
  if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
  const c = await one(`SELECT * FROM onko.compounding WHERE session_id = $1`, [sessionId]);
  return { s, c };
}
export async function pharmacyChemoAction(user, b = {}) {
  const a = String(b.action || ''), cfg = await settings();
  if (a.startsWith('regimen.') || a === 'settings.save') return regimenAction(user, a, b, cfg);
  const { s, c } = await compCtx(b.session_id);
  const qs = [];
  let out = { ok: true };
  if (a === 'compounding.save') {
    need(user, ['pharmacist', 'ttk'], 'Order dispensing sitostatika');
    if (s.status !== 'ordered') throw new WlError('Sesi tidak dalam antrean racik.', 409);
    if (c && c.status !== 'draft') throw new WlError('Racikan sudah diproses — kembalikan ke draf untuk mengubah.', 409);
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, 30).map((i, k) => {
      const kind = pick(i.kind, Object.keys(KIND)); if (!kind) throw new WlError(`Baris ${k + 1}: pilih tipe (pelarut / obat sitostatika / cairan infus).`, 400);
      const name = txt(i.name, 200); if (!name) throw new WlError(`Baris ${k + 1}: nama wajib diisi.`, 400);
      const vol = i.volume_ml === '' || i.volume_ml == null ? null : num(i.volume_ml);
      if (vol != null && !(vol > 0 && vol <= 5000)) throw new WlError(`${name}: volume 0–5000 mL.`, 400);
      return { kind, name, session_dose_id: i.session_dose_id || null, drug_id: i.drug_id || null, dose: txt(i.dose, 60), method: txt(i.method, 80), volume_ml: vol, batch: txt(i.batch, 40), seq: k };
    });
    const bud = b.bud && !Number.isNaN(Date.parse(b.bud)) ? new Date(b.bud) : null;
    const id = c?.id || randomUUID();
    if (!c) qs.push([`INSERT INTO onko.compounding (id, session_id, prescription_id, created_by) VALUES ($1,$2,$3,$4)`, [id, s.id, s.prescription_id, user.id]]);
    qs.push([`UPDATE onko.compounding SET bud = $2, storage = $3, light_protect = $4, final_volume = $5, note = $6, updated_at = now() WHERE id = $1`,
      [id, bud, pick(b.storage, Object.keys(STORAGE), ''), !!b.light_protect, num(b.final_volume) > 0 ? num(b.final_volume) : null, txt(b.note, 1000)]]);
    qs.push([`UPDATE onko.compounding_item SET removed = true WHERE compounding_id = $1`, [id]]);
    items.forEach(i => qs.push([`INSERT INTO onko.compounding_item (compounding_id, seq, kind, session_dose_id, drug_id, name, dose, method, volume_ml, batch) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [id, i.seq, i.kind, i.session_dose_id, i.drug_id, i.name, i.dose, i.method, i.volume_ml, i.batch]]));
    out = { id };
  } else if (a === 'compounding.prepare') {
    need(user, ['pharmacist', 'ttk'], 'Peracikan sitostatika');
    if (!c || c.status !== 'draft') throw new WlError('Simpan order dispensing (draf) lebih dulu.', 409);
    if (s.rx_status !== 'verified') throw new WlError('Resep kemoterapi belum diverifikasi (telaah) apoteker di tab Telaah & Penyerahan.', 409, { code: 'ONKO-TELAAH' });
    const items = await q(`SELECT * FROM onko.compounding_item WHERE compounding_id = $1 AND NOT removed`, [c.id]);
    if (!items.some(i => i.kind === 'sitostatika')) throw new WlError('Minimal satu baris obat sitostatika.', 400);
    if (items.some(i => i.kind !== 'sitostatika' && !(Number(i.volume_ml) > 0))) throw new WlError('Isi volume (mL) untuk setiap pelarut/cairan infus.', 400);
    if (!c.bud) throw new WlError('Isi BUD (beyond use date) racikan.', 400, { field: 'bud' });
    if (new Date(c.bud) <= new Date()) throw new WlError('BUD sudah lewat.', 400, { field: 'bud' });
    if (new Date(c.bud) > new Date(Date.now() + 14 * 864e5)) throw new WlError('BUD maksimal 14 hari — periksa stabilitas.', 400, { field: 'bud' });
    if (!c.storage) throw new WlError('Pilih suhu penyimpanan.', 400, { field: 'storage' });
    qs.push([`UPDATE onko.compounding SET status = 'prepared', prepared_by = $2, prepared_at = now(), updated_at = now() WHERE id = $1 AND status = 'draft'`, [c.id, user.id]]);
  } else if (a === 'compounding.verify') {
    need(user, ['pharmacist'], 'Verifikasi racikan sitostatika');
    if (!c || c.status !== 'prepared') throw new WlError('Racikan belum selesai disiapkan.', 409);
    if (cfg.distinct_compounder && c.prepared_by === user.id) throw new WlError('Verifikasi independen harus oleh apoteker yang berbeda dari peracik.', 403, { code: 'ONKO-DISTINCT' });
    const ck = b.checks || {};
    const miss = [['identitas', 'identitas pasien & label'], ['dosis', 'perhitungan BSA & dosis'], ['pelarut', 'jenis & volume pelarut'], ['fisik', 'fisik larutan (jernih, tanpa partikel, kemasan utuh)'], ['bud', 'BUD & suhu simpan']].filter(([k]) => !ck[k]);
    if (miss.length) throw new WlError(`Lengkapi verifikasi: ${miss.map(m => m[1]).join(', ')}.`, 400);
    qs.push([`UPDATE onko.compounding SET status = 'verified', verified_by = $2, verified_at = now(), verify_checks = $3, updated_at = now() WHERE id = $1 AND status = 'prepared'`, [c.id, user.id, JSON.stringify(ck)]]);
  } else if (a === 'compounding.reopen') {
    need(user, ['pharmacist'], 'Pengembalian racikan ke draf');
    if (!c || !['prepared', 'verified'].includes(c.status)) throw new WlError('Racikan tidak dapat dikembalikan.', 409);
    if (txt(b.reason).length < 5) throw new WlError('Tuliskan alasan (mis. racik ulang).', 400);
    qs.push([`UPDATE onko.compounding SET status = 'draft', prepared_by = NULL, prepared_at = NULL, verified_by = NULL, verified_at = NULL, note = trim(note || ' [Dikembalikan: ' || $2 || ']'), updated_at = now() WHERE id = $1`, [c.id, txt(b.reason, 200)]]);
  } else if (a === 'compounding.handover') {
    need(user, ['pharmacist', 'ttk'], 'Serah-terima sitostatika');
    if (!c || c.status !== 'verified') throw new WlError('Racikan harus diverifikasi apoteker sebelum diserahkan.', 409);
    if (c.bud && new Date(c.bud) <= new Date()) throw new WlError('BUD racikan sudah lewat — racik ulang.', 409);
    // Penyerahan = dispensing resep existing (ledger IMMS + serah-terima ke perawat ruangan/ODC)
    await rxAction(user, s.prescription_id, { action: 'dispense', checks: { id: true, pio: true }, note: `Serah terima sitostatika ke perawat${txt(b.handed_to) ? ` (${txt(b.handed_to, 120)})` : ''}` }, { chemo: true });
    await tx([[`UPDATE onko.compounding SET status = 'handed', handed_by = $2, handed_at = now(), handed_to = $3, updated_at = now() WHERE id = $1 AND status = 'verified'`, [c.id, user.id, txt(b.handed_to, 160)]],
      [`UPDATE onko.session SET status = 'dispensed' WHERE id = $1 AND status = 'ordered'`, [s.id]],
      ev(user.id, s.encounter_id, s.patient_id, 'chemo_session', s.id, 'HANDOVER', { to: txt(b.handed_to, 120) || null })]);
    await audit(user.id, 'ONKO_COMPOUNDING_HANDOVER', { patientId: s.patient_id, encounterId: s.encounter_id, resource: 'compounding' });
    return { ok: true };
  } else throw new WlError('Aksi tidak dikenal.');
  qs.push(ev(user.id, s.encounter_id, s.patient_id, 'compounding', c?.id || out.id || s.id, a.split('.')[1].toUpperCase(), null));
  await tx(qs);
  await audit(user.id, `ONKO_${a.toUpperCase().replace(/\./g, '_')}`, { patientId: s.patient_id, encounterId: s.encounter_id, resource: 'compounding' });
  return out;
}

/* ---------- master regimen (KFT/Tim Onkologi) & aturan ---------- */
export async function regimenList() {
  const [regimens, drugs, cfg] = await Promise.all([
    q(`SELECT r.*, a.nama AS approved_by_name, (SELECT count(*)::int FROM onko.protocol p WHERE p.regimen_id = r.id) AS used,
        COALESCE((SELECT json_agg(i ORDER BY i.seq) FROM onko.regimen_item i WHERE i.regimen_id = r.id), '[]') AS items
      FROM onko.regimen r LEFT JOIN users a ON a.id = r.approved_by ORDER BY r.status = 'retired', r.name`),
    q(`SELECT id, code, name, strength, unit, route, high_alert, atc_code FROM cws.drug WHERE is_active ORDER BY (atc_code LIKE 'L01%') DESC, name`),
    settings(),
  ]);
  return { regimens, drugs, settings: cfg, labels: { basis: BASIS, phase: PHASE } };
}
async function regimenAction(user, a, b, cfg) {
  need(user, ['pharmacist'], 'Pengelolaan regimen & aturan kemoterapi');
  if (a === 'settings.save') {
    const c = b.config || {};
    const n = (v, lo, hi, d) => { const x = num(v); return Number.isFinite(x) && x >= lo && x <= hi ? x : d; };
    const next = { ...cfg, bsa_formula: pick(c.bsa_formula, ['mosteller', 'dubois'], cfg.bsa_formula), bsa_cap: c.bsa_cap === '' || c.bsa_cap == null ? null : n(c.bsa_cap, 1, 3, cfg.bsa_cap),
      dose_tolerance_pct: n(c.dose_tolerance_pct, 1, 20, cfg.dose_tolerance_pct), weight_change_pct: n(c.weight_change_pct, 2, 30, cfg.weight_change_pct), lab_max_age_h: n(c.lab_max_age_h, 12, 336, cfg.lab_max_age_h),
      crcl_cap: n(c.crcl_cap, 60, 200, cfg.crcl_cap), order_ahead_days: n(c.order_ahead_days, 0, 14, cfg.order_ahead_days), require_consent: c.require_consent !== false, distinct_compounder: c.distinct_compounder !== false,
      lab: { anc_min: n(c.lab?.anc_min, 0.5, 3, cfg.lab.anc_min), wbc_min: n(c.lab?.wbc_min, 1, 6, cfg.lab.wbc_min), plt_min: n(c.lab?.plt_min, 20, 200, cfg.lab.plt_min),
        hb_min: n(c.lab?.hb_min, 5, 12, cfg.lab.hb_min), crea_max: n(c.lab?.crea_max, 0.8, 5, cfg.lab.crea_max), sgpt_max: n(c.lab?.sgpt_max, 40, 500, cfg.lab.sgpt_max) } };
    await q(`UPDATE onko.setting SET config = $1, updated_by = $2, updated_at = now() WHERE id = 1`, [JSON.stringify(next), user.id]);
    await audit(user.id, 'ONKO_SETTINGS', { resource: 'onko.setting' });
    return { settings: next };
  }
  if (a === 'regimen.save') {
    const code = txt(b.code, 40).toUpperCase().replace(/[^A-Z0-9-]/g, ''), name = txt(b.name, 160);
    if (code.length < 2 || name.length < 2) throw new WlError('Kode & nama regimen wajib diisi.', 400);
    const items = cleanItems(b.items);
    const cd = Math.round(num(b.cycle_days)), dc = Math.round(num(b.default_cycles));
    if (!(cd >= 1 && cd <= 120) || !(dc >= 1 && dc <= 60)) throw new WlError('Panjang siklus 1–120 hari dan jumlah siklus 1–60.', 400);
    if (Math.max(...items.flatMap(i => i.days)) > cd) throw new WlError('Hari pemberian melebihi panjang siklus.', 400);
    const id = b.id || randomUUID();
    const qs = [];
    if (b.id) {
      const r = await one(`SELECT id, status FROM onko.regimen WHERE id = $1`, [b.id]);
      if (!r) throw new WlError('Regimen tidak ditemukan.', 404);
      // perubahan regimen yang sudah disetujui mengembalikannya ke draft (wajib persetujuan ulang)
      qs.push([`UPDATE onko.regimen SET code = $2, name = $3, indication = $4, cycle_days = $5, default_cycles = $6, emetogenic = $7, note = $8, status = 'draft', approved_by = NULL, approved_at = NULL, updated_at = now() WHERE id = $1`,
        [id, code, name, txt(b.indication, 300), cd, dc, pick(b.emetogenic, ['tinggi', 'sedang', 'rendah', 'minimal'], 'sedang'), txt(b.note, 2000)]]);
      qs.push([`DELETE FROM onko.regimen_item WHERE regimen_id = $1`, [id]]);
    } else {
      const dup = await one(`SELECT 1 FROM onko.regimen WHERE code = $1`, [code]);
      if (dup) throw new WlError('Kode regimen sudah dipakai.', 409, { field: 'code' });
      qs.push([`INSERT INTO onko.regimen (id, code, name, indication, cycle_days, default_cycles, emetogenic, note, source, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'Disusun RS',$9)`,
        [id, code, name, txt(b.indication, 300), cd, dc, pick(b.emetogenic, ['tinggi', 'sedang', 'rendah', 'minimal'], 'sedang'), txt(b.note, 2000), user.id]]);
    }
    items.forEach((i, k) => qs.push([`INSERT INTO onko.regimen_item (regimen_id, seq, phase, drug_id, name, basis, dose, unit, route, days, duration, timing, diluent, max_dose, cum_limit, compound, note)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, [id, k, i.phase, i.drug_id, i.name, i.basis, i.dose, i.unit, i.route, daysText(i.days), i.duration, i.timing, i.diluent, i.max_dose, i.cum_limit, i.compound, i.note]]));
    await tx(qs);
    await audit(user.id, 'ONKO_REGIMEN_SAVE', { resource: 'onko.regimen' });
    return { id };
  }
  const r = await one(`SELECT * FROM onko.regimen WHERE id = $1`, [b.id]);
  if (!r) throw new WlError('Regimen tidak ditemukan.', 404);
  if (a === 'regimen.approve') {
    const ref = txt(b.approval_ref, 120);
    if (ref.length < 3) throw new WlError('Isi rujukan persetujuan (mis. nomor SK/berita acara KFT).', 400, { field: 'approval_ref' });
    await q(`UPDATE onko.regimen SET status = 'approved', approved_by = $2, approved_at = now(), approval_ref = $3, updated_at = now() WHERE id = $1`, [r.id, user.id, ref]);
  } else if (a === 'regimen.retire') await q(`UPDATE onko.regimen SET status = 'retired', updated_at = now() WHERE id = $1`, [r.id]);
  else if (a === 'regimen.restore') await q(`UPDATE onko.regimen SET status = 'draft', updated_at = now() WHERE id = $1 AND status = 'retired'`, [r.id]);
  else throw new WlError('Aksi tidak dikenal.');
  await audit(user.id, `ONKO_${a.toUpperCase().replace(/\./g, '_')}`, { resource: 'onko.regimen' });
  return { ok: true };
}
