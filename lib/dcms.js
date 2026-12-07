import 'server-only';
import { createHash, randomInt, randomUUID, scryptSync, timingSafeEqual, randomBytes } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { ppaKind } from './cws-soap';
import { decrypt } from './pii';
import { channelAvailable, sendMessage, maskEmail, maskPhone, devEcho } from './delivery';

/* Digital Consent Management System (DCMS) — Blueprint Final IC & GC RSUD R.T. Notopuro v1.0.
   Prinsip: empat domain terpisah (GENERAL/INFORM/PRIVACY/SPECIAL) yang tidak saling menggantikan; tanpa default ACCEPT;
   keputusan, autentikasi, tanda tangan & validasi adalah tahap terpisah; bukti tidak pernah dihapus (append-only);
   tanda tangan elektronik alternatif = intent eksplisit + autentikasi + hash dokumen + timestamp server. */

export const MENU = {
  dashboard: 'svc.consent.dashboard', sign: 'svc.consent.dashboard.sign', special: 'svc.consent.dashboard.special',
  emergency: 'svc.consent.dashboard.emergency', revoke: 'svc.consent.dashboard.revoke',
  review: 'svc.consent.review', template: 'svc.consent.template',
};
export const ALL_MENUS = Object.values(MENU);
const REG_MENUS = ['svc.pendaftaran.loket', 'svc.pendaftaran.igd'];
export const DOMAIN_LABEL = { GENERAL: 'Persetujuan Umum', INFORM: 'Pemberian Informasi', PRIVACY: 'Privasi', SPECIAL: 'Persetujuan Khusus' };
export const DECISION_LABEL = {
  PENDING: 'Menunggu keputusan', ACCEPTED: 'Setuju', REJECTED: 'Menolak', PARTIAL: 'Sebagian', DEFERRED: 'Ditunda', WITHDRAWN: 'Ditarik', NOT_APPLICABLE: '—',
  ACKNOWLEDGED: 'Diterima & dipahami', NEEDS_CLARIFICATION: 'Perlu penjelasan ulang', DECLINED_TO_ACKNOWLEDGE: 'Tidak bersedia mengonfirmasi',
};
const INFORM_DECISIONS = ['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'];
const RELATIONSHIPS = { suami_istri: 'Suami/Istri', orang_tua: 'Orang tua', anak: 'Anak kandung', saudara: 'Saudara kandung', wali: 'Wali', pengampu: 'Pengampu', kuasa: 'Penerima kuasa', lainnya: 'Lainnya' };
export const AUTH_METHODS = ['PIN', 'OTP', 'STAFF_ASSISTED', 'BIOMETRIC', 'PSRE'];
const AUTH_TTL_MIN = 15;     // autentikasi berlaku untuk penandatanganan dalam 15 menit
const PIN_MAX_FAIL = 5, PIN_LOCK_MIN = 15;
const OTP_TTL_MIN = 5, OTP_MAX_TRY = 5;

const txt = (v, n = 2000) => (v == null ? '' : String(v).trim().slice(0, n));
const sha = s => createHash('sha256').update(s).digest('hex');
const iso = t => (t ? new Date(t).toISOString() : null);
/* JSON kanonik (kunci terurut) agar hash stabil walau jsonb Postgres menyusun ulang kunci */
export function canonical(v) {
  if (Array.isArray(v)) return `[${v.map(canonical).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
}
const isDoctor = user => ppaKind(user) === 'doctor';
const isClinical = user => ['doctor', 'nurse'].includes(ppaKind(user));

function event(consentId, actor, type, payload = {}, { patientId = null, encounterId = null } = {}) {
  return [`INSERT INTO dcms.consent_event (consent_id, patient_id, encounter_id, event_type, actor_ref, event_payload, correlation_id) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [consentId, patientId, encounterId, type, String(actor), JSON.stringify(payload), randomUUID()]];
}
/* Jejak juga tampil di Timeline EHR (cws.event_log) */
function ehrEvent(actorId, encounterId, patientId, consentId, action, detail) {
  return [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'consent',$4,$5,$6)`,
    [actorId, encounterId, patientId, consentId, action, JSON.stringify(detail || {})]];
}

/* ---------- Otorisasi episode ----------
   Klinis: unit/tim asuhan/break glass (authorizeEncounter). Petugas pendaftaran boleh General/Inform/Privacy tanpa akses klinis. */
async function authorize(user, encounterId, c, { clinical = false } = {}) {
  try { return await authorizeEncounter(user, encounterId); } catch (e) {
    if (!clinical && e instanceof WlError && e.status === 403 && REG_MENUS.some(m => c(m, 'read'))) {
      const enc = await one(`SELECT * FROM reg.encounter WHERE encounter_id = $1`, [encounterId]);
      if (enc) return { e: enc, via: 'registration' };
    }
    throw e;
  }
}
async function encounterInfo(encounterId) {
  const r = await one(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, e.period_start, e.patient_id, e.service_type_code,
      c.name AS clinic_name, p.full_name, p.mrn, p.birth_date::text AS birth_date, p.gender_code, rg.payer_code, py.name AS payer_name,
      (SELECT w.name FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
        WHERE a.encounter_id = e.encounter_id AND a.status = 'active' AND w.care_type <> 'igd' LIMIT 1) AS ward
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id JOIN reg.registration rg ON rg.registration_id = e.registration_id
    LEFT JOIN reg.clinic c ON c.code = e.service_type_code LEFT JOIN reg.payer py ON py.code = rg.payer_code WHERE e.encounter_id = $1`, [encounterId]);
  if (!r) throw new WlError('Episode tidak ditemukan.', 404);
  r.service = r.ward ? 'RI' : r.encounter_class === 'EMER' ? 'IGD' : 'RJ';
  return r;
}
const ageOf = bd => { if (!bd) return null; const b = new Date(bd), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };

/* ---------- Template ---------- */
export async function templates({ domain = '', service = '' } = {}) {
  return q(`SELECT t.template_id, t.template_code, t.domain, t.template_name, t.description, t.service_scope, t.validity, t.validity_hours, t.requires_witness, t.explainer_kind, t.sort,
      v.template_version_id, v.version_no, v.content, v.content_hash, v.effective_from, v.note
    FROM dcms.consent_template t JOIN LATERAL (SELECT * FROM dcms.consent_template_version v WHERE v.template_id = t.template_id AND v.approval_status = 'APPROVED'
      AND (v.effective_from IS NULL OR v.effective_from <= now()) AND (v.effective_to IS NULL OR v.effective_to > now()) ORDER BY v.version_no DESC LIMIT 1) v ON true
    WHERE t.active AND ($1 = '' OR t.domain = $1) AND ($2 = '' OR 'ALL' = ANY(t.service_scope) OR $2 = ANY(t.service_scope)) ORDER BY t.sort, t.template_code`, [domain, service]);
}

/* ---------- Detail record (dengan pihak, penjelasan, keputusan, autentikasi terakhir) ---------- */
const RECORD_SQL = `SELECT r.*, t.template_code, t.template_name, t.domain AS t_domain, t.requires_witness, t.explainer_kind, t.validity, t.validity_hours,
    v.version_no, v.content, v.content_hash, cu.nama AS created_by_name, eu.nama AS ended_by_name,
    COALESCE((SELECT json_agg(json_build_object('participant_id', p.participant_id, 'type', p.participant_type, 'identity_ref', p.identity_ref, 'name', p.display_name,
      'relationship', p.relationship_code, 'authority_basis', p.authority_basis, 'id_doc', p.id_doc, 'capacity_note', p.capacity_note, 'authority_verified', p.authority_verified,
      'verified_at', p.verified_at, 'is_signer', p.is_signer, 'signature_hash', p.signature_hash, 'signed_at', p.signed_at, 'has_signature', p.signature_image IS NOT NULL) ORDER BY p.created_at)
      FROM dcms.consent_participant p WHERE p.consent_id = r.consent_id), '[]') AS participants,
    (SELECT row_to_json(x) FROM (SELECT e.*, u.nama AS explainer_name FROM dcms.consent_explanation e JOIN users u ON u.id = e.explainer_id WHERE e.consent_id = r.consent_id ORDER BY e.explained_at DESC LIMIT 1) x) AS explanation,
    (SELECT row_to_json(x) FROM (SELECT d.*, u.nama AS recorded_by_name FROM dcms.consent_decision d LEFT JOIN users u ON u.id = d.recorded_by WHERE d.consent_id = r.consent_id ORDER BY d.decided_at DESC LIMIT 1) x) AS decision,
    (SELECT row_to_json(x) FROM (SELECT a.method, a.result, a.occurred_at, a.provider_code, a.challenge_ref FROM dcms.consent_auth_event a WHERE a.consent_id = r.consent_id ORDER BY a.occurred_at DESC LIMIT 1) x) AS last_auth,
    (SELECT row_to_json(x) FROM (SELECT s.signature_method, s.signed_at, s.validation_result, s.document_hash, s.provider_transaction_ref FROM dcms.consent_signature s WHERE s.consent_id = r.consent_id ORDER BY s.signed_at DESC LIMIT 1) x) AS signature,
    COALESCE((SELECT json_agg(json_build_object('type', s.scope_type, 'code', s.scope_code, 'recipient', s.recipient_ref, 'channel', s.channel, 'detail', s.purpose_detail)) FROM dcms.consent_scope s WHERE s.consent_id = r.consent_id), '[]') AS scopes
  FROM dcms.consent_record r JOIN dcms.consent_template_version v ON v.template_version_id = r.template_version_id JOIN dcms.consent_template t ON t.template_id = v.template_id
  LEFT JOIN users cu ON cu.id = r.created_by LEFT JOIN users eu ON eu.id = r.ended_by`;
/* Status efektif: ACTIVE yang melewati valid_until dibaca sebagai EXPIRED (dan dicatat sekali) */
async function effective(rows) {
  const now = Date.now(); const exp = rows.filter(r => r.lifecycle_status === 'ACTIVE' && r.valid_until && new Date(r.valid_until).getTime() < now);
  if (exp.length) {
    await tx(exp.flatMap(r => [[`UPDATE dcms.consent_record SET lifecycle_status = 'EXPIRED', verification_status = 'EXPIRED', updated_at = now() WHERE consent_id = $1 AND lifecycle_status = 'ACTIVE'`, [r.consent_id]],
      event(r.consent_id, 'system', 'EXPIRED', { valid_until: r.valid_until }, { patientId: r.patient_id, encounterId: r.encounter_id })]));
    for (const r of exp) { r.lifecycle_status = 'EXPIRED'; r.verification_status = 'EXPIRED'; }
  }
  return rows;
}
async function getRecord(id) {
  const r = await one(`${RECORD_SQL} WHERE r.consent_id = $1`, [id]);
  if (!r) throw new WlError('Persetujuan tidak ditemukan.', 404);
  return (await effective([r]))[0];
}
const publicRecord = r => { const { form_data, ...x } = r; return { ...x, form_data, domain_label: DOMAIN_LABEL[r.domain] }; };

/* ---------- Hub per episode: status 4 domain, daftar consent, Consent Gate, privasi ---------- */
export async function hub(user, encounterId, c) {
  const auth = await authorize(user, encounterId, c);
  const enc = await encounterInfo(encounterId);
  const records = await effective(await q(`${RECORD_SQL} WHERE r.patient_id = $1 AND (r.encounter_id = $2 OR (r.domain = 'PRIVACY' AND r.lifecycle_status IN ('ACTIVE','DRAFT')))
    AND r.lifecycle_status <> 'ARCHIVED' ORDER BY r.created_at DESC`, [enc.patient_id, encounterId]));
  const [tpls, gateItems, exceptions, prefs, pin] = await Promise.all([
    templates({ service: enc.service }),
    gateForEncounter(encounterId, enc.patient_id),
    q(`SELECT x.*, u.nama AS authorized_by_name, rv.nama AS reviewed_by_name FROM dcms.emergency_exception x JOIN users u ON u.id = x.authorized_by LEFT JOIN users rv ON rv.id = x.reviewed_by
       WHERE x.encounter_id = $1 ORDER BY x.created_at DESC`, [encounterId]),
    privacyPrefs(enc.patient_id),
    one(`SELECT (locked_until > now()) AS locked FROM dcms.patient_pin WHERE patient_id = $1`, [enc.patient_id]),
  ]);
  const gc = records.find(r => r.domain === 'GENERAL' && r.lifecycle_status === 'ACTIVE' && r.decision_status === 'ACCEPTED');
  await audit(user.id, 'VIEW_CONSENT_HUB', { patientId: enc.patient_id, encounterId, detail: { via: auth.via } });
  return {
    encounter: { ...enc, age: ageOf(enc.birth_date) }, access: { via: auth.via, clinical: auth.via !== 'registration' },
    records: records.map(publicRecord), templates: tpls, gate: gateItems, exceptions, privacy: prefs, pin: { set: !!pin, locked: !!pin?.locked },
    summary: {
      GENERAL: gc ? 'VALID' : records.some(r => r.domain === 'GENERAL' && r.lifecycle_status === 'DRAFT') ? 'DRAFT' : records.some(r => r.domain === 'GENERAL' && r.decision_status === 'REJECTED' && r.lifecycle_status === 'ACTIVE') ? 'REJECTED' : 'MISSING',
      INFORM: records.filter(r => r.domain === 'INFORM' && r.lifecycle_status === 'ACTIVE').length,
      PRIVACY: records.some(r => r.domain === 'PRIVACY' && r.lifecycle_status === 'ACTIVE') ? 'VALID' : 'MISSING',
      SPECIAL: { valid: records.filter(r => r.domain === 'SPECIAL' && r.lifecycle_status === 'ACTIVE' && r.decision_status === 'ACCEPTED').length,
        rejected: records.filter(r => r.domain === 'SPECIAL' && r.lifecycle_status === 'ACTIVE' && r.decision_status === 'REJECTED').length,
        blocked: gateItems.filter(g => !g.gate.allowed).length },
    },
    options: { relationships: RELATIONSHIPS, otp: { email: channelAvailable('email'), phone: channelAvailable('phone') }, psre: !!process.env.PSRE_PROVIDER_URL, biometric: false },
  };
}
/* Ringkas untuk chip header EHR / worklist (tanpa audit view) */
export async function chip(encounterId) {
  const rows = await q(`SELECT domain, decision_status, lifecycle_status FROM dcms.consent_record WHERE encounter_id = $1 AND lifecycle_status IN ('ACTIVE','DRAFT')`, [encounterId]);
  return { general: rows.some(r => r.domain === 'GENERAL' && r.lifecycle_status === 'ACTIVE' && r.decision_status === 'ACCEPTED') ? 'VALID' : rows.some(r => r.domain === 'GENERAL') ? 'DRAFT' : 'MISSING',
    special: rows.filter(r => r.domain === 'SPECIAL' && r.lifecycle_status === 'ACTIVE' && r.decision_status === 'ACCEPTED').length };
}
export async function privacyPrefs(patientId) {
  return q(`SELECT DISTINCT ON (pp.purpose_code, COALESCE(pp.channel, '')) pp.purpose_code, pp.channel, pp.recipient_ref, pp.choice, pp.legal_basis, pp.effective_from, r.consent_number
    FROM dcms.privacy_preference pp JOIN dcms.consent_record r ON r.consent_id = pp.consent_id
    WHERE pp.patient_id = $1 AND (pp.effective_until IS NULL OR pp.effective_until > now()) ORDER BY pp.purpose_code, COALESCE(pp.channel, ''), pp.effective_from DESC`, [patientId]);
}

/* ---------- Buat consent (draft). Idempoten; General Consent valid di episode yang sama tidak diduplikasi (AC-002) ---------- */
export async function create(user, encounterId, b, c) {
  const tpl = (await templates()).find(t => t.template_code === txt(b.template_code, 80));
  if (!tpl) throw new WlError('Template persetujuan tidak ditemukan atau belum disetujui.', 404, { code: 'TEMPLATE_NOT_FOUND' });
  const clinical = tpl.domain === 'SPECIAL' || tpl.explainer_kind !== 'ANY';
  if (tpl.domain === 'SPECIAL' && !c(MENU.special, 'write')) throw new WlError('Persetujuan tindakan (Special Consent) dibuat oleh tenaga medis berwenang.', 403, { code: 'ACC-403' });
  const auth = await authorize(user, encounterId, c, { clinical });
  const enc = await encounterInfo(encounterId);
  if (enc.status === 'cancelled') throw new WlError('Episode dibatalkan.', 409);
  const idem = txt(b.idempotency_key, 100) || null;
  if (idem) { const ex = await one(`SELECT consent_id FROM dcms.consent_record WHERE idempotency_key = $1`, [idem]); if (ex) return { consent_id: ex.consent_id, existing: true }; }
  const procCode = txt(b.procedure_code, 100) || null, procLabel = txt(b.procedure_label, 300) || null, orderId = txt(b.order_id, 40) || null;
  if (tpl.domain === 'SPECIAL' && !procLabel && !orderId) throw new WlError('Sebutkan tindakan yang dimintakan persetujuan.', 400, { field: 'procedure_label' });
  // Prefill dari RME (diagnosis utama, DPJP, penjamin, tindakan)
  const [dx, dpjp, order] = await Promise.all([
    one(`SELECT code, display FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND code_system <> 'ICD-9-CM' ORDER BY rank = 'primary' DESC, created_at LIMIT 1`, [encounterId]).catch(() => null),
    one(`SELECT u.nama FROM wl.provider_assignment a JOIN users u ON u.id = a.user_id WHERE a.encounter_id = $1 AND a.assignment_role = 'PRIMARY_DPJP' AND a.valid_to IS NULL`, [encounterId]).catch(() => null),
    orderId ? one(`SELECT o.id, o.number, o.category, o.encounter_id, string_agg(i.name, ', ' ORDER BY i.seq) AS names, array_agg(i.service_code) AS codes FROM cws.service_order o JOIN cws.service_order_item i ON i.order_id = o.id
      WHERE o.id = $1 GROUP BY o.id`, [orderId]) : null,
  ]);
  if (orderId && (!order || order.encounter_id !== encounterId)) throw new WlError('Order tidak ditemukan pada episode ini.', 404);
  // Hindari duplikasi: consent aktif/draft dengan template & cakupan yang sama
  const scopeKey = ((orderId ? procCode || order.codes.join(',') : procCode || procLabel) || '').slice(0, 100);
  const dup = await one(`SELECT r.consent_id, r.lifecycle_status, r.decision_status FROM dcms.consent_record r JOIN dcms.consent_template_version v USING (template_version_id) JOIN dcms.consent_template t USING (template_id)
    WHERE r.patient_id = $1 AND t.template_code = $2 AND r.lifecycle_status IN ('DRAFT','ACTIVE') AND ($3::uuid IS NULL OR r.encounter_id = $3)
      AND COALESCE(r.procedure_code, r.procedure_label, '') = $4 ORDER BY r.created_at DESC LIMIT 1`,
  [enc.patient_id, tpl.template_code, tpl.validity === 'PATIENT' ? null : encounterId, scopeKey]);
  if (dup && (dup.lifecycle_status === 'DRAFT' || (!b.reconsent && (tpl.domain !== 'INFORM')))) return { consent_id: dup.consent_id, existing: true, status: dup.lifecycle_status };
  const label = procLabel || (order ? `${order.names} (${order.number})` : null);
  const pre = { diagnosis: dx ? `${dx.code} ${dx.display}` : '', dpjp: dpjp?.nama || (isDoctor(user) ? user.nama : ''), payer: enc.payer_name || enc.payer_code || '', procedure: label || '' };
  const form = {};
  for (const f of tpl.content.fields || []) if (f.prefill && pre[f.prefill]) form[f.key] = pre[f.prefill];
  const id = randomUUID();
  const qs = [[`INSERT INTO dcms.consent_record (consent_id, consent_number, patient_id, encounter_id, domain, purpose_code, template_version_id, procedure_code, procedure_label, form_data, authentication_status, idempotency_key, created_by, downtime_origin)
      VALUES ($1, 'DC-' || to_char(now() AT TIME ZONE 'Asia/Jakarta', 'YYMMDD') || '-' || lpad(nextval('dcms.consent_seq')::text, 5, '0'), $2,$3,$4,$5,$6,$7,$8,$9,'PENDING',$10,$11,$12)`,
  [id, enc.patient_id, encounterId, tpl.domain, tpl.template_code, tpl.template_version_id, scopeKey || null, label, JSON.stringify(form), idem, user.id, !!b.downtime]],
  event(id, user.id, 'CREATED', { template: tpl.template_code, version: tpl.version_no, via: auth.via, downtime: !!b.downtime }, { patientId: enc.patient_id, encounterId })];
  if (orderId) {
    qs.push([`INSERT INTO dcms.consent_scope (consent_id, scope_type, scope_code, purpose_detail) VALUES ($1,'SERVICE_ORDER',$2,$3)`, [id, orderId, order.number]]);
    for (const code of order.codes) qs.push([`INSERT INTO dcms.consent_scope (consent_id, scope_type, scope_code) VALUES ($1,'SERVICE_CODE',$2)`, [id, code]]);
  } else if (procLabel || procCode) qs.push([`INSERT INTO dcms.consent_scope (consent_id, scope_type, scope_code, purpose_detail) VALUES ($1,'PROCEDURE',$2,$3)`, [id, procCode, procLabel]]);
  if (b.exception_id) qs.push([`UPDATE dcms.emergency_exception SET followup_consent_id = $2 WHERE exception_id = $1 AND encounter_id = $3 AND followup_consent_id IS NULL`, [b.exception_id, id, encounterId]]);
  await tx(qs);
  return { consent_id: id };
}

/* ---------- Detail + simpan langkah wizard (hanya selama DRAFT) ---------- */
export async function detail(user, id, c) {
  const r = await getRecord(id);
  await authorize(user, r.encounter_id, c, { clinical: r.domain === 'SPECIAL' });
  const enc = await encounterInfo(r.encounter_id);
  const pin = await one(`SELECT (locked_until > now()) AS locked FROM dcms.patient_pin WHERE patient_id = $1`, [r.patient_id]);
  const contacts = await q(`SELECT contact_type, encode(value_encrypted, 'hex') AS v FROM reg.patient_contact WHERE patient_id = $1`, [r.patient_id]).catch(() => []);
  const otp = [];
  for (const ct of contacts) {
    const ch = /mail/i.test(ct.contact_type) ? 'email' : /phone|hp|wa|mobile|telp/i.test(ct.contact_type) ? 'phone' : null;
    if (!ch || !channelAvailable(ch)) continue;
    let val = null; try { val = decrypt(ct.v); } catch { val = null; }
    if (val) otp.push({ channel: ch, masked: ch === 'email' ? maskEmail(val) : maskPhone(val) });
  }
  return { record: publicRecord(r), encounter: { ...enc, age: ageOf(enc.birth_date) }, pin: { set: !!pin, locked: !!pin?.locked }, otp_channels: otp,
    options: { relationships: RELATIONSHIPS, psre: !!process.env.PSRE_PROVIDER_URL, biometric: false }, me: { id: user.id, name: user.nama, kind: ppaKind(user), group: user.group_nama || user.group_kode } };
}
async function draftOf(user, id, c) {
  const r = await getRecord(id);
  await authorize(user, r.encounter_id, c, { clinical: r.domain === 'SPECIAL' });
  if (r.lifecycle_status !== 'DRAFT') throw new WlError('Persetujuan sudah difinalisasi; perubahan dibuat sebagai persetujuan baru (re-consent).', 409, { code: 'CONSENT_FINAL' });
  return r;
}
export async function saveStep(user, id, b, c) {
  const r = await draftOf(user, id, c);
  const content = r.content; const qs = []; const ev = {};
  if (b.form_data && typeof b.form_data === 'object') {
    const f = { ...r.form_data };
    for (const fd of content.fields || []) if (b.form_data[fd.key] !== undefined) f[fd.key] = txt(b.form_data[fd.key], fd.type === 'textarea' ? 4000 : 500);
    if (b.form_data.recipient !== undefined) f.recipient = txt(b.form_data.recipient, 200);
    qs.push([`UPDATE dcms.consent_record SET form_data = $2, updated_at = now() WHERE consent_id = $1`, [id, JSON.stringify(f)]]); ev.form = Object.keys(b.form_data);
  }
  if (b.signer) {
    const s = b.signer; const rep = s.type === 'REPRESENTATIVE';
    const age = ageOf((await encounterInfo(r.encounter_id)).birth_date);
    if (!rep && age != null && age < 18) throw new WlError('Pasien di bawah 18 tahun: persetujuan diberikan oleh orang tua/wali.', 400, { code: 'REPRESENTATIVE_REQUIRED', field: 'signer' });
    if (rep) {
      if (!txt(s.name)) throw new WlError('Nama wakil pasien wajib diisi.', 400, { field: 'name' });
      if (!RELATIONSHIPS[s.relationship]) throw new WlError('Pilih hubungan wakil dengan pasien.', 400, { field: 'relationship' });
      if (!txt(s.capacity_note)) throw new WlError('Sebutkan alasan pasien diwakili (mis. anak, tidak sadar, gangguan kognitif).', 400, { field: 'capacity_note' });
    }
    const enc = await one(`SELECT full_name FROM reg.patient WHERE patient_id = $1`, [r.patient_id]);
    qs.push([`DELETE FROM dcms.consent_participant WHERE consent_id = $1 AND participant_type IN ('PATIENT','REPRESENTATIVE','INTERPRETER') AND signed_at IS NULL`, [id]]);
    qs.push([`INSERT INTO dcms.consent_participant (consent_id, participant_type, identity_ref, display_name, relationship_code, authority_basis, id_doc, capacity_note, authority_verified, verified_by, verified_at, is_signer)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $9 THEN now() END,true)`,
    [id, rep ? 'REPRESENTATIVE' : 'PATIENT', rep ? `REP:${randomUUID().slice(0, 8)}` : r.patient_id, rep ? txt(s.name, 160) : enc.full_name, rep ? s.relationship : 'self',
      rep ? txt(s.authority_basis, 300) || RELATIONSHIPS[s.relationship] : 'Pasien cakap', rep ? txt(s.id_doc, 60) || null : null, rep ? txt(s.capacity_note, 300) : null,
      rep ? !!s.authority_verified : true, rep && s.authority_verified ? user.id : (rep ? null : user.id)]]);
    if (txt(s.interpreter)) qs.push([`INSERT INTO dcms.consent_participant (consent_id, participant_type, identity_ref, display_name, authority_basis) VALUES ($1,'INTERPRETER','EXT',$2,'Penerjemah/pendamping')`, [id, txt(s.interpreter, 160)]]);
    ev.signer = rep ? 'REPRESENTATIVE' : 'PATIENT';
  }
  if (b.explanation) {
    const x = b.explanation;
    if (r.explainer_kind === 'DOCTOR' && !isDoctor(user)) throw new WlError('Penjelasan untuk persetujuan ini wajib diberikan oleh dokter.', 403, { code: 'EXPLAINER_NOT_AUTHORIZED' });
    if (r.explainer_kind === 'CLINICAL' && !isClinical(user)) throw new WlError('Penjelasan ini diberikan oleh tenaga kesehatan (dokter/perawat/bidan).', 403, { code: 'EXPLAINER_NOT_AUTHORIZED' });
    const items = {};
    for (const [key] of content.explain_items || []) { const it = x.items?.[key] || {}; items[key] = { done: !!it.done, text: txt(it.text, 2000) }; }
    const all = (content.explain_items || []).every(([key]) => items[key].done && (!content.explain_detail || items[key].text));
    const tb = ['CONFIRMED', 'NEEDS_CLARIFICATION', 'NOT_POSSIBLE', 'NOT_REQUIRED'].includes(x.teach_back) ? x.teach_back : null;
    qs.push([`DELETE FROM dcms.consent_explanation WHERE consent_id = $1`, [id]]);
    qs.push([`INSERT INTO dcms.consent_explanation (consent_id, explainer_id, profession_code, language_code, media, interpreter, explanation_items, questions, teach_back_status, notes)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`, [id, user.id, txt(user.group_nama || user.group_kode, 60), txt(x.language, 12) || 'id-ID', txt(x.media, 30) || 'Lisan', txt(x.interpreter, 160) || null,
      JSON.stringify(items), txt(x.questions, 3000) || null, tb, txt(x.notes, 1000) || null]]);
    // Penjelasan (ulang) → keputusan sebelumnya harus dikonfirmasi ulang; riwayat keputusan lama tetap ada di consent_decision
    qs.push([`UPDATE dcms.consent_record SET delivery_status = CASE WHEN $2 THEN 'DELIVERED' ELSE 'NOT_DELIVERED' END,
      decision_status = CASE WHEN domain = 'INFORM' THEN decision_status ELSE 'PENDING' END, authentication_status = 'PENDING', updated_at = now() WHERE consent_id = $1`, [id, all]]);
    ev.explained = all;
  }
  if (!qs.length) return { ok: true };
  qs.push(event(id, user.id, 'STEP_SAVED', ev, { patientId: r.patient_id, encounterId: r.encounter_id }));
  await tx(qs);
  return detail(user, id, c);
}

/* ---------- Keputusan: eksplisit, tanpa default; Inform = acknowledgement (bukan consent tindakan) ---------- */
export async function decide(user, id, b, c) {
  const r = await draftOf(user, id, c);
  const content = r.content;
  const signer = r.participants.find(p => p.is_signer);
  if (!signer) throw new WlError('Tentukan dulu pasien/wakil yang memberikan keputusan.', 400, { code: 'SIGNER_REQUIRED' });
  if (!r.explanation) throw new WlError('Catat dulu pemberian penjelasan sebelum keputusan.', 400, { code: 'EXPLANATION_REQUIRED' });
  if (!b.explicit_intent) throw new WlError('Keputusan harus dikonfirmasi secara eksplisit oleh pasien/wakil.', 400, { field: 'explicit_intent' });
  let decision = txt(b.decision, 32); let choices = null;
  const qs = [];
  if (r.domain === 'PRIVACY') {
    const prefs = content.preferences || []; choices = [];
    for (let i = 0; i < prefs.length; i++) {
      const pf = prefs[i]; const ch = b.choices?.[i];
      if (pf.kind === 'notice') { choices.push({ i, purpose: pf.purpose, choice: 'ACKNOWLEDGED' }); continue; }
      if (!['OPT_IN', 'OPT_OUT'].includes(ch)) throw new WlError(`Pilih Ya/Tidak untuk: ${pf.label}`, 400, { code: 'CHOICE_REQUIRED', field: `choice_${i}` });
      choices.push({ i, purpose: pf.purpose, channel: pf.channel || null, choice: ch, recipient: pf.recipient ? txt(b.recipient, 200) || null : null });
    }
    if (choices.some(x => x.recipient === null && prefs[x.i]?.recipient && x.choice === 'OPT_IN')) throw new WlError('Sebutkan nama & hubungan keluarga yang boleh menerima informasi.', 400, { field: 'recipient' });
    const opt = choices.filter(x => x.choice !== 'ACKNOWLEDGED');
    decision = opt.every(x => x.choice === 'OPT_IN') ? 'ACCEPTED' : opt.every(x => x.choice === 'OPT_OUT') ? 'REJECTED' : 'PARTIAL';
  } else if (!(content.decisions || []).includes(decision)) throw new WlError('Pilih keputusan pasien/wakil.', 400, { code: 'DECISION_REQUIRED', field: 'decision' });
  if (['REJECTED', 'DEFERRED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'].includes(decision) && r.domain !== 'PRIVACY' && !txt(b.reason)) throw new WlError('Alasan/catatan wajib diisi untuk keputusan ini.', 400, { field: 'reason' });
  if (r.domain !== 'INFORM' && !['DELIVERED', 'ACKNOWLEDGED'].includes(r.delivery_status) && decision === 'ACCEPTED') throw new WlError('Seluruh poin penjelasan wajib disampaikan sebelum pasien menyatakan setuju.', 400, { code: 'EXPLANATION_INCOMPLETE' });
  const inform = r.domain === 'INFORM';
  qs.push([`INSERT INTO dcms.consent_decision (consent_id, decision, decided_by, decided_by_name, explicit_intent, reason, channel, choices, recorded_by) VALUES ($1,$2,$3,$4,true,$5,$6,$7,$8)`,
    [id, decision, signer.identity_ref, signer.name, txt(b.reason, 1000) || null, ['KIOSK', 'PATIENT_DEVICE', 'STAFF_DEVICE'].includes(b.channel) ? b.channel : 'STAFF_DEVICE', choices ? JSON.stringify(choices) : null, user.id]]);
  qs.push([`UPDATE dcms.consent_record SET decision_status = $2, delivery_status = CASE WHEN $3 THEN $4 ELSE CASE WHEN delivery_status = 'DELIVERED' THEN 'ACKNOWLEDGED' ELSE delivery_status END END, updated_at = now() WHERE consent_id = $1`,
    [id, inform ? 'NOT_APPLICABLE' : decision, inform, inform ? decision : null]]);
  qs.push(event(id, user.id, 'DECISION_CAPTURED', { decision, channel: b.channel || 'STAFF_DEVICE' }, { patientId: r.patient_id, encounterId: r.encounter_id }));
  await tx(qs);
  return detail(user, id, c);
}

/* ---------- Autentikasi penanda tangan (berbasis risiko). Tidak menyimpan PIN/OTP plaintext ---------- */
const pinHash = (pin, salt = randomBytes(16).toString('hex')) => `${salt}:${scryptSync(pin, salt, 32).toString('hex')}`;
const pinOk = (pin, stored) => { const [salt, h] = String(stored).split(':'); const a = Buffer.from(h, 'hex'); const b = scryptSync(pin, salt, 32); return a.length === b.length && timingSafeEqual(a, b); };
export async function authenticate(user, id, b, c, { ua = '' } = {}) {
  const r = await draftOf(user, id, c);
  const signer = r.participants.find(p => p.is_signer);
  if (!signer) throw new WlError('Penanda tangan belum ditentukan.', 400, { code: 'SIGNER_REQUIRED' });
  if (r.decision_status === 'PENDING' && r.domain !== 'INFORM') throw new WlError('Keputusan belum dicatat.', 400, { code: 'DECISION_REQUIRED' });
  if (r.domain === 'INFORM' && !['ACKNOWLEDGED', 'NEEDS_CLARIFICATION', 'DECLINED_TO_ACKNOWLEDGE'].includes(r.delivery_status)) throw new WlError('Konfirmasi penerimaan informasi belum dicatat.', 400);
  const method = txt(b.method, 24);
  const device = ua ? sha(ua).slice(0, 24) : null;
  const log = (result, extra = {}) => [[`INSERT INTO dcms.consent_auth_event (consent_id, method, provider_code, challenge_ref, result, device_ref, detail, actor_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, method, extra.provider || null, extra.ref || null, result, device, extra.detail || null, user.id]],
  [`UPDATE dcms.consent_record SET authentication_status = $2, updated_at = now() WHERE consent_id = $1`, [id, result === 'SUCCESS' ? (method === 'STAFF_ASSISTED' ? 'BYPASSED_WITH_AUTHORITY' : 'VERIFIED') : result === 'EXPIRED' ? 'EXPIRED' : 'FAILED']],
  event(id, user.id, `AUTH_${result}`, { method, ...(extra.detail ? { detail: extra.detail } : {}) }, { patientId: r.patient_id, encounterId: r.encounter_id })];
  if (method === 'PIN') {
    if (signer.type !== 'PATIENT') throw new WlError('PIN pasien hanya untuk pasien sendiri. Wakil pasien gunakan verifikasi petugas atau OTP.', 400, { code: 'METHOD_NOT_ALLOWED' });
    const pin = txt(b.pin, 12);
    if (!/^\d{6}$/.test(pin)) throw new WlError('PIN terdiri dari 6 angka.', 400, { field: 'pin' });
    const row = await one(`SELECT * FROM dcms.patient_pin WHERE patient_id = $1`, [r.patient_id]);
    if (!row) { // Pendaftaran PIN pertama: identitas pasien wajib diverifikasi petugas (KTP/gelang)
      if (!b.identity_checked) throw new WlError('PIN belum dibuat. Verifikasi identitas pasien (KTP/gelang) lalu buat PIN baru.', 400, { code: 'PIN_NOT_SET' });
      if (/^(\d)\1{5}$/.test(pin) || ['123456', '654321', '012345'].includes(pin)) throw new WlError('PIN terlalu mudah ditebak. Hindari angka berulang/berurutan.', 400, { field: 'pin' });
      await tx([[`INSERT INTO dcms.patient_pin (patient_id, pin_hash, set_by) VALUES ($1,$2,$3) ON CONFLICT (patient_id) DO NOTHING`, [r.patient_id, pinHash(pin), user.id]],
        ...log('SUCCESS', { provider: 'DCMS-PIN', detail: 'PIN dibuat setelah verifikasi identitas oleh petugas' })]);
      return { ok: true, method, pin_created: true };
    }
    if (row.locked_until && new Date(row.locked_until) > new Date()) throw new WlError(`PIN terkunci sementara karena percobaan berulang. Coba lagi setelah ${new Date(row.locked_until).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })} atau gunakan metode lain.`, 423, { code: 'PIN_LOCKED' });
    if (!pinOk(pin, row.pin_hash)) {
      const fails = row.failed_count + 1; const lock = fails >= PIN_MAX_FAIL;
      await tx([[`UPDATE dcms.patient_pin SET failed_count = $2, locked_until = CASE WHEN $3 THEN now() + interval '${PIN_LOCK_MIN} minutes' ELSE locked_until END WHERE patient_id = $1`, [r.patient_id, lock ? 0 : fails, lock]],
        ...log('FAILED', { provider: 'DCMS-PIN', detail: lock ? 'PIN dikunci sementara' : `Percobaan gagal ke-${fails}` })]);
      throw new WlError(lock ? `PIN salah ${PIN_MAX_FAIL} kali — dikunci ${PIN_LOCK_MIN} menit.` : `PIN salah. Sisa percobaan ${PIN_MAX_FAIL - fails}.`, 401, { code: lock ? 'PIN_LOCKED' : 'PIN_INVALID' });
    }
    await tx([[`UPDATE dcms.patient_pin SET failed_count = 0, locked_until = NULL WHERE patient_id = $1`, [r.patient_id]], ...log('SUCCESS', { provider: 'DCMS-PIN' })]);
    return { ok: true, method };
  }
  if (method === 'OTP') {
    if (b.otp === 'send') {
      const recent = await one(`SELECT count(*)::int AS n FROM dcms.otp_challenge WHERE consent_id = $1 AND created_at > now() - interval '10 minutes'`, [id]);
      if (recent.n >= 3) throw new WlError('Batas kirim ulang OTP tercapai. Coba lagi 10 menit lagi atau gunakan metode lain.', 429, { code: 'OTP_RATE_LIMIT' });
      const ch = b.channel === 'email' ? 'email' : 'phone';
      const ct = await one(`SELECT encode(value_encrypted, 'hex') AS v FROM reg.patient_contact WHERE patient_id = $1 AND contact_type ~* $2 ORDER BY is_primary DESC NULLS LAST LIMIT 1`, [r.patient_id, ch === 'email' ? 'mail' : 'phone|hp|wa|mobile|telp']).catch(() => null);
      let dest = null; try { dest = ct?.v ? decrypt(ct.v) : null; } catch { dest = null; }
      if (!dest || !channelAvailable(ch)) throw new WlError('Kanal OTP terverifikasi tidak tersedia untuk pasien ini. Gunakan PIN atau verifikasi petugas.', 400, { code: 'OTP_UNAVAILABLE' });
      const code = String(randomInt(0, 1e6)).padStart(6, '0');
      const cid = randomUUID();
      await tx([[`INSERT INTO dcms.otp_challenge (challenge_id, consent_id, channel, destination_masked, code_hash, expires_at) VALUES ($1,$2,$3,$4,$5, now() + interval '${OTP_TTL_MIN} minutes')`,
        [cid, id, ch, ch === 'email' ? maskEmail(dest) : maskPhone(dest), sha(`${cid}:${code}`)]], event(id, user.id, 'OTP_SENT', { channel: ch }, { patientId: r.patient_id, encounterId: r.encounter_id })]);
      const sent = await sendMessage(ch, dest, 'Kode tanda tangan persetujuan RSUD R.T. Notopuro', `Kode OTP untuk menandatangani dokumen ${r.consent_number}: ${code}. Berlaku ${OTP_TTL_MIN} menit. Jangan berikan kode ini kepada siapa pun selain saat Anda sendiri menandatangani.`);
      if (!sent.ok) throw new WlError('OTP gagal dikirim. Coba lagi atau gunakan metode lain.', 502, { code: 'OTP_SEND_FAILED' });
      return { ok: true, challenge_id: cid, destination: ch === 'email' ? maskEmail(dest) : maskPhone(dest), expires_in: OTP_TTL_MIN * 60, ...(devEcho() ? { echo: code } : {}) };
    }
    const ch = await one(`SELECT * FROM dcms.otp_challenge WHERE challenge_id = $1 AND consent_id = $2`, [txt(b.challenge_id, 40), id]);
    if (!ch || ch.used_at) throw new WlError('Kode OTP tidak valid. Kirim ulang kode.', 400, { code: 'OTP_INVALID' });
    if (new Date(ch.expires_at) < new Date()) { await tx(log('EXPIRED', { provider: 'DCMS-OTP', ref: ch.challenge_id })); throw new WlError('Kode OTP kedaluwarsa. Kirim ulang kode.', 400, { code: 'OTP_EXPIRED' }); }
    if (ch.attempts >= OTP_MAX_TRY) throw new WlError('Percobaan OTP melebihi batas. Kirim ulang kode.', 429, { code: 'OTP_RATE_LIMIT' });
    if (sha(`${ch.challenge_id}:${txt(b.code, 8)}`) !== ch.code_hash) {
      await tx([[`UPDATE dcms.otp_challenge SET attempts = attempts + 1 WHERE challenge_id = $1`, [ch.challenge_id]], ...log('FAILED', { provider: 'DCMS-OTP', ref: ch.challenge_id })]);
      throw new WlError('Kode OTP salah.', 401, { code: 'OTP_INVALID' });
    }
    await tx([[`UPDATE dcms.otp_challenge SET used_at = now() WHERE challenge_id = $1`, [ch.challenge_id]], ...log('SUCCESS', { provider: 'DCMS-OTP', ref: ch.challenge_id })]);
    return { ok: true, method };
  }
  if (method === 'STAFF_ASSISTED') {
    if (!b.identity_checked) throw new WlError('Centang bahwa identitas penanda tangan telah diverifikasi petugas.', 400, { field: 'identity_checked' });
    const why = txt(b.reason, 300);
    if (!why) throw new WlError('Alasan verifikasi oleh petugas wajib diisi (mis. pasien tidak memiliki PIN/OTP, wakil pasien).', 400, { field: 'reason' });
    await tx(log('SUCCESS', { provider: 'STAFF', detail: `${why} — dokumen: ${txt(b.document, 60) || 'tidak disebut'}` }));
    return { ok: true, method };
  }
  if (method === 'BIOMETRIC') throw new WlError('Perangkat/SDK biometrik belum terhubung. Gunakan PIN, OTP, atau verifikasi petugas (biometrik bersifat opsional).', 501, { code: 'BIOMETRIC_UNAVAILABLE' });
  if (method === 'PSRE') throw new WlError('Integrasi TTE tersertifikasi (PSrE) belum dikonfigurasi. Gunakan tanda tangan elektronik alternatif.', 501, { code: 'PSRE_UNAVAILABLE' });
  throw new WlError('Metode autentikasi tidak dikenal.', 400);
}

/* ---------- Snapshot kanonik dokumen & hash ---------- */
async function snapshot(r, { signedAt, method }) {
  const [pt, enc, parts, ex, dec] = await Promise.all([
    one(`SELECT patient_id, mrn, full_name, birth_date::text AS birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [r.patient_id]),
    one(`SELECT encounter_id, encounter_number FROM reg.encounter WHERE encounter_id = $1`, [r.encounter_id]),
    q(`SELECT participant_type, display_name, relationship_code, authority_basis, authority_verified, signature_hash FROM dcms.consent_participant WHERE consent_id = $1 ORDER BY participant_type, display_name`, [r.consent_id]),
    one(`SELECT e.*, u.nama FROM dcms.consent_explanation e JOIN users u ON u.id = e.explainer_id WHERE e.consent_id = $1 ORDER BY explained_at DESC LIMIT 1`, [r.consent_id]),
    one(`SELECT * FROM dcms.consent_decision WHERE consent_id = $1 ORDER BY decided_at DESC LIMIT 1`, [r.consent_id]),
  ]);
  return {
    consent_number: r.consent_number, consent_id: r.consent_id, domain: r.domain, purpose: r.purpose_code,
    template: { code: r.template_code, name: r.template_name, version: r.version_no, content_hash: r.content_hash },
    patient: { id: pt.patient_id, mrn: pt.mrn, name: pt.full_name, birth_date: pt.birth_date, sex: pt.gender_code },
    encounter: enc ? { id: enc.encounter_id, number: enc.encounter_number } : null,
    procedure: r.procedure_label || r.procedure_code || null, form: r.form_data || {},
    explanation: ex ? { by: ex.nama, explainer_id: ex.explainer_id, profession: ex.profession_code, at: iso(ex.explained_at), language: ex.language_code, media: ex.media, interpreter: ex.interpreter,
      items: ex.explanation_items, questions: ex.questions, teach_back: ex.teach_back_status } : null,
    decision: dec ? { decision: dec.decision, by: dec.decided_by_name, intent: dec.explicit_intent, reason: dec.reason, choices: dec.choices, channel: dec.channel, at: iso(dec.decided_at) } : null,
    participants: parts.map(p => ({ type: p.participant_type, name: p.display_name, relationship: p.relationship_code, authority: p.authority_basis, verified: p.authority_verified, signature_hash: p.signature_hash })),
    signature: { method, signed_at: signedAt },
  };
}
const IMG_RE = /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/;
/* ---------- Tanda tangan & finalisasi ---------- */
export async function sign(user, id, b, c) {
  const r = await draftOf(user, id, c);
  if (r.domain !== 'INFORM' && r.decision_status === 'PENDING') throw new WlError('Keputusan pasien/wakil belum dicatat.', 400, { code: 'DECISION_REQUIRED' });
  if (r.domain === 'INFORM' && !INFORM_DECISIONS.includes(r.delivery_status)) throw new WlError('Konfirmasi penerimaan informasi belum dicatat.', 400, { code: 'DECISION_REQUIRED' });
  if (b.intent !== true) throw new WlError(`Pasien/wakil harus menyatakan bermaksud menandatangani dokumen ${r.consent_number} versi ${r.version_no}.`, 400, { field: 'intent' });
  const signer = r.participants.find(p => p.is_signer);
  if (!signer) throw new WlError('Penanda tangan belum ditentukan.', 400, { code: 'SIGNER_REQUIRED' });
  if (signer.type === 'REPRESENTATIVE' && !signer.authority_verified) throw new WlError('Identitas & kewenangan wakil pasien belum diverifikasi petugas.', 400, { code: 'REPRESENTATIVE_UNVERIFIED' });
  const wet = b.method === 'WET_INK_SCANNED';
  if (wet) {
    if (!IMG_RE.test(b.scan_image || '') || b.scan_image.length > 3_000_000) throw new WlError('Unggah foto formulir kertas yang sudah ditandatangani (JPG/PNG, maks ±2 MB).', 400, { field: 'scan_image' });
    if (!txt(b.downtime_reason)) throw new WlError('Sebutkan alasan memakai formulir kertas (mis. downtime sistem).', 400, { field: 'downtime_reason' });
  } else {
    const a = await one(`SELECT method, result, occurred_at FROM dcms.consent_auth_event WHERE consent_id = $1 ORDER BY occurred_at DESC LIMIT 1`, [id]);
    if (!a || a.result !== 'SUCCESS' || Date.now() - new Date(a.occurred_at) > AUTH_TTL_MIN * 60000) throw new WlError('Autentikasi penanda tangan belum berhasil atau sudah kedaluwarsa. Ulangi autentikasi.', 400, { code: 'AUTH_REQUIRED' });
    if (!IMG_RE.test(b.signature || '') || b.signature.length > 400_000) throw new WlError('Tanda tangan pasien/wakil belum dibubuhkan.', 400, { field: 'signature' });
  }
  const needWitness = r.requires_witness && ['ACCEPTED', 'REJECTED'].includes(r.decision_status);
  const w = b.witness || {};
  if (needWitness && !wet && (!txt(w.name) || !IMG_RE.test(w.signature || ''))) throw new WlError('Persetujuan ini memerlukan saksi: isi nama saksi dan tanda tangannya.', 400, { code: 'WITNESS_REQUIRED', field: 'witness' });
  const lastAuth = await one(`SELECT method FROM dcms.consent_auth_event WHERE consent_id = $1 AND result = 'SUCCESS' ORDER BY occurred_at DESC LIMIT 1`, [id]);
  const signedAt = new Date().toISOString();
  const qs = [];
  const sigHash = wet ? sha(b.scan_image) : sha(b.signature);
  qs.push([`UPDATE dcms.consent_participant SET signature_image = $2, signature_hash = $3, signed_at = $4 WHERE participant_id = $1`, [signer.participant_id, wet ? null : b.signature, sigHash, signedAt]]);
  if (needWitness && !wet) qs.push([`INSERT INTO dcms.consent_participant (consent_id, participant_type, identity_ref, display_name, relationship_code, authority_basis, signature_image, signature_hash, signed_at, authority_verified, verified_by, verified_at)
    VALUES ($1,'WITNESS',$2,$3,$4,'Saksi',$5,$6,$7,true,$8,now())`, [id, w.staff ? `USER:${user.id}` : 'EXT', txt(w.name, 160), txt(w.relationship, 60) || null, w.signature, sha(w.signature), signedAt, user.id]]);
  // Pemberi penjelasan sebagai pihak (tanpa tanda tangan gambar: identitas = akun RME yang terautentikasi)
  if (r.explanation && !r.participants.some(p => p.type === 'EXPLAINER')) qs.push([`INSERT INTO dcms.consent_participant (consent_id, participant_type, identity_ref, display_name, authority_basis, authority_verified, signed_at, verified_by, verified_at)
    VALUES ($1,'EXPLAINER',$2,$3,$4,true,$5,$6,now())`, [id, String(r.explanation.explainer_id), r.explanation.explainer_name, r.explanation.profession_code || 'PPA', signedAt, r.explanation.explainer_id]]);
  await tx(qs);
  // Snapshot dibangun dari data yang sudah tersimpan → bisa diverifikasi ulang kapan saja
  const fresh = await getRecord(id);
  const method = wet ? 'WET_INK_SCANNED' : 'ELECTRONIC_ALTERNATIVE';
  const snap = await snapshot(fresh, { signedAt, method: `${method}${lastAuth && !wet ? `+${lastAuth.method}` : ''}` });
  const hash = sha(canonical(snap));
  const until = r.validity === 'HOURS' && r.validity_hours ? new Date(Date.now() + r.validity_hours * 3600000).toISOString() : null;
  const ref = `DCMS-${hash.slice(0, 12).toUpperCase()}`;
  const q2 = [
    [`INSERT INTO dcms.consent_signature (consent_id, participant_id, signer_identity_ref, signature_method, document_hash, signed_at, validation_result, provider_transaction_ref) VALUES ($1,$2,$3,$4,$5,$6,'VALID',$7)`,
      [id, signer.participant_id, signer.identity_ref, method, hash, signedAt, ref]],
    [`INSERT INTO dcms.consent_document (consent_id, document_version, storage_uri, mime_type, content, scan_image, document_hash) VALUES ($1, 1, $2, 'application/json', $3, $4, $5)`,
      [id, `db://dcms.consent_document/${id}/1`, JSON.stringify(snap), wet ? b.scan_image : null, hash]],
    [`UPDATE dcms.consent_record SET signature_status = 'SIGNED', verification_status = 'VALID', lifecycle_status = 'ACTIVE', valid_from = $2, valid_until = $3, document_hash = $4,
       finalized_at = $2, downtime_origin = downtime_origin OR $5, authentication_status = CASE WHEN $5 THEN 'BYPASSED_WITH_AUTHORITY' ELSE authentication_status END, updated_at = now() WHERE consent_id = $1 AND lifecycle_status = 'DRAFT'`,
    [id, signedAt, until, hash, wet]],
    event(id, user.id, 'SIGNED', { method, hash, ref, witness: needWitness, downtime_reason: wet ? txt(b.downtime_reason, 300) : undefined }, { patientId: r.patient_id, encounterId: r.encounter_id }),
    event(id, 'system', 'FINALIZED', { verification: 'VALID' }, { patientId: r.patient_id, encounterId: r.encounter_id }),
    ehrEvent(user.id, r.encounter_id, r.patient_id, id, 'CONSENT_SIGNED', { number: r.consent_number, template: r.template_name, decision: r.domain === 'INFORM' ? r.delivery_status : r.decision_status }),
  ];
  // Re-consent: versi lama (template & cakupan sama) menjadi SUPERSEDED — bukti lama tetap ada
  q2.push([`UPDATE dcms.consent_record o SET lifecycle_status = 'SUPERSEDED', verification_status = 'SUPERSEDED', superseded_by = $1, updated_at = now()
    FROM dcms.consent_template_version v, dcms.consent_template t
    WHERE o.template_version_id = v.template_version_id AND v.template_id = t.template_id AND t.template_code = $2 AND o.patient_id = $3 AND o.consent_id <> $1 AND o.lifecycle_status = 'ACTIVE'
      AND ($4::uuid IS NULL OR o.encounter_id = $4) AND COALESCE(o.procedure_code, o.procedure_label, '') = $5`,
  [id, r.template_code, r.patient_id, r.validity === 'PATIENT' ? null : r.encounter_id, r.procedure_code || r.procedure_label || '']]);
  q2.push([`UPDATE dcms.consent_record SET supersedes_consent_id = (SELECT consent_id FROM dcms.consent_record WHERE superseded_by = $1 ORDER BY finalized_at DESC LIMIT 1) WHERE consent_id = $1`, [id]]);
  if (r.domain === 'PRIVACY') {
    const choices = fresh.decision?.choices || [];
    q2.push([`UPDATE dcms.privacy_preference SET effective_until = now() WHERE patient_id = $1 AND effective_until IS NULL`, [r.patient_id]]);
    const prefs = r.content.preferences || [];
    for (const x of choices) q2.push([`INSERT INTO dcms.privacy_preference (consent_id, patient_id, purpose_code, channel, recipient_ref, choice, legal_basis, effective_from) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
      [id, r.patient_id, x.purpose, x.channel || null, x.recipient || null, x.choice, prefs[x.i]?.legal_basis || 'CONSENT', signedAt]]);
  }
  await tx(q2);
  await audit(user.id, 'CONSENT_SIGNED', { patientId: r.patient_id, encounterId: r.encounter_id, detail: { consent: r.consent_number, method } });
  return detail(user, id, c);
}

/* ---------- Verifikasi integritas (AC-012): hash snapshot tersimpan & rekonstruksi dari tabel ---------- */
export async function verify(id, { actor = 'system' } = {}) {
  const r = await getRecord(id);
  if (!r.document_hash) return { consent_number: r.consent_number, status: 'NOT_FINAL', valid: false };
  const doc = await one(`SELECT content, document_hash FROM dcms.consent_document WHERE consent_id = $1 ORDER BY document_version DESC LIMIT 1`, [id]);
  const storedOk = doc && sha(canonical(doc.content)) === r.document_hash && doc.document_hash === r.document_hash;
  let rebuildOk = false;
  if (doc) {
    const snap = await snapshot(r, { signedAt: doc.content.signature?.signed_at, method: doc.content.signature?.method });
    snap.patient = { ...doc.content.patient, id: snap.patient.id }; // identitas master boleh dikoreksi; pengikatan = patient_id
    rebuildOk = sha(canonical(snap)) === r.document_hash && doc.content.patient?.id === r.patient_id;
  }
  const valid = storedOk && rebuildOk;
  if (!valid && r.verification_status !== 'INVALID') {
    await tx([[`UPDATE dcms.consent_record SET verification_status = 'INVALID', updated_at = now() WHERE consent_id = $1`, [id]],
      [`UPDATE dcms.consent_signature SET validation_result = 'INVALID' WHERE consent_id = $1`, [id]],
      event(id, actor, 'INTEGRITY_FAILED', { stored: storedOk, rebuild: rebuildOk }, { patientId: r.patient_id, encounterId: r.encounter_id })]);
  }
  return { consent_number: r.consent_number, valid, stored_ok: storedOk, rebuild_ok: rebuildOk, hash: r.document_hash, status: valid ? r.verification_status : 'INVALID', lifecycle: r.lifecycle_status };
}

/* ---------- Penarikan oleh pasien/wakil & pembatalan oleh otoritas ---------- */
export async function withdraw(user, id, b, c) {
  const r = await getRecord(id);
  await authorize(user, r.encounter_id, c, { clinical: r.domain === 'SPECIAL' });
  if (r.lifecycle_status !== 'ACTIVE') throw new WlError('Hanya persetujuan aktif yang dapat ditarik.', 409);
  if (!['ACCEPTED', 'PARTIAL'].includes(r.decision_status)) throw new WlError('Keputusan ini bukan persetujuan sehingga tidak dapat ditarik; buat keputusan baru (re-consent) bila pasien berubah pikiran.', 409);
  const reason = txt(b.reason, 500), by = txt(b.by_name, 160);
  if (!reason || !by) throw new WlError('Nama pasien/wakil yang menarik dan alasannya wajib diisi.', 400, { field: !by ? 'by_name' : 'reason' });
  const qs = [[`UPDATE dcms.consent_record SET lifecycle_status = 'WITHDRAWN', decision_status = 'WITHDRAWN', end_reason = $2, ended_by = $3, ended_at = now(), updated_at = now() WHERE consent_id = $1 AND lifecycle_status = 'ACTIVE'`, [id, `${by}: ${reason}`, user.id]],
    [`INSERT INTO dcms.consent_decision (consent_id, decision, decided_by, decided_by_name, explicit_intent, reason, recorded_by) VALUES ($1,'WITHDRAWN','WITHDRAWER',$2,true,$3,$4)`, [id, by, reason, user.id]],
    event(id, user.id, 'WITHDRAWN', { by, reason }, { patientId: r.patient_id, encounterId: r.encounter_id }),
    ehrEvent(user.id, r.encounter_id, r.patient_id, id, 'CONSENT_WITHDRAWN', { number: r.consent_number, reason })];
  if (r.domain === 'PRIVACY') qs.push([`UPDATE dcms.privacy_preference SET effective_until = now() WHERE consent_id = $1 AND effective_until IS NULL AND choice = 'OPT_IN'`, [id]]);
  await tx(qs);
  // Notifikasi DPJP bila persetujuan tindakan ditarik (evaluasi tindakan, FR-014)
  if (r.domain === 'SPECIAL') await q(`INSERT INTO notifications (user_id, level, title, message) SELECT user_id, 'warning', $2, $3 FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`,
    [r.encounter_id, `Persetujuan tindakan ditarik: ${r.consent_number}`, `${r.procedure_label || r.template_name} — ${reason}. Evaluasi rencana tindakan.`]).catch(() => {});
  return detail(user, id, c);
}
export async function revoke(user, id, b, c) {
  const r = await getRecord(id);
  if (!['ACTIVE', 'EXPIRED'].includes(r.lifecycle_status)) throw new WlError('Hanya persetujuan final yang dapat dibatalkan otoritas.', 409);
  const reason = txt(b.reason, 500); if (!reason) throw new WlError('Alasan & dasar kewenangan pembatalan wajib diisi.', 400, { field: 'reason' });
  await tx([[`UPDATE dcms.consent_record SET lifecycle_status = 'REVOKED', signature_status = 'REVOKED', verification_status = 'INVALID', end_reason = $2, ended_by = $3, ended_at = now(), updated_at = now() WHERE consent_id = $1`, [id, reason, user.id]],
    [`UPDATE dcms.consent_signature SET validation_result = 'INVALID' WHERE consent_id = $1`, [id]],
    event(id, user.id, 'REVOKED', { reason }, { patientId: r.patient_id, encounterId: r.encounter_id }),
    ehrEvent(user.id, r.encounter_id, r.patient_id, id, 'CONSENT_REVOKED', { number: r.consent_number, reason })]);
  return detail(user, id, c);
}
export async function voidDraft(user, id, b, c) {
  const r = await draftOf(user, id, c);
  const reason = txt(b.reason, 300); if (!reason) throw new WlError('Alasan pembatalan draft wajib diisi.', 400, { field: 'reason' });
  await tx([[`UPDATE dcms.consent_record SET lifecycle_status = 'ARCHIVED', end_reason = $2, ended_by = $3, ended_at = now(), updated_at = now() WHERE consent_id = $1 AND lifecycle_status = 'DRAFT'`, [id, reason, user.id]],
    event(id, user.id, 'DRAFT_VOIDED', { reason }, { patientId: r.patient_id, encounterId: r.encounter_id })]);
  return { ok: true };
}

/* ---------- Consent Gate (bab 17) ---------- */
async function rulesFor(order) {
  return q(`SELECT * FROM dcms.gate_rule WHERE active AND ((match_type = 'SERVICE_CATEGORY' AND match_value = $1) OR (match_type = 'SERVICE_CODE' AND match_value = ANY($2)))`, [order.category, order.codes || []]);
}
export async function checkGate({ patientId, encounterId, templateCode, orderId = null, codes = [], procedure = null }) {
  const now = new Date();
  const rows = await q(`SELECT r.*, t.template_code, COALESCE((SELECT json_agg(json_build_object('type', s.scope_type, 'code', s.scope_code)) FROM dcms.consent_scope s WHERE s.consent_id = r.consent_id), '[]') AS scopes,
      EXISTS (SELECT 1 FROM dcms.consent_participant p WHERE p.consent_id = r.consent_id AND p.is_signer AND p.authority_verified) AS signer_ok
    FROM dcms.consent_record r JOIN dcms.consent_template_version v USING (template_version_id) JOIN dcms.consent_template t USING (template_id)
    WHERE r.patient_id = $1 AND r.encounter_id = $2 AND t.template_code = $3 AND r.lifecycle_status <> 'ARCHIVED' ORDER BY r.created_at DESC`, [patientId, encounterId, templateCode]);
  const matches = x => (x.scopes || []).some(s => (orderId && s.type === 'SERVICE_ORDER' && s.code === orderId) || (s.type === 'SERVICE_CODE' && codes.includes(s.code))
    || (procedure && s.type === 'PROCEDURE' && (s.code === procedure || false)));
  const inScope = rows.filter(matches);
  const exc = await one(`SELECT exception_id, created_at FROM dcms.emergency_exception WHERE encounter_id = $1 AND template_code = $2 AND ($3::text IS NULL OR source_ref = $3) ORDER BY created_at DESC LIMIT 1`,
    [encounterId, templateCode, orderId]);
  const block = (code, consent = null) => ({ allowed: !!exc, gate_status: exc ? 'EMERGENCY_EXCEPTION' : 'BLOCKED', code: exc ? 'EMERGENCY_REVIEW_REQUIRED' : code, consent_id: consent?.consent_id || null,
    consent_number: consent?.consent_number || null, exception_id: exc?.exception_id || null, checked_at: now.toISOString() });
  if (!rows.length) return block('CONSENT_REQUIRED');
  if (!inScope.length) return block(rows.some(x => x.lifecycle_status === 'ACTIVE') ? 'SCOPE_MISMATCH' : 'CONSENT_REQUIRED');
  const cs = inScope[0];
  if (cs.lifecycle_status === 'DRAFT') return block('CONSENT_PENDING', cs);
  if (cs.decision_status === 'REJECTED') return block('CONSENT_REJECTED', cs);
  if (cs.decision_status === 'DEFERRED') return block('CONSENT_DEFERRED', cs);
  if (cs.lifecycle_status === 'WITHDRAWN') return block('CONSENT_WITHDRAWN', cs);
  if (cs.lifecycle_status === 'EXPIRED' || (cs.valid_until && new Date(cs.valid_until) < now)) return block('CONSENT_EXPIRED', cs);
  if (cs.lifecycle_status !== 'ACTIVE') return block('CONSENT_NOT_ACTIVE', cs);
  if (cs.decision_status !== 'ACCEPTED') return block('CONSENT_NOT_ACCEPTED', cs);
  if (cs.verification_status !== 'VALID') return block('SIGNATURE_INVALID', cs);
  if (!cs.signer_ok) return block('REPRESENTATIVE_UNVERIFIED', cs);
  return { allowed: true, gate_status: 'VALID', code: 'OK', consent_id: cs.consent_id, consent_number: cs.consent_number, domain: 'SPECIAL', scope_match: true,
    decision_status: cs.decision_status, signature_status: cs.signature_status, verification_status: cs.verification_status, checked_at: now.toISOString() };
}
export const GATE_MSG = {
  CONSENT_REQUIRED: 'Belum ada persetujuan tindakan yang wajib', CONSENT_PENDING: 'Persetujuan tindakan masih draft (belum ditandatangani)',
  CONSENT_REJECTED: 'Pasien/wakil MENOLAK tindakan', CONSENT_DEFERRED: 'Keputusan pasien ditunda', CONSENT_WITHDRAWN: 'Persetujuan telah ditarik pasien',
  CONSENT_EXPIRED: 'Persetujuan kedaluwarsa', CONSENT_NOT_ACTIVE: 'Persetujuan tidak aktif', CONSENT_NOT_ACCEPTED: 'Persetujuan tidak berstatus setuju',
  SCOPE_MISMATCH: 'Persetujuan yang ada untuk tindakan lain (cakupan tidak sesuai)', SIGNATURE_INVALID: 'Tanda tangan/dokumen tidak valid',
  REPRESENTATIVE_UNVERIFIED: 'Kewenangan wakil belum diverifikasi', EMERGENCY_REVIEW_REQUIRED: 'Pengecualian gawat darurat tercatat — wajib review', OK: 'Persetujuan valid',
};
/* Order penunjang pada episode yang terkena aturan gate */
export async function gateForEncounter(encounterId, patientId) {
  const orders = await q(`SELECT o.id, o.number, o.category, o.status, o.ordered_at, string_agg(i.name, ', ' ORDER BY i.seq) AS names, array_agg(i.service_code) AS codes
    FROM cws.service_order o JOIN cws.service_order_item i ON i.order_id = o.id WHERE o.encounter_id = $1 AND o.status <> 'cancelled' GROUP BY o.id ORDER BY o.ordered_at DESC`, [encounterId]).catch(() => []);
  const out = [];
  for (const o of orders) {
    const rules = await rulesFor(o);
    for (const rl of rules) out.push({ order: { id: o.id, number: o.number, category: o.category, status: o.status, names: o.names }, rule: { template_code: rl.template_code, mode: rl.mode, note: rl.note },
      gate: await checkGate({ patientId, encounterId, templateCode: rl.template_code, orderId: o.id, codes: o.codes }) });
  }
  return out.map(g => ({ ...g, message: GATE_MSG[g.gate.code] }));
}
/* Dipanggil worklist penunjang sebelum tindakan dimulai. BLOCK → WlError 409; WARN → tercatat & dikembalikan sebagai peringatan */
export async function enforceForOrder(user, orderId) {
  const o = await one(`SELECT o.id, o.number, o.category, o.encounter_id, o.patient_id, array_agg(i.service_code) AS codes FROM cws.service_order o JOIN cws.service_order_item i ON i.order_id = o.id WHERE o.id = $1 GROUP BY o.id`, [orderId]);
  if (!o) return { warnings: [] };
  const rules = await rulesFor(o).catch(() => []);
  const warnings = [];
  for (const rl of rules) {
    const g = await checkGate({ patientId: o.patient_id, encounterId: o.encounter_id, templateCode: rl.template_code, orderId: o.id, codes: o.codes });
    if (g.allowed) { if (g.gate_status === 'EMERGENCY_EXCEPTION') warnings.push(`${o.number}: ${GATE_MSG.EMERGENCY_REVIEW_REQUIRED}`); continue; }
    await tx([event(g.consent_id, user.id, rl.mode === 'BLOCK' ? 'GATE_BLOCKED' : 'GATE_WARNED', { order: o.number, code: g.code, template: rl.template_code }, { patientId: o.patient_id, encounterId: o.encounter_id })]);
    if (rl.mode === 'BLOCK') throw new WlError(`Consent Gate: ${GATE_MSG[g.code]} untuk ${o.number}. Lengkapi Persetujuan Tindakan di EHR › Persetujuan, atau catat pengecualian gawat darurat oleh dokter berwenang.`, 409, { code: g.code, gate: g });
    warnings.push(`${o.number}: ${GATE_MSG[g.code]} (mode peringatan)`);
  }
  return { warnings };
}

/* ---------- Pengecualian gawat darurat & review pascakejadian ---------- */
export async function addException(user, encounterId, b, c) {
  if (!isDoctor(user)) throw new WlError('Pengecualian gawat darurat hanya dapat dicatat oleh dokter berwenang.', 403, { code: 'ACC-403' });
  await authorize(user, encounterId, c, { clinical: true });
  const enc = await encounterInfo(encounterId);
  const reason = txt(b.reason, 1000), basis = txt(b.clinical_basis, 1000);
  if (!reason || !basis) throw new WlError('Alasan kegawatdaruratan dan dasar klinis wajib diisi.', 400, { field: !reason ? 'reason' : 'clinical_basis' });
  if (!b.confirm) throw new WlError('Konfirmasi bahwa kondisi memenuhi kriteria gawat darurat sesuai SOP dan pasien/wakil tidak dapat dimintai persetujuan tepat waktu.', 400, { field: 'confirm' });
  const id = randomUUID();
  await tx([[`INSERT INTO dcms.emergency_exception (exception_id, patient_id, encounter_id, template_code, procedure_label, source_ref, reason, clinical_basis, authorized_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, enc.patient_id, encounterId, txt(b.template_code, 80) || 'SC-TINDAKAN', txt(b.procedure_label, 300) || null, txt(b.order_id, 40) || null, reason, basis, user.id]],
  event(null, user.id, 'EMERGENCY_EXCEPTION', { exception_id: id, procedure: txt(b.procedure_label, 300), order: txt(b.order_id, 40) }, { patientId: enc.patient_id, encounterId }),
  ehrEvent(user.id, encounterId, enc.patient_id, id, 'CONSENT_EMERGENCY_EXCEPTION', { reason })]);
  await q(`INSERT INTO notifications (user_id, level, title, message) SELECT DISTINCT u.id, 'warning', $1, $2 FROM users u JOIN role_menu_permissions p ON p.group_id = u.group_id
    WHERE p.menu_code = $3 AND p.can_write AND u.active`, ['Pengecualian consent gawat darurat', `${enc.encounter_number} — ${reason}. Wajib review pascakejadian.`, MENU.review]).catch(() => {});
  return { exception_id: id };
}
export async function reviewException(user, id, b) {
  const st = ['APPROVED', 'FLAGGED'].includes(b.status) ? b.status : null;
  if (!st || !txt(b.note)) throw new WlError('Pilih hasil review dan isi catatan.', 400);
  const x = await one(`SELECT * FROM dcms.emergency_exception WHERE exception_id = $1`, [id]);
  if (!x) throw new WlError('Data tidak ditemukan.', 404);
  if (x.authorized_by === user.id) throw new WlError('Review dilakukan oleh pihak lain dari dokter yang mencatat pengecualian.', 403);
  await tx([[`UPDATE dcms.emergency_exception SET review_status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() WHERE exception_id = $1`, [id, st, txt(b.note, 1000), user.id]],
    event(null, user.id, 'EMERGENCY_REVIEWED', { exception_id: id, status: st }, { patientId: x.patient_id, encounterId: x.encounter_id })]);
  return { ok: true };
}

/* ---------- Dashboard & laporan (FR-018, BR-014) ---------- */
export async function dashboard({ domain = '', status = '', q: s = '', from = '', to = '', page = 1 } = {}) {
  const term = txt(s, 60);
  const d1 = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : null, d2 = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : null;
  const ST = { draft: `r.lifecycle_status = 'DRAFT'`, waiting: `r.lifecycle_status = 'DRAFT' AND (r.decision_status <> 'PENDING' OR r.delivery_status IN ('ACKNOWLEDGED','NEEDS_CLARIFICATION','DECLINED_TO_ACKNOWLEDGE'))`,
    valid: `r.lifecycle_status = 'ACTIVE' AND r.verification_status = 'VALID'`, rejected: `r.decision_status = 'REJECTED' AND r.lifecycle_status = 'ACTIVE'`,
    ended: `r.lifecycle_status IN ('WITHDRAWN','REVOKED','EXPIRED','SUPERSEDED')`, invalid: `r.verification_status = 'INVALID'` };
  const where = `r.lifecycle_status <> 'ARCHIVED' AND ($1 = '' OR r.domain = $1) AND (${ST[status] || 'true'})
    AND ($2 = '' OR p.full_name ILIKE $3 OR p.mrn ILIKE $3 OR r.consent_number ILIKE $3 OR e.encounter_number ILIKE $3)
    AND ($4::date IS NULL OR r.created_at >= ($4::date)::timestamp AT TIME ZONE 'Asia/Jakarta') AND ($5::date IS NULL OR r.created_at < ($5::date + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')`;
  const params = [domain, term, `%${term}%`, d1, d2];
  const lim = 20, off = (Math.max(1, Number(page) || 1) - 1) * lim;
  const [rows, total, kpi, pending, gc] = await Promise.all([
    q(`SELECT r.consent_id, r.consent_number, r.domain, r.purpose_code, r.procedure_label, r.decision_status, r.delivery_status, r.signature_status, r.verification_status, r.lifecycle_status,
        r.created_at, r.finalized_at, r.downtime_origin, t.template_name, p.full_name, p.mrn, e.encounter_number, e.encounter_id, u.nama AS created_by_name,
        (SELECT u2.nama FROM dcms.consent_explanation x JOIN users u2 ON u2.id = x.explainer_id WHERE x.consent_id = r.consent_id LIMIT 1) AS explainer_name
      FROM dcms.consent_record r JOIN dcms.consent_template_version v USING (template_version_id) JOIN dcms.consent_template t USING (template_id)
      JOIN reg.patient p ON p.patient_id = r.patient_id LEFT JOIN reg.encounter e ON e.encounter_id = r.encounter_id LEFT JOIN users u ON u.id = r.created_by
      WHERE ${where} ORDER BY r.created_at DESC LIMIT ${lim} OFFSET ${off}`, params),
    one(`SELECT count(*)::int AS n FROM dcms.consent_record r JOIN reg.patient p ON p.patient_id = r.patient_id LEFT JOIN reg.encounter e ON e.encounter_id = r.encounter_id WHERE ${where}`, params),
    one(`SELECT count(*) FILTER (WHERE lifecycle_status = 'DRAFT')::int AS draft,
        count(*) FILTER (WHERE lifecycle_status = 'DRAFT' AND (decision_status <> 'PENDING' OR delivery_status IN ('ACKNOWLEDGED','NEEDS_CLARIFICATION','DECLINED_TO_ACKNOWLEDGE')))::int AS waiting,
        count(*) FILTER (WHERE lifecycle_status = 'ACTIVE' AND verification_status = 'VALID')::int AS valid,
        count(*) FILTER (WHERE lifecycle_status = 'ACTIVE' AND decision_status = 'REJECTED')::int AS rejected,
        count(*) FILTER (WHERE lifecycle_status IN ('WITHDRAWN','REVOKED','EXPIRED','SUPERSEDED'))::int AS ended,
        count(*) FILTER (WHERE verification_status = 'INVALID')::int AS invalid FROM dcms.consent_record WHERE lifecycle_status <> 'ARCHIVED'`),
    one(`SELECT count(*)::int AS n FROM dcms.emergency_exception WHERE review_status = 'PENDING'`),
    one(`SELECT count(*)::int AS episodes, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM dcms.consent_record r JOIN dcms.consent_template_version v USING (template_version_id) JOIN dcms.consent_template t USING (template_id)
        WHERE r.encounter_id = e.encounter_id AND r.domain = 'GENERAL' AND r.lifecycle_status = 'ACTIVE' AND r.decision_status = 'ACCEPTED'))::int AS with_gc
      FROM reg.encounter e WHERE e.status NOT IN ('cancelled','entered-in-error') AND COALESCE(e.period_start, e.created_at) > now() - interval '30 days'`),
  ]);
  return { rows, total: total.n, page: Number(page) || 1, limit: lim, kpi: { ...kpi, emergency_pending: pending.n }, gc_completion: gc };
}
export async function exceptionsList({ status = 'PENDING' } = {}) {
  return q(`SELECT x.*, u.nama AS authorized_by_name, rv.nama AS reviewed_by_name, p.full_name, p.mrn, e.encounter_number, fc.consent_number AS followup_number, fc.lifecycle_status AS followup_status
    FROM dcms.emergency_exception x JOIN users u ON u.id = x.authorized_by LEFT JOIN users rv ON rv.id = x.reviewed_by JOIN reg.patient p ON p.patient_id = x.patient_id
    JOIN reg.encounter e ON e.encounter_id = x.encounter_id LEFT JOIN dcms.consent_record fc ON fc.consent_id = x.followup_consent_id
    WHERE ($1 = '' OR x.review_status = $1) ORDER BY x.created_at DESC LIMIT 200`, [status === 'ALL' ? '' : status]);
}
export async function events({ consentId = '', type = '', page = 1 } = {}) {
  const lim = 50, off = (Math.max(1, Number(page) || 1) - 1) * lim;
  return q(`SELECT ev.event_id, ev.consent_id, ev.event_type, ev.actor_ref, ev.event_payload, ev.occurred_at, r.consent_number, u.nama AS actor_name, p.mrn
    FROM dcms.consent_event ev LEFT JOIN dcms.consent_record r ON r.consent_id = ev.consent_id LEFT JOIN users u ON u.id::text = ev.actor_ref
    LEFT JOIN reg.patient p ON p.patient_id = COALESCE(ev.patient_id, r.patient_id)
    WHERE ($1 = '' OR ev.consent_id::text = $1) AND ($2 = '' OR ev.event_type = $2) ORDER BY ev.occurred_at DESC, ev.event_id DESC LIMIT ${lim} OFFSET ${off}`, [consentId, type]);
}
export async function recordEvents(id) {
  return q(`SELECT ev.event_type, ev.actor_ref, ev.event_payload, ev.occurred_at, u.nama AS actor_name FROM dcms.consent_event ev
    LEFT JOIN users u ON u.id::text = ev.actor_ref WHERE ev.consent_id = $1 ORDER BY ev.occurred_at, ev.event_id`, [id]);
}

/* ---------- Template & aturan gate (versioning; versi APPROVED tidak dapat ditimpa) ---------- */
export async function templateAdmin() {
  const [tpl, rules] = await Promise.all([
    q(`SELECT t.*, COALESCE((SELECT json_agg(json_build_object('id', v.template_version_id, 'version_no', v.version_no, 'status', v.approval_status, 'effective_from', v.effective_from, 'effective_to', v.effective_to,
        'note', v.note, 'content', v.content, 'content_hash', v.content_hash, 'approved_by', au.nama, 'approved_at', v.approved_at, 'created_by', cu.nama, 'created_at', v.created_at,
        'used', (SELECT count(*) FROM dcms.consent_record r WHERE r.template_version_id = v.template_version_id)) ORDER BY v.version_no DESC)
        FROM dcms.consent_template_version v LEFT JOIN users au ON au.id = v.approved_by LEFT JOIN users cu ON cu.id = v.created_by WHERE v.template_id = t.template_id), '[]') AS versions
      FROM dcms.consent_template t ORDER BY t.domain, t.sort`),
    q(`SELECT g.*, u.nama AS updated_by_name FROM dcms.gate_rule g LEFT JOIN users u ON u.id = g.updated_by ORDER BY g.match_type, g.match_value`),
  ]);
  return { templates: tpl, rules, categories: await q(`SELECT DISTINCT category FROM cws.service ORDER BY 1`).catch(() => []) };
}
function cleanContent(c0, domain) {
  const c = c0 && typeof c0 === 'object' ? c0 : {};
  const sections = (Array.isArray(c.sections) ? c.sections : []).map(s => ({ title: txt(s.title, 200), body: txt(s.body, 4000) })).filter(s => s.title || s.body).slice(0, 30);
  const items = (Array.isArray(c.explain_items) ? c.explain_items : []).map(x => (Array.isArray(x) ? [txt(x[0], 40).replace(/[^\w]/g, '_') || `i${randomInt(1e6)}`, txt(x[1], 200), txt(x[2], 300)] : null)).filter(x => x && x[1]).slice(0, 30);
  const fields = (Array.isArray(c.fields) ? c.fields : []).map(f => ({ key: txt(f.key, 40).replace(/[^\w]/g, '_'), label: txt(f.label, 200), type: f.type === 'textarea' ? 'textarea' : 'text', required: !!f.required, ...(f.prefill ? { prefill: txt(f.prefill, 20) } : {}) })).filter(f => f.key && f.label).slice(0, 20);
  const out = { intro: txt(c.intro, 3000), sections, fields, explain_items: items, explain_detail: !!c.explain_detail, statement: txt(c.statement, 2000) };
  out.decisions = domain === 'INFORM' ? INFORM_DECISIONS : domain === 'PRIVACY' ? ['ACCEPTED', 'PARTIAL', 'REJECTED'] : (Array.isArray(c.decisions) ? c.decisions.filter(x => ['ACCEPTED', 'REJECTED', 'DEFERRED'].includes(x)) : ['ACCEPTED', 'REJECTED']);
  if (!out.decisions.length) out.decisions = ['ACCEPTED', 'REJECTED'];
  if (domain === 'PRIVACY') out.preferences = (Array.isArray(c.preferences) ? c.preferences : []).map(p => ({ purpose: txt(p.purpose, 60), label: txt(p.label, 300), ...(p.channel ? { channel: txt(p.channel, 20) } : {}), ...(p.recipient ? { recipient: true } : {}),
    legal_basis: txt(p.legal_basis, 30) || 'CONSENT', ...(p.kind === 'notice' ? { kind: 'notice' } : {}) })).filter(p => p.purpose && p.label).slice(0, 20);
  return out;
}
export async function templateAction(user, b) {
  const act = b.action;
  if (act === 'new_version' || act === 'save_draft') {
    const t = await one(`SELECT * FROM dcms.consent_template WHERE template_id = $1`, [b.template_id]); if (!t) throw new WlError('Template tidak ditemukan.', 404);
    const content = cleanContent(b.content, t.domain); const json = JSON.stringify(content);
    if (act === 'save_draft' && b.version_id) {
      const v = await one(`SELECT approval_status FROM dcms.consent_template_version WHERE template_version_id = $1 AND template_id = $2`, [b.version_id, t.template_id]);
      if (!v || v.approval_status !== 'DRAFT') throw new WlError('Hanya versi DRAFT yang dapat diubah. Buat versi baru.', 409);
      await q(`UPDATE dcms.consent_template_version SET content = $2, content_hash = $3, note = $4 WHERE template_version_id = $1`, [b.version_id, json, sha(json), txt(b.note, 500) || null]);
      return { ok: true };
    }
    const r = await one(`INSERT INTO dcms.consent_template_version (template_id, version_no, content, content_hash, approval_status, note, created_by)
      SELECT $1, COALESCE(max(version_no), 0) + 1, $2, $3, 'DRAFT', $4, $5 FROM dcms.consent_template_version WHERE template_id = $1 RETURNING template_version_id, version_no`, [t.template_id, json, sha(json), txt(b.note, 500) || null, user.id]);
    return { ok: true, ...r };
  }
  if (act === 'submit' || act === 'approve' || act === 'retire') {
    const v = await one(`SELECT v.*, t.template_code FROM dcms.consent_template_version v JOIN dcms.consent_template t USING (template_id) WHERE template_version_id = $1`, [b.version_id]);
    if (!v) throw new WlError('Versi tidak ditemukan.', 404);
    if (act === 'submit') { if (v.approval_status !== 'DRAFT') throw new WlError('Hanya versi DRAFT yang dapat diajukan.', 409); await q(`UPDATE dcms.consent_template_version SET approval_status = 'REVIEW' WHERE template_version_id = $1`, [v.template_version_id]); }
    if (act === 'approve') {
      if (v.approval_status !== 'REVIEW') throw new WlError('Ajukan versi untuk review sebelum disetujui.', 409);
      if (v.created_by === user.id) throw new WlError('Penyusun template tidak dapat menyetujui versinya sendiri (pemisahan tugas).', 403);
      if (!txt(b.approval_ref)) throw new WlError('Isi nomor/dasar pengesahan (mis. SK Direktur / notulen Komite).', 400, { field: 'approval_ref' });
      await tx([[`UPDATE dcms.consent_template_version SET approval_status = 'RETIRED', effective_to = now() WHERE template_id = $1 AND approval_status = 'APPROVED'`, [v.template_id]],
        [`UPDATE dcms.consent_template_version SET approval_status = 'APPROVED', approved_by = $2, approved_at = now(), effective_from = now(), note = concat_ws(' — ', note, $3::text) WHERE template_version_id = $1`, [v.template_version_id, user.id, `Pengesahan: ${txt(b.approval_ref, 200)}`]]]);
    }
    if (act === 'retire') await q(`UPDATE dcms.consent_template_version SET approval_status = 'RETIRED', effective_to = now() WHERE template_version_id = $1 AND approval_status IN ('DRAFT','REVIEW')`, [v.template_version_id]);
    await tx([event(null, user.id, `TEMPLATE_${act.toUpperCase()}`, { template: v.template_code, version: v.version_no })]);
    return { ok: true };
  }
  if (act === 'toggle_template') { await q(`UPDATE dcms.consent_template SET active = NOT active WHERE template_id = $1`, [b.template_id]); return { ok: true }; }
  if (act === 'save_rule') {
    const mode0 = b.mode === 'BLOCK' ? 'BLOCK' : 'WARN';
    if (b.rule_id) {
      const ex = await one(`UPDATE dcms.gate_rule SET mode = $2, active = $3, note = $4, updated_by = $5, updated_at = now() WHERE rule_id = $1 RETURNING match_type, match_value`, [b.rule_id, mode0, b.active !== false, txt(b.note, 300) || null, user.id]);
      if (!ex) throw new WlError('Aturan tidak ditemukan.', 404);
      await tx([event(null, user.id, 'GATE_RULE_SAVED', { match: `${ex.match_type}:${ex.match_value}`, mode: mode0, active: b.active !== false })]);
      return { ok: true };
    }
    const mt = ['SERVICE_CATEGORY', 'SERVICE_CODE'].includes(b.match_type) ? b.match_type : null;
    const tc = await one(`SELECT 1 FROM dcms.consent_template WHERE template_code = $1 AND domain = 'SPECIAL'`, [txt(b.template_code, 80)]);
    if (!mt || !txt(b.match_value) || !tc) throw new WlError('Lengkapi jenis pencocokan, nilai, dan template Special Consent.', 400);
    const mode = b.mode === 'BLOCK' ? 'BLOCK' : 'WARN';
    await q(`INSERT INTO dcms.gate_rule (match_type, match_value, template_code, mode, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (match_type, match_value, template_code) DO UPDATE SET mode = EXCLUDED.mode, active = true, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [mt, txt(b.match_value, 100).toUpperCase(), txt(b.template_code, 80), mode, txt(b.note, 300) || null, user.id]);
    await tx([event(null, user.id, 'GATE_RULE_SAVED', { match: `${mt}:${txt(b.match_value, 100)}`, mode, active: b.active !== false })]);
    return { ok: true };
  }
  throw new WlError('Aksi tidak dikenal.', 400);
}

/* ---------- Dokumen untuk cetak & verifikasi publik ---------- */
export async function printable(user, id, c) {
  const r = await getRecord(id);
  await authorize(user, r.encounter_id, c, { clinical: r.domain === 'SPECIAL' });
  const doc = await one(`SELECT content, scan_image IS NOT NULL AS has_scan FROM dcms.consent_document WHERE consent_id = $1 ORDER BY document_version DESC LIMIT 1`, [id]);
  const sigs = await q(`SELECT participant_type, display_name, relationship_code, signature_image, signed_at FROM dcms.consent_participant WHERE consent_id = $1 AND (signature_image IS NOT NULL OR participant_type = 'EXPLAINER')`, [id]);
  const enc = await encounterInfo(r.encounter_id);
  await audit(user.id, 'PRINT_CONSENT', { patientId: r.patient_id, encounterId: r.encounter_id, detail: { consent: r.consent_number } });
  await tx([event(id, user.id, 'DOCUMENT_ACCESSED', { purpose: 'print' }, { patientId: r.patient_id, encounterId: r.encounter_id })]);
  return { record: publicRecord(r), doc: doc?.content || null, has_scan: !!doc?.has_scan, signatures: sigs, encounter: enc };
}
export async function publicVerify(id, h) {
  if (!/^[0-9a-f-]{36}$/.test(String(id)) || !/^[0-9a-f]{8,64}$/.test(String(h || ''))) return null;
  const r = await one(`SELECT r.consent_id, r.consent_number, r.domain, r.document_hash, r.lifecycle_status, r.verification_status, r.decision_status, r.delivery_status, r.finalized_at, t.template_name, v.version_no, p.full_name
    FROM dcms.consent_record r JOIN dcms.consent_template_version v USING (template_version_id) JOIN dcms.consent_template t USING (template_id) JOIN reg.patient p ON p.patient_id = r.patient_id WHERE r.consent_id = $1`, [id]);
  if (!r || !r.document_hash || !r.document_hash.startsWith(h)) return { found: false };
  const v = await verify(id, { actor: 'public-verify' });
  const initials = String(r.full_name || '').split(/\s+/).filter(Boolean).map(w => `${w[0]}.`).join(' ');
  return { found: true, number: r.consent_number, template: r.template_name, version: r.version_no, domain: DOMAIN_LABEL[r.domain], initials, finalized_at: r.finalized_at,
    integrity: v.valid, lifecycle: r.lifecycle_status, decision: r.domain === 'INFORM' ? r.delivery_status : r.decision_status, hash: r.document_hash };
}

/* Cari episode aktif (untuk petugas memulai persetujuan dari Dashboard) */
export async function episodes(term) {
  const t = txt(term, 60); if (t.length < 2) return [];
  return q(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, e.period_start, p.full_name, p.mrn, c.name AS clinic_name,
      EXISTS (SELECT 1 FROM dcms.consent_record r WHERE r.encounter_id = e.encounter_id AND r.domain = 'GENERAL' AND r.lifecycle_status = 'ACTIVE' AND r.decision_status = 'ACCEPTED') AS has_gc
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code
    WHERE e.status NOT IN ('cancelled','entered-in-error') AND COALESCE(e.period_start, e.created_at) > now() - interval '45 days'
      AND (p.full_name ILIKE $1 OR p.mrn ILIKE $1 OR e.encounter_number ILIKE $1) ORDER BY COALESCE(e.period_start, e.created_at) DESC LIMIT 12`, [`%${t}%`]);
}
