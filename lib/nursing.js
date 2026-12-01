import 'server-only';
import { q, one, tx } from './db';

/* ===== Nursing Care Management — Terminology Repository & Clinical Mapping Engine =====
   Blueprint NCM v1.0. Prinsip: clinical authority, source traceability, version immutability,
   many-to-many mapping, human-in-the-loop, pemisahan author–reviewer–approver. */

export class NcError extends Error { constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; } }

export const MENU = {
  terms: 'master.nursing.terms', mapping: 'master.nursing.mapping', review: 'master.nursing.review',
  approve: 'master.nursing.review.approve', publish: 'master.nursing.review.publish', audit: 'master.nursing.audit', cts: 'master.nursing.cts',
};
export const STATUS_LABEL = { draft: 'Draft', review: 'Review klinis', approved: 'Disetujui', published: 'Terbit', deprecated: 'Tidak berlaku' };

const SDKI_COMPONENTS = {
  etiologies: { table: 'nursing_sdki_etiology', cols: ['etiology_group', 'description'] },
  symptoms: { table: 'nursing_sdki_symptom', cols: ['level', 'data_type', 'description'] },
  risk_factors: { table: 'nursing_sdki_risk_factor', cols: ['description'] },
  conditions: { table: 'nursing_sdki_clinical_condition', cols: ['description'] },
};
export const KINDS = {
  SDKI: { table: 'nursing_sdki', fk: 'sdki_id', fields: ['diagnosis_type', 'category_id', 'subcategory_id'], components: SDKI_COMPONENTS },
  SLKI: { table: 'nursing_slki', fk: 'slki_id', fields: ['expectation'], components: {} },
  SIKI: { table: 'nursing_siki', fk: 'siki_id', fields: [], components: { activities: { table: 'nursing_siki_activity', cols: ['activity_type', 'description', 'implementation_text'] } } },
};
export const kindOf = k => { const K = String(k || '').toUpperCase(); if (!KINDS[K]) throw new NcError('Jenis terminologi tidak dikenal.'); return K; };

const ENUMS = {
  diagnosis_type: ['aktual', 'risiko', 'promosi'], expectation: ['meningkat', 'menurun', 'membaik'],
  level: ['mayor', 'minor'], data_type: ['subjektif', 'objektif'], activity_type: ['observasi', 'terapeutik', 'edukasi', 'kolaborasi'],
};

export async function audit(actorId, action, entityType, entityId, { from = null, to = null, reason = null, detail = null } = {}) {
  await q(`INSERT INTO nursing_master_audit (actor_id, action, entity_type, entity_id, from_status, to_status, reason, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [actorId, action, entityType, entityId, from, to, reason, detail ? JSON.stringify(detail) : null]);
}
const auditQ = (actorId, action, entityType, entityId, o = {}) => [`INSERT INTO nursing_master_audit (actor_id, action, entity_type, entity_id, from_status, to_status, reason, detail)
  VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [actorId, action, entityType, entityId, o.from || null, o.to || null, o.reason || null, o.detail ? JSON.stringify(o.detail) : null]];

const ids = async (table, n) => (n ? (await q(`SELECT nextval(pg_get_serial_sequence('${table}', 'id'))::bigint AS id FROM generate_series(1, $1)`, [n])).map(r => Number(r.id)) : []);
const txt = (v, max = 4000) => String(v ?? '').trim().slice(0, max);

/* ---------- daftar & pencarian (AC-01, AC-14) ---------- */
export async function listTerms(kind, f = {}, { onlyPublished = false } = {}) {
  const K = KINDS[kind];
  const qs = txt(f.q, 200).toLowerCase();
  const size = Math.min(Math.max(Number(f.size) || 25, 5), 100);
  const page = Math.max(Number(f.page) || 1, 1);
  const where = []; const p = [];
  const add = (sql, v) => { p.push(v); where.push(sql.replace('$?', `$${p.length}`)); };
  if (onlyPublished) where.push(`t.status = 'published'`);
  else if (f.status) add('t.status = $?', f.status);
  if (f.version_id) add('t.version_id = $?', Number(f.version_id));
  if (kind === 'SDKI' && f.type) add('t.diagnosis_type = $?', f.type);
  if (kind === 'SDKI' && f.category_id) add('t.category_id = $?', Number(f.category_id));
  if (kind === 'SDKI' && f.subcategory_id) add('t.subcategory_id = $?', Number(f.subcategory_id));
  if (kind === 'SLKI' && f.expectation) add('t.expectation = $?', f.expectation);
  if (qs) {
    p.push(qs, `%${qs}%`);
    const a = p.length - 1; const b = p.length;
    where.push(`(lower(t.code) = $${a} OR lower(t.code || ' ' || t.name) LIKE $${b} OR EXISTS (SELECT 1 FROM nursing_terminology_alias al WHERE al.terminology_type = '${kind}' AND al.terminology_id = t.id AND lower(al.alias) LIKE $${b}))`);
  }
  // "head": revisi terbaru per kode (pembaca: revisi terbit)
  const base = `SELECT DISTINCT ON (t.version_id, t.code) t.* FROM ${K.table} t ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY t.version_id, t.code, t.revision_no DESC`;
  const extra = kind === 'SDKI'
    ? `, c.name AS category_name, sc.name AS subcategory_name,
       (SELECT COUNT(*)::int FROM nursing_sdki_etiology x WHERE x.sdki_id = h.id) AS n_etiology,
       (SELECT COUNT(*)::int FROM nursing_sdki_symptom x WHERE x.sdki_id = h.id) AS n_symptom,
       (SELECT COUNT(*)::int FROM nursing_sdki_risk_factor x WHERE x.sdki_id = h.id) AS n_risk,
       (SELECT COUNT(*)::int FROM nursing_mapping m WHERE m.sdki_version_id = h.version_id AND m.sdki_code = h.code AND m.target_kind = 'SLKI' AND m.status <> 'deprecated') AS n_map_slki,
       (SELECT COUNT(*)::int FROM nursing_mapping m WHERE m.sdki_version_id = h.version_id AND m.sdki_code = h.code AND m.target_kind = 'SIKI' AND m.status <> 'deprecated') AS n_map_siki`
    : kind === 'SLKI'
      ? `, (SELECT COUNT(*)::int FROM nursing_slki_indicator x WHERE x.slki_id = h.id) AS n_indicator,
         (SELECT COUNT(*)::int FROM nursing_mapping m WHERE m.target_kind = 'SLKI' AND m.target_version_id = h.version_id AND m.target_code = h.code AND m.status <> 'deprecated') AS n_map`
      : `, (SELECT COUNT(*)::int FROM nursing_siki_activity x WHERE x.siki_id = h.id) AS n_activity,
         (SELECT COUNT(*)::int FROM nursing_mapping m WHERE m.target_kind = 'SIKI' AND m.target_version_id = h.version_id AND m.target_code = h.code AND m.status <> 'deprecated') AS n_map`;
  const joins = kind === 'SDKI' ? 'LEFT JOIN nursing_category c ON c.id = h.category_id LEFT JOIN nursing_subcategory sc ON sc.id = h.subcategory_id' : '';
  const sql = `WITH h AS (${base}) SELECT h.*, v.label AS version_label,
      EXISTS (SELECT 1 FROM ${K.table} x WHERE x.version_id = h.version_id AND x.code = h.code AND x.status = 'published' AND x.id <> h.id) AS has_published_other ${extra}
    FROM h JOIN nursing_standard_version v ON v.id = h.version_id ${joins}
    ORDER BY ${qs ? `(lower(h.code) = $${p.indexOf(qs) + 1}) DESC, ` : ''}h.code`;
  const all = await q(sql, p);
  return { total: all.length, page, size, rows: all.slice((page - 1) * size, page * size) };
}

/* ---------- detail ---------- */
async function components(kind, id) {
  const out = {};
  for (const [key, c] of Object.entries(KINDS[kind].components)) {
    out[key] = await q(`SELECT id, ${c.cols.join(', ')}, sequence_no FROM ${c.table} WHERE ${KINDS[kind].fk} = $1 ORDER BY sequence_no, id`, [id]);
  }
  if (kind === 'SLKI') {
    const ind = await q('SELECT id, name, measurement_type, unit, sequence_no FROM nursing_slki_indicator WHERE slki_id = $1 ORDER BY sequence_no, id', [id]);
    const sc = ind.length ? await q('SELECT indicator_id, score, description FROM nursing_slki_scale WHERE indicator_id = ANY($1::bigint[]) ORDER BY score', [ind.map(i => i.id)]) : [];
    out.indicators = ind.map(i => ({ ...i, scales: sc.filter(s => Number(s.indicator_id) === Number(i.id)).map(s => ({ score: s.score, description: s.description })) }));
  }
  return out;
}

export async function getTerm(kind, id) {
  const K = KINDS[kind];
  const t = await one(`SELECT t.*, v.label AS version_label, v.status AS version_status, s.title AS source_title, s.edition AS source_edition,
      cu.nama AS created_by_nama, uu.nama AS updated_by_nama, ru.nama AS reviewed_by_nama, au.nama AS approved_by_nama, pu.nama AS published_by_nama
      ${kind === 'SDKI' ? ', c.name AS category_name, sc.name AS subcategory_name' : ''}
    FROM ${K.table} t JOIN nursing_standard_version v ON v.id = t.version_id LEFT JOIN nursing_reference_source s ON s.id = t.source_id
    LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users uu ON uu.id = t.updated_by LEFT JOIN users ru ON ru.id = t.reviewed_by
    LEFT JOIN users au ON au.id = t.approved_by LEFT JOIN users pu ON pu.id = t.published_by
    ${kind === 'SDKI' ? 'LEFT JOIN nursing_category c ON c.id = t.category_id LEFT JOIN nursing_subcategory sc ON sc.id = t.subcategory_id' : ''}
    WHERE t.id = $1`, [id]);
  if (!t) return null;
  const [comp, aliases, revisions, events] = await Promise.all([
    components(kind, id),
    q(`SELECT alias FROM nursing_terminology_alias WHERE terminology_type = $1 AND terminology_id = $2 ORDER BY alias`, [kind, id]),
    q(`SELECT id, revision_no, status, updated_at, published_at FROM ${K.table} WHERE version_id = $1 AND code = $2 ORDER BY revision_no DESC`, [t.version_id, t.code]),
    q(`SELECT a.*, u.nama AS actor_nama FROM nursing_master_audit a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.entity_type = $1 AND a.entity_id IN (SELECT id FROM ${K.table} WHERE version_id = $2 AND code = $3) ORDER BY a.created_at DESC LIMIT 60`, [kind, t.version_id, t.code]),
  ]);
  const mappings = kind === 'SDKI'
    ? await mappingsForSdki(t.version_id, t.code)
    : await q(`SELECT DISTINCT ON (m.sdki_version_id, m.sdki_code) m.id, m.status, m.sdki_code, m.priority,
        (SELECT name FROM nursing_sdki d WHERE d.version_id = m.sdki_version_id AND d.code = m.sdki_code ORDER BY (d.status = 'published') DESC, d.revision_no DESC LIMIT 1) AS sdki_name
        FROM nursing_mapping m WHERE m.target_kind = $1 AND m.target_version_id = $2 AND m.target_code = $3 AND m.status <> 'deprecated'
        ORDER BY m.sdki_version_id, m.sdki_code, m.revision_no DESC`, [kind, t.version_id, t.code]);
  let previous = null;
  if (t.supersedes_id) {
    const pr = await one(`SELECT * FROM ${K.table} WHERE id = $1`, [t.supersedes_id]);
    if (pr) previous = { ...pr, ...(await components(kind, pr.id)), aliases: (await q(`SELECT alias FROM nursing_terminology_alias WHERE terminology_type = $1 AND terminology_id = $2 ORDER BY alias`, [kind, pr.id])).map(a => a.alias) };
  }
  return { kind, ...t, ...comp, aliases: aliases.map(a => a.alias), revisions, events, mappings, previous };
}

/* ---------- validasi & simpan draft ---------- */
function clean(kind, b) {
  const d = { code: txt(b.code, 20).toUpperCase(), name: txt(b.name, 300), definition: txt(b.definition), notes: txt(b.notes, 2000),
    source_id: b.source_id ? Number(b.source_id) : null, effective_date: b.effective_date || null };
  const e = {};
  if (!/^[A-Z0-9][A-Z0-9.\-_/]{0,19}$/.test(d.code)) e.code = 'Kode wajib diisi (huruf/angka, titik, tanda hubung).';
  if (d.name.length < 3) e.name = 'Nama wajib diisi.';
  if (kind === 'SDKI') {
    d.diagnosis_type = b.diagnosis_type; d.category_id = b.category_id ? Number(b.category_id) : null; d.subcategory_id = b.subcategory_id ? Number(b.subcategory_id) : null;
    if (!ENUMS.diagnosis_type.includes(d.diagnosis_type)) e.diagnosis_type = 'Pilih jenis diagnosis.';
  }
  if (kind === 'SLKI') { d.expectation = b.expectation; if (!ENUMS.expectation.includes(d.expectation)) e.expectation = 'Pilih ekspektasi.'; }
  // komponen
  const comp = {};
  for (const [key, c] of Object.entries(KINDS[kind].components)) {
    comp[key] = (Array.isArray(b[key]) ? b[key] : []).map(r => Object.fromEntries(c.cols.map(col => [col, txt(r[col], 2000)]))).filter(r => r.description);
    for (const r of comp[key]) for (const col of c.cols) if (ENUMS[col] && !ENUMS[col].includes(r[col])) e[key] = `Nilai "${col}" tidak valid pada ${key}.`;
  }
  if (kind === 'SLKI') {
    comp.indicators = (Array.isArray(b.indicators) ? b.indicators : []).map(i => ({ name: txt(i.name, 500), measurement_type: txt(i.measurement_type, 100), unit: txt(i.unit, 50),
      scales: (Array.isArray(i.scales) ? i.scales : []).map(s => ({ score: Number(s.score), description: txt(s.description, 500) })).filter(s => s.description && s.score >= 1 && s.score <= 10) })).filter(i => i.name);
    for (const i of comp.indicators) if (new Set(i.scales.map(s => s.score)).size !== i.scales.length) e.indicators = `Skor skala ganda pada indikator "${i.name}".`;
  }
  const aliases = [...new Set((Array.isArray(b.aliases) ? b.aliases : String(b.aliases || '').split(/[,\n]/)).map(a => txt(a, 200)).filter(Boolean))];
  return { d, comp, aliases, e };
}

async function componentQueries(kind, id, comp) {
  const qs = [];
  for (const [key, c] of Object.entries(KINDS[kind].components)) {
    qs.push([`DELETE FROM ${c.table} WHERE ${KINDS[kind].fk} = $1`, [id]]);
    comp[key]?.forEach((r, i) => qs.push([`INSERT INTO ${c.table} (${KINDS[kind].fk}, ${c.cols.join(', ')}, sequence_no) VALUES ($1, ${c.cols.map((_, j) => `$${j + 2}`).join(', ')}, $${c.cols.length + 2})`,
      [id, ...c.cols.map(col => r[col]), i + 1]]));
  }
  if (kind === 'SLKI') {
    qs.push(['DELETE FROM nursing_slki_indicator WHERE slki_id = $1', [id]]);
    const iids = await ids('nursing_slki_indicator', comp.indicators.length);
    comp.indicators.forEach((ind, i) => {
      qs.push(['INSERT INTO nursing_slki_indicator (id, slki_id, name, measurement_type, unit, sequence_no) VALUES ($1,$2,$3,$4,$5,$6)', [iids[i], id, ind.name, ind.measurement_type, ind.unit, i + 1]]);
      for (const s of ind.scales) qs.push(['INSERT INTO nursing_slki_scale (indicator_id, score, description) VALUES ($1,$2,$3)', [iids[i], s.score, s.description]]);
    });
  }
  return qs;
}
const aliasQueries = (kind, id, aliases) => [[`DELETE FROM nursing_terminology_alias WHERE terminology_type = $1 AND terminology_id = $2`, [kind, id]],
  ...aliases.map(a => [`INSERT INTO nursing_terminology_alias (terminology_type, terminology_id, alias) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [kind, id, a]])];

async function checkVersion(kind, versionId) {
  const v = await one('SELECT * FROM nursing_standard_version WHERE id = $1', [versionId]);
  if (!v || v.terminology !== kind) throw new NcError(`Pilih versi standar ${kind}.`, 400, { field: 'version_id' });
  if (v.status === 'retired') throw new NcError('Versi standar sudah tidak berlaku; entri baru tidak dapat ditambahkan.');
  return v;
}
async function checkClassification(d) {
  if (d.subcategory_id) {
    const s = await one('SELECT category_id FROM nursing_subcategory WHERE id = $1', [d.subcategory_id]);
    if (!s) throw new NcError('Subkategori tidak ditemukan.');
    if (d.category_id && Number(s.category_id) !== Number(d.category_id)) throw new NcError('Subkategori tidak berada di bawah kategori yang dipilih.', 400, { field: 'subcategory_id' });
    d.category_id = Number(s.category_id);
  }
}

export async function createTerm(kind, b, user) {
  const K = KINDS[kind];
  const { d, comp, aliases, e } = clean(kind, b);
  if (Object.keys(e).length) throw new NcError(Object.values(e)[0], 400, { fields: e });
  const v = await checkVersion(kind, Number(b.version_id));
  if (kind === 'SDKI') await checkClassification(d);
  if (await one(`SELECT 1 FROM ${K.table} WHERE version_id = $1 AND code = $2`, [v.id, d.code])) throw new NcError(`Kode ${d.code} sudah ada pada ${v.label}. Buka entri tersebut atau buat revisi.`, 409, { field: 'code' });
  const [id] = await ids(K.table, 1);
  const cols = ['id', 'version_id', 'code', 'name', 'definition', 'notes', 'source_id', 'effective_date', ...K.fields, 'created_by', 'updated_by'];
  const vals = [id, v.id, d.code, d.name, d.definition, d.notes, d.source_id, d.effective_date, ...K.fields.map(f => d[f]), user.id, user.id];
  await tx([[`INSERT INTO ${K.table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals],
    ...(await componentQueries(kind, id, comp)), ...aliasQueries(kind, id, aliases), auditQ(user.id, 'CREATE', kind, id, { to: 'draft', detail: { code: d.code, version: v.label } })]);
  return id;
}

export async function updateTerm(kind, id, b, user) {
  const K = KINDS[kind];
  const t = await one(`SELECT * FROM ${K.table} WHERE id = $1`, [id]);
  if (!t) throw new NcError('Entri tidak ditemukan.', 404);
  if (t.status !== 'draft') throw new NcError(`Entri berstatus ${STATUS_LABEL[t.status]} tidak dapat diubah. ${t.status === 'published' ? 'Buat revisi untuk mengubah.' : 'Kembalikan ke draft melalui reviewer.'}`, 409);
  const { d, comp, aliases, e } = clean(kind, { ...b, code: t.revision_no > 1 ? t.code : b.code });
  if (Object.keys(e).length) throw new NcError(Object.values(e)[0], 400, { fields: e });
  if (kind === 'SDKI') await checkClassification(d);
  if (d.code !== t.code && await one(`SELECT 1 FROM ${K.table} WHERE version_id = $1 AND code = $2`, [t.version_id, d.code])) throw new NcError(`Kode ${d.code} sudah dipakai.`, 409, { field: 'code' });
  const sets = ['code', 'name', 'definition', 'notes', 'source_id', 'effective_date', ...K.fields];
  await tx([[`UPDATE ${K.table} SET ${sets.map((c, i) => `${c} = $${i + 2}`).join(', ')}, updated_by = $${sets.length + 2}, updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id, ...sets.map(c => d[c]), user.id]], ...(await componentQueries(kind, id, comp)), ...aliasQueries(kind, id, aliases),
    auditQ(user.id, 'UPDATE', kind, id, { from: 'draft', to: 'draft', detail: { code: d.code } })]);
}

/* ---------- workflow (terms & mapping) ---------- */
// Kelengkapan sebelum diajukan review (AC-02, AC-03, AC-04, AC-09)
async function completeness(entity, t) {
  const miss = [];
  if (entity === 'TEMPLATE') {
    const it = await q('SELECT item_kind, indicators, activities FROM nursing_care_template_item WHERE template_id = $1', [t.id]);
    if (!it.some(i => i.item_kind === 'SLKI')) miss.push('minimal satu luaran (SLKI)');
    if (!it.some(i => i.item_kind === 'SIKI')) miss.push('minimal satu intervensi (SIKI)');
    if (it.some(i => i.item_kind === 'SLKI' && !(i.indicators || []).length)) miss.push('indikator pada setiap luaran');
    if (it.some(i => i.item_kind === 'SIKI' && !(i.activities || []).length)) miss.push('aktivitas pada setiap intervensi');
    return miss;
  }
  if (entity === 'MAPPING') {
    if (!t.clinical_rationale?.trim()) miss.push('alasan klinis');
    if (!t.source_id && !t.reference_note?.trim()) miss.push('sumber/referensi');
    return miss;
  }
  if (!t.definition?.trim()) miss.push('definisi');
  if (!t.source_id) miss.push('sumber referensi');
  const c = await components(entity, t.id);
  if (entity === 'SDKI') {
    if (t.diagnosis_type === 'aktual') { if (!c.etiologies.length) miss.push('penyebab'); if (!c.symptoms.some(s => s.level === 'mayor')) miss.push('gejala & tanda mayor'); }
    if (t.diagnosis_type === 'risiko' && !c.risk_factors.length) miss.push('faktor risiko');
    if (t.diagnosis_type === 'promosi' && !c.symptoms.some(s => s.level === 'mayor')) miss.push('gejala & tanda mayor');
  }
  if (entity === 'SLKI') { if (!c.indicators.length) miss.push('indikator'); else if (c.indicators.some(i => i.scales.length < 2)) miss.push('deskripsi skala pada setiap indikator'); }
  if (entity === 'SIKI' && !c.activities.length) miss.push('aktivitas');
  return miss;
}

const TABLE = { ...Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.table])), MAPPING: 'nursing_mapping', TEMPLATE: 'nursing_care_template' };

/* can(menu, 'write') dari akses user. Hasil: { ok, id? } */
export async function transition(entity, id, action, note, user, can) {
  const table = TABLE[entity];
  const t = await one(`SELECT * FROM ${table} WHERE id = $1`, [id]);
  if (!t) throw new NcError('Entri tidak ditemukan.', 404);
  const authorMenu = entity === 'MAPPING' ? MENU.mapping : entity === 'TEMPLATE' ? MENU.cts : MENU.terms;
  const need = (menu, label) => { if (!can(menu, 'write')) throw new NcError(`Aksi ini memerlukan hak ${label}.`, 403); };
  const from = t.status;
  const isAuthor = [t.created_by, t.updated_by].map(Number).includes(Number(user.id));
  const reason = txt(note, 2000);
  const st = (allowed, msg) => { if (!allowed.includes(from)) throw new NcError(msg || `Aksi tidak dapat dilakukan pada status ${STATUS_LABEL[from]}.`, 409); };
  const upd = (sql, params) => [`UPDATE ${table} SET ${sql}, updated_at = now() WHERE id = $1 AND status = '${from}'`, [id, ...params]];
  const qs = [];
  let to = from;
  switch (action) {
    case 'submit': {
      need(authorMenu, 'penyusun'); st(['draft']);
      const miss = await completeness(entity, t);
      if (miss.length) throw new NcError(`Belum lengkap untuk diajukan: ${miss.join(', ')}.`, 400, { missing: miss });
      if (entity === 'MAPPING') {
        // AC-10: hanya terminologi yang ada (draft pun boleh di-review), tetapi publish menunggu keduanya terbit
      }
      to = 'review'; qs.push(upd(`status = 'review', reviewed_by = NULL, reviewed_at = NULL, review_note = NULL`, [])); break;
    }
    case 'endorse': {
      need(MENU.review, 'reviewer'); st(['review']);
      if (isAuthor) throw new NcError('Reviewer tidak boleh menilai entri yang ia susun sendiri.', 403);
      qs.push(upd(`reviewed_by = $2, reviewed_at = now(), review_note = $3`, [user.id, reason])); break;
    }
    case 'return': {
      need(MENU.review, 'reviewer'); st(['review', 'approved']);
      if (reason.length < 5) throw new NcError('Tuliskan catatan revisi untuk penyusun.');
      to = 'draft'; qs.push(upd(`status = 'draft', approved_by = NULL, approved_at = NULL, review_note = $2`, [reason])); break;
    }
    case 'approve': {
      need(MENU.approve, 'approver (Komite Keperawatan)'); st(['review']);
      if (isAuthor) throw new NcError('Satu akun tidak boleh menyusun sekaligus menyetujui konten yang sama.', 403);
      to = 'approved'; qs.push(upd(`status = 'approved', approved_by = $2, approved_at = now()`, [user.id])); break;
    }
    case 'publish': {
      need(MENU.publish, 'penerbit'); st(['approved']);
      if (entity === 'TEMPLATE') {
        // Blueprint 7.x: template produksi hanya memakai diagnosis & mapping yang sudah terbit
        const bad = await q(`SELECT i.item_kind, i.target_code FROM nursing_care_template_item i WHERE i.template_id = $1 AND NOT EXISTS (SELECT 1 FROM nursing_mapping m
          WHERE m.sdki_version_id = $2 AND m.sdki_code = $3 AND m.target_kind = i.item_kind AND m.target_code = i.target_code AND m.status = 'published')`, [id, t.sdki_version_id, t.sdki_code]);
        const dx = await one(`SELECT 1 FROM nursing_sdki WHERE version_id = $1 AND code = $2 AND status = 'published'`, [t.sdki_version_id, t.sdki_code]);
        if (!dx || bad.length) throw new NcError(`Template hanya dapat diterbitkan bila diagnosis dan seluruh mapping-nya terbit${bad.length ? ` (belum terbit: ${bad.map(b => `${b.item_kind} ${b.target_code}`).join(', ')})` : ''}.`, 409);
      }
      if (entity === 'MAPPING') {
        const pub = async (k, v, c) => !!(await one(`SELECT 1 FROM ${KINDS[k].table} WHERE version_id = $1 AND code = $2 AND status = 'published'`, [v, c]));
        if (!(await pub('SDKI', t.sdki_version_id, t.sdki_code)) || !(await pub(t.target_kind, t.target_version_id, t.target_code))) throw new NcError('Mapping hanya dapat diterbitkan bila diagnosis dan luaran/intervensinya sudah terbit.', 409);
      }
      to = 'published';
      // versi lama dinonaktifkan lebih dulu (hanya boleh satu versi terbit per kode)
      if (t.supersedes_id) {
        qs.push([`UPDATE ${table} SET status = 'deprecated', deprecated_reason = $2, updated_at = now() WHERE id = $1 AND status = 'published'`, [t.supersedes_id, `Digantikan revisi ${t.revision_no}`]]);
        qs.push(auditQ(user.id, 'SUPERSEDE', entity, t.supersedes_id, { from: 'published', to: 'deprecated', reason: `Digantikan revisi ${t.revision_no}` }));
      }
      qs.push(upd(`status = 'published', published_by = $2, published_at = now(), effective_date = COALESCE(effective_date, current_date)`, [user.id]));
      break;
    }
    case 'deprecate': {
      need(MENU.publish, 'penerbit'); st(['published']);
      if (reason.length < 5) throw new NcError('Alasan menonaktifkan wajib diisi.');
      to = 'deprecated'; qs.push(upd(`status = 'deprecated', deprecated_reason = $2`, [reason])); break;
    }
    case 'revise': {
      need(authorMenu, 'penyusun'); st(['published'], 'Revisi hanya dibuat dari versi yang terbit.');
      const newId = await revise(entity, t, user);
      return { ok: true, id: newId };
    }
    case 'delete': {
      need(authorMenu, 'penyusun'); st(['draft'], 'Hanya draft yang dapat dihapus; entri lain dinonaktifkan (deprecate).');
      if (t.revision_no > 1 || t.published_at) throw new NcError('Entri yang pernah terbit tidak dapat dihapus (AC-13).', 409);
      if (entity !== 'MAPPING' && entity !== 'TEMPLATE') {
        const ref = entity === 'SDKI'
          ? await one('SELECT 1 FROM nursing_mapping WHERE sdki_version_id = $1 AND sdki_code = $2 LIMIT 1', [t.version_id, t.code])
          : await one('SELECT 1 FROM nursing_mapping WHERE target_kind = $1 AND target_version_id = $2 AND target_code = $3 LIMIT 1', [entity, t.version_id, t.code]);
        if (ref) throw new NcError('Entri sudah direferensikan mapping; tidak dapat dihapus.', 409);
        qs.push([`DELETE FROM nursing_terminology_alias WHERE terminology_type = $1 AND terminology_id = $2`, [entity, id]]);
      }
      qs.push([`DELETE FROM ${table} WHERE id = $1 AND status = 'draft'`, [id]]);
      to = null; break;
    }
    default: throw new NcError('Aksi tidak dikenal.');
  }
  qs.push(auditQ(user.id, action.toUpperCase(), entity, id, { from, to, reason: reason || null, detail: entity === 'MAPPING' ? { sdki: t.sdki_code, target: `${t.target_kind} ${t.target_code}` } : { code: t.code } }));
  await tx(qs);
  return { ok: true, status: to };
}

// Revisi baru (draft) dari entri terbit: salin baris, komponen, alias
async function revise(entity, t, user) {
  const table = TABLE[entity];
  const rev = (await one(`SELECT max(revision_no) AS n FROM ${table} WHERE ${entity === 'MAPPING'
    ? `target_kind = $1 AND sdki_version_id = $2 AND sdki_code = $3 AND target_version_id = $4 AND target_code = $5`
    : entity === 'TEMPLATE' ? `code = $1` : `version_id = $1 AND code = $2`}`,
    entity === 'MAPPING' ? [t.target_kind, t.sdki_version_id, t.sdki_code, t.target_version_id, t.target_code] : entity === 'TEMPLATE' ? [t.code] : [t.version_id, t.code])).n + 1;
  const [id] = await ids(table, 1);
  const skip = new Set(['id', 'status', 'revision_no', 'supersedes_id', 'created_by', 'created_at', 'updated_by', 'updated_at', 'reviewed_by', 'reviewed_at', 'review_note',
    'approved_by', 'approved_at', 'published_by', 'published_at', 'deprecated_reason', 'effective_date', 'version_label', 'version_status']);
  const cols = Object.keys(t).filter(c => !skip.has(c));
  const qs = [[`INSERT INTO ${table} (id, ${cols.join(', ')}, status, revision_no, supersedes_id, created_by, updated_by) VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(', ')}, 'draft', $${cols.length + 2}, $${cols.length + 3}, $${cols.length + 4}, $${cols.length + 4})`,
    [id, ...cols.map(c => t[c]), rev, t.id, user.id]]];
  if (entity === 'TEMPLATE') {
    qs.push([`INSERT INTO nursing_care_template_item (template_id, item_kind, target_version_id, target_code, is_default, sequence_no, indicators, activities)
      SELECT $1, item_kind, target_version_id, target_code, is_default, sequence_no, indicators, activities FROM nursing_care_template_item WHERE template_id = $2`, [id, t.id]]);
  } else if (entity !== 'MAPPING') {
    const comp = await components(entity, t.id);
    const al = (await q(`SELECT alias FROM nursing_terminology_alias WHERE terminology_type = $1 AND terminology_id = $2`, [entity, t.id])).map(a => a.alias);
    qs.push(...(await componentQueries(entity, id, comp)), ...aliasQueries(entity, id, al));
  }
  qs.push(auditQ(user.id, 'REVISE', entity, id, { from: null, to: 'draft', detail: { from_revision: t.revision_no, revision: rev } }));
  try { await tx(qs); } catch (e) { if (e.code === '23505') throw new NcError('Sudah ada revisi yang sedang disusun/ditinjau untuk entri ini.', 409); throw e; }
  return id;
}

/* ---------- Clinical Mapping Engine ---------- */
export async function mappingsForSdki(versionId, code) {
  return q(`SELECT DISTINCT ON (m.target_kind, m.target_version_id, m.target_code) m.*, s.title AS source_title, cu.nama AS created_by_nama, au.nama AS approved_by_nama,
      (SELECT name FROM nursing_slki x WHERE m.target_kind = 'SLKI' AND x.version_id = m.target_version_id AND x.code = m.target_code ORDER BY (x.status = 'published') DESC, x.revision_no DESC LIMIT 1) AS slki_name,
      (SELECT name FROM nursing_siki x WHERE m.target_kind = 'SIKI' AND x.version_id = m.target_version_id AND x.code = m.target_code ORDER BY (x.status = 'published') DESC, x.revision_no DESC LIMIT 1) AS siki_name,
      (SELECT x.expectation FROM nursing_slki x WHERE m.target_kind = 'SLKI' AND x.version_id = m.target_version_id AND x.code = m.target_code ORDER BY (x.status = 'published') DESC, x.revision_no DESC LIMIT 1) AS expectation,
      CASE WHEN m.target_kind = 'SLKI' THEN EXISTS (SELECT 1 FROM nursing_slki x WHERE x.version_id = m.target_version_id AND x.code = m.target_code AND x.status = 'published')
           ELSE EXISTS (SELECT 1 FROM nursing_siki x WHERE x.version_id = m.target_version_id AND x.code = m.target_code AND x.status = 'published') END AS target_published
    FROM nursing_mapping m LEFT JOIN nursing_reference_source s ON s.id = m.source_id LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users au ON au.id = m.approved_by
    WHERE m.sdki_version_id = $1 AND m.sdki_code = $2
    ORDER BY m.target_kind, m.target_version_id, m.target_code, (m.status = 'deprecated'), m.revision_no DESC`, [versionId, code]);
}

export async function createMapping(b, user) {
  const kind = b.target_kind === 'SIKI' ? 'SIKI' : 'SLKI';
  const sdki = await one(`SELECT version_id, code FROM nursing_sdki WHERE id = $1`, [Number(b.sdki_id)]);
  const target = await one(`SELECT version_id, code FROM ${KINDS[kind].table} WHERE id = $1`, [Number(b.target_id)]);
  if (!sdki || !target) throw new NcError('Diagnosis atau luaran/intervensi tidak ditemukan.', 404);
  const exist = await one(`SELECT id, status FROM nursing_mapping WHERE target_kind = $1 AND sdki_version_id = $2 AND sdki_code = $3 AND target_version_id = $4 AND target_code = $5 AND status <> 'deprecated' ORDER BY revision_no DESC LIMIT 1`,
    [kind, sdki.version_id, sdki.code, target.version_id, target.code]);
  if (exist) throw new NcError(`Relasi ini sudah ada (${STATUS_LABEL[exist.status]}).`, 409, { id: exist.id });
  const r = await one(`INSERT INTO nursing_mapping (target_kind, sdki_version_id, sdki_code, target_version_id, target_code, priority, clinical_rationale, reference_note, source_id, created_by, updated_by)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$10) RETURNING id`,
  [kind, sdki.version_id, sdki.code, target.version_id, target.code, [1, 2, 3].includes(Number(b.priority)) ? Number(b.priority) : 2, txt(b.clinical_rationale), txt(b.reference_note, 1000), b.source_id ? Number(b.source_id) : null, user.id]);
  await audit(user.id, 'CREATE', 'MAPPING', r.id, { to: 'draft', detail: { sdki: sdki.code, target: `${kind} ${target.code}` } });
  return r.id;
}

export async function updateMapping(id, b, user) {
  const m = await one('SELECT * FROM nursing_mapping WHERE id = $1', [id]);
  if (!m) throw new NcError('Mapping tidak ditemukan.', 404);
  if (m.status !== 'draft') throw new NcError(`Mapping berstatus ${STATUS_LABEL[m.status]} tidak dapat diubah.${m.status === 'published' ? ' Buat revisi untuk mengubah.' : ''}`, 409);
  await q(`UPDATE nursing_mapping SET priority = $2, clinical_rationale = $3, reference_note = $4, source_id = $5, effective_date = $6, updated_by = $7, updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id, [1, 2, 3].includes(Number(b.priority)) ? Number(b.priority) : m.priority, txt(b.clinical_rationale ?? m.clinical_rationale), txt(b.reference_note ?? m.reference_note, 1000),
      b.source_id === undefined ? m.source_id : (b.source_id ? Number(b.source_id) : null), b.effective_date || null, user.id]);
  await audit(user.id, 'UPDATE', 'MAPPING', id, { from: 'draft', to: 'draft' });
}

/* ---------- antrean review ---------- */
export async function reviewQueue(statuses = ['review', 'approved']) {
  const parts = Object.entries(KINDS).map(([k, K]) => `SELECT '${k}' AS entity, t.id, t.code AS code, t.name AS title, t.status, t.revision_no, t.supersedes_id, t.updated_at,
      t.created_by, t.updated_by, t.reviewed_by, u.nama AS author_nama, r.nama AS reviewer_nama, v.label AS version_label, NULL::text AS target
    FROM ${K.table} t JOIN nursing_standard_version v ON v.id = t.version_id LEFT JOIN users u ON u.id = t.updated_by LEFT JOIN users r ON r.id = t.reviewed_by
    WHERE t.status = ANY($1::text[])`);
  parts.push(`SELECT 'MAPPING', m.id, m.sdki_code, (SELECT name FROM nursing_sdki d WHERE d.version_id = m.sdki_version_id AND d.code = m.sdki_code ORDER BY d.revision_no DESC LIMIT 1),
      m.status, m.revision_no, m.supersedes_id, m.updated_at, m.created_by, m.updated_by, m.reviewed_by, u.nama, r.nama, NULL,
      m.target_kind || ' ' || m.target_code || ' · ' || COALESCE((SELECT name FROM nursing_slki x WHERE m.target_kind = 'SLKI' AND x.version_id = m.target_version_id AND x.code = m.target_code ORDER BY x.revision_no DESC LIMIT 1),
        (SELECT name FROM nursing_siki x WHERE m.target_kind = 'SIKI' AND x.version_id = m.target_version_id AND x.code = m.target_code ORDER BY x.revision_no DESC LIMIT 1), '')
    FROM nursing_mapping m LEFT JOIN users u ON u.id = m.updated_by LEFT JOIN users r ON r.id = m.reviewed_by WHERE m.status = ANY($1::text[])`);
  parts.push(`SELECT 'TEMPLATE', t.id, t.code, t.name, t.status, t.revision_no, t.supersedes_id, t.updated_at, t.created_by, t.updated_by, t.reviewed_by, u.nama, r.nama, NULL, 'Template asuhan · ' || t.sdki_code
    FROM nursing_care_template t LEFT JOIN users u ON u.id = t.updated_by LEFT JOIN users r ON r.id = t.reviewed_by WHERE t.status = ANY($1::text[])`);
  return q(`${parts.join(' UNION ALL ')} ORDER BY updated_at`, [statuses]);
}

export async function mappingDetail(id) {
  const m = await one(`SELECT m.*, s.title AS source_title, cu.nama AS created_by_nama, uu.nama AS updated_by_nama, ru.nama AS reviewed_by_nama, au.nama AS approved_by_nama, pu.nama AS published_by_nama,
      sv.label AS sdki_version_label, tv.label AS target_version_label
    FROM nursing_mapping m LEFT JOIN nursing_reference_source s ON s.id = m.source_id LEFT JOIN users cu ON cu.id = m.created_by LEFT JOIN users uu ON uu.id = m.updated_by
    LEFT JOIN users ru ON ru.id = m.reviewed_by LEFT JOIN users au ON au.id = m.approved_by LEFT JOIN users pu ON pu.id = m.published_by
    JOIN nursing_standard_version sv ON sv.id = m.sdki_version_id JOIN nursing_standard_version tv ON tv.id = m.target_version_id WHERE m.id = $1`, [id]);
  if (!m) return null;
  const [sdki, target, events, previous] = await Promise.all([
    one(`SELECT id, code, name, status FROM nursing_sdki WHERE version_id = $1 AND code = $2 ORDER BY (status = 'published') DESC, revision_no DESC LIMIT 1`, [m.sdki_version_id, m.sdki_code]),
    one(`SELECT id, code, name, status FROM ${KINDS[m.target_kind].table} WHERE version_id = $1 AND code = $2 ORDER BY (status = 'published') DESC, revision_no DESC LIMIT 1`, [m.target_version_id, m.target_code]),
    q(`SELECT a.*, u.nama AS actor_nama FROM nursing_master_audit a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_type = 'MAPPING' AND a.entity_id IN
       (SELECT id FROM nursing_mapping WHERE target_kind = $1 AND sdki_version_id = $2 AND sdki_code = $3 AND target_version_id = $4 AND target_code = $5) ORDER BY a.created_at DESC LIMIT 40`,
    [m.target_kind, m.sdki_version_id, m.sdki_code, m.target_version_id, m.target_code]),
    m.supersedes_id ? one('SELECT * FROM nursing_mapping WHERE id = $1', [m.supersedes_id]) : null,
  ]);
  return { ...m, sdki, target, events, previous };
}

/* =================== CTS Builder — Template Asuhan Keperawatan (Lapisan 3) ===================
   Template = diagnosis + luaran (indikator) + intervensi (aktivitas) bawaan per konteks unit.
   Hanya mapping TERBIT yang boleh dipakai; perawat tetap menyesuaikan di level pasien (tidak mengunci). */
export const CONTEXT = { umum: 'Umum', igd: 'IGD', rawat_inap: 'Rawat Inap', icu: 'ICU / HCU', maternitas: 'Maternitas', perinatologi: 'Perinatologi / NICU',
  anak: 'Anak', bedah: 'Bedah / Perioperatif', rawat_jalan: 'Rawat Jalan', jiwa: 'Jiwa' };
const CTX_CODE = { umum: '', igd: 'IGD', rawat_inap: 'RI', icu: 'ICU', maternitas: 'MAT', perinatologi: 'PERI', anak: 'ANAK', bedah: 'BDH', rawat_jalan: 'RJ', jiwa: 'JIWA' };

export async function listTemplates(f = {}, { onlyPublished = false } = {}) {
  const where = []; const p = [];
  const add = (sql, v) => { p.push(v); where.push(sql.replace('$?', `$${p.length}`)); };
  if (onlyPublished) where.push(`t.status = 'published'`); else if (f.status) add('t.status = $?', f.status);
  else where.push(`(t.status <> 'deprecated' AND (t.status <> 'published' OR NOT EXISTS (SELECT 1 FROM nursing_care_template o WHERE o.code = t.code AND o.status IN ('draft','review','approved'))))`);
  if (f.context) add('t.context = $?', f.context);
  const qs = txt(f.q, 200).toLowerCase();
  if (qs) { p.push(`%${qs}%`); where.push(`(lower(t.code || ' ' || t.name || ' ' || t.sdki_code) LIKE $${p.length})`); }
  return q(`SELECT t.id, t.code, t.name, t.context, t.sdki_code, t.status, t.revision_no, t.updated_at, t.published_at,
      (SELECT name FROM nursing_sdki d WHERE d.version_id = t.sdki_version_id AND d.code = t.sdki_code ORDER BY (d.status = 'published') DESC, d.revision_no DESC LIMIT 1) AS sdki_name,
      (SELECT count(*)::int FROM nursing_care_template_item i WHERE i.template_id = t.id AND i.item_kind = 'SLKI') AS slki_n,
      (SELECT count(*)::int FROM nursing_care_template_item i WHERE i.template_id = t.id AND i.item_kind = 'SIKI') AS siki_n
    FROM nursing_care_template t ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.sdki_code, t.context, t.code LIMIT 500`, p);
}

/* Bahan builder: mapping TERBIT untuk diagnosis + indikator/aktivitas terkini dari terminologi terbit */
export async function templateSuggestion(sdkiCode) {
  const dx = await one(`SELECT d.id, d.version_id, d.code, d.name, d.diagnosis_type FROM nursing_sdki d WHERE d.code = $1 AND d.status = 'published'
    ORDER BY d.version_id DESC LIMIT 1`, [txt(sdkiCode, 20).toUpperCase()]);
  if (!dx) throw new NcError('Diagnosis belum terbit atau tidak ditemukan.', 404);
  const maps = await q(`SELECT m.target_kind, m.target_version_id, m.target_code, m.priority FROM nursing_mapping m
    WHERE m.sdki_version_id = $1 AND m.sdki_code = $2 AND m.status = 'published' ORDER BY m.target_kind, m.priority, m.target_code`, [dx.version_id, dx.code]);
  const targets = await Promise.all(maps.map(async m => {
    const T = m.target_kind === 'SLKI' ? 'nursing_slki' : 'nursing_siki';
    const t = await one(`SELECT id, code, name, definition${m.target_kind === 'SLKI' ? ', expectation' : ''} FROM ${T} WHERE version_id = $1 AND code = $2 AND status = 'published'`, [m.target_version_id, m.target_code]);
    if (!t) return null;
    const det = m.target_kind === 'SLKI'
      ? { indicators: await q('SELECT name, measurement_type AS direction FROM nursing_slki_indicator WHERE slki_id = $1 ORDER BY sequence_no, id', [t.id]) }
      : { activities: await q('SELECT activity_type, description FROM nursing_siki_activity WHERE siki_id = $1 ORDER BY sequence_no, id', [t.id]) };
    return { kind: m.target_kind, version_id: Number(m.target_version_id), code: t.code, name: t.name, definition: t.definition, expectation: t.expectation, priority: m.priority, ...det };
  }));
  return { sdki: dx, targets: targets.filter(Boolean) };
}

export async function getTemplate(id) {
  const t = await one(`SELECT t.*, cu.nama AS created_by_nama, uu.nama AS updated_by_nama, ru.nama AS reviewed_by_nama, au.nama AS approved_by_nama, pu.nama AS published_by_nama, s.title AS source_title
    FROM nursing_care_template t LEFT JOIN users cu ON cu.id = t.created_by LEFT JOIN users uu ON uu.id = t.updated_by LEFT JOIN users ru ON ru.id = t.reviewed_by
    LEFT JOIN users au ON au.id = t.approved_by LEFT JOIN users pu ON pu.id = t.published_by LEFT JOIN nursing_reference_source s ON s.id = t.source_id WHERE t.id = $1`, [id]);
  if (!t) return null;
  const [items, sug, revisions, events] = await Promise.all([
    q('SELECT * FROM nursing_care_template_item WHERE template_id = $1 ORDER BY item_kind, sequence_no, id', [id]),
    templateSuggestion(t.sdki_code).catch(() => ({ sdki: null, targets: [] })),
    q('SELECT id, revision_no, status, updated_at, published_at FROM nursing_care_template WHERE code = $1 ORDER BY revision_no DESC', [t.code]),
    q(`SELECT a.*, u.nama AS actor_nama FROM nursing_master_audit a LEFT JOIN users u ON u.id = a.actor_id
       WHERE a.entity_type = 'TEMPLATE' AND a.entity_id IN (SELECT id FROM nursing_care_template WHERE code = $1) ORDER BY a.created_at DESC LIMIT 60`, [t.code]),
  ]);
  // Tandai bila master berubah sejak template disusun (target tidak lagi terbit / indikator-aktivitas hilang)
  const byKey = new Map(sug.targets.map(x => [`${x.kind}:${x.code}`, x]));
  const out = items.map(i => {
    const cur = byKey.get(`${i.item_kind}:${i.target_code}`);
    const avail = cur ? new Set(i.item_kind === 'SLKI' ? cur.indicators.map(x => x.name) : cur.activities.map(x => x.description)) : new Set();
    const chosen = i.item_kind === 'SLKI' ? i.indicators : i.activities.map(a => a.description);
    return { ...i, name: cur?.name || null, expectation: cur?.expectation, stale: !cur || chosen.some(c => !avail.has(c)) };
  });
  return { ...t, sdki_name: sug.sdki?.name || null, sdki_published: !!sug.sdki, items: out, suggestion: sug.targets, revisions, events };
}

async function cleanTemplate(b, sdkiCode) {
  const sug = await templateSuggestion(sdkiCode);
  const ctx = CONTEXT[b.context] ? b.context : 'umum';
  const name = txt(b.name, 300) || `Asuhan ${sug.sdki.name}`;
  const byKey = new Map(sug.targets.map(x => [`${x.kind}:${x.code}`, x]));
  const items = [];
  for (const [n, raw] of (Array.isArray(b.items) ? b.items : []).entries()) {
    const kind = raw.item_kind === 'SIKI' ? 'SIKI' : 'SLKI';
    const cur = byKey.get(`${kind}:${txt(raw.target_code, 20)}`);
    if (!cur) throw new NcError(`${kind} ${raw.target_code} tidak memiliki mapping terbit dengan ${sug.sdki.code}; template hanya boleh memakai mapping terbit.`);
    if (kind === 'SLKI') {
      const okNames = new Set(cur.indicators.map(x => x.name));
      const ind = [...new Set((raw.indicators || []).map(x => txt(x, 500)))].filter(x => okNames.has(x));
      items.push({ kind, version_id: cur.version_id, code: cur.code, is_default: raw.is_default !== false, seq: n + 1, indicators: ind, activities: [] });
    } else {
      const okAct = new Map(cur.activities.map(x => [x.description, x]));
      const acts = [...new Set((raw.activities || []).map(x => txt(typeof x === 'string' ? x : x.description, 2000)))].filter(x => okAct.has(x)).map(x => ({ activity_type: okAct.get(x).activity_type, description: x }));
      items.push({ kind, version_id: cur.version_id, code: cur.code, is_default: raw.is_default !== false, seq: n + 1, indicators: [], activities: acts });
    }
  }
  return { sug, ctx, name, items, description: txt(b.description, 2000), notes: txt(b.notes, 2000) };
}
const itemQueries = (id, items) => [['DELETE FROM nursing_care_template_item WHERE template_id = $1', [id]],
  ...items.map(i => [`INSERT INTO nursing_care_template_item (template_id, item_kind, target_version_id, target_code, is_default, sequence_no, indicators, activities) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, i.kind, i.version_id, i.code, i.is_default, i.seq, JSON.stringify(i.indicators), JSON.stringify(i.activities)]])];

export async function createTemplate(b, user) {
  const d = await cleanTemplate(b, b.sdki_code);
  const base = `CTS-${d.sug.sdki.code.replace('.', '')}${CTX_CODE[d.ctx] ? `-${CTX_CODE[d.ctx]}` : ''}`;
  let code = base; let k = 2;
  while (await one('SELECT 1 FROM nursing_care_template WHERE code = $1', [code])) code = `${base}-${k++}`;
  const [id] = await ids('nursing_care_template', 1);
  await tx([[`INSERT INTO nursing_care_template (id, code, name, context, sdki_version_id, sdki_code, description, notes, created_by, updated_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$9)`,
    [id, code, d.name, d.ctx, d.sug.sdki.version_id, d.sug.sdki.code, d.description, d.notes, user.id]], ...itemQueries(id, d.items),
    auditQ(user.id, 'CREATE', 'TEMPLATE', id, { to: 'draft', detail: { code, sdki: d.sug.sdki.code } })]);
  return { id, code };
}
export async function updateTemplate(id, b, user) {
  const t = await one('SELECT * FROM nursing_care_template WHERE id = $1', [id]);
  if (!t) throw new NcError('Template tidak ditemukan.', 404);
  if (t.status !== 'draft') throw new NcError(`Template berstatus ${STATUS_LABEL[t.status]} tidak dapat diubah. ${t.status === 'published' ? 'Buat revisi untuk mengubah.' : 'Kembalikan ke draft melalui reviewer.'}`, 409);
  const d = await cleanTemplate(b, t.sdki_code);
  await tx([[`UPDATE nursing_care_template SET name = $2, context = $3, description = $4, notes = $5, updated_by = $6, updated_at = now() WHERE id = $1 AND status = 'draft'`,
    [id, d.name, d.ctx, d.description, d.notes, user.id]], ...itemQueries(id, d.items), auditQ(user.id, 'UPDATE', 'TEMPLATE', id, { from: 'draft', to: 'draft', detail: { code: t.code } })]);
}
