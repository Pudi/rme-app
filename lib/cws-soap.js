import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter } from './worklist';
import { templateSuggestion } from './nursing';
import { createControlLetter } from './admission';
import { RegError } from './registration';
import { writable } from './cws';

/* Workspace SOAP (v0.46): riwayat kunjungan lalu, ICD-9-CM, asuhan keperawatan SDKI→SLKI→SIKI, lampiran foto/berkas, jadwal kontrol.
   Semua akses lewat authorizeEncounter (unit ∪ tim asuhan ∪ Break Glass) dan dicatat di cws.event_log. */
const txt = (v, n = 4000) => String(v ?? '').trim().slice(0, n);
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];

/* Jenis PPA untuk tampilan SOAP: perawat/bidan → SDKI/SLKI/SIKI; dokter/PPDS → ICD-10/ICD-9; lainnya → keduanya */
export function ppaKind(user) {
  const k = user.group_kode || '';
  if (/^(PERAWAT|BIDAN)/.test(k)) return 'nurse';
  if (/^(DOKTER|PPDS)/.test(k)) return 'doctor';
  return 'other';
}

/* Riwayat pasien lintas kunjungan: CPPT bertanda tangan terakhir di kunjungan sebelumnya + diagnosa & SOAP terdahulu */
export async function history(user, encounterId) {
  const { e } = await authorizeEncounter(user, encounterId);
  const pid = e.patient_id;
  const [notes, dx, nc, results, assessments] = await Promise.all([
    q(`SELECT n.id, n.encounter_id, n.s, n.o, n.a, n.p, n.instruction, n.plan_types, n.note_type, n.note_format, n.extra, n.profession, n.signed_at, n.created_at, n.version, n.status, n.dpjp_verified_at, n.ai_assisted, u.nama AS author_name, g.kode AS author_group, g.nama AS author_group_name, vb.nama AS verified_by_name, vg.nama AS verified_by_group_name,
         en.encounter_number, en.encounter_class, c.name AS clinic
       FROM cws.clinical_note n JOIN reg.encounter en ON en.encounter_id = n.encounter_id LEFT JOIN reg.clinic c ON c.code = en.service_type_code
       LEFT JOIN users u ON u.id = n.author_id LEFT JOIN user_groups g ON g.id = u.group_id
       LEFT JOIN users vb ON vb.id = n.dpjp_verified_by LEFT JOIN user_groups vg ON vg.id = vb.group_id
       WHERE n.patient_id = $1 AND n.status = 'signed' ORDER BY COALESCE(n.signed_at, n.created_at) DESC LIMIT 40`, [pid]),
    q(`SELECT DISTINCT ON (d.code_system, d.code) d.code_system, d.code, d.display, d.rank, d.created_at, en.encounter_number
       FROM cws.diagnosis d JOIN reg.encounter en ON en.encounter_id = d.encounter_id
       WHERE d.patient_id = $1 AND d.status = 'active' AND d.encounter_id <> $2 ORDER BY d.code_system, d.code, d.created_at DESC`, [pid, encounterId]),
    q(`SELECT DISTINCT ON (sdki_code) sdki_code, sdki_name, created_at FROM cws.nursing_care WHERE patient_id = $1 AND encounter_id <> $2 ORDER BY sdki_code, created_at DESC`, [pid, encounterId]),
    // Hasil penunjang tervalidasi & pengkajian final dari kunjungan sebelumnya — bahan O tanpa input ulang
    q(`SELECT r.id, r.value_num, r.value_text, r.report_text, r.unit, r.flag, r.validated_at, i.name, o.number, o.category, en.encounter_number
       FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id JOIN reg.encounter en ON en.encounter_id = o.encounter_id
       WHERE en.patient_id = $1 AND o.encounter_id <> $2 AND r.validated_at IS NOT NULL AND r.status IN ('final','amended') ORDER BY r.validated_at DESC LIMIT 60`, [pid, encounterId]),
    q(`SELECT a.id, a.form_code, a.summary, a.score, a.finalized_at, a.created_at, u.nama AS author_name, en.encounter_number
       FROM cws.assessment a JOIN reg.encounter en ON en.encounter_id = a.encounter_id LEFT JOIN users u ON u.id = a.author_id
       WHERE a.patient_id = $1 AND a.encounter_id <> $2 AND a.status IN ('final','amended') ORDER BY COALESCE(a.finalized_at, a.created_at) DESC LIMIT 40`, [pid, encounterId]),
  ]);
  const prev = notes.filter(n => n.encounter_id !== encounterId);
  // SOAP terakhir kunjungan lalu, utamakan profesi yang sama dengan penulis sekarang
  const kind = ppaKind(user);
  const same = prev.find(n => ppaKind({ group_kode: n.author_group }) === kind) || prev[0] || null;
  return { kind, last: same, notes, diagnoses: dx.sort((a, b) => new Date(b.created_at) - new Date(a.created_at)), nursing: nc, results, assessments };
}

/* ICD-9-CM (tindakan/prosedur) dari CTS */
export async function searchIcd9(term) {
  const t = txt(term, 60); if (t.length < 2) return [];
  return q(`SELECT code, display, 'ICD-9-CM' AS src FROM cts_concepts WHERE system_code = 'ICD9CM' AND status = 'active' AND (code ILIKE $2 OR display ILIKE $1)
    ORDER BY code ILIKE $2 DESC, length(code), code LIMIT 25`, [`%${t}%`, `${t.replace(/[%_]/g, '')}%`]);
}
export async function addProcedure(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const code = txt(b.code, 20); const display = txt(b.display, 300);
  if (!/^\d{2}(\.\d{1,2})?$/.test(code) || !display) throw new WlError('Pilih kode ICD-9-CM dari daftar.');
  const ok = await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD9CM' AND code = $1`, [code]);
  if (!ok) {
    const any = await one(`SELECT 1 FROM cts_concepts WHERE system_code = 'ICD9CM' LIMIT 1`);
    if (!any) throw new WlError('Master ICD-9-CM belum dimuat. Minta admin Terminologi memuat KPTL & ICD-9-CM di Terminologi › Import & Rilis.', 409, { code: 'CWS-ICD9-EMPTY' });
    throw new WlError('Kode ICD-9-CM tidak ditemukan di master terminologi.');
  }
  if (await one(`SELECT 1 FROM cws.diagnosis WHERE encounter_id = $1 AND code_system = 'ICD-9-CM' AND code = $2 AND status = 'active'`, [encounterId, code]))
    throw new WlError(`Tindakan ${code} sudah tercatat pada kunjungan ini.`, 409, { code: 'CWS-PROC-DUP' });
  const id = randomUUID();
  await tx([[`INSERT INTO cws.diagnosis (id, encounter_id, patient_id, code_system, code, display, rank, kind, note, recorded_by) VALUES ($1,$2,$3,'ICD-9-CM',$4,$5,'secondary','working',$6,$7)`,
    [id, encounterId, e.patient_id, code, display, txt(b.note, 300) || null, user.id]], ev(user.id, encounterId, e.patient_id, 'diagnosis', id, 'CREATE', { code, system: 'ICD-9-CM' })]);
  return { id };
}

/* ===== Asuhan keperawatan ===== */
export async function searchSdki(term) {
  const t = txt(term, 60);
  return q(`SELECT DISTINCT ON (code) id, code, name, diagnosis_type FROM nursing_sdki WHERE status = 'published'
    ${t.length >= 2 ? `AND (code ILIKE $2 OR name ILIKE $1)` : ''} ORDER BY code, version_id DESC LIMIT 40`, t.length >= 2 ? [`%${t}%`, `${t.replace(/[%_]/g, '')}%`] : []);
}
/* Bahan rencana asuhan dari master: mapping SLKI/SIKI + etiologi, tanda & gejala, faktor risiko SDKI (untuk pernyataan PES di SIMKEP) */
export async function sdkiPlan(code) {
  const r = await templateSuggestion(code);
  const id = r.sdki.id;
  const [etiologies, symptoms, risks] = await Promise.all([
    q(`SELECT etiology_group AS grp, description FROM nursing_sdki_etiology WHERE sdki_id = $1 ORDER BY sequence_no, id`, [id]).catch(() => []),
    q(`SELECT level, data_type, description FROM nursing_sdki_symptom WHERE sdki_id = $1 ORDER BY (level = 'mayor') DESC, (data_type = 'subjektif') DESC, sequence_no, id`, [id]).catch(() => []),
    q(`SELECT description FROM nursing_sdki_risk_factor WHERE sdki_id = $1 ORDER BY sequence_no, id`, [id]).catch(() => []),
  ]);
  return { ...r, etiologies, symptoms, risks: risks.map(x => x.description) };
}
/* Pengayaan asuhan tersimpan dengan master terbit terkini (dibaca, tidak disimpan): ekspektasi SLKI, arah tiap indikator
   (meningkat/menurun/membaik), jenis tiap aktivitas SIKI & urutannya — agar rencana dapat dirangkai menjadi kalimat. */
export async function enrichNursing(rows) {
  if (!rows?.length) return rows || [];
  const codes = k => [...new Set(rows.flatMap(r => (r[k] || []).map(x => x.code)).filter(Boolean))];
  const oc = codes('outcomes'), ic = codes('interventions');
  const [sl, si] = await Promise.all([
    oc.length ? q(`SELECT DISTINCT ON (s.code) s.code, s.expectation,
        COALESCE((SELECT json_agg(json_build_object('n', i.name, 'd', i.measurement_type) ORDER BY i.sequence_no, i.id) FROM nursing_slki_indicator i WHERE i.slki_id = s.id), '[]') AS ind
      FROM nursing_slki s WHERE s.code = ANY($1) AND s.status = 'published' ORDER BY s.code, s.version_id DESC`, [oc]).catch(() => []) : [],
    ic.length ? q(`SELECT DISTINCT ON (s.code) s.code,
        COALESCE((SELECT json_agg(json_build_object('n', a.description, 't', a.activity_type) ORDER BY a.sequence_no, a.id) FROM nursing_siki_activity a WHERE a.siki_id = s.id), '[]') AS act
      FROM nursing_siki s WHERE s.code = ANY($1) AND s.status = 'published' ORDER BY s.code, s.version_id DESC`, [ic]).catch(() => []) : [],
  ]);
  const S = Object.fromEntries(sl.map(x => [x.code, x])), I = Object.fromEntries(si.map(x => [x.code, x]));
  const meta = (list, key) => { const m = {}; (list || []).forEach((x, n) => { if (!(x.n in m)) m[x.n] = { v: x[key], n }; }); return m; };
  return rows.map(r => ({
    ...r,
    outcomes: (r.outcomes || []).map(o => { const m = meta(S[o.code]?.ind, 'd'); return { ...o, expectation: S[o.code]?.expectation || null, dirs: Object.fromEntries(o.items.map(i => [i, m[i]?.v || null])), order: Object.fromEntries(o.items.map(i => [i, m[i]?.n ?? 999])) }; }),
    interventions: (r.interventions || []).map(o => { const m = meta(I[o.code]?.act, 't'); return { ...o, types: Object.fromEntries(o.items.map(i => [i, m[i]?.v || null])), order: Object.fromEntries(o.items.map(i => [i, m[i]?.n ?? 999])) }; }),
  }));
}

const cleanList = (a, n = 60) => (Array.isArray(a) ? a : []).slice(0, n).map(x => ({ code: txt(x.code, 20), name: txt(x.name, 300), items: (Array.isArray(x.items) ? x.items : []).slice(0, 80).map(i => txt(i, 400)).filter(Boolean) })).filter(x => x.name);
export async function addNursingCare(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const dx = await one(`SELECT code, name FROM nursing_sdki WHERE code = $1 AND status = 'published' ORDER BY version_id DESC LIMIT 1`, [txt(b.sdki_code, 20).toUpperCase()]);
  if (!dx) throw new WlError('Diagnosis keperawatan (SDKI) tidak ditemukan atau belum terbit.');
  const dup = await one(`SELECT id FROM cws.nursing_care WHERE encounter_id = $1 AND sdki_code = $2 AND status = 'active'`, [encounterId, dx.code]);
  if (dup) throw new WlError('Diagnosis keperawatan ini sudah aktif di episode ini.', 409);
  const id = randomUUID();
  await tx([[`INSERT INTO cws.nursing_care (id, encounter_id, patient_id, sdki_code, sdki_name, outcomes, interventions, implementation, author_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [id, encounterId, e.patient_id, dx.code, dx.name, JSON.stringify(cleanList(b.outcomes)), JSON.stringify(cleanList(b.interventions)), txt(b.implementation), user.id]],
  ev(user.id, encounterId, e.patient_id, 'nursing_care', id, 'CREATE', { sdki: dx.code })]);
  return { id };
}
export async function updateNursingCare(user, id, b) {
  const n = await one(`SELECT * FROM cws.nursing_care WHERE id = $1`, [id]);
  if (!n) throw new WlError('Asuhan keperawatan tidak ditemukan.', 404);
  await writable(user, n.encounter_id, { allowClosed: true });
  if (b.action === 'resolve' || b.action === 'error') {
    const st = b.action === 'resolve' ? 'resolved' : 'entered-in-error';
    await tx([[`UPDATE cws.nursing_care SET status = $2, resolved_at = now(), updated_at = now() WHERE id = $1 AND status = 'active'`, [id, st]],
      ev(user.id, n.encounter_id, n.patient_id, 'nursing_care', id, b.action === 'resolve' ? 'RESOLVE' : 'ENTERED_IN_ERROR', { reason: txt(b.reason, 200) || null })]);
    return { ok: true };
  }
  if (n.status !== 'active') throw new WlError('Asuhan keperawatan sudah tidak aktif.', 409);
  await tx([[`UPDATE cws.nursing_care SET outcomes = COALESCE($2, outcomes), interventions = COALESCE($3, interventions), implementation = COALESCE($4, implementation), updated_at = now() WHERE id = $1`,
    [id, b.outcomes ? JSON.stringify(cleanList(b.outcomes)) : null, b.interventions ? JSON.stringify(cleanList(b.interventions)) : null, b.implementation != null ? txt(b.implementation) : null]],
  ev(user.id, n.encounter_id, n.patient_id, 'nursing_care', id, 'UPDATE')]);
  return { ok: true };
}

/* ===== Lampiran foto/berkas ===== */
const MIME_OK = /^(image\/(jpeg|png|webp)|application\/pdf)$/;
export async function addAttachment(user, encounterId, b) {
  const { e } = await writable(user, encounterId, { allowClosed: true });
  const m = String(b.data || '').match(/^data:([\w/.+-]+);base64,(.+)$/);
  if (!m || !MIME_OK.test(m[1])) throw new WlError('Format berkas harus JPG, PNG, WEBP, atau PDF.');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > 3 * 1024 * 1024) throw new WlError('Ukuran berkas maksimal 3 MB.');
  const id = randomUUID();
  await tx([[`INSERT INTO cws.attachment (id, encounter_id, patient_id, title, mime, size_bytes, data, uploaded_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, encounterId, e.patient_id, txt(b.title, 200) || 'Lampiran', m[1], buf.length, buf, user.id]], ev(user.id, encounterId, e.patient_id, 'attachment', id, 'CREATE', { mime: m[1], size: buf.length })]);
  return { id };
}
export async function attachmentFile(user, id) {
  const a = await one(`SELECT id, encounter_id, title, mime, data FROM cws.attachment WHERE id = $1 AND status = 'active'`, [id]);
  if (!a) throw new WlError('Lampiran tidak ditemukan.', 404);
  await authorizeEncounter(user, a.encounter_id);
  return a;
}
export async function removeAttachment(user, id) {
  const a = await one(`SELECT id, encounter_id, patient_id, uploaded_by FROM cws.attachment WHERE id = $1 AND status = 'active'`, [id]);
  if (!a) throw new WlError('Lampiran tidak ditemukan.', 404);
  await authorizeEncounter(user, a.encounter_id);
  if (a.uploaded_by !== user.id) throw new WlError('Lampiran hanya dapat dihapus oleh pengunggahnya.', 403);
  await tx([[`UPDATE cws.attachment SET status = 'entered-in-error' WHERE id = $1`, [id]], ev(user.id, a.encounter_id, a.patient_id, 'attachment', id, 'ENTERED_IN_ERROR')]);
  return { ok: true };
}

/* ===== Penjadwalan kontrol (SKDP) dari EHR ===== */
export async function scheduleControl(user, encounterId, b) {
  const { e } = await authorizeEncounter(user, encounterId);
  const r = await one(`SELECT registration_id FROM reg.encounter WHERE encounter_id = $1`, [encounterId]);
  if (!r?.registration_id) throw new WlError('Registrasi kunjungan tidak ditemukan.', 404);
  let res;
  try { res = await createControlLetter(r.registration_id, { ...b, practitioner_name: b.practitioner_name || user.nama }, user); }
  catch (er) { if (er instanceof RegError) throw new WlError(er.message, er.status || 400); throw er; }
  await q(...ev(user.id, encounterId, e.patient_id, 'control_letter', res.letter_id, 'CREATE', { number: res.letter_number, date: res.control_date }));
  return res;
}
export const controlLetters = async (user, encounterId) => {
  const { e } = await authorizeEncounter(user, encounterId);
  return q(`SELECT l.letter_id, l.letter_number, l.kind, l.control_date::text AS control_date, l.status, c.name AS clinic_name, l.practitioner_name
    FROM reg.control_letter l JOIN reg.clinic c ON c.code = l.clinic_code WHERE l.patient_id = $1 ORDER BY l.created_at DESC LIMIT 10`, [e.patient_id]);
};
