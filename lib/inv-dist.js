import 'server-only';
import { randomBytes } from 'node:crypto';
import { q, one, tx } from './db';
import { today, fefoPlan, parRequest, edTier, binCompare, round2 } from './inv-calc';
import { getSettings, auditQ, assertLoc, allowedLocations, txt, num, uid, isUuid, newId, bad } from './inv';

/* SIM-Farmasi — distribusi internal Gudang → Depo (REQUESTED → PICKING → PACKED → IN_TRANSIT → RECEIVED) dengan picking FEFO berurut rak,
   manifest QR, pindai ganda (keluar & terima), lokasi virtual TRANSIT, selisih diselesaikan (retur/hapus); serta recall per nomor batch. */

const REASON_MIN = 5;

/* ---------- Transfer ---------- */
const TF_SQL = `SELECT t.id, t.number, t.status, t.cito, t.source, t.note, t.requested_at, t.picking_at, t.packed_at, t.shipped_at, t.received_at, t.discrepancy, t.cancel_reason, t.from_loc, t.to_loc,
    fl.code AS from_code, fl.name AS from_name, tl.code AS to_code, tl.name AS to_name, ru.nama AS requested_by_name, t.requested_by, su.nama AS shipped_by_name, t.shipped_by, rv.nama AS received_by_name, t.received_by`;
const TF_FROM = `FROM inv.transfer t JOIN inv.location fl ON fl.id = t.from_loc JOIN inv.location tl ON tl.id = t.to_loc LEFT JOIN users ru ON ru.id = t.requested_by LEFT JOIN users su ON su.id = t.shipped_by LEFT JOIN users rv ON rv.id = t.received_by`;
export async function listTransfers({ status = '', loc = '', open = false } = {}) {
  return q(`${TF_SQL}, (SELECT count(*)::int FROM inv.transfer_line l WHERE l.transfer_id = t.id) AS lines,
      (SELECT count(*)::int FROM inv.transfer_pick k WHERE k.transfer_id = t.id AND k.resolution IS NULL AND k.qty_received IS NOT NULL AND k.qty_received < k.qty) AS unresolved
    ${TF_FROM} WHERE ($1 = '' OR t.status = $1) AND ($2::uuid IS NULL OR t.from_loc = $2::uuid OR t.to_loc = $2::uuid) AND (NOT $3 OR t.status IN ('REQUESTED', 'PICKING', 'PACKED', 'IN_TRANSIT') OR EXISTS
      (SELECT 1 FROM inv.transfer_pick k WHERE k.transfer_id = t.id AND k.resolution IS NULL AND k.qty_received IS NOT NULL AND k.qty_received < k.qty))
    ORDER BY t.cito DESC, t.requested_at DESC LIMIT 120`, [txt(status, 10), isUuid(loc) ? loc : null, !!open]);
}
export async function getTransfer(id) {
  const t = await one(`${TF_SQL}, t.qr_token ${TF_FROM} WHERE t.id = $1`, [uid(id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  const [lines, picks] = await Promise.all([
    q(`SELECT l.id, l.item_id, l.qty_req::float8 AS qty_req, l.qty_ok::float8 AS qty_ok, l.note, i.code, i.name, i.unit, i.form, i.strength, COALESCE(a.ven, 'E') AS ven, COALESCE(a.cold_chain, false) AS cold_chain, COALESCE(a.lasa, false) AS lasa
      FROM inv.transfer_line l JOIN inv.v_item i ON i.item_id = l.item_id LEFT JOIN inv.item_attr a ON a.item_id = l.item_id WHERE l.transfer_id = $1 ORDER BY l.seq`, [t.id]),
    q(`SELECT k.id, k.line_id, k.batch_id, k.qty::float8 AS qty, k.bin, k.qty_received::float8 AS qty_received, k.recv_note, k.resolution, k.resolve_note, b.batch_no, b.expiry::text AS expiry, i.name, i.code, i.unit
      FROM inv.transfer_pick k JOIN inv.batch b ON b.id = k.batch_id JOIN inv.v_item i ON i.item_id = b.item_id WHERE k.transfer_id = $1`, [t.id]),
  ]);
  const cfg = await getSettings(); const now = today();
  picks.sort((a, b) => binCompare(a.bin, b.bin) || a.name.localeCompare(b.name));
  return { transfer: t, lines, picks: picks.map(p => ({ ...p, ed: edTier(p.expiry, now, cfg.ed_tiers), short: p.qty_received != null ? round2(p.qty - p.qty_received) : 0 })) };
}
async function lineItems(raw) {
  const lines = (Array.isArray(raw) ? raw : []).slice(0, 200);
  if (!lines.length) throw bad('Belum ada item yang diminta.', 'lines');
  const seen = new Set(), out = [];
  for (const l of lines) {
    const item = uid(l.item_id, 'item_id', 'Item'), qty = num(l.qty);
    if (!(qty > 0)) throw bad('Jumlah tiap item harus > 0.', 'qty');
    if (seen.has(item)) throw bad('Item ganda dalam satu permintaan.', 'lines');
    seen.add(item); out.push({ item, qty, note: txt(l.note, 200) });
  }
  const ok = new Set((await q(`SELECT item_id FROM inv.v_item WHERE item_id = ANY($1::uuid[]) AND is_active`, [out.map(o => o.item)])).map(r => r.item_id));
  const missing = out.find(o => !ok.has(o.item));
  if (missing) throw bad('Ada item yang tidak dikenal/nonaktif.', 'item_id', 404);
  return out;
}
async function insertTransfer(user, ip, { from, to, cito, source, note, lines }) {
  if (from.id === to.id) throw bad('Lokasi asal dan tujuan tidak boleh sama.', 'to_loc');
  const id = newId(), number = (await one(`SELECT inv.next_no('TF') AS n`)).n;
  await tx([[`INSERT INTO inv.transfer (id, number, from_loc, to_loc, cito, source, note, requested_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [id, number, from.id, to.id, !!cito, source, txt(note, 300), user.id]],
    ...lines.map((l, i) => [`INSERT INTO inv.transfer_line (transfer_id, item_id, qty_req, note, seq) VALUES ($1,$2,$3,$4,$5)`, [id, l.item, l.qty, l.note, i]]),
    auditQ(user, ip, 'TRANSFER_REQUEST', 'transfer', id, null, { number, from: from.code, to: to.code, lines: lines.length, cito: !!cito, source }, note || '')]);
  return { id, number };
}
export async function createTransfer(user, ip, b) {
  const to = await assertLoc(user, b.to_loc, { kinds: ['GUDANG', 'DEPO'], label: 'Lokasi tujuan' });
  const from = await one(`SELECT id, code, name, kind FROM inv.location WHERE id = $1 AND is_active AND kind <> 'TRANSIT'`, [uid(b.from_loc, 'from_loc', 'Lokasi asal')]);
  if (!from) throw bad('Lokasi asal tidak ditemukan/nonaktif.', 'from_loc', 404);
  return insertTransfer(user, ip, { from, to, cito: !!b.cito, source: 'MANUAL', note: b.note, lines: await lineItems(b.lines) });
}
/* Permintaan otomatis dari par level depo: qty = max − saldo layak pakai bila saldo ≤ min */
export async function transferFromPar(user, ip, b) {
  const to = await assertLoc(user, b.to_loc, { kinds: ['DEPO'], label: 'Depo tujuan' });
  const from = await one(`SELECT id, code, name, kind FROM inv.location WHERE id = $1 AND is_active AND kind <> 'TRANSIT'`, [uid(b.from_loc, 'from_loc', 'Lokasi asal')]);
  if (!from) throw bad('Lokasi asal tidak ditemukan/nonaktif.', 'from_loc', 404);
  const rows = await q(`SELECT pl.item_id, pl.min_qty::float8 AS min_qty, pl.max_qty::float8 AS max_qty, COALESCE((SELECT sum(s.qty) FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id WHERE s.location_id = pl.location_id AND b.item_id = pl.item_id AND s.status = 'RELEASED'
      AND b.expiry >= (now() AT TIME ZONE 'Asia/Jakarta')::date), 0)::float8 AS on_hand FROM inv.par_level pl JOIN inv.v_item i ON i.item_id = pl.item_id WHERE pl.location_id = $1 AND i.is_active`, [to.id]);
  const lines = rows.map(r => ({ item: r.item_id, qty: parRequest(r.on_hand, r.min_qty, r.max_qty), note: `par ${r.min_qty}–${r.max_qty}, saldo ${r.on_hand}` })).filter(l => l.qty > 0);
  if (!lines.length) throw bad('Semua item berada di atas par level (min) — tidak ada yang perlu diminta.', 'lines', 409);
  return insertTransfer(user, ip, { from, to, cito: false, source: 'PAR', note: b.note || 'Permintaan otomatis dari par level', lines });
}
/* Picking: alokasi FEFO per baris (urut ED, lalu tanggal terima), melewatkan stok yang sudah dicadangkan transfer lain & near-ED (kecuali cito) */
export async function startPicking(user, ip, id) {
  const t = await one(`SELECT * FROM inv.transfer WHERE id = $1`, [uid(id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  if (!['REQUESTED', 'PICKING'].includes(t.status)) throw bad(`Transfer berstatus ${t.status} — picking hanya untuk yang diminta/sedang di-picking.`, 'id', 409);
  const from = await assertLoc(user, t.from_loc, { label: 'Lokasi asal' });
  const cfg = await getSettings();
  const lines = await q(`SELECT l.id, l.item_id, l.qty_req::float8 AS qty_req FROM inv.transfer_line l WHERE l.transfer_id = $1 ORDER BY l.seq`, [t.id]);
  const stock = await q(`SELECT b.item_id, s.batch_id, b.batch_no, b.expiry::text AS expiry, b.created_at AS received_at, s.status, s.bin,
      (s.qty - COALESCE((SELECT sum(k.qty) FROM inv.transfer_pick k JOIN inv.transfer x ON x.id = k.transfer_id WHERE k.batch_id = s.batch_id AND x.from_loc = s.location_id AND x.status IN ('PICKING', 'PACKED') AND x.id <> $2), 0))::float8 AS qty
    FROM inv.stock s JOIN inv.batch b ON b.id = s.batch_id WHERE s.location_id = $1 AND b.item_id = ANY($3::uuid[]) AND s.status = 'RELEASED' AND s.qty > 0`, [from.id, t.id, lines.map(l => l.item_id)]);
  const qs = [[`DELETE FROM inv.transfer_pick WHERE transfer_id = $1`, [t.id]]]; const shortage = [];
  const now = today();
  for (const l of lines) {
    const plan = fefoPlan(stock.filter(s => s.item_id === l.item_id), l.qty_req, { now, forTransfer: !t.cito, tiers: cfg.ed_tiers });
    for (const p of plan.picks) qs.push([`INSERT INTO inv.transfer_pick (transfer_id, line_id, batch_id, qty, bin) VALUES ($1,$2,$3,$4,$5)`, [t.id, l.id, p.batch_id, p.qty, p.bin || '']]);
    const ok = round2(l.qty_req - plan.short);
    qs.push([`UPDATE inv.transfer_line SET qty_ok = $2 WHERE id = $1`, [l.id, ok]]);
    if (plan.short > 0) shortage.push({ item_id: l.item_id, req: l.qty_req, ok, short: plan.short });
  }
  qs.push([`UPDATE inv.transfer SET status = 'PICKING', picking_by = $2, picking_at = now() WHERE id = $1`, [t.id, user.id]], auditQ(user, ip, 'TRANSFER_PICK', 'transfer', t.id, { status: t.status }, { status: 'PICKING', shortage: shortage.length }));
  await tx(qs);
  return { ok: true, shortage };
}
export async function packTransfer(user, ip, id) {
  const t = await one(`SELECT * FROM inv.transfer WHERE id = $1`, [uid(id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  if (t.status !== 'PICKING') throw bad('Hanya transfer yang sudah di-picking yang dapat dikemas.', 'id', 409);
  await assertLoc(user, t.from_loc, { label: 'Lokasi asal' });
  if (!(await one('SELECT 1 AS x FROM inv.transfer_pick WHERE transfer_id = $1 LIMIT 1', [t.id]))) throw bad('Tidak ada stok yang dapat di-picking — batalkan atau ulangi picking setelah stok tersedia.', 'id', 409);
  const token = `TF${randomBytes(9).toString('hex').toUpperCase()}`;
  await tx([[`UPDATE inv.transfer SET status = 'PACKED', packed_by = $2, packed_at = now(), qr_token = $3 WHERE id = $1 AND status = 'PICKING'`, [t.id, user.id, token]], auditQ(user, ip, 'TRANSFER_PACK', 'transfer', t.id, { status: 'PICKING' }, { status: 'PACKED' })]);
  return { ok: true, token };
}
const tokenOk = (t, given) => { if (!t.qr_token || String(given || '').trim().toUpperCase() !== t.qr_token) throw bad('Kode QR tidak cocok dengan manifest transfer ini — pindai ulang.', 'token', 409, 'INV-QR'); };
export async function shipTransfer(user, ip, b) {
  const t = await one(`SELECT * FROM inv.transfer WHERE id = $1`, [uid(b.id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  await assertLoc(user, t.from_loc, { label: 'Lokasi asal' });
  tokenOk(t, b.token);
  await tx([[`SELECT inv.ship_transfer($1,$2)`, [t.id, user.id]], auditQ(user, ip, 'TRANSFER_SHIP', 'transfer', t.id, { status: 'PACKED' }, { status: 'IN_TRANSIT' })]);
  return { ok: true };
}
export async function receiveTransfer(user, ip, b) {
  const t = await one(`SELECT * FROM inv.transfer WHERE id = $1`, [uid(b.id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  await assertLoc(user, t.to_loc, { label: 'Lokasi tujuan' });
  tokenOk(t, b.token);
  if (!user.group_is_system && t.shipped_by != null && Number(t.shipped_by) === Number(user.id)) throw bad('Pemisahan tugas: pengirim tidak boleh menerima transfer yang sama.', 'id', 403, 'INV-SOD');
  const picks = await q('SELECT id, qty::float8 AS qty FROM inv.transfer_pick WHERE transfer_id = $1', [t.id]);
  const given = new Map((Array.isArray(b.recv) ? b.recv : []).map(r => [String(r.pick_id), r]));
  const recv = [];
  for (const k of picks) {
    const r = given.get(k.id);
    const qty = r?.qty === undefined || r?.qty === '' ? k.qty : num(r.qty);
    if (!(qty >= 0 && qty <= k.qty)) throw bad('Jumlah diterima harus antara 0 dan jumlah dikirim.', 'qty');
    if (qty < k.qty && txt(r?.note, 200).length < 3) throw bad('Selisih penerimaan wajib diberi catatan (mis. rusak/kurang).', 'note');
    recv.push({ pick_id: k.id, qty, note: txt(r?.note, 200) });
  }
  await tx([[`SELECT inv.receive_transfer($1,$2,$3::jsonb)`, [t.id, user.id, JSON.stringify(recv)]], auditQ(user, ip, 'TRANSFER_RECEIVE', 'transfer', t.id, { status: 'IN_TRANSIT' }, { status: 'RECEIVED', diff: recv.filter((r, i) => r.qty < picks[i].qty).length })]);
  return { ok: true };
}
export async function resolvePick(user, ip, b) {
  const k = await one(`SELECT k.id, t.from_loc, t.number FROM inv.transfer_pick k JOIN inv.transfer t ON t.id = k.transfer_id WHERE k.id = $1`, [uid(b.pick_id, 'pick_id', 'Baris transfer')]);
  if (!k) throw bad('Baris transfer tidak ditemukan.', 'pick_id', 404);
  await assertLoc(user, k.from_loc, { label: 'Lokasi asal' });
  if (!['RETURN', 'WRITEOFF'].includes(b.resolution)) throw bad('Penyelesaian harus RETURN atau WRITEOFF.', 'resolution');
  if (txt(b.note, 300).length < REASON_MIN) throw bad('Catatan penyelesaian selisih wajib diisi.', 'note');
  await tx([[`SELECT inv.resolve_pick($1,$2,$3,$4)`, [k.id, b.resolution, user.id, txt(b.note, 300)]], auditQ(user, ip, 'TRANSFER_RESOLVE', 'transfer', k.number, null, { pick: k.id, resolution: b.resolution }, b.note)]);
  return { ok: true };
}
export async function cancelTransfer(user, ip, b) {
  const t = await one(`SELECT * FROM inv.transfer WHERE id = $1`, [uid(b.id, 'id', 'Transfer')]);
  if (!t) throw bad('Transfer tidak ditemukan.', 'id', 404);
  if (!['REQUESTED', 'PICKING', 'PACKED'].includes(t.status)) throw bad(`Transfer berstatus ${t.status} tidak dapat dibatalkan (stok sudah berpindah).`, 'id', 409);
  const a = await allowedLocations(user);
  if (a && !a.has(t.from_loc) && !a.has(t.to_loc)) throw bad('Anda tidak ditugaskan pada lokasi transfer ini.', 'id', 403);
  if (txt(b.reason, 300).length < REASON_MIN) throw bad('Alasan pembatalan wajib diisi.', 'reason');
  await tx([[`UPDATE inv.transfer SET status = 'CANCELLED', cancel_reason = $2 WHERE id = $1`, [t.id, txt(b.reason, 300)]], auditQ(user, ip, 'TRANSFER_CANCEL', 'transfer', t.id, { status: t.status }, { status: 'CANCELLED' }, b.reason)]);
  return { ok: true };
}

/* ---------- Recall / penarikan obat per batch ---------- */
export async function searchBatches({ q: s = '' } = {}) {
  const t = txt(s, 60);
  if (t.length < 2) return [];
  return q(`SELECT b.id AS batch_id, b.batch_no, b.expiry::text AS expiry, i.item_id, i.name, i.code, i.unit, COALESCE(sum(s.qty), 0)::float8 AS on_hand, sp.name AS supplier
    FROM inv.batch b JOIN inv.v_item i ON i.item_id = b.item_id LEFT JOIN inv.stock s ON s.batch_id = b.id AND s.qty > 0 LEFT JOIN inv.supplier sp ON sp.id = b.supplier_id
    WHERE b.batch_no ILIKE $1 OR i.name ILIKE $1 OR i.code ILIKE $1 GROUP BY b.id, i.item_id, i.name, i.code, i.unit, sp.name ORDER BY b.expiry LIMIT 30`, [`%${t}%`]);
}
export async function recallPreview(batchIds) {
  const ids = [...new Set((Array.isArray(batchIds) ? batchIds : []).map(String).filter(isUuid))].slice(0, 20);
  if (!ids.length) throw bad('Pilih minimal satu batch.', 'batch_ids');
  const [batches, stock, patients, transfers] = await Promise.all([
    q(`SELECT b.id AS batch_id, b.batch_no, b.expiry::text AS expiry, i.name, i.code, i.unit, sp.name AS supplier FROM inv.batch b JOIN inv.v_item i ON i.item_id = b.item_id LEFT JOIN inv.supplier sp ON sp.id = b.supplier_id WHERE b.id = ANY($1::uuid[])`, [ids]),
    q(`SELECT s.location_id, l.code AS loc_code, l.name AS loc_name, l.kind, s.batch_id, s.status, s.qty::float8 AS qty FROM inv.stock s JOIN inv.location l ON l.id = s.location_id WHERE s.batch_id = ANY($1::uuid[]) AND s.qty > 0 ORDER BY l.sort`, [ids]),
    q(`SELECT pt.full_name AS patient, pt.mrn, pt.patient_id, p.number AS rx_number, p.dispensed_at, e.encounter_class, COALESCE(c.name, e.service_type_code, '') AS unit, u.nama AS prescriber, pi.name AS drug, b.batch_no,
        sum(-g.delta)::float8 AS qty, pi.unit AS drug_unit
      FROM inv.ledger g JOIN inv.batch b ON b.id = g.batch_id JOIN cws.prescription_item pi ON pi.id::text = g.ref_id JOIN cws.prescription p ON p.id = pi.prescription_id JOIN reg.patient pt ON pt.patient_id = p.patient_id
        JOIN reg.encounter e ON e.encounter_id = p.encounter_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code LEFT JOIN users u ON u.id = p.prescriber_id
      WHERE g.kind = 'DISPENSE' AND g.ref_type = 'RXITEM' AND g.batch_id = ANY($1::uuid[]) GROUP BY pt.full_name, pt.mrn, pt.patient_id, p.number, p.dispensed_at, e.encounter_class, c.name, e.service_type_code, u.nama, pi.name, b.batch_no, pi.unit
      ORDER BY p.dispensed_at DESC LIMIT 500`, [ids]),
    q(`SELECT DISTINCT t.number, t.status, tl.code AS to_code FROM inv.transfer_pick k JOIN inv.transfer t ON t.id = k.transfer_id JOIN inv.location tl ON tl.id = t.to_loc WHERE k.batch_id = ANY($1::uuid[]) AND t.status IN ('PICKING', 'PACKED', 'IN_TRANSIT')`, [ids]),
  ]);
  const total = stock.reduce((n, s) => n + s.qty, 0);
  return { batches, stock, patients, transfers, total_on_hand: round2(total), patients_count: new Set(patients.map(p => p.patient_id)).size };
}
export async function listRecalls() {
  return q(`SELECT r.id, r.number, r.ref_no, r.source, r.reason, r.status, r.created_at, r.closed_at, r.close_note, u.nama AS created_by_name, cardinality(r.batch_ids) AS batches,
      COALESCE((r.snapshot->>'patients_count')::int, 0) AS patients, COALESCE((r.snapshot->>'total_on_hand')::float8, 0) AS on_hand
    FROM inv.recall r LEFT JOIN users u ON u.id = r.created_by ORDER BY r.created_at DESC LIMIT 60`);
}
export async function getRecall(id) {
  const r = await one(`SELECT r.*, u.nama AS created_by_name, c.nama AS closed_by_name FROM inv.recall r LEFT JOIN users u ON u.id = r.created_by LEFT JOIN users c ON c.id = r.closed_by WHERE r.id = $1`, [uid(id, 'id', 'Recall')]);
  if (!r) throw bad('Recall tidak ditemukan.', 'id', 404);
  return { recall: r, live: await recallPreview(r.batch_ids) };
}
export async function startRecall(user, ip, b) {
  const reason = txt(b.reason, 1000);
  if (reason.length < 10) throw bad('Alasan/sumber recall wajib diisi (minimal 10 karakter).', 'reason');
  const prev = await recallPreview(b.batch_ids);
  const id = newId(), number = (await one(`SELECT inv.next_no('RCL') AS n`)).n;
  const qs = [[`INSERT INTO inv.recall (id, number, ref_no, source, reason, batch_ids, snapshot, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [id, number, txt(b.ref_no, 80), txt(b.source, 60), reason, prev.batches.map(x => x.batch_id), JSON.stringify({ stock: prev.stock, patients_count: prev.patients_count, total_on_hand: prev.total_on_hand, patients: prev.patients.slice(0, 200), at: new Date().toISOString() }), user.id]]];
  for (const s of prev.stock.filter(x => ['RELEASED', 'QUARANTINE'].includes(x.status))) qs.push([`SELECT inv.set_status($1,$2,$3,'RECALL',$4,'RECALL',$5,$6,$7)`, [s.location_id, s.batch_id, s.status, s.qty, number, user.id, `Recall ${number}: ${reason}`.slice(0, 300)]]);
  qs.push(auditQ(user, ip, 'RECALL_START', 'recall', id, null, { number, batches: prev.batches.map(x => `${x.name} ${x.batch_no}`), on_hand: prev.total_on_hand, patients: prev.patients_count }, reason));
  await tx(qs);
  return { ok: true, id, number, locked: prev.total_on_hand, patients: prev.patients_count };
}
export async function closeRecall(user, ip, b) {
  const r = await one('SELECT * FROM inv.recall WHERE id = $1', [uid(b.id, 'id', 'Recall')]);
  if (!r) throw bad('Recall tidak ditemukan.', 'id', 404);
  if (r.status !== 'OPEN') throw bad('Recall sudah ditutup.', 'id', 409);
  if (!['RETURN', 'DESTROY', 'RELEASE'].includes(b.resolution)) throw bad('Penyelesaian harus RETURN, DESTROY, atau RELEASE.', 'resolution');
  const note = txt(b.note, 300), ref = txt(b.ref_no, 60);
  if (note.length < REASON_MIN) throw bad('Catatan penutupan wajib diisi.', 'note');
  if (b.resolution !== 'RELEASE' && !ref) throw bad(b.resolution === 'RETURN' ? 'Nomor nota retur ke PBF wajib diisi.' : 'Nomor berita acara pemusnahan wajib diisi.', 'ref_no');
  const held = await q(`SELECT s.location_id, s.batch_id, s.qty::float8 AS qty FROM inv.stock s WHERE s.batch_id = ANY($1::uuid[]) AND s.status = 'RECALL' AND s.qty > 0`, [r.batch_ids]);
  const qs = held.map(h => b.resolution === 'RELEASE'
    ? [`SELECT inv.set_status($1,$2,'RECALL','RELEASED',$3,'RECALL',$4,$5,$6)`, [h.location_id, h.batch_id, h.qty, r.number, user.id, `Recall dibatalkan: ${note}`.slice(0, 300)]]
    : [`SELECT inv.stock_apply($1,$2,'RECALL',$3,$4,'RECALL',$5,$6,$7)`, [h.location_id, h.batch_id, -h.qty, b.resolution === 'RETURN' ? 'RETURN_SUP' : 'DISPOSE', r.number, user.id, `${b.resolution === 'RETURN' ? 'Retur PBF' : 'Pemusnahan BA'} ${ref}: ${note}`.slice(0, 300)]]);
  qs.push([`UPDATE inv.recall SET status = 'CLOSED', closed_by = $2, closed_at = now(), close_note = $3 WHERE id = $1`, [r.id, user.id, `${b.resolution}${ref ? ` ${ref}` : ''}: ${note}`.slice(0, 300)]],
    auditQ(user, ip, 'RECALL_CLOSE', 'recall', r.id, { status: 'OPEN' }, { status: 'CLOSED', resolution: b.resolution, qty: round2(held.reduce((n, h) => n + h.qty, 0)) }, note));
  await tx(qs);
  return { ok: true, handled: round2(held.reduce((n, h) => n + h.qty, 0)) };
}
