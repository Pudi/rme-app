import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { auditQ, bad, txt, uid, isUuid, assertLoc } from './inv';
import { newKey, keyMatches, parseCells, buildJob, evaluateResult, KINDS } from './inv-machine-calc';
import { rxContexts } from './inv-depo';

/* Antarmuka mesin ATDPS/UDD (v0.107.0). Mesin/middleware vendor MENARIK pekerjaan (GET /api/inv/machine) dan MELAPORKAN hasil (POST) memakai kunci per mesin
   (hanya hash SHA-256 yang disimpan). Stok TIDAK dipotong dari laporan mesin — stok tetap dipotong saat resep diserahkan (satu jalur, tanpa potong ganda);
   laporan mesin dipakai untuk rekonsiliasi (sebagian/gagal = peringatan). Belum diuji dengan perangkat nyata: protokol generik, adaptor vendor di sisi middleware. */
const CODE = /^[A-Z0-9][A-Z0-9_-]{1,19}$/;
const ACTIVE = ['QUEUED', 'SENT'];

export async function machines() {
  const rows = await q(`SELECT m.id, m.code, m.name, m.kind, m.location_id, l.code AS location_code, l.name AS location_name, m.key_hint, m.is_active, m.last_seen, m.notes, m.created_at,
      (SELECT count(*)::int FROM inv.machine_cell c WHERE c.machine_id = m.id) AS cells,
      (SELECT count(*)::int FROM inv.machine_job j WHERE j.machine_id = m.id AND j.status IN ('QUEUED','SENT')) AS open_jobs,
      (SELECT count(*)::int FROM inv.machine_job j WHERE j.machine_id = m.id AND j.created_at > now() - interval '7 days') AS jobs_7d,
      (SELECT count(*)::int FROM inv.machine_job j WHERE j.machine_id = m.id AND j.status IN ('PARTIAL','FAILED') AND j.created_at > now() - interval '7 days') AS problem_7d
    FROM inv.machine m LEFT JOIN inv.location l ON l.id = m.location_id ORDER BY m.is_active DESC, m.code`);
  return { rows, kinds: KINDS };
}

export async function machineSave(user, ip, b) {
  const code = txt(b.code, 20).toUpperCase(), name = txt(b.name, 120), kind = Object.keys(KINDS).includes(b.kind) ? b.kind : 'ATDPS';
  if (!CODE.test(code)) throw bad('Kode mesin 2–20 karakter (huruf besar, angka, - atau _).', 'code');
  if (!name) throw bad('Nama mesin wajib diisi.', 'name');
  let loc = null;
  if (b.location_id) loc = await assertLoc(user, uid(b.location_id, 'location_id', 'Depo'), { kinds: ['DEPO'], label: 'Depo' });
  if (b.id) {
    const id = uid(b.id, 'id', 'Mesin'), cur = await one('SELECT id, code, is_active FROM inv.machine WHERE id = $1', [id]);
    if (!cur) throw bad('Mesin tidak ditemukan.', 'id', 404);
    const dup = await one('SELECT 1 FROM inv.machine WHERE code = $1 AND id <> $2', [code, id]);
    if (dup) throw bad(`Kode ${code} sudah dipakai mesin lain.`, 'code', 409);
    const k = b.rotate ? newKey() : null;
    await tx([[`UPDATE inv.machine SET code = $2, name = $3, kind = $4, location_id = $5, notes = $6, is_active = $7${k ? ', key_hash = $8, key_hint = $9' : ''} WHERE id = $1`,
      [id, code, name, kind, loc?.id || null, txt(b.notes, 300), b.is_active !== false, ...(k ? [k.hash, k.hint] : [])]],
      auditQ(user, ip, k ? 'MACHINE_KEY_ROTATE' : 'MACHINE_SAVE', 'machine', id, { code: cur.code, active: cur.is_active }, { code, kind, active: b.is_active !== false })]);
    return { id, ...(k ? { key: k.key } : {}) };
  }
  if (await one('SELECT 1 FROM inv.machine WHERE code = $1', [code])) throw bad(`Kode ${code} sudah dipakai mesin lain.`, 'code', 409);
  const id = randomUUID(), k = newKey();
  await tx([[`INSERT INTO inv.machine (id, code, name, kind, location_id, key_hash, key_hint, notes, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`, [id, code, name, kind, loc?.id || null, k.hash, k.hint, txt(b.notes, 300), user.id]],
    auditQ(user, ip, 'MACHINE_CREATE', 'machine', id, null, { code, kind })]);
  return { id, key: k.key };
}

export async function cellList(machineId) {
  return q(`SELECT c.item_id, c.cell, i.code, i.name, i.unit, i.kind FROM inv.machine_cell c JOIN inv.v_item i ON i.item_id = c.item_id WHERE c.machine_id = $1 ORDER BY c.cell, i.name`, [uid(machineId, 'machine_id', 'Mesin')]);
}
/* Petakan obat → sel/lajur mesin. text = baris "kode;sel" (tempel dari berkas vendor), atau { item_id, cell } satu per satu; cell kosong = hapus. */
export async function cellSave(user, ip, b) {
  const mid = uid(b.machine_id, 'machine_id', 'Mesin');
  if (!(await one('SELECT 1 FROM inv.machine WHERE id = $1', [mid]))) throw bad('Mesin tidak ditemukan.', 'machine_id', 404);
  if (b.text !== undefined) {
    const { rows, bad: badLines } = parseCells(b.text);
    if (badLines.length) throw bad(`Baris ${badLines.slice(0, 8).join(', ')} tidak valid (format: kode_obat;sel, sel maks. 30 karakter).`, 'text');
    if (!rows.length) throw bad('Tidak ada baris untuk diproses.', 'text');
    if (rows.length > 2000) throw bad('Maksimal 2000 baris sekali tempel.', 'text');
    const found = await q(`SELECT item_id, upper(code) AS code FROM inv.v_item WHERE upper(code) = ANY($1::text[]) AND is_active`, [rows.map(r => r.code)]);
    const byCode = new Map(found.map(f => [f.code, f.item_id]));
    const miss = [...new Set(rows.filter(r => !byCode.has(r.code)).map(r => r.code))];
    if (miss.length) throw bad(`Kode obat tidak dikenal/nonaktif: ${miss.slice(0, 8).join(', ')}${miss.length > 8 ? ` (+${miss.length - 8})` : ''}. Tidak ada yang disimpan.`, 'text');
    const qs = rows.map(r => [`INSERT INTO inv.machine_cell (machine_id, item_id, cell) VALUES ($1,$2,$3) ON CONFLICT (machine_id, item_id) DO UPDATE SET cell = $3, updated_at = now()`, [mid, byCode.get(r.code), r.cell]]);
    qs.push(auditQ(user, ip, 'MACHINE_CELLS', 'machine', mid, null, { rows: rows.length }));
    await tx(qs);
    return { saved: rows.length };
  }
  const item = uid(b.item_id, 'item_id', 'Obat'), cell = txt(b.cell, 30);
  await tx([cell ? [`INSERT INTO inv.machine_cell (machine_id, item_id, cell) VALUES ($1,$2,$3) ON CONFLICT (machine_id, item_id) DO UPDATE SET cell = $3, updated_at = now()`, [mid, item, cell]]
    : [`DELETE FROM inv.machine_cell WHERE machine_id = $1 AND item_id = $2`, [mid, item]], auditQ(user, ip, 'MACHINE_CELL', 'machine', mid, null, { item, cell })]);
  return { saved: cell ? 1 : 0 };
}

export async function jobList({ machine = '', status = '', limit = 40 } = {}) {
  const lim = Math.min(200, Math.max(1, Math.round(Number(limit) || 40)));
  const rows = await q(`SELECT j.id, j.machine_id, m.code AS machine_code, m.name AS machine_name, j.rx_id, j.number, j.status, j.error, j.created_at, j.sent_at, j.done_at,
      jsonb_array_length(COALESCE(j.payload->'lines', '[]'::jsonb)) AS n_lines, j.result, COALESCE(u.nama, '') AS created_by_name,
      (SELECT count(*)::int FROM jsonb_array_elements(COALESCE(j.payload->'lines', '[]'::jsonb)) l WHERE l->>'cell' IS NULL) AS unmapped
    FROM inv.machine_job j JOIN inv.machine m ON m.id = j.machine_id LEFT JOIN users u ON u.id = j.created_by
    WHERE ($1 = '' OR j.machine_id::text = $1) AND ($2 = '' OR j.status = $2) ORDER BY j.created_at DESC LIMIT ${lim}`, [isUuid(machine) ? machine : '', status]);
  return { rows, status: { QUEUED: 'Antre', SENT: 'Diambil mesin', DONE: 'Selesai', PARTIAL: 'Sebagian', FAILED: 'Gagal', CANCELLED: 'Dibatalkan' } };
}

/* Kirim resep (nomor atau id) ke mesin. Syarat: resep sudah ditelaah apoteker (verified) dan belum ada pekerjaan aktif untuk mesin yang sama. */
export async function jobCreate(user, ip, b) {
  const mid = uid(b.machine_id, 'machine_id', 'Mesin');
  const m = await one(`SELECT id, code, kind, is_active FROM inv.machine WHERE id = $1`, [mid]);
  if (!m) throw bad('Mesin tidak ditemukan.', 'machine_id', 404);
  if (!m.is_active) throw bad('Mesin nonaktif.', 'machine_id', 409);
  const ref = txt(b.rx, 60);
  if (!ref) throw bad('Isi nomor resep.', 'rx');
  const rx = await one(`SELECT p.id, p.number, p.status, p.created_at, p.patient_id, p.encounter_id FROM cws.prescription p WHERE ${isUuid(ref) ? 'p.id = $1::uuid' : 'upper(p.number) = upper($1)'}`, [ref]);
  if (!rx) throw bad(`Resep ${ref} tidak ditemukan.`, 'rx', 404);
  if (rx.status !== 'verified') throw bad(rx.status === 'dispensed' ? 'Resep sudah diserahkan.' : 'Resep belum ditelaah apoteker — selesaikan telaah dahulu.', 'rx', 409, 'MACHINE-RX');
  if (await one(`SELECT 1 FROM inv.machine_job WHERE machine_id = $1 AND rx_id = $2 AND status = ANY($3::text[])`, [mid, rx.id, ACTIVE])) throw bad('Resep ini sudah ada di antrean mesin.', 'rx', 409, 'MACHINE-DUP');
  const [items, cells, pt, ctx] = await Promise.all([
    q(`SELECT pi.id, pi.drug_id AS item_id, d.code, pi.name, pi.qty::float8 AS qty, COALESCE(NULLIF(pi.unit, ''), d.unit, '') AS unit, COALESCE(NULLIF(pi.signa_final, ''), pi.signa, '') AS signa
       FROM cws.prescription_item pi LEFT JOIN cws.drug d ON d.id = pi.drug_id WHERE pi.prescription_id = $1 AND NOT pi.excluded AND pi.drug_id IS NOT NULL AND pi.racik_no IS NULL ORDER BY pi.seq`, [rx.id]),
    q(`SELECT item_id, cell FROM inv.machine_cell WHERE machine_id = $1`, [mid]),
    one(`SELECT full_name AS name, mrn, birth_date::text AS birth_date, gender_code AS sex FROM reg.patient WHERE patient_id = $1`, [rx.patient_id]),
    rxContexts([rx.id]),
  ]);
  if (!items.length) throw bad('Resep tidak berisi obat jadi yang dapat dikirim ke mesin (racikan disiapkan manual).', 'rx', 409);
  const job = buildJob({ machine: m, rx, patient: { ...(pt || {}), ward: ctx.get(rx.id)?.ward || '' }, items: items.map((i, k) => ({ ...i, seq: k + 1 })), cells: new Map(cells.map(c => [c.item_id, c.cell])) });
  const id = randomUUID();
  await tx([[`INSERT INTO inv.machine_job (id, machine_id, rx_id, number, payload, created_by) VALUES ($1,$2,$3,$4,$5,$6)`, [id, mid, rx.id, rx.number, JSON.stringify(job.payload), user.id]],
    auditQ(user, ip, 'MACHINE_JOB', 'machine_job', id, null, { machine: m.code, rx: rx.number, lines: job.payload.lines.length, unmapped: job.unmapped.length })]);
  return { id, number: rx.number, unmapped: job.unmapped, lines: job.payload.lines.length };
}
export async function jobCancel(user, ip, b) {
  const id = uid(b.id, 'id', 'Pekerjaan');
  const r = await one(`UPDATE inv.machine_job SET status = 'CANCELLED', done_at = now(), error = $2 WHERE id = $1 AND status = 'QUEUED' RETURNING number`, [id, txt(b.reason, 200) || 'Dibatalkan petugas']);
  if (!r) throw bad('Hanya pekerjaan yang masih antre yang dapat dibatalkan.', 'id', 409);
  await tx([auditQ(user, ip, 'MACHINE_JOB_CANCEL', 'machine_job', id, null, { rx: r.number })]);
  return { ok: true };
}

/* ---------- Sisi mesin (tanpa sesi login; otentikasi kunci per mesin) ---------- */
export async function machineAuth(code, key) {
  const m = await one(`SELECT id, code, name, kind, key_hash, is_active FROM inv.machine WHERE code = $1`, [txt(code, 20).toUpperCase()]);
  // Kode tak dikenal dan kunci salah → perilaku identik (tak membocorkan kode mesin yang ada)
  if (!m || !m.is_active || !keyMatches(key, m.key_hash)) return null;
  await q(`UPDATE inv.machine SET last_seen = now() WHERE id = $1`, [m.id]).catch(() => {});
  return m;
}
export async function machinePull(m, max = 5) {
  const lim = Math.min(10, Math.max(1, Math.round(Number(max) || 5)));
  // Atomik: pekerjaan yang diambil satu mesin tidak diambil dua kali; yang terambil tetapi tak dikonfirmasi >5 menit ditawarkan ulang
  const rows = await q(`UPDATE inv.machine_job SET status = 'SENT', sent_at = now() WHERE id IN (
      SELECT id FROM inv.machine_job WHERE machine_id = $1 AND (status = 'QUEUED' OR (status = 'SENT' AND sent_at < now() - interval '5 minutes')) ORDER BY created_at LIMIT ${lim} FOR UPDATE SKIP LOCKED)
    RETURNING id, number, payload, created_at`, [m.id]);
  return { machine: m.code, jobs: rows.map(r => ({ job_id: r.id, ...r.payload })) };
}
export async function machineResult(m, ip, body) {
  const jid = body?.job_id;
  if (!isUuid(jid)) throw bad('job_id tidak valid.', 'job_id');
  const j = await one(`SELECT id, number, status, payload FROM inv.machine_job WHERE id = $1 AND machine_id = $2`, [jid, m.id]);
  if (!j) throw bad('Pekerjaan tidak ditemukan untuk mesin ini.', 'job_id', 404);
  if (!ACTIVE.includes(j.status)) throw bad(`Pekerjaan sudah ${j.status === 'CANCELLED' ? 'dibatalkan' : 'selesai dilaporkan'}.`, 'job_id', 409);
  const ev = evaluateResult(j.payload, body);
  const err = txt(body?.error, 300) || (ev.short.length ? `Kurang: ${ev.short.join('; ')}`.slice(0, 300) : '');
  const sys = { id: null, nama: `Mesin ${m.code}`, group_kode: 'MESIN' };
  const r = await one(`UPDATE inv.machine_job SET status = $2, result = $3, error = $4, done_at = now() WHERE id = $1 AND status IN ('QUEUED','SENT') RETURNING id`, [j.id, ev.status, JSON.stringify({ lines: ev.lines, problems: ev.problems }), err]);
  if (!r) throw bad('Pekerjaan sudah diproses.', 'job_id', 409);
  await tx([auditQ(sys, ip, 'MACHINE_RESULT', 'machine_job', j.id, null, { rx: j.number, status: ev.status, short: ev.short.length, problems: ev.problems.length })]);
  return { ok: true, status: ev.status, problems: ev.problems };
}
