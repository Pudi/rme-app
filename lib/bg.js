import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { writable, addVital, DISPO } from './cws';
import { COMPONENT, BLOOD_PRIORITY, DIET_FORMS, DIET_TYPE, ROUTES, MEAL, nextMeal, todayWib, REACTION_SIGNS } from './bg-const';

/* Pelayanan Darah (BDRS/TTD) & Pelayanan Gizi (Order Diet) — terintegrasi EHR/SOAP.
   Data yang sudah ada dipakai ulang (bukan diinput ulang): diagnosa, hasil lab (Hb/Hct/Trombosit/PT), alergi makanan, skrining gizi MST,
   BB/TB dari TTV, persetujuan transfusi (DCMS), dan TTV transfusi tersimpan sebagai TTV/EWS biasa. */

export const MENU_BG = { darah: 'svc.penunjang_medis.darah', gizi: 'svc.penunjang_medis.gizi' };
const txt = (v, n = 1000) => String(v ?? '').trim().slice(0, n);
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const isDoctor = u => /^(DOKTER|PPDS)/.test(u.group_kode || '');
const isGizi = u => /GIZI|DIETISIEN/.test(u.group_kode || '');
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const outbox = (resourceType, localType, localId, payload) =>
  [`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
    VALUES ($1,$2,$3,'POST',$1,$4,$5) ON CONFLICT (idempotency_key) DO NOTHING`, [resourceType, localType, localId, `${localType}:${localId}:POST:${Date.now()}`, JSON.stringify(payload)]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
const notifyGroup = (kodes, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT u.id, $2, $3, $4 FROM users u JOIN user_groups g ON g.id = u.group_id
  WHERE g.kode = ANY($1) AND u.active`, [kodes, level, title, message]];
const dpjpOf = encId => one(`SELECT user_id FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`, [encId]);
const LOC = `LEFT JOIN LATERAL (SELECT w.name AS ward, rm.code AS room, bd.label AS bed FROM rwm.assignment a JOIN rwm.bed bd USING (bed_id) JOIN rwm.room rm ON rm.room_id = bd.room_id
  JOIN rwm.ward w ON w.ward_id = rm.ward_id WHERE a.encounter_id = x.encounter_id AND a.status = 'active' ORDER BY a.started_at DESC LIMIT 1) loc ON true`;
const PT = `p.full_name, p.mrn, p.birth_date, p.gender_code, e.encounter_number, e.encounter_class`;

/* ================= Konteks pengisian (prefill, tanpa input ulang) ================= */
const LAB = { hb: 'PK-HB', hct: 'PK-HCT', plt: 'PK-PLT', pt: 'PK-PT', aptt: 'PK-APTT' };
async function latestLabs(patientId) {
  const rows = await q(`SELECT DISTINCT ON (i.service_code) i.service_code, r.value_num, r.unit, r.flag, COALESCE(r.validated_at, r.created_at) AS at FROM cws.result r
    JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
    WHERE o.patient_id = $1 AND i.service_code = ANY($2) AND r.status IN ('final','amended','preliminary') AND r.value_num IS NOT NULL
    ORDER BY i.service_code, COALESCE(r.validated_at, r.created_at) DESC`, [patientId, Object.values(LAB)]);
  const by = Object.fromEntries(rows.map(r => [r.service_code, r]));
  return Object.fromEntries(Object.entries(LAB).map(([k, c]) => [k, by[c] ? { v: Number(by[c].value_num), unit: by[c].unit, flag: by[c].flag, at: by[c].at, src: 'lab' } : null]));
}
async function transfusionConsent(encounterId) {
  return one(`SELECT r.consent_id, r.consent_number, r.decision_status, r.lifecycle_status, r.verification_status, r.finalized_at FROM dcms.consent_record r
    JOIN dcms.consent_template_version v ON v.template_version_id = r.template_version_id JOIN dcms.consent_template t ON t.template_id = v.template_id
    WHERE r.encounter_id = $1 AND (t.template_code = 'SC-TRANSFUSI' OR r.procedure_label ILIKE '%transfusi%') AND r.lifecycle_status <> 'DRAFT'
    ORDER BY r.created_at DESC LIMIT 1`, [encounterId]).catch(() => null);
}
const consentOk = c => !!c && c.decision_status === 'ACCEPTED' && c.lifecycle_status === 'ACTIVE' && c.verification_status === 'VALID';

export async function context(user, encounterId, kind) {
  const { e } = await authorizeEncounter(user, encounterId);
  const pid = e.patient_id;
  const [pat, dx, allergies, vit, mst] = await Promise.all([
    one(`SELECT full_name, gender_code, birth_date FROM reg.patient WHERE patient_id = $1`, [pid]),
    q(`SELECT code, display, rank FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND COALESCE(code_system, 'ICD-10') <> 'ICD-9-CM' ORDER BY rank = 'primary' DESC, created_at`, [encounterId]).catch(() => []),
    q(`SELECT substance, reaction, severity, category FROM cws.allergy WHERE patient_id = $1 AND status = 'active' AND category IN ('makanan','obat','nka') ORDER BY category`, [pid]),
    one(`SELECT (SELECT weight FROM cws.vital_sign WHERE patient_id = $1 AND weight IS NOT NULL AND status = 'final' ORDER BY measured_at DESC LIMIT 1) AS weight,
      (SELECT height FROM cws.vital_sign WHERE patient_id = $1 AND height IS NOT NULL AND status = 'final' ORDER BY measured_at DESC LIMIT 1) AS height`, [pid]),
    one(`SELECT score, level, summary, finalized_at FROM cws.assessment WHERE encounter_id = $1 AND form_code = 'GIZI' AND status IN ('final','amended') ORDER BY created_at DESC LIMIT 1`, [encounterId]).catch(() => null),
  ]);
  const base = { patient: pat, diagnoses: dx, me: { doctor: isDoctor(user), gizi: isGizi(user) } };
  if (kind === 'blood') {
    const [labs, prev, consent] = await Promise.all([latestLabs(pid),
      q(`SELECT r.number, r.created_at, COALESCE(r.lab_abo, r.abo) AS abo, COALESCE(r.lab_rh, r.rh) AS rh, r.lab_abo IS NOT NULL AS lab_confirmed,
           (SELECT count(*)::int FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'transfused') AS units,
           (SELECT array_agg(DISTINCT u.reaction) FROM cws.blood_unit u WHERE u.request_id = r.id AND u.reaction IN ('mild','severe')) AS reactions
         FROM cws.blood_request r WHERE r.patient_id = $1 AND r.status NOT IN ('cancelled') ORDER BY r.created_at DESC LIMIT 20`, [pid]),
      transfusionConsent(encounterId)]);
    const typed = prev.find(p => p.lab_confirmed) || prev.find(p => p.abo);
    return { ...base, labs, blood_type: typed ? { abo: typed.abo, rh: typed.rh, confirmed: typed.lab_confirmed, from: typed.number } : null,
      history: { requests: prev.length, units: prev.reduce((a, p) => a + p.units, 0), reactions: prev.filter(p => p.reactions?.length).map(p => ({ number: p.number, kinds: p.reactions })) },
      consent: consent ? { ...consent, ok: consentOk(consent) } : null,
      active: await q(`SELECT number, components, status FROM cws.blood_request WHERE encounter_id = $1 AND status IN ('requested','received','processing','ready','issued','transfusing')`, [encounterId]) };
  }
  const active = await one(`SELECT * FROM cws.diet_order WHERE encounter_id = $1 AND status IN ('ordered','verified')`, [encounterId]);
  const bmi = vit?.weight && vit?.height ? Math.round((Number(vit.weight) / (Number(vit.height) / 100) ** 2) * 10) / 10 : null;
  return { ...base, food_allergies: allergies.filter(a => a.category === 'makanan'), nka: allergies.some(a => a.category === 'nka'), anthropometry: { ...vit, bmi },
    screening: mst, active, next_meal: nextMeal() };
}

/* ================= Data EHR (satu episode) ================= */
const BLOOD_SEL = `SELECT x.*, ${PT}, ru.nama AS requester_name, rb.nama AS received_by_name, su.nama AS sample_taken_by_name, loc.ward, loc.room, loc.bed,
    COALESCE((SELECT json_agg(json_build_object('id', u.id, 'component', u.component, 'bag_no', u.bag_no, 'abo', u.abo, 'rh', u.rh, 'volume_ml', u.volume_ml, 'expiry_date', u.expiry_date, 'source', u.source,
      'crossmatch', u.crossmatch, 'crossmatch_method', u.crossmatch_method, 'crossmatch_at', u.crossmatch_at, 'crossmatch_by_name', cu.nama, 'status', u.status, 'issued_at', u.issued_at, 'ward_receiver', u.ward_receiver,
      'started_at', u.started_at, 'second_checker', u.second_checker, 'ended_at', u.ended_at, 'volume_given_ml', u.volume_given_ml, 'reaction', u.reaction, 'reaction_signs', u.reaction_signs,
      'reaction_action', u.reaction_action, 'return_reason', u.return_reason,
      'obs', COALESCE((SELECT json_agg(json_build_object('phase', o.phase, 'at', o.recorded_at, 'by', ou.nama, 'note', o.note, 'sbp', v.sbp, 'dbp', v.dbp, 'hr', v.hr, 'rr', v.rr, 'temp', v.temp, 'spo2', v.spo2, 'ews', v.ews_score)
        ORDER BY o.recorded_at) FROM cws.transfusion_obs o LEFT JOIN cws.vital_sign v ON v.id = o.vital_id LEFT JOIN users ou ON ou.id = o.recorded_by WHERE o.unit_id = u.id), '[]'))
      ORDER BY u.created_at) FROM cws.blood_unit u LEFT JOIN users cu ON cu.id = u.crossmatch_by WHERE u.request_id = x.id), '[]') AS units
  FROM cws.blood_request x JOIN reg.patient p ON p.patient_id = x.patient_id JOIN reg.encounter e ON e.encounter_id = x.encounter_id
  LEFT JOIN users ru ON ru.id = x.requester_id LEFT JOIN users rb ON rb.id = x.received_by LEFT JOIN users su ON su.id = x.sample_taken_by ${LOC}`;
const DIET_SEL = `SELECT x.*, to_char(x.start_date, 'YYYY-MM-DD') AS start_day, ${PT}, ru.nama AS requester_name, vu.nama AS verified_by_name, stu.nama AS stopped_by_name, loc.ward, loc.room, loc.bed`;
const DIET_FROM = `FROM cws.diet_order x JOIN reg.patient p ON p.patient_id = x.patient_id JOIN reg.encounter e ON e.encounter_id = x.encounter_id
  LEFT JOIN users ru ON ru.id = x.requester_id LEFT JOIN users vu ON vu.id = x.verified_by LEFT JOIN users stu ON stu.id = x.stopped_by ${LOC}`;

export async function encounterData(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  const [blood, diets, meals] = await Promise.all([
    q(`${BLOOD_SEL} WHERE x.encounter_id = $1 ORDER BY x.created_at DESC`, [encounterId]),
    q(`${DIET_SEL} ${DIET_FROM} WHERE x.encounter_id = $1 ORDER BY x.created_at DESC LIMIT 20`, [encounterId]),
    q(`SELECT m.*, du.nama AS delivered_by_name, iu.nama AS intake_by_name FROM cws.diet_meal m LEFT JOIN users du ON du.id = m.delivered_by LEFT JOIN users iu ON iu.id = m.intake_by
       WHERE m.encounter_id = $1 AND m.service_date >= (now() AT TIME ZONE 'Asia/Jakarta')::date - 2 ORDER BY m.service_date DESC, m.id`, [encounterId]),
  ]);
  return { blood, diets, meals, today: todayWib(), me: { doctor: isDoctor(user), gizi: isGizi(user) } };
}

/* ================= Permintaan darah ================= */
export async function createBlood(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  if (!isDoctor(user)) throw new WlError('Permintaan darah dibuat & ditandatangani oleh dokter (Permenkes 91/2015). Perawat dapat mencatat pengambilan sampel & monitoring transfusi.', 403, { code: 'BG-DOCTOR' });
  if (b.idempotency_key) { const ex = await one(`SELECT id, number FROM cws.blood_request WHERE idempotency_key = $1`, [txt(b.idempotency_key, 90)]); if (ex) return ex; }
  const comps = (Array.isArray(b.components) ? b.components : []).map(c => ({ code: String(c.code), units: Math.round(num(c.units) || 0), volume_ml: num(c.volume_ml) })).filter(c => COMPONENT[c.code] && c.units > 0);
  if (!comps.length) throw new WlError('Pilih minimal satu komponen darah beserta jumlah kantong.', 400, { field: 'components' });
  if (comps.some(c => c.units > 10)) throw new WlError('Jumlah kantong per komponen maksimal 10.', 400, { field: 'components' });
  const priority = BLOOD_PRIORITY[b.priority] ? b.priority : 'biasa';
  const needed = b.needed_at ? new Date(b.needed_at) : null;
  if (priority === 'terencana' && (!needed || Number.isNaN(needed.getTime()))) throw new WlError('Isi tanggal & jam darah dibutuhkan untuk permintaan terencana.', 400, { field: 'needed_at' });
  if (!txt(b.indication)) throw new WlError('Indikasi transfusi wajib diisi.', 400, { field: 'indication' });
  if (priority === 'darurat' && !txt(b.emergency_reason)) throw new WlError('Permintaan darurat (tanpa uji silang lengkap) wajib menyebut alasan & tanggung jawab DPJP.', 400, { field: 'emergency_reason' });
  const abo = ['A', 'B', 'AB', 'O'].includes(b.abo) ? b.abo : null; const rh = ['POS', 'NEG'].includes(b.rh) ? b.rh : null;
  // Cegah permintaan ganda: komponen sama masih berjalan di episode ini
  const running = await q(`SELECT number, components FROM cws.blood_request WHERE encounter_id = $1 AND status IN ('requested','received','processing','ready','issued')`, [encounterId]);
  const dup = running.filter(r => r.components.some(c => comps.some(k => k.code === c.code)));
  if (dup.length && !b.confirm_duplicate) throw new WlError(`Masih ada permintaan berjalan untuk komponen yang sama: ${dup.map(r => r.number).join(', ')}. Konfirmasi bila memang menambah.`, 409, { code: 'BG-DUP', duplicates: dup.map(r => r.number) });
  // Hasil lab diambil dari sistem (bukan diketik ulang); nilai manual hanya bila belum ada hasil
  const labs = await latestLabs(e.patient_id);
  const man = b.pre_lab_manual || {};
  for (const k of Object.keys(LAB)) if (!labs[k] && num(man[k]) != null) labs[k] = { v: num(man[k]), src: 'manual', at: new Date().toISOString() };
  const consent = await transfusionConsent(encounterId);
  const pr = await one(`SELECT gender_code FROM reg.patient WHERE patient_id = $1`, [e.patient_id]);
  const history = { prev_transfusion: b.history?.prev_transfusion === true, prev_reaction: b.history?.prev_reaction === true, reaction_note: txt(b.history?.reaction_note, 300),
    pregnancy: pr?.gender_code === 'female' ? txt(b.history?.pregnancy, 120) : '' };
  const id = randomUUID();
  const dx = await q(`SELECT code, display FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' ORDER BY rank = 'primary' DESC LIMIT 3`, [encounterId]).catch(() => []);
  const qs = [[`INSERT INTO cws.blood_request (id, number, encounter_id, patient_id, priority, needed_at, abo, rh, components, indication, diagnosis, pre_lab, history, consent_ref, emergency_reason, requester_id, idempotency_key)
      VALUES ($1, 'BDR-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('cws.blood_seq')::text, 5, '0'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
    [id, encounterId, e.patient_id, priority, needed ? needed.toISOString() : null, abo, rh, JSON.stringify(comps), txt(b.indication, 1000), dx.map(d => `${d.code} ${d.display}`).join('; ') || null,
      JSON.stringify(labs), JSON.stringify(history), consent ? JSON.stringify({ ...consent, ok: consentOk(consent) }) : null, priority === 'darurat' ? txt(b.emergency_reason, 500) : null, user.id, b.idempotency_key ? txt(b.idempotency_key, 90) : null]],
  ev(user.id, encounterId, e.patient_id, 'blood_request', id, 'ORDER', { components: comps, priority }),
  outbox('ServiceRequest', 'blood_request', id, { resourceType: 'ServiceRequest', status: 'active', intent: 'original-order', priority: { darurat: 'stat', cito: 'urgent' }[priority] || 'routine',
    category: [{ coding: [{ system: 'http://snomed.info/sct', code: '116859006', display: 'Transfusion of blood product' }] }], subject: e.patient_id, encounter: encounterId,
    code: { text: comps.map(c => `${COMPONENT[c.code].name} ${c.units} kantong`).join(', ') }, reasonCode: [{ text: txt(b.indication, 300) }] })];
  if (['cito', 'darurat'].includes(priority)) qs.push(notifyGroup(['TTD'], 'danger', `Permintaan darah ${priority.toUpperCase()}`, `${comps.map(c => `${COMPONENT[c.code].short} ${c.units}`).join(', ')} — segera proses di Bank Darah.`));
  await tx(qs);
  await audit(user.id, 'BLOOD_ORDER', { patientId: e.patient_id, encounterId, resource: 'blood_request' });
  return one(`SELECT id, number FROM cws.blood_request WHERE id = $1`, [id]);
}

const ABO_RBC = { O: ['O'], A: ['A', 'O'], B: ['B', 'O'], AB: ['AB', 'A', 'B', 'O'] }; // donor yang boleh untuk sel darah merah
const ABO_PLASMA = { O: ['O', 'A', 'B', 'AB'], A: ['A', 'AB'], B: ['B', 'AB'], AB: ['AB'] };
const RBC = ['PRC', 'PRC_LD', 'WE', 'WB'];
const PLASMA = ['FFP', 'CRYO'];
function syncStatus(reqId) {
  // status permintaan mengikuti status kantong (tanpa mengubah status akhir manual)
  return [`UPDATE cws.blood_request r SET updated_at = now(), status = CASE
      WHEN EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'transfusing') THEN 'transfusing'
      WHEN EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'issued') THEN 'issued'
      WHEN EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'ready') AND
        (SELECT count(*) FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status IN ('ready','issued','transfusing','transfused')) >= (SELECT COALESCE(sum((c->>'units')::int), 0) FROM jsonb_array_elements(r.components) c) THEN 'ready'
      WHEN EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'transfused')
        AND NOT EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status IN ('ready','issued','transfusing')) AND r.status IN ('transfusing','issued') THEN 'completed'
      WHEN EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id) THEN CASE WHEN r.status IN ('completed') THEN r.status ELSE 'processing' END
      ELSE r.status END,
    completed_at = CASE WHEN r.completed_at IS NULL AND NOT EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status IN ('ready','issued','transfusing'))
      AND EXISTS (SELECT 1 FROM cws.blood_unit u WHERE u.request_id = r.id AND u.status = 'transfused') AND r.status IN ('transfusing','issued') THEN now() ELSE r.completed_at END
    WHERE r.id = $1 AND r.status NOT IN ('cancelled','rejected','completed')`, [reqId]];
}

/* Aksi unit Bank Darah (TTD): terima sampel, tolak, uji silang (tambah kantong), serahkan, kembalikan */
export async function bloodBankAction(user, id, b) {
  const r = await one(`SELECT * FROM cws.blood_request WHERE id = $1`, [id]);
  if (!r) throw new WlError('Permintaan tidak ditemukan.', 404);
  if (['cancelled', 'rejected', 'completed'].includes(r.status) && b.action !== 'note') throw new WlError('Permintaan sudah selesai/dibatalkan.', 409);
  const qs = []; let warn = null;
  if (b.action === 'receive') {
    if (r.status !== 'requested') throw new WlError('Sampel sudah diterima.', 409);
    if (b.identity_ok !== true) throw new WlError('Pastikan identitas pada sampel & formulir cocok (minimal 2 identitas: nama & tanggal lahir/No. RM).', 400, { field: 'identity_ok' });
    const abo = ['A', 'B', 'AB', 'O'].includes(b.lab_abo) ? b.lab_abo : null; const rh = ['POS', 'NEG'].includes(b.lab_rh) ? b.lab_rh : null;
    if (!abo || !rh) throw new WlError('Isi hasil pemeriksaan golongan darah & rhesus pasien.', 400, { field: 'lab_abo' });
    if (r.abo && (r.abo !== abo || (r.rh && r.rh !== rh))) {
      warn = `Golongan darah hasil periksa (${abo} ${rh === 'POS' ? '+' : '−'}) berbeda dengan yang ditulis peminta (${r.abo}${r.rh ? (r.rh === 'POS' ? ' +' : ' −') : ''}).`;
      qs.push(notify(r.requester_id, 'warning', `Perbedaan golongan darah ${r.number}`, warn));
    }
    qs.push([`UPDATE cws.blood_request SET status = 'received', received_by = $2, received_at = now(), lab_abo = $3, lab_rh = $4, lab_note = $5,
      sample_taken_at = COALESCE(sample_taken_at, now()), updated_at = now() WHERE id = $1`, [id, user.id, abo, rh, txt(b.note, 500) || warn]]);
  } else if (b.action === 'reject') {
    if (!txt(b.reason)) throw new WlError('Alasan penolakan sampel wajib diisi.', 400, { field: 'reason' });
    if (!['requested', 'received'].includes(r.status)) throw new WlError('Hanya sampel yang belum diproses yang dapat ditolak.', 409);
    qs.push([`UPDATE cws.blood_request SET status = 'rejected', reject_reason = $2, updated_at = now() WHERE id = $1`, [id, txt(b.reason, 300)]],
      notify(r.requester_id, 'danger', `Sampel darah ditolak — ${r.number}`, `${txt(b.reason, 200)}. Ambil sampel ulang & kirim kembali.`));
  } else if (b.action === 'crossmatch') {
    const emergencyFirst = r.status === 'requested' && r.priority === 'darurat'; // darurat: darah O dapat dikeluarkan sebelum sampel diperiksa
    if (!emergencyFirst && !['received', 'processing', 'ready', 'issued', 'transfusing'].includes(r.status)) throw new WlError('Terima sampel & periksa golongan darah pasien terlebih dahulu.', 409);
    if (emergencyFirst) qs.push([`UPDATE cws.blood_request SET status = 'received', received_by = $2, received_at = now(), updated_at = now() WHERE id = $1`, [id, user.id]]);
    const comp = COMPONENT[b.component] ? b.component : null;
    if (!comp || !r.components.some(c => c.code === comp)) throw new WlError('Komponen tidak sesuai permintaan.', 400, { field: 'component' });
    const bag = txt(b.bag_no, 40).toUpperCase();
    if (!bag) throw new WlError('Nomor kantong wajib diisi.', 400, { field: 'bag_no' });
    const abo = ['A', 'B', 'AB', 'O'].includes(b.abo) ? b.abo : null; const rh = ['POS', 'NEG'].includes(b.rh) ? b.rh : null;
    if (!abo || !rh) throw new WlError('Isi golongan darah & rhesus kantong.', 400, { field: 'abo' });
    const exp = b.expiry_date && /^\d{4}-\d{2}-\d{2}$/.test(b.expiry_date) ? b.expiry_date : null;
    if (!exp) throw new WlError('Tanggal kedaluwarsa kantong wajib diisi.', 400, { field: 'expiry_date' });
    if (exp < todayWib()) throw new WlError('Kantong sudah kedaluwarsa — tidak boleh dikeluarkan.', 400, { field: 'expiry_date' });
    const pAbo = r.lab_abo || r.abo;
    if (!pAbo && RBC.includes(comp) && abo !== 'O') throw new WlError('Golongan darah pasien belum diketahui — sel darah merah darurat harus golongan O.', 400, { field: 'abo', code: 'BG-ABO' });
    if (pAbo && RBC.includes(comp) && !ABO_RBC[pAbo].includes(abo)) throw new WlError(`Golongan kantong ${abo} TIDAK kompatibel untuk sel darah merah pasien golongan ${pAbo}.`, 400, { field: 'abo', code: 'BG-ABO' });
    if (pAbo && PLASMA.includes(comp) && !ABO_PLASMA[pAbo].includes(abo)) throw new WlError(`Plasma golongan ${abo} TIDAK kompatibel untuk pasien golongan ${pAbo}.`, 400, { field: 'abo', code: 'BG-ABO' });
    if ((r.lab_rh || r.rh) === 'NEG' && rh === 'POS' && RBC.includes(comp) && !txt(b.rh_reason)) throw new WlError('Pasien Rh negatif menerima darah Rh positif: isi alasan & persetujuan dokter.', 400, { field: 'rh_reason', code: 'BG-RH' });
    const xm = ['compatible', 'incompatible', 'not_done'].includes(b.crossmatch) ? b.crossmatch : 'compatible';
    if (xm === 'not_done' && r.priority !== 'darurat') throw new WlError('Uji silang hanya boleh dilewati pada permintaan darurat.', 400, { field: 'crossmatch' });
    const want = r.components.find(c => c.code === comp).units;
    const have = await one(`SELECT count(*)::int AS n FROM cws.blood_unit WHERE request_id = $1 AND component = $2 AND status NOT IN ('returned','discarded')`, [id, comp]);
    if (xm !== 'incompatible' && have.n >= want && !b.confirm_extra) throw new WlError(`Jumlah kantong ${COMPONENT[comp].short} sudah memenuhi permintaan (${want}).`, 409, { code: 'BG-FULL' });
    qs.push([`INSERT INTO cws.blood_unit (request_id, encounter_id, component, bag_no, abo, rh, volume_ml, expiry_date, source, crossmatch, crossmatch_method, crossmatch_by, status, return_reason)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) ON CONFLICT (request_id, bag_no) DO NOTHING`,
    [id, r.encounter_id, comp, bag, abo, rh, num(b.volume_ml), exp, txt(b.source, 80) || null, xm, txt(b.method, 30) || null, user.id,
      xm === 'incompatible' ? 'returned' : 'ready', xm === 'incompatible' ? 'Inkompatibel pada uji silang — tidak dikeluarkan' : (txt(b.rh_reason, 300) ? `Rh override: ${txt(b.rh_reason, 300)}` : null)]]);
    qs.push(syncStatus(id));
  } else if (b.action === 'issue') {
    const ids = Array.isArray(b.unit_ids) ? b.unit_ids.map(String) : [];
    if (!ids.length) throw new WlError('Pilih kantong yang diserahkan.');
    if (!txt(b.ward_receiver)) throw new WlError('Nama petugas ruangan penerima wajib diisi (serah terima).', 400, { field: 'ward_receiver' });
    const units = await q(`SELECT id FROM cws.blood_unit WHERE request_id = $1 AND id::text = ANY($2) AND status = 'ready'`, [id, ids]);
    if (units.length !== ids.length) throw new WlError('Sebagian kantong tidak siap diserahkan.', 409);
    const c = await transfusionConsent(r.encounter_id);
    if (!consentOk(c) && r.priority !== 'darurat') warn = 'Persetujuan transfusi (DCMS) belum valid — pastikan persetujuan ditandatangani sebelum transfusi dimulai.';
    qs.push([`UPDATE cws.blood_unit SET status = 'issued', issued_at = now(), issued_by = $3, ward_receiver = $4 WHERE request_id = $1 AND id::text = ANY($2)`, [id, ids, user.id, txt(b.ward_receiver, 120)]]);
    qs.push(syncStatus(id));
    qs.push(notify(r.requester_id, 'info', `Darah siap di ruangan — ${r.number}`, `${ids.length} kantong diserahkan ke ${txt(b.ward_receiver, 80)}. Transfusi dimulai ≤ 30 menit; catat monitoring di EHR.`));
  } else if (b.action === 'return') {
    const u = await one(`SELECT * FROM cws.blood_unit WHERE id = $1 AND request_id = $2`, [b.unit_id, id]);
    if (!u || !['ready', 'issued'].includes(u.status)) throw new WlError('Kantong tidak dapat dikembalikan.', 409);
    if (!txt(b.reason)) throw new WlError('Alasan pengembalian/pemusnahan wajib diisi.', 400, { field: 'reason' });
    qs.push([`UPDATE cws.blood_unit SET status = $2, return_reason = $3 WHERE id = $1`, [u.id, b.discard ? 'discarded' : 'returned', txt(b.reason, 300)]], syncStatus(id));
  } else throw new WlError('Aksi tidak dikenal.');
  qs.push(ev(user.id, r.encounter_id, r.patient_id, 'blood_request', id, `BDRS_${String(b.action).toUpperCase()}`, { unit: b.bag_no || b.unit_id || null }));
  await tx(qs);
  await audit(user.id, `BDRS_${String(b.action).toUpperCase()}`, { patientId: r.patient_id, encounterId: r.encounter_id, resource: 'blood_request' });
  return { ok: true, warning: warn };
}

/* Aksi ruangan (EHR): sampel diambil, batal, mulai/monitoring/selesai/reaksi transfusi */
const VKEYS = ['sbp', 'dbp', 'hr', 'rr', 'temp', 'spo2'];
async function vitalFor(user, encounterId, b, note) {
  const v = Object.fromEntries(VKEYS.map(k => [k, b.vitals?.[k]]));
  if (!VKEYS.some(k => num(v[k]) != null)) throw new WlError('Isi tanda vital (minimal TD, nadi, suhu) untuk monitoring transfusi.', 400, { field: 'vitals' });
  const r = await addVital(user, encounterId, { ...v, note }); // tersimpan sebagai TTV biasa → grafik TTV & EWS ikut terhitung
  return r.id;
}
export async function wardBloodAction(user, id, b) {
  const r = await one(`SELECT * FROM cws.blood_request WHERE id = $1`, [id]);
  if (!r) throw new WlError('Permintaan tidak ditemukan.', 404);
  const { e } = await authorizeEncounter(user, r.encounter_id);
  const qs = []; const a = String(b.action || '');
  if (a === 'sample') {
    if (r.status !== 'requested') throw new WlError('Sampel sudah diterima Bank Darah.', 409);
    if (b.identity_ok !== true) throw new WlError('Konfirmasi identifikasi pasien (gelang & 2 identitas) sebelum mengambil sampel.', 400, { field: 'identity_ok' });
    qs.push([`UPDATE cws.blood_request SET sample_taken_at = now(), sample_taken_by = $2, sample_checker = $3, updated_at = now() WHERE id = $1`, [id, user.id, txt(b.checker, 120) || null]]);
  } else if (a === 'cancel') {
    if (!['requested', 'received'].includes(r.status)) throw new WlError('Permintaan yang sudah diproses Bank Darah tidak dapat dibatalkan dari ruangan — hubungi Bank Darah.', 409);
    if (!txt(b.reason)) throw new WlError('Alasan pembatalan wajib diisi.', 400, { field: 'reason' });
    qs.push([`UPDATE cws.blood_request SET status = 'cancelled', cancel_reason = $2, updated_at = now() WHERE id = $1`, [id, txt(b.reason, 300)]]);
  } else {
    const u = await one(`SELECT * FROM cws.blood_unit WHERE id = $1 AND request_id = $2`, [b.unit_id, id]);
    if (!u) throw new WlError('Kantong tidak ditemukan.', 404);
    const label = `${COMPONENT[u.component]?.short || u.component} ${u.bag_no}`;
    if (a === 'start') {
      if (u.status !== 'issued') throw new WlError('Kantong belum diserahkan ke ruangan / sudah dipakai.', 409);
      if (b.bedside_ok !== true) throw new WlError('Lakukan cek ganda di samping pasien: identitas pasien, label kantong, golongan darah, kedaluwarsa.', 400, { field: 'bedside_ok' });
      if (!txt(b.second_checker)) throw new WlError('Nama petugas kedua (cek ganda) wajib diisi.', 400, { field: 'second_checker' });
      const c = await transfusionConsent(r.encounter_id);
      if (!consentOk(c) && r.priority !== 'darurat' && !b.consent_ack) throw new WlError('Persetujuan transfusi belum valid. Lengkapi di tab Persetujuan, atau konfirmasi bila sudah ada persetujuan tertulis (downtime).', 409, { code: 'BG-CONSENT' });
      const vid = await vitalFor(user, r.encounter_id, b, `Pra-transfusi ${label}`);
      qs.push([`UPDATE cws.blood_unit SET status = 'transfusing', started_at = now(), started_by = $2, second_checker = $3 WHERE id = $1`, [u.id, user.id, txt(b.second_checker, 120)]],
        [`INSERT INTO cws.transfusion_obs (unit_id, encounter_id, phase, vital_id, note, recorded_by) VALUES ($1,$2,'pre',$3,$4,$5)`, [u.id, r.encounter_id, vid, txt(b.note, 500) || null, user.id]], syncStatus(id));
    } else if (a === 'obs') {
      if (u.status !== 'transfusing') throw new WlError('Transfusi kantong ini tidak sedang berjalan.', 409);
      const phase = ['15m', 'mid'].includes(b.phase) ? b.phase : 'mid';
      const vid = await vitalFor(user, r.encounter_id, b, `Transfusi ${label} (${phase === '15m' ? '15 menit' : 'monitoring'})`);
      qs.push([`INSERT INTO cws.transfusion_obs (unit_id, encounter_id, phase, vital_id, note, recorded_by) VALUES ($1,$2,$3,$4,$5,$6)`, [u.id, r.encounter_id, phase, vid, txt(b.note, 500) || null, user.id]]);
    } else if (a === 'end') {
      if (u.status !== 'transfusing') throw new WlError('Transfusi kantong ini tidak sedang berjalan.', 409);
      const vid = await vitalFor(user, r.encounter_id, b, `Selesai transfusi ${label}`);
      qs.push([`UPDATE cws.blood_unit SET status = 'transfused', ended_at = now(), ended_by = $2, volume_given_ml = $3, reaction = COALESCE(reaction, 'none') WHERE id = $1`, [u.id, user.id, num(b.volume_given_ml) ?? u.volume_ml]],
        [`INSERT INTO cws.transfusion_obs (unit_id, encounter_id, phase, vital_id, note, recorded_by) VALUES ($1,$2,'end',$3,$4,$5)`, [u.id, r.encounter_id, vid, txt(b.note, 500) || null, user.id]], syncStatus(id));
    } else if (a === 'reaction') {
      if (!['transfusing', 'transfused'].includes(u.status)) throw new WlError('Reaksi dicatat untuk kantong yang sedang/sudah ditransfusikan.', 409);
      const signs = (Array.isArray(b.signs) ? b.signs : []).filter(s => REACTION_SIGNS.includes(s));
      if (!signs.length) throw new WlError('Pilih minimal satu gejala reaksi.', 400, { field: 'signs' });
      const sev = b.severity === 'severe' ? 'severe' : 'mild';
      if (!txt(b.reaction_action)) throw new WlError('Tindakan yang dilakukan wajib diisi (mis. transfusi dihentikan, lapor DPJP).', 400, { field: 'reaction_action' });
      const vid = await vitalFor(user, r.encounter_id, b, `Reaksi transfusi ${label}`);
      const stop = sev === 'severe' || b.stop === true;
      qs.push([`UPDATE cws.blood_unit SET reaction = $2, reaction_signs = $3, reaction_action = $4${stop ? `, status = 'transfused', ended_at = COALESCE(ended_at, now()), ended_by = COALESCE(ended_by, $5)` : ''} WHERE id = $1`,
        stop ? [u.id, sev, signs, txt(b.reaction_action, 500), user.id] : [u.id, sev, signs, txt(b.reaction_action, 500)]],
      [`INSERT INTO cws.transfusion_obs (unit_id, encounter_id, phase, vital_id, note, recorded_by) VALUES ($1,$2,'reaction',$3,$4,$5)`, [u.id, r.encounter_id, vid, `${sev === 'severe' ? 'BERAT' : 'Ringan'}: ${signs.join(', ')}`, user.id]]);
      if (stop) qs.push(syncStatus(id));
      const dpjp = await dpjpOf(r.encounter_id);
      const msg = `${label} — ${signs.join(', ')}. Tindakan: ${txt(b.reaction_action, 160)}`;
      for (const t of new Set([dpjp?.user_id, r.requester_id].filter(Boolean))) qs.push(notify(t, 'danger', `REAKSI TRANSFUSI ${sev === 'severe' ? 'BERAT' : 'ringan'} — ${r.number}`, msg));
      qs.push(notifyGroup(['TTD'], sev === 'severe' ? 'danger' : 'warning', `Laporan reaksi transfusi (hemovigilans) — ${r.number}`, msg));
    } else throw new WlError('Aksi tidak dikenal.');
  }
  qs.push(ev(user.id, r.encounter_id, e.patient_id, 'blood_request', id, `WARD_${a.toUpperCase()}`, b.unit_id ? { unit: b.unit_id } : null));
  await tx(qs);
  return { ok: true };
}

export async function bloodWorklist({ status = 'open', q: s = '' } = {}) {
  const st = { open: `x.status IN ('requested','received','processing','ready')`, ward: `x.status IN ('issued','transfusing')`, done: `x.status IN ('completed','cancelled','rejected')`, all: 'true' }[status] || 'true';
  const t = txt(s, 60);
  const rows = await q(`${BLOOD_SEL} WHERE ${st} AND ($1 = '' OR p.full_name ILIKE $2 OR p.mrn ILIKE $2 OR x.number ILIKE $2)
    AND (${status === 'open' || status === 'ward' ? 'true' : `x.created_at > now() - interval '14 days'`})
    ORDER BY x.priority = 'darurat' DESC, x.priority = 'cito' DESC, COALESCE(x.needed_at, x.created_at) LIMIT 200`, [t, `%${t}%`]);
  const counts = await q(`SELECT status, count(*)::int AS n FROM cws.blood_request WHERE status NOT IN ('completed','cancelled','rejected') OR updated_at > now() - interval '1 day' GROUP BY 1`);
  const reactions = await one(`SELECT count(*)::int AS n FROM cws.blood_unit WHERE reaction IN ('mild','severe') AND COALESCE(ended_at, started_at) > now() - interval '30 days'`);
  return { rows, counts: Object.fromEntries(counts.map(c => [c.status, c.n])), reactions_30d: reactions.n };
}

/* ================= Order diet ================= */
export async function createDiet(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  if (!isDoctor(user) && !isGizi(user)) throw new WlError('Order diet dibuat oleh dokter (DPJP) atau ahli gizi. Perawat mencatat distribusi & asupan makan.', 403, { code: 'BG-DIET-ROLE' });
  if (b.idempotency_key) { const ex = await one(`SELECT id, number FROM cws.diet_order WHERE idempotency_key = $1`, [txt(b.idempotency_key, 90)]); if (ex) return ex; }
  const form = DIET_FORMS[b.form] ? b.form : null;
  if (!form) throw new WlError('Pilih bentuk makanan.', 400, { field: 'form' });
  const diets = form === 'puasa' ? [] : [...new Set((Array.isArray(b.diets) ? b.diets : []).filter(d => DIET_TYPE[d]))].slice(0, 6);
  if (form === 'puasa' && !txt(b.npo_reason)) throw new WlError('Isi alasan puasa (mis. persiapan operasi/pemeriksaan).', 400, { field: 'npo_reason' });
  const route = ROUTES[b.route] ? b.route : 'oral';
  if (form === 'enteral' && route === 'oral') throw new WlError('Makanan enteral memerlukan rute selang (NGT/OGT/PEG).', 400, { field: 'route' });
  const rng = (v, lo, hi, f, lbl) => { const x = num(v); if (x != null && (x < lo || x > hi)) throw new WlError(`${lbl} di luar rentang wajar (${lo}–${hi}).`, 400, { field: f }); return x == null ? null : Math.round(x); };
  const energy = rng(b.energy_kcal, 300, 5000, 'energy_kcal', 'Energi'); const protein = rng(b.protein_g, 0, 300, 'protein_g', 'Protein'); const fluid = rng(b.fluid_ml, 0, 6000, 'fluid_ml', 'Batas cairan');
  const nm = nextMeal();
  const start = /^\d{4}-\d{2}-\d{2}$/.test(b.start_date || '') ? b.start_date : nm.date;
  const meal = MEAL[b.start_meal] ? b.start_meal : nm.meal;
  const npoUntil = form === 'puasa' && b.npo_until ? new Date(b.npo_until) : null;
  const [allergies, mst, prev] = await Promise.all([
    q(`SELECT substance FROM cws.allergy WHERE patient_id = $1 AND status = 'active' AND category = 'makanan'`, [e.patient_id]),
    one(`SELECT score, level, summary FROM cws.assessment WHERE encounter_id = $1 AND form_code = 'GIZI' AND status IN ('final','amended') ORDER BY created_at DESC LIMIT 1`, [encounterId]).catch(() => null),
    one(`SELECT id, number FROM cws.diet_order WHERE encounter_id = $1 AND status IN ('ordered','verified')`, [encounterId])]);
  const id = randomUUID();
  const selfVerify = isGizi(user);
  const qs = [];
  if (prev) qs.push([`UPDATE cws.diet_order SET status = 'stopped', stopped_at = now(), stopped_by = $2, stop_reason = $3, updated_at = now() WHERE id = $1`, [prev.id, user.id, 'Diganti order diet baru']]);
  qs.push([`INSERT INTO cws.diet_order (id, number, encounter_id, patient_id, form, diets, energy_kcal, protein_g, fluid_ml, route, frequency, start_date, start_meal, npo_until, npo_reason,
      allergies, preferences, notes, screening, status, requester_id, verified_by, verified_at, supersedes_id, idempotency_key)
    VALUES ($1, 'DIT-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('cws.diet_seq')::text, 5, '0'), $2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
  [id, encounterId, e.patient_id, form, diets, energy, protein, fluid, route, txt(b.frequency, 60) || '3x makan utama, 2x selingan', start, meal,
    npoUntil && !Number.isNaN(npoUntil.getTime()) ? npoUntil.toISOString() : null, form === 'puasa' ? txt(b.npo_reason, 300) : null,
    allergies.map(a => a.substance), txt(b.preferences, 500) || null, txt(b.notes, 1000) || null, mst ? JSON.stringify(mst) : null,
    selfVerify ? 'verified' : 'ordered', user.id, selfVerify ? user.id : null, selfVerify ? new Date().toISOString() : null, prev?.id || null, b.idempotency_key ? txt(b.idempotency_key, 90) : null]]);
  qs.push(ev(user.id, encounterId, e.patient_id, 'diet_order', id, prev ? 'DIET_CHANGE' : 'DIET_ORDER', { form, diets, replaces: prev?.number || null }));
  qs.push(outbox('NutritionOrder', 'diet_order', id, { resourceType: 'NutritionOrder', status: 'active', intent: 'order', patient: e.patient_id, encounter: encounterId,
    oralDiet: form === 'enteral' ? undefined : { type: [{ text: [DIET_FORMS[form][0], ...diets.map(d => DIET_TYPE[d])].join(', ') }], nutrient: energy ? [{ modifier: { text: 'Energi' }, amount: { value: energy, unit: 'kcal' } }] : [] },
    enteralFormula: form === 'enteral' ? { routeofAdministration: { text: route.toUpperCase() } } : undefined, allergyIntolerance: allergies.map(a => a.substance) }));
  await tx(qs);
  return one(`SELECT id, number, status FROM cws.diet_order WHERE id = $1`, [id]);
}

export async function dietAction(user, id, b, { fromGizi = false } = {}) {
  const o = await one(`SELECT * FROM cws.diet_order WHERE id = $1`, [id]);
  if (!o) throw new WlError('Order diet tidak ditemukan.', 404);
  if (!fromGizi) await authorizeEncounter(user, o.encounter_id);
  const qs = []; const a = String(b.action || '');
  if (a === 'verify') {
    if (!fromGizi && !isGizi(user)) throw new WlError('Verifikasi order diet dilakukan oleh ahli gizi.', 403);
    if (o.status !== 'ordered') throw new WlError('Order sudah diverifikasi / tidak aktif.', 409);
    const need = b.nutrition_need && typeof b.nutrition_need === 'object' ? Object.fromEntries(['energy', 'protein', 'fat', 'carb', 'fluid'].map(k => [k, num(b.nutrition_need[k])]).filter(([, v]) => v != null)) : null;
    qs.push([`UPDATE cws.diet_order SET status = 'verified', verified_by = $2, verified_at = now(), verify_note = $3, nutrition_need = $4,
      energy_kcal = COALESCE($5, energy_kcal), protein_g = COALESCE($6, protein_g), updated_at = now() WHERE id = $1`,
    [id, user.id, txt(b.note, 1000) || null, need && Object.keys(need).length ? JSON.stringify(need) : null, need?.energy ?? null, need?.protein ?? null]]);
    if (txt(b.note)) qs.push(notify(o.requester_id, 'info', 'Order diet diverifikasi ahli gizi', `${o.number}: ${txt(b.note, 200)}`));
  } else if (a === 'stop') {
    if (!['ordered', 'verified'].includes(o.status)) throw new WlError('Order sudah tidak aktif.', 409);
    if (!fromGizi && !isDoctor(user) && !isGizi(user)) throw new WlError('Penghentian diet oleh dokter atau ahli gizi.', 403);
    if (!txt(b.reason)) throw new WlError('Alasan penghentian wajib diisi.', 400, { field: 'reason' });
    qs.push([`UPDATE cws.diet_order SET status = 'stopped', stopped_at = now(), stopped_by = $2, stop_reason = $3, updated_at = now() WHERE id = $1`, [id, user.id, txt(b.reason, 300)]]);
  } else if (a === 'meal') {
    // distribusi (gizi/pramusaji) & asupan (perawat/gizi) per waktu makan
    const meal = MEAL[b.meal] ? b.meal : null; if (!meal) throw new WlError('Waktu makan tidak valid.');
    const day = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : todayWib();
    if (o.form === 'puasa') throw new WlError('Pasien sedang puasa (NPO) — tidak ada distribusi makan.', 409);
    const intake = b.intake === '' || b.intake == null ? null : Number(b.intake);
    if (intake != null && ![0, 25, 50, 75, 100].includes(intake)) throw new WlError('Asupan tidak valid.');
    const st = ['delivered', 'skipped', 'prepared'].includes(b.status) ? b.status : 'delivered';
    qs.push([`INSERT INTO cws.diet_meal (order_id, encounter_id, service_date, meal, status, intake, note, delivered_by, delivered_at, intake_by, intake_at)
      VALUES ($1,$2,$3::date,$4,$5::text,$6::smallint,$7, CASE WHEN $5::text = 'delivered' THEN $8::int END, CASE WHEN $5::text = 'delivered' THEN now() END, CASE WHEN $6::smallint IS NOT NULL THEN $8::int END, CASE WHEN $6::smallint IS NOT NULL THEN now() END)
      ON CONFLICT (order_id, service_date, meal) DO UPDATE SET status = CASE WHEN $9::boolean THEN EXCLUDED.status ELSE cws.diet_meal.status END,
        delivered_by = CASE WHEN $9::boolean AND EXCLUDED.status = 'delivered' AND cws.diet_meal.delivered_at IS NULL THEN $8::int ELSE cws.diet_meal.delivered_by END,
        delivered_at = CASE WHEN $9::boolean AND EXCLUDED.status = 'delivered' AND cws.diet_meal.delivered_at IS NULL THEN now() ELSE cws.diet_meal.delivered_at END,
        intake = COALESCE(EXCLUDED.intake, cws.diet_meal.intake), intake_by = CASE WHEN EXCLUDED.intake IS NOT NULL THEN $8::int ELSE cws.diet_meal.intake_by END,
        intake_at = CASE WHEN EXCLUDED.intake IS NOT NULL THEN now() ELSE cws.diet_meal.intake_at END, note = COALESCE(NULLIF(EXCLUDED.note, ''), cws.diet_meal.note)`,
    [id, o.encounter_id, day, meal, st, intake, txt(b.note, 300) || null, user.id, b.status != null]]);
    if (intake != null && intake <= 25) {
      const low = await one(`SELECT count(*)::int AS n FROM cws.diet_meal WHERE order_id = $1 AND intake <= 25 AND service_date >= $2::date - 1`, [id, day]);
      if (low.n >= 2) qs.push(notifyGroup(['AHLI_GIZI'], 'warning', `Asupan makan rendah — ${o.number}`, `Asupan ≤ 25% berulang. Pertimbangkan asesmen ulang/terapi gizi.`));
    }
  } else throw new WlError('Aksi tidak dikenal.');
  if (a !== 'meal') qs.push(ev(user.id, o.encounter_id, o.patient_id, 'diet_order', id, `DIET_${a.toUpperCase()}`, b.reason ? { reason: txt(b.reason, 200) } : null));
  await tx(qs);
  return { ok: true };
}

/* Distribusi massal satu waktu makan (Instalasi Gizi) */
export async function deliverAll(user, { date, meal, ward = '' }) {
  if (!MEAL[meal]) throw new WlError('Waktu makan tidak valid.');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : todayWib();
  const list = (await dietWorklist({ date: day, meal, ward })).rows.filter(r => r.form !== 'puasa' && !r.meals?.[meal]?.delivered_at);
  if (!list.length) return { ok: true, n: 0 };
  await tx(list.map(r => [`INSERT INTO cws.diet_meal (order_id, encounter_id, service_date, meal, status, delivered_by, delivered_at) VALUES ($1,$2,$3,$4,'delivered',$5,now())
    ON CONFLICT (order_id, service_date, meal) DO UPDATE SET status = 'delivered', delivered_by = COALESCE(cws.diet_meal.delivered_by, $5), delivered_at = COALESCE(cws.diet_meal.delivered_at, now())`, [r.id, r.encounter_id, day, meal, user.id]]));
  return { ok: true, n: list.length };
}

/* Worklist Instalasi Gizi: order aktif per tanggal/waktu makan & ruangan (rekap dapur + etiket), verifikasi, pasien berisiko malnutrisi */
const CLOSING = Object.values(DISPO).filter(d => d.closes).map(d => `'${String(d.code).replace(/[^\w-]/g, '')}'`).join(',') || `''`;
const OPEN_ENC = `NOT EXISTS (SELECT 1 FROM cws.discharge d WHERE d.encounter_id = x.encounter_id AND d.revoked_at IS NULL AND d.disposition IN (${CLOSING}))`;
export async function dietWorklist({ date = '', meal = '', ward = '', q: s = '', status = '' } = {}) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : todayWib();
  const ml = MEAL[meal] ? meal : '';
  const t = txt(s, 60);
  const rows = await q(`${DIET_SEL},
      (SELECT json_object_agg(m.meal, json_build_object('status', m.status, 'intake', m.intake, 'delivered_at', m.delivered_at, 'note', m.note)) FROM cws.diet_meal m WHERE m.order_id = x.id AND m.service_date = $1::date) AS meals
    ${DIET_FROM} WHERE x.status IN ('ordered','verified') AND x.start_date <= $1::date AND ${OPEN_ENC}
      AND ($2 = '' OR loc.ward = $2) AND ($3 = '' OR p.full_name ILIKE $4 OR p.mrn ILIKE $4 OR x.number ILIKE $4) AND ($5 = '' OR x.status = $5)
    ORDER BY loc.ward NULLS LAST, loc.room, loc.bed, p.full_name LIMIT 500`, [day, txt(ward, 80), t, `%${t}%`, ['ordered', 'verified'].includes(status) ? status : '']);
  // order yang mulai pada waktu makan setelah ml hari ini tidak dihitung untuk ml
  const order = ['pagi', 'selingan_pagi', 'siang', 'selingan_sore', 'sore'];
  const eligible = ml ? rows.filter(r => r.start_day < day || order.indexOf(r.start_meal) <= order.indexOf(ml)) : rows;
  const wards = await q(`SELECT DISTINCT w.name FROM rwm.ward w ORDER BY 1`).catch(() => []);
  const risk = await q(`SELECT a.encounter_id, a.score, a.level, a.finalized_at, ${PT}, loc.ward, loc.room, loc.bed,
      EXISTS (SELECT 1 FROM cws.clinical_note n JOIN users u ON u.id = n.author_id JOIN user_groups g ON g.id = u.group_id WHERE n.encounter_id = a.encounter_id AND n.status <> 'draft' AND g.kode ~ 'GIZI') AS assessed
    FROM (SELECT DISTINCT ON (encounter_id) encounter_id, score, level, finalized_at FROM cws.assessment WHERE form_code = 'GIZI' AND status IN ('final','amended') AND created_at > now() - interval '30 days'
      ORDER BY encounter_id, created_at DESC) a
    JOIN reg.encounter e ON e.encounter_id = a.encounter_id JOIN reg.patient p ON p.patient_id = e.patient_id
    CROSS JOIN LATERAL (SELECT a.encounter_id) x ${LOC}
    WHERE a.score >= 2 AND ${OPEN_ENC} ORDER BY assessed, a.score DESC LIMIT 100`).catch(() => []);
  const sum = { total: eligible.length, ordered: eligible.filter(r => r.status === 'ordered').length, puasa: eligible.filter(r => r.form === 'puasa').length,
    forms: {}, diets: {}, delivered: ml ? eligible.filter(r => r.meals?.[ml]?.delivered_at).length : null };
  for (const r of eligible) { sum.forms[r.form] = (sum.forms[r.form] || 0) + 1; for (const d of r.diets) sum.diets[d] = (sum.diets[d] || 0) + 1; }
  return { date: day, meal: ml, rows: eligible, summary: sum, wards: wards.map(w => w.name), risk };
}
export { WlError };
