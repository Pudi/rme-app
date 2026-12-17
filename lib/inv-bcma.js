import 'server-only';
import { q, one, tx } from './db';
import { authorizeEncounter } from './worklist';
import { getSettings, bad, txt, uid } from './inv';
import { parseRxItemCode } from './inv-qr';
import { evaluateScan } from './inv-bcma-calc';

/* BCMA — Barcode Medication Administration (v0.107.0): pindai gelang pasien (nomor episode pada QR gelang, atau No. RM) lalu etiket obat (QR etiket) sebelum pemberian.
   Server memeriksa: pasien sama, obat/resep sama dengan item yang akan diberikan, etiket milik pasien lain, batch kedaluwarsa, batch ditarik (recall).
   Hasilnya (OK / tidak cocok) dicatat di inv.bcma_scan; pencatatan pemberian (imms admin.record) memakai pindai OK terakhir sebagai bukti.
   Mode (inv.setting.bcma): optional = tersedia, tidak wajib · required = pemberian wajib dipindai atau memakai alasan "tanpa pindai". */
const WINDOW_MIN = 15;

const ITEM_SQL = `SELECT hi.id, hi.order_item_id, hi.name, h.encounter_id, h.patient_id, e.encounter_number, pt.mrn, pi.seq, pi.racik_no, pi.drug_id, pi.prescription_id, p.number AS rx_number
  FROM imms.handover_item hi JOIN imms.handover h ON h.id = hi.handover_id JOIN cws.prescription_item pi ON pi.id = hi.order_item_id JOIN cws.prescription p ON p.id = pi.prescription_id
  JOIN reg.encounter e ON e.encounter_id = h.encounter_id JOIN reg.patient pt ON pt.patient_id = h.patient_id WHERE hi.id = $1`;

export async function verify(user, b) {
  const hiId = uid(b.handover_item_id, 'handover_item_id', 'Item obat');
  const info = await one(ITEM_SQL, [hiId]);
  if (!info) throw bad('Item serah-terima tidak ditemukan.', 'handover_item_id', 404);
  await authorizeEncounter(user, info.encounter_id);
  const labelRaw = txt(b.drug_code, 120), patient = txt(b.patient_code, 80);
  const label = labelRaw ? parseRxItemCode(labelRaw) : null;
  let labelOwner = null, labelItem = null;
  if (label?.number) {
    const rx = await one('SELECT id, patient_id FROM cws.prescription WHERE number = $1', [label.number]);
    labelOwner = rx?.patient_id || null;
    if (rx) labelItem = await one('SELECT name, racik_no FROM cws.prescription_item WHERE prescription_id = $1 AND seq = $2 LIMIT 1', [rx.id, label.seq]);
  }
  const batches = await q(`SELECT DISTINCT b.id, b.batch_no, b.expiry::text AS expiry, (b.expiry < (now() AT TIME ZONE 'Asia/Jakarta')::date) AS expired,
      EXISTS (SELECT 1 FROM inv.recall r WHERE r.status = 'OPEN' AND b.id = ANY(r.batch_ids)) AS recall
    FROM inv.ledger g JOIN inv.batch b ON b.id = g.batch_id WHERE g.kind = 'DISPENSE' AND g.ref_type = 'RXITEM' AND g.ref_id = $1`, [info.order_item_id]).catch(() => []);
  const r = evaluateScan(info, { patient, labelRaw, label, labelOwner, labelItem, batches });
  const row = await one(`INSERT INTO inv.bcma_scan (user_id, encounter_id, handover_item_id, order_item_id, patient_scan, drug_scan, result, problems) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [user.id, info.encounter_id, info.id, info.order_item_id, patient.slice(0, 80), labelRaw.slice(0, 120), r.ok ? 'OK' : 'MISMATCH', JSON.stringify(r.problems)]);
  return { ...r, scan_id: Number(row.id), item: info.name, valid_minutes: WINDOW_MIN };
}

/* Dipanggil imms.admin.record saat status 'given' (SEBELUM validasi 5 benar). Mengembalikan bukti untuk kolom checks dan satu query `use` yang harus ikut transaksi pencatatan
   (menandai pindai terpakai / mencatat alasan tanpa pindai) — pindai tidak hangus bila validasi lain gagal. Melempar galat bila mode wajib dan tak ada pindai/alasan. */
export async function gate(user, hi, b) {
  let cfg;
  try { cfg = await getSettings(); } catch { cfg = { bcma: 'optional' }; }
  let scan = null;
  try {
    scan = await one(`SELECT id, at FROM inv.bcma_scan WHERE user_id = $1 AND handover_item_id = $2 AND result = 'OK' AND NOT consumed AND at > now() - make_interval(mins => $3) ORDER BY id DESC LIMIT 1`, [user.id, hi.id, WINDOW_MIN]);
  } catch (e) { if (cfg.bcma === 'required') throw e; }
  if (scan) return { evidence: { pasien: true, obat: true, bcma: { scan_id: Number(scan.id), at: scan.at } }, use: [`UPDATE inv.bcma_scan SET consumed = true WHERE id = $1 AND NOT consumed`, [scan.id]] };
  if (cfg.bcma !== 'required') return null;
  const why = txt(b.bcma_override, 200);
  if (why.length < 5) throw bad('Pemberian wajib dipindai (gelang pasien + etiket obat) dalam 15 menit terakhir, atau isi alasan pemberian tanpa pindai.', 'bcma_override', 409, 'BCMA-REQUIRED');
  return { evidence: { bcma_override: why }, use: [`INSERT INTO inv.bcma_scan (user_id, encounter_id, handover_item_id, order_item_id, result, problems, note, consumed) VALUES ($1,$2,$3,$4,'OVERRIDE','[]'::jsonb,$5,true)`, [user.id, hi.encounter_id, hi.id, hi.order_item_id, why]] };
}

/* Statistik untuk dasbor mutu: cakupan pindai pada pemberian 30 hari, ketidakcocokan, pemberian tanpa pindai */
export async function stats(days = 30) {
  const r = await one(`SELECT count(*) FILTER (WHERE result = 'OK')::int AS ok, count(*) FILTER (WHERE result = 'MISMATCH')::int AS mismatch, count(*) FILTER (WHERE result = 'OVERRIDE')::int AS override,
      (SELECT count(*) FROM imms.administration a WHERE a.status = 'given' AND NOT a.voided AND a.actual_at > now() - make_interval(days => $1))::int AS given,
      (SELECT count(*) FROM imms.administration a WHERE a.status = 'given' AND NOT a.voided AND a.actual_at > now() - make_interval(days => $1) AND (a.checks ? 'bcma'))::int AS scanned
    FROM inv.bcma_scan WHERE at > now() - make_interval(days => $1)`, [days]).catch(() => null);
  if (!r) return null;
  return { ...r, coverage: r.given ? Math.round(r.scanned / r.given * 1000) / 10 : null };
}
export async function recentMismatches(limit = 15) {
  return q(`SELECT s.id, s.at, s.problems, u.nama AS user_name, hi.name FROM inv.bcma_scan s LEFT JOIN users u ON u.id = s.user_id LEFT JOIN imms.handover_item hi ON hi.id = s.handover_item_id
    WHERE s.result = 'MISMATCH' ORDER BY s.id DESC LIMIT $1`, [limit]).catch(() => []);
}
