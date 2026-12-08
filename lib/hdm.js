import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { ppaKind } from './cws-soap';
import { canonical } from './dcms';
import { verifyPassword } from './auth';
import { revealIdentifier } from './registration';
import { render, fmtDate } from './hdm-render';
export { render };
import { parseTemplate, classify, variantOf, similarity, containment, slug, cleanFileTitle } from './hdm-parse';

/* Hospital Document Management (HDM) — surat keterangan/pengantar/pernyataan pasien di dalam modul Persetujuan Pasien.
   Prinsip efisiensi input: field ber-binding terisi otomatis dari RME (dengan jejak sumber/provenance); petugas hanya
   melengkapi isian manual. Terbit = gate lolos + autentikasi ulang penandatangan → nomor atomik, snapshot kanonik, SHA-256,
   token QR. Dokumen terbit tidak bisa diubah (trigger); koreksi = terbit ulang (supersede). Jejak append-only. */

export const MENU = { docs: 'svc.consent.docs', create: 'svc.consent.docs.create', sign: 'svc.consent.docs.sign', revoke: 'svc.consent.docs.revoke', template: 'svc.consent.template' };
export const ALL_MENUS = Object.values(MENU);
const REG_MENUS = ['svc.pendaftaran.loket', 'svc.pendaftaran.igd'];
export const CATEGORY = { MED: 'Keterangan Medis', ADM: 'Keterangan Administratif', REF: 'Pengantar & Korespondensi', DEC: 'Pernyataan Pasien/Keluarga', CON: 'Persetujuan Klinis (DCMS)' };
export const STATUS = { DRAFT: 'Draft', SUBMITTED: 'Menunggu tanda tangan', NEEDS_CORRECTION: 'Perlu koreksi', ISSUED: 'Terbit', REVOKED: 'Dicabut', SUPERSEDED: 'Digantikan', CANCELLED: 'Dibatalkan' };
const SOURCE = { patient: 'Data pasien (MPI)', clinical: 'RME klinis', admin: 'Episode / admisi', vital: 'TTV terakhir', manual: 'Isian petugas', default: 'Bawaan template' };
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

const txt = (v, n = 2000) => (v == null ? '' : String(v).trim().slice(0, n));
const sha = s => createHash('sha256').update(s).digest('hex');
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const jakarta = (d = new Date()) => new Date(new Date(d).toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
const isoDay = v => (v ? jakarta(v).toLocaleDateString('sv-SE') : '');
const ageOf = bd => { if (!bd) return null; const b = new Date(bd), n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
const fullName = u => (u ? [u.gelar_depan, u.nama].filter(Boolean).join(' ') + (u.gelar_belakang ? `, ${u.gelar_belakang}` : '') : '');
const initials = n => String(n || '').split(/\s+/).filter(Boolean).map(w => `${w[0]}.`).join(' ');

function ev(documentId, docTypeId, type, actor, payload = {}) {
  return [`INSERT INTO hdm.event (document_id, doc_type_id, event_type, actor_id, payload) VALUES ($1,$2,$3,$4,$5)`, [documentId, docTypeId, type, actor, JSON.stringify(payload)]];
}
function ehrEvent(actorId, d, action, detail) {
  return [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'document',$4,$5,$6)`,
    [actorId, d.encounter_id, d.patient_id, d.document_id, action, JSON.stringify(detail || {})]];
}

/* ---------- Otorisasi episode: tim/unit klinis, atau petugas pendaftaran untuk surat non-medis ---------- */
async function authorize(user, encounterId, c, { clinical = false } = {}) {
  if (!isUuid(encounterId)) throw new WlError('Episode tidak valid.', 400);
  try { return await authorizeEncounter(user, encounterId); } catch (e) {
    if (!clinical && e instanceof WlError && e.status === 403 && [...REG_MENUS, MENU.sign].some(m => c(m, 'read'))) {
      const enc = await one(`SELECT * FROM reg.encounter WHERE encounter_id = $1`, [encounterId]);
      if (enc) return { e: enc, via: 'registration' };
    }
    throw e;
  }
}
async function encounterCtx(encounterId) {
  const r = await one(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, e.period_start, e.period_end, e.patient_id, e.service_type_code,
      c.name AS clinic_name, p.full_name, p.mrn, p.birth_date::text AS birth_date, p.birth_place, p.gender_code, rg.payer_code, py.name AS payer_name,
      (SELECT json_build_object('ward', w.name, 'class', COALESCE(b.bed_class, rm.class_code, w.class_code), 'room', rm.name, 'bed', b.label, 'since', a.started_at)
        FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
        WHERE a.encounter_id = e.encounter_id AND w.care_type <> 'igd' ORDER BY (a.status = 'active') DESC, a.started_at DESC LIMIT 1) AS ri
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id JOIN reg.registration rg ON rg.registration_id = e.registration_id
    LEFT JOIN reg.clinic c ON c.code = e.service_type_code LEFT JOIN reg.payer py ON py.code = rg.payer_code WHERE e.encounter_id = $1`, [encounterId]);
  if (!r) throw new WlError('Episode tidak ditemukan.', 404);
  r.service = r.ri ? 'RI' : r.encounter_class === 'EMER' ? 'IGD' : 'RJ';
  return r;
}

/* ---------- Prefill: binding → nilai + provenance ---------- */
async function bindingValues(enc, locale = 'id-ID') {
  const pid = enc.patient_id;
  const [addr, dx, dpjp, vs, nik, jkn] = await Promise.all([
    one(`SELECT line_text, city_text FROM reg.patient_address WHERE patient_id = $1 ORDER BY is_primary DESC, updated_at DESC NULLS LAST LIMIT 1`, [pid]).catch(() => null),
    one(`SELECT code, display, created_at FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND code_system <> 'ICD-9-CM' ORDER BY rank = 'primary' DESC, created_at LIMIT 1`, [enc.encounter_id]).catch(() => null),
    one(`SELECT u.nama, u.gelar_depan, u.gelar_belakang, a.valid_from FROM wl.provider_assignment a JOIN users u ON u.id = a.user_id WHERE a.encounter_id = $1 AND a.assignment_role = 'PRIMARY_DPJP' AND a.valid_to IS NULL LIMIT 1`, [enc.encounter_id]).catch(() => null),
    one(`SELECT measured_at, sbp, dbp, weight, height FROM cws.vital_sign WHERE patient_id = $1 AND status <> 'entered-in-error' AND (sbp IS NOT NULL OR weight IS NOT NULL OR height IS NOT NULL) ORDER BY (encounter_id = $2) DESC, measured_at DESC LIMIT 1`, [pid, enc.encounter_id]).catch(() => null),
    revealIdentifier(pid, 'NIK').catch(() => null),
    revealIdentifier(pid, 'BPJS').catch(() => null),
  ]);
  const at = new Date().toISOString();
  const V = {};
  const put = (bind, value, source, when = at, ref = null) => { if (value != null && value !== '') V[bind] = { value: String(value), source, at: when ? new Date(when).toISOString() : at, ref }; };
  const en = locale === 'en-US';
  put('patient.name', enc.full_name, 'patient');
  put('patient.birth', [enc.birth_place, fmtDate(enc.birth_date, locale)].filter(Boolean).join(', '), 'patient');
  put('patient.age', ageOf(enc.birth_date) != null ? `${ageOf(enc.birth_date)} ${en ? 'years' : 'tahun'}` : null, 'patient');
  put('patient.gender', { male: en ? 'Male' : 'Laki-laki', female: en ? 'Female' : 'Perempuan' }[enc.gender_code] || null, 'patient');
  put('patient.mrn', enc.mrn, 'patient');
  put('patient.nik', nik, 'patient');
  put('patient.jkn', jkn, 'patient');
  put('patient.address', addr ? [addr.line_text, addr.city_text].filter(Boolean).join(', ') : null, 'patient');
  put('rme.diagnosis', dx ? `${dx.display}${dx.code ? ` (${dx.code})` : ''}` : null, 'clinical', dx?.created_at);
  put('rme.dpjp', dpjp ? fullName(dpjp) : null, 'clinical', dpjp?.valid_from);
  put('ri.ward', enc.ri?.ward, 'admin', enc.ri?.since);
  put('ri.class', enc.ri?.class, 'admin', enc.ri?.since);
  put('ri.admit', enc.ri ? isoDay(enc.ri.since) : null, 'admin', enc.ri?.since);
  put('ri.discharge', enc.period_end ? isoDay(enc.period_end) : null, 'admin', enc.period_end);
  put('enc.date', isoDay(enc.period_start || at), 'admin', enc.period_start);
  put('enc.unit', enc.ri?.ward || enc.clinic_name || (enc.service === 'IGD' ? 'Instalasi Gawat Darurat' : null), 'admin');
  put('enc.payer', enc.payer_name || enc.payer_code, 'admin');
  put('enc.number', enc.encounter_number, 'admin');
  if (vs) {
    put('vital.height', vs.height != null ? Number(vs.height) : null, 'vital', vs.measured_at);
    put('vital.weight', vs.weight != null ? Number(vs.weight) : null, 'vital', vs.measured_at);
    put('vital.bp', vs.sbp ? `${vs.sbp}/${vs.dbp || '-'}` : null, 'vital', vs.measured_at);
  }
  return V;
}
function prefillForm(content, V, existing = {}) {
  const form = {}; const prov = {};
  for (const f of content.fields || []) {
    if (existing[f.key] != null && existing[f.key] !== '') { form[f.key] = existing[f.key]; continue; }
    const b = f.bind && V[f.bind];
    if (b) { form[f.key] = f.type === 'number' ? b.value : b.value; prov[f.key] = { source: b.source, at: b.at }; }
    else if (f.default != null) { form[f.key] = f.default; prov[f.key] = { source: 'default' }; }
  }
  return { form, prov };
}

/* ---------- Gate (bab 7): semua harus lolos sebelum terbit; peringatan tidak memblokir ---------- */
async function gate(d, t, content, user, { forSign = false } = {}) {
  const items = [];
  const add = (code, ok, label, level = 'block') => items.push({ code, ok: !!ok, label, level: ok ? 'ok' : level });
  const p = await one(`SELECT full_name, birth_date, verification_status FROM reg.patient WHERE patient_id = $1`, [d.patient_id]);
  add('IDENTITY', p?.full_name && p?.birth_date, 'Identitas pasien lengkap (nama & tanggal lahir)');
  if (p && p.verification_status && !['verified', 'VERIFIED'].includes(p.verification_status)) add('IDENTITY_VERIFIED', false, 'Identitas pasien belum terverifikasi petugas (cek KTP/kartu)', 'warn');
  add('EPISODE', !!d.encounter_id, 'Terikat episode pelayanan');
  add('TEMPLATE', d.template_status === 'APPROVED', 'Template versi disahkan (APPROVED)');
  const missing = (content.fields || []).filter(f => f.required && (d.form_data?.[f.key] == null || d.form_data[f.key] === '' || (Array.isArray(d.form_data[f.key]) && !d.form_data[f.key].length)));
  add('REQUIRED', !missing.length, missing.length ? `Isian wajib belum lengkap: ${missing.map(f => f.label).join(', ')}` : 'Semua isian wajib terisi');
  if (t.requires_disclosure) add('DISCLOSURE', d.form_data?._disclosure?.recipient && d.form_data?._disclosure?.basis, 'Penerima & dasar pengungkapan informasi dicatat');
  if (t.requires_lab) {
    const lab = await one(`SELECT count(*)::int AS n FROM cws.result r JOIN cws.service_order o ON o.id = r.order_id WHERE o.encounter_id = $1 AND r.status IN ('final','amended') AND r.validated_at IS NOT NULL`, [d.encounter_id]).catch(() => ({ n: 0 }));
    add('LAB_FINAL', lab?.n > 0, 'Hasil laboratorium tervalidasi tersedia di episode ini', 'warn');
  }
  const dup = await one(`SELECT doc_number FROM hdm.document WHERE doc_type_id = $1 AND encounter_id = $2 AND status = 'ISSUED' AND document_id <> $3 AND document_id IS DISTINCT FROM $4 LIMIT 1`, [d.doc_type_id, d.encounter_id, d.document_id, d.supersedes]);
  add('DUPLICATE', !dup, dup ? `Sudah ada surat terbit sejenis di episode ini (${dup.doc_number}) — pastikan bukan duplikat` : 'Tidak ada surat terbit ganda', 'warn');
  if (forSign) {
    const kind = content.signer?.kind || t.signer_kind;
    if (kind === 'DOCTOR') add('SIGNER', ppaKind(user) === 'doctor', 'Penandatangan adalah dokter berwenang');
    if (t.sod) add('SOD', d.created_by !== user.id, 'Pemisahan tugas: penyusun ≠ penandatangan');
  }
  return { items, blocked: items.some(i => i.level === 'block'), warnings: items.filter(i => i.level === 'warn').length };
}

/* ---------- Katalog jenis surat (dengan rekomendasi per layanan) ---------- */
export async function catalog({ service = '' } = {}) {
  const rows = await q(`SELECT t.doc_type_id, t.code, t.category, t.name, t.description, t.sensitivity, t.service_scope, t.signer_kind, t.link_target, t.aliases, t.sort, t.requires_disclosure, t.requires_lab,
      v.template_version_id, v.version_no, v.content,
      (SELECT count(*)::int FROM hdm.document d WHERE d.doc_type_id = t.doc_type_id AND d.created_at > now() - interval '90 days') AS used
    FROM hdm.doc_type t LEFT JOIN LATERAL (SELECT * FROM hdm.template_version v WHERE v.doc_type_id = t.doc_type_id AND v.status = 'APPROVED' ORDER BY v.version_no DESC LIMIT 1) v ON true
    WHERE t.active ORDER BY t.sort, t.name`);
  return rows.filter(r => r.link_target || r.template_version_id).map(r => ({
    ...r, recommended: !!service && (r.service_scope || []).includes(service),
    field_count: (r.content?.fields || []).length, auto_count: (r.content?.fields || []).filter(f => f.bind && !f.bind.startsWith('doc.')).length, content: undefined,
  }));
}

/* Konteks per episode untuk wizard: identitas ringkas, katalog, nilai binding & surat yang sudah ada */
export async function episodeDocs(user, encounterId, c) {
  const auth = await authorize(user, encounterId, c);
  const enc = await encounterCtx(encounterId);
  const [cat, docs, ctrl] = await Promise.all([
    catalog({ service: enc.service }),
    q(`${DOC_SQL} WHERE d.encounter_id = $1 AND d.status <> 'CANCELLED' ORDER BY d.created_at DESC`, [encounterId]),
    q(`SELECT l.letter_id, l.kind, l.letter_number, l.control_date::text AS control_date, l.status FROM reg.control_letter l JOIN reg.encounter e ON e.registration_id = l.source_registration_id WHERE e.encounter_id = $1 ORDER BY l.created_at DESC LIMIT 10`, [encounterId]).catch(() => []),
  ]);
  return {
    encounter: { encounter_id: enc.encounter_id, encounter_number: enc.encounter_number, service: enc.service, full_name: enc.full_name, mrn: enc.mrn, age: ageOf(enc.birth_date), gender_code: enc.gender_code, unit: enc.ri?.ward || enc.clinic_name, payer: enc.payer_name },
    access: { via: auth.via, clinical: auth.via !== 'registration' }, catalog: cat, documents: docs.map(publicDoc), control_letters: ctrl,
  };
}

const DOC_SQL = `SELECT d.*, t.code AS type_code, t.name AS type_name, t.category, t.sensitivity, t.signer_kind, t.sod, t.requires_disclosure, t.requires_lab, t.number_pattern,
    v.version_no, v.content, v.status AS template_status, p.full_name, p.mrn, e.encounter_number, uc.nama AS created_by_name, rs.nama AS requested_signer_name
  FROM hdm.document d JOIN hdm.doc_type t USING (doc_type_id) JOIN hdm.template_version v USING (template_version_id) JOIN reg.patient p ON p.patient_id = d.patient_id
  LEFT JOIN reg.encounter e ON e.encounter_id = d.encounter_id LEFT JOIN users uc ON uc.id = d.created_by LEFT JOIN users rs ON rs.id = d.requested_signer`;
const publicDoc = d => ({
  document_id: d.document_id, doc_number: d.doc_number, status: d.status, type_code: d.type_code, type_name: d.type_name, category: d.category, sensitivity: d.sensitivity,
  full_name: d.full_name, mrn: d.mrn, encounter_id: d.encounter_id, encounter_number: d.encounter_number, created_at: d.created_at, updated_at: d.updated_at, issued_at: d.issued_at,
  signer_name: d.signer_name, created_by_name: d.created_by_name, requested_signer_name: d.requested_signer_name, return_reason: d.return_reason, revoke_reason: d.revoke_reason,
  verify_token: d.status === 'ISSUED' || d.status === 'REVOKED' || d.status === 'SUPERSEDED' ? d.verify_token : null, supersedes: d.supersedes,
});
async function getDoc(id) {
  if (!isUuid(id)) throw new WlError('Dokumen tidak ditemukan.', 404);
  const d = await one(`${DOC_SQL} WHERE d.document_id = $1`, [id]);
  if (!d) throw new WlError('Dokumen tidak ditemukan.', 404);
  return d;
}
const clinicalCat = d => d.category === 'MED' || d.sensitivity !== 'NORMAL';

/* ---------- Siklus dokumen ---------- */
export async function create(user, b, c) {
  if (!c(MENU.create, 'write')) throw new WlError('Anda tidak berwenang membuat surat.', 403);
  const key = b.idempotency_key && /^[\w-]{8,80}$/.test(b.idempotency_key) ? b.idempotency_key : null;
  if (key) { const prev = await one(`SELECT document_id FROM hdm.document WHERE idempotency_key = $1`, [key]); if (prev) return detail(user, prev.document_id, c); }
  const lk = await one(`SELECT link_target FROM hdm.doc_type WHERE code = $1`, [txt(b.doc_type, 60)]);
  if (lk?.link_target) throw new WlError(lk.link_target.startsWith('DCMS') ? 'Jenis ini adalah persetujuan klinis — buat di Persetujuan (DCMS).' : 'SKDP/SPRI dibuat di fitur Surat Kontrol (EHR/Pendaftaran).', 400, { code: 'HDM-LINK', link: lk.link_target });
  const t = await one(`SELECT t.*, v.template_version_id, v.content FROM hdm.doc_type t JOIN LATERAL (SELECT * FROM hdm.template_version v WHERE v.doc_type_id = t.doc_type_id AND v.status = 'APPROVED' ORDER BY v.version_no DESC LIMIT 1) v ON true
    WHERE t.code = $1 AND t.active`, [txt(b.doc_type, 60)]);
  if (!t) throw new WlError('Jenis surat tidak tersedia atau belum memiliki template yang disahkan.', 400);
  await authorize(user, b.encounter_id, c, { clinical: t.category === 'MED' && t.sensitivity !== 'NORMAL' });
  const enc = await encounterCtx(b.encounter_id);
  const V = await bindingValues(enc, t.content.locale);
  const user0 = sanitizeForm(t.content, b.form_data || {});
  const { form, prov } = prefillForm(t.content, V, user0);
  for (const k of Object.keys(user0)) if (!prov[k]) prov[k] = { source: 'manual', by: user.id, at: new Date().toISOString() };
  let supersedes = null;
  if (b.supersedes) {
    const old = await getDoc(b.supersedes);
    if (old.status !== 'ISSUED' || old.doc_type_id !== t.doc_type_id) throw new WlError('Hanya surat terbit sejenis yang dapat diterbitkan ulang.', 400);
    supersedes = old.document_id; Object.assign(form, { ...old.form_data, ...user0 });
  }
  const d = await one(`INSERT INTO hdm.document (doc_type_id, template_version_id, patient_id, encounter_id, form_data, provenance, supersedes, idempotency_key, created_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING document_id`, [t.doc_type_id, t.template_version_id, enc.patient_id, enc.encounter_id, JSON.stringify(form), JSON.stringify(prov), supersedes, key, user.id]);
  await tx([ev(d.document_id, t.doc_type_id, 'CREATED', user.id, { auto: Object.values(prov).filter(p => p.source !== 'manual').length, supersedes })]);
  return detail(user, d.document_id, c);
}
function sanitizeForm(content, input) {
  const out = {}; const keys = new Set((content.fields || []).map(f => f.key));
  for (const [k, v] of Object.entries(input || {})) {
    if (k === '_disclosure' && v && typeof v === 'object') { out._disclosure = { recipient: txt(v.recipient, 200), basis: txt(v.basis, 40), note: txt(v.note, 300) }; continue; }
    if (!keys.has(k)) continue;
    out[k] = Array.isArray(v) ? v.map(x => txt(x, 200)).filter(Boolean).slice(0, 20) : txt(v, 3000);
  }
  return out;
}
async function editable(user, id, c) {
  const d = await getDoc(id);
  await authorize(user, d.encounter_id, c, { clinical: clinicalCat(d) });
  return d;
}
export async function update(user, id, b, c) {
  if (!c(MENU.create, 'write') && !c(MENU.sign, 'write')) throw new WlError('Anda tidak berwenang mengubah surat.', 403);
  const d = await editable(user, id, c);
  if (!['DRAFT', 'NEEDS_CORRECTION', 'SUBMITTED'].includes(d.status)) throw new WlError('Surat yang sudah terbit tidak dapat diubah. Gunakan Terbit Ulang.', 409);
  const changes = sanitizeForm(d.content, b.form_data || {});
  const form = { ...d.form_data, ...changes }; const prov = { ...d.provenance };
  for (const k of Object.keys(changes)) if (String(changes[k]) !== String(d.form_data?.[k] ?? '')) prov[k] = { source: 'manual', by: user.id, at: new Date().toISOString(), was: prov[k]?.source || null };
  await tx([[`UPDATE hdm.document SET form_data = $2, provenance = $3, updated_at = now() WHERE document_id = $1`, [id, JSON.stringify(form), JSON.stringify(prov)]],
    ev(id, d.doc_type_id, 'SAVED', user.id, { fields: Object.keys(changes).filter(k => k !== '_disclosure') })]);
  return detail(user, id, c);
}
/* Segarkan field ber-binding dari RME (mis. diagnosis baru diisi dokter) tanpa menimpa isian manual */
export async function refresh(user, id, c) {
  const d = await editable(user, id, c);
  if (!['DRAFT', 'NEEDS_CORRECTION', 'SUBMITTED'].includes(d.status)) throw new WlError('Surat terbit tidak dapat disegarkan.', 409);
  const V = await bindingValues(await encounterCtx(d.encounter_id), d.content.locale);
  const keep = Object.fromEntries(Object.entries(d.form_data).filter(([k]) => d.provenance?.[k]?.source === 'manual' || k === '_disclosure'));
  const { form, prov } = prefillForm(d.content, V, keep);
  for (const k of Object.keys(keep)) if (d.provenance?.[k]) prov[k] = d.provenance[k];
  await tx([[`UPDATE hdm.document SET form_data = $2, provenance = $3, updated_at = now() WHERE document_id = $1`, [id, JSON.stringify(form), JSON.stringify(prov)]], ev(id, d.doc_type_id, 'REFRESHED', user.id, {})]);
  return detail(user, id, c);
}
export async function submit(user, id, b, c) {
  if (!c(MENU.create, 'write')) throw new WlError('Anda tidak berwenang mengajukan surat.', 403);
  const d = await editable(user, id, c);
  if (!['DRAFT', 'NEEDS_CORRECTION'].includes(d.status)) throw new WlError('Status surat tidak dapat diajukan.', 409);
  const g = await gate(d, d, d.content, user);
  if (g.blocked) throw new WlError('Belum dapat diajukan: lengkapi checklist yang merah.', 422, { code: 'HDM-GATE', gate: g.items });
  let signer = null;
  if (b.requested_signer) { const u = await one(`SELECT id FROM users WHERE id = $1 AND active`, [Number(b.requested_signer) || 0]); signer = u?.id || null; }
  await tx([[`UPDATE hdm.document SET status = 'SUBMITTED', requested_signer = $2, return_reason = NULL, updated_at = now() WHERE document_id = $1`, [id, signer]], ev(id, d.doc_type_id, 'SUBMITTED', user.id, { requested_signer: signer })]);
  if (signer && signer !== user.id) await q(`INSERT INTO notifications (user_id, level, title, message) VALUES ($1, 'info', $2, $3)`, [signer, 'Surat menunggu tanda tangan', `${d.type_name} untuk pasien RM ${d.mrn} menunggu tanda tangan Anda.`]).catch(() => {});
  return detail(user, id, c);
}
export async function returnDoc(user, id, b, c) {
  if (!c(MENU.sign, 'write')) throw new WlError('Hanya penandatangan yang dapat mengembalikan surat.', 403);
  const d = await editable(user, id, c);
  if (d.status !== 'SUBMITTED') throw new WlError('Hanya surat yang diajukan yang dapat dikembalikan.', 409);
  const reason = txt(b.reason, 500); if (reason.length < 5) throw new WlError('Tuliskan alasan koreksi (min. 5 karakter).', 400, { field: 'reason' });
  await tx([[`UPDATE hdm.document SET status = 'NEEDS_CORRECTION', return_reason = $2, updated_at = now() WHERE document_id = $1`, [id, reason]], ev(id, d.doc_type_id, 'RETURNED', user.id, { reason })]);
  await q(`INSERT INTO notifications (user_id, level, title, message) VALUES ($1, 'warning', $2, $3)`, [d.created_by, 'Surat perlu koreksi', `${d.type_name} (RM ${d.mrn}): ${reason}`]).catch(() => {});
  return detail(user, id, c);
}
export async function cancel(user, id, b, c) {
  const d = await editable(user, id, c);
  if (!['DRAFT', 'NEEDS_CORRECTION', 'SUBMITTED'].includes(d.status)) throw new WlError('Surat terbit tidak dapat dibatalkan — gunakan Cabut.', 409);
  if (d.created_by !== user.id && !c(MENU.sign, 'write')) throw new WlError('Hanya pembuat atau penandatangan yang dapat membatalkan draft.', 403);
  await tx([[`UPDATE hdm.document SET status = 'CANCELLED', updated_at = now() WHERE document_id = $1`, [id]], ev(id, d.doc_type_id, 'CANCELLED', user.id, { reason: txt(b.reason, 300) })]);
  return { ok: true };
}
async function nextNumber(t, now = jakarta()) {
  const y = now.getFullYear();
  const r = await one(`INSERT INTO hdm.counter (doc_type_id, year, last_no) VALUES ($1, $2, 1) ON CONFLICT (doc_type_id, year) DO UPDATE SET last_no = hdm.counter.last_no + 1 RETURNING last_no`, [t.doc_type_id, y]);
  return String(t.number_pattern || '{SEQ}/HDM/{ROMAN}/{YYYY}').replace('{SEQ}', String(r.last_no).padStart(3, '0')).replace('{ROMAN}', ROMAN[now.getMonth()]).replace('{MM}', String(now.getMonth() + 1).padStart(2, '0')).replace('{YYYY}', String(y)).replace('{CODE}', t.code);
}
/* Tanda tangan elektronik alternatif: intent eksplisit + autentikasi ulang (kata sandi) + hash snapshot + waktu server */
export async function sign(user, id, b, c) {
  if (!c(MENU.sign, 'write')) throw new WlError('Anda tidak berwenang menandatangani surat.', 403);
  const d = await editable(user, id, c);
  if (!['DRAFT', 'SUBMITTED', 'NEEDS_CORRECTION'].includes(d.status)) throw new WlError('Surat sudah diproses.', 409);
  if (!b.intent) throw new WlError('Centang pernyataan bahwa isi surat benar dan Anda bertanggung jawab atasnya.', 400, { field: 'intent' });
  const g = await gate(d, d, d.content, user, { forSign: true });
  if (g.blocked) throw new WlError('Belum dapat diterbitkan: lengkapi checklist yang merah.', 422, { code: 'HDM-GATE', gate: g.items });
  const u = await one(`SELECT password_hash, nama, nip, gelar_depan, gelar_belakang FROM users WHERE id = $1`, [user.id]);
  if (!b.password || !u?.password_hash || !verifyPassword(String(b.password), u.password_hash)) {
    await tx([ev(id, d.doc_type_id, 'AUTH_FAILED', user.id, {})]);
    throw new WlError('Autentikasi gagal: kata sandi salah.', 401, { code: 'HDM-AUTH', field: 'password' });
  }
  const number = await nextNumber(d);
  const issuedAt = new Date();
  const content = d.content; const r = render(content, d.form_data);
  const role = content.signer?.kind === 'PATIENT' ? 'Petugas penerima / saksi' : (content.signer?.role || 'Penandatangan');
  const snapshot = {
    doc_number: number, type: { code: d.type_code, name: d.type_name, category: d.category }, template: { version: d.version_no, form_code: content.form_code || null },
    patient: { name: d.full_name, mrn: d.mrn }, encounter: d.encounter_number, render: r, form: d.form_data, provenance: d.provenance,
    signer: { id: user.id, name: fullName(u), nip_masked: u.nip ? `${String(u.nip).slice(0, 4)}••••${String(u.nip).slice(-3)}` : null, role, method: 'PASSWORD_STEP_UP' },
    issued_at: issuedAt.toISOString(), place: content.place || 'Sidoarjo', supersedes: d.supersedes || null,
  };
  const hash = sha(canonical(snapshot)); const token = randomBytes(12).toString('hex');
  const qs = [
    [`UPDATE hdm.document SET status = 'ISSUED', doc_number = $2, snapshot = $3, document_hash = $4, verify_token = $5, signer_id = $6, signer_name = $7, signer_role = $8, issued_at = $9, updated_at = now() WHERE document_id = $1`,
      [id, number, JSON.stringify(snapshot), hash, token, user.id, fullName(u), role, issuedAt]],
    ev(id, d.doc_type_id, 'ISSUED', user.id, { doc_number: number, hash, gate_warnings: g.items.filter(i => i.level === 'warn').map(i => i.code) }),
    ehrEvent(user.id, d, 'ISSUED', { doc_number: number, type: d.type_name }),
  ];
  if (d.form_data?._disclosure?.recipient) qs.push([`INSERT INTO hdm.disclosure (document_id, recipient, basis, note, recorded_by) VALUES ($1,$2,$3,$4,$5)`, [id, d.form_data._disclosure.recipient, d.form_data._disclosure.basis, d.form_data._disclosure.note || null, user.id]]);
  if (d.supersedes) qs.push([`UPDATE hdm.document SET status = 'SUPERSEDED', updated_at = now() WHERE document_id = $1 AND status = 'ISSUED'`, [d.supersedes]], ev(d.supersedes, d.doc_type_id, 'SUPERSEDED', user.id, { by: id }));
  await tx(qs);
  await audit(user.id, 'HDM_ISSUE', { patientId: d.patient_id, encounterId: d.encounter_id, detail: { doc_number: number, type: d.type_code } });
  return detail(user, id, c);
}
export async function revoke(user, id, b, c) {
  if (!c(MENU.revoke, 'write')) throw new WlError('Anda tidak berwenang mencabut surat.', 403);
  const d = await getDoc(id);
  if (d.status !== 'ISSUED') throw new WlError('Hanya surat terbit yang dapat dicabut.', 409);
  const reason = txt(b.reason, 500); if (reason.length < 10) throw new WlError('Tuliskan alasan pencabutan (min. 10 karakter).', 400, { field: 'reason' });
  await tx([[`UPDATE hdm.document SET status = 'REVOKED', revoke_reason = $2, updated_at = now() WHERE document_id = $1`, [id, reason]], ev(id, d.doc_type_id, 'REVOKED', user.id, { reason }), ehrEvent(user.id, d, 'REVOKED', { doc_number: d.doc_number, reason })]);
  await audit(user.id, 'HDM_REVOKE', { patientId: d.patient_id, encounterId: d.encounter_id, detail: { doc_number: d.doc_number } });
  return detail(user, id, c);
}
export async function reissue(user, id, b, c) {
  if (!c(MENU.create, 'write') && !c(MENU.revoke, 'write')) throw new WlError('Anda tidak berwenang menerbitkan ulang.', 403);
  const d = await getDoc(id);
  return create(user, { doc_type: d.type_code, encounter_id: d.encounter_id, supersedes: id, idempotency_key: b.idempotency_key }, c);
}
export async function deliver(user, id, b, c) {
  const d = await editable(user, id, c);
  if (d.status !== 'ISSUED') throw new WlError('Hanya surat terbit yang dapat diserahkan.', 409);
  const channel = ['PRINT', 'HANDOVER', 'EMAIL', 'PORTAL'].includes(b.channel) ? b.channel : 'HANDOVER';
  await tx([[`INSERT INTO hdm.delivery (document_id, channel, recipient, note, delivered_by) VALUES ($1,$2,$3,$4,$5)`, [id, channel, txt(b.recipient, 200) || null, txt(b.note, 300) || null, user.id]],
    ev(id, d.doc_type_id, 'DELIVERED', user.id, { channel })]);
  return detail(user, id, c);
}

export async function detail(user, id, c) {
  const d = await getDoc(id);
  const auth = await authorize(user, d.encounter_id, c, { clinical: clinicalCat(d) });
  const content = d.status === 'ISSUED' || d.status === 'REVOKED' || d.status === 'SUPERSEDED' ? null : d.content;
  const [events, deliveries, g] = await Promise.all([
    q(`SELECT e.event_type, e.payload, e.created_at, u.nama AS actor_name FROM hdm.event e LEFT JOIN users u ON u.id = e.actor_id WHERE e.document_id = $1 ORDER BY e.event_id DESC LIMIT 40`, [id]),
    q(`SELECT x.channel, x.recipient, x.created_at, u.nama AS by_name FROM hdm.delivery x JOIN users u ON u.id = x.delivered_by WHERE x.document_id = $1 ORDER BY x.created_at DESC`, [id]),
    content ? gate(d, d, d.content, user, { forSign: c(MENU.sign, 'write') }) : null,
  ]);
  const V = content ? await bindingValues(await encounterCtx(d.encounter_id), d.content.locale) : {};
  return {
    document: publicDoc(d), access: { via: auth.via, can_sign: c(MENU.sign, 'write'), can_revoke: c(MENU.revoke, 'write'), can_edit: c(MENU.create, 'write') || c(MENU.sign, 'write'), is_doctor: ppaKind(user) === 'doctor', is_creator: d.created_by === user.id },
    content: d.content, form: d.form_data, provenance: d.provenance, preview: d.snapshot?.render || render(d.content, d.form_data), snapshot: d.snapshot ? { hash: d.document_hash, signer: d.snapshot.signer, issued_at: d.snapshot.issued_at } : null,
    type: { code: d.type_code, name: d.type_name, category: d.category, signer_kind: d.content?.signer?.kind || d.signer_kind, requires_disclosure: d.requires_disclosure, requires_lab: d.requires_lab, sod: d.sod },
    gate: g, bindings: Object.fromEntries(Object.entries(V).map(([k, v]) => [k, { value: v.value, source: v.source }])), sources: SOURCE, events, deliveries,
  };
}

/* ---------- Dashboard & daftar ---------- */
export async function dashboard(user, c, { status = '', cat = '', q: term = '', scope = '', page = 1 } = {}) {
  const where = [`d.status <> 'CANCELLED'`]; const p = [];
  if (STATUS[status]) { p.push(status); where.push(`d.status = $${p.length}`); }
  if (CATEGORY[cat]) { p.push(cat); where.push(`t.category = $${p.length}`); }
  const s = txt(term, 60); if (s.length >= 2) { p.push(`%${s}%`); where.push(`(p.full_name ILIKE $${p.length} OR p.mrn ILIKE $${p.length} OR d.doc_number ILIKE $${p.length} OR t.name ILIKE $${p.length})`); }
  if (scope === 'mine') { p.push(user.id); where.push(`(d.created_by = $${p.length} OR d.signer_id = $${p.length} OR d.requested_signer = $${p.length})`); }
  if (scope === 'inbox') { p.push(user.id); where.push(`d.status = 'SUBMITTED' AND (d.requested_signer = $${p.length} OR d.requested_signer IS NULL)`); }
  const per = 15; const pg = Math.max(1, Number(page) || 1);
  const rows = await q(`${DOC_SQL} WHERE ${where.join(' AND ')} ORDER BY d.updated_at DESC LIMIT ${per + 1} OFFSET ${(pg - 1) * per}`, p);
  const [k] = await Promise.all([one(`SELECT count(*) FILTER (WHERE status = 'DRAFT')::int AS draft, count(*) FILTER (WHERE status = 'SUBMITTED')::int AS submitted,
      count(*) FILTER (WHERE status = 'SUBMITTED' AND (requested_signer = $1 OR requested_signer IS NULL))::int AS inbox,
      count(*) FILTER (WHERE status = 'NEEDS_CORRECTION')::int AS correction, count(*) FILTER (WHERE status = 'ISSUED' AND issued_at > now() - interval '30 days')::int AS issued30,
      count(*) FILTER (WHERE status = 'REVOKED')::int AS revoked,
      round(avg(EXTRACT(EPOCH FROM issued_at - created_at) / 60) FILTER (WHERE issued_at > now() - interval '30 days'))::int AS tat_min
    FROM hdm.document`, [user.id])]);
  const top = await q(`SELECT t.name, count(*)::int AS n FROM hdm.document d JOIN hdm.doc_type t USING (doc_type_id) WHERE d.created_at > now() - interval '30 days' AND d.status <> 'CANCELLED' GROUP BY 1 ORDER BY 2 DESC LIMIT 5`);
  const mask = r => (r.sensitivity === 'RESTRICTED' && r.created_by !== user.id && r.signer_id !== user.id ? { ...publicDoc(r), full_name: initials(r.full_name), masked: true } : publicDoc(r));
  return { kpi: { ...k, can_sign: c(MENU.sign, 'write'), can_create: c(MENU.create, 'write') }, top, rows: rows.slice(0, per).map(mask), more: rows.length > per, page: pg };
}

/* ---------- Cetak & verifikasi publik ---------- */
export async function printable(user, id, c) {
  const d = await getDoc(id);
  await authorize(user, d.encounter_id, c, { clinical: clinicalCat(d) });
  await tx([ev(id, d.doc_type_id, 'PRINTED', user.id, { status: d.status })]);
  await audit(user.id, 'HDM_PRINT', { patientId: d.patient_id, encounterId: d.encounter_id, detail: { doc_number: d.doc_number } });
  return { d: publicDoc(d), render: d.snapshot?.render || render(d.content, d.form_data), snapshot: d.snapshot, hash: d.document_hash };
}
export async function publicVerify(token) {
  if (!/^[0-9a-f]{24}$/.test(String(token || ''))) return { found: false };
  const d = await one(`SELECT d.document_id, d.doc_number, d.status, d.snapshot, d.document_hash, d.issued_at, d.signer_name, d.revoke_reason, t.name AS type_name, p.full_name
    FROM hdm.document d JOIN hdm.doc_type t USING (doc_type_id) JOIN reg.patient p ON p.patient_id = d.patient_id WHERE d.verify_token = $1`, [token]);
  if (!d || !d.snapshot) return { found: false };
  const integrity = sha(canonical(d.snapshot)) === d.document_hash;
  await q(`INSERT INTO hdm.event (document_id, event_type, payload) VALUES ($1, 'PUBLIC_VERIFY', $2)`, [d.document_id, JSON.stringify({ integrity })]).catch(() => {});
  return { found: true, number: d.doc_number, type: d.type_name, status: d.status, integrity, issued_at: d.issued_at, signer: d.signer_name, initials: initials(d.full_name), hash: d.document_hash };
}

/* ---------- Admin template & impor (bab 5) ---------- */
export async function templateAdmin() {
  const types = await q(`SELECT t.*, (SELECT json_agg(json_build_object('id', v.template_version_id, 'version_no', v.version_no, 'status', v.status, 'source', v.source, 'source_file', v.source_file, 'note', v.note, 'created_at', v.created_at, 'approved_at', v.approved_at,
      'fields', jsonb_array_length(COALESCE(v.content->'fields','[]'::jsonb))) ORDER BY v.version_no DESC) FROM hdm.template_version v WHERE v.doc_type_id = t.doc_type_id) AS versions,
      (SELECT count(*)::int FROM hdm.document d WHERE d.doc_type_id = t.doc_type_id AND d.status = 'ISSUED') AS issued
    FROM hdm.doc_type t ORDER BY t.sort, t.name`);
  return { types, categories: CATEGORY };
}
export async function templateVersion(id) {
  if (!isUuid(id)) throw new WlError('Versi tidak ditemukan.', 404);
  const v = await one(`SELECT v.*, t.code, t.name, t.category FROM hdm.template_version v JOIN hdm.doc_type t USING (doc_type_id) WHERE v.template_version_id = $1`, [id]);
  if (!v) throw new WlError('Versi tidak ditemukan.', 404);
  return { version: v, preview: render(v.content, Object.fromEntries((v.content.fields || []).map(f => [f.key, `‹${f.label}›`]))) };
}
function cleanContent(c0) {
  const c = c0 && typeof c0 === 'object' ? c0 : {};
  const fields = (Array.isArray(c.fields) ? c.fields : []).slice(0, 60).map(f => ({
    key: slug(f.key || f.label), label: txt(f.label, 80) || 'Isian', type: ['text', 'textarea', 'date', 'number', 'select', 'multi'].includes(f.type) ? f.type : 'text',
    ...(f.bind ? { bind: txt(f.bind, 40) } : {}), group: ['patient', 'clinical', 'admin', 'doc', 'manual'].includes(f.group) ? f.group : 'manual', required: !!f.required,
    ...(Array.isArray(f.options) && f.options.length ? { options: f.options.map(o => txt(o, 120)).filter(Boolean).slice(0, 20) } : {}),
    ...(f.default ? { default: txt(f.default, 200) } : {}),
  })).filter((f, i, a) => a.findIndex(x => x.key === f.key) === i);
  return {
    title: txt(c.title, 160) || 'SURAT KETERANGAN', locale: c.locale === 'en-US' ? 'en-US' : 'id-ID', opening: txt(c.opening, 600), fields,
    body: (Array.isArray(c.body) ? c.body : []).map(p => txt(p, 2000)).filter(Boolean).slice(0, 20), closing: txt(c.closing, 600),
    signer: { role: txt(c.signer?.role, 80) || 'Dokter yang memeriksa', kind: ['DOCTOR', 'OFFICIAL', 'ANY', 'PATIENT'].includes(c.signer?.kind) ? c.signer.kind : 'DOCTOR' },
    ...(c.form_code ? { form_code: txt(c.form_code, 60) } : {}), place: txt(c.place, 40) || 'Sidoarjo',
  };
}
/* Analisis impor: parse teks tiap berkas → klasifikasi → deduplikasi terhadap register & sesama berkas */
export async function importAnalyze(files) {
  const list = (Array.isArray(files) ? files : []).slice(0, 120);
  if (!list.length) throw new WlError('Tidak ada berkas untuk dianalisis.', 400);
  const types = await q(`SELECT code, name, category, aliases, link_target FROM hdm.doc_type`);
  const seen = [];
  const out = list.map((f, idx) => {
    const name = txt(f.name, 200); const text = String(f.text || '').slice(0, 40000);
    if (text.replace(/\s/g, '').length < 40) return { idx, name, error: 'Teks tidak terbaca (mungkin hasil pindai gambar). Tempel teks manual.' };
    const tpl = parseTemplate(text, { filename: name });
    const cls = classify(tpl.title, `${tpl.opening || ''} ${tpl.body.join(' ')}`);
    const variant = variantOf(tpl.title, name);
    let best = null;
    for (const t of types) {
      const score = Math.max(similarity(tpl.title, t.name), containment(tpl.title, t.name) * 0.85, ...(t.aliases || []).map(a => similarity(tpl.title, a) * 0.9));
      if (!best || score > best.score) best = { code: t.code, name: t.name, score: Math.round(score * 100) / 100, link: t.link_target };
    }
    const twin = seen.find(s => s.norm === tpl.title_norm || similarity(s.title, tpl.title) >= 0.85);
    seen.push({ norm: tpl.title_norm, title: tpl.title, idx });
    let action = 'new';
    if (cls.category === 'CON' || cls.category === 'LINK') action = 'link';
    else if (twin) action = 'skip';
    else if (best && best.score >= 0.6) action = 'version';
    const code = `IMP-${slug(tpl.title).toUpperCase().replace(/_/g, '-').slice(0, 40)}`;
    return {
      idx, name, title: tpl.title, category: cls.category === 'LINK' ? 'REF' : cls.category, link: cls.link || (cls.category === 'CON' ? 'DCMS' : null), reason: cls.reason, variant,
      match: best && best.score >= 0.35 ? best : null, twin_of: twin ? twin.idx : null, action, code,
      stats: { fields: tpl.fields.length, auto: tpl.fields.filter(x => x.bind).length, body: tpl.body.length, redactions: tpl.redaction_count },
      content: { title: tpl.title, locale: tpl.locale, opening: tpl.opening, fields: tpl.fields, body: tpl.body, closing: tpl.closing, signer: { role: tpl.signer.role, kind: /petugas|kepala|direktur/i.test(tpl.signer.role) ? 'OFFICIAL' : /pernyataan|menyatakan|pemohon/i.test(tpl.signer.role) ? 'PATIENT' : 'DOCTOR' }, form_code: tpl.form_code, place: tpl.place },
      number_pattern: tpl.number_pattern, service: tpl.service,
    };
  });
  return { items: out, summary: { total: out.length, new: out.filter(x => x.action === 'new').length, version: out.filter(x => x.action === 'version').length, link: out.filter(x => x.action === 'link').length, skip: out.filter(x => x.action === 'skip').length, error: out.filter(x => x.error).length } };
}
export async function templateAction(user, b) {
  const a = b.action;
  if (a === 'import_commit') {
    const items = (Array.isArray(b.items) ? b.items : []).filter(x => ['new', 'version'].includes(x.action)).slice(0, 120);
    if (!items.length) throw new WlError('Pilih minimal satu berkas untuk diimpor.', 400);
    const done = [];
    for (const it of items) {
      const content = cleanContent(it.content); const json = JSON.stringify(content);
      let t = it.action === 'version' && it.target ? await one(`SELECT doc_type_id, code FROM hdm.doc_type WHERE code = $1`, [txt(it.target, 60)]) : null;
      if (!t) {
        const code = txt(it.code, 60).toUpperCase().replace(/[^A-Z0-9-]/g, '-') || `IMP-${Date.now()}`;
        const cat = ['MED', 'ADM', 'REF', 'DEC'].includes(it.category) ? it.category : 'ADM';
        t = await one(`INSERT INTO hdm.doc_type (code, category, name, description, signer_kind, requires_disclosure, number_pattern, service_scope, active, sort)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,true,500) ON CONFLICT (code) DO UPDATE SET code = EXCLUDED.code RETURNING doc_type_id, code`,
        [code, cat, txt(it.name || content.title, 160).replace(/\b\w+/g, w => w[0] + w.slice(1).toLowerCase()), `Diimpor dari formulir ${cleanFileTitle(txt(it.file, 200))}`, content.signer.kind, cat === 'REF',
          /\{SEQ\}/.test(it.number_pattern || '') ? txt(it.number_pattern, 120) : '{SEQ}/HDM/{ROMAN}/{YYYY}', it.service ? [it.service] : ['ALL']]);
      }
      const n = await one(`SELECT COALESCE(max(version_no), 0) + 1 AS n FROM hdm.template_version WHERE doc_type_id = $1`, [t.doc_type_id]);
      const v = await one(`INSERT INTO hdm.template_version (doc_type_id, version_no, content, content_hash, status, source, source_file, note, created_by) VALUES ($1,$2,$3,$4,'DRAFT','IMPORT',$5,$6,$7) RETURNING template_version_id`,
        [t.doc_type_id, n.n, json, sha(json), cleanFileTitle(txt(it.file, 200)), 'Hasil impor otomatis — tinjau isi lalu ajukan pengesahan', user.id]);
      await tx([ev(null, t.doc_type_id, 'TEMPLATE_IMPORTED', user.id, { version: n.n, file: cleanFileTitle(txt(it.file, 200)) })]);
      done.push({ code: t.code, version_no: n.n, id: v.template_version_id });
    }
    return { imported: done };
  }
  if (a === 'save') {
    const content = cleanContent(b.content); const json = JSON.stringify(content);
    let t = b.code ? await one(`SELECT doc_type_id FROM hdm.doc_type WHERE code = $1`, [txt(b.code, 60)]) : null;
    if (!t) {
      if (!b.name) throw new WlError('Nama jenis surat wajib diisi.', 400, { field: 'name' });
      const code = (txt(b.code, 60) || `USR-${slug(b.name)}`).toUpperCase().replace(/[^A-Z0-9-]/g, '-');
      t = await one(`INSERT INTO hdm.doc_type (code, category, name, signer_kind, sort) VALUES ($1,$2,$3,$4,400) ON CONFLICT (code) DO NOTHING RETURNING doc_type_id`,
        [code, ['MED', 'ADM', 'REF', 'DEC'].includes(b.category) ? b.category : 'ADM', txt(b.name, 160), content.signer.kind]);
      if (!t) throw new WlError('Kode jenis surat sudah dipakai.', 409, { field: 'code' });
    }
    const draft = await one(`SELECT template_version_id FROM hdm.template_version WHERE doc_type_id = $1 AND status = 'DRAFT' ORDER BY version_no DESC LIMIT 1`, [t.doc_type_id]);
    if (draft) await q(`UPDATE hdm.template_version SET content = $2, content_hash = $3 WHERE template_version_id = $1`, [draft.template_version_id, json, sha(json)]);
    else {
      const n = await one(`SELECT COALESCE(max(version_no), 0) + 1 AS n FROM hdm.template_version WHERE doc_type_id = $1`, [t.doc_type_id]);
      await q(`INSERT INTO hdm.template_version (doc_type_id, version_no, content, content_hash, status, source, created_by) VALUES ($1,$2,$3,$4,'DRAFT','MANUAL',$5)`, [t.doc_type_id, n.n, json, sha(json), user.id]);
    }
    await tx([ev(null, t.doc_type_id, 'TEMPLATE_SAVED', user.id, {})]);
    return { ok: true };
  }
  if (['submit', 'approve', 'retire'].includes(a)) {
    const v = await one(`SELECT v.*, t.code FROM hdm.template_version v JOIN hdm.doc_type t USING (doc_type_id) WHERE v.template_version_id = $1`, [isUuid(b.id) ? b.id : null]);
    if (!v) throw new WlError('Versi template tidak ditemukan.', 404);
    if (a === 'submit') { if (v.status !== 'DRAFT') throw new WlError('Hanya draft yang dapat diajukan.', 409); await q(`UPDATE hdm.template_version SET status = 'REVIEW' WHERE template_version_id = $1`, [v.template_version_id]); }
    if (a === 'approve') {
      if (!['REVIEW', 'DRAFT'].includes(v.status)) throw new WlError('Versi ini tidak dapat disahkan.', 409);
      if (v.created_by === user.id && v.source !== 'SEED') throw new WlError('Pemisahan tugas: pengesah harus berbeda dengan penyusun template.', 403, { code: 'HDM-SOD' });
      const cnt = v.content || {}; if (!(cnt.fields || []).length || !(cnt.body || []).length) throw new WlError('Template belum lengkap (isian & paragraf isi wajib ada).', 422);
      await tx([[`UPDATE hdm.template_version SET status = 'RETIRED' WHERE doc_type_id = $1 AND status = 'APPROVED'`, [v.doc_type_id]],
        [`UPDATE hdm.template_version SET status = 'APPROVED', approved_by = $2, approved_at = now() WHERE template_version_id = $1`, [v.template_version_id, user.id]]]);
    }
    if (a === 'retire') await q(`UPDATE hdm.template_version SET status = 'RETIRED' WHERE template_version_id = $1`, [v.template_version_id]);
    await tx([ev(null, v.doc_type_id, `TEMPLATE_${a.toUpperCase()}`, user.id, { version: v.version_no })]);
    return { ok: true };
  }
  if (a === 'toggle') {
    const t = await one(`UPDATE hdm.doc_type SET active = NOT active WHERE code = $1 RETURNING active`, [txt(b.code, 60)]);
    if (!t) throw new WlError('Jenis surat tidak ditemukan.', 404);
    return { ok: true, active: t.active };
  }
  if (a === 'meta') {
    const t = await one(`UPDATE hdm.doc_type SET name = COALESCE(NULLIF($2,''), name), category = CASE WHEN $3 IN ('MED','ADM','REF','DEC') THEN $3 ELSE category END,
        number_pattern = CASE WHEN $4 LIKE '%{SEQ}%' THEN $4 ELSE number_pattern END, aliases = COALESCE($5, aliases), service_scope = COALESCE($6, service_scope)
      WHERE code = $1 AND link_target IS NULL RETURNING code`,
    [txt(b.code, 60), txt(b.name, 160), txt(b.category, 4), txt(b.number_pattern, 120), Array.isArray(b.aliases) ? b.aliases.map(x => txt(x, 60)).filter(Boolean).slice(0, 12) : null,
      Array.isArray(b.service_scope) ? b.service_scope.filter(x => ['ALL', 'RJ', 'RI', 'IGD'].includes(x)) : null]);
    if (!t) throw new WlError('Jenis surat tidak ditemukan.', 404);
    return { ok: true };
  }
  throw new WlError('Aksi tidak dikenal.', 400);
}
