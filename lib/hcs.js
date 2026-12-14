import 'server-only';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import {
  CLASS_CODES, SERVICE_CATEGORIES, CARE_SETTINGS, STRATA, SERVICE_LINES, PROC_KINDS, COMPLEXITY, PERFORMERS, CHARGE_UNITS, PAYER_SCOPES, SOURCES, COMPONENTS,
  HCS_DEFAULTS, scaleClass, roundTo, classesFor,
} from '../scripts/hcs-const.mjs';

/* Master Healthcare Services: Layanan, Tindakan, Daftar Tarif (lihat acuan regulasi di scripts/hcs-const.mjs). */
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const bool = v => v === true || ['true', '1', 'ya', 'y'].includes(String(v ?? '').trim().toLowerCase());
const date = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
/* Tanggal lokal RS (WIB) — bukan UTC, agar pergantian daftar tarif tepat pada awal hari setempat */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Jakarta' });
const code = v => txt(v, 40).toUpperCase().replace(/\s+/g, '-');
const pick = (v, dict, def) => { const k = txt(v, 20); return dict[k] !== undefined ? k : def; };
const money = v => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.-]/g, '')) * 100) / 100; if (!Number.isFinite(n) || n < 0) throw new WlError('Nilai tarif harus angka ≥ 0.'); return n; };
const list = v => (Array.isArray(v) ? v : String(v ?? '').split(/[;,|\s]+/)).map(x => txt(x, 12)).filter(Boolean);
const logQ = (actor, entity, key, action, detail) => [`INSERT INTO hcs.log (entity, entity_key, action, detail, actor_id) VALUES ($1,$2,$3,$4,$5)`,
  [entity, String(key), action, detail ? JSON.stringify(detail) : null, actor?.id ?? null]];

/* ---------- Pengaturan ---------- */
export async function getSetting() {
  const r = await one('SELECT config FROM hcs.setting WHERE id = 1');
  return { ...HCS_DEFAULTS, ...(r?.config || {}) };
}
export async function saveSetting(user, b) {
  const cur = await getSetting();
  const factor = Object.fromEntries(CLASS_CODES.map(c => [c, Math.max(0.1, Math.min(10, Number(b.class_factor?.[c] ?? cur.class_factor[c]) || 1))]));
  const next = {
    ...cur, hospital_class: txt(b.hospital_class ?? cur.hospital_class, 10), classification_note: txt(b.classification_note ?? cur.classification_note, 500),
    ownership: txt(b.ownership ?? cur.ownership, 200), tariff_authority: txt(b.tariff_authority ?? cur.tariff_authority, 500),
    inacbg_regional: txt(b.inacbg_regional ?? cur.inacbg_regional, 30), inacbg_hospital_class: txt(b.inacbg_hospital_class ?? cur.inacbg_hospital_class, 10),
    base_class: CLASS_CODES.includes(b.base_class) ? b.base_class : cur.base_class, class_factor: factor,
    cito_pct: Math.max(0, Math.min(200, Number(b.cito_pct ?? cur.cito_pct) || 0)), rounding: [0, 1, 100, 500, 1000, 5000].includes(Number(b.rounding)) ? Number(b.rounding) : cur.rounding,
    estimate_disclaimer: txt(b.estimate_disclaimer ?? cur.estimate_disclaimer, 600), assumption: b.assumption === undefined ? cur.assumption : bool(b.assumption),
  };
  await tx([[`INSERT INTO hcs.setting (id, config, updated_by, updated_at) VALUES (1, $1, $2, now()) ON CONFLICT (id) DO UPDATE SET config = $1, updated_by = $2, updated_at = now()`, [JSON.stringify(next), user.id]],
    logQ(user, 'setting', 1, 'update', next)]);
  return next;
}

/* ---------- Ringkasan (KPI) ---------- */
export async function summary() {
  const s = await one(`SELECT
      (SELECT count(*)::int FROM hcs.service WHERE is_active) AS services,
      (SELECT count(*)::int FROM hcs.service WHERE is_active AND NOT verified) AS services_unverified,
      (SELECT count(*)::int FROM hcs.procedure WHERE is_active) AS procedures,
      (SELECT count(*)::int FROM hcs.procedure WHERE is_active AND NOT verified) AS procedures_unverified,
      (SELECT count(*)::int FROM hcs.procedure WHERE is_active AND cardinality(icd9cm) = 0 AND kind NOT IN ('ADMINISTRASI','LAINNYA','KEPERAWATAN','KEFARMASIAN','GIZI')) AS no_icd9,
      (SELECT count(*)::int FROM hcs.procedure WHERE is_active AND kptl_code IS NULL AND kind NOT IN ('ADMINISTRASI','LAINNYA')) AS no_kptl,
      (SELECT count(*)::int FROM hcs.tariff_schedule WHERE status = 'ACTIVE' AND effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date AND (effective_to IS NULL OR effective_to >= (now() AT TIME ZONE 'Asia/Jakarta')::date)) AS active_schedules,
      (SELECT count(*)::int FROM hcs.tariff_schedule WHERE status = 'DRAFT') AS draft_schedules`);
  const cur = await one(`SELECT id, code, name FROM hcs.tariff_schedule WHERE status = 'ACTIVE' AND payer_scope = 'UMUM' AND effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date
    AND (effective_to IS NULL OR effective_to >= (now() AT TIME ZONE 'Asia/Jakarta')::date) ORDER BY effective_from DESC LIMIT 1`);
  const untariffed = cur ? (await one(`SELECT count(*)::int AS n FROM hcs.procedure p WHERE p.is_active AND NOT EXISTS
      (SELECT 1 FROM hcs.tariff t WHERE t.schedule_id = $1 AND t.item_type = 'TINDAKAN' AND t.item_code = p.code)`, [cur.id])).n : null;
  return { ...s, current_schedule: cur, untariffed };
}

/* ---------- Layanan ---------- */
export async function listServices({ q: s = '', category = '', care = '', active = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT v.*, (SELECT count(*)::int FROM hcs.procedure p WHERE p.service_code = v.code AND p.is_active) AS procedures,
      c.name AS clinic_name, u.nama AS unit_name, ub.nama AS updated_by_name
    FROM hcs.service v LEFT JOIN reg.clinic c ON c.code = v.clinic_code LEFT JOIN units u ON u.kode = v.unit_kode LEFT JOIN users ub ON ub.id = v.updated_by
    WHERE ($1 = '' OR v.name ILIKE $2 OR v.code ILIKE $2 OR v.specialty ILIKE $2 OR v.service_group ILIKE $2)
      AND ($3 = '' OR v.category = $3) AND ($4 = '' OR v.care_setting = $4) AND ($5 = '' OR v.is_active = ($5 = 'yes'))
    ORDER BY v.is_active DESC, v.sort_order, v.name LIMIT 1000`, [t, `%${t}%`, txt(category, 20), txt(care, 10), txt(active, 3)]);
}
export async function serviceRefs() {
  const [clinics, units] = await Promise.all([
    q(`SELECT code, name FROM reg.clinic WHERE is_active ORDER BY sort_order, name`).catch(() => []),
    q(`SELECT kode, nama FROM units WHERE is_active ORDER BY nama`).catch(() => []),
  ]);
  return { clinics, units };
}
function cleanService(b) {
  const c = code(b.code), name = txt(b.name, 200);
  if (!c || !name) throw new WlError('Kode dan nama layanan wajib diisi.', 400, { field: !c ? 'code' : 'name' });
  if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(c)) throw new WlError('Kode layanan hanya boleh huruf, angka, titik, minus, atau garis bawah.', 400, { field: 'code' });
  return {
    code: c, name, category: pick(b.category, SERVICE_CATEGORIES, 'RAWAT_JALAN'), care_setting: pick(b.care_setting, CARE_SETTINGS, 'RJ'),
    service_line: pick(b.service_line, SERVICE_LINES, 'reguler'), specialty: txt(b.specialty, 120), service_group: txt(b.service_group, 120),
    strata: STRATA[b.strata] ? b.strata : null, clinic_code: txt(b.clinic_code, 50) || null, unit_kode: txt(b.unit_kode, 50) || null,
    charge_unit: pick(b.charge_unit, CHARGE_UNITS, 'KUNJUNGAN'), needs_referral: bool(b.needs_referral), description: txt(b.description, 1000),
    source: pick(b.source, SOURCES, 'RS'), verified: bool(b.verified), is_active: b.is_active === undefined ? true : bool(b.is_active),
    sort_order: Math.max(0, Math.min(99999, Number(b.sort_order) || 0)),
  };
}
export async function saveService(user, b) {
  const v = cleanService(b);
  const ex = b.id ? await one('SELECT * FROM hcs.service WHERE id = $1', [b.id]) : null;
  if (b.id && !ex) throw new WlError('Layanan tidak ditemukan.', 404);
  if (!ex && await one('SELECT 1 FROM hcs.service WHERE code = $1', [v.code])) throw new WlError(`Kode layanan ${v.code} sudah dipakai.`, 409, { field: 'code' });
  if (ex && ex.code !== v.code) throw new WlError('Kode layanan tidak dapat diubah setelah dibuat (dipakai di tindakan & tarif).', 400, { field: 'code' });
  const cols = Object.keys(v), vals = Object.values(v);
  const [row] = ex
    ? await tx([[`UPDATE hcs.service SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${cols.length + 2}, updated_at = now() WHERE id = $1 RETURNING *`, [ex.id, ...vals, user.id]],
      logQ(user, 'service', v.code, 'update', diff(ex, v))])
    : await tx([[`INSERT INTO hcs.service (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`, [...vals, user.id]],
      logQ(user, 'service', v.code, 'create', v)]);
  return { item: row?.[0] || row };
}

/* ---------- Tindakan ---------- */
export async function listProcedures({ q: s = '', service = '', kind = '', complexity = '', coding = '', active = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT p.*, v.name AS service_name, ub.nama AS updated_by_name,
      (SELECT array_agg(c.code || ' ' || c.display ORDER BY c.code) FROM cts_concepts c WHERE c.system_code = 'ICD9CM' AND c.code = ANY(p.icd9cm)) AS icd9_display
    FROM hcs.procedure p LEFT JOIN hcs.service v ON v.code = p.service_code LEFT JOIN users ub ON ub.id = p.updated_by
    WHERE ($1 = '' OR p.name ILIKE $2 OR p.code ILIKE $2 OR p.kptl_code ILIKE $2 OR EXISTS (SELECT 1 FROM unnest(p.icd9cm) x WHERE x ILIKE $2))
      AND ($3 = '' OR p.service_code = $3) AND ($4 = '' OR p.kind = $4) AND ($5 = '' OR p.complexity = $5)
      AND ($6 = '' OR ($6 = 'no_icd9' AND cardinality(p.icd9cm) = 0 AND p.kind NOT IN ('ADMINISTRASI','LAINNYA','KEPERAWATAN','KEFARMASIAN','GIZI')) OR ($6 = 'no_kptl' AND p.kptl_code IS NULL AND p.kind NOT IN ('ADMINISTRASI','LAINNYA')) OR ($6 = 'unverified' AND NOT p.verified))
      AND ($7 = '' OR p.is_active = ($7 = 'yes'))
    ORDER BY p.is_active DESC, p.sort_order, p.name LIMIT 2000`, [t, `%${t}%`, txt(service, 40), txt(kind, 16), txt(complexity, 10), txt(coding, 12), txt(active, 3)]);
}
function cleanProcedure(b) {
  const c = code(b.code), name = txt(b.name, 300);
  if (!c || !name) throw new WlError('Kode dan nama tindakan wajib diisi.', 400, { field: !c ? 'code' : 'name' });
  if (!/^[A-Z0-9][A-Z0-9._-]{0,39}$/.test(c)) throw new WlError('Kode tindakan hanya boleh huruf, angka, titik, minus, atau garis bawah.', 400, { field: 'code' });
  const icd = [...new Set(list(b.icd9cm))];
  const bad = icd.find(x => !/^\d{2}(\.\d{1,2})?$/.test(x));
  if (bad) throw new WlError(`Format kode ICD-9-CM "${bad}" tidak valid (contoh: 47.09, 74.1, 89.52).`, 400, { field: 'icd9cm' });
  const cs = [...new Set(list(b.care_settings).filter(x => ['RJ', 'IGD', 'RI'].includes(x)))];
  if (!cs.length) throw new WlError('Pilih minimal satu setting pelayanan (RJ, IGD, atau RI).', 400, { field: 'care_settings' });
  return {
    code: c, name, service_code: code(b.service_code) || null, kind: pick(b.kind, PROC_KINDS, 'NON_OPERATIF'), complexity: pick(b.complexity, COMPLEXITY, 'SEDANG'),
    performer: pick(b.performer, PERFORMERS, 'DOKTER_SP'), care_settings: cs, icd9cm: icd,
    kptl_code: txt(b.kptl_code, 40) || null, kptl_display: txt(b.kptl_code, 40) ? txt(b.kptl_display, 500) || null : null,
    catalog_code: txt(b.catalog_code, 50) || null, cbg_special: txt(b.cbg_special, 40) || null,
    charge_unit: pick(b.charge_unit, CHARGE_UNITS, 'TINDAKAN'), needs_consent: bool(b.needs_consent), cito_allowed: b.cito_allowed === undefined ? true : bool(b.cito_allowed),
    description: txt(b.description, 1000), source: pick(b.source, SOURCES, 'RS'), verified: bool(b.verified), is_active: b.is_active === undefined ? true : bool(b.is_active),
    sort_order: Math.max(0, Math.min(99999, Number(b.sort_order) || 0)),
  };
}
export async function saveProcedure(user, b) {
  const v = cleanProcedure(b);
  if (v.service_code && !await one('SELECT 1 FROM hcs.service WHERE code = $1', [v.service_code])) throw new WlError(`Layanan ${v.service_code} tidak ditemukan.`, 400, { field: 'service_code' });
  if (v.kptl_code && !v.kptl_display) v.kptl_display = (await one(`SELECT display FROM cts_concepts WHERE system_code = 'KPTL' AND code = $1`, [v.kptl_code]).catch(() => null))?.display || null;
  const ex = b.id ? await one('SELECT * FROM hcs.procedure WHERE id = $1', [b.id]) : null;
  if (b.id && !ex) throw new WlError('Tindakan tidak ditemukan.', 404);
  if (!ex && await one('SELECT 1 FROM hcs.procedure WHERE code = $1', [v.code])) throw new WlError(`Kode tindakan ${v.code} sudah dipakai.`, 409, { field: 'code' });
  if (ex && ex.code !== v.code) throw new WlError('Kode tindakan tidak dapat diubah setelah dibuat (dipakai di daftar tarif).', 400, { field: 'code' });
  const cols = Object.keys(v), vals = Object.values(v);
  const [row] = ex
    ? await tx([[`UPDATE hcs.procedure SET ${cols.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_by = $${cols.length + 2}, updated_at = now() WHERE id = $1 RETURNING *`, [ex.id, ...vals, user.id]],
      logQ(user, 'procedure', v.code, 'update', diff(ex, v))])
    : await tx([[`INSERT INTO hcs.procedure (${cols.join(', ')}, created_by, updated_by) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}, $${cols.length + 1}, $${cols.length + 1}) RETURNING *`, [...vals, user.id]],
      logQ(user, 'procedure', v.code, 'create', v)]);
  return { item: row?.[0] || row };
}
/* Impor CSV tindakan: baris dengan kode sama memperbarui (tanpa menghapus data lain) */
export async function importProcedures(user, rows) {
  if (!Array.isArray(rows) || !rows.length) throw new WlError('Tidak ada baris untuk diimpor.');
  if (rows.length > 3000) throw new WlError('Maksimal 3.000 baris per impor.');
  let inserted = 0, updated = 0;
  for (const [i, r] of rows.entries()) {
    let v; try { v = cleanProcedure({ care_settings: 'RJ,IGD,RI', ...r }); } catch (e) { throw new WlError(`Baris ${i + 2}: ${e.message}`); }
    const ex = await one('SELECT id FROM hcs.procedure WHERE code = $1', [v.code]);
    if (v.service_code && !await one('SELECT 1 FROM hcs.service WHERE code = $1', [v.service_code])) v.service_code = null;
    await saveProcedure(user, { ...v, id: ex?.id });
    ex ? updated++ : inserted++;
  }
  return { inserted, updated };
}
/* Terminologi untuk picker: ICD-9-CM & KPTL dari Clinical Terminology; saran KPTL dari mapping resmi SATUSEHAT */
export async function searchTerms({ system = 'ICD9CM', q: s = '' }) {
  const sys = system === 'KPTL' ? 'KPTL' : 'ICD9CM', t = txt(s, 60).toLowerCase();
  const loaded = !!(await one(`SELECT 1 FROM cts_concepts WHERE system_code = $1 LIMIT 1`, [sys]).catch(() => null));
  if (t.length < 2) return { loaded, rows: [] };
  const rows = await q(`SELECT code, display, status FROM cts_concepts WHERE system_code = $1 AND (lower(code) LIKE $2 OR lower(display) LIKE $3)
    ORDER BY (status = 'active') DESC, CASE WHEN lower(code) = $4 THEN 0 WHEN lower(code) LIKE $2 THEN 1 ELSE 2 END, code LIMIT 25`, [sys, `${t}%`, `%${t}%`, t]).catch(() => []);
  return { loaded, rows };
}
export async function kptlFor(icd9) {
  const codes = list(icd9);
  if (!codes.length) return [];
  return q(`SELECT m.source_code AS icd9, m.target_code AS code, k.display, k.status FROM cts_mappings m
    LEFT JOIN cts_concepts k ON k.system_code = 'KPTL' AND k.code = m.target_code
    WHERE m.source_system = 'ICD9CM' AND m.target_system = 'KPTL' AND m.source_code = ANY($1::text[])
      AND m.status = 'APPROVED' AND (m.valid_from IS NULL OR m.valid_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date)
      AND (m.valid_until IS NULL OR m.valid_until >= (now() AT TIME ZONE 'Asia/Jakarta')::date) ORDER BY m.source_code, m.target_code LIMIT 50`, [codes]).catch(() => []);
}

/* ---------- Daftar tarif ---------- */
export async function listSchedules() {
  return q(`SELECT s.*, (SELECT count(*)::int FROM hcs.tariff t WHERE t.schedule_id = s.id) AS items,
      (SELECT count(DISTINCT (t.item_type, t.item_code))::int FROM hcs.tariff t WHERE t.schedule_id = s.id) AS products,
      cb.nama AS created_by_name, ab.nama AS approved_by_name,
      (s.status = 'ACTIVE' AND s.effective_from <= (now() AT TIME ZONE 'Asia/Jakarta')::date AND (s.effective_to IS NULL OR s.effective_to >= (now() AT TIME ZONE 'Asia/Jakarta')::date)) AS in_force
    FROM hcs.tariff_schedule s LEFT JOIN users cb ON cb.id = s.created_by LEFT JOIN users ab ON ab.id = s.approved_by
    ORDER BY CASE s.status WHEN 'ACTIVE' THEN 0 WHEN 'DRAFT' THEN 1 ELSE 2 END, s.effective_from DESC, s.code`);
}
async function scheduleOr404(id) {
  const s = await one('SELECT * FROM hcs.tariff_schedule WHERE id = $1', [id]);
  if (!s) throw new WlError('Daftar tarif tidak ditemukan.', 404);
  return s;
}
const draftOnly = s => { if (s.status !== 'DRAFT') throw new WlError('Daftar tarif yang sudah berlaku/arsip tidak dapat diubah. Gunakan "Salin jadi draf baru" untuk revisi.', 409, { code: 'HCS-LOCKED' }); };
export async function saveSchedule(user, b) {
  const c = code(b.code), name = txt(b.name, 200), from = date(b.effective_from);
  if (!c || !name) throw new WlError('Kode dan nama daftar tarif wajib diisi.', 400, { field: !c ? 'code' : 'name' });
  if (!from) throw new WlError('Tanggal mulai berlaku wajib diisi.', 400, { field: 'effective_from' });
  const to = date(b.effective_to);
  if (to && to < from) throw new WlError('Tanggal akhir berlaku tidak boleh sebelum tanggal mulai.', 400, { field: 'effective_to' });
  const v = { code: c, name, payer_scope: pick(b.payer_scope, PAYER_SCOPES, 'UMUM'), legal_basis: txt(b.legal_basis, 250), effective_from: from, effective_to: to,
    is_assumption: bool(b.is_assumption), notes: txt(b.notes, 2000) };
  if (b.id) {
    const s = await scheduleOr404(b.id); draftOnly(s);
    if (s.code !== c && await one('SELECT 1 FROM hcs.tariff_schedule WHERE code = $1', [c])) throw new WlError(`Kode ${c} sudah dipakai.`, 409, { field: 'code' });
    const [r] = await tx([[`UPDATE hcs.tariff_schedule SET code=$2, name=$3, payer_scope=$4, legal_basis=$5, effective_from=$6, effective_to=$7, is_assumption=$8, notes=$9, updated_at=now() WHERE id=$1 RETURNING *`,
      [s.id, ...Object.values(v)]], logQ(user, 'schedule', s.id, 'update', diff(s, v))]);
    return { item: r[0] };
  }
  if (await one('SELECT 1 FROM hcs.tariff_schedule WHERE code = $1', [c])) throw new WlError(`Kode ${c} sudah dipakai.`, 409, { field: 'code' });
  const [r] = await tx([[`INSERT INTO hcs.tariff_schedule (code, name, payer_scope, legal_basis, effective_from, effective_to, is_assumption, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [...Object.values(v), user.id]]]);
  await q(...logQ(user, 'schedule', r[0].id, 'create', v));
  return { item: r[0] };
}
/* Salin daftar tarif menjadi draf baru, opsional penyesuaian persentase (mis. +5%) dan pembulatan */
export async function copySchedule(user, id, b) {
  const s = await scheduleOr404(id), st = await getSetting();
  const c = code(b.code) || `${s.code}-REV`, step = st.rounding;
  const raw = String(b.adjust_pct ?? '').trim().replace(',', '.'), num = raw === '' ? 0 : Number(raw);
  if (!Number.isFinite(num)) throw new WlError('Penyesuaian persen tidak valid. Contoh: 5 atau -2,5.', 400, { code: 'HCS-PCT', field: 'adjust_pct' });
  if (num < -50 || num > 100) throw new WlError('Penyesuaian harus antara -50% dan +100%.', 400, { code: 'HCS-PCT', field: 'adjust_pct' });
  const pct = num;
  if (await one('SELECT 1 FROM hcs.tariff_schedule WHERE code = $1', [c])) throw new WlError(`Kode ${c} sudah dipakai.`, 409, { field: 'code' });
  const from = date(b.effective_from) || today();
  const f = 1 + pct / 100;
  const r = await tx([
    [`INSERT INTO hcs.tariff_schedule (code, name, payer_scope, legal_basis, effective_from, is_assumption, notes, copied_from, created_by)
      VALUES ($1,$2,$3,'',$4,$5,$6,$7,$8) RETURNING *`, [c, txt(b.name, 200) || `${s.name} (revisi)`, s.payer_scope, from, s.is_assumption, pct ? `Disalin dari ${s.code} dengan penyesuaian ${pct > 0 ? '+' : ''}${pct}%.` : `Disalin dari ${s.code}.`, s.id, user.id]],
    [`INSERT INTO hcs.tariff (schedule_id, item_type, item_code, class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain, note, updated_by)
      SELECT (SELECT id FROM hcs.tariff_schedule WHERE code = $1), item_type, item_code, class_code,
        CASE WHEN $3::int > 0 THEN round(jasa_sarana * $2 / $3) * $3 ELSE round(jasa_sarana * $2) END, CASE WHEN $3::int > 0 THEN round(jasa_medis * $2 / $3) * $3 ELSE round(jasa_medis * $2) END,
        CASE WHEN $3::int > 0 THEN round(jasa_keperawatan * $2 / $3) * $3 ELSE round(jasa_keperawatan * $2) END, CASE WHEN $3::int > 0 THEN round(jasa_lain * $2 / $3) * $3 ELSE round(jasa_lain * $2) END,
        note, $5 FROM hcs.tariff WHERE schedule_id = $4`, [c, f, step, s.id, user.id]],
  ]);
  const item = r[0][0];
  await q(...logQ(user, 'schedule', item.id, 'copy', { from: s.code, adjust_pct: pct }));
  return { item };
}
/* Memberlakukan daftar tarif (hak master.services.tarif.approve). Daftar lama dengan cakupan penjamin sama ditutup sehari sebelumnya. */
export async function activateSchedule(user, id, b) {
  const s = await scheduleOr404(id); draftOnly(s);
  const legal = txt(b.legal_basis, 250) || s.legal_basis;
  if (!legal) throw new WlError('Isi dasar penetapan (nomor SK Direktur / Peraturan Kepala Daerah) sebelum memberlakukan tarif.', 400, { field: 'legal_basis' });
  if (s.is_assumption && !bool(b.confirm_assumption)) throw new WlError('Daftar ini ditandai ASUMSI/simulasi. Konfirmasi bahwa nilainya sudah diganti dengan tarif resmi sebelum diberlakukan.', 400, { code: 'HCS-ASSUMPTION' });
  const n = (await one('SELECT count(*)::int AS n FROM hcs.tariff WHERE schedule_id = $1', [s.id])).n;
  if (!n) throw new WlError('Daftar tarif masih kosong.');
  const clash = await one(`SELECT code FROM hcs.tariff_schedule WHERE status = 'ACTIVE' AND payer_scope = $1 AND effective_from >= $2 AND id <> $3 LIMIT 1`, [s.payer_scope, s.effective_from, s.id]);
  if (clash) throw new WlError(`Sudah ada daftar tarif berlaku (${clash.code}) dengan tanggal mulai sama atau lebih baru untuk penjamin ini.`, 409);
  await tx([
    [`UPDATE hcs.tariff_schedule SET effective_to = ($2::date - 1), updated_at = now() WHERE status = 'ACTIVE' AND payer_scope = $1 AND id <> $3 AND (effective_to IS NULL OR effective_to >= $2::date)`, [s.payer_scope, s.effective_from, s.id]],
    [`UPDATE hcs.tariff_schedule SET status = 'ACTIVE', legal_basis = $2, is_assumption = false, approved_by = $3, approved_at = now(), updated_at = now() WHERE id = $1`, [s.id, legal, user.id]],
    logQ(user, 'schedule', s.id, 'activate', { legal_basis: legal, items: n, was_assumption: s.is_assumption }),
  ]);
  return { ok: true };
}
export async function archiveSchedule(user, id) {
  const s = await scheduleOr404(id);
  if (s.status === 'ARCHIVED') return { ok: true };
  await tx([[`UPDATE hcs.tariff_schedule SET status = 'ARCHIVED', effective_to = COALESCE(effective_to, CASE WHEN status = 'ACTIVE' THEN (now() AT TIME ZONE 'Asia/Jakarta')::date END), updated_at = now() WHERE id = $1`, [s.id]],
    logQ(user, 'schedule', s.id, 'archive', { prev: s.status })]);
  return { ok: true };
}

/* Matriks tarif satu daftar: semua tindakan & layanan aktif, dengan tarif per kelas (bila ada) */
export async function scheduleMatrix(id, { q: s = '', type = '', kind = '', missing = '' } = {}) {
  const sch = await scheduleOr404(id), t = txt(s, 60);
  const items = await q(`WITH items AS (
      SELECT 'TINDAKAN'::text AS item_type, p.code, p.name, p.kind, p.complexity, p.care_settings, p.charge_unit, p.service_code, p.sort_order, p.is_active FROM hcs.procedure p
      UNION ALL SELECT 'LAYANAN', v.code, v.name, v.category, NULL, ARRAY[v.care_setting], v.charge_unit, v.code, v.sort_order, v.is_active FROM hcs.service v)
    SELECT i.*, COALESCE(json_agg(json_build_object('class_code', t.class_code, 'jasa_sarana', t.jasa_sarana, 'jasa_medis', t.jasa_medis, 'jasa_keperawatan', t.jasa_keperawatan,
        'jasa_lain', t.jasa_lain, 'total', t.total, 'note', t.note)) FILTER (WHERE t.id IS NOT NULL), '[]') AS tariffs
    FROM items i LEFT JOIN hcs.tariff t ON t.schedule_id = $1 AND t.item_type = i.item_type AND t.item_code = i.code
    WHERE (i.is_active OR t.id IS NOT NULL) AND ($2 = '' OR i.name ILIKE $3 OR i.code ILIKE $3) AND ($4 = '' OR i.item_type = $4) AND ($5 = '' OR i.kind = $5)
    GROUP BY i.item_type, i.code, i.name, i.kind, i.complexity, i.care_settings, i.charge_unit, i.service_code, i.sort_order, i.is_active
    HAVING ($6 = '' OR ($6 = 'yes' AND count(t.id) = 0) OR ($6 = 'no' AND count(t.id) > 0))
    ORDER BY i.item_type DESC, i.sort_order, i.name LIMIT 3000`, [sch.id, t, `%${t}%`, txt(type, 10), txt(kind, 20), txt(missing, 3)]);
  return { schedule: sch, items };
}
export async function saveTariffItem(user, id, b) {
  const s = await scheduleOr404(id); draftOnly(s);
  const type = b.item_type === 'LAYANAN' ? 'LAYANAN' : 'TINDAKAN', ic = code(b.item_code);
  const tbl = type === 'LAYANAN' ? 'hcs.service' : 'hcs.procedure';
  if (!await one(`SELECT 1 FROM ${tbl} WHERE code = $1`, [ic])) throw new WlError(`${type === 'LAYANAN' ? 'Layanan' : 'Tindakan'} ${ic} tidak ditemukan.`, 404);
  const rows = Array.isArray(b.rows) ? b.rows : [];
  const ops = [];
  for (const r of rows) {
    if (!CLASS_CODES.includes(r.class_code)) throw new WlError(`Kelas ${r.class_code} tidak dikenal.`);
    const empty = COMPONENTS.every(([k]) => r[k] === '' || r[k] == null);
    if (empty) { ops.push([`DELETE FROM hcs.tariff WHERE schedule_id = $1 AND item_type = $2 AND item_code = $3 AND class_code = $4`, [s.id, type, ic, r.class_code]]); continue; }
    const vals = COMPONENTS.map(([k]) => money(r[k] === '' ? 0 : r[k]));
    ops.push([`INSERT INTO hcs.tariff (schedule_id, item_type, item_code, class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain, note, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (schedule_id, item_type, item_code, class_code)
      DO UPDATE SET jasa_sarana = $5, jasa_medis = $6, jasa_keperawatan = $7, jasa_lain = $8, note = $9, updated_by = $10, updated_at = now()`,
    [s.id, type, ic, r.class_code, ...vals, txt(r.note, 200), user.id]]);
  }
  if (!ops.length) throw new WlError('Tidak ada perubahan tarif.');
  ops.push(logQ(user, 'tariff', `${s.id}:${type}:${ic}`, 'save', { rows }));
  await tx(ops);
  return { ok: true };
}
/* Isi kelas yang masih kosong dari kelas acuan dengan faktor kelas (hanya sel kosong; nilai yang sudah ada tidak ditimpa) */
export async function fillClasses(user, id) {
  const s = await scheduleOr404(id); draftOnly(s);
  const st = await getSetting(), base = st.base_class;
  const [procs, svcs, tariffs] = await Promise.all([
    q('SELECT code, care_settings FROM hcs.procedure WHERE is_active'), q(`SELECT code FROM hcs.service WHERE is_active AND care_setting = 'RI' AND category <> 'INTENSIF'`),
    q('SELECT item_type, item_code, class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain FROM hcs.tariff WHERE schedule_id = $1', [s.id]),
  ]);
  const have = new Map(tariffs.map(t => [`${t.item_type}|${t.item_code}|${t.class_code}`, t]));
  const rows = [];
  const add = (type, ic, classes) => {
    const ref = have.get(`${type}|${ic}|${base}`) || have.get(`${type}|${ic}|NONE`);
    if (!ref) return;
    const refFactor = st.class_factor[have.has(`${type}|${ic}|${base}`) ? base : 'NONE'] || 1;
    for (const c of classes) if (!have.has(`${type}|${ic}|${c}`)) rows.push({ type, ic, c, ...scaleClass(ref, (st.class_factor[c] || 1) / refFactor, st.rounding) });
  };
  // Tindakan: kelas sesuai setting (RJ/IGD → non-kelas, RI → kelas rawat; campuran → keduanya)
  for (const p of procs) add('TINDAKAN', p.code, classesFor(p.care_settings));
  // Layanan rawat inap nonintensif (akomodasi, bedah, kamar bersalin) ikut dilengkapi per kelas; intensif tetap non-kelas
  for (const v of svcs) add('LAYANAN', v.code, CLASS_CODES.filter(c => c !== 'NONE'));
  if (!rows.length) return { filled: 0 };
  await tx([[`INSERT INTO hcs.tariff (schedule_id, item_type, item_code, class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain, note, updated_by)
    SELECT $1, x.t, x.c, x.k, x.js, x.jm, x.jk, x.jl, 'Dihitung dari faktor kelas', $3 FROM jsonb_to_recordset($2::jsonb) AS x(t text, c text, k text, js numeric, jm numeric, jk numeric, jl numeric) ON CONFLICT DO NOTHING`,
  [s.id, JSON.stringify(rows.map(r => ({ t: r.type, c: r.ic, k: r.c, js: r.jasa_sarana, jm: r.jasa_medis, jk: r.jasa_keperawatan, jl: r.jasa_lain }))), user.id]],
  logQ(user, 'schedule', s.id, 'fill_classes', { filled: rows.length, base })]);
  return { filled: rows.length };
}
export async function scheduleLog(id) {
  return q(`SELECT l.at, l.action, l.entity, l.entity_key, l.detail, u.nama AS actor FROM hcs.log l LEFT JOIN users u ON u.id = l.actor_id
    WHERE (l.entity = 'schedule' AND l.entity_key = $1) OR (l.entity = 'tariff' AND l.entity_key LIKE $1 || ':%')
    ORDER BY l.at DESC LIMIT 200`, [String(id)]);
}

/* ---------- Estimasi biaya (hak pasien atas informasi biaya — STARKES bab HPK) ---------- */
export async function resolveTariffs({ items = [], class_code = 'NONE', payer = 'UMUM', on = null, cito = false }) {
  const st = await getSetting(), day = date(on) || today();
  const cls = CLASS_CODES.includes(class_code) ? class_code : 'NONE';
  const sch = await one(`SELECT id, code, name, legal_basis, payer_scope FROM hcs.tariff_schedule WHERE (status = 'ACTIVE' OR (status = 'ARCHIVED' AND approved_at IS NOT NULL)) AND payer_scope = ANY($1::text[])
      AND effective_from <= $2 AND (effective_to IS NULL OR effective_to >= $2) ORDER BY (payer_scope = $3) DESC, effective_from DESC LIMIT 1`,
  [[pick(payer, PAYER_SCOPES, 'UMUM'), 'UMUM'], day, pick(payer, PAYER_SCOPES, 'UMUM')]);
  const lines = [];
  if (!Array.isArray(items)) throw new WlError('Daftar item estimasi tidak valid.');
  if (items.length > 100) throw new WlError('Estimasi maksimal 100 item. Pisahkan menjadi beberapa estimasi.', 400, { code: 'HCS-LIMIT' });
  for (const it of items) {
    const type = it.item_type === 'LAYANAN' ? 'LAYANAN' : 'TINDAKAN', ic = code(it.item_code), qty = Math.max(1, Math.floor(Number(it.qty)) || 1);
    if (qty > 365) throw new WlError(`Jumlah ${ic} melebihi batas 365 per item.`, 400, { code: 'HCS-LIMIT', field: 'qty' });
    const meta = type === 'LAYANAN' ? await one('SELECT code, name, charge_unit, NULL::boolean AS cito_allowed FROM hcs.service WHERE code = $1', [ic])
      : await one('SELECT code, name, charge_unit, cito_allowed FROM hcs.procedure WHERE code = $1', [ic]);
    if (!meta) { lines.push({ item_type: type, item_code: ic, name: ic, qty, class_used: null, cito: false, unit_price: null, subtotal: null, components: null }); continue; }
    const t = sch ? await one(`SELECT class_code, jasa_sarana, jasa_medis, jasa_keperawatan, jasa_lain, total FROM hcs.tariff WHERE schedule_id = $1 AND item_type = $2 AND item_code = $3
        AND class_code = ANY($4::text[]) ORDER BY (class_code = $5) DESC LIMIT 1`, [sch.id, type, ic, [cls, 'NONE'], cls]) : null;
    const citoOn = !!(it.cito ?? cito) && type === 'TINDAKAN' && meta.cito_allowed !== false;
    const unit = t ? Number(t.total) * (citoOn ? 1 + st.cito_pct / 100 : 1) : null;
    lines.push({ item_type: type, item_code: ic, name: meta.name, charge_unit: meta.charge_unit, qty, class_used: t?.class_code || null, cito: citoOn,
      unit_price: unit == null ? null : roundTo(unit, 1), subtotal: unit == null ? null : roundTo(unit * qty, 1),
      components: t ? Object.fromEntries(COMPONENTS.map(([k]) => [k, Number(t[k]) * qty * (citoOn ? 1 + st.cito_pct / 100 : 1)])) : null });
  }
  return { schedule: sch, class_code: cls, date: day, lines, total: lines.reduce((a, l) => a + (l.subtotal || 0), 0), missing: lines.filter(l => l.subtotal == null).length,
    cito_pct: st.cito_pct, disclaimer: st.estimate_disclaimer };
}
export async function searchItems({ q: s = '' }) {
  const t = txt(s, 60);
  if (t.length < 2) return [];
  return q(`(SELECT 'TINDAKAN' AS item_type, code, name, kind AS category, charge_unit FROM hcs.procedure WHERE is_active AND (name ILIKE $1 OR code ILIKE $1 OR EXISTS (SELECT 1 FROM unnest(icd9cm) x WHERE x ILIKE $1)) ORDER BY sort_order, name LIMIT 20)
    UNION ALL (SELECT 'LAYANAN', code, name, category, charge_unit FROM hcs.service WHERE is_active AND (name ILIKE $1 OR code ILIKE $1) ORDER BY sort_order, name LIMIT 10)`, [`%${t}%`]);
}

function diff(before, after) {
  const out = {};
  for (const [k, v] of Object.entries(after)) { const b = before?.[k]; if (JSON.stringify(b ?? null) !== JSON.stringify(v ?? null)) out[k] = [b ?? null, v ?? null]; }
  return out;
}
