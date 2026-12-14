import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { writable } from './cws';
import { EVIDENCE, KINDS, ANCHORS, PROFS, VAR_CAT, VAR_KIND, SETTINGS, normAct, validateTemplate } from './cp-const';

/* Clinical Pathway Engine (Blueprint RME Clinical Pathway v1.0)
   - Master terversi + kelayakan (inklusi/eksklusi) + alur pengajuan → pengesahan (bukan oleh penyusun).
   - Aktivasi oleh DPJP/dokter → jadwal tugas dibuat dengan Relative Scheduling (anchor + offset + window + interval).
   - Bukti aktivitas diambil otomatis dari modul RME (CPPT, pengkajian, TTV, order/hasil, resep, diet, persetujuan, status pulang):
     petugas tidak mengisi ulang. Konfirmasi manual hanya untuk aktivitas tanpa sumber data.
   - Variance terkategori (pasien/klinisi/sistem/RS) — bukan otomatis kesalahan petugas.
   - Kepatuhan = selesai / aktivitas yang dinilai (wajib & kondisional yang berlaku, sudah jatuh tempo); "tidak berlaku" wajib beralasan. */

const txt = (v, n = 500) => String(v ?? '').trim().slice(0, n);
const int = (v, lo, hi) => { if (v === '' || v == null) return null; const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null; };
const isDoctor = u => /^(DOKTER|PPDS)/.test(u.group_kode || '');
const isAdmin = u => /^ADMIN/.test(u.group_kode || '');
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
const MIN = 60000;

/* ================= Master ================= */
const ACT_COLS = 'id, day_no, profession, category, activity, description, required, kind, anchor, offset_min, early_min, late_min, repeat_min, repeat_max, evidence, evidence_code, seq';
export async function listTemplates({ status = '' } = {}) {
  return q(`SELECT p.id, p.code, p.name, p.icd10_codes, p.target_los, p.version, p.status, p.setting, p.review_state, p.source_ref, p.updated_at, p.approved_at, p.submitted_at,
      cu.nama AS created_by_name, au.nama AS approved_by_name,
      (SELECT count(*)::int FROM cws.pathway_activity a WHERE a.pathway_id = p.id) AS activities,
      (SELECT count(*)::int FROM cws.pathway_activity a WHERE a.pathway_id = p.id AND a.evidence <> 'manual') AS auto_activities,
      (SELECT count(*)::int FROM cws.encounter_pathway ep WHERE ep.pathway_id = p.id) AS used,
      (SELECT count(*)::int FROM cws.encounter_pathway ep WHERE ep.pathway_id = p.id AND ep.status = 'active') AS running
    FROM cws.pathway p LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users au ON au.id = p.approved_by
    WHERE ($1 = '' OR p.status = $1) ORDER BY p.code, p.version DESC`, [txt(status, 10)]);
}
export async function getTemplate(id) {
  const p = await one(`SELECT p.*, cu.nama AS created_by_name, au.nama AS approved_by_name, su.nama AS submitted_by_name, ru.nama AS reviewed_by_name
    FROM cws.pathway p LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users au ON au.id = p.approved_by LEFT JOIN users su ON su.id = p.submitted_by LEFT JOIN users ru ON ru.id = p.reviewed_by WHERE p.id = $1`, [id]);
  if (!p) throw new WlError('Clinical pathway tidak ditemukan.', 404);
  const [activities, versions] = await Promise.all([
    q(`SELECT ${ACT_COLS} FROM cws.pathway_activity WHERE pathway_id = $1 ORDER BY seq, day_no`, [id]),
    q(`SELECT id, version, status, review_state, approved_at, updated_at FROM cws.pathway WHERE code = $1 ORDER BY version DESC`, [p.code])]);
  return { ...p, activities: activities.map(normAct), versions, checks: validateTemplate({ ...p, activities }) };
}
export async function saveTemplate(user, b) {
  const code = txt(b.code, 30).toUpperCase().replace(/\s+/g, '-'), name = txt(b.name, 200);
  if (!code || !name) throw new WlError('Kode dan nama pathway wajib diisi.', 400, { field: !code ? 'code' : 'name' });
  const icd = [...new Set((Array.isArray(b.icd10_codes) ? b.icd10_codes : String(b.icd10_codes || '').split(/[,\s]+/)).map(x => txt(x, 10).toUpperCase()).filter(Boolean))].slice(0, 30);
  const los = int(b.target_los, 1, 90) || 3;
  const crit = v => (Array.isArray(v) ? v : []).map(x => ({ text: txt(typeof x === 'string' ? x : x?.text, 300) })).filter(x => x.text).slice(0, 20);
  const acts = (Array.isArray(b.activities) ? b.activities : []).filter(a => txt(a.activity)).slice(0, 120);
  if (!acts.length) throw new WlError('Tambahkan minimal satu aktivitas.', 400, { field: 'activities' });
  const setting = SETTINGS[b.setting] ? b.setting : 'RI';
  const id = b.id || randomUUID();
  if (b.id) {
    const cur = await one(`SELECT status, review_state FROM cws.pathway WHERE id = $1`, [id]);
    if (!cur) throw new WlError('Pathway tidak ditemukan.', 404);
    if (cur.status !== 'draft') throw new WlError('Pathway yang sudah berlaku/arsip tidak dapat diubah. Buat versi baru agar pasien yang sedang berjalan tetap memakai versinya.', 409);
    if (cur.review_state === 'submitted') throw new WlError('Pathway sedang menunggu pengesahan. Tarik pengajuan atau minta dikembalikan untuk mengubah.', 409);
  }
  const vals = [id, code, name, icd, los, txt(b.description, 3000), setting, JSON.stringify(crit(b.inclusion)), JSON.stringify(crit(b.exclusion)), txt(b.source_ref, 500)];
  const qs = b.id
    ? [[`UPDATE cws.pathway SET code=$2, name=$3, icd10_codes=$4, target_los=$5, description=$6, setting=$7, inclusion=$8, exclusion=$9, source_ref=$10, review_state='none', updated_at=now() WHERE id=$1`, vals],
      [`DELETE FROM cws.pathway_activity a WHERE a.pathway_id = $1 AND NOT EXISTS (SELECT 1 FROM cws.cp_task t WHERE t.activity_id = a.id) AND NOT EXISTS (SELECT 1 FROM cws.pathway_check c WHERE c.activity_id = a.id)`, [id]]]
    : [[`INSERT INTO cws.pathway (id, code, name, icd10_codes, target_los, description, setting, inclusion, exclusion, source_ref, version, created_by)
        VALUES ($1,$2::text,$3,$4,$5,$6,$7,$8,$9,$10, COALESCE((SELECT max(version) FROM cws.pathway WHERE code = $2::text), 0) + 1, $11)`, [...vals, user.id]]];
  acts.forEach((a, i) => {
    const anchor = ANCHORS[a.anchor] ? a.anchor : 'admission';
    const kind = KINDS[a.kind] ? a.kind : a.required === false ? 'optional' : 'required';
    const off = anchor === 'manual' ? null : int(a.offset_min, -43200, 129600) ?? 0;
    const day = off == null ? Math.max(1, int(a.day_no, 1, 90) || 1) : anchor === 'discharge' ? Math.max(1, los + Math.floor(off / 1440)) : Math.floor(Math.max(0, off) / 1440) + 1;
    const evd = EVIDENCE[a.evidence] ? a.evidence : 'manual';
    qs.push([`INSERT INTO cws.pathway_activity (pathway_id, day_no, profession, category, activity, description, required, seq, kind, anchor, offset_min, early_min, late_min, repeat_min, repeat_max, evidence, evidence_code)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,
    [id, day, PROFS[a.profession] ? a.profession : 'dokter', txt(a.category, 30), txt(a.activity, 500), txt(a.description, 1000), kind === 'required', i, kind, anchor, off,
      int(a.early_min, 0, 10080) ?? 0, anchor === 'manual' ? null : int(a.late_min, 0, 20160) ?? 1440, anchor === 'manual' ? null : int(a.repeat_min, 30, 20160),
      int(a.repeat_max, 1, 60), evd, txt(a.evidence_code, 60) || null]]);
  });
  await tx(qs).catch(e => { if (String(e.message).includes('uq_cws_pathway_active') || e.code === '23505') throw new WlError('Kode & versi pathway sudah dipakai.', 409); throw e; });
  await audit(user.id, b.id ? 'CP_TEMPLATE_UPDATE' : 'CP_TEMPLATE_CREATE', { resource: 'pathway' });
  return { id };
}
export async function templateAction(user, id, b) {
  const p = await getTemplate(id);
  const a = String(b.action || '');
  if (a === 'submit') {
    if (p.status !== 'draft') throw new WlError('Hanya draf yang dapat diajukan.', 409);
    const bad = p.checks.filter(c => c.level === 'error');
    if (bad.length) throw new WlError(`Lengkapi dulu: ${bad.map(c => c.label).join(', ')}.`, 400, { code: 'CP-INVALID', checks: p.checks });
    await q(`UPDATE cws.pathway SET review_state = 'submitted', submitted_by = $2, submitted_at = now(), review_note = $3, updated_at = now() WHERE id = $1`, [id, user.id, txt(b.note, 1000) || null]);
  } else if (a === 'withdraw') {
    if (p.review_state !== 'submitted') throw new WlError('Pathway tidak sedang diajukan.', 409);
    await q(`UPDATE cws.pathway SET review_state = 'none', updated_at = now() WHERE id = $1`, [id]);
  } else if (a === 'return') {
    if (p.review_state !== 'submitted') throw new WlError('Pathway tidak sedang diajukan.', 409);
    if (!txt(b.note)) throw new WlError('Tuliskan catatan perbaikan untuk penyusun.', 400, { field: 'note' });
    await tx([[`UPDATE cws.pathway SET review_state = 'returned', review_note = $3, reviewed_by = $2, reviewed_at = now(), updated_at = now() WHERE id = $1`, [id, user.id, txt(b.note, 1000)]],
      notify(p.submitted_by || p.created_by, 'warning', `Pathway ${p.code} dikembalikan`, txt(b.note, 200))]);
  } else if (a === 'approve' || a === 'activate') {
    if (p.status !== 'draft') throw new WlError('Hanya draf yang dapat disahkan.', 409);
    if (p.review_state !== 'submitted' && !isAdmin(user)) throw new WlError('Ajukan pathway untuk ditinjau sebelum disahkan.', 409);
    if ((p.created_by === user.id || p.submitted_by === user.id) && !isAdmin(user)) throw new WlError('Pengesahan harus oleh pengguna lain (Komite Medik/PMKP), bukan penyusun.', 403);
    if (p.checks.some(c => c.level === 'error')) throw new WlError('Pathway belum lengkap untuk disahkan.', 400, { code: 'CP-INVALID', checks: p.checks });
    await tx([[`UPDATE cws.pathway SET status = 'retired', updated_at = now() WHERE code = $1 AND status = 'active'`, [p.code]],
      [`UPDATE cws.pathway SET status = 'active', review_state = 'none', approved_by = $2, approved_at = now(), reviewed_by = $2, reviewed_at = now(), review_note = COALESCE($3, review_note), updated_at = now() WHERE id = $1`, [id, user.id, txt(b.note, 1000) || null]],
      notify(p.submitted_by || p.created_by, 'success', `Pathway ${p.code} v${p.version} disahkan`, 'Versi ini berlaku untuk aktivasi baru. Pasien yang sedang berjalan tetap memakai versinya.')]);
  } else if (a === 'retire') {
    await q(`UPDATE cws.pathway SET status = 'retired', updated_at = now() WHERE id = $1`, [id]);
  } else if (a === 'revise') {
    return saveTemplate(user, { ...p, id: null, activities: p.activities });
  } else throw new WlError('Aksi tidak dikenal.');
  await audit(user.id, `CP_TEMPLATE_${a.toUpperCase()}`, { resource: 'pathway' });
  return { ok: true };
}

/* ================= Penjadwalan relatif ================= */
function buildTasks(acts, anchors, los) {
  const out = [];
  for (const a0 of acts) {
    const a = normAct(a0);
    if (a.anchor === 'manual') { out.push({ activity_id: a.id, occurrence: 1, earliest_at: null, planned_at: null, due_at: null }); continue; }
    const base = a.anchor === 'activation' ? anchors.activation : a.anchor === 'discharge' ? new Date(anchors.admission.getTime() + los * 1440 * MIN) : anchors.admission;
    const first = new Date(base.getTime() + (a.offset_min || 0) * MIN);
    const n = a.repeat_min ? Math.min(60, a.repeat_max || Math.max(1, Math.ceil((anchors.admission.getTime() + los * 1440 * MIN - first.getTime()) / (a.repeat_min * MIN)))) : 1;
    for (let k = 0; k < n; k++) {
      const planned = new Date(first.getTime() + k * (a.repeat_min || 0) * MIN);
      out.push({ activity_id: a.id, occurrence: k + 1, earliest_at: new Date(planned.getTime() - (a.early_min || 0) * MIN), planned_at: planned, due_at: new Date(planned.getTime() + (a.late_min ?? 1440) * MIN) });
    }
  }
  return out;
}
const encTimes = encId => one(`SELECT encounter_id, patient_id, encounter_class, COALESCE(period_start, created_at) AS admitted_at FROM reg.encounter WHERE encounter_id = $1`, [encId]);

/* ================= Kelayakan & aktivasi ================= */
export async function candidates(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  const dx = await q(`SELECT code, display, rank FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND COALESCE(code_system, 'ICD-10') <> 'ICD-9-CM' ORDER BY rank = 'primary' DESC, created_at`, [encounterId]).catch(() => []);
  const all = await q(`SELECT id, code, name, icd10_codes, target_los, version, setting, inclusion, exclusion, source_ref,
      (SELECT count(*)::int FROM cws.pathway_activity a WHERE a.pathway_id = p.id) AS activities FROM cws.pathway p WHERE status = 'active' ORDER BY name`);
  const running = new Set((await q(`SELECT pathway_id FROM cws.encounter_pathway WHERE encounter_id = $1 AND status = 'active'`, [encounterId])).map(r => r.pathway_id));
  const rows = all.filter(p => !running.has(p.id)).map(p => {
    const m = dx.find(d => p.icd10_codes.some(c => String(d.code || '').toUpperCase().startsWith(c)));
    return { ...p, match: m ? { code: m.code, display: m.display, primary: m.rank === 'primary' } : null };
  }).sort((a, b) => (b.match ? (b.match.primary ? 2 : 1) : 0) - (a.match ? (a.match.primary ? 2 : 1) : 0));
  /* v0.83.0: pathway yang cocok dengan diagnosa tetapi belum disahkan (draf/ditinjau) → info, bukan saran aktivasi */
  const pend = dx.length ? await q(`SELECT DISTINCT ON (code) code, name, status, review_state, icd10_codes FROM cws.pathway WHERE status = 'draft' ORDER BY code, version DESC`).catch(() => []) : [];
  const activeCodes = new Set(all.map(p => p.code));
  const pending = pend.filter(p => !activeCodes.has(p.code)).map(p => {
    const m = dx.find(d => (p.icd10_codes || []).some(c => String(d.code || '').toUpperCase().startsWith(c)));
    return m ? { code: p.code, name: p.name, review_state: p.review_state, match: m.code } : null;
  }).filter(Boolean);
  return { diagnoses: dx, rows, pending, can_activate: isDoctor(user) || isAdmin(user) };
}
export async function activate(user, encounterId, b) {
  const { e } = await writable(user, encounterId);
  if (!isDoctor(user) && !isAdmin(user)) throw new WlError('Aktivasi Clinical Pathway dilakukan oleh DPJP/dokter setelah menilai kelayakan.', 403, { code: 'CP-ROLE' });
  const p = await one(`SELECT * FROM cws.pathway WHERE id = $1 AND status = 'active'`, [b.pathway_id]);
  if (!p) throw new WlError('Versi pathway tidak berlaku (belum disahkan atau sudah diarsipkan).', 409);
  if (await one(`SELECT 1 FROM cws.encounter_pathway WHERE encounter_id = $1 AND pathway_id = $2 AND status = 'active'`, [encounterId, p.id])) throw new WlError('Pathway ini sudah berjalan pada episode.', 409);
  const c = await candidates(user, encounterId);
  const match = c.rows.find(r => r.id === p.id)?.match;
  const inc = (p.inclusion || []).map((x, i) => ({ text: x.text, ok: b.inclusion?.[i] === true }));
  const exc = (p.exclusion || []).map((x, i) => ({ text: x.text, present: b.exclusion?.[i] === true }));
  const fail = [...(!match ? ['diagnosis tidak sesuai ICD pemicu'] : []), ...inc.filter(x => !x.ok).map(x => `inklusi belum terpenuhi: ${x.text}`), ...exc.filter(x => x.present).map(x => `eksklusi: ${x.text}`)];
  const override = txt(b.override_reason, 500);
  if (fail.length && !override) throw new WlError('Pasien belum memenuhi kriteria pathway. Periksa kembali atau tuliskan alasan klinis aktivasi dengan pengecualian.', 400, { code: 'CP-ELIG', fail });
  const t = await encTimes(encounterId);
  const now = new Date();
  const anchors = { admission: new Date(t.admitted_at || now), activation: now };
  const id = randomUUID();
  const acts = await q(`SELECT ${ACT_COLS} FROM cws.pathway_activity WHERE pathway_id = $1 ORDER BY seq`, [p.id]);
  const tasks = buildTasks(acts, anchors, p.target_los);
  const qs = [[`INSERT INTO cws.encounter_pathway (id, encounter_id, pathway_id, started_by, anchor_at, eligibility, activation_reason, diagnosis_code) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, encounterId, p.id, user.id, anchors.admission.toISOString(), JSON.stringify({ diagnosis: match, inclusion: inc, exclusion: exc, fail, override: override || null }), txt(b.reason, 500) || null, match?.code || null]]];
  for (const k of tasks) qs.push([`INSERT INTO cws.cp_task (encounter_pathway_id, activity_id, occurrence, earliest_at, planned_at, due_at) VALUES ($1,$2,$3,$4,$5,$6)`,
    [id, k.activity_id, k.occurrence, k.earliest_at?.toISOString() || null, k.planned_at?.toISOString() || null, k.due_at?.toISOString() || null]]);
  if (fail.length) qs.push([`INSERT INTO cws.cp_variance (encounter_pathway_id, category, kind, reason, created_by) VALUES ($1,'klinisi','pengecualian',$2,$3)`, [id, `Aktivasi dengan pengecualian (${fail.join('; ')}): ${override}`, user.id]]);
  qs.push(ev(user.id, encounterId, e.patient_id, 'encounter_pathway', id, 'START', { pathway: `${p.code} v${p.version}`, override: !!fail.length }));
  await tx(qs).catch(err => { if (String(err.message).includes('uq_cws_enc_pathway')) throw new WlError('Pathway ini sudah berjalan pada episode.', 409); throw err; });
  await syncEvidence(id);
  return { id, tasks: tasks.length };
}

/* Instance lama (sebelum v0.59) belum punya jadwal: dibuat sekali dari master versinya, checklist lama dibawa */
async function ensureTasks(ep) {
  if ((await one(`SELECT 1 FROM cws.cp_task WHERE encounter_pathway_id = $1 LIMIT 1`, [ep.id]))) return;
  const t = await encTimes(ep.encounter_id);
  const acts = await q(`SELECT ${ACT_COLS} FROM cws.pathway_activity WHERE pathway_id = $1 ORDER BY seq`, [ep.pathway_id]);
  const tasks = buildTasks(acts, { admission: new Date(t.admitted_at || ep.started_at), activation: new Date(ep.started_at) }, ep.target_los);
  const old = Object.fromEntries((await q(`SELECT * FROM cws.pathway_check WHERE encounter_pathway_id = $1`, [ep.id])).map(c => [c.activity_id, c]));
  await tx([[`UPDATE cws.encounter_pathway SET anchor_at = COALESCE(anchor_at, $2) WHERE id = $1`, [ep.id, new Date(t.admitted_at || ep.started_at).toISOString()]],
    ...tasks.map(k => { const o = k.occurrence === 1 ? old[k.activity_id] : null; return [`INSERT INTO cws.cp_task (encounter_pathway_id, activity_id, occurrence, earliest_at, planned_at, due_at, status, done_at, done_by, note)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`, [ep.id, k.activity_id, k.occurrence, k.earliest_at?.toISOString() || null, k.planned_at?.toISOString() || null, k.due_at?.toISOString() || null,
      o?.done ? 'done' : o?.variance ? 'variance' : 'pending', o ? o.checked_at : null, o?.checked_by || null, o?.variance_reason || null]]; })]);
}

/* ================= Bukti otomatis dari modul RME ================= */
async function evidenceEvents(encId) {
  const G = `(SELECT g.kode FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = %s)`;
  const rows = await q(`
    SELECT 'note' AS k, ${G.replace('%s', 'n.author_id')} AS c, n.signed_at AS at, 'CPPT' AS ref, u.nama AS who, n.id::text AS id, (n.plan_types && ARRAY['promotif','preventif']) AS edu
      FROM cws.clinical_note n LEFT JOIN users u ON u.id = n.author_id WHERE n.encounter_id = $1 AND n.status IN ('signed','amended') AND n.signed_at IS NOT NULL
    UNION ALL SELECT 'assessment', a.form_code, COALESCE(a.finalized_at, a.created_at), 'Pengkajian ' || a.form_code, u.nama, a.id::text, false
      FROM cws.assessment a LEFT JOIN users u ON u.id = a.author_id WHERE a.encounter_id = $1 AND a.status IN ('final','amended')
    UNION ALL SELECT 'vital', NULL, v.measured_at, 'TTV', NULL, v.id::text, false FROM cws.vital_sign v WHERE v.encounter_id = $1
    UNION ALL SELECT 'order', s.code || '|' || s.category, o.ordered_at, o.number || ' ' || i.name, u.nama, o.id::text, false
      FROM cws.service_order o JOIN cws.service_order_item i ON i.order_id = o.id JOIN cws.service s ON s.code = i.service_code LEFT JOIN users u ON u.id = o.requester_id
      WHERE o.encounter_id = $1 AND o.status <> 'cancelled' AND i.status <> 'cancelled'
    UNION ALL SELECT 'result', s.code || '|' || s.category, r.validated_at, 'Hasil ' || i.name, u.nama, r.id::text, false
      FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service s ON s.code = i.service_code JOIN cws.service_order o ON o.id = r.order_id LEFT JOIN users u ON u.id = r.validated_by
      WHERE o.encounter_id = $1 AND r.validated_at IS NOT NULL AND r.status IN ('final','amended')
    UNION ALL SELECT 'rx', x.kind, x.created_at, 'Resep ' || x.number, u.nama, x.id::text, false FROM cws.prescription x LEFT JOIN users u ON u.id = x.prescriber_id WHERE x.encounter_id = $1 AND x.status <> 'cancelled'
    UNION ALL SELECT 'diet', x.form, x.created_at, 'Diet ' || x.number, u.nama, x.id::text, false FROM cws.diet_order x LEFT JOIN users u ON u.id = x.requester_id WHERE x.encounter_id = $1 AND x.status <> 'cancelled'
    UNION ALL SELECT 'blood', x.priority, x.created_at, 'Permintaan darah ' || x.number, u.nama, x.id::text, false FROM cws.blood_request x LEFT JOIN users u ON u.id = x.requester_id WHERE x.encounter_id = $1 AND x.status <> 'cancelled'
    UNION ALL SELECT 'nursing', NULL, x.created_at, 'Asuhan keperawatan', u.nama, x.id::text, false FROM cws.nursing_care x LEFT JOIN users u ON u.id = x.author_id WHERE x.encounter_id = $1
    UNION ALL SELECT 'diagnosis', x.code, x.created_at, 'Diagnosa ' || x.code, NULL, x.id::text, false FROM cws.diagnosis x WHERE x.encounter_id = $1 AND x.status = 'active'
    UNION ALL SELECT 'consent', t.template_code, COALESCE(r.finalized_at, r.updated_at), 'Persetujuan ' || r.consent_number, NULL, r.consent_id::text, false
      FROM dcms.consent_record r JOIN dcms.consent_template_version v ON v.template_version_id = r.template_version_id JOIN dcms.consent_template t ON t.template_id = v.template_id
      WHERE r.encounter_id = $1 AND r.signature_status = 'SIGNED'
    UNION ALL SELECT 'discharge', d.disposition, d.decided_at, 'Status pasien: ' || d.disposition, u.nama, d.encounter_id::text, false FROM cws.discharge d LEFT JOIN users u ON u.id = d.decided_by WHERE d.encounter_id = $1 AND d.revoked_at IS NULL AND d.disposition <> 'mrs'`, [encId]);
  return rows.filter(r => r.at).map(r => ({ ...r, at: new Date(r.at) }));
}
const NOTE_RX = { note_doctor: /^(DOKTER|PPDS)/, note_nurse: /^(PERAWAT|BIDAN|NERS)/, note_gizi: /GIZI|DIETISIEN/, note_farmasi: /APOTEKER|FARMASI|TTK/, note_fisio: /FISIO|REHAB/, note_any: /./ };
function matches(a, e) {
  const code = String(a.evidence_code || '').toUpperCase();
  switch (a.evidence) {
    case 'note_doctor': case 'note_nurse': case 'note_gizi': case 'note_farmasi': case 'note_fisio': case 'note_any': return e.k === 'note' && NOTE_RX[a.evidence].test(e.c || '');
    case 'education': return e.k === 'note' && e.edu;
    case 'assessment': return e.k === 'assessment' && (!code || e.c === code);
    case 'vital': return e.k === 'vital';
    case 'order': case 'result': { if (e.k !== a.evidence) return false; if (!code) return true; const [svc, cat] = String(e.c).split('|'); return svc === code || cat === code || svc.startsWith(code); }
    case 'rx': return e.k === 'rx' && e.c !== 'plan';
    case 'rx_pulang': return e.k === 'rx' && e.c === 'pulang';
    case 'diet': return e.k === 'diet'; case 'blood': return e.k === 'blood'; case 'nursing': return e.k === 'nursing';
    case 'diagnosis': return e.k === 'diagnosis' && (!code || String(e.c).startsWith(code));
    case 'consent': return e.k === 'consent' && (!code || e.c === code);
    case 'discharge': return e.k === 'discharge';
    default: return false;
  }
}
/* Cocokkan tugas menunggu dengan kejadian RME: kemunculan ke-1 boleh memakai bukti sejak awal episode, kemunculan berikutnya harus di dalam jendelanya.
   Satu kejadian hanya dipakai untuk satu kemunculan aktivitas yang sama. */
export async function syncEvidence(epId) {
  const ep = await one(`SELECT ep.id, ep.encounter_id, ep.status FROM cws.encounter_pathway ep WHERE ep.id = $1`, [epId]);
  if (!ep || ep.status !== 'active') return 0;
  const tasks = await q(`SELECT t.id, t.activity_id, t.occurrence, t.earliest_at, t.status, t.evidence_ref, a.evidence, a.evidence_code FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id
    WHERE t.encounter_pathway_id = $1 ORDER BY t.activity_id, t.occurrence`, [epId]);
  const todo = tasks.filter(t => t.status === 'pending' && t.evidence !== 'manual');
  if (!todo.length) return 0;
  const events = (await evidenceEvents(ep.encounter_id)).sort((a, b) => a.at - b.at);
  const used = new Set(tasks.filter(t => t.evidence_ref).map(t => `${t.activity_id}:${t.evidence_ref}`));
  const now = new Date(); const qs = [];
  for (const t of todo) {
    const lower = t.occurrence > 1 && t.earliest_at ? new Date(t.earliest_at) : null;
    const hit = events.find(e => matches(t, e) && (!lower || e.at >= lower) && e.at <= now && !used.has(`${t.activity_id}:${e.k}:${e.id}`));
    if (!hit) continue;
    used.add(`${t.activity_id}:${hit.k}:${hit.id}`);
    qs.push([`UPDATE cws.cp_task SET status = 'done', done_at = $2, auto = true, evidence_kind = $3, evidence_ref = $4, evidence_label = $5, updated_at = now() WHERE id = $1 AND status = 'pending'`,
      [t.id, hit.at.toISOString(), hit.k, `${hit.k}:${hit.id}`, `${hit.ref}${hit.who ? ` · ${hit.who}` : ''}`]]);
  }
  if (qs.length) { qs.push(rollup(epId)); await tx(qs); }
  return qs.length;
}
/* Ringkasan per aktivitas ke pathway_check (dipakai MPP & laporan lama) — tetap satu sumber: cp_task */
const rollup = epId => [`INSERT INTO cws.pathway_check (encounter_pathway_id, activity_id, done, variance, variance_reason, checked_by, checked_at)
  SELECT t.encounter_pathway_id, t.activity_id, bool_and(t.status IN ('done','na','cancelled')) AND bool_or(t.status = 'done'), bool_or(t.status = 'variance'),
    string_agg(t.note, '; ') FILTER (WHERE t.status = 'variance'), max(t.done_by), COALESCE(max(t.done_at), now())
  FROM cws.cp_task t WHERE t.encounter_pathway_id = $1 GROUP BY 1, 2
  ON CONFLICT (encounter_pathway_id, activity_id) DO UPDATE SET done = EXCLUDED.done, variance = EXCLUDED.variance, variance_reason = EXCLUDED.variance_reason,
    checked_by = COALESCE(EXCLUDED.checked_by, cws.pathway_check.checked_by), checked_at = EXCLUDED.checked_at`, [epId]];

/* ================= Data CP satu episode ================= */
function metrics(tasks, now = new Date()) {
  const counted = tasks.filter(t => t.kind !== 'optional' && !['na', 'cancelled'].includes(t.status));
  const assessed = counted.filter(t => t.status !== 'pending' || (t.due_at && new Date(t.due_at) < now));
  const done = counted.filter(t => t.status === 'done');
  const timed = done.filter(t => t.due_at);
  const onTime = timed.filter(t => new Date(t.done_at) <= new Date(t.due_at));
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return { total: counted.length, done: done.length, assessed: assessed.length, overdue: counted.filter(t => t.status === 'pending' && t.due_at && new Date(t.due_at) < now).length,
    due_now: counted.filter(t => t.status === 'pending' && t.earliest_at && new Date(t.earliest_at) <= now && (!t.due_at || new Date(t.due_at) >= now)).length,
    na: tasks.filter(t => t.status === 'na').length, auto: done.filter(t => t.auto).length,
    progress: pct(done.length, counted.length) ?? 0, compliance: pct(done.length, assessed.length), timeliness: pct(onTime.length, timed.length) };
}
export async function encounterCp(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  const eps = await q(`SELECT ep.*, p.code, p.name, p.version, p.target_los, p.setting, p.source_ref, su.nama AS started_by_name
    FROM cws.encounter_pathway ep JOIN cws.pathway p ON p.id = ep.pathway_id LEFT JOIN users su ON su.id = ep.started_by WHERE ep.encounter_id = $1 ORDER BY ep.status = 'active' DESC, ep.started_at DESC`, [encounterId]);
  for (const ep of eps) if (ep.status === 'active') { await ensureTasks(ep); await syncEvidence(ep.id); }
  const t = await encTimes(encounterId);
  const out = [];
  for (const ep of eps) {
    const [tasks, variances] = await Promise.all([
      q(`SELECT t.*, a.activity, a.description, a.profession, a.category, a.kind, a.anchor, a.evidence, a.evidence_code, a.day_no, a.seq, a.repeat_min, du.nama AS done_by_name
        FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id LEFT JOIN users du ON du.id = t.done_by WHERE t.encounter_pathway_id = $1
        ORDER BY t.planned_at NULLS LAST, a.seq, t.occurrence`, [ep.id]),
      q(`SELECT v.*, cu.nama AS created_by_name, ru.nama AS reviewed_by_name, a.activity FROM cws.cp_variance v LEFT JOIN users cu ON cu.id = v.created_by LEFT JOIN users ru ON ru.id = v.reviewed_by
        LEFT JOIN cws.cp_task t ON t.id = v.task_id LEFT JOIN cws.pathway_activity a ON a.id = t.activity_id WHERE v.encounter_pathway_id = $1 ORDER BY v.created_at DESC`, [ep.id])]);
    const anchor = new Date(ep.anchor_at || t.admitted_at || ep.started_at);
    out.push({ ...ep, anchor_at: anchor, tasks: tasks.map(x => ({ ...x, day: x.planned_at ? Math.max(1, Math.floor((new Date(x.planned_at) - anchor) / 864e5) + 1) : null })),
      variances, metrics: metrics(tasks), los_day: Math.max(1, Math.floor((Date.now() - anchor) / 864e5) + 1) });
  }
  return { instances: out, me: { doctor: isDoctor(user) || isAdmin(user), kind: /^(PERAWAT|BIDAN|NERS)/.test(user.group_kode || '') ? 'perawat' : isDoctor(user) ? 'dokter' : /GIZI/.test(user.group_kode || '') ? 'gizi' : /APOTEKER|FARMASI/.test(user.group_kode || '') ? 'farmasi' : /FISIO/.test(user.group_kode || '') ? 'fisio' : null } };
}

/* ================= Aksi pada pathway pasien ================= */
export async function instanceAction(user, epId, b) {
  const ep = await one(`SELECT ep.*, e.patient_id, p.code, p.name, p.target_los FROM cws.encounter_pathway ep JOIN reg.encounter e ON e.encounter_id = ep.encounter_id JOIN cws.pathway p ON p.id = ep.pathway_id WHERE ep.id = $1`, [epId]);
  if (!ep) throw new WlError('Pathway pasien tidak ditemukan.', 404);
  await authorizeEncounter(user, ep.encounter_id);
  const a = String(b.action || '');
  const task = b.task_id ? await one(`SELECT t.*, a.activity, a.kind, a.evidence FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id WHERE t.id = $1 AND t.encounter_pathway_id = $2`, [b.task_id, epId]) : null;
  if (b.task_id && !task) throw new WlError('Aktivitas tidak ditemukan.', 404);
  const qs = []; let action = a;
  const cat = VAR_CAT[b.category] ? b.category : null;
  if (['done', 'na', 'variance', 'reopen'].includes(a) && ep.status !== 'active') throw new WlError('Pathway sudah selesai/dihentikan.', 409);
  if (a === 'done') {
    if (task.status !== 'pending') throw new WlError('Aktivitas sudah dicatat.', 409);
    qs.push([`UPDATE cws.cp_task SET status = 'done', done_at = now(), done_by = $2, auto = false, evidence_kind = 'manual', evidence_label = 'Dikonfirmasi petugas', note = $3, updated_at = now() WHERE id = $1`, [task.id, user.id, txt(b.note, 500) || null]]);
    if (task.due_at && new Date(task.due_at) < new Date() && txt(b.late_reason)) qs.push([`INSERT INTO cws.cp_variance (encounter_pathway_id, task_id, category, kind, reason, created_by) VALUES ($1,$2,$3,'terlambat',$4,$5)`, [epId, task.id, cat || 'klinisi', txt(b.late_reason, 500), user.id]]);
  } else if (a === 'na') {
    if (task.status !== 'pending') throw new WlError('Aktivitas sudah dicatat.', 409);
    if (!txt(b.reason)) throw new WlError('Tuliskan alasan klinis aktivitas tidak berlaku.', 400, { field: 'reason' });
    if (task.kind === 'required' && !isDoctor(user) && !isAdmin(user)) throw new WlError('Aktivitas wajib hanya dapat dinyatakan tidak berlaku oleh DPJP/dokter.', 403);
    qs.push([`UPDATE cws.cp_task SET status = 'na', done_at = now(), done_by = $2, note = $3, updated_at = now() WHERE id = $1`, [task.id, user.id, txt(b.reason, 500)]]);
  } else if (a === 'variance') {
    if (!cat) throw new WlError('Pilih kategori variance.', 400, { field: 'category' });
    const kind = VAR_KIND[b.kind] ? b.kind : task ? 'tidak_dilakukan' : 'tambahan';
    if (!txt(b.reason)) throw new WlError('Tuliskan penyebab variance.', 400, { field: 'reason' });
    const vid = randomUUID();
    qs.push([`INSERT INTO cws.cp_variance (id, encounter_pathway_id, task_id, category, kind, reason, action, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [vid, epId, task?.id || null, cat, kind, txt(b.reason, 1000), txt(b.followup, 1000) || null, user.id]]);
    if (task && task.status === 'pending' && kind === 'tidak_dilakukan') qs.push([`UPDATE cws.cp_task SET status = 'variance', done_at = now(), done_by = $2, note = $3, updated_at = now() WHERE id = $1`, [task.id, user.id, txt(b.reason, 500)]]);
    if (ep.started_by && ep.started_by !== user.id) qs.push(notify(ep.started_by, 'warning', `Variance Clinical Pathway ${ep.code}`, `${VAR_KIND[kind]}${task ? ` — ${task.activity}` : ''}: ${txt(b.reason, 150)}`));
  } else if (a === 'reopen') {
    if (!['done', 'na', 'variance'].includes(task.status)) throw new WlError('Aktivitas masih menunggu.', 409);
    if (task.auto) throw new WlError('Aktivitas ini terverifikasi otomatis dari data RME — koreksi pada sumber datanya.', 409);
    if (task.done_by !== user.id && !isDoctor(user) && !isAdmin(user)) throw new WlError('Hanya pencatat atau DPJP yang dapat membuka kembali.', 403);
    qs.push([`UPDATE cws.cp_task SET status = 'pending', done_at = NULL, done_by = NULL, note = NULL, evidence_kind = NULL, evidence_label = NULL, updated_at = now() WHERE id = $1`, [task.id]]);
  } else if (a === 'review') {
    if (!isDoctor(user) && !isAdmin(user)) throw new WlError('Review variance oleh DPJP/Komite.', 403);
    qs.push([`UPDATE cws.cp_variance SET status = 'reviewed', reviewed_by = $3, reviewed_at = now(), review_note = $4 WHERE id = $1 AND encounter_pathway_id = $2`, [b.variance_id, epId, user.id, txt(b.note, 500) || null]]);
  } else if (a === 'complete' || a === 'stop') {
    if (ep.status !== 'active') throw new WlError('Pathway sudah tidak aktif.', 409);
    if (!isDoctor(user) && !isAdmin(user)) throw new WlError('Penyelesaian / keluar pathway diputuskan DPJP.', 403);
    await syncEvidence(epId);
    if (a === 'complete') {
      const over = await one(`SELECT count(*)::int AS n FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id WHERE t.encounter_pathway_id = $1 AND t.status = 'pending' AND a.kind = 'required' AND t.due_at < now()`, [epId]);
      if (over.n && !b.force) throw new WlError(`${over.n} aktivitas wajib terlewat belum didokumentasikan. Catat sebagai selesai, tidak berlaku, atau variance terlebih dahulu.`, 409, { code: 'CP-OPEN', n: over.n });
    } else {
      if (!cat || !txt(b.reason)) throw new WlError('Pilih kategori & tuliskan alasan keluar dari pathway.', 400, { field: 'reason' });
      qs.push([`INSERT INTO cws.cp_variance (encounter_pathway_id, category, kind, reason, created_by) VALUES ($1,$2,'keluar_pathway',$3,$4)`, [epId, cat, txt(b.reason, 1000), user.id]]);
    }
    qs.push([`UPDATE cws.cp_task SET status = 'cancelled', updated_at = now() WHERE encounter_pathway_id = $1 AND status = 'pending'`, [epId]],
      [`UPDATE cws.encounter_pathway SET status = $2, ended_at = now(), stop_reason = $3 WHERE id = $1`, [epId, a === 'complete' ? 'completed' : 'stopped', txt(b.reason, 500) || null]]);
    action = a.toUpperCase();
  } else throw new WlError('Aksi tidak dikenal.');
  qs.push(rollup(epId), ev(user.id, ep.encounter_id, ep.patient_id, task ? 'cp_task' : 'encounter_pathway', task?.id || epId, `CP_${action.toUpperCase()}`, task ? { activity: task.activity } : null));
  await tx(qs);
  return { ok: true };
}

/* ================= Dashboard indikator mutu ================= */
export async function dashboard({ from = '', to = '', pathway = '' } = {}) {
  const d1 = /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
  const d2 = /^\d{4}-\d{2}-\d{2}$/.test(to) ? to : new Date().toISOString().slice(0, 10);
  const code = txt(pathway, 30);
  const P = [d1, d2, code];
  const W = `ep.started_at >= $1::date AND ep.started_at < $2::date + 1 AND ($3 = '' OR p.code = $3)`;
  const [per, vcat, late, active] = await Promise.all([
    q(`SELECT p.code, p.name, max(p.target_los) AS target_los, count(DISTINCT ep.id)::int AS instances,
        count(DISTINCT ep.id) FILTER (WHERE ep.status = 'active')::int AS active, count(DISTINCT ep.id) FILTER (WHERE ep.status = 'completed')::int AS completed,
        count(DISTINCT ep.id) FILTER (WHERE ep.status = 'stopped')::int AS stopped,
        count(t.id) FILTER (WHERE a.kind <> 'optional' AND t.status NOT IN ('na','cancelled') AND (t.status <> 'pending' OR t.due_at < now()))::int AS assessed,
        count(t.id) FILTER (WHERE a.kind <> 'optional' AND t.status = 'done')::int AS done,
        count(t.id) FILTER (WHERE t.status = 'done' AND t.due_at IS NOT NULL)::int AS timed,
        count(t.id) FILTER (WHERE t.status = 'done' AND t.done_at <= t.due_at)::int AS on_time,
        count(t.id) FILTER (WHERE t.status = 'done' AND t.auto)::int AS auto,
        count(t.id) FILTER (WHERE t.status = 'na')::int AS na,
        (SELECT count(*)::int FROM cws.cp_variance v JOIN cws.encounter_pathway e2 ON e2.id = v.encounter_pathway_id JOIN cws.pathway p2 ON p2.id = e2.pathway_id
          WHERE p2.code = p.code AND e2.started_at >= $1::date AND e2.started_at < $2::date + 1) AS variances,
        round(avg(EXTRACT(epoch FROM (COALESCE(ep.ended_at, now()) - ep.anchor_at)) / 86400) FILTER (WHERE ep.status <> 'active')::numeric, 1) AS avg_los
      FROM cws.encounter_pathway ep JOIN cws.pathway p ON p.id = ep.pathway_id LEFT JOIN cws.cp_task t ON t.encounter_pathway_id = ep.id LEFT JOIN cws.pathway_activity a ON a.id = t.activity_id
      WHERE ${W} GROUP BY p.code, p.name ORDER BY instances DESC`, P),
    q(`SELECT v.category, v.kind, count(*)::int AS n FROM cws.cp_variance v JOIN cws.encounter_pathway ep ON ep.id = v.encounter_pathway_id JOIN cws.pathway p ON p.id = ep.pathway_id WHERE ${W} GROUP BY 1, 2 ORDER BY n DESC`, P),
    q(`SELECT a.activity, p.code, a.profession, count(*)::int AS n FROM cws.cp_task t JOIN cws.pathway_activity a ON a.id = t.activity_id JOIN cws.encounter_pathway ep ON ep.id = t.encounter_pathway_id JOIN cws.pathway p ON p.id = ep.pathway_id
      WHERE ${W} AND ((t.status = 'done' AND t.done_at > t.due_at) OR (t.status = 'pending' AND t.due_at < now()) OR t.status = 'variance') GROUP BY 1, 2, 3 ORDER BY n DESC LIMIT 8`, P),
    q(`SELECT ep.id, ep.encounter_id, ep.anchor_at, ep.started_at, p.code, p.name, p.target_los, pt.full_name, pt.mrn, e.encounter_number,
        count(t.id) FILTER (WHERE a.kind <> 'optional' AND t.status NOT IN ('na','cancelled'))::int AS total, count(t.id) FILTER (WHERE a.kind <> 'optional' AND t.status = 'done')::int AS done,
        count(t.id) FILTER (WHERE a.kind <> 'optional' AND t.status = 'pending' AND t.due_at < now())::int AS overdue
      FROM cws.encounter_pathway ep JOIN cws.pathway p ON p.id = ep.pathway_id JOIN reg.encounter e ON e.encounter_id = ep.encounter_id JOIN reg.patient pt ON pt.patient_id = e.patient_id
      LEFT JOIN cws.cp_task t ON t.encounter_pathway_id = ep.id LEFT JOIN cws.pathway_activity a ON a.id = t.activity_id
      WHERE ep.status = 'active' AND ($1 = '' OR p.code = $1) GROUP BY ep.id, p.code, p.name, p.target_los, pt.full_name, pt.mrn, e.encounter_number ORDER BY overdue DESC, ep.started_at LIMIT 100`, [code])]);
  const sum = per.reduce((s, r) => { for (const k of ['instances', 'active', 'completed', 'stopped', 'assessed', 'done', 'timed', 'on_time', 'auto', 'na', 'variances']) s[k] = (s[k] || 0) + (r[k] || 0); return s; }, {});
  const pct = (a, b) => (b ? Math.round((a / b) * 100) : null);
  return { from: d1, to: d2, pathway: code, summary: { ...sum, compliance: pct(sum.done, sum.assessed), timeliness: pct(sum.on_time, sum.timed), variance_rate: pct(sum.variances, sum.assessed), auto_rate: pct(sum.auto, sum.done) },
    pathways: per.map(r => ({ ...r, compliance: pct(r.done, r.assessed), timeliness: pct(r.on_time, r.timed) })), variance: vcat, late, active,
    codes: await q(`SELECT DISTINCT code, name FROM cws.pathway ORDER BY code`) };
}
export { WlError, validateTemplate };
