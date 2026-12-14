import 'server-only';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { addVital, writable, DISPO } from './cws';
import { suggest, nextDue, verifyState, ageMonths, ageDays, ESI_LABEL, KIND_LABEL } from './triage';

/* Triase & Retriage IGD (v0.86.0) — layanan server. Mesin saran level ada di lib/triage.js (murni). */

export function professionOf(user) {
  const k = user.group_kode || '';
  if (/^DOKTER|^PPDS/.test(k)) return 'dokter';
  if (/^PERAWAT/.test(k)) return 'perawat';
  if (k === 'BIDAN') return 'bidan';
  return 'lain';
}
const canTriage = user => ['dokter', 'perawat', 'bidan'].includes(professionOf(user)) || !!user.group_is_system;
const txt = (v, n) => String(v ?? '').trim().slice(0, n);
const num = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));

async function activeRule() {
  const r = await one(`SELECT id, version, version_label, config, source, approval_ref FROM triage.rule_set WHERE status = 'ACTIVE' ORDER BY version DESC LIMIT 1`);
  if (!r) throw new WlError('Aturan triase belum tersedia. Hubungi admin aplikasi.', 503, { code: 'TRIAGE-RULE' });
  return r;
}
const historyOf = encounterId => q(`SELECT a.id, a.seq, a.kind, a.level_suggested, a.level, a.override_reason, a.area, a.profession, a.chief_complaint, a.change_note,
    a.answers, a.result, a.vital_sign_id, a.assessed_at, a.next_due_at, a.created_at, u.nama AS created_by_name, rs.version_label AS rule_version
  FROM triage.assessment a LEFT JOIN users u ON u.id = a.created_by LEFT JOIN triage.rule_set rs ON rs.id = a.rule_set_id
  WHERE a.encounter_id = $1 ORDER BY a.seq`, [encounterId]);

/* Episode sudah selesai di IGD: retriage berhenti */
async function closedState(encounterId) {
  const [e, d, inpatient] = await Promise.all([
    one(`SELECT status FROM reg.encounter WHERE encounter_id = $1`, [encounterId]),
    one(`SELECT disposition FROM cws.discharge WHERE encounter_id = $1 AND revoked_at IS NULL`, [encounterId]),
    one(`SELECT 1 AS x FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      WHERE a.encounter_id = $1 AND a.status = 'active' AND w.care_type <> 'igd' LIMIT 1`, [encounterId]).catch(() => null),
  ]);
  if (['finished', 'cancelled'].includes(e?.status)) return 'Kunjungan IGD sudah selesai';
  if (d && DISPO[d.disposition]?.closes) return `Status pasien: ${DISPO[d.disposition].label}`; // MRS sebelum dapat bed: tetap di IGD, retriage berlanjut
  if (inpatient) return 'Pasien sudah dirawat inap';
  return null;
}

export async function getTriage(user, encounterId) {
  const { e } = await authorizeEncounter(user, encounterId);
  if (e.encounter_class !== 'EMER') throw new WlError('Triase hanya untuk kunjungan IGD.', 409, { code: 'TRIAGE-NOT-IGD' });
  const [rule, history, p, enc, closed] = await Promise.all([
    activeRule(), historyOf(encounterId),
    one(`SELECT birth_date::text AS birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [e.patient_id]),
    one(`SELECT triage_level, triage_at FROM reg.encounter WHERE encounter_id = $1`, [encounterId]),
    closedState(encounterId),
  ]);
  const cur = history[history.length - 1] || null;
  const due = cur && !closed ? cur.next_due_at : null;
  const prof = professionOf(user);
  return {
    rule: { id: rule.id, version_label: rule.version_label, config: rule.config, source: rule.source, approved: !!rule.approval_ref },
    history, current: cur, verify: verifyState(history), due_at: due, closed,
    provisional_level: !cur ? enc?.triage_level || null : null, // level dari pendaftaran sebelum ada pengkajian triase
    months: ageMonths(p?.birth_date), days: ageDays(p?.birth_date), profession: prof,
    can: { write: canTriage(user) && !closed, verify: prof === 'dokter' && !!cur && !closed },
  };
}

export async function saveTriage(user, encounterId, b = {}) {
  if (!canTriage(user)) throw new WlError('Triase dilakukan oleh dokter, perawat, atau bidan.', 403, { code: 'TRIAGE-PROF' });
  const { e } = await writable(user, encounterId);
  if (e.encounter_class !== 'EMER') throw new WlError('Triase hanya untuk kunjungan IGD.', 409, { code: 'TRIAGE-NOT-IGD' });
  const closed = await closedState(encounterId);
  if (closed) throw new WlError(`${closed}; triase tidak lagi diperlukan.`, 409, { code: 'TRIAGE-CLOSED' });
  const [rule, history, p] = await Promise.all([activeRule(), historyOf(encounterId),
    one(`SELECT birth_date::text AS birth_date FROM reg.patient WHERE patient_id = $1`, [e.patient_id])]);
  const cfg = rule.config;
  const prof = professionOf(user);
  const prev = history[history.length - 1] || null;
  const verifyOnly = b.verify === true;
  if (verifyOnly && prof !== 'dokter') throw new WlError('Verifikasi triase hanya oleh dokter.', 403, { code: 'TRIAGE-VERIFY' });
  if (verifyOnly && !prev) throw new WlError('Belum ada triase untuk diverifikasi.', 409);
  const kind = verifyOnly ? 'verify' : prev ? 'retriage' : 'initial';

  const level = Number(b.level);
  if (![1, 2, 3, 4, 5].includes(level)) throw new WlError('Pilih level triase ESI 1–5.', 400, { field: 'level' });
  const codes = (list, v) => (Array.isArray(v) ? [...new Set(v.map(String))].filter(c => (cfg[list] || []).some(x => x[0] === c)) : []);
  const avpu = ['A', 'C', 'V', 'P', 'U'].includes(b.avpu) ? b.avpu : null;
  const pain = num(b.pain);
  if (pain != null && (pain < 0 || pain > 10)) throw new WlError('Skala nyeri 0–10.', 400, { field: 'pain' });
  const gcs = num(b.gcs);
  if (gcs != null && (gcs < 3 || gcs > 15)) throw new WlError('GCS 3–15.', 400, { field: 'gcs' });
  const vit = {};
  for (const k of ['sbp', 'dbp', 'hr', 'rr', 'temp', 'spo2']) vit[k] = num(b.vitals?.[k]);
  const answers = verifyOnly ? (prev.answers || {}) : {
    a: codes('step_a', b.a), b: codes('step_b', b.b), avpu, pain, gcs, vitals: vit,
    resources: Array.isArray(b.resources) ? codes('resources', b.resources) : null,
  };
  const months = ageMonths(p?.birth_date);
  const result = verifyOnly ? (prev.result || {}) : suggest(cfg, answers, { months, days: ageDays(p?.birth_date) });
  const suggested = verifyOnly ? prev.level_suggested : result.level;
  // Override: level akhir berbeda dari rekomendasi sistem (atau dari level berjalan saat verifikasi) wajib kode alasan + justifikasi klinis
  const ref = verifyOnly ? prev.level : suggested;
  let reason = '';
  if (ref && level !== ref) {
    const code = txt(b.override_code, 120), note = txt(b.override_note, 280), min = Number(cfg.override_min_chars || 15);
    if (!(cfg.override_reasons || []).includes(code)) throw new WlError(`Level ESI ${level} berbeda dari ${verifyOnly ? 'level saat ini' : 'rekomendasi sistem'} (ESI ${ref}). Pilih kode alasan override.`, 400, { field: 'override_code', code: 'TRIAGE-OVERRIDE' });
    if (note.length < min) throw new WlError(`Justifikasi klinis override minimal ${min} karakter.`, 400, { field: 'override_note', code: 'TRIAGE-OVERRIDE' });
    reason = `${code}: ${note}`.slice(0, 300);
  }
  const area = (cfg.areas || []).some(a => a[0] === b.area) ? b.area : prev?.area || null;
  const complaint = txt(b.chief_complaint, 300) || prev?.chief_complaint || '';
  if (kind === 'initial' && !complaint) throw new WlError('Isi keluhan utama.', 400, { field: 'chief_complaint' });
  const changeNote = txt(b.change_note, 500);
  if (kind === 'retriage' && !changeNote && !Object.values(vit).some(v => v != null)) throw new WlError('Isi TTV terbaru atau catatan perubahan kondisi untuk retriage.', 400, { field: 'change_note' });

  // TTV triase disimpan ke repositori TTV/EWS yang sama (skor EWS & alert ikut berjalan)
  let vitalId = null, ews = null;
  if (!verifyOnly && ['sbp', 'hr', 'rr', 'temp', 'spo2'].some(k => vit[k] != null)) {
    const r = await addVital(user, encounterId, { ...vit, consciousness: avpu || '', pain: pain ?? '', note: kind === 'initial' ? 'TTV triase IGD' : 'TTV retriage IGD' });
    vitalId = r.id; ews = r.ews ? { score: r.ews.score, level: r.ews.level, status: r.ews.status } : null;
  }
  const now = new Date();
  // Verifikasi tanpa pengkajian baru tidak menggeser jadwal retriage (kecuali level diubah)
  const due = verifyOnly && level === prev.level ? prev.next_due_at : nextDue(cfg, level, now);
  const row = await one(`INSERT INTO triage.assessment (encounter_id, patient_id, seq, kind, level_suggested, level, override_reason, area, profession, chief_complaint, change_note,
      answers, result, vital_sign_id, rule_set_id, assessed_at, next_due_at, created_by)
    SELECT $1,$2, COALESCE(max(seq), 0) + 1, $3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17 FROM triage.assessment WHERE encounter_id = $1
    RETURNING id, seq`,
    [encounterId, e.patient_id, kind, suggested ?? null, level, reason || null, area, prof, complaint || null, changeNote || null,
      JSON.stringify(answers), JSON.stringify({ ...result, ...(ews ? { ews } : {}) }), vitalId, rule.id, now.toISOString(), due, user.id]);
  const up = prev && level < prev.level; // level naik (angka ESI turun) = kondisi memburuk
  const qs = [
    [`UPDATE reg.encounter SET triage_level = $2, triage_at = now(), triage_by = $3 WHERE encounter_id = $1`, [encounterId, level, user.id]],
    [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'triage',$4,$5,$6)`,
      [user.id, encounterId, e.patient_id, row.id, kind.toUpperCase(), JSON.stringify({ from: prev?.level ?? null, to: level, suggested, seq: row.seq })]],
  ];
  // Level memburuk saat retriage → notifikasi DPJP & dokter dalam tim asuhan aktif
  if (up) qs.push([`INSERT INTO notifications (user_id, level, title, message)
      SELECT DISTINCT t.user_id, 'warn', $2, $3 FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id JOIN user_groups g ON g.id = u.group_id
      WHERE t.encounter_id = $1 AND t.valid_to IS NULL AND t.user_id <> $4 AND (g.kode LIKE 'DOKTER%' OR g.kode = 'PPDS')`,
    [encounterId, `Triase naik ke ESI ${level}`, `Retriage IGD: ESI ${prev.level} → ESI ${level} (${ESI_LABEL[level]}). Segera evaluasi pasien.`, user.id]]);
  await tx(qs);
  return { ok: true, id: row.id, seq: row.seq, kind, kind_label: KIND_LABEL[kind], level, suggested, next_due_at: due, ews, escalated: !!up };
}
