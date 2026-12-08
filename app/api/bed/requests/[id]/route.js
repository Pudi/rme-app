import { bedRoute, json, err } from '@/lib/rwm-http';
import { q, one } from '@/lib/db';
import { matchBeds, auditQ, run, MENU } from '@/lib/rwm';

// Detail + kandidat bed (matching hybrid: hard constraints → klinis → administratif)
export const GET = bedRoute(async (req, { params, can, wards }) => {
  const r = await one(`SELECT rq.*, p.full_name, p.mrn, p.gender_code, e.encounter_number FROM rwm.bed_request rq JOIN reg.patient p ON p.patient_id = rq.patient_id JOIN reg.encounter e ON e.encounter_id = rq.encounter_id WHERE rq.request_id = $1`, [params.id]);
  if (!r) return err('Permintaan tidak ditemukan.', 404);
  // Perawat ruangan (tanpa hak alokasi): kandidat dibatasi ke ruangan unit kerjanya agar bisa "Terima pasien"
  const scope = can(MENU.allocate, 'write') || !can(MENU.ward, 'write') ? { all: true, ids: [] } : await wards();
  const [m, audit] = await Promise.all([scope.all ? matchBeds(r, { limit: 12 }) : matchBeds(r, { limit: 2000 }).then(x => {
      const own = x.candidates.filter(c => scope.ids.includes(c.ward_id));
      return { ...x, candidates: own.slice(0, 12), total: own.length, top_score: x.candidates[0]?.score ?? null, scoped: true, all_total: x.total };
    }),
    q(`SELECT a.*, u.nama AS actor_nama FROM rwm.audit_event a LEFT JOIN users u ON u.id = a.actor_id WHERE a.entity_id = $1 OR (a.patient_id = $2 AND a.occurred_at >= $3) ORDER BY a.occurred_at DESC LIMIT 30`, [r.request_id, r.patient_id, r.created_at])]);
  return json({ request: r, ...m, audit });
}, [MENU.request, MENU.allocate, MENU.dashboard]);

export const POST = bedRoute(async (req, { params, user }) => {
  const { action, reason } = await req.json();
  if (action !== 'cancel') return err('Aksi tidak dikenal.');
  const r = await one('SELECT * FROM rwm.bed_request WHERE request_id = $1', [params.id]);
  if (!r || r.status !== 'submitted') return err('Hanya permintaan tanpa reservasi aktif yang dapat dibatalkan (lepaskan reservasinya dahulu).', 409);
  if (String(reason || '').trim().length < 5) return err('Alasan pembatalan wajib diisi.');
  await run([[`UPDATE rwm.bed_request SET status = 'cancelled', cancel_reason = $2, updated_at = now() WHERE request_id = $1 AND status = 'submitted'`, [r.request_id, String(reason).trim()]],
    auditQ(user.id, 'REQUEST_CANCEL', 'bed_request', r.request_id, { patientId: r.patient_id, detail: { reason } })]);
  return json({ ok: true });
}, [MENU.request]);
