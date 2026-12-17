import 'server-only';
import { createHash, randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { searchIcd } from './cws';
import { codeCertificate, ENGINE_VERSION, MANNER, PREG } from './ucod-engine';
import { compileRules, DEFAULT_RULES, validateRule, RULE_KINDS } from './ucod-rules';
import { normCode, isIcd10, ageInDays, INTERVAL_UNITS, matchAny } from './ucod-codes';

/* Sertifikat Kematian & pengodean penyebab dasar kematian / UCoD (v0.103.0).
   Alur: dokter menyusun sertifikat (Bagian I a–d berantai + selang waktu, Bagian II, cara kematian, kehamilan) dengan kode ICD-10 per kondisi →
   engine (lib/ucod-engine.js) memilih penyebab dasar → dokter menerbitkan (nomor & kunci) → koder memverifikasi/menimpa hasil engine (alasan wajib).
   Semua langkah masuk ucod.audit (append-only) dan Timeline EHR (cws.event_log). Skema: scripts/ucod-schema.mjs. */

export const MENU_UC = { read: 'svc.kematian.daftar', issue: 'svc.kematian.daftar.issue', coder: 'svc.kematian.daftar.coder', rules: 'svc.kematian.daftar.rules' };
const HOSPITAL = 'RSUD R.T. Notopuro Sidoarjo';
const txt = (v, n = 500) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const fail = (m, status = 400, extra) => { throw new WlError(m, status, extra); };
const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
const sha = s => createHash('sha256').update(s).digest('hex');
const isCertifier = user => /^DOKTER/.test(user.group_kode || '');
const NAME = `COALESCE(NULLIF(concat_ws(' ', NULLIF(u.gelar_depan, ''), u.nama), '') || COALESCE(', ' || NULLIF(u.gelar_belakang, ''), ''), u.nama)`;

/* ---------- Tabel aturan (cache 30 dtk per instance; tulis selalu memuat ulang) ---------- */
let cache = { at: 0 };
export async function loadRules({ fresh = false } = {}) {
  if (!fresh && cache.T && Date.now() - cache.at < 30000) return cache;
  let rows = await q(`SELECT key, kind, data, enabled, builtin FROM ucod.rule ORDER BY key`).catch(() => null);
  if (!rows?.length) rows = DEFAULT_RULES.map(r => ({ ...r, enabled: true, builtin: true }));
  cache = { at: Date.now(), T: compileRules(rows), rows, hash: sha(JSON.stringify(rows.filter(r => r.enabled).map(r => [r.key, r.data]))).slice(0, 16) };
  return cache;
}

/* ---------- Normalisasi isi sertifikat ---------- */
const UNITS = Object.keys(INTERVAL_UNITS);
const cond = c => ({ code: normCode(c?.code), text: txt(c?.text, 200), interval_value: txt(c?.interval_value, 8), interval_unit: UNITS.includes(c?.interval_unit) ? c.interval_unit : '', late_effect: !!c?.late_effect });
const hasCond = c => c.code || c.text;
export function normalizeContent(c = {}) {
  const ext = c.external || {};
  const part1 = Array.from({ length: 4 }, (_, i) => ({ conditions: (c.part1?.[i]?.conditions || []).slice(0, 4).map(cond).filter(hasCond) }));
  return {
    part1,
    part2: (c.part2 || []).slice(0, 6).map(x => ({ code: normCode(x?.code), text: txt(x?.text, 200), late_effect: !!x?.late_effect })).filter(hasCond),
    external: { code: normCode(ext.code), text: txt(ext.text, 300), manner: ext.manner in MANNER ? ext.manner : null, place: txt(ext.place, 120) },
    pregnancy: c.pregnancy in PREG ? c.pregnancy : null,
    surgery: { done: c.surgery?.done === true ? true : c.surgery?.done === false ? false : null, date: /^\d{4}-\d{2}-\d{2}$/.test(c.surgery?.date || '') ? c.surgery.date : '', reason: txt(c.surgery?.reason, 200) },
    autopsy: ['none', 'done', 'planned'].includes(c.autopsy) ? c.autopsy : null,
    remarks: txt(c.remarks, 500),
  };
}

/* ---------- Konteks pasien & episode ---------- */
async function patientCtx(encounterId) {
  const e = await one(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, COALESCE(e.period_start, e.created_at) AS arrival_at,
      p.patient_id, p.full_name, p.mrn, p.gender_code, p.birth_date::text AS birth_date, p.deceased, p.deceased_at, p.deceased_cause, p.deceased_encounter_id
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id WHERE e.encounter_id = $1`, [encounterId]);
  if (!e) fail('Episode tidak ditemukan.', 404);
  const [bed, dx, dpjp] = await Promise.all([
    one(`SELECT w.name AS ward, b.label AS bed FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
       WHERE a.encounter_id = $1 ORDER BY a.started_at DESC LIMIT 1`, [encounterId]).catch(() => null),
    q(`SELECT code, display, rank, kind FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND code_system = 'ICD-10' ORDER BY (rank = 'primary') DESC, created_at`, [encounterId]).catch(() => []),
    one(`SELECT ${NAME} AS nama FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id WHERE t.encounter_id = $1 AND t.assignment_role = 'PRIMARY_DPJP' AND t.valid_to IS NULL LIMIT 1`, [encounterId]).catch(() => null),
  ]);
  const sex = e.gender_code === 'male' || e.gender_code === 'female' ? e.gender_code : null;
  return { ...e, sex, bed, diagnoses: dx, dpjp: dpjp?.nama || null,
    place: `${HOSPITAL} — ${bed?.ward || (e.encounter_class === 'EMER' ? 'IGD' : 'Rawat Jalan')}${bed?.bed ? `, ${bed.bed}` : ''}` };
}
const ageAtDeath = (p, at) => ageInDays(p.birth_date, (at ? new Date(at) : new Date()).toISOString());
const engineInput = (p, content, at) => ({ ...content, sex: p.sex, age_days: ageAtDeath(p, at) });

/* ---------- Otorisasi: koder boleh membuka sertifikat tanpa keanggotaan unit (hanya data sertifikat, bukan seluruh EHR) ---------- */
async function authorize(user, cn, encounterId, write = false) {
  if (cn(MENU_UC.coder, write ? 'write' : 'read')) return { via: 'coder' };
  const a = await authorizeEncounter(user, encounterId);
  return { via: a.via };
}

const auditQ = (actor, certId, action, detail = null, ruleKey = null) => [`INSERT INTO ucod.audit (certificate_id, rule_key, action, detail, actor_id) VALUES ($1,$2,$3,$4,$5)`,
  [certId, ruleKey, action, detail ? JSON.stringify(detail) : null, actor]];
const evQ = (actor, enc, pid, certId, action, detail = null) => [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,'death_certificate',$4,$5,$6)`,
  [actor, enc, pid, certId, action, detail ? JSON.stringify(detail) : null]];

/* ---------- Daftar kematian ---------- */
export async function listCases(_user, { f = '', s = '', from = '', to = '', page = 1 } = {}) {
  const pg = Math.max(1, parseInt(page, 10) || 1), size = 25;
  const w = [`(p.deceased OR c.id IS NOT NULL)`], v = [];
  const add = x => { v.push(x); return `$${v.length}`; };
  const t = txt(s, 60);
  if (t) { const n = add(`%${t.replace(/[%_]/g, '')}%`); w.push(`(p.full_name ILIKE ${n} OR p.mrn ILIKE ${n} OR c.certificate_no ILIKE ${n} OR c.ucod_code ILIKE ${n})`); }
  if (/^\d{4}-\d{2}-\d{2}$/.test(from)) w.push(`COALESCE(c.death_at, p.deceased_at) >= ${add(`${from}T00:00:00+07:00`)}`);
  if (/^\d{4}-\d{2}-\d{2}$/.test(to)) w.push(`COALESCE(c.death_at, p.deceased_at) < ${add(`${to}T00:00:00+07:00`)}::timestamptz + interval '1 day'`);
  const base = `FROM reg.patient p LEFT JOIN ucod.certificate c ON c.patient_id = p.patient_id AND c.status <> 'void'
    JOIN reg.encounter e ON e.encounter_id = COALESCE(c.encounter_id, p.deceased_encounter_id) WHERE ${w.join(' AND ')}`;
  const FILTER = { belum: `c.id IS NULL`, draf: `c.status = 'draft'`, terbit: `c.status = 'issued'`, review: `c.status = 'issued' AND c.ucod_status = 'review'`, final: `c.status = 'issued' AND c.ucod_status IN ('auto','confirmed','overridden')` };
  const sel = FILTER[f] ? ` AND ${FILTER[f]}` : '';
  const [rows, k] = await Promise.all([
    q(`SELECT p.patient_id, p.full_name, p.mrn, p.gender_code, p.birth_date::text AS birth_date, COALESCE(c.death_at, p.deceased_at) AS death_at, p.deceased_cause, e.encounter_id, e.encounter_number, e.encounter_class,
        c.id AS cert_id, c.status AS cert_status, c.certificate_no, c.revision, c.ucod_code, c.ucod_status, c.ucod_source, c.issued_at, c.updated_at,
        (SELECT ${NAME} FROM users u WHERE u.id = c.certifier_id) AS certifier
      ${base}${sel} ORDER BY COALESCE(c.death_at, p.deceased_at) DESC NULLS LAST, p.full_name LIMIT ${size} OFFSET ${(pg - 1) * size}`, v),
    one(`SELECT count(*)::int AS total, count(*) FILTER (WHERE c.id IS NULL)::int AS belum, count(*) FILTER (WHERE c.status = 'draft')::int AS draf,
        count(*) FILTER (WHERE c.status = 'issued')::int AS terbit, count(*) FILTER (WHERE c.status = 'issued' AND c.ucod_status = 'review')::int AS review,
        count(*) FILTER (WHERE c.status = 'issued' AND c.ucod_status IN ('auto','confirmed','overridden'))::int AS final ${base}`, v),
  ]);
  const total = ({ belum: k.belum, draf: k.draf, terbit: k.terbit, review: k.review, final: k.final })[f] ?? k.total;
  return { rows, kpi: k, page: pg, size, total, pages: Math.max(1, Math.ceil(total / size)) };
}

/* ---------- Detail satu kematian (per episode) ---------- */
async function certRow(where, params) {
  return one(`SELECT c.*, (SELECT ${NAME} FROM users u WHERE u.id = c.certifier_id) AS certifier_name,
      (SELECT jsonb_build_object('str', pr.str_number, 'sip', pr.sip_number, 'specialty', pr.specialty) FROM mdi.practitioner pr WHERE pr.user_id = c.certifier_id) AS certifier_lic
    FROM ucod.certificate c WHERE ${where}`, params).catch(() => one(`SELECT c.*, (SELECT ${NAME} FROM users u WHERE u.id = c.certifier_id) AS certifier_name, NULL::jsonb AS certifier_lic FROM ucod.certificate c WHERE ${where}`, params));
}
async function names(codes) {
  const list = [...new Set(codes.filter(isIcd10))];
  if (!list.length) return {};
  const rows = await q(`SELECT code, display FROM cts_concepts WHERE system_code = 'ICD10' AND status = 'active' AND code = ANY($1)`, [list]).catch(() => []);
  return Object.fromEntries(rows.map(r => [r.code, r.display]));
}
const codesIn = (content, result) => [...(content.part1 || []).flatMap(l => l.conditions.map(c => c.code)), ...(content.part2 || []).map(c => c.code), content.external?.code, result?.ucod?.code, ...(result?.ucod?.derived || []).flatMap(d => [d.from, d.to])].filter(Boolean);

export async function getCase(user, cn, encounterId) {
  const auth = await authorize(user, cn, encounterId);
  const p = await patientCtx(encounterId);
  if (p.deceased_encounter_id && p.deceased_encounter_id !== encounterId) {
    const own = await one(`SELECT 1 FROM ucod.certificate WHERE encounter_id = $1 AND status <> 'void'`, [encounterId]);
    if (!own) fail('Pasien tercatat meninggal pada episode lain; buka sertifikat dari episode tersebut.', 409, { code: 'UC-OTHER-ENC', encounter_id: p.deceased_encounter_id });
  }
  const c = await certRow(`c.encounter_id = $1 AND c.status <> 'void'`, [encounterId]);
  const R = await loadRules();
  const content = c ? normalizeContent(c.content) : null;
  const result = content ? codeCertificate(engineInput(p, content, c.death_at || p.deceased_at), R.T) : null;
  const [coding, audit, nm, past] = await Promise.all([
    c ? q(`SELECT g.id, g.kind, g.ucod_code, g.status, g.reason, g.engine_version, g.rules_hash, g.created_at, ${NAME.replace(/u\./g, 'uu.')} AS actor FROM ucod.coding g LEFT JOIN users uu ON uu.id = g.actor_id WHERE g.certificate_id = $1 ORDER BY g.created_at DESC LIMIT 20`, [c.id]) : [],
    c ? q(`SELECT a.id, a.action, a.detail, a.at, ${NAME.replace(/u\./g, 'uu.')} AS actor FROM ucod.audit a LEFT JOIN users uu ON uu.id = a.actor_id WHERE a.certificate_id = $1 ORDER BY a.at DESC LIMIT 40`, [c.id]) : [],
    names([...codesIn(content || {}, result), ...p.diagnoses.map(d => d.code)]),
    q(`SELECT id, certificate_no, revision, status, void_reason, voided_at FROM ucod.certificate WHERE patient_id = $1 AND status = 'void' ORDER BY created_at DESC LIMIT 5`, [p.patient_id]),
  ]);
  if (c && auth.via === 'coder') { // jejak akses koder (tidak perlu tiap muat ulang: satu kali per 10 menit per pengguna)
    const seen = await one(`SELECT 1 FROM ucod.audit WHERE certificate_id = $1 AND actor_id = $2 AND action = 'VIEW' AND at > now() - interval '10 minutes'`, [c.id, user.id]);
    if (!seen) await q(...auditQ(user.id, c.id, 'VIEW', { via: 'coder' }));
  }
  const issuedBy = c?.certifier_id === user.id;
  return {
    patient: { id: p.patient_id, name: p.full_name, mrn: p.mrn, sex: p.sex, birth_date: p.birth_date, age_days: ageAtDeath(p, c?.death_at || p.deceased_at), deceased: p.deceased, deceased_at: p.deceased_at, deceased_cause: p.deceased_cause },
    encounter: { id: p.encounter_id, number: p.encounter_number, class: p.encounter_class, place: p.place, dpjp: p.dpjp },
    certificate: c ? { id: c.id, status: c.status, no: c.certificate_no, revision: c.revision, content, death_at: c.death_at, death_place: c.death_place, certifier: c.certifier_name, certifier_id: c.certifier_id,
      issued_at: c.issued_at, ucod_code: c.ucod_code, ucod_status: c.ucod_status, ucod_source: c.ucod_source, updated_at: c.updated_at, license: c.certifier_lic } : null,
    result, rules: { hash: R.hash, count: R.T.count }, names: nm, coding, audit, past,
    suggest: { diagnoses: p.diagnoses, death_cause: p.deceased_cause, death_at: p.deceased_at, place: p.place },
    can: { edit: !c || c.status === 'draft', issue: cn(MENU_UC.issue, 'write') && isCertifier(user) && (!c || c.status === 'draft'), void: cn(MENU_UC.issue, 'write') && isCertifier(user),
      code: cn(MENU_UC.coder, 'write'), mine: issuedBy, certifier: isCertifier(user), write: cn(MENU_UC.read, 'write') },
    engineVersion: ENGINE_VERSION,
  };
}

/* ---------- Simpan draf ---------- */
function deathTime(v, p) {
  const raw = txt(v, 40);
  const d = raw ? new Date(raw) : p.deceased_at ? new Date(p.deceased_at) : null;
  if (!d || Number.isNaN(+d)) fail('Isi waktu kematian.', 400, { field: 'death_at' });
  if (d.getTime() > Date.now() + 5 * 60e3) fail('Waktu kematian tidak boleh di masa depan.', 400, { field: 'death_at' });
  if (p.birth_date && d < new Date(`${p.birth_date}T00:00:00+07:00`)) fail('Waktu kematian sebelum tanggal lahir pasien.', 400, { field: 'death_at' });
  return d;
}
export async function saveDraft(user, cn, encounterId, b) {
  await authorize(user, cn, encounterId, true);
  const p = await patientCtx(encounterId);
  if (!p.deceased) fail('Tetapkan status Meninggal di Status Pasien terlebih dahulu; sertifikat disusun dari episode saat pasien meninggal.', 409, { code: 'UC-NOT-DECEASED' });
  if (p.deceased_encounter_id && p.deceased_encounter_id !== encounterId) fail('Pasien tercatat meninggal pada episode lain; susun sertifikat dari episode tersebut.', 409, { code: 'UC-OTHER-ENC' });
  const content = normalizeContent(b.content);
  const at = deathTime(b.death_at, p), place = txt(b.death_place, 160) || p.place;
  const c = await one(`SELECT id, status, content, death_at, death_place FROM ucod.certificate WHERE patient_id = $1 AND status <> 'void'`, [p.patient_id]);
  if (c && c.status !== 'draft') fail('Sertifikat sudah diterbitkan. Untuk mengoreksi, gunakan Revisi (membatalkan sertifikat lama dengan alasan).', 409, { code: 'UC-LOCKED' });
  if (c && c.encounter_id && c.encounter_id !== encounterId) fail('Sertifikat pasien ini berada pada episode lain.', 409);
  const id = c?.id || randomUUID();
  if (!c) {
    await tx([[`INSERT INTO ucod.certificate (id, patient_id, encounter_id, content, death_at, death_place, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$7)`, [id, p.patient_id, encounterId, JSON.stringify(content), at.toISOString(), place, user.id]],
      auditQ(user.id, id, 'DRAFT_CREATE', { death_at: at.toISOString() }), evQ(user.id, encounterId, p.patient_id, id, 'DRAFT_CREATE')]);
  } else {
    await tx([[`UPDATE ucod.certificate SET content = $2, death_at = $3, death_place = $4, updated_by = $5, updated_at = now() WHERE id = $1 AND status = 'draft'`, [id, JSON.stringify(content), at.toISOString(), place, user.id]],
      auditQ(user.id, id, 'DRAFT_SAVE', { lines: content.part1.map(l => l.conditions.map(x => x.code || x.text)), part2: content.part2.map(x => x.code || x.text), manner: content.external.manner })]);
  }
  return getCase(user, cn, encounterId);
}

/* ---------- Pemeriksaan sebelum terbit ---------- */
export function issueProblems(content, p, at, result) {
  const out = [];
  const lineA = content.part1[0].conditions;
  if (!lineA.length) out.push('Isi penyebab langsung kematian (Bagian I baris a).');
  const miss = [...content.part1.flatMap(l => l.conditions), ...content.part2].filter(c => !isIcd10(c.code));
  if (miss.length) out.push(`Beri kode ICD-10 pada ${miss.length} kondisi (${miss.slice(0, 3).map(c => c.text || c.code).join(', ')}${miss.length > 3 ? ', …' : ''}).`);
  const m = content.external.manner;
  if (!m) out.push('Pilih cara kematian.');
  if (['accident', 'suicide', 'homicide', 'undetermined'].includes(m) && !matchAny(content.external.code, ['V01-Y98'])) out.push('Cara kematian bukan alami: isi penyebab eksternal (kode V01–Y98).');
  const age = ageAtDeath(p, at);
  if (p.sex === 'female' && age != null && age >= 10 * 365.25 && age <= 55 * 365.25 && !content.pregnancy) out.push('Isi status kehamilan (perempuan usia 10–54 tahun).');
  if (result.status === 'incomplete') out.push('Penyebab dasar belum dapat ditentukan: lengkapi Bagian I.');
  return out;
}

/* ---------- Terbit ---------- */
export async function issue(user, cn, certId) {
  if (!isUuid(certId)) fail('ID sertifikat tidak valid.');
  if (!isCertifier(user)) fail('Sertifikat hanya dapat diterbitkan oleh dokter penanda tangan (bukan PPDS, koder, atau administrator).', 403, { code: 'UC-CERTIFIER' });
  const c = await one(`SELECT * FROM ucod.certificate WHERE id = $1`, [certId]);
  if (!c) fail('Sertifikat tidak ditemukan.', 404);
  await authorizeEncounter(user, c.encounter_id);
  if (c.status !== 'draft') fail('Sertifikat bukan draf.', 409);
  const p = await patientCtx(c.encounter_id);
  if (!p.deceased) fail('Status Meninggal pasien telah dibatalkan; sertifikat tidak dapat diterbitkan.', 409, { code: 'UC-NOT-DECEASED' });
  const content = normalizeContent(c.content);
  const R = await loadRules({ fresh: true });
  const input = engineInput(p, content, c.death_at);
  const result = codeCertificate(input, R.T);
  const problems = issueProblems(content, p, c.death_at, result);
  if (problems.length) fail(`Sertifikat belum dapat diterbitkan: ${problems.join(' ')}`, 422, { code: 'UC-INCOMPLETE', problems });
  const cid = randomUUID();
  const u = result.ucod;
  const [issued] = await tx([[`WITH n AS (INSERT INTO ucod.counter (year, last_no) VALUES (EXTRACT(YEAR FROM now() AT TIME ZONE 'Asia/Jakarta')::int, 1)
        ON CONFLICT (year) DO UPDATE SET last_no = ucod.counter.last_no + 1 RETURNING year, last_no)
      UPDATE ucod.certificate c SET status = 'issued', certificate_no = 'SMPK/' || (SELECT year FROM n) || '/' || lpad((SELECT last_no FROM n)::text, 5, '0'), certifier_id = $2, issued_by = $2, issued_at = now(),
        ucod_code = $3, ucod_status = $4, ucod_source = 'engine', ucod_at = now(), updated_by = $2, updated_at = now() WHERE c.id = $1 AND c.status = 'draft' RETURNING c.certificate_no`,
      [certId, user.id, u?.code || null, result.status]],
    [`INSERT INTO ucod.coding (id, certificate_id, kind, ucod_code, status, result, engine_version, rules_hash, input_hash, actor_id) VALUES ($1,$2,'engine',$3,$4,$5,$6,$7,$8,$9)`,
      [cid, certId, u?.code || null, result.status, JSON.stringify(result), ENGINE_VERSION, R.hash, sha(JSON.stringify(input)), user.id]]]
  .concat([auditQ(user.id, certId, 'ISSUE', { ucod: u?.code, status: result.status, rules: R.hash }), evQ(user.id, c.encounter_id, c.patient_id, certId, 'ISSUE', { ucod: u?.code, status: result.status })]));
  if (!issued?.[0]) fail('Sertifikat tidak dapat diterbitkan (status berubah). Muat ulang.', 409);
  return getCase(user, cn, c.encounter_id);
}

/* ---------- Batal & revisi ---------- */
export async function voidCertificate(user, cn, certId, reason, { amend = false } = {}) {
  const c = await one(`SELECT * FROM ucod.certificate WHERE id = $1`, [certId]);
  if (!c) fail('Sertifikat tidak ditemukan.', 404);
  // hanya dokter yang menandatangani (atau Administrator bila dokter berhalangan; tercatat di audit) yang dapat membatalkan
  if (!(isCertifier(user) && c.certifier_id === user.id) && !user.group_is_system) fail('Pembatalan/revisi dilakukan oleh dokter yang menerbitkan sertifikat. Bila beliau berhalangan, hubungi Administrator.', 403, { code: 'UC-CERTIFIER' });
  if (!user.group_is_system) await authorizeEncounter(user, c.encounter_id);
  if (c.status === 'void') fail('Sertifikat sudah dibatalkan.', 409);
  if (c.status !== 'issued') fail('Draf tidak perlu dibatalkan; ubah saja isinya.', 409);
  const why = txt(reason, 400);
  if (why.length < 10) fail('Tuliskan alasan pembatalan (min. 10 karakter).', 400, { field: 'reason' });
  const nid = randomUUID();
  const qs = [[`UPDATE ucod.certificate SET status = 'void', void_reason = $2, voided_at = now(), voided_by = $3, updated_at = now(), updated_by = $3 WHERE id = $1 AND status <> 'void'`, [certId, why, user.id]],
    auditQ(user.id, certId, amend ? 'AMEND' : 'VOID', { reason: why, no: c.certificate_no }), evQ(user.id, c.encounter_id, c.patient_id, certId, amend ? 'AMEND' : 'VOID', { reason: why, no: c.certificate_no })];
  if (amend) qs.push([`INSERT INTO ucod.certificate (id, patient_id, encounter_id, content, death_at, death_place, revision, supersedes_id, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
    [nid, c.patient_id, c.encounter_id, JSON.stringify(c.content), c.death_at, c.death_place, (c.revision || 1) + 1, certId, user.id]], auditQ(user.id, nid, 'DRAFT_CREATE', { revision_of: c.certificate_no }));
  await tx(qs);
  return getCase(user, cn, c.encounter_id);
}

/* ---------- Koder: jalankan ulang / konfirmasi / override ---------- */
export async function codingAction(user, cn, certId, b) {
  const c = await one(`SELECT * FROM ucod.certificate WHERE id = $1`, [certId]);
  if (!c) fail('Sertifikat tidak ditemukan.', 404);
  if (c.status !== 'issued') fail('Pengodean dilakukan pada sertifikat yang sudah diterbitkan.', 409);
  const action = txt(b.action, 12), reason = txt(b.reason, 500);
  const p = await patientCtx(c.encounter_id);
  const R = await loadRules({ fresh: true });
  const input = engineInput(p, normalizeContent(c.content), c.death_at);
  const nid = randomUUID();
  if (action === 'rerun') {
    const result = codeCertificate(input, R.T);
    const locked = ['confirmed', 'overridden'].includes(c.ucod_status);
    const changed = (result.ucod?.code || null) !== (c.ucod_code || null);
    const qs = [[`INSERT INTO ucod.coding (id, certificate_id, kind, ucod_code, status, result, engine_version, rules_hash, input_hash, reason, actor_id) VALUES ($1,$2,'engine',$3,$4,$5,$6,$7,$8,$9,$10)`,
      [nid, certId, result.ucod?.code || null, result.status, JSON.stringify(result), ENGINE_VERSION, R.hash, sha(JSON.stringify(input)), locked ? 'Dijalankan ulang; keputusan koder tidak diubah.' : null, user.id]],
      auditQ(user.id, certId, 'CODING_RERUN', { from: c.ucod_code, to: result.ucod?.code, locked, rules: R.hash })];
    if (!locked) qs.push([`UPDATE ucod.certificate SET ucod_code = $2, ucod_status = $3, ucod_source = 'engine', ucod_at = now() WHERE id = $1`, [certId, result.ucod?.code || null, result.status]]);
    await tx(qs);
    return { ...(await getCase(user, cn, c.encounter_id)), rerun: { changed, locked, from: c.ucod_code, to: result.ucod?.code || null } };
  }
  if (action === 'confirm') {
    if (!c.ucod_code) fail('Belum ada penyebab dasar untuk dikonfirmasi.', 409);
    await tx([[`INSERT INTO ucod.coding (id, certificate_id, kind, ucod_code, status, reason, engine_version, rules_hash, actor_id) VALUES ($1,$2,'confirm',$3,'confirmed',$4,$5,$6,$7)`, [nid, certId, c.ucod_code, reason || null, ENGINE_VERSION, R.hash, user.id]],
      [`UPDATE ucod.certificate SET ucod_status = 'confirmed', ucod_source = 'coder', ucod_at = now() WHERE id = $1`, [certId]],
      auditQ(user.id, certId, 'CODING_CONFIRM', { code: c.ucod_code, reason }), evQ(user.id, c.encounter_id, c.patient_id, certId, 'CODING_CONFIRM', { code: c.ucod_code })]);
    return getCase(user, cn, c.encounter_id);
  }
  if (action === 'override') {
    const code = normCode(b.code);
    if (!isIcd10(code)) fail('Pilih kode ICD-10 yang sah.', 400, { field: 'code' });
    if (reason.length < 10) fail('Tuliskan alasan override (min. 10 karakter).', 400, { field: 'reason' });
    const loaded = await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD10' AND status = 'active' LIMIT 1`).catch(() => null);
    if (loaded && !(await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD10' AND code = $1 AND status = 'active'`, [code]))) fail(`Kode ${code} tidak ada di master ICD-10.`, 400, { field: 'code' });
    await tx([[`INSERT INTO ucod.coding (id, certificate_id, kind, ucod_code, status, result, reason, engine_version, rules_hash, actor_id) VALUES ($1,$2,'override',$3,'overridden',$4,$5,$6,$7,$8)`,
      [nid, certId, code, JSON.stringify({ from: c.ucod_code, to: code }), reason, ENGINE_VERSION, R.hash, user.id]],
      [`UPDATE ucod.certificate SET ucod_code = $2, ucod_status = 'overridden', ucod_source = 'coder', ucod_at = now() WHERE id = $1`, [certId, code]],
      auditQ(user.id, certId, 'CODING_OVERRIDE', { from: c.ucod_code, to: code, reason }), evQ(user.id, c.encounter_id, c.patient_id, certId, 'CODING_OVERRIDE', { from: c.ucod_code, to: code })]);
    return getCase(user, cn, c.encounter_id);
  }
  fail('Aksi tidak dikenal.');
}

/* ---------- Engine tanpa menyimpan (pratinjau & simulator) ---------- */
export async function preview(user, cn, b) {
  let sex = b.sex === 'male' || b.sex === 'female' ? b.sex : null, age_days = Number.isFinite(+b.age_days) && b.age_days !== '' && b.age_days != null ? Math.max(0, Math.round(+b.age_days)) : null;
  if (b.encounter_id) {
    if (!isUuid(b.encounter_id)) fail('ID episode tidak valid.');
    await authorize(user, cn, b.encounter_id);
    const p = await patientCtx(b.encounter_id);
    sex = p.sex; age_days = ageAtDeath(p, b.death_at || p.deceased_at);
  }
  const content = normalizeContent(b.content);
  const R = await loadRules();
  const result = codeCertificate({ ...content, sex, age_days }, R.T);
  return { result, rules: { hash: R.hash, count: R.T.count }, names: await names(codesIn(content, result)), engineVersion: ENGINE_VERSION };
}

export async function searchCodes(term) {
  const rows = await searchIcd(term);
  const seen = new Set();
  return rows.filter(r => !seen.has(r.code) && seen.add(r.code)).slice(0, 20).map(r => ({ code: r.code, display: r.display, src: r.src }));
}

/* ---------- Cetak ---------- */
export async function forPrint(user, cn, certId) {
  if (!isUuid(certId)) return null;
  const c = await certRow(`c.id = $1`, [certId]);
  if (!c) return null;
  const p = await patientCtx(c.encounter_id);
  const content = normalizeContent(c.content);
  const nm = await names(codesIn(content, null));
  await q(...auditQ(user.id, c.id, 'PRINT', { status: c.status, no: c.certificate_no }));
  return { c, p, content, nm };
}

/* ---------- Master aturan ---------- */
export async function listRules() {
  const R = await loadRules({ fresh: true });
  const rows = await q(`SELECT r.key, r.kind, r.data, r.enabled, r.builtin, r.source, r.note, r.updated_at, (SELECT nama FROM users u WHERE u.id = r.updated_by) AS updated_by FROM ucod.rule r ORDER BY r.kind, r.key`).catch(() => []);
  return { rows, kinds: RULE_KINDS, hash: R.hash, enabled: R.T.count, total: rows.length };
}
const ruleAudit = (user, key, action, detail) => auditQ(user.id, null, action, detail, key);
export async function createRule(user, b) {
  const kind = txt(b.kind, 12), data = b.data;
  const bad = validateRule(kind, data); if (bad) fail(bad, 400, { field: 'data' });
  const key = `custom.${kind}.${Date.now().toString(36)}`;
  await tx([[`INSERT INTO ucod.rule (key, kind, data, enabled, builtin, source, note, created_by, updated_by) VALUES ($1,$2,$3,true,false,$4,$5,$6,$6)`,
    [key, kind, JSON.stringify(data), txt(b.source, 300) || 'Ditambahkan admin', txt(b.note, 300), user.id]], ruleAudit(user, key, 'RULE_ADD', { kind, data })]);
  cache.at = 0;
  return listRules();
}
export async function updateRule(user, key, b) {
  const r = await one(`SELECT * FROM ucod.rule WHERE key = $1`, [key]);
  if (!r) fail('Aturan tidak ditemukan.', 404);
  const next = { enabled: b.enabled == null ? r.enabled : !!b.enabled, note: b.note == null ? r.note : txt(b.note, 300), data: b.data == null ? r.data : b.data };
  if (b.data != null) { const bad = validateRule(r.kind, next.data); if (bad) fail(bad, 400, { field: 'data' }); }
  await tx([[`UPDATE ucod.rule SET enabled = $2, note = $3, data = $4, updated_by = $5, updated_at = now() WHERE key = $1`, [key, next.enabled, next.note, JSON.stringify(next.data), user.id]],
    ruleAudit(user, key, 'RULE_UPDATE', { before: { enabled: r.enabled, note: r.note, data: b.data != null ? r.data : undefined }, after: { enabled: next.enabled, note: next.note, data: b.data != null ? next.data : undefined } })]);
  cache.at = 0;
  return listRules();
}
export async function deleteRule(user, key) {
  const r = await one(`SELECT * FROM ucod.rule WHERE key = $1`, [key]);
  if (!r) fail('Aturan tidak ditemukan.', 404);
  if (r.builtin) fail('Aturan bawaan tidak dihapus; nonaktifkan saja.', 409);
  await tx([[`DELETE FROM ucod.rule WHERE key = $1 AND builtin = false`, [key]], ruleAudit(user, key, 'RULE_DELETE', { kind: r.kind, data: r.data })]);
  cache.at = 0;
  return listRules();
}
