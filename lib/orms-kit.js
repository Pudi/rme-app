import 'server-only';
import { q, one } from './db';
import { WlError } from './worklist';
import { suggestPackages } from './rx-packages';

/* Paket operasi dari Resep ⇄ ORMS (v0.103.0). Modul kecil ini dipakai lib/cws.js (menautkan resep) dan lib/orms.js (kesiapan & jadwal).
   Resep ditautkan ke permintaan operasi lewat cws.prescription.orms_request_id (tanpa FOREIGN KEY lintas skema; keutuhan dicek di sini). */

const isUuid = v => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v || ''));
export const LINKABLE = ['SUBMITTED', 'CLARIFICATION', 'ACCEPTED', 'SCHEDULED'];
const OPEN_CASE = `k.status NOT IN ('CANCELLED','ABORTED','COMPLETED')`;

/* Resep tertaut per permintaan operasi: { [request_id]: [resep…] } — obat (tanpa yang dikeluarkan farmasi) + paket (prep). Resep batal diabaikan. */
export async function kitsFor(requestIds) {
  const ids = [...new Set((requestIds || []).filter(isUuid))];
  if (!ids.length) return {};
  const rows = await q(`SELECT p.id, p.number, p.status, p.cito, p.created_at, p.compounded_at, p.labeled_at, p.prep, p.orms_request_id AS request_id, u.nama AS prescriber_name,
      COALESCE((SELECT json_agg(json_build_object('id', i.id, 'name', i.name, 'qty', i.qty::float, 'unit', i.unit, 'signa', i.signa, 'racik_no', i.racik_no, 'racik_form', i.racik_form,
        'racik_qty', i.racik_qty::float, 'racik_dose', i.racik_dose::float, 'racik_note', i.racik_note) ORDER BY i.seq) FROM cws.prescription_item i WHERE i.prescription_id = p.id AND NOT i.excluded), '[]'::json) AS items
    FROM cws.prescription p LEFT JOIN users u ON u.id = p.prescriber_id WHERE p.orms_request_id = ANY($1::uuid[]) AND p.status <> 'cancelled' ORDER BY p.created_at`, [ids]).catch(() => []);
  const out = {};
  for (const r of rows) (out[r.request_id] ||= []).push(r);
  return out;
}

/* Permintaan/case operasi yang masih terbuka untuk pasien (pilihan "Untuk operasi" pada Resep) */
export async function linksFor(patientId) {
  const rows = await q(`SELECT r.request_id, r.number, r.status, r.urgency, r.target_date::text AS target_date, r.procedures->0->>'name' AS procedure, jsonb_array_length(r.procedures)::int AS n_proc, (SELECT string_agg(x->>'name', '; ') FROM jsonb_array_elements(r.procedures) x) AS procs,
      k.case_id, k.number AS case_number, k.scheduled_start, k.room_code, k.status AS case_status
    FROM orms.request r LEFT JOIN LATERAL (SELECT * FROM orms.surgical_case k WHERE k.request_id = r.request_id AND ${OPEN_CASE} ORDER BY k.created_at DESC LIMIT 1) k ON true
    WHERE r.patient_id = $1 AND r.status = ANY($2) ORDER BY COALESCE(k.scheduled_start, r.created_at) DESC LIMIT 10`, [patientId, LINKABLE]).catch(() => []);
  return rows.map(r => ({ ...r, suggest: suggestPackages(r.procs || r.procedure) }));
}

/* Validasi tautan sebelum resep disimpan: permintaan ada, milik pasien yang sama, dan belum ditutup */
export async function ormsLink(requestId, patientId) {
  if (!isUuid(requestId)) throw new WlError('Permintaan operasi tidak valid.', 400, { code: 'CWS-ORMS' });
  const r = await one(`SELECT r.request_id, r.number, r.patient_id, r.encounter_id, r.status,
      (SELECT k.case_id FROM orms.surgical_case k WHERE k.request_id = r.request_id AND ${OPEN_CASE} ORDER BY k.created_at DESC LIMIT 1) AS case_id
    FROM orms.request r WHERE r.request_id = $1`, [requestId]);
  if (!r) throw new WlError('Permintaan operasi tidak ditemukan.', 404, { code: 'CWS-ORMS' });
  if (r.patient_id !== patientId) throw new WlError('Permintaan operasi itu milik pasien lain.', 400, { code: 'CWS-ORMS' });
  if (!LINKABLE.includes(r.status)) throw new WlError(`Permintaan operasi ${r.number} sudah ditutup; resep tidak dapat ditautkan.`, 409, { code: 'CWS-ORMS' });
  return r;
}

/* Jejak ORMS (append-only) saat resep/paket ditautkan — ikut transaksi pembuatan resep */
export const ormsLinkQ = (link, rx, actor) => [`INSERT INTO orms.event (request_id, case_id, encounter_id, event_type, actor_id, payload) VALUES ($1,$2,$3,'KIT_LINKED',$4,$5)`,
  [link.request_id, link.case_id || null, link.encounter_id, actor, JSON.stringify(rx)]];
