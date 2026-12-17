import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, encounterDetail, audit, dpjpForClosing } from './worklist';
import { VITAL_LIMITS } from './ews';
import { scoreObservation, alertFromObservation, maternalSafety, master as ewsMaster, settings as ewsSettings } from './uvs';
import { DISPOSITIONS } from '../scripts/cws-schema.mjs';
import { DEPTS } from './pm';
import { FORM, evaluate, sanitize, ALLERGY_CAT, SEVERITY } from './assessment-forms';
import { enrichNursing, ppaKind } from './cws-soap';
import { enforceForOrder } from './dcms';
import { checkPrescription } from './ddd';
import { PROFESSIONS } from './mdi';
import { dispenseQueries, rejectQueries } from './imms';
import { deathInput, markDeceasedQ, unmarkDeceasedQ } from './deceased';
import { pickRef, qualFlag, parseRanges } from './lab-ref';
import { referralInput } from './referral';
import { dxEdits } from './icd-edit';
import { drugAllergy } from './rx-review';
import { cancelForOrderQ, forEncounter as risForEncounter } from './ris';
import { ormsLink, ormsLinkQ } from './orms-kit';
import { normalizeRacik, RACIK_FORMS, RACIK_SPOON_ML, templateType, cleanPrep } from './rx-racik';
import { RX_PACKAGES, RX_REFS, RX_PHASE, RX_PKG_VERSION } from './rx-packages';
import { blockedItems } from './signa-id';
import { dispenseStockQueries, etiketBatches } from './inv';

/* Unified Clinical Workspace (Blueprint UCW v1.2) — layanan klinis per episode.
   Semua akses melewati authorizeEncounter (unit ∪ care team ∪ Break Glass) dan dicatat di cws.event_log.
   Order & hasil hidup terpisah dari status encounter; dokumen final dikoreksi lewat versi baru (addendum). */

export const MENU = {
  cppt: 'svc.rekam_medis.worklist.cppt', order: 'svc.rekam_medis.worklist.order', discharge: 'svc.rekam_medis.worklist.discharge',
  worklist: 'svc.rekam_medis.worklist', breakglass: 'svc.rekam_medis.worklist.breakglass',
  farmasi: 'svc.resep', cp: 'svc.clinical_pathway',
  formulary: 'master.pharmacy.obat', catalog: 'master.services.penunjang',
};
export const CATEGORY = {
  LAB_PK: 'Laboratorium Patologi Klinik', LAB_PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', RAD: 'Radiologi',
  ECHO: 'Ekokardiografi', EKG: 'EKG', ENDO: 'Endoskopi', HD: 'Hemodialisis', LAIN: 'Penunjang Lain',
};
/* Penunjang Medis: satu worklist per instalasi (menu svc.penunjang_medis.*). Urutan = urutan kartu di EHR (mengikuti RME RTN). */
export { DEPTS };
export const DEPT = Object.fromEntries(DEPTS.map(d => [d[0], d[3]]));
export const DEPT_MENU = Object.fromEntries(DEPTS.map(d => [d[0], `svc.penunjang_medis.${d[4]}`]));
export const DEPT_LABEL = Object.fromEntries(DEPTS.map(d => [d[0], d[2]]));
Object.assign(MENU, Object.fromEntries(DEPTS.map(d => [`pm_${d[4]}`, DEPT_MENU[d[0]]])));
export const PM_MENUS = Object.values(DEPT_MENU);
/* SATUSEHAT ServiceRequest.category (SNOMED CT) */
const SR_CATEGORY = { RAD: ['363679005', 'Imaging'], EKG: ['103693007', 'Diagnostic procedure'], ECHO: ['103693007', 'Diagnostic procedure'], ENDO: ['103693007', 'Diagnostic procedure'],
  HD: ['387713003', 'Surgical procedure'], LAIN: ['103693007', 'Diagnostic procedure'] };
const srCategory = c => SR_CATEGORY[c] || ['108252007', 'Laboratory procedure'];
export const deptOf = cat => Object.keys(DEPT).find(d => DEPT[d].includes(cat));
export const DISPO = Object.fromEntries(DISPOSITIONS.map(([code, label, desc, hl7, bpjs, closes]) => [code, { code, label, desc, hl7, bpjs, closes }]));
const BPJS_CARA_PULANG = { 1: 'Atas persetujuan dokter', 2: 'Dirujuk', 3: 'Atas permintaan sendiri', 4: 'Meninggal', 5: 'Lain-lain' };
const WL_DISPO = { sembuh: 'discharge', kontrol: 'discharge', krs_dokter: 'discharge', rujuk_balik: 'discharge', dirujuk: 'refer', pindah_rs: 'refer', aps: 'aps', melarikan_diri: 'aps', meninggal: 'deceased', mrs: 'admit' };

const txt = (v, n = 4000) => String(v ?? '').trim().slice(0, n);
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
/* Antrean SATUSEHAT (outbox): payload FHIR disimpan untuk dikirim worker integrasi — tidak dikirim dari sini */
const outbox = (resourceType, localType, localId, payload, op = 'POST') =>
  [`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
    VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (idempotency_key) DO NOTHING`,
    [resourceType, localType, localId, op, resourceType, `${localType}:${localId}:${op}:${Date.now()}`, JSON.stringify(payload)]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
const isDoctor = user => /^DOKTER|^PPDS/.test(user.group_kode || '');

/* v0.84.0: dokumentasi/order pertama oleh dokter → status worklist otomatis "Sedang Diperiksa" (RJ) / "Dilayani" (IGD).
   Tidak menggagalkan aksi utama bila gagal. */
export async function markInService(user, encounterId) {
  if (!isDoctor(user)) return;
  try {
    const st = await one(`SELECT e.encounter_class, e.status, s.service_status, e.patient_id FROM reg.encounter e LEFT JOIN wl.encounter_state s ON s.encounter_id = e.encounter_id WHERE e.encounter_id = $1`, [encounterId]);
    if (!st || !['EMER', 'AMB'].includes(st.encounter_class) || ['finished', 'cancelled'].includes(st.status)) return;
    if (st.service_status && !['waiting', 'called'].includes(st.service_status)) return;
    const svc = st.encounter_class === 'EMER' ? 'in_service' : 'examining';
    await tx([[`INSERT INTO wl.encounter_state (encounter_id, service_status, version, updated_by) VALUES ($1,$2,1,$3)
        ON CONFLICT (encounter_id) DO UPDATE SET service_status = EXCLUDED.service_status, version = wl.encounter_state.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by
        WHERE wl.encounter_state.service_status IS NULL OR wl.encounter_state.service_status IN ('waiting','called')`, [encounterId, svc, user.id]],
      [`UPDATE reg.encounter SET status = 'in-progress', period_start = COALESCE(period_start, now()) WHERE encounter_id = $1 AND status IN ('planned','arrived')`, [encounterId]],
      [`UPDATE reg.queue_ticket SET status = 'serving' WHERE encounter_id = $1 AND status IN ('waiting','called')`, [encounterId]],
      ev(user.id, encounterId, st.patient_id, 'encounter', encounterId, 'AUTO_IN_SERVICE', { status: svc })]);
  } catch (e) { console.error('markInService', e.message); }
}

/* Konteks episode yang boleh diubah: menolak episode batal & yang sudah diputuskan pulang (kecuali opsi allowClosed) */
export async function writable(user, encounterId, { allowClosed = false } = {}) {
  const auth = await authorizeEncounter(user, encounterId);
  if (auth.e.status === 'cancelled') throw new WlError('Episode dibatalkan; dokumentasi baru tidak dapat ditambahkan.', 409);
  if (!allowClosed) {
    const d = await one(`SELECT disposition FROM cws.discharge WHERE encounter_id = $1 AND revoked_at IS NULL`, [encounterId]);
    if (d && DISPO[d.disposition]?.closes) throw new WlError(`Status pasien sudah "${DISPO[d.disposition].label}". Batalkan status pasien lebih dulu untuk menambah order/dokumentasi.`, 409, { code: 'CWS-CLOSED' });
  }
  return auth;
}

/* ================= Ringkasan EHR satu episode ================= */
export async function workspace(user, encounterId, { prefetch = false } = {}) {
  const d = await encounterDetail(user, encounterId, { prefetch }); // otorisasi + audit VIEW
  const pid = d.patient.patient_id;
  const [vitals, notes, dx, rx, orders, discharge, pathways, events, crit, assessments, allergies, attachments, nursing] = await Promise.all([
    q(`SELECT v.*, u.nama AS recorded_by_name FROM cws.vital_sign v LEFT JOIN users u ON u.id = v.recorded_by WHERE v.encounter_id = $1 AND v.status = 'final' ORDER BY measured_at DESC LIMIT 60`, [encounterId]),
    q(`SELECT n.*, u.nama AS author_name, g.kode AS author_group, g.nama AS author_group_name, vb.nama AS verified_by_name, vg.kode AS verified_by_group, vg.nama AS verified_by_group_name
       FROM cws.clinical_note n LEFT JOIN users u ON u.id = n.author_id LEFT JOIN user_groups g ON g.id = u.group_id
       LEFT JOIN users vb ON vb.id = n.dpjp_verified_by LEFT JOIN user_groups vg ON vg.id = vb.group_id WHERE n.encounter_id = $1 AND (n.status <> 'draft' OR n.author_id = $2) ORDER BY n.created_at DESC`, [encounterId, user.id]),
    q(`SELECT d.*, u.nama AS recorded_by_name FROM cws.diagnosis d LEFT JOIN users u ON u.id = d.recorded_by WHERE d.encounter_id = $1 AND d.status = 'active' ORDER BY d.rank = 'primary' DESC, d.created_at`, [encounterId]),
    q(`SELECT p.*, u.nama AS prescriber_name, vb.nama AS verified_by_name, ${RX_IV}, ${RX_OP},
         COALESCE((SELECT json_agg(i ORDER BY i.seq) FROM (SELECT pi.*, dr.high_alert, dr.narcotic FROM cws.prescription_item pi LEFT JOIN cws.drug dr ON dr.id = pi.drug_id WHERE pi.prescription_id = p.id) i), '[]') AS items
       FROM cws.prescription p LEFT JOIN users u ON u.id = p.prescriber_id LEFT JOIN users vb ON vb.id = p.verified_by WHERE p.encounter_id = $1 ORDER BY p.created_at DESC`, [encounterId]),
    orderRows(`o.encounter_id = $1`, [encounterId]),
    one(`SELECT c.*, u.nama AS decided_by_name FROM cws.discharge c LEFT JOIN users u ON u.id = c.decided_by WHERE c.encounter_id = $1`, [encounterId]),
    q(`SELECT ep.*, p.code, p.name, p.target_los, p.version,
         (SELECT count(*)::int FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id WHERE t.encounter_pathway_id = ep.id AND t.status = 'pending' AND a.kind <> 'optional' AND t.due_at < now()) AS overdue,
         COALESCE((SELECT json_agg(json_build_object('id', a.id, 'day_no', a.day_no, 'profession', a.profession, 'category', a.category, 'activity', a.activity, 'required', a.required,
           'done', c.done, 'variance', c.variance, 'variance_reason', c.variance_reason, 'checked_at', c.checked_at, 'checked_by', cu.nama) ORDER BY a.day_no, a.seq)
           FROM cws.pathway_activity a LEFT JOIN cws.pathway_check c ON c.activity_id = a.id AND c.encounter_pathway_id = ep.id LEFT JOIN users cu ON cu.id = c.checked_by
           WHERE a.pathway_id = ep.pathway_id), '[]') AS activities
       FROM cws.encounter_pathway ep JOIN cws.pathway p ON p.id = ep.pathway_id WHERE ep.encounter_id = $1 ORDER BY ep.started_at DESC`, [encounterId]),
    q(`SELECT e.*, u.nama AS actor_name FROM cws.event_log e LEFT JOIN users u ON u.id = e.actor_id WHERE e.encounter_id = $1 ORDER BY e.occurred_at DESC LIMIT 80`, [encounterId]),
    q(`SELECT r.id, r.value_num, r.value_text, r.unit, r.flag, r.validated_at, i.name, o.number FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
       WHERE o.encounter_id = $1 AND r.critical AND r.critical_ack_at IS NULL AND r.status IN ('final','amended')`, [encounterId]),
    q(`SELECT a.id, a.form_code, a.form_version, a.data, a.score, a.level, a.summary, a.completeness, a.status, a.version, a.supersedes_id, a.amend_reason, a.profession,
         a.author_id, u.nama AS author_name, a.finalized_at, a.created_at, a.updated_at
       FROM cws.assessment a LEFT JOIN users u ON u.id = a.author_id WHERE a.encounter_id = $1 AND a.status <> 'entered-in-error' AND (a.status <> 'draft' OR a.author_id = $2)
       ORDER BY a.created_at DESC`, [encounterId, user.id]),
    q(`SELECT a.*, u.nama AS recorded_by_name FROM cws.allergy a LEFT JOIN users u ON u.id = a.recorded_by WHERE a.patient_id = $1 AND a.status = 'active' ORDER BY a.category = 'nka', a.severity = 'berat' DESC, a.created_at DESC`, [pid]),
    q(`SELECT a.id, a.title, a.mime, a.size_bytes, a.created_at, a.uploaded_by, u.nama AS uploaded_by_name FROM cws.attachment a LEFT JOIN users u ON u.id = a.uploaded_by
       WHERE a.encounter_id = $1 AND a.status = 'active' ORDER BY a.created_at DESC`, [encounterId]).catch(() => []),
    q(`SELECT n.*, u.nama AS author_name FROM cws.nursing_care n LEFT JOIN users u ON u.id = n.author_id WHERE n.encounter_id = $1 AND n.status = 'active' ORDER BY n.created_at`, [encounterId]).catch(() => []),
  ]);
  const risAppts = await risForEncounter(encounterId);
  for (const o of orders) o.schedule = risAppts.filter(a => a.order_id === o.id);
  const primary = dx.find(x => x.rank === 'primary');
  const suggestions = primary ? await q(`SELECT id, code, name, target_los, version FROM cws.pathway WHERE status = 'active' AND EXISTS (SELECT 1 FROM unnest(icd10_codes) c WHERE $1 LIKE c || '%')
      AND id NOT IN (SELECT pathway_id FROM cws.encounter_pathway WHERE encounter_id = $2 AND status = 'active')`, [primary.code, encounterId]) : [];
  // Alert EWS terbuka terbaru → pengingat SBAR lapor DPJP
  const ewsOpen = await one(`SELECT alert_id, priority, score, title, created_at FROM ews.alert WHERE encounter_id = $1 AND status NOT IN ('CLOSED','CANCELLED')
    AND priority IN ('SEDANG','TINGGI','KRITIS') ORDER BY created_at DESC LIMIT 1`, [encounterId]).catch(() => null);
  return { ...d, vitals, notes, diagnoses: dx, prescriptions: rx, orders, discharge, pathways, events, critical: crit, pathway_suggestions: suggestions, ews_open: ewsOpen,
    assessments, allergies, attachments, nursing_care: await enrichNursing(nursing).catch(() => nursing), me: { kind: ppaKind(user), group: user.group_kode, id: user.id, gizi: isGizi(user) || !!user.group_is_system },
    dispositions: Object.values(DISPO), bpjs_cara_pulang: BPJS_CARA_PULANG };
}

function orderRows(where, params, extra = '') {
  return q(`SELECT o.*, u.nama AS requester_name, p.full_name, p.mrn, p.birth_date, p.gender_code, e.encounter_number, e.encounter_class,
      COALESCE((SELECT json_agg(json_build_object('id', i.id, 'service_code', i.service_code, 'name', i.name, 'status', i.status, 'collected_at', i.collected_at, 'received_at', i.received_at,
        'result_type', s.result_type, 'unit', s.unit, 'ref_low', s.ref_low, 'ref_high', s.ref_high, 'ref_ranges', s.ref_ranges, 'crit_low', s.crit_low, 'crit_high', s.crit_high, 'ref_text', s.ref_text, 'group_name', s.group_name, 'loinc', s.loinc, 'specimen_name', (SELECT display_id FROM cws.specimen_type t WHERE t.code = s.specimen_code), 'specimen', s.specimen,
        'result', (SELECT row_to_json(r) FROM (SELECT r.id, r.value_num, r.value_text, r.unit, r.ref_low, r.ref_high, r.ref_text, r.flag, r.critical, r.report_text, r.status, r.version,
            r.validated_at, r.critical_ack_at, r.amend_reason, vu.nama AS validated_by_name FROM cws.result r LEFT JOIN users vu ON vu.id = r.validated_by
            WHERE r.item_id = i.id AND r.status <> 'superseded' ORDER BY r.version DESC LIMIT 1) r)) ORDER BY i.seq)
        FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code WHERE i.order_id = o.id), '[]') AS items
    FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id JOIN reg.encounter e ON e.encounter_id = o.encounter_id
    LEFT JOIN users u ON u.id = o.requester_id WHERE ${where} ORDER BY o.priority = 'stat' DESC, o.priority = 'urgent' DESC, o.ordered_at DESC ${extra}`, params)
    // v0.84.0: tampilkan rujukan sesuai jenis kelamin & umur pasien (sama dengan yang dipakai saat memberi flag hasil)
    .then(rows => rows.map(o => ({ ...o, items: (o.items || []).map(i => ({ ...i, ...pickRef(i, o) })) })));
}

/* ================= TTV & EWS ================= */
/* device: { id, label } bila observasi berasal dari alat medis terhubung (MDC v0.88) → source_type DEVICE + device_id (nomor aset) */
export async function addVital(user, encounterId, b, { queuedAt = null, device = null } = {}) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const [M, st] = await Promise.all([ewsMaster(), ewsSettings()]);
  const v = {};
  for (const k of ['sbp', 'dbp', 'hr', 'rr', 'temp', 'spo2', 'pain', 'weight', 'height', 'gcs_e', 'gcs_v', 'gcs_m']) {
    v[k] = num(b[k]);
    const lim = M[k] ? [M[k].lo, M[k].hi] : VITAL_LIMITS[k];
    if (v[k] != null && lim && lim[0] != null && (v[k] < lim[0] || v[k] > lim[1])) throw new WlError(`Nilai ${M[k]?.label || k.toUpperCase()} ${v[k]} di luar rentang yang mungkin (${lim[0]}–${lim[1]}). Periksa kembali.`, 400, { field: k });
  }
  if (v.sbp != null && v.dbp != null && v.dbp >= v.sbp) throw new WlError('Tekanan diastolik harus lebih rendah dari sistolik.', 400, { field: 'dbp' });
  if ([v.gcs_e, v.gcs_v, v.gcs_m].some(x => x != null) && !(v.gcs_e >= 1 && v.gcs_e <= 4 && v.gcs_v >= 1 && v.gcs_v <= 5 && v.gcs_m >= 1 && v.gcs_m <= 6)) throw new WlError('GCS tidak valid (E 1–4, V 1–5, M 1–6).');
  const consciousness = ['A', 'C', 'V', 'P', 'U'].includes(b.consciousness) ? b.consciousness : null;
  // Parameter tambahan per instrumen (PEWS/MEOWS/NEWTT2) → obs jsonb, divalidasi terhadap master parameter
  const obs = {};
  for (const m of Object.values(M)) {
    if (m.col) continue;
    const raw = b.obs?.[m.code];
    if (raw === '' || raw == null) continue;
    if (m.kind === 'num') { const x = num(raw); if (x == null) continue; if ((m.lo != null && x < m.lo) || (m.hi != null && x > m.hi)) throw new WlError(`Nilai ${m.label} ${x} di luar rentang yang mungkin (${m.lo}–${m.hi}).`, 400, { field: m.code }); obs[m.code] = x; }
    else if (m.kind === 'bool') obs[m.code] = raw === true || raw === 'true';
    else if ((m.options || []).some(o => String(o.v) === String(raw))) obs[m.code] = String(raw);
  }
  if (!['sbp', 'hr', 'rr', 'temp', 'spo2'].some(k => v[k] != null) && !Object.keys(obs).length) throw new WlError('Isi minimal satu tanda vital.');
  const measured = b.measured_at ? new Date(b.measured_at) : new Date();
  if (Number.isNaN(measured.getTime()) || measured > new Date(Date.now() + 5 * 60000)) throw new WlError('Waktu pengukuran tidak valid.', 400, { field: 'measured_at' });
  // Late entry (bab 6.3): waktu ukur asli dipertahankan, waktu input = created_at, alasan wajib
  const lateMin = st.policy.late_entry_min || 60;
  const late = !!queuedAt || Date.now() - measured.getTime() > lateMin * 60000;
  const lateReason = txt(b.late_reason, 300) || (queuedAt ? `Antrean offline (direkam ${new Date(queuedAt).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })})` : '');
  if (late && !lateReason) throw new WlError(`Pengukuran lebih dari ${lateMin} menit lalu tercatat sebagai late entry — isi alasan keterlambatan.`, 400, { field: 'late_reason', code: 'EWS-LATE' });
  const input = { rr: v.rr, spo2: v.spo2, o2: !!b.o2_supplement, sbp: v.sbp, dbp: v.dbp, hr: v.hr, avpu: consciousness, temp: v.temp, pain: v.pain, ...obs };
  const sc = await scoreObservation(encounterId, input, measured);
  const s = sc.r;
  const id = randomUUID();
  const qs = [[`INSERT INTO cws.vital_sign (id, encounter_id, patient_id, measured_at, sbp, dbp, hr, rr, temp, spo2, o2_supplement, consciousness, gcs_e, gcs_v, gcs_m, pain, weight, height, note,
      ews_instrument, ews_version, ews_score, ews_level, ews_detail, recorded_by, obs, source_type, late_entry, late_reason, ews_status, ews_rule_set_id, ews_band, next_due_at, spo2_scale, device_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$34,$27,$28,$29,$30,$31,$32,$33,$35)`,
    [id, encounterId, e.patient_id, measured.toISOString(), v.sbp, v.dbp, v.hr, v.rr, v.temp, v.spo2, !!b.o2_supplement, consciousness, v.gcs_e, v.gcs_v, v.gcs_m, v.pain, v.weight, v.height, txt(b.note, 500) || null,
      s.instrument || null, s.version || null, s.score ?? null, s.level || null, JSON.stringify(s), user.id, JSON.stringify(obs), late, late ? lateReason : null,
      s.status, s.rule_set_id || null, s.band || null, sc.nextDue, s.spo2_scale || null, device ? 'DEVICE' : 'MANUAL', device ? txt(device.id, 80) : null]],
  ev(user.id, encounterId, e.patient_id, 'vital_sign', id, 'CREATE', { instrument: s.instrument, score: s.score, level: s.level, status: s.status, late, ...(device ? { device: txt(device.id, 80) } : {}) })];
  qs.push(outbox('Observation', 'vital_sign', id, { resourceType: 'Observation', status: 'final', category: 'vital-signs', subject: e.patient_id, encounter: encounterId, effectiveDateTime: measured.toISOString(),
    component: { sbp: v.sbp, dbp: v.dbp, hr: v.hr, rr: v.rr, temp: v.temp, spo2: v.spo2 }, ...(device ? { device: { identifier: { value: txt(device.id, 80) }, display: device.label || undefined } } : {}) }));
  await tx(qs);
  // Alert & routing PPA aktif (bab 14) — terpisah dari transaksi observasi agar observasi tidak hilang bila routing gagal
  const alert = await alertFromObservation(sc, id, user.id).catch(err => { console.error('[ews] alert gagal', err); return { error: true }; });
  const maternal = await maternalSafety(sc, id, user.id).catch(err => { console.error('[ews] alert maternal gagal', err); return { error: true }; });
  await markInService(user, encounterId);
  return { id, ews: s, alert, ...(maternal ? { maternal_alert: maternal } : {}) };
}
export async function voidVital(user, id, reason) {
  const v = await one(`SELECT encounter_id, patient_id, recorded_by FROM cws.vital_sign WHERE id = $1`, [id]);
  if (!v) throw new WlError('Data TTV tidak ditemukan.', 404);
  await authorizeEncounter(user, v.encounter_id);
  if (v.recorded_by !== user.id) throw new WlError('Hanya perekam yang dapat menandai data TTV salah input.', 403);
  if (!txt(reason)) throw new WlError('Alasan wajib diisi.');
  await tx([[`UPDATE cws.vital_sign SET status = 'entered-in-error' WHERE id = $1`, [id]], ev(user.id, v.encounter_id, v.patient_id, 'vital_sign', id, 'ENTERED_IN_ERROR', { reason: txt(reason, 300) })]);
  return { ok: true };
}

/* ================= CPPT / SOAP ================= */
const PLAN_TYPES = ['promotif', 'preventif', 'kuratif', 'rehabilitatif', 'paliatif'];
/* Format catatan: SOAP (default) · SBAR (semua PPA: serah terima antar-shift/antar-ruang, lapor DPJP via telepon + read-back/TBAK)
   · ADIME (ahli gizi: Assessment · Diagnosis gizi (PES) · Intervention · Monitoring-Evaluation). Kolom s/o/a/p dipakai berurutan. */
export const isGizi = user => /GIZI|DIETISIEN/.test(user.group_kode || '');
const SBAR_MODES = ['handover', 'report'];
function noteFormat(user, b) {
  const fmt = ['SBAR', 'ADIME', 'SIMKEP'].includes(b.note_format) ? b.note_format : 'SOAP';
  if (fmt === 'ADIME' && !isGizi(user) && !user.group_is_system) throw new WlError('Format ADIME dipakai oleh ahli gizi/dietisien.', 403);
  const x = b.extra && typeof b.extra === 'object' ? b.extra : {};
  if (fmt === 'SBAR') {
    const mode = SBAR_MODES.includes(x.mode) ? x.mode : 'handover';
    const extra = { mode, to: txt(x.to, 120), channel: x.channel === 'telepon' ? 'telepon' : 'langsung', readback: !!x.readback, from_ward: txt(x.from_ward, 80), to_ward: txt(x.to_ward, 80) };
    if (mode === 'report' && txt(b.instruction)) extra.tbak = true;
    return { fmt, extra, type: mode === 'handover' ? 'HANDOVER' : 'CPPT' };
  }
  if (fmt === 'ADIME') {
    const n = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    const a = x.anthro || {};
    return { fmt, extra: { anthro: { bb: n(a.bb), tb: n(a.tb), lila: n(a.lila), imt: n(a.imt), bbi: n(a.bbi) }, needs: { energi: n(x.needs?.energi), protein: n(x.needs?.protein), lemak: n(x.needs?.lemak), kh: n(x.needs?.kh), cairan: n(x.needs?.cairan) }, pes: txt(x.pes, 60) }, type: 'CPPT' };
  }
  if (fmt === 'SIMKEP') return { fmt, extra: { simkep: cleanSimkep(x.simkep) }, type: 'CPPT' };
  const advice = cleanAdvice(x.advice);
  return { fmt, extra: advice.length ? { advice } : {}, type: null };
}
/* SIMKEP (v0.78): proses keperawatan 5 langkah — pengkajian · diagnosis (PES dari master SDKI) · perencanaan (SLKI/SIKI)
   · implementasi · evaluasi. Teks naratif tersimpan di s/o/a/p; struktur ringkas di extra.simkep. */
const SMK_EVAL = ['teratasi', 'sebagian', 'belum'];
const SMK_NEXT = ['lanjutkan', 'modifikasi', 'hentikan'];
function cleanSimkep(x) {
  const o = x && typeof x === 'object' ? x : {};
  const arr = (a, n, f) => (Array.isArray(a) ? a : []).slice(0, n).map(f);
  return {
    duration: txt(o.duration, 40), impl: txt(o.impl, 4000), evalNote: txt(o.evalNote, 4000),
    dx: arr(o.dx, 20, d => ({
      care_id: /^[0-9a-f-]{36}$/i.test(String(d?.care_id || '')) ? d.care_id : null,
      code: txt(d?.code, 20), name: txt(d?.name, 200), inc: d?.inc !== false,
      etiology: arr(d?.etiology, 20, v => txt(v, 300)).filter(Boolean), signs: arr(d?.signs, 30, v => txt(v, 300)).filter(Boolean),
      done: arr(d?.done, 80, v => txt(v, 400)).filter(Boolean),
      eval: SMK_EVAL.includes(d?.eval) ? d.eval : null, next: SMK_NEXT.includes(d?.next) ? d.next : null,
    })).filter(d => d.code),
  };
}
/* Advice/instruksi PPA terstruktur (v0.67): tujuan dipilih dari master profesi Nakes, bukan diketik bebas.
   Kolom instruction tetap diisi teks gabungan agar CPPT/cetak lama tetap terbaca. */
const ADV_PRIO = { routine: '', urgent: 'Segera', stat: 'CITO' };
function cleanAdvice(list) {
  return (Array.isArray(list) ? list : []).slice(0, 20).map(a => ({
    to: PROFESSIONS[a?.to] ? a.to : '', text: txt(a?.text, 1000), prio: ADV_PRIO[a?.prio] !== undefined ? a.prio : 'routine',
  })).filter(a => a.text);
}
export const adviceText = list => list.map(a => `${a.to ? PROFESSIONS[a.to] : 'Semua PPA'}${ADV_PRIO[a.prio] ? ` [${ADV_PRIO[a.prio]}]` : ''}: ${a.text}`).join('\n');
/* Daftar profesi tujuan advice + jumlah nakes aktif (master Nakes) */
export async function adviceTargets() {
  const rows = await q(`SELECT profession, count(*)::int AS n FROM mdi.practitioner WHERE is_active GROUP BY 1`).catch(() => []);
  const n = Object.fromEntries(rows.map(r => [r.profession, r.n]));
  return Object.entries(PROFESSIONS).filter(([k]) => k !== 'lainnya').map(([k, label]) => ({ k, label, n: n[k] || 0 }));
}
const SIGN_RULE = {
  SBAR: f => (!f.s ? 'Situation (S) wajib diisi.' : !f.a ? 'Assessment (A) wajib diisi.' : !f.p ? 'Recommendation (R) wajib diisi.' : null),
  SIMKEP: f => (!(f.s || f.o) ? 'Pengkajian (data subjektif/objektif) wajib diisi.' : !f.a ? 'Diagnosis keperawatan wajib dipilih.' : !f.p ? 'Perencanaan, implementasi & evaluasi wajib diisi.' : null),
  ADIME: f => (!f.s ? 'Assessment gizi (A) wajib diisi.' : !f.o ? 'Diagnosis gizi (D) wajib diisi.' : !f.a ? 'Intervensi gizi (I) wajib diisi.' : !f.p ? 'Monitoring & evaluasi (ME) wajib diisi.' : null),
};
export async function saveNote(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const f = { s: txt(b.s), o: txt(b.o), a: txt(b.a), p: txt(b.p), instruction: txt(b.instruction) };
  const nf = noteFormat(user, b);
  if (nf.extra.advice) f.instruction = txt(adviceText(nf.extra.advice));
  const type = nf.type || (['CPPT', 'ASSESSMENT', 'RESUME', 'HANDOVER'].includes(b.note_type) ? b.note_type : 'CPPT');
  const sign = !!b.sign;
  if (sign && SIGN_RULE[nf.fmt]) { const m = SIGN_RULE[nf.fmt](f); if (m) throw new WlError(m); }
  else if (sign) {
    if (!(f.s || f.o)) throw new WlError('Lengkapi minimal S/O sebelum menandatangani CPPT.');
    if (!(f.a && f.p)) throw new WlError('Asesmen (A) dan Plan (P) wajib diisi sebelum tanda tangan.');
  }
  if (sign && nf.extra.tbak && !nf.extra.readback) throw new WlError('Instruksi lisan/telepon wajib dibacakan ulang (read-back) dan dikonfirmasi pemberi instruksi sebelum ditandatangani.', 400, { field: 'readback' });
  const prof = txt(user.group_nama || user.group_kode || '', 30);
  const planTypes = [...new Set((Array.isArray(b.plan_types) ? b.plan_types : []).filter(x => PLAN_TYPES.includes(x)))];
  const extra = JSON.stringify(nf.extra);
  const after = [];
  if (sign && nf.extra.tbak) {
    const dpjp = await one(`SELECT user_id FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`, [encounterId]);
    if (dpjp && dpjp.user_id !== user.id) after.push(notify(dpjp.user_id, 'warning', 'Instruksi lisan/telepon perlu verifikasi', `${f.instruction.slice(0, 160)} — dicatat ${user.nama || 'PPA'} (SBAR). Verifikasi di CPPT dalam 1×24 jam.`));
  }
  if (b.id) {
    const n = await one(`SELECT * FROM cws.clinical_note WHERE id = $1 AND encounter_id = $2`, [b.id, encounterId]);
    if (!n) throw new WlError('Catatan tidak ditemukan.', 404);
    if (n.status !== 'draft') throw new WlError('Catatan yang sudah ditandatangani tidak dapat diubah. Gunakan Addendum.', 409);
    if (n.author_id !== user.id) throw new WlError('Draft hanya dapat diubah oleh penulisnya.', 403);
    await tx([[`UPDATE cws.clinical_note SET s=$2, o=$3, a=$4, p=$5, instruction=$6, note_type=$7, status=$8::varchar, signed_at = CASE WHEN $8::varchar = 'signed' THEN now() END, ai_assisted = ai_assisted OR $9, plan_types = $10, note_format = $11, extra = $12, updated_at = now() WHERE id = $1`,
      [b.id, f.s, f.o, f.a, f.p, f.instruction, type, sign ? 'signed' : 'draft', !!b.ai_assisted, planTypes, nf.fmt, extra]], ev(user.id, encounterId, e.patient_id, 'clinical_note', b.id, sign ? 'SIGN' : 'UPDATE_DRAFT', { format: nf.fmt }), ...after]);
    return { id: b.id };
  }
  const id = randomUUID();
  await tx([[`INSERT INTO cws.clinical_note (id, encounter_id, patient_id, note_type, profession, s, o, a, p, instruction, status, author_id, signed_at, ai_assisted, plan_types, note_format, extra) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::varchar,$12,CASE WHEN $11::varchar = 'signed' THEN now() END,$13,$14,$15,$16)`,
    [id, encounterId, e.patient_id, type, prof, f.s, f.o, f.a, f.p, f.instruction, sign ? 'signed' : 'draft', user.id, !!b.ai_assisted, planTypes, nf.fmt, extra]],
  ev(user.id, encounterId, e.patient_id, 'clinical_note', id, sign ? 'CREATE_SIGNED' : 'CREATE_DRAFT', { format: nf.fmt }), ...after]);
  await markInService(user, encounterId);
  return { id };
}
export async function amendNote(user, noteId, b) {
  const n = await one(`SELECT * FROM cws.clinical_note WHERE id = $1`, [noteId]);
  if (!n) throw new WlError('Catatan tidak ditemukan.', 404);
  await writable(user, n.encounter_id, { allowClosed: true });
  if (n.status !== 'signed') throw new WlError('Hanya catatan bertanda tangan yang dapat di-addendum.', 409);
  if (n.author_id !== user.id && !isDoctor(user)) throw new WlError('Addendum dilakukan oleh penulis atau DPJP.', 403);
  const reason = txt(b.reason, 500); if (!reason) throw new WlError('Alasan addendum wajib diisi.');
  const id = randomUUID();
  await tx([[`UPDATE cws.clinical_note SET status = 'amended', updated_at = now() WHERE id = $1 AND status = 'signed'`, [noteId]],
    [`INSERT INTO cws.clinical_note (id, encounter_id, patient_id, note_type, profession, s, o, a, p, instruction, status, version, supersedes_id, amend_reason, author_id, signed_at, plan_types, note_format, extra)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'signed',$11,$12,$13,$14,now(),$15,$16,$17)`,
    [id, n.encounter_id, n.patient_id, n.note_type, txt(user.group_nama || '', 30), txt(b.s ?? n.s), txt(b.o ?? n.o), txt(b.a ?? n.a), txt(b.p ?? n.p), txt(b.instruction ?? n.instruction), n.version + 1, noteId, reason, user.id, n.plan_types || [], n.note_format || 'SOAP', JSON.stringify(n.extra || {})]],
    ev(user.id, n.encounter_id, n.patient_id, 'clinical_note', id, 'AMEND', { supersedes: noteId, reason })]);
  return { id };
}
export async function deleteDraft(user, noteId) {
  const n = await one(`SELECT * FROM cws.clinical_note WHERE id = $1`, [noteId]);
  if (!n || n.status !== 'draft' || n.author_id !== user.id) throw new WlError('Hanya draft milik Anda yang dapat dihapus.', 403);
  await q(`DELETE FROM cws.clinical_note WHERE id = $1 AND status = 'draft'`, [noteId]);
  return { ok: true };
}
/* Verifikasi (co-sign) DPJP untuk catatan PPDS/dokter umum — Permenkes 24/2022 & kajian PPDS */
export async function verifyNote(user, noteId) {
  const n = await one(`SELECT * FROM cws.clinical_note WHERE id = $1`, [noteId]);
  if (!n) throw new WlError('Catatan tidak ditemukan.', 404);
  await authorizeEncounter(user, n.encounter_id);
  if (n.status !== 'signed') throw new WlError('Hanya catatan bertanda tangan yang dapat diverifikasi.', 409);
  if (n.author_id === user.id) throw new WlError('Validasi harus oleh dokter/PPA lain, bukan penulis catatan.', 409);
  if (n.dpjp_verified_by) throw new WlError('Catatan ini sudah divalidasi.', 409);
  if (n.extra?.tbak && !isDoctor(user)) throw new WlError('Instruksi lisan/telepon (TBAK) diverifikasi oleh dokter/DPJP pemberi instruksi.', 403);
  await tx([[`UPDATE cws.clinical_note SET dpjp_verified_by = $2, dpjp_verified_at = now() WHERE id = $1 AND dpjp_verified_by IS NULL`, [noteId, user.id]],
    ev(user.id, n.encounter_id, n.patient_id, 'clinical_note', noteId, 'VALIDATE')]);
  return { ok: true };
}

/* ================= Pengkajian (Dynamic Assessment, blueprint 5.3) =================
   Simpan bertahap: draft boleh belum lengkap; final wajib lengkap. Koreksi setelah final = versi baru (alasan wajib). Skor dihitung server. */
export async function saveAssessment(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const f = FORM[b.form_code]; if (!f) throw new WlError('Form pengkajian tidak dikenal.');
  const data = sanitize(f.code, b.data || {});
  const r = evaluate(f.code, data);
  const final = !!b.final;
  if (final && r.missing.length) throw new WlError(`Lengkapi dulu: ${r.missing.slice(0, 4).join(', ')}${r.missing.length > 4 ? '…' : ''}`, 400, { code: 'CWS-ASM-INCOMPLETE' });
  const status = final ? 'final' : 'draft';
  const prof = txt(user.group_nama || user.group_kode || '', 30);
  const act = final ? 'FINAL' : 'SAVE_DRAFT';
  if (b.id) {
    const a = await one(`SELECT * FROM cws.assessment WHERE id = $1 AND encounter_id = $2`, [b.id, encounterId]);
    if (!a) throw new WlError('Pengkajian tidak ditemukan.', 404);
    if (a.status !== 'draft') throw new WlError('Pengkajian final tidak dapat diubah. Gunakan Koreksi.', 409);
    if (a.author_id !== user.id) throw new WlError('Draft hanya dapat diubah oleh pembuatnya.', 403);
    await tx([[`UPDATE cws.assessment SET data = $2, score = $3, level = $4, summary = $5, completeness = $6, status = $7::varchar,
        finalized_at = CASE WHEN $7::varchar = 'final' THEN now() END, updated_at = now() WHERE id = $1 AND status = 'draft'`,
      [b.id, JSON.stringify(data), r.score, r.level, r.summary, r.completeness, status]],
      ev(user.id, encounterId, e.patient_id, 'assessment', b.id, act, { form: f.code, score: r.score, level: r.level })]);
    await markInService(user, encounterId);
    return { id: b.id, ...r, status };
  }
  const id = randomUUID();
  await tx([[`INSERT INTO cws.assessment (id, encounter_id, patient_id, form_code, form_version, data, score, level, summary, completeness, status, profession, author_id, finalized_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::varchar,$12,$13, CASE WHEN $11::varchar = 'final' THEN now() END)`,
    [id, encounterId, e.patient_id, f.code, f.version, JSON.stringify(data), r.score, r.level, r.summary, r.completeness, status, prof, user.id]],
    ev(user.id, encounterId, e.patient_id, 'assessment', id, act, { form: f.code, score: r.score, level: r.level })]);
  await markInService(user, encounterId);
  return { id, ...r, status };
}
export async function amendAssessment(user, id, b) {
  const a = await one(`SELECT * FROM cws.assessment WHERE id = $1`, [id]);
  if (!a) throw new WlError('Pengkajian tidak ditemukan.', 404);
  await writable(user, a.encounter_id, { allowClosed: true });
  if (a.status !== 'final') throw new WlError('Hanya pengkajian final yang dapat dikoreksi.', 409);
  const reason = txt(b.reason, 500); if (!reason) throw new WlError('Alasan koreksi wajib diisi.');
  const data = sanitize(a.form_code, b.data || {});
  const r = evaluate(a.form_code, data);
  if (r.missing.length) throw new WlError(`Lengkapi dulu: ${r.missing.slice(0, 4).join(', ')}`, 400);
  const nid = randomUUID();
  await tx([[`UPDATE cws.assessment SET status = 'amended', updated_at = now() WHERE id = $1 AND status = 'final'`, [id]],
    [`INSERT INTO cws.assessment (id, encounter_id, patient_id, form_code, form_version, data, score, level, summary, completeness, status, version, supersedes_id, amend_reason, profession, author_id, finalized_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'final',$11,$12,$13,$14,$15,now())`,
    [nid, a.encounter_id, a.patient_id, a.form_code, FORM[a.form_code]?.version || a.form_version, JSON.stringify(data), r.score, r.level, r.summary, r.completeness, a.version + 1, id, reason, txt(user.group_nama || '', 30), user.id]],
    ev(user.id, a.encounter_id, a.patient_id, 'assessment', nid, 'AMEND', { supersedes: id, reason, form: a.form_code })]);
  return { id: nid };
}
export async function deleteAssessmentDraft(user, id) {
  const a = await one(`SELECT * FROM cws.assessment WHERE id = $1`, [id]);
  if (!a || a.status !== 'draft' || a.author_id !== user.id) throw new WlError('Hanya draft milik Anda yang dapat dihapus.', 403);
  await q(`DELETE FROM cws.assessment WHERE id = $1 AND status = 'draft'`, [id]);
  return { ok: true };
}

/* ================= Alergi (AllergyIntolerance) — melekat pada pasien ================= */
export async function addAllergy(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const category = ALLERGY_CAT[b.category] ? b.category : null;
  if (!category) throw new WlError('Pilih kategori alergi.');
  const active = await q(`SELECT id, category FROM cws.allergy WHERE patient_id = $1 AND status = 'active'`, [e.patient_id]);
  const qs = [];
  let substance = txt(b.substance, 200), reaction = txt(b.reaction, 300);
  const severity = SEVERITY[b.severity] ? b.severity : null;
  if (category === 'nka') {
    if (active.some(a => a.category !== 'nka')) throw new WlError('Pasien masih memiliki alergi aktif. Nonaktifkan dulu bila memang tidak ada alergi.', 409);
    if (active.some(a => a.category === 'nka')) return { ok: true };
    substance = 'Tidak ada alergi yang diketahui'; reaction = '';
  } else {
    if (!substance) throw new WlError('Nama zat / obat / makanan penyebab alergi wajib diisi.', 400, { field: 'substance' });
    // alergi nyata menggantikan pernyataan "tidak ada alergi"
    for (const n of active.filter(a => a.category === 'nka')) qs.push([`UPDATE cws.allergy SET status = 'inactive', ended_by = $2, ended_at = now(), end_reason = 'Digantikan catatan alergi baru' WHERE id = $1`, [n.id, user.id]]);
  }
  const id = randomUUID();
  qs.push([`INSERT INTO cws.allergy (id, patient_id, encounter_id, category, substance, reaction, severity, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, e.patient_id, encounterId, category, substance, reaction, category === 'nka' ? null : severity, user.id]]);
  qs.push(ev(user.id, encounterId, e.patient_id, 'allergy', id, 'CREATE', { category, substance, severity }));
  if (category !== 'nka') qs.push(outbox('AllergyIntolerance', 'allergy', id, { resourceType: 'AllergyIntolerance', clinicalStatus: 'active', category: category === 'obat' ? 'medication' : category === 'makanan' ? 'food' : 'environment',
    patient: e.patient_id, encounter: encounterId, code: { text: substance }, reaction: reaction ? [{ manifestation: [{ text: reaction }], severity: { ringan: 'mild', sedang: 'moderate', berat: 'severe' }[severity] }] : undefined }));
  await tx(qs);
  return { id };
}
export async function endAllergy(user, id, b) {
  const a = await one(`SELECT * FROM cws.allergy WHERE id = $1`, [id]);
  if (!a) throw new WlError('Data alergi tidak ditemukan.', 404);
  if (a.status !== 'active') throw new WlError('Data alergi sudah tidak aktif.', 409);
  if (!a.encounter_id) throw new WlError('Data alergi tidak terkait episode.', 409);
  await writable(user, a.encounter_id, { allowClosed: true });
  const status = b.status === 'entered-in-error' ? 'entered-in-error' : 'inactive';
  const reason = txt(b.reason, 300); if (!reason) throw new WlError('Alasan wajib diisi.');
  await tx([[`UPDATE cws.allergy SET status = $2, ended_by = $3, ended_at = now(), end_reason = $4 WHERE id = $1 AND status = 'active'`, [id, status, user.id, reason]],
    ev(user.id, a.encounter_id, a.patient_id, 'allergy', id, status === 'inactive' ? 'INACTIVATE' : 'ENTERED_IN_ERROR', { reason })]);
  return { ok: true };
}

/* ================= Diagnosa ICD-10 ================= */
export async function searchIcd(term) {
  const t = txt(term, 60); if (t.length < 2) return [];
  return q(`(SELECT source_icd AS code, nama AS display, 'klinis' AS src FROM clinical_diagnoses WHERE status = 'ACTIVE' AND source_icd IS NOT NULL AND (nama ILIKE $1 OR sinonim ILIKE $1 OR source_icd ILIKE $2) LIMIT 10)
    UNION ALL (SELECT code, display, 'ICD-10' AS src FROM cts_concepts WHERE system_code = 'ICD10' AND status = 'active' AND kind IN ('category','subcategory','') AND (code ILIKE $2 OR display ILIKE $1)
      ORDER BY code ILIKE $2 DESC, length(code), code LIMIT 20)`, [`%${t}%`, `${t.replace(/[%_]/g, '')}%`]);
}
export async function addDiagnosis(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const code = txt(b.code, 20).toUpperCase(); let display = txt(b.display, 300);
  if (!/^[A-Z][0-9]{2}(\.[0-9A-Z]{1,4})?$/.test(code) || !display) throw new WlError('Pilih kode ICD-10 dari daftar.');
  /* v0.82.0: kode wajib ada di master ICD-10 (bila master sudah dimuat); nama diambil dari master/diagnosa klinis, bukan teks bebas */
  const [m, loaded, local] = await Promise.all([
    one(`SELECT display FROM cts_concepts WHERE system_code = 'ICD10' AND code = $1 AND status = 'active'`, [code]).catch(() => null),
    one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD10' AND status = 'active' LIMIT 1`).catch(() => null),
    one(`SELECT nama FROM clinical_diagnoses WHERE status = 'ACTIVE' AND source_icd = $1 AND lower(nama) = lower($2) LIMIT 1`, [code, display]).catch(() => null),
  ]);
  if (m && !local && display.toLowerCase() !== String(m.display).toLowerCase()) display = m.display;
  // Edit jenis kelamin & usia: wajib konfirmasi dengan alasan
  const pt = await one(`SELECT gender_code, birth_date FROM reg.patient WHERE patient_id = $1`, [e.patient_id]);
  const edits = dxEdits(code, { sex: pt?.gender_code, ageDays: pt?.birth_date ? Math.floor((Date.now() - new Date(pt.birth_date).getTime()) / 864e5) : null });
  /* Kode di luar master (mis. kode ICD-10 2010 untuk INA-CBG yang tidak ada di edisi master) tidak diblokir keras, tetapi wajib alasan */
  if (loaded && !m) edits.unshift({ code: 'CODE', title: `Kode ${code} tidak ditemukan di master ICD-10` });
  const editReason = txt(b.edit_reason, 300);
  if (edits.length && !(b.confirm_edit && editReason.length >= 10))
    throw new WlError(`${edits.map(x => x.title).join('; ')}. Konfirmasi dengan alasan (min. 10 karakter) bila kode memang benar.`, 409, { code: 'CWS-DX-EDIT', edits });
  const rank = b.rank === 'primary' ? 'primary' : 'secondary';
  const dup = await one(`SELECT id, rank FROM cws.diagnosis WHERE encounter_id = $1 AND code = $2 AND code_system <> 'ICD-9-CM' AND status = 'active'`, [encounterId, code]);
  if (dup && !(rank === 'primary' && dup.rank !== 'primary')) throw new WlError(`Diagnosa ${code} sudah tercatat pada kunjungan ini.`, 409, { code: 'CWS-DX-DUP' });
  if (dup) { await tx([[`UPDATE cws.diagnosis SET rank = 'secondary' WHERE encounter_id = $1 AND rank = 'primary' AND status = 'active'`, [encounterId]],
    [`UPDATE cws.diagnosis SET rank = 'primary', note = CASE WHEN $2::text IS NULL THEN note ELSE left(concat_ws(' ', note, $2::text), 900) END WHERE id = $1`, [dup.id, edits.length ? `[edit dikonfirmasi: ${editReason}]` : null]],
    ev(user.id, encounterId, e.patient_id, 'diagnosis', dup.id, 'UPDATE', { code, rank: 'primary', ...(edits.length ? { edits: edits.map(x => x.code), edit_reason: editReason } : {}) })]); return { id: dup.id }; }
  const id = randomUUID();
  const qs = [];
  if (rank === 'primary') qs.push([`UPDATE cws.diagnosis SET rank = 'secondary' WHERE encounter_id = $1 AND rank = 'primary' AND status = 'active'`, [encounterId]]);
  qs.push([`INSERT INTO cws.diagnosis (id, encounter_id, patient_id, code, display, rank, kind, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, encounterId, e.patient_id, code, display, rank, b.kind === 'final' ? 'final' : 'working', txt([txt(b.note, 500), edits.length ? `[edit dikonfirmasi: ${editReason}]` : ''].filter(Boolean).join(' '), 900) || null, user.id]],
  ev(user.id, encounterId, e.patient_id, 'diagnosis', id, 'CREATE', { code, rank, ...(edits.length ? { edits: edits.map(x => x.code), edit_reason: editReason } : {}) }),
  outbox('Condition', 'diagnosis', id, { resourceType: 'Condition', clinicalStatus: 'active', category: 'encounter-diagnosis', code: { system: 'http://hl7.org/fhir/sid/icd-10', code, display }, subject: e.patient_id, encounter: encounterId }));
  await tx(qs);
  await markInService(user, encounterId);
  return { id };
}
export async function removeDiagnosis(user, id, reason) {
  const d = await one(`SELECT * FROM cws.diagnosis WHERE id = $1`, [id]);
  if (!d) throw new WlError('Diagnosa tidak ditemukan.', 404);
  await writable(user, d.encounter_id, { allowClosed: true });
  await tx([[`UPDATE cws.diagnosis SET status = 'entered-in-error', note = COALESCE(note,'') || $2 WHERE id = $1`, [id, ` [dihapus: ${txt(reason, 200) || '-'}]`]],
    ev(user.id, d.encounter_id, d.patient_id, 'diagnosis', id, 'ENTERED_IN_ERROR', { reason: txt(reason, 200) })]);
  return { ok: true };
}

/* ================= Resep (MedicationRequest) ================= */
export async function searchDrugs(term, { all = false } = {}) {
  const t = txt(term, 60);
  return q(`SELECT id, code, name, form, strength, unit, route, high_alert, narcotic, fornas, kfa_code, verified, atc_code, max_qty FROM cws.drug WHERE is_active AND ($1 = '' OR name ILIKE $2 OR code ILIKE $2)
    ORDER BY name LIMIT ${all ? 2000 : 30}`, [t, `%${t}%`]);
}
const patientAge = async pid => { const p = await one(`SELECT birth_date FROM reg.patient WHERE patient_id = $1`, [pid]); if (!p?.birth_date) return null;
  const b = new Date(p.birth_date), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
/* Racikan saat disusun (belum tentu lengkap): hitung qty bila bentuk, jumlah sediaan, dan takaran sudah terisi; selebihnya diabaikan tanpa error */
const racikOf = i => {
  const dose = Number(String(i.racik_dose ?? '').replace(',', '.')), n = Number(String(i.racik_qty ?? '').replace(',', '.'));
  const F = RACIK_FORMS[i.racik_form]; // sirup racik: racik_qty = volume botol (mL), takaran per sendok takar
  return Number(i.racik_no) > 0 && F && dose > 0 && n > 0 ? { racik_no: Number(i.racik_no), racik_form: i.racik_form, racik_qty: n, racik_dose: dose, qty: Math.round(dose * (F.liquid ? n / RACIK_SPOON_ML : n) * 100) / 100 } : {};
};
/* Cek ATC/DDD langsung saat dokter menyusun resep (tanpa menyimpan) */
export async function checkRx(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 40).map(i => ({ drug_id: i.drug_id || null, name: txt(i.name, 200), qty: num(i.qty), signa: txt(i.signa, 120), route: txt(i.route, 30), ...racikOf(i) }));
  return checkPrescription(items, { age: await patientAge(e.patient_id), encounterId, patientId: e.patient_id });
}
export async function createPrescription(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  if (!isDoctor(user) && !user.group_is_system) throw new WlError('Resep hanya dapat ditulis oleh dokter (PPDS sesuai supervisi DPJP).', 403);
  if (b.idempotency_key) { const ex = await one(`SELECT id, number FROM cws.prescription WHERE idempotency_key = $1`, [txt(b.idempotency_key, 80)]); if (ex) return ex; }
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 40);
  if (!items.length) throw new WlError('Tambahkan minimal satu obat.');
  const ids = items.map(i => i.drug_id).filter(Boolean);
  const drugs = ids.length ? await q(`SELECT * FROM cws.drug WHERE id = ANY($1::uuid[])`, [ids]) : [];
  // v0.98: racikan = beberapa baris berbagi racik_no; qty komponen dihitung dari takaran × jumlah sediaan, signa dari baris pertama racikan
  const rk = normalizeRacik(items.map(i => { const d = drugs.find(x => x.id === i.drug_id); return { ...i, name: d?.name || txt(i.name, 200), form: d?.form }; }));
  if (rk.error) throw new WlError(rk.error, 400, { code: 'CWS-RACIK' });
  const clean = items.map((i, k) => {
    const d = drugs.find(x => x.id === i.drug_id);
    const name = d ? d.name : txt(i.name, 200);
    const r = rk.rows[k];
    const qty = r ? r.qty : num(i.qty);
    if (!name) throw new WlError(`Obat baris ${k + 1} belum dipilih.`);
    if (r && !d) throw new WlError(`Komponen racikan ${r.racik_no} harus obat formularium: ${name}.`, 400, { code: 'CWS-RACIK' });
    if (!(qty > 0) || qty > 1000) throw new WlError(`Jumlah ${name} tidak valid.`);
    const signa = r ? r.signa : txt(i.signa);
    if (!signa) throw new WlError(`Aturan pakai (signa) ${name} wajib diisi.`);
    return { drug_id: d?.id || null, name, qty, unit: r?.unit || d?.unit || txt(i.unit, 20), signa: txt(signa, 120), route: d?.route || txt(i.route, 30), note: txt(i.note, 300),
      racik_no: r?.racik_no || null, racik_form: r?.racik_form || null, racik_qty: r?.racik_qty ?? null, racik_dose: r?.racik_dose ?? null, racik_note: r?.racik_note || null };
  });
  const prep = cleanPrep(b.prep);
  // v0.99: tautkan resep/paket ke permintaan operasi ORMS (opsional); divalidasi sebelum apa pun disimpan
  const link = b.orms_request_id ? await ormsLink(b.orms_request_id, e.patient_id) : null;
  const dup = clean.map(c => c.drug_id).filter((x, i, a) => x && a.indexOf(x) !== i);
  if (dup.length) throw new WlError(`Obat yang sama tercantum lebih dari sekali dalam resep: ${[...new Set(dup.map(x => clean.find(c => c.drug_id === x).name))].join(', ')}.`);
  // Duplikasi terapi dengan resep aktif episode ini — peringatan yang harus dikonfirmasi (bukan pemblokir)
  const active = await q(`SELECT DISTINCT pi.drug_id, pi.name FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id
    WHERE p.encounter_id = $1 AND p.status IN ('ordered','verified') AND pi.drug_id = ANY($2::uuid[])`, [encounterId, clean.map(c => c.drug_id).filter(Boolean)]);
  if (active.length && !b.confirm_duplicate) throw new WlError(`Duplikasi dengan resep aktif: ${active.map(a => a.name).join(', ')}. Konfirmasi bila tetap diresepkan.`, 409, { code: 'CWS-DUP', duplicates: active });
  // Alert ATC/DDD WHO: dosis maksimum (wajib alasan), rasio DDD tinggi, duplikasi zat/kelas terapi, batas jumlah formularium (wajib konfirmasi)
  const ddd = await checkPrescription(clean, { age: await patientAge(e.patient_id), encounterId, patientId: e.patient_id });
  const danger = ddd.alerts.filter(a => a.level === 'danger'), warn = ddd.alerts.filter(a => a.level === 'warn');
  const reason = txt(b.ddd_reason, 500);
  if ((danger.length && reason.length < 10) || ((danger.length || warn.length) && !b.ddd_ack))
    throw new WlError(danger.some(x => x.code === 'ALLERGY') ? 'Obat bertentangan dengan alergi pasien. Ganti obat atau tuliskan alasan klinis bila tetap diresepkan.'
      : danger.length ? (danger.every(x => /DOSE|DDD|MAX|GERIATRIC/.test(x.code)) ? 'Dosis melebihi batas aman. Tinjau alert dan tuliskan alasan klinis bila tetap diresepkan.'
        : 'Ada peringatan keselamatan resep (dosis, kehamilan, fungsi ginjal, usia, atau obat high alert). Tinjau alert dan tuliskan alasan klinis bila tetap diresepkan.') : 'Tinjau alert peresepan sebelum mengirim resep.', 409, { code: 'CWS-DDD', alerts: ddd.alerts, items: ddd.items });
  const id = randomUUID();
  const kind = ['regular', 'pulang', 'plan'].includes(b.kind) ? b.kind : 'regular';
  const qs = [[`INSERT INTO cws.prescription (id, number, encounter_id, patient_id, kind, cito, note, prescriber_id, idempotency_key, ddd_override_reason, prep, orms_request_id)
      VALUES ($1, 'RX-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('cws.rx_seq')::text, 5, '0'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [id, encounterId, e.patient_id, kind, !!b.cito, txt(b.note, 500), user.id, b.idempotency_key ? txt(b.idempotency_key, 80) : null, danger.length || warn.length ? reason || null : null, prep ? JSON.stringify(prep) : null, link?.request_id || null]]];
  clean.forEach((c, k) => {
    const r = ddd.items[k] || {}; const al = ddd.alerts.filter(a => a.idx === k && a.level !== 'info').map(({ level, code, title }) => ({ level, code, title }));
    qs.push([`INSERT INTO cws.prescription_item (prescription_id, drug_id, name, qty, unit, signa, route, note, seq, atc_code, ddd_value, ddd_ratio, ddd_alerts, racik_no, racik_form, racik_qty, racik_dose, racik_note) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
      [id, c.drug_id, c.name, c.qty, c.unit, c.signa, c.route, c.note, k, r.atc_code || null, r.ddd_value ?? null, r.ratio ?? null, al.length ? JSON.stringify(al) : null, c.racik_no, c.racik_form, c.racik_qty, c.racik_dose, c.racik_note]]);
  });
  qs.push(ev(user.id, encounterId, e.patient_id, 'prescription', id, 'ORDER', { items: clean.length, cito: !!b.cito, kind, ...(rk.groups.length ? { racik: rk.groups.length } : {}), ...(prep ? { paket: prep.name || 'paket operasi', alat: prep.items.length } : {}), ...(link ? { operasi: link.number } : {}),
    ...(danger.length || warn.length ? { ddd_alerts: [...danger, ...warn].map(a => a.code), ddd_override: reason || 'dikonfirmasi' } : {}) }));
  if (link) qs.push(ormsLinkQ(link, { rx: id, items: clean.length, alat: prep?.items?.length || 0, paket: prep?.name || null, cito: !!b.cito }, user.id));
  qs.push(outbox('MedicationRequest', 'prescription', id, { resourceType: 'MedicationRequest', status: 'active', intent: 'order', priority: b.cito ? 'stat' : 'routine', subject: e.patient_id, encounter: encounterId,
    medication: clean.map(c => ({ display: c.name, dosageInstruction: c.signa, quantity: c.qty, ...(c.racik_no ? { compound: c.racik_no } : {}) })) }));
  await tx(qs);
  await markInService(user, encounterId);
  if (b.template_id) await q(`UPDATE cws.order_template SET use_count = use_count + 1 WHERE id = $1`, [b.template_id]).catch(() => {});
  return one(`SELECT id, number FROM cws.prescription WHERE id = $1`, [id]);
}
export async function cancelPrescription(user, id, reason) {
  const p = await one(`SELECT * FROM cws.prescription WHERE id = $1`, [id]);
  if (!p) throw new WlError('Resep tidak ditemukan.', 404);
  await authorizeEncounter(user, p.encounter_id);
  if (p.status !== 'ordered') throw new WlError('Resep yang sudah diverifikasi farmasi tidak dapat dibatalkan dari sini; hubungi farmasi.', 409);
  if (!txt(reason)) throw new WlError('Alasan pembatalan wajib diisi.');
  await tx([[`UPDATE cws.prescription SET status = 'cancelled', cancel_reason = $2 WHERE id = $1 AND status = 'ordered'`, [id, txt(reason, 300)]], ev(user.id, p.encounter_id, p.patient_id, 'prescription', id, 'CANCEL', { reason: txt(reason, 300) })]);
  return { ok: true };
}
/* Farmasi: alur TRES (v0.86) — Terima/Telaah (apoteker) → Racik/penyiapan (asisten apoteker) → Etiket (printer thermal) → Serah + PIO (apoteker).
   Status resep tetap ordered/verified/dispensed/cancelled; tahap Racik & Etiket berada di dalam 'verified' (kolom compounded_at / labeled_at). */
export const TRES_MENU = { telaah: 'svc.resep.telaah', racik: 'svc.resep.racik', etiket: 'svc.resep.etiket', serah: 'svc.resep.serah' };
const TRES_STAGES = ['ordered', 'racik', 'etiket', 'serah', 'dispensed', 'cancelled'];
const STAGE_SQL = `CASE WHEN p.status <> 'verified' THEN p.status WHEN p.chemo_session_id IS NOT NULL THEN 'sitostatika' WHEN p.compounded_at IS NULL THEN 'racik' WHEN p.labeled_at IS NULL THEN 'etiket' ELSE 'serah' END`;
// Intervensi farmasi terakhir pada resep (umpan balik dua arah dengan dokter penulis resep)
/* Resep yang ditautkan ke permintaan operasi ORMS (v0.99): nomor, tindakan, jadwal & kamar case terbuka */
const RX_OP = `(SELECT json_build_object('number', r.number, 'procedure', r.procedures->0->>'name', 'at', k.scheduled_start, 'room', k.room_code, 'case_number', k.number)
  FROM orms.request r LEFT JOIN orms.surgical_case k ON k.request_id = r.request_id AND k.status NOT IN ('CANCELLED','ABORTED') WHERE r.request_id = p.orms_request_id ORDER BY k.created_at DESC NULLS LAST LIMIT 1) AS orms`;
const RX_IV = `(SELECT json_build_object('id', iv.id, 'category', iv.category, 'problem', iv.problem, 'recommendation', iv.recommendation, 'response', iv.response,
    'response_note', iv.response_note, 'status', iv.status, 'created_at', iv.created_at, 'responded_at', iv.responded_at, 'by', cu.nama, 'responder', ru.nama)
  FROM imms.intervention iv LEFT JOIN users cu ON cu.id = iv.created_by LEFT JOIN users ru ON ru.id = iv.responded_by
  WHERE iv.prescription_id = p.id ORDER BY iv.created_at DESC LIMIT 1) AS intervention`;
/* Farmasi: telaah resep → verifikasi/tolak → penyerahan */
export async function pharmacyQueue({ status = 'ordered', q: s = '', origin = '' } = {}) {
  // 'verified' (lama) = seluruh tahap Racik+Etiket+Serah
  const st = TRES_STAGES.includes(status) || status === 'verified' ? status : 'ordered';
  const og = st === 'cancelled' && ['farmasi', 'dokter'].includes(origin) ? origin : '';
  const active = ['ordered', 'verified', 'racik', 'etiket', 'serah'].includes(st);
  return q(`SELECT * FROM (SELECT p.*, ${STAGE_SQL} AS stage, pt.full_name, pt.mrn, pt.birth_date, pt.gender_code, e.encounter_number, e.encounter_class, u.nama AS prescriber_name, c.name AS clinic,
      vb.nama AS verified_by_name, db.nama AS dispensed_by_name, cb.nama AS compounded_by_name, lb.nama AS labeled_by_name, ${RX_IV}, ${RX_OP},
      CASE WHEN p.status = 'cancelled' THEN (CASE WHEN p.cancel_reason LIKE 'Ditolak farmasi:%' THEN 'farmasi' ELSE 'dokter' END) END AS cancel_origin,
      (EXTRACT(EPOCH FROM (now() - p.created_at)) / 60)::int AS wait_min,
      (EXTRACT(EPOCH FROM (now() - COALESCE(p.labeled_at, p.compounded_at, p.verified_at, p.created_at))) / 60)::int AS stage_min,
      COALESCE((SELECT json_agg(i ORDER BY i.seq) FROM (SELECT pi.*, dr.high_alert, dr.narcotic, dr.form AS drug_form, dr.strength FROM cws.prescription_item pi LEFT JOIN cws.drug dr ON dr.id = pi.drug_id WHERE pi.prescription_id = p.id) i), '[]') AS items,
      (SELECT string_agg(d.code || ' ' || d.display, '; ') FROM cws.diagnosis d WHERE d.encounter_id = p.encounter_id AND d.status = 'active') AS diagnoses,
      COALESCE((SELECT json_agg(json_build_object('substance', a.substance, 'severity', a.severity, 'reaction', a.reaction)) FROM cws.allergy a WHERE a.patient_id = p.patient_id AND a.status = 'active' AND a.category <> 'nka'), '[]') AS allergies,
      EXISTS (SELECT 1 FROM cws.allergy a WHERE a.patient_id = p.patient_id AND a.status = 'active' AND a.category = 'nka') AS nka
    FROM cws.prescription p JOIN reg.patient pt ON pt.patient_id = p.patient_id JOIN reg.encounter e ON e.encounter_id = p.encounter_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code
    LEFT JOIN users u ON u.id = p.prescriber_id LEFT JOIN users vb ON vb.id = p.verified_by LEFT JOIN users db ON db.id = p.dispensed_by
    LEFT JOIN users cb ON cb.id = p.compounded_by LEFT JOIN users lb ON lb.id = p.labeled_by
    WHERE p.status = (CASE WHEN $1 IN ('racik','etiket','serah') THEN 'verified' ELSE $1 END) AND ($2 = '' OR pt.full_name ILIKE $3 OR pt.mrn ILIKE $3 OR p.number ILIKE $3)
      AND ($1 IN ('ordered','verified','racik','etiket','serah') OR p.created_at > now() - interval '3 days')
      AND ($4 = '' OR ($4 = 'farmasi') = (p.cancel_reason LIKE 'Ditolak farmasi:%'))) x
    WHERE ($1 NOT IN ('racik','etiket','serah') OR x.stage = $1)
    ORDER BY x.cito DESC, ${active ? 'x.created_at' : 'COALESCE(x.dispensed_at, x.verified_at, x.created_at) DESC'} LIMIT 200`, [st, txt(s, 60), `%${txt(s, 60)}%`, og]);
}
/* Ringkasan antrean farmasi untuk kartu KPI & papan tahap TRES */
export async function pharmacySummary() {
  return one(`SELECT count(*) FILTER (WHERE status = 'ordered')::int AS ordered,
      count(*) FILTER (WHERE status = 'ordered' AND cito)::int AS cito,
      count(*) FILTER (WHERE status = 'ordered' AND created_at < now() - interval '30 minutes')::int AS late,
      count(*) FILTER (WHERE status = 'verified')::int AS verified,
      count(*) FILTER (WHERE status = 'verified' AND chemo_session_id IS NULL AND compounded_at IS NULL)::int AS racik,
      count(*) FILTER (WHERE status = 'verified' AND chemo_session_id IS NOT NULL)::int AS sitostatika,
      count(*) FILTER (WHERE status = 'verified' AND chemo_session_id IS NULL AND compounded_at IS NOT NULL AND labeled_at IS NULL)::int AS etiket,
      count(*) FILTER (WHERE status = 'verified' AND chemo_session_id IS NULL AND labeled_at IS NOT NULL)::int AS serah,
      count(*) FILTER (WHERE status IN ('ordered','verified') AND pharmacy_changed AND EXISTS (SELECT 1 FROM imms.intervention iv WHERE iv.prescription_id = cws.prescription.id AND iv.status = 'open' AND iv.response = 'pending'))::int AS awaiting_doctor,
      count(*) FILTER (WHERE status = 'dispensed' AND created_at > now() - interval '3 days')::int AS dispensed,
      count(*) FILTER (WHERE status = 'dispensed' AND dispensed_at >= date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')::int AS dispensed_today,
      count(*) FILTER (WHERE status = 'cancelled' AND created_at > now() - interval '3 days')::int AS cancelled,
      count(*) FILTER (WHERE status = 'cancelled' AND created_at > now() - interval '3 days' AND cancel_reason LIKE 'Ditolak farmasi:%')::int AS returned
    FROM cws.prescription WHERE status IN ('ordered','verified') OR created_at > now() - interval '3 days'`);
}
/* Perubahan obat oleh apoteker saat telaah: nilai asli disimpan sekali (orig) agar dokter dapat melihat perbandingannya */
async function rxChangeQueries(user, p, changes) {
  const items = await q(`SELECT * FROM cws.prescription_item WHERE prescription_id = $1 ORDER BY seq`, [p.id]);
  const byId = Object.fromEntries(items.map(i => [i.id, i]));
  const qs = [], lines = [];
  let left = items.filter(i => !i.excluded).length;
  let allergies = null;
  for (const c of (Array.isArray(changes) ? changes : []).slice(0, 50)) {
    const it = byId[c?.item_id];
    if (!it) throw new WlError('Item resep yang diubah tidak ditemukan.', 400);
    const reason = txt(c.reason, 300);
    if (reason.length < 5) throw new WlError(`Tuliskan alasan perubahan ${it.name} (min. 5 karakter).`, 400, { field: 'reason' });
    let next = { drug_id: it.drug_id, name: it.name, qty: Number(it.qty), unit: it.unit, signa: it.signa, route: it.route, excluded: !!it.excluded, atc_code: it.atc_code };
    let allergyNote = '';
    if (c.drug_id && c.drug_id !== it.drug_id) {
      const d = await one(`SELECT id, name, strength, unit, route, atc_code FROM cws.drug WHERE id = $1 AND is_active`, [c.drug_id]);
      if (!d) throw new WlError('Obat pengganti tidak ditemukan di formularium.', 400);
      if (items.some(x => x.id !== it.id && x.drug_id === d.id && !x.excluded)) throw new WlError(`${d.name} sudah ada di resep ini.`, 400);
      // v0.91.1: obat pengganti dicek terhadap alergi aktif pasien (sama dengan cek saat dokter meresepkan)
      allergies ||= await q(`SELECT substance, severity, category, reaction FROM cws.allergy WHERE patient_id = $1 AND status = 'active' AND category <> 'nka'`, [p.patient_id]);
      const al = drugAllergy(d, allergies);
      if (al?.level === 'danger' && !c.allergy_ack) throw new WlError(`${al.title}. Konfirmasi penilaian risiko alergi atau pilih obat lain.`, 409, { code: 'RX-ALLERGY', field: 'allergy', item_id: it.id });
      if (al) allergyNote = ` (${al.level === 'danger' ? 'alergi dikonfirmasi apoteker' : 'peringatan reaksi silang'}: ${al.title.replace(`${d.name}: `, '')})`;
      next = { ...next, drug_id: d.id, name: d.name, unit: d.unit || next.unit, route: d.route || next.route, atc_code: d.atc_code || null };
    }
    if (c.qty != null && c.qty !== '') { const n = num(c.qty); if (!(n > 0) || n > 1000) throw new WlError(`Jumlah ${it.name} tidak valid.`, 400); next.qty = n; }
    if (c.signa != null && txt(c.signa)) next.signa = txt(c.signa, 120);
    if (c.excluded != null) next.excluded = !!c.excluded;
    const diff = [];
    if (next.drug_id !== it.drug_id || next.name !== it.name) diff.push(`diganti ${next.name}`);
    if (next.qty !== Number(it.qty)) diff.push(`jumlah ${Number(it.qty)} → ${next.qty} ${next.unit || ''}`.trim());
    if (next.signa !== it.signa) diff.push(`signa "${it.signa}" → "${next.signa}"`);
    if (next.excluded !== !!it.excluded) diff.push(next.excluded ? 'tidak diberikan' : 'diberikan kembali');
    if (!diff.length) continue;
    if (next.excluded && !it.excluded) left -= 1; else if (!next.excluded && it.excluded) left += 1;
    const orig = it.orig || { drug_id: it.drug_id, name: it.name, qty: Number(it.qty), unit: it.unit, signa: it.signa, route: it.route, atc_code: it.atc_code, ddd_alerts: it.ddd_alerts };
    // Obat diganti → kode ATC ikut obat baru; alert dosis yang dikonfirmasi dokter milik obat semula (tetap tersimpan di orig)
    const swapped = next.drug_id !== it.drug_id;
    qs.push([`UPDATE cws.prescription_item SET drug_id = $2, name = $3, qty = $4, unit = $5, signa = $6, route = $7, excluded = $8, orig = $9, change_reason = $10, changed_by = $11, changed_at = now(),
        atc_code = $12, ddd_alerts = CASE WHEN $13::boolean THEN NULL ELSE ddd_alerts END WHERE id = $1`,
      [it.id, next.drug_id, next.name, next.qty, next.unit, next.signa, next.route, next.excluded, JSON.stringify(orig), reason, user.id, next.atc_code || null, swapped]]);
    lines.push(`• ${orig.name}: ${diff.join('; ')}${allergyNote} — ${reason}`);
  }
  if (lines.length && left < 1) throw new WlError('Semua obat ditandai tidak diberikan. Gunakan "Kembalikan ke dokter" bila resep tidak dapat dilayani.', 400);
  return { qs, lines };
}
export async function pharmacyAction(user, id, b, opts = {}) {
  const p = await one(`SELECT * FROM cws.prescription WHERE id = $1`, [id]);
  if (!p) throw new WlError('Resep tidak ditemukan.', 404);
  // Hak per tahap TRES (dicek bila route menyertakan pemeriksa hak; panggilan internal mis. Sitostatika sudah dicek di modulnya)
  const need = (stage, label) => { if (opts.perm && !opts.perm(TRES_MENU[stage])) throw new WlError(`Anda tidak memiliki kewenangan ${label}.`, 403, { code: 'ACC-403' }); };
  const qs = [];
  const evDetail = b.note ? { note: txt(b.note, 300) } : {};
  if (b.action === 'verify') {
    need('telaah', 'telaah & validasi resep (apoteker)');
    if (p.status !== 'ordered') throw new WlError('Resep sudah diproses.', 409);
    const checks = b.checks || {};
    // Telaah resep (Permenkes 72/2016): administratif, farmasetik, klinis
    if (!(checks.administratif && checks.farmasetik && checks.klinis)) throw new WlError('Centang telaah administratif, farmasetik, dan klinis sebelum verifikasi.');
    const ch = await rxChangeQueries(user, p, b.changes);
    qs.push(...ch.qs);
    qs.push([`UPDATE cws.prescription SET status = 'verified', verified_by = $2, verified_at = now(), verify_note = $3, pharmacy_changed = pharmacy_changed OR $4 WHERE id = $1 AND status = 'ordered'`, [id, user.id, txt(b.note, 500), ch.lines.length > 0]]);
    if (ch.lines.length) {
      // Umpan balik dua arah: dokter penulis resep menerima notifikasi & menanggapi (diterima/dimodifikasi/ditolak) dari EHR
      const problem = `Perubahan resep ${p.number} oleh farmasi:\n${ch.lines.join('\n')}`;
      qs.push([`INSERT INTO imms.intervention (encounter_id, patient_id, prescription_id, category, problem, recommendation, communicated_to, channel, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,'rme',$8)`, [p.encounter_id, p.patient_id, p.id, ['dosis', 'indikasi', 'interaksi', 'duplikasi', 'alergi', 'rute', 'ketersediaan', 'administratif', 'lainnya'].includes(b.category) ? b.category : 'lainnya',
        problem.slice(0, 4000), txt(b.note, 1000) || 'Mohon tinjau & tanggapi perubahan resep oleh farmasi.', p.prescriber_id, user.id]]);
      qs.push(notify(p.prescriber_id, 'warning', `Resep ${p.number} diubah farmasi — mohon ditanggapi`, ch.lines.join(' ').slice(0, 300)));
      evDetail.changes = ch.lines.length;
    }
  } else if (b.action === 'reject') {
    need('telaah', 'mengembalikan resep (apoteker)');
    if (!['ordered', 'verified'].includes(p.status)) throw new WlError('Resep sudah diproses.', 409);
    if (!txt(b.note)) throw new WlError('Tuliskan alasan/konfirmasi ke dokter.');
    qs.push([`UPDATE cws.prescription SET status = 'cancelled', cancel_reason = $2, verified_by = COALESCE(verified_by, $3), verified_at = COALESCE(verified_at, now()) WHERE id = $1 AND status IN ('ordered','verified')`, [id, `Ditolak farmasi: ${txt(b.note, 300)}`, user.id]]);
    qs.push(notify(p.prescriber_id, 'warning', `Resep ${p.number} dikembalikan farmasi`, txt(b.note, 300)));
    qs.push(...rejectQueries(user, p, b.note, b.category)); // IMMS: intervensi terdokumentasi, menunggu respons dokter
  } else if (b.action === 'compound') {
    need('racik', 'racik/penyiapan obat (asisten apoteker)');
    if (p.status !== 'verified') throw new WlError('Resep harus ditelaah apoteker sebelum diracik.', 409);
    if (p.compounded_at) throw new WlError('Resep sudah selesai diracik.', 409);
    if (p.chemo_session_id) throw new WlError('Resep kemoterapi diracik melalui Farmasi › Sitostatika (racik aseptik).', 409, { code: 'ONKO-DISPENSE' });
    const n = (await one(`SELECT count(*)::int AS n FROM cws.prescription_item WHERE prescription_id = $1 AND NOT excluded`, [id])).n;
    const done = Array.isArray(b.items) ? new Set(b.items) : null;
    if (!done || done.size < n) throw new WlError('Centang setiap obat yang sudah disiapkan/diracik.', 400, { field: 'items' });
    if (!b.checks?.double) throw new WlError('Konfirmasi cek ulang nama, kekuatan & jumlah obat.', 400, { field: 'double' });
    qs.push([`UPDATE cws.prescription SET compounded_by = $2, compounded_at = now(), compound_note = $3 WHERE id = $1 AND status = 'verified' AND compounded_at IS NULL`, [id, user.id, txt(b.note, 500)]]);
  } else if (b.action === 'label') {
    need('etiket', 'mencetak etiket');
    if (p.status !== 'verified' || !p.compounded_at) throw new WlError('Etiket dicetak setelah obat selesai diracik/disiapkan.', 409);
    // v0.106.0: teks etiket hasil mesin signa yang kurang yakin (kepercayaan < 0,95 atau ada peringatan blokir) harus disetujui/diedit apoteker dulu
    const li = await q(`SELECT pi.id, pi.name, pi.signa, pi.signa_final, pi.unit, pi.route, pi.atc_code, dr.form AS drug_form, dr.high_alert FROM cws.prescription_item pi LEFT JOIN cws.drug dr ON dr.id = pi.drug_id WHERE pi.prescription_id = $1 AND NOT pi.excluded`, [id]);
    const held = blockedItems(li, {}, i => ({ name: i.name, form: i.drug_form, unit: i.unit, route: i.route, atc: i.atc_code, highAlert: i.high_alert }));
    if (held.length) throw new WlError(`Teks etiket belum disetujui apoteker: ${held.map(x => x.name).join(', ')}. Periksa aturan pakai, lalu setujui/ubah teks etiket.`, 409, { code: 'SIGNA-APPROVE', items: held.map(x => ({ id: x.id, name: x.name, signa: x.signa, text: x.text, flags: x.flags.map(f => f.msg) })) });
    qs.push([`UPDATE cws.prescription SET labeled_by = COALESCE(labeled_by, $2), labeled_at = COALESCE(labeled_at, now()), label_count = label_count + 1 WHERE id = $1`, [id, user.id]]);
    evDetail.copy = (p.label_count || 0) + 1; evDetail.mode = ['qz', 'browser'].includes(b.mode) ? b.mode : 'browser';
  } else if (b.action === 'dispense') {
    if (!opts.chemo) need('serah', 'menyerahkan obat (apoteker)');
    if (p.status !== 'verified') throw new WlError('Resep harus diverifikasi sebelum diserahkan.', 409);
    // v0.76: resep kemoterapi diserahkan lewat Order Dispensing Sitostatika (racik aseptik + verifikasi independen)
    if (p.chemo_session_id && !opts.chemo) throw new WlError('Resep kemoterapi diserahkan melalui Farmasi › Sitostatika (order dispensing & racik aseptik).', 409, { code: 'ONKO-DISPENSE' });
    if (!opts.chemo && !p.labeled_at) throw new WlError(p.compounded_at ? 'Cetak etiket terlebih dahulu sebelum obat diserahkan.' : 'Obat belum selesai diracik/disiapkan.', 409, { code: 'RX-STAGE' });
    // Umpan balik dokter atas perubahan farmasi: ditolak → tidak boleh diserahkan; belum ditanggapi → wajib konfirmasi
    const iv = await one(`SELECT response, status FROM imms.intervention WHERE prescription_id = $1 ORDER BY created_at DESC LIMIT 1`, [id]);
    if (p.pharmacy_changed && iv?.status === 'open' && iv.response === 'rejected') throw new WlError('Dokter menolak perubahan resep oleh farmasi. Kembalikan resep ke dokter atau koordinasikan ulang sebelum menyerahkan.', 409, { code: 'RX-DOC-REJECT' });
    if (p.pharmacy_changed && iv?.status === 'open' && iv.response === 'pending' && !b.ack_pending) throw new WlError('Dokter belum menanggapi perubahan resep. Konfirmasi bahwa perubahan sudah dikomunikasikan (mis. via telepon) untuk tetap menyerahkan.', 409, { code: 'RX-DOC-PENDING' });
    if (!b.checks?.pio) throw new WlError('Konfirmasi edukasi/PIO kepada pasien atau keluarga sebelum menyerahkan obat.');
    qs.push([`UPDATE cws.prescription SET status = 'dispensed', dispensed_by = $2, dispensed_at = now() WHERE id = $1 AND status = 'verified'`, [id, user.id]]);
    qs.push(outbox('MedicationDispense', 'prescription', id, { resourceType: 'MedicationDispense', status: 'completed', authorizingPrescription: id, subject: p.patient_id }));
    // IMMS: jumlah dilayani per item → ledger; IGD/rawat inap → serah-terima ke perawat ruangan; PIO → catatan PIO/KIE
    const im = await dispenseQueries(user, p, b);
    qs.push(...im.qs);
    // v0.106.0 SIM-Farmasi: potong stok FEFO di depo (mode stok dari Pengaturan; 'off' = tidak memotong). Dijalankan hanya oleh transaksi yang benar-benar mengubah status → tidak ganda saat klik ganda.
    const stk = await dispenseStockQueries(user, p, b, b.served && typeof b.served === 'object' ? b.served : {});
    qs.push(...stk.qs);
    if (stk.depo) evDetail.depo = stk.depo;
    if (b.ack_pending) evDetail.ack_pending = true;
  } else throw new WlError('Aksi tidak dikenal.');
  qs.push(ev(user.id, p.encounter_id, p.patient_id, 'prescription', id, `PHARMACY_${b.action.toUpperCase()}`, Object.keys(evDetail).length ? evDetail : null));
  await tx(qs);
  await audit(user.id, `RX_${b.action.toUpperCase()}`, { patientId: p.patient_id, encounterId: p.encounter_id, resource: 'prescription' });
  return { ok: true };
}
/* Data etiket obat (cetak thermal) — hanya resep yang sudah diracik */
export async function labelData(id) {
  const p = await one(`SELECT p.id, p.number, p.kind, p.created_at, p.compounded_at, p.labeled_at, p.status, pt.full_name, pt.mrn, pt.birth_date, pt.gender_code, e.encounter_class,
      c.name AS clinic, u.nama AS prescriber_name, cb.nama AS compounded_by_name
    FROM cws.prescription p JOIN reg.patient pt ON pt.patient_id = p.patient_id JOIN reg.encounter e ON e.encounter_id = p.encounter_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code
    LEFT JOIN users u ON u.id = p.prescriber_id LEFT JOIN users cb ON cb.id = p.compounded_by WHERE p.id = $1`, [id]);
  if (!p) return null;
  const items = await q(`SELECT pi.id, pi.drug_id, pi.name, pi.qty, pi.unit, pi.signa, pi.signa_final, pi.atc_code, pi.route, pi.note, pi.racik_no, pi.racik_form, pi.racik_qty, pi.racik_dose, pi.racik_note, dr.high_alert, dr.form AS drug_form FROM cws.prescription_item pi LEFT JOIN cws.drug dr ON dr.id = pi.drug_id
    WHERE pi.prescription_id = $1 AND NOT pi.excluded ORDER BY pi.seq`, [id]);
  // SIM-Farmasi: batch & ED pada etiket (dari ledger bila sudah diserahkan; selain itu usulan FEFO di depo resep). Gagal → etiket tetap tercetak tanpa batch.
  const bt = await etiketBatches(id, items).catch(() => ({}));
  return { ...p, items: items.map(i => ({ ...i, batches: bt[i.id] || [] })) };
}

/* ================= Order Penunjang (ServiceRequest) ================= */
export async function catalog({ category = '', q: s = '', all = false } = {}) {
  return q(`SELECT s.*, sp.display_id AS specimen_name, sp.display AS specimen_display, sp.container FROM cws.service s LEFT JOIN cws.specimen_type sp ON sp.code = s.specimen_code
    WHERE ($1 OR s.is_active) AND ($2 = '' OR s.category = $2) AND ($3 = '' OR s.name ILIKE $4 OR s.code ILIKE $4 OR s.group_name ILIKE $4 OR s.loinc ILIKE $4) ORDER BY s.category, s.group_name, s.sort, s.name`,
    [!!all, txt(category, 10), txt(s, 60), `%${txt(s, 60)}%`]);
}
export async function createServiceOrder(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  if (b.idempotency_key) { // kirim ulang (jaringan putus) → kembalikan order yang sudah tercatat
    const ex = await q(`SELECT id, number, category FROM cws.service_order WHERE idempotency_key LIKE $1`, [`${txt(b.idempotency_key, 70).replace(/[%_]/g, '')}:%`]);
    if (ex.length) return { orders: ex };
  }
  const codes = [...new Set((Array.isArray(b.codes) ? b.codes : []).map(String))].slice(0, 60);
  if (!codes.length) throw new WlError('Pilih minimal satu pemeriksaan.');
  if (!txt(b.indication)) throw new WlError('Indikasi klinis / diagnosa kerja wajib diisi (syarat permintaan penunjang).');
  const svc = await q(`SELECT * FROM cws.service WHERE code = ANY($1) AND is_active`, [codes]);
  if (svc.length !== codes.length) throw new WlError('Sebagian pemeriksaan tidak aktif/tidak dikenal. Muat ulang katalog.');
  // Cegah order ganda: item yang sama masih berjalan di episode ini
  const running = await q(`SELECT DISTINCT i.name FROM cws.service_order_item i JOIN cws.service_order o ON o.id = i.order_id WHERE o.encounter_id = $1 AND o.status IN ('ordered','accepted','in_progress')
    AND i.status NOT IN ('cancelled','validated') AND i.service_code = ANY($2)`, [encounterId, codes]);
  if (running.length && !b.confirm_duplicate) throw new WlError(`Pemeriksaan masih berjalan: ${running.map(r => r.name).join(', ')}. Konfirmasi bila memang diulang.`, 409, { code: 'CWS-DUP', duplicates: running });
  const priority = ['routine', 'urgent', 'stat'].includes(b.priority) ? b.priority : 'routine';
  const byCat = {};
  for (const s of svc) (byCat[s.category] ||= []).push(s);
  const qs = []; const ids = [];
  for (const [cat, list] of Object.entries(byCat)) {
    const id = randomUUID(); ids.push(id);
    const key = b.idempotency_key ? `${txt(b.idempotency_key, 70)}:${cat}` : null;
    /* Urutan nomor dibatasi 5 digit (% 100000, berputar) agar nomor order — yang juga menjadi Accession Number DICOM/SATUSEHAT — tetap ≤ 16 karakter;
       keunikan dijaga tanggal + prefiks + constraint UNIQUE (tidak mungkin 100.000 order dalam sehari). */
    qs.push([`INSERT INTO cws.service_order (id, number, encounter_id, patient_id, category, priority, clinical_indication, requester_id, idempotency_key)
      VALUES ($1, $2 || '-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad((nextval('cws.order_seq') % 100000)::text, 5, '0'), $3,$4,$5,$6,$7,$8,$9) ON CONFLICT (idempotency_key) DO NOTHING`,
      [id, { LAB_PK: 'LAB', LAB_PA: 'PA', MIKRO: 'MB', RAD: 'RAD' }[cat] || cat, encounterId, e.patient_id, cat, priority, txt(b.indication, 1000), user.id, key]]);
    list.forEach((s, k) => qs.push([`INSERT INTO cws.service_order_item (order_id, service_code, name, seq) SELECT $1,$2,$3,$4 WHERE EXISTS (SELECT 1 FROM cws.service_order WHERE id = $1)`, [id, s.code, s.name, k]]));
    qs.push(ev(user.id, encounterId, e.patient_id, 'service_order', id, 'ORDER', { category: cat, items: list.map(s => s.code), priority }));
    const [catCode, catDisplay] = srCategory(cat);
    /* v0.93.0: Radiologi — nomor order = Accession Number (ACSN). Modalitas membawanya lewat DICOM Modality Worklist; DICOM Router SATUSEHAT mencocokkan studi
       ke ServiceRequest berdasarkan ACSN lalu membuat ImagingStudy (RME tidak membuat ImagingStudy sendiri). Sistem identifier PERLU_VERIFIKASI dgn dokumentasi SATUSEHAT terbaru. */
    const acsn = cat === 'RAD' ? [{ type: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0203', code: 'ACSN' }] }, system: 'http://sys-ids.kemkes.go.id/acsn/{ORGANIZATION_ID}', value: '{ORDER_NUMBER}' }] : undefined;
    qs.push(outbox('ServiceRequest', 'service_order', id, { resourceType: 'ServiceRequest', status: 'active', intent: 'original-order', priority, subject: e.patient_id, encounter: encounterId, ...(acsn ? { identifier: acsn } : {}),
      category: [{ coding: [{ system: 'http://snomed.info/sct', code: catCode, display: catDisplay }] }],
      code: { coding: list.map(s => (s.loinc ? { system: 'http://loinc.org', code: s.loinc, display: s.loinc_display || s.name } : { system: 'local', code: s.code, display: s.name })), text: list.map(s => s.name).join(', ') },
      specimen: [...new Set(list.map(s => s.specimen_code).filter(Boolean))].map(c => ({ type: { system: 'http://snomed.info/sct', code: c } })),
      reasonCode: [{ text: txt(b.indication, 300) }], unmapped: list.filter(s => !s.loinc).map(s => s.code) }));
  }
  await tx(qs);
  await markInService(user, encounterId);
  if (b.template_id) await q(`UPDATE cws.order_template SET use_count = use_count + 1 WHERE id = $1`, [b.template_id]).catch(() => {});
  return { orders: await q(`SELECT id, number, category FROM cws.service_order WHERE id = ANY($1::uuid[])`, [ids]) };
}
export async function cancelServiceOrder(user, id, reason, fromDept = false) {
  const o = await one(`SELECT * FROM cws.service_order WHERE id = $1`, [id]);
  if (!o) throw new WlError('Order tidak ditemukan.', 404);
  if (!fromDept) await authorizeEncounter(user, o.encounter_id);
  if (!['ordered', 'accepted'].includes(o.status)) throw new WlError('Order yang sudah diproses/selesai tidak dapat dibatalkan.', 409);
  if (!txt(reason)) throw new WlError('Alasan pembatalan wajib diisi.');
  const qs = [[`UPDATE cws.service_order SET status = 'cancelled', cancel_reason = $2 WHERE id = $1`, [id, txt(reason, 300)]],
    [`UPDATE cws.service_order_item SET status = 'cancelled' WHERE order_id = $1`, [id]], ...(o.category === 'RAD' ? [cancelForOrderQ(id)] : []), ev(user.id, o.encounter_id, o.patient_id, 'service_order', id, 'CANCEL', { reason: txt(reason, 300), by: fromDept ? 'penunjang' : 'peminta' })];
  if (fromDept) qs.push(notify(o.requester_id, 'warning', `Order ${o.number} dibatalkan unit penunjang`, txt(reason, 300)));
  await tx(qs);
  return { ok: true };
}

/* ---- Worklist unit penunjang ---- */
export async function deptWorklist(dept, { status = 'open', q: s = '', date = '' } = {}) {
  const cats = DEPT[dept]; if (!cats) throw new WlError('Unit penunjang tidak dikenal.', 404);
  const st = { open: `o.status IN ('ordered','accepted','in_progress')`, done: `o.status = 'completed'`, cancelled: `o.status = 'cancelled'`, all: 'true' }[status] || 'true';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
  const rows = await orderRows(`o.category = ANY($1) AND ${st} AND ($2 = '' OR p.full_name ILIKE $3 OR p.mrn ILIKE $3 OR o.number ILIKE $3)
    AND ($4::date IS NULL OR (o.ordered_at AT TIME ZONE 'Asia/Jakarta')::date = $4::date) AND (${status === 'open' ? 'true' : `o.ordered_at > now() - interval '14 days'`})`,
  [cats, txt(s, 60), `%${txt(s, 60)}%`, day], 'LIMIT 300');
  const counts = await q(`SELECT status, count(*)::int AS n FROM cws.service_order WHERE category = ANY($1) AND (status IN ('ordered','accepted','in_progress') OR ordered_at > now() - interval '1 day') GROUP BY 1`, [cats]);
  return { rows, counts: Object.fromEntries(counts.map(c => [c.status, c.n])) };
}
function flagFor(v, s) {
  if (v == null) return { flag: null, critical: false };
  if (s.crit_low != null && v <= Number(s.crit_low)) return { flag: 'LL', critical: true };
  if (s.crit_high != null && v >= Number(s.crit_high)) return { flag: 'HH', critical: true };
  if (s.ref_low != null && v < Number(s.ref_low)) return { flag: 'L', critical: false };
  if (s.ref_high != null && v > Number(s.ref_high)) return { flag: 'H', critical: false };
  return { flag: 'N', critical: false };
}
export async function deptAction(user, dept, orderId, b) {
  const o = (await orderRows(`o.id = $1`, [orderId]))[0];
  if (!o || !DEPT[dept]?.includes(o.category)) throw new WlError('Order tidak ditemukan pada unit ini.', 404);
  if (['completed', 'cancelled'].includes(o.status) && b.action !== 'amend') throw new WlError('Order sudah selesai/dibatalkan.', 409);
  // Consent Gate (DCMS): tindakan berisiko wajib Special Consent valid sebelum dikerjakan (BLOCK = hard stop, WARN = peringatan tercatat)
  const gate = ['collect', 'result', 'validate'].includes(b.action) ? await enforceForOrder(user, orderId) : { warnings: [] };
  const qs = []; const now = new Date().toISOString(); const out = {};
  const items = Object.fromEntries(o.items.map(i => [i.id, i]));
  if (b.action === 'accept') {
    if (o.status !== 'ordered') throw new WlError('Order sudah diterima.', 409);
    qs.push([`UPDATE cws.service_order SET status = 'accepted', accepted_at = now() WHERE id = $1 AND status = 'ordered'`, [orderId]]);
  } else if (b.action === 'collect') { // pengambilan/penerimaan spesimen atau pasien hadir di unit
    const ids = (b.item_ids || Object.keys(items)).filter(i => items[i] && items[i].status === 'pending');
    if (!ids.length) throw new WlError('Tidak ada item yang menunggu pengambilan.');
    qs.push([`UPDATE cws.service_order_item SET status = 'received', collected_at = COALESCE(collected_at, now()), received_at = now() WHERE id = ANY($1::uuid[])`, [ids]]);
    const sp = await q(`SELECT DISTINCT s.specimen_code, t.display FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code LEFT JOIN cws.specimen_type t ON t.code = s.specimen_code
      WHERE i.id = ANY($1::uuid[]) AND s.specimen_code IS NOT NULL`, [ids]);
    for (const x of sp) qs.push(outbox('Specimen', 'service_order', orderId, { resourceType: 'Specimen', status: 'available', type: { coding: [{ system: 'http://snomed.info/sct', code: x.specimen_code, display: x.display }] },
      subject: o.patient_id, request: orderId, collection: { collectedDateTime: now }, receivedTime: now }));
    qs.push([`UPDATE cws.service_order SET status = 'in_progress', accepted_at = COALESCE(accepted_at, now()) WHERE id = $1`, [orderId]]);
  } else if (b.action === 'result' || b.action === 'validate') {
    const svc = Object.fromEntries((await q(`SELECT * FROM cws.service WHERE code = ANY($1)`, [o.items.map(i => i.service_code)])).map(s => [s.code, s]));
    const input = Array.isArray(b.results) ? b.results : [];
    let selfCritical = false;
    for (const r of input) {
      const it = items[r.item_id]; if (!it || ['cancelled', 'validated'].includes(it.status)) continue;
      const s = { ...svc[it.service_code], ...pickRef(svc[it.service_code], o) }; // v0.84.0: rujukan sesuai jenis kelamin & umur
      const vnum = s.result_type === 'numeric' ? num(r.value) : null;
      const vtext = s.result_type === 'numeric' ? null : txt(r.value, 500) || null;
      const report = txt(r.report_text, 8000) || null;
      if (s.result_type === 'numeric' && r.value !== '' && r.value != null && vnum == null) throw new WlError(`Hasil ${it.name} harus berupa angka.`);
      if (vnum == null && !vtext && !report) continue;
      // hasil kualitatif yang diisi di kolom laporan (mis. NS1, HBsAg, Widal) ikut dinilai bila rujukan teks dikonfigurasi
      const fl = s.result_type === 'numeric' ? flagFor(vnum, s) : { flag: qualFlag(vtext || (s.ref_text ? report : null), s.ref_text, !!r.abnormal), critical: !!r.critical };
      const pr = it.result?.status === 'preliminary' ? it.result : null;
      // hasil sementara yang tidak berubah tidak ditulis ulang (validator kedua tidak menjadi "penginput")
      if (pr && (pr.value_num == null ? null : Number(pr.value_num)) === vnum && (pr.value_text || null) === vtext && (pr.report_text || null) === report
        && (pr.flag || null) === (fl.flag || null) && !!pr.critical === !!fl.critical) continue; // perubahan flag/kritis tetap disimpan
      if (fl.critical) selfCritical = true;
      /* nilai kritis yang diturunkan sebelum validasi tetap wajib validator kedua (dicatat di jejak order) */
      if (pr?.critical && !fl.critical) { selfCritical = true; qs.push(ev(user.id, o.encounter_id, o.patient_id, 'service_order', orderId, 'CRITICAL_DOWNGRADE', { item: it.id })); }
      if (pr) {
        qs.push([`UPDATE cws.result SET value_num=$2, value_text=$3, report_text=$4, flag=$5, critical=$6, reported_by=$7 WHERE id=$1`, [it.result.id, vnum, vtext, report, fl.flag, fl.critical, user.id]]);
      } else if (!it.result) {
        qs.push([`INSERT INTO cws.result (item_id, order_id, value_num, value_text, unit, ref_low, ref_high, ref_text, flag, critical, report_text, reported_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
          [it.id, orderId, vnum, vtext, s.unit, s.ref_low, s.ref_high, s.ref_text, fl.flag, fl.critical, report, user.id]]);
      }
      qs.push([`UPDATE cws.service_order_item SET status = 'resulted', received_at = COALESCE(received_at, now()), collected_at = COALESCE(collected_at, now()) WHERE id = $1 AND status <> 'validated'`, [it.id]]);
    }
    qs.push([`UPDATE cws.service_order SET status = 'in_progress', accepted_at = COALESCE(accepted_at, now()) WHERE id = $1 AND status IN ('ordered','accepted')`, [orderId]]);
    /* v0.84.0: nilai kritis wajib divalidasi petugas kedua (bukan yang menginput hasil) */
    if (b.action === 'validate' && (selfCritical || await one(`SELECT 1 FROM cws.result WHERE order_id = $1 AND status = 'preliminary' AND critical AND reported_by = $2 LIMIT 1`, [orderId, user.id])
      || await one(`SELECT 1 FROM cws.event_log WHERE resource = 'service_order' AND resource_id = $1 AND action = 'CRITICAL_DOWNGRADE' AND actor_id = $2 LIMIT 1`, [orderId, user.id])))
      throw new WlError('Ada nilai kritis: validasi harus oleh petugas kedua (analis lain atau dokter PK). Klik "Simpan hasil sementara", lalu minta petugas lain memvalidasi.', 409, { code: 'CWS-LAB-2P' });
    if (b.action === 'validate') {
      // Validasi oleh petugas berwenang: semua hasil preliminary → final; order selesai bila seluruh item tervalidasi
      qs.push([`UPDATE cws.result SET status = 'final', validated_by = $2, validated_at = now() WHERE order_id = $1 AND status = 'preliminary'`, [orderId, user.id]]);
      qs.push([`UPDATE cws.service_order_item SET status = 'validated' WHERE order_id = $1 AND status = 'resulted'`, [orderId]]);
      qs.push([`UPDATE cws.service_order SET status = 'completed', completed_at = now() WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM cws.service_order_item WHERE order_id = $1 AND status NOT IN ('validated','cancelled'))`, [orderId]]);
      qs.push(notify(o.requester_id, 'info', `Hasil ${CATEGORY[o.category]} tersedia`, `${o.number} — ${o.full_name}. Buka EHR › Penunjang untuk melihat hasil.`));
    }
  } else if (b.action === 'amend') {
    const it = items[b.item_id]; if (!it?.result || !['final', 'amended'].includes(it.result.status)) throw new WlError('Hanya hasil final yang dapat dikoreksi.', 409);
    if (!txt(b.reason)) throw new WlError('Alasan koreksi hasil wajib diisi.');
    const s0 = await one(`SELECT * FROM cws.service WHERE code = $1`, [it.service_code]);
    const s = { ...s0, ...pickRef(s0, o) };
    const vnum = s.result_type === 'numeric' ? num(b.value) : null;
    const qv = txt(b.value, 500) || (s.ref_text ? txt(b.report_text, 8000) : '');
    const fl = s.result_type === 'numeric' ? flagFor(vnum, s) : { flag: qv ? qualFlag(qv, s.ref_text, !!b.abnormal) : it.result.flag, critical: b.critical != null ? !!b.critical : it.result.critical };
    /* v0.84.0: koreksi yang menghasilkan nilai kritis tidak langsung terbit — disimpan sebagai hasil sementara
       dan wajib divalidasi petugas kedua (aturan yang sama dengan validasi hasil kritis) */
    const pend = !!fl.critical;
    qs.push([`UPDATE cws.result SET status = 'superseded' WHERE id = $1`, [it.result.id]]);
    qs.push([`INSERT INTO cws.result (item_id, order_id, value_num, value_text, unit, ref_low, ref_high, ref_text, flag, critical, report_text, status, version, supersedes_id, amend_reason, reported_by, validated_by, validated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$16,$12,$13,$14,$15,CASE WHEN $17::boolean THEN NULL ELSE $15::integer END,CASE WHEN $17::boolean THEN NULL ELSE now() END)`,
    [it.id, orderId, vnum, s.result_type === 'numeric' ? null : txt(b.value, 500) || it.result.value_text, s.unit, s.ref_low, s.ref_high, s.ref_text, fl.flag, fl.critical, txt(b.report_text, 8000) || it.result.report_text, it.result.version + 1, it.result.id, txt(b.reason, 500), user.id, pend ? 'preliminary' : 'amended', pend]]);
    if (pend) {
      qs.push([`UPDATE cws.service_order_item SET status = 'resulted' WHERE id = $1`, [it.id]]);
      qs.push([`UPDATE cws.service_order SET status = 'in_progress', completed_at = NULL WHERE id = $1`, [orderId]]);
    }
    if (!pend) qs.push(notify(o.requester_id, 'warning', `Koreksi hasil ${it.name}`, `${o.number} — ${o.full_name}: ${txt(b.reason, 200)}`));
    else out.pending_second = true;
  } else throw new WlError('Aksi tidak dikenal.');
  qs.push(ev(user.id, o.encounter_id, o.patient_id, 'service_order', orderId, `DEPT_${b.action.toUpperCase()}`, { at: now }));
  await tx(qs);
  if (b.action === 'validate' || b.action === 'amend') {
    const crit = await q(`SELECT r.id, i.name, r.value_num, r.unit, r.flag FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id WHERE r.order_id = $1 AND r.critical AND r.critical_ack_at IS NULL AND r.status IN ('final','amended')`, [orderId]);
    const dpjp = await one(`SELECT user_id FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`, [o.encounter_id]);
    const qs2 = [];
    for (const target of new Set([o.requester_id, dpjp?.user_id].filter(Boolean))) for (const c of crit) qs2.push(notify(target, 'danger', `NILAI KRITIS: ${c.name} ${c.value_num ?? ''} ${c.unit || ''}`, `${o.full_name} (${o.mrn || '-'}) — ${o.number}. Segera tindak lanjuti & konfirmasi di EHR (read-back).`));
    for (const it of o.items) if (b.action === 'validate') qs2.push(outbox(o.category === 'RAD' || !it.unit ? 'DiagnosticReport' : 'Observation', 'service_order_item', it.id, { resourceType: 'DiagnosticReport', status: 'final', basedOn: orderId, code: it.service_code, subject: o.patient_id }));
    if (qs2.length) await tx(qs2);
  }
  await audit(user.id, `DEPT_${b.action.toUpperCase()}`, { patientId: o.patient_id, encounterId: o.encounter_id, resource: 'service_order' });
  return { ok: true, ...out, consent_warnings: gate.warnings };
}
/* Konfirmasi penerimaan nilai kritis oleh klinisi (read-back) */
export async function ackCritical(user, resultId) {
  const r = await one(`SELECT r.id, o.encounter_id, o.patient_id FROM cws.result r JOIN cws.service_order o ON o.id = r.order_id WHERE r.id = $1`, [resultId]);
  if (!r) throw new WlError('Hasil tidak ditemukan.', 404);
  await authorizeEncounter(user, r.encounter_id);
  await tx([[`UPDATE cws.result SET critical_ack_by = $2, critical_ack_at = now() WHERE id = $1 AND critical_ack_at IS NULL`, [resultId, user.id]], ev(user.id, r.encounter_id, r.patient_id, 'result', resultId, 'CRITICAL_ACK')]);
  return { ok: true };
}
/* Tren hasil numerik pasien (semua episode) untuk grafik */
export async function resultTrend(user, encounterId, code) {
  const { e } = await authorizeEncounter(user, encounterId);
  return q(`SELECT r.value_num, r.flag, r.validated_at AS at, r.unit, r.ref_low, r.ref_high FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
    WHERE o.patient_id = $1 AND i.service_code = $2 AND r.status IN ('final','amended') AND r.value_num IS NOT NULL ORDER BY r.validated_at LIMIT 50`, [e.patient_id, txt(code, 30)]);
}

/* ================= Template order per PPA ================= */
export async function listTemplates(user, kind) {
  return q(`SELECT t.*, u.nama AS owner_name, t.owner_id = $1 AS mine FROM cws.order_template t JOIN users u ON u.id = t.owner_id
    WHERE t.kind = $2 AND (t.owner_id = $1 OR t.shared) ORDER BY (t.owner_id = $1) DESC, t.use_count DESC, t.name`, [user.id, kind === 'SERVICE' ? 'SERVICE' : 'RX']);
}
export async function saveTemplate(user, b) {
  const kind = b.kind === 'SERVICE' ? 'SERVICE' : 'RX';
  const name = txt(b.name, 80); if (!name) throw new WlError('Nama template wajib diisi.');
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60);
  const prep = kind === 'RX' ? cleanPrep(b.prep) : null;
  if (!items.length) throw new WlError('Template kosong.');
  // v0.98: template resep dapat memuat racikan (baris berbagi racik_no) dan paket operasi (prep: instrumen, alkes, persiapan)
  let rk = { rows: [], groups: [] };
  if (kind === 'RX') {
    const ids = items.map(i => i.drug_id).filter(Boolean);
    const forms = ids.length ? await q(`SELECT id, form FROM cws.drug WHERE id = ANY($1::uuid[])`, [ids]) : [];
    rk = normalizeRacik(items.map(i => ({ ...i, name: txt(i.name, 200), form: forms.find(x => x.id === i.drug_id)?.form })));
    if (rk.error) throw new WlError(rk.error, 400, { code: 'CWS-RACIK' });
  }
  const clean = kind === 'RX' ? items.map((i, k) => { const r = rk.rows[k];
      return { drug_id: i.drug_id || null, name: txt(i.name, 200), qty: r ? r.qty : num(i.qty) || 1, unit: r?.unit || txt(i.unit, 20), signa: r ? r.signa : txt(i.signa, 120), route: txt(i.route, 30),
        ...(r ? { racik_no: r.racik_no, racik_form: r.racik_form, racik_qty: r.racik_qty, racik_dose: r.racik_dose, ...(r.racik_note ? { racik_note: r.racik_note } : {}) } : {}) }; })
    : items.map(String).map(c => txt(c, 30));
  const type = kind === 'RX' ? templateType(clean, prep) : 'obat';
  const shared = !!b.shared;
  if (b.id) {
    const r = await q(`UPDATE cws.order_template SET name = $3, items = $4, shared = $5, tpl_type = $6, prep = $7, updated_at = now() WHERE id = $1 AND owner_id = $2 RETURNING id`,
      [b.id, user.id, name, JSON.stringify(clean), shared, type, prep ? JSON.stringify(prep) : null]);
    if (!r.length) throw new WlError('Template hanya dapat diubah pemiliknya.', 403);
    return { id: b.id, type };
  }
  const r = await one(`INSERT INTO cws.order_template (owner_id, kind, name, items, shared, tpl_type, prep) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (owner_id, kind, name) DO UPDATE SET items = EXCLUDED.items, shared = EXCLUDED.shared, tpl_type = EXCLUDED.tpl_type, prep = EXCLUDED.prep, updated_at = now() RETURNING id`,
    [user.id, kind, name, JSON.stringify(clean), shared, type, prep ? JSON.stringify(prep) : null]);
  return { id: r.id, type };
}
export async function deleteTemplate(user, id) {
  const r = await q(`DELETE FROM cws.order_template WHERE id = $1 AND owner_id = $2 RETURNING id`, [id, user.id]);
  if (!r.length) throw new WlError('Template hanya dapat dihapus pemiliknya.', 403);
  return { ok: true };
}
/* Rekomendasi paket (racikan/operasi): isi baku di lib/rx-packages.js, obat dicocokkan ke formularium RS lewat nama generik.
   Obat yang tidak ada di formularium ditandai (missing) agar dokter memilih pengganti sendiri; tidak ada yang disimpan sebelum dokter menekan "Pakai"/"Simpan". */
export async function rxPackages() {
  const drugs = await q(`SELECT id, name, form, strength, unit, route, high_alert, narcotic, fornas, verified FROM cws.drug WHERE is_active ORDER BY fornas DESC, name`);
  const pick = terms => {
    for (const t of terms || []) { const k = String(t).toLowerCase(); const hit = drugs.find(d => d.name.toLowerCase().includes(k)); if (hit) return hit; }
    return null;
  };
  const packages = RX_PACKAGES.map(p => ({ ...p, items: p.items.map(it => {
    const d = pick(it.match);
    return { ...it, drug: d ? { drug_id: d.id, name: d.name, unit: d.unit, route: d.route, high_alert: d.high_alert, narcotic: d.narcotic } : null,
      alt: it.alt ? (() => { const a = pick(it.alt); return a ? { drug_id: a.id, name: a.name, unit: a.unit, route: a.route, high_alert: a.high_alert, narcotic: a.narcotic } : null; })() : null };
  }) }));
  return { version: RX_PKG_VERSION, refs: RX_REFS, phases: RX_PHASE, packages };
}
/* Statistik pemakaian template & order milik pengguna (grafik) */
export async function myOrderStats(user) {
  const [byDay, topRx, topSvc, tpl] = await Promise.all([
    q(`SELECT d::date AS day, (SELECT count(*)::int FROM cws.prescription WHERE prescriber_id = $1 AND (created_at AT TIME ZONE 'Asia/Jakarta')::date = d::date) AS rx,
         (SELECT count(*)::int FROM cws.service_order WHERE requester_id = $1 AND (ordered_at AT TIME ZONE 'Asia/Jakarta')::date = d::date) AS svc
       FROM generate_series((now() AT TIME ZONE 'Asia/Jakarta')::date - 13, (now() AT TIME ZONE 'Asia/Jakarta')::date, interval '1 day') d ORDER BY d`, [user.id]),
    q(`SELECT pi.name, count(*)::int AS n FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id WHERE p.prescriber_id = $1 AND p.created_at > now() - interval '90 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, [user.id]),
    q(`SELECT i.name, count(*)::int AS n FROM cws.service_order_item i JOIN cws.service_order o ON o.id = i.order_id WHERE o.requester_id = $1 AND o.ordered_at > now() - interval '90 days' GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, [user.id]),
    q(`SELECT name, kind, use_count FROM cws.order_template WHERE owner_id = $1 ORDER BY use_count DESC LIMIT 8`, [user.id]),
  ]);
  const freqRx = await q(`SELECT d.id, d.name, d.form, d.unit, d.route, d.high_alert, d.narcotic, d.verified, count(*)::int AS n,
      mode() WITHIN GROUP (ORDER BY pi.signa) AS signa, mode() WITHIN GROUP (ORDER BY pi.qty) AS qty
    FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id JOIN cws.drug d ON d.id = pi.drug_id AND d.is_active
    WHERE p.prescriber_id = $1 AND p.created_at > now() - interval '90 days' AND p.status <> 'cancelled' GROUP BY d.id ORDER BY n DESC, d.name LIMIT 10`, [user.id]).catch(() => []);
  return { byDay, topRx, topSvc, templates: tpl, freqRx };
}

/* ================= Status / keputusan pasien ================= */
export async function setDischarge(user, encounterId, b) {
  const auth = await writable(user, encounterId, { allowClosed: false });
  const d = DISPO[b.disposition]; if (!d) throw new WlError('Pilih status pasien.');
  if (!isDoctor(user) && !user.group_is_system) throw new WlError('Status pasien ditetapkan oleh dokter/DPJP.', 403);
  const [dx, crit, rxOpen, detail] = await Promise.all([
    one(`SELECT id, code, display, kind FROM cws.diagnosis WHERE encounter_id = $1 AND rank = 'primary' AND status = 'active'`, [encounterId]),
    q(`SELECT 1 FROM cws.result r JOIN cws.service_order o ON o.id = r.order_id WHERE o.encounter_id = $1 AND r.critical AND r.critical_ack_at IS NULL AND r.status IN ('final','amended')`, [encounterId]),
    q(`SELECT number FROM cws.prescription WHERE encounter_id = $1 AND status = 'ordered' AND kind <> 'pulang'`, [encounterId]),
    encounterDetail(user, encounterId),
  ]);
  if (d.closes && !dx) throw new WlError('Diagnosa utama (ICD-10) wajib ada sebelum pasien dipulangkan (kelengkapan resume & klaim).', 409, { code: 'CWS-DX' });
  if (crit.length) throw new WlError('Masih ada nilai kritis yang belum dikonfirmasi. Konfirmasi di tab Penunjang lebih dulu.', 409, { code: 'CWS-CRIT' });
  if (['dirujuk', 'pindah_rs'].includes(b.disposition) && !txt(b.refer_to)) throw new WlError('Isi fasilitas tujuan rujukan.');
  /* v0.84.0: rujukan keluar wajib ringkasan (alasan, kondisi, terapi, pendamping) untuk surat rujukan */
  let referral = null;
  if (['dirujuk', 'pindah_rs'].includes(b.disposition)) { const r = referralInput(b); if (r.error) throw new WlError(r.error, 400, { field: r.field, code: 'CWS-REFER' }); referral = r.data; }
  /* v0.84.0: menutup episode dengan diagnosa utama "kerja" → DPJP mengonfirmasi sebagai diagnosa akhir (final) */
  const finalizeDx = d.closes && dx && dx.kind !== 'final';
  if (finalizeDx && !b.confirm_final_dx) throw new WlError(`Diagnosa utama ${dx.code} masih diagnosa kerja. Konfirmasi sebagai diagnosa akhir (final) sebelum menutup episode.`, 409, { code: 'CWS-DX-FINAL', diagnosis: { code: dx.code, display: dx.display } });
  if (b.disposition === 'kontrol' && !b.followup_date) throw new WlError('Isi tanggal kontrol.');
  // v0.81.3: Meninggal wajib waktu & sebab kematian, dan menandai master pasien (pendaftaran baru diblokir)
  let death = null;
  if (d.code === 'meninggal') { death = deathInput(b); if (death.error) throw new WlError(death.error, 400, { field: death.field, code: 'CWS-DEATH' }); }
  const warnings = rxOpen.length ? [`Resep belum diverifikasi farmasi: ${rxOpen.map(r => r.number).join(', ')}`] : [];
  // Rawat inap: resume pulang (AKP 5.1) sebaiknya final sebelum pasien keluar — wajib bila diaktifkan di Konfigurasi Pemulangan
  if (detail.type === 'RI' && d.closes && !['meninggal', 'melarikan_diri'].includes(d.code)) {
    const [sm, cfg] = await Promise.all([one(`SELECT status FROM dps.summary WHERE encounter_id = $1`, [encounterId]).catch(() => null), one(`SELECT config FROM dps.setting WHERE id = 1`).catch(() => null)]);
    if (!['FINAL', 'AMENDED'].includes(sm?.status)) {
      if (cfg?.config?.require_summary_before_discharge) throw new WlError('Resume pulang belum disahkan DPJP. Selesaikan di tahap Resume Pulang lebih dulu.', 409, { code: 'DPS-SUMMARY' });
      warnings.push('Resume pulang belum disahkan DPJP — selesaikan sebelum pasien meninggalkan ruangan (AKP 5.1).');
    }
  }
  const qs = [[`INSERT INTO cws.discharge (encounter_id, disposition, note, followup_date, refer_to, decided_by, decided_at, revoked_at, referral) VALUES ($1,$2,$3,$4,$5,$6,now(),NULL,$7)
      ON CONFLICT (encounter_id) DO UPDATE SET disposition = EXCLUDED.disposition, note = EXCLUDED.note, followup_date = EXCLUDED.followup_date, refer_to = EXCLUDED.refer_to,
        decided_by = EXCLUDED.decided_by, decided_at = now(), revoked_at = NULL, referral = EXCLUDED.referral`,
    [encounterId, d.code, death ? txt(`Meninggal ${death.at.toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })} WIB · sebab: ${death.cause}${txt(b.note) ? ` · ${txt(b.note)}` : ''}`, 1000) : txt(b.note, 1000),
      b.followup_date || null, txt(b.refer_to, 200) || null, user.id, referral ? JSON.stringify(referral) : null]]];
  if (finalizeDx) qs.push([`UPDATE cws.diagnosis SET kind = 'final' WHERE id = $1`, [dx.id]], ev(user.id, encounterId, auth.e.patient_id, 'diagnosis', dx.id, 'FINALIZE', { code: dx.code, on: 'discharge' }));
  // Sinkron ke status worklist (wl.encounter_state)
  const wlDispo = WL_DISPO[d.code];
  if (detail.type === 'RI') {
    qs.push([`INSERT INTO wl.encounter_state (encounter_id, discharge_plan, disposition, version, updated_by) VALUES ($1, $2, $3, 1, $4)
      ON CONFLICT (encounter_id) DO UPDATE SET discharge_plan = EXCLUDED.discharge_plan, disposition = EXCLUDED.disposition, version = wl.encounter_state.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [encounterId, d.closes, wlDispo, user.id]]);
  } else if (d.closes || d.code === 'mrs') {
    const svc = detail.type === 'IGD' ? (d.closes ? 'finished' : 'monitoring') : (d.closes ? 'done' : 'referred');
    qs.push([`INSERT INTO wl.encounter_state (encounter_id, service_status, disposition, version, updated_by) VALUES ($1,$2,$3,1,$4)
      ON CONFLICT (encounter_id) DO UPDATE SET service_status = EXCLUDED.service_status, disposition = EXCLUDED.disposition, version = wl.encounter_state.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [encounterId, svc, wlDispo, user.id]]);
    if (d.closes) {
      qs.push([`UPDATE reg.encounter SET status = 'finished', period_end = COALESCE(period_end, now()) WHERE encounter_id = $1 AND status <> 'finished'`, [encounterId]]);
      if (detail.type === 'RJ') qs.push([`UPDATE reg.queue_ticket SET status = 'done', completed_at = COALESCE(completed_at, now()) WHERE encounter_id = $1 AND status <> 'done'`, [encounterId]]);
    }
  }
  if (death) qs.push(markDeceasedQ(auth.e.patient_id, encounterId, death, user.id));
  if (d.closes) qs.unshift(...await dpjpForClosing(user, encounterId, !!b.assume_dpjp));
  qs.push(ev(user.id, encounterId, auth.e.patient_id, 'discharge', null, 'SET_DISPOSITION', { disposition: d.code, bpjs_cara_pulang: d.bpjs, hl7: d.hl7,
    ...(death ? { death_at: death.at.toISOString(), death_cause: death.cause } : {}) }));
  if (d.closes) qs.push(outbox('Encounter', 'encounter', encounterId, { resourceType: 'Encounter', status: detail.type === 'RI' ? 'in-progress' : 'finished',
    hospitalization: { dischargeDisposition: { system: 'http://terminology.hl7.org/CodeSystem/discharge-disposition', code: d.hl7, display: d.label } },
    diagnosis: dx?.code, period: { end: new Date().toISOString() } }, 'PUT'));
  await tx(qs);
  await audit(user.id, 'SET_DISPOSITION', { patientId: auth.e.patient_id, encounterId, resource: 'discharge', detail: { disposition: d.code } });
  return { ok: true, warnings, next: d.code === 'mrs' ? `/bed/permintaan?encounter=${encounterId}` : null };
}
export async function revokeDischarge(user, encounterId, reason) {
  const auth = await authorizeEncounter(user, encounterId);
  const c = await one(`SELECT * FROM cws.discharge WHERE encounter_id = $1 AND revoked_at IS NULL`, [encounterId]);
  if (!c) throw new WlError('Belum ada status pasien.', 404);
  /* v0.82.0: pembatalan status Meninggal hanya oleh petugas kedua — Rekam Medis, Administrator, atau dokter lain (bukan pemutus) — tanpa batas 24 jam bagi RM */
  if (c.disposition === 'meninggal') {
    const rm = !!user.group_is_system || user.group_kode === 'REKAM_MEDIS';
    if (!rm && !(isDoctor(user) && user.id !== c.decided_by)) throw new WlError('Pembatalan status Meninggal harus diverifikasi petugas kedua (Rekam Medis atau dokter lain), bukan oleh dokter yang menetapkannya.', 403, { code: 'CWS-DEATH-REVOKE' });
    if (txt(reason).length < 10) throw new WlError('Tuliskan alasan pembatalan status Meninggal (min. 10 karakter).');
    if (!rm && Date.now() - new Date(c.decided_at).getTime() > 24 * 3600e3) throw new WlError('Pembatalan status lebih dari 24 jam harus melalui Rekam Medis.', 409);
  } else if (Date.now() - new Date(c.decided_at).getTime() > 24 * 3600e3) throw new WlError('Pembatalan status lebih dari 24 jam harus melalui Rekam Medis.', 409);
  if (!txt(reason)) throw new WlError('Alasan pembatalan wajib diisi.');
  await tx([[`UPDATE cws.discharge SET revoked_at = now() WHERE encounter_id = $1`, [encounterId]],
    [`UPDATE reg.encounter SET status = 'in-progress', period_end = NULL WHERE encounter_id = $1 AND status = 'finished' AND NOT EXISTS (SELECT 1 FROM rwm.assignment a WHERE a.encounter_id = $1 AND a.status = 'released')`, [encounterId]],
    [`UPDATE wl.encounter_state SET service_status = CASE WHEN service_status IN ('finished','done') THEN 'monitoring' ELSE service_status END, disposition = NULL, discharge_plan = false, version = version + 1, updated_at = now(), updated_by = $2 WHERE encounter_id = $1`, [encounterId, user.id]],
    ...(c.disposition === 'meninggal' ? [unmarkDeceasedQ(auth.e.patient_id, encounterId, user.id)] : []),
    ev(user.id, encounterId, auth.e.patient_id, 'discharge', null, 'REVOKE_DISPOSITION', { reason: txt(reason, 300), was: c.disposition })]);
  return { ok: true };
}

/* Clinical Pathway: lihat lib/cp.js (CP Engine v0.59 — master, kelayakan, penjadwalan relatif, bukti otomatis, variance) */

/* ================= Master formularium & katalog ================= */
export async function listDrugs({ q: s = '' } = {}) {
  return q(`SELECT * FROM cws.drug WHERE ($1 = '' OR name ILIKE $2 OR code ILIKE $2 OR kfa_code ILIKE $2) ORDER BY is_active DESC, name LIMIT 500`, [txt(s, 60), `%${txt(s, 60)}%`]);
}
export async function saveDrug(user, b) {
  const code = txt(b.code, 30).toUpperCase(), name = txt(b.name, 200);
  if (!code || !name) throw new WlError('Kode dan nama obat wajib diisi.');
  const atc = txt(b.atc_code, 10).toUpperCase().replace(/\s+/g, '') || null;
  if (atc && !/^[A-Z]\d\d[A-Z][A-Z]\d\d$/.test(atc)) throw new WlError('Kode ATC harus level 5 (7 karakter), mis. N02BE01.', 400, { field: 'atc_code' });
  const pos = v => (v === '' || v == null ? null : num(v) > 0 ? num(v) : NaN);
  const dose = pos(b.dose_per_unit), maxq = pos(b.max_qty);
  if (Number.isNaN(dose) || Number.isNaN(maxq)) throw new WlError('Kekuatan per satuan dan batas jumlah harus angka positif.');
  const uom = dose ? (['g', 'mg', 'mcg', 'U', 'TU', 'MU', 'mmol', 'ml'].includes(b.dose_uom) ? b.dose_uom : 'mg') : null;
  const vals = [code, name, txt(b.form, 30), txt(b.strength, 40), txt(b.unit, 20), txt(b.route, 30), txt(b.kfa_code, 40) || null, !!b.high_alert, !!b.narcotic, !!b.fornas, b.is_active !== false, !!b.verified, txt(b.notes, 500), atc, dose, uom, maxq];
  if (b.id) await q(`UPDATE cws.drug SET code=$2, name=$3, form=$4, strength=$5, unit=$6, route=$7, kfa_code=$8, high_alert=$9, narcotic=$10, fornas=$11, is_active=$12, verified=$13, notes=$14,
      atc_code=$15, dose_per_unit=$16, dose_uom=$17, max_qty=$18, updated_at=now() WHERE id=$1`, [b.id, ...vals]);
  else await q(`INSERT INTO cws.drug (code, name, form, strength, unit, route, kfa_code, high_alert, narcotic, fornas, is_active, verified, notes, atc_code, dose_per_unit, dose_uom, max_qty)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`, vals)
    .catch(e => { if (e.code === '23505' || String(e.message).includes('unique')) throw new WlError('Kode obat sudah dipakai.', 409); throw e; });
  return { ok: true };
}
export async function saveService(user, b) {
  const code = txt(b.code, 30).toUpperCase(), name = txt(b.name, 200);
  if (!code || !name || !CATEGORY[b.category]) throw new WlError('Kode, nama, dan kategori wajib diisi.');
  await upsertServices([{ ...b, code, name }], b.source || 'RS');
  return { ok: true };
}

const SVC_COLS = ['code', 'category', 'group_name', 'name', 'loinc', 'loinc_display', 'result_type', 'unit', 'ref_low', 'ref_high', 'ref_text', 'crit_low', 'crit_high', 'specimen', 'specimen_code', 'is_active', 'verified', 'ref_ranges', 'sort', 'source'];
function cleanService(b, source) {
  const code = txt(b.code, 30).toUpperCase().replace(/\s+/g, '-'), name = txt(b.name, 200), category = String(b.category || '').toUpperCase();
  if (!code || !name || !CATEGORY[category]) throw new WlError(`Baris "${code || name || '?'}": kode, nama, dan kategori (${Object.keys(CATEGORY).join('/')}) wajib valid.`);
  const loinc = txt(b.loinc, 20) || null;
  if (loinc && !/^\d{1,7}-\d$/.test(loinc)) throw new WlError(`Baris ${code}: format LOINC tidak valid (contoh 718-7).`);
  const spc = txt(b.specimen_code, 20) || null;
  if (spc && !/^\d{6,18}$/.test(spc)) throw new WlError(`Baris ${code}: kode spesimen SNOMED CT harus angka.`);
  const rt = ['numeric', 'text', 'report'].includes(b.result_type) ? b.result_type : (b.unit ? 'numeric' : 'report');
  /* v0.84.0: rujukan per jenis kelamin/umur — hanya diubah bila dikirim (impor tanpa kolom ini tidak menghapus yang ada); teks kosong = hapus */
  let ranges = null;
  if (b.ref_ranges_text !== undefined) { const p = parseRanges(b.ref_ranges_text); if (p.error) throw new WlError(`${code}: ${p.error}`, 400, { field: 'ref_ranges_text' }); ranges = p.rows; }
  return { code, category, group_name: txt(b.group_name, 60), name, loinc, loinc_display: txt(b.loinc_display, 200) || null, result_type: rt, unit: txt(b.unit, 20),
    ref_low: num(b.ref_low), ref_high: num(b.ref_high), ref_text: txt(b.ref_text, 60), crit_low: num(b.crit_low), crit_high: num(b.crit_high), specimen: txt(b.specimen, 40),
    specimen_code: spc, is_active: b.is_active !== false && String(b.is_active).toLowerCase() !== 'false' && b.is_active !== '0', verified: b.verified === true || String(b.verified).toLowerCase() === 'true' || b.verified === '1',
    ref_ranges: ranges, sort: Number(b.sort) || 0, source: ['SATUSEHAT', 'RS', 'SIMRS', 'CONTOH'].includes(String(b.source || source).toUpperCase()) ? String(b.source || source).toUpperCase() : 'RS' };
}
async function upsertServices(rows, source) {
  const clean = rows.map(r => cleanService(r, source));
  const dup = clean.map(r => r.code).filter((c, i, a) => a.indexOf(c) !== i);
  if (dup.length) throw new WlError(`Kode ganda dalam data: ${[...new Set(dup)].slice(0, 5).join(', ')}`);
  const set = SVC_COLS.filter(c => c !== 'code').map(c => (c === 'ref_ranges' ? `ref_ranges = COALESCE(EXCLUDED.ref_ranges, cws.service.ref_ranges)` : `${c} = EXCLUDED.${c}`)).join(', ');
  const r = await q(`INSERT INTO cws.service (${SVC_COLS.join(', ')}, updated_at)
    SELECT ${SVC_COLS.join(', ')}, now() FROM jsonb_to_recordset($1::jsonb) AS x(code text, category text, group_name text, name text, loinc text, loinc_display text, result_type text, unit text,
      ref_low numeric, ref_high numeric, ref_text text, crit_low numeric, crit_high numeric, specimen text, specimen_code text, is_active boolean, verified boolean, ref_ranges jsonb, sort int, source text)
    ON CONFLICT (code) DO UPDATE SET ${set}, updated_at = now() RETURNING (xmax = 0) AS inserted`, [JSON.stringify(clean)]);
  return { inserted: r.filter(x => x.inserted).length, updated: r.filter(x => !x.inserted).length };
}
/* Impor katalog dari referensi SATUSEHAT (Master LOINC Lab/Radiologi Kemenkes) atau data SIMRS/RS — upsert per kode */
export async function importServices(user, b) {
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 5000) : [];
  if (!rows.length) throw new WlError('Tidak ada baris untuk diimpor.');
  const res = await upsertServices(rows, b.source || 'RS');
  await audit(user.id, 'CATALOG_IMPORT', { resource: 'cws.service', detail: { ...res, source: b.source || 'RS', rows: rows.length } });
  return res;
}
export const specimenTypes = () => q(`SELECT * FROM cws.specimen_type WHERE is_active ORDER BY sort, display_id`);
export async function saveSpecimen(b) {
  const code = txt(b.code, 20); if (!/^\d{6,18}$/.test(code) || !txt(b.display_id)) throw new WlError('Kode SNOMED CT (angka) dan nama spesimen wajib diisi.');
  await q(`INSERT INTO cws.specimen_type (code, display, display_id, container, verified) VALUES ($1,$2,$3,$4,$5)
    ON CONFLICT (code) DO UPDATE SET display = EXCLUDED.display, display_id = EXCLUDED.display_id, container = EXCLUDED.container, verified = EXCLUDED.verified`,
  [code, txt(b.display, 200) || txt(b.display_id, 200), txt(b.display_id, 200), txt(b.container, 60), !!b.verified]);
  return { ok: true };
}
/* Lookup terminologi dari CTS (rilis LOINC / SNOMED CT resmi yang diimpor di Clinical Terminology) */
export async function lookupTerm(system, term) {
  const sys = system === 'SNOMED' ? 'SNOMED' : 'LOINC'; const t = txt(term, 60);
  if (t.length < 2) return { rows: [], loaded: true };
  const loaded = !!(await one(`SELECT 1 FROM cts_concepts WHERE system_code = $1 LIMIT 1`, [sys]));
  if (!loaded) return { rows: [], loaded: false };
  const rows = await q(`SELECT code, display, properties FROM cts_concepts WHERE system_code = $1 AND status = 'active' AND (code ILIKE $2 OR display ILIKE $3)
    ORDER BY code ILIKE $2 DESC, length(display) LIMIT 25`, [sys, `${t.replace(/[%_]/g, '')}%`, `%${t}%`]);
  return { rows, loaded: true };
}

export { WlError };
