import 'server-only';
import { q, one, tx } from './db';
import { auditQ, outboxQ, RwmError } from './rwm';
import { todayJakarta } from './registration';

/* ===== SIMKAR v2 — kapasitas & SK, verifikasi fisik, klasifikasi bed, staging workbook, tinjauan selisih =====
   Melengkapi modul Bed Management (rwm); tidak mengubah alur status/reservasi/transfer yang sudah ada.
   Prinsip blueprint: kapasitas SK ≠ fisik ≠ operasional; selisih dicatat & ditinjau manusia, tidak diputus otomatis. */

export const KIND = { regular: 'Reguler', extra: 'Tambahan (extra)', transit: 'Transit', temporary: 'Sementara', renovation: 'Renovasi / ditutup' };
export const BED_CLASS = { STANDARD: 'Standar SK', EXTRA: 'Tambahan', TRANSIT: 'Transit', TEMPORARY: 'Sementara' };
export const VERIFY_RESULT = { valid: 'Valid & layak pakai', tidak_layak: 'Ada, tidak layak pakai', tidak_ditemukan: 'Tidak ditemukan' };
export const REVIEW = { ditinjau: 'Sedang ditinjau', diterima: 'Diterima (dengan alasan)', diselesaikan: 'Sudah diselesaikan' };

const txt = (v, n = 200) => String(v ?? '').trim().slice(0, n);
const int = v => (v === '' || v == null ? null : Number.isInteger(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);
const isoDate = v => (v && /^\d{4}-\d{2}-\d{2}$/.test(String(v)) ? String(v) : null);
const nz = v => v ?? 0;

/* ---------- ringkasan kapasitas ---------- */
const WARD_STATS = `SELECT w.ward_id, w.code, w.name, w.care_type, f.level, bd.name AS building_name,
    COUNT(b.bed_id)::int AS beds,
    COUNT(b.bed_id) FILTER (WHERE b.verified_at IS NOT NULL)::int AS verified,
    COUNT(b.bed_id) FILTER (WHERE b.bed_class = 'EXTRA')::int AS extra,
    COUNT(b.bed_id) FILTER (WHERE b.bed_class = 'TRANSIT')::int AS transit,
    COUNT(b.bed_id) FILTER (WHERE b.bed_class = 'TEMPORARY')::int AS temporary,
    COUNT(b.bed_id) FILTER (WHERE b.status = 'closed' OR NOT b.is_operational)::int AS closed,
    COUNT(b.bed_id) FILTER (WHERE b.is_operational AND b.status NOT IN ('closed','maintenance'))::int AS operational,
    COUNT(b.bed_id) FILTER (WHERE b.status = 'available' AND b.is_operational)::int AS available,
    COUNT(b.bed_id) FILTER (WHERE b.status = 'occupied')::int AS occupied
  FROM rwm.ward w JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
  LEFT JOIN rwm.room r ON r.ward_id = w.ward_id AND r.is_active LEFT JOIN rwm.bed b ON b.room_id = r.room_id
  WHERE w.is_active AND f.is_active AND bd.is_active GROUP BY w.ward_id, f.level, bd.name, bd.sort_order ORDER BY bd.sort_order, bd.name, f.level, w.name`;

export async function capacitySummary() {
  const [lines, sys, sk] = await Promise.all([
    one(`SELECT COALESCE(SUM(sk_count) FILTER (WHERE kind <> 'renovation'), 0)::int AS sk_open, COALESCE(SUM(sk_count), 0)::int AS sk,
      COALESCE(SUM(real_count), 0)::int AS real, COALESCE(SUM(real_count) FILTER (WHERE kind = 'transit'), 0)::int AS transit,
      COALESCE(SUM(sk_count) FILTER (WHERE kind = 'renovation'), 0)::int AS renovation, COUNT(*) FILTER (WHERE ward_id IS NULL AND kind <> 'renovation')::int AS unmapped
      FROM rwm.capacity_line WHERE is_active`),
    one(`SELECT COUNT(*)::int AS beds, COUNT(*) FILTER (WHERE b.verified_at IS NOT NULL)::int AS verified, COUNT(*) FILTER (WHERE b.bed_class = 'EXTRA')::int AS extra,
      COUNT(*) FILTER (WHERE b.bed_class = 'TRANSIT')::int AS transit, COUNT(*) FILTER (WHERE b.bed_class = 'TEMPORARY')::int AS temporary,
      COUNT(*) FILTER (WHERE b.is_operational AND b.status NOT IN ('closed','maintenance'))::int AS operational
      FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = r.ward_id WHERE r.is_active AND w.is_active`),
    one(`SELECT COALESCE(SUM(total_tt), 0)::int AS total, COUNT(*)::int AS n FROM rwm.capacity_sk
      WHERE is_active AND effective_from <= $1::date AND (effective_to IS NULL OR effective_to >= $1::date)`, [todayJakarta()]),
  ]);
  return { lines, system: sys, sk_active: sk };
}

export async function overview() {
  const [lines, wards, sks, reviews, last, sum] = await Promise.all([
    q(`SELECT cl.*, w.name AS ward_name, w.code AS ward_code, sk.document_no, u.nama AS updated_by_nama FROM rwm.capacity_line cl
       LEFT JOIN rwm.ward w ON w.ward_id = cl.ward_id LEFT JOIN rwm.capacity_sk sk ON sk.sk_id = cl.sk_id LEFT JOIN users u ON u.id = cl.updated_by
       WHERE cl.is_active ORDER BY cl.sort_order, cl.unit_name, cl.line_name`),
    q(WARD_STATS),
    q(`SELECT s.*, u.nama AS created_by_nama FROM rwm.capacity_sk s LEFT JOIN users u ON u.id = s.created_by ORDER BY s.is_active DESC, s.effective_from DESC`),
    q(`SELECT r.*, u.nama AS actor_nama FROM rwm.capacity_review r LEFT JOIN users u ON u.id = r.actor_id`),
    one(`SELECT snapshot_id, sheet_name, label_date, date_flag, resume, summary, imported_at FROM rwm.simkar_snapshot
       WHERE date_flag = 'ok' ORDER BY label_date DESC NULLS LAST, imported_at DESC LIMIT 1`),
    capacitySummary(),
  ]);
  const issues = computeIssues(lines, wards, sks, last, reviews);
  return { lines, wards, sks, issues, last, summary: sum, kinds: KIND, classes: BED_CLASS, review_status: REVIEW, today: todayJakarta() };
}

/* Selisih dihitung dari data terkini; kunci memuat nilai sehingga bila angka berubah, tinjauan lama tidak berlaku lagi. */
function computeIssues(lines, wards, sks, last, reviews) {
  const out = [];
  const add = (code, level, ref, sig, title, detail, extra = {}) => out.push({ key: `${code}:${ref}:${sig}`, code, level, ref, title, detail, ...extra });
  for (const l of lines) {
    const where = { unit: l.unit_name, line: l.line_name, line_id: l.line_id };
    if (l.kind === 'renovation') add('RENOVASI', 'info', l.line_id, `${l.sk_count}`, `${nz(l.sk_count)} TT SK sedang renovasi/ditutup`, 'Validasi status, periode penutupan, dan referensi persetujuan. Renovasi dicatat sebagai bed berstatus Ditutup, bukan jenis bed.', where);
    else if (l.kind === 'transit') add('TRANSIT', 'info', l.line_id, `${l.real_count}`, `${nz(l.real_count)} TT transit tercatat sebagai angka`, 'Modelkan transit sebagai lokasi & bed individual (klasifikasi Transit) dengan masa aktif dan dasar persetujuan; dilaporkan terpisah dari TT reguler.', where);
    else if (l.sk_count == null) add('SK_KOSONG', 'warn', l.line_id, `${l.real_count}`, `Jumlah SK kosong (real ${nz(l.real_count)} TT)`, 'Sel kosong di sumber tidak dianggap nol. Tetapkan dasar SK atau klasifikasikan sebagai tambahan/sementara.', where);
    else if (l.sk_count === 0 && nz(l.real_count) > 0) add('DI_LUAR_SK', 'warn', l.line_id, `${l.real_count}`, `${l.real_count} TT real di luar SK`, 'SK 0 tetapi ada bed fisik. Tentukan dasar aktivasi (tambahan/sementara) dan statusnya.', where);
    else if (l.real_count != null && l.sk_count !== l.real_count) add('SELISIH', 'warn', l.line_id, `${l.sk_count}/${l.real_count}`, `SK ${l.sk_count} vs real ${l.real_count} (${l.real_count - l.sk_count > 0 ? '+' : ''}${l.real_count - l.sk_count})`, 'Telusuri selisih per bed: bed tambahan, bed ditutup, atau salah catat.', where);
  }
  const unmapped = lines.filter(l => !l.ward_id && l.kind !== 'renovation');
  if (unmapped.length) add('BELUM_DIPETAKAN', 'info', 'global', `${unmapped.length}`, `${unmapped.length} rincian belum ditautkan ke ruangan`, `Tautkan di tab Rincian kapasitas agar TT real dapat dibandingkan dengan bed di Master Lokasi: ${unmapped.slice(0, 8).map(l => `${l.unit_name} › ${l.line_name}`).join(', ')}${unmapped.length > 8 ? `, dan ${unmapped.length - 8} lainnya` : ''}.`);
  const byWard = new Map();
  for (const l of lines) if (l.ward_id && l.kind !== 'renovation') byWard.set(l.ward_id, [...(byWard.get(l.ward_id) || []), l]);
  for (const w of wards) {
    const ls = byWard.get(w.ward_id); const where = { ward_id: w.ward_id, ward: w.name };
    if (ls) {
      const real = ls.reduce((n, l) => n + nz(l.real_count), 0);
      if (real !== w.beds) add('FISIK_BEDA', 'warn', w.ward_id, `${real}/${w.beds}`, `Workbook ${real} TT, Master Lokasi ${w.beds} bed`, `Rincian: ${ls.map(l => `${l.unit_name} › ${l.line_name}`).join(', ')}. Lengkapi atau koreksi daftar bed individual sampai sesuai hasil inventarisasi.`, where);
    }
  }
  const unv = wards.filter(w => w.beds && w.verified < w.beds), nb = unv.reduce((n, w) => n + w.beds - w.verified, 0);
  if (nb) add('BELUM_VERIFIKASI', 'info', 'global', `${nb}/${unv.length}`, `${nb} bed di ${unv.length} ruangan belum diverifikasi fisik`, 'Kepala ruang/tim inventarisasi memverifikasi setiap bed (ada, layak pakai, label/QR) di tab Verifikasi bed sebelum dihitung sebagai kapasitas fisik terverifikasi.');
  const today = todayJakarta();
  const act = sks.filter(s => s.is_active && String(s.effective_from).slice(0, 10) <= today && (!s.effective_to || String(s.effective_to).slice(0, 10) >= today));
  const skSum = lines.reduce((n, l) => n + nz(l.sk_count), 0);
  if (!act.length) add('SK_BELUM_ADA', 'warn', 'global', '', 'Belum ada dokumen SK kapasitas aktif', 'Daftarkan SK Direktur yang berlaku (nomor, tanggal berlaku, jumlah TT) agar TT SK dapat ditelusuri ke dokumen resmi.');
  else { const t = act.reduce((n, s) => n + nz(s.total_tt), 0); if (t && t !== skSum) add('TOTAL_SK', 'warn', 'global', `${t}/${skSum}`, `Total SK aktif ${t} TT ≠ jumlah rincian ${skSum} TT`, 'Cocokkan lampiran SK dengan rincian per unit.'); }
  const rs = last?.resume?.sk;
  if (rs != null && rs !== skSum) add('RESUME_BEDA', 'warn', 'global', `${rs}/${skSum}`, `Resume workbook ${rs} TT SK ≠ jumlah rincian ${skSum} TT`, `Sheet ${last.sheet_name}: subtotal yang kosong/tidak konsisten (mis. Peristi Ibu) perlu diverifikasi.`);
  const rev = new Map(reviews.map(r => [r.issue_key, r]));
  const rank = { warn: 0, info: 1 };
  return out.sort((a, b) => rank[a.level] - rank[b.level]).map(i => ({ ...i, review: rev.get(i.key) || null }));
}

/* ---------- master rincian kapasitas ---------- */
export async function saveLine(user, b) {
  const unit = txt(b.unit_name, 80).toUpperCase(), name = txt(b.line_name, 120);
  if (!unit || !name) throw new RwmError('Unit dan nama rincian wajib diisi.', 400, { field: !unit ? 'unit_name' : 'line_name' });
  const sk = int(b.sk_count), real = int(b.real_count);
  if (Number.isNaN(sk) || Number.isNaN(real)) throw new RwmError('Jumlah TT harus bilangan bulat ≥ 0 atau dikosongkan.', 400);
  const kind = KIND[b.kind] ? b.kind : 'regular';
  const vals = [unit, name, sk, real, kind, txt(b.note, 500), b.ward_id || null, b.sk_id || null, Number(b.sort_order) || 0, user.id];
  try {
    if (b.line_id) {
      const old = await one('SELECT * FROM rwm.capacity_line WHERE line_id = $1', [b.line_id]);
      if (!old) throw new RwmError('Rincian tidak ditemukan.', 404);
      await tx([[`UPDATE rwm.capacity_line SET unit_name = $1, line_name = $2, sk_count = $3, real_count = $4, kind = $5, note = $6, ward_id = $7, sk_id = $8, sort_order = $9,
          updated_by = $10, updated_at = now() WHERE line_id = $11`, [...vals, b.line_id]],
        auditQ(user.id, 'CAPACITY_LINE_UPDATE', 'capacity_line', b.line_id, { detail: { before: pick(old), after: { sk_count: sk, real_count: real, kind, ward_id: b.ward_id || null } } })]);
      return { line_id: b.line_id };
    }
    const r = await one(`INSERT INTO rwm.capacity_line (unit_name, line_name, sk_count, real_count, kind, note, ward_id, sk_id, sort_order, updated_by, updated_at, source)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now(), 'Input manual') RETURNING line_id`, vals);
    await tx([auditQ(user.id, 'CAPACITY_LINE_CREATE', 'capacity_line', r.line_id, { detail: { unit, name, sk, real, kind } })]);
    return r;
  } catch (e) { if (e.code === '23505') throw new RwmError('Rincian dengan nama yang sama sudah ada di unit ini.', 409); throw e; }
}
const pick = o => ({ sk_count: o.sk_count, real_count: o.real_count, kind: o.kind, ward_id: o.ward_id });

export async function setLineWard(user, lineId, wardId) {
  await tx([[`UPDATE rwm.capacity_line SET ward_id = $2, updated_by = $3, updated_at = now() WHERE line_id = $1`, [lineId, wardId || null, user.id]],
    auditQ(user.id, 'CAPACITY_LINE_MAP', 'capacity_line', lineId, { detail: { ward_id: wardId || null } })]);
}
export async function deactivateLine(user, lineId, reason) {
  if (txt(reason).length < 5) throw new RwmError('Tuliskan alasan penonaktifan (min. 5 karakter).', 400, { field: 'reason' });
  await tx([[`UPDATE rwm.capacity_line SET is_active = false, updated_by = $2, updated_at = now() WHERE line_id = $1`, [lineId, user.id]],
    auditQ(user.id, 'CAPACITY_LINE_DEACTIVATE', 'capacity_line', lineId, { detail: { reason: txt(reason, 300) } })]);
}

/* ---------- registri SK ---------- */
export async function saveSk(user, b) {
  const no = txt(b.document_no, 80), from = isoDate(b.effective_from), to = isoDate(b.effective_to), total = int(b.total_tt);
  if (!no) throw new RwmError('Nomor SK wajib diisi.', 400, { field: 'document_no' });
  if (!from) throw new RwmError('Tanggal mulai berlaku wajib diisi.', 400, { field: 'effective_from' });
  if (to && to < from) throw new RwmError('Tanggal akhir berlaku tidak boleh sebelum tanggal mulai.', 400, { field: 'effective_to' });
  if (Number.isNaN(total)) throw new RwmError('Jumlah TT harus bilangan bulat ≥ 0.', 400, { field: 'total_tt' });
  const vals = [no, txt(b.title), isoDate(b.sk_date), from, to, total, txt(b.attachment_ref, 300), txt(b.note, 1000), b.is_active !== false, user.id];
  try {
    if (b.sk_id) {
      await tx([[`UPDATE rwm.capacity_sk SET document_no = $1, title = $2, sk_date = $3, effective_from = $4, effective_to = $5, total_tt = $6, attachment_ref = $7, note = $8,
          is_active = $9, updated_by = $10, updated_at = now() WHERE sk_id = $11`, [...vals, b.sk_id]], auditQ(user.id, 'CAPACITY_SK_UPDATE', 'capacity_sk', b.sk_id, { detail: { document_no: no, total_tt: total } })]);
      return { sk_id: b.sk_id };
    }
    const r = await one(`INSERT INTO rwm.capacity_sk (document_no, title, sk_date, effective_from, effective_to, total_tt, attachment_ref, note, is_active, created_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING sk_id`, vals);
    await tx([auditQ(user.id, 'CAPACITY_SK_CREATE', 'capacity_sk', r.sk_id, { detail: { document_no: no, total_tt: total } })]);
    return r;
  } catch (e) { if (e.code === '23505') throw new RwmError('Nomor SK sudah terdaftar.', 409, { field: 'document_no' }); throw e; }
}

/* ---------- tinjauan selisih ---------- */
export async function review(user, b) {
  const key = txt(b.key, 200), status = b.status, note = txt(b.note, 1000);
  if (!key) throw new RwmError('Kunci temuan tidak valid.', 400);
  if (status === 'buka') { await q('DELETE FROM rwm.capacity_review WHERE issue_key = $1', [key]); return; }
  if (!REVIEW[status]) throw new RwmError('Status tinjauan tidak valid.', 400);
  if (status !== 'ditinjau' && note.length < 10) throw new RwmError('Tuliskan dasar keputusan/penyelesaian (min. 10 karakter).', 400, { field: 'note' });
  await tx([[`INSERT INTO rwm.capacity_review (issue_key, status, note, actor_id) VALUES ($1,$2,$3,$4)
      ON CONFLICT (issue_key) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note, actor_id = EXCLUDED.actor_id, updated_at = now()`, [key, status, note, user.id]],
    auditQ(user.id, 'CAPACITY_REVIEW', 'capacity_review', null, { detail: { key, status } })]);
}

/* ---------- staging workbook ---------- */
const FLAGS = new Set(['ok', 'masa_depan', 'tidak_valid', 'tanpa_tanggal', 'format_lain']);
export async function importWorkbook(user, b) {
  const sheets = Array.isArray(b.sheets) ? b.sheets.slice(0, 120) : [];
  if (!sheets.length) throw new RwmError('Tidak ada sheet yang dipilih.', 400);
  let inserted = 0, duplicate = 0;
  for (const s of sheets) {
    const lines = (Array.isArray(s.lines) ? s.lines : []).slice(0, 400);
    const snap = await one(`INSERT INTO rwm.simkar_snapshot (file_name, sheet_name, label_date, date_flag, content_hash, summary, resume, line_count, imported_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (sheet_name, content_hash) DO NOTHING RETURNING snapshot_id`,
      [txt(b.file_name), txt(s.sheet, 80), isoDate(s.date), FLAGS.has(s.flag) ? s.flag : 'tanpa_tanggal', txt(s.hash, 16) || '0',
        JSON.stringify(s.summary || {}), JSON.stringify(s.resume || {}), lines.length, user.id]);
    if (!snap) { duplicate++; continue; }
    inserted++;
    if (lines.length) await q(`INSERT INTO rwm.simkar_row (snapshot_id, source_row, unit_name, line_name, kind, sk_count, real_count, occupied, utils, note)
      SELECT $1, x.row, left(x.unit, 80), left(x.label, 120), CASE WHEN x.kind IN ('regular','transit','renovation') THEN x.kind ELSE 'regular' END, x.sk, x.real, COALESCE(x.occupied, 0), COALESCE(x.utils, '[]'), left(COALESCE(x.note, ''), 500)
      FROM jsonb_to_recordset($2::jsonb) AS x(row int, unit text, label text, kind text, sk numeric, real numeric, occupied numeric, utils jsonb, note text)`,
      [snap.snapshot_id, JSON.stringify(lines)]);
  }
  await tx([auditQ(user.id, 'SIMKAR_IMPORT', 'simkar_snapshot', null, { detail: { file: txt(b.file_name), sheets: sheets.length, inserted, duplicate } })]);
  return { inserted, duplicate };
}

export const snapshots = () => q(`SELECT s.snapshot_id, s.file_name, s.sheet_name, s.label_date::text AS label_date, s.date_flag, s.summary, s.resume, s.line_count, s.imported_at, u.nama AS imported_by_nama
  FROM rwm.simkar_snapshot s LEFT JOIN users u ON u.id = s.imported_by ORDER BY s.label_date DESC NULLS LAST, s.sheet_name`);
export async function snapshotDetail(id) {
  const s = await one(`SELECT s.*, s.label_date::text AS label_date FROM rwm.simkar_snapshot s WHERE snapshot_id = $1`, [id]);
  if (!s) throw new RwmError('Snapshot tidak ditemukan.', 404);
  return { ...s, rows: await q('SELECT * FROM rwm.simkar_row WHERE snapshot_id = $1 ORDER BY source_row NULLS LAST, row_id', [id]) };
}

/* Jadikan snapshot sebagai baseline rincian: rincian baru disisipkan; rincian yang pernah diubah admin (updated_by terisi) tidak ditimpa. */
export async function applyBaseline(user, id) {
  const s = await snapshotDetail(id);
  if (s.date_flag !== 'ok') throw new RwmError('Hanya snapshot bertanggal valid yang dapat dijadikan baseline. Konfirmasi tanggal sheet terlebih dulu.', 409);
  let added = 0, updated = 0, kept = 0;
  for (const [i, r] of s.rows.entries()) {
    const sk = r.sk_count == null ? null : Math.round(Number(r.sk_count)), real = r.real_count == null ? null : Math.round(Number(r.real_count));
    const cur = await one('SELECT line_id, updated_by, sk_count, real_count FROM rwm.capacity_line WHERE unit_name = $1 AND line_name = $2', [r.unit_name, r.line_name]);
    if (!cur) {
      await q(`INSERT INTO rwm.capacity_line (unit_name, line_name, sk_count, real_count, kind, sort_order, source, source_row) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [r.unit_name, r.line_name, sk, real, r.kind, 5000 + i, `Workbook SIMKAR · ${s.sheet_name}`, r.source_row]); added++;
    } else if (cur.updated_by) kept++;
    else if (cur.sk_count !== sk || cur.real_count !== real) {
      await q(`UPDATE rwm.capacity_line SET sk_count = $2, real_count = $3, source = $4, source_row = $5 WHERE line_id = $1`, [cur.line_id, sk, real, `Workbook SIMKAR · ${s.sheet_name}`, r.source_row]); updated++;
    }
  }
  await tx([auditQ(user.id, 'SIMKAR_BASELINE', 'simkar_snapshot', id, { detail: { sheet: s.sheet_name, added, updated, kept } })]);
  return { added, updated, kept };
}

/* ---------- verifikasi fisik & klasifikasi bed ---------- */
export const bedsOfWard = wardId => q(`SELECT b.bed_id, b.code, b.label, b.status, b.bed_class, b.class_from::text AS class_from, b.class_to::text AS class_to, b.class_ref,
    b.verified_at, b.is_operational, r.code AS room_code, u.nama AS verified_by_nama,
    (SELECT v.result FROM rwm.bed_verification v WHERE v.bed_id = b.bed_id ORDER BY v.verified_at DESC LIMIT 1) AS last_result,
    (SELECT v.verified_at FROM rwm.bed_verification v WHERE v.bed_id = b.bed_id ORDER BY v.verified_at DESC LIMIT 1) AS last_at
  FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id LEFT JOIN users u ON u.id = b.verified_by
  WHERE r.ward_id = $1 AND r.is_active ORDER BY r.sort_order, r.code, b.sort_order, b.code`, [wardId]);

export async function verifyBeds(user, b) {
  const ids = (Array.isArray(b.bed_ids) ? b.bed_ids : [b.bed_id]).filter(Boolean).slice(0, 300);
  const result = VERIFY_RESULT[b.result] ? b.result : null;
  if (!ids.length || !result) throw new RwmError('Pilih bed dan hasil verifikasi.', 400);
  const note = txt(b.note, 500);
  if (result !== 'valid' && note.length < 5) throw new RwmError('Tuliskan temuan (min. 5 karakter) untuk bed yang tidak valid.', 400, { field: 'note' });
  const ck = b.checklist && typeof b.checklist === 'object' ? b.checklist : {};
  const qs = [];
  for (const id of ids) {
    qs.push([`INSERT INTO rwm.bed_verification (bed_id, result, checklist, note, verified_by) VALUES ($1,$2,$3,$4,$5)`, [id, result, JSON.stringify(ck), note, user.id]],
      [`UPDATE rwm.bed SET verified_at = CASE WHEN $2 = 'valid' THEN now() ELSE NULL END, verified_by = $3 WHERE bed_id = $1`, [id, result, user.id]],
      auditQ(user.id, 'BED_VERIFY', 'bed', id, { detail: { result } }), outboxQ('BedVerified', id, user.id, { bed_id: id, result }));
  }
  await tx(qs);
  return { n: ids.length };
}

export async function classifyBed(user, bedId, b) {
  const cls = BED_CLASS[b.bed_class] ? b.bed_class : null;
  if (!cls) throw new RwmError('Klasifikasi bed tidak valid.', 400);
  const from = isoDate(b.class_from), to = isoDate(b.class_to), ref = txt(b.class_ref, 300);
  if (cls !== 'STANDARD' && ref.length < 3) throw new RwmError('Bed tambahan/transit/sementara wajib memiliki dasar aktivasi (nomor persetujuan/SK/nota dinas).', 400, { field: 'class_ref' });
  if (cls === 'TEMPORARY' && !to) throw new RwmError('Bed sementara wajib memiliki tanggal akhir berlaku.', 400, { field: 'class_to' });
  if (from && to && to < from) throw new RwmError('Tanggal akhir tidak boleh sebelum tanggal mulai.', 400, { field: 'class_to' });
  const old = await one('SELECT bed_class FROM rwm.bed WHERE bed_id = $1', [bedId]);
  if (!old) throw new RwmError('Bed tidak ditemukan.', 404);
  await tx([[`UPDATE rwm.bed SET bed_class = $2, class_from = $3, class_to = $4, class_ref = $5, version = version + 1 WHERE bed_id = $1`, [bedId, cls, from, to, cls === 'STANDARD' ? (ref || null) : ref]],
    auditQ(user.id, 'BED_CLASSIFY', 'bed', bedId, { detail: { before: old.bed_class, after: cls, from, to, ref } }), outboxQ('BedClassChanged', bedId, user.id, { bed_id: bedId, bed_class: cls, effective_from: from, effective_to: to })]);
}
