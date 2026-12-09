import 'server-only';
import crypto from 'node:crypto';
import { q, one, tx } from './db';
import { todayJakarta } from './registration';

/* ===== Room & Ward Management (Blueprint RWM Final v1.0) =====
   Location master, bed inventory, bed request & matching hybrid berprioritas klinis,
   reservasi ber-TTL, alokasi, transfer, discharge → cleaning, maintenance, dashboard. */

export class RwmError extends Error { constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; } }
export const MENU = { dashboard: 'svc.bed.dashboard', denah: 'svc.bed.denah', request: 'svc.bed.request', allocate: 'svc.bed.request.allocate', ward: 'svc.bed.denah.ward', ops: 'svc.bed.denah.ops', master: 'master.mdi.location', capacity: 'svc.bed.capacity', verify: 'svc.bed.capacity.verify' };

export const BED_STATUS = { available: 'Tersedia', occupied: 'Terisi', reserved: 'Reservasi', cleaning: 'Cleaning', maintenance: 'Maintenance', closed: 'Ditutup' };
export const CARE_TYPE = { inpatient: 'Rawat Inap', icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'Isolasi', maternity: 'Kebidanan', perinatology: 'Perinatologi', igd: 'IGD', observation: 'Observasi' };
export const CAPABILITY = { ventilator: 'Ventilator', monitor: 'Monitor intensif', oxygen: 'Oksigen sentral', suction: 'Suction', infusion_pump: 'Infusion/syringe pump', incubator: 'Inkubator' };
export const ISOLATION = { none: 'Tanpa isolasi', contact: 'Kontak', droplet: 'Droplet', airborne: 'Airborne (tekanan negatif)' };
export const CLASS_RANK = { VVIP: 5, VIP: 4, I: 3, II: 2, III: 1, NONE: 0 };
const RESERVE_MIN = 30; // TTL reservasi (menit); konfirmasi ruangan memperpanjang 60 menit

// Kompatibilitas jenis perawatan: [jenis unit yang boleh, bonus kecocokan tepat]
const COMPAT = {
  inpatient: ['inpatient'], icu: ['icu'], hcu: ['hcu', 'icu'], nicu: ['nicu'], picu: ['picu', 'icu'],
  isolation: ['isolation', 'inpatient', 'icu'], maternity: ['maternity'], perinatology: ['perinatology', 'nicu'], observation: ['observation', 'inpatient'], igd: ['igd'],
};
const SCARCE = ['ventilator', 'incubator'];
const PORTABLE = { oxygen: 'Oksigen (tabung)', monitor: 'Monitor portabel', suction: 'Suction portabel', infusion_pump: 'Infusion/syringe pump' };
export const DOCTOR_GROUPS = ['DOKTER', 'DOKTER_SP', 'DOKTER_SP_RAD', 'DOKTER_SP_LAB'];
/* Sinkron DPJP utama episode (wl.provider_assignment) dengan DPJP pada permintaan bed — satu sumber data DPJP */
const dpjpSyncQ = (encounterId, dpjpUserId, actor, reason) => [
  [`UPDATE wl.provider_assignment SET valid_to = now(), ended_by = $3, end_reason = $4 WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL AND user_id <> $2`, [encounterId, dpjpUserId, actor, `Digantikan DPJP rawat inap — ${reason}`]],
  [`INSERT INTO wl.provider_assignment (encounter_id, user_id, assignment_role, profession, reason, assigned_by)
    SELECT $1, u.id, 'PRIMARY_DPJP', g.kode, $4, $3 FROM users u JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = $2 AND NOT EXISTS (SELECT 1 FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL)`, [encounterId, dpjpUserId, actor, reason]]];

export const auditQ = (actor, action, entity, id, { patientId = null, detail = null } = {}) =>
  [`INSERT INTO rwm.audit_event (actor_id, action, entity, entity_id, patient_id, detail) VALUES ($1,$2,$3,$4,$5,$6)`, [actor, action, entity, id, patientId, detail ? JSON.stringify(detail) : null]];
export const outboxQ = (type, aggregate, actor, payload) =>
  [`INSERT INTO rwm.outbox (event_type, aggregate_id, actor_id, payload) VALUES ($1,$2,$3,$4)`, [type, aggregate, actor, JSON.stringify(payload)]];
const transitionQ = (bed, from, to, reason, refType, refId, actor) =>
  [`SELECT rwm.transition_bed($1, $2::text[], $3, $4, $5, $6, $7)`, [bed, from, to, reason, refType, refId, actor]];

export async function run(qs) {
  try { return await tx(qs); }
  catch (e) {
    const m = String(e.message || '');
    if (m.includes('RWM_CONFLICT')) throw new RwmError(`Status bed sudah berubah (sekarang: ${BED_STATUS[m.split(':')[1]?.trim()] || m.split(':')[1]}). Muat ulang lalu pilih bed lain.`, 409, { code: 'BED_CONFLICT' });
    if (m.includes('RWM_NOT_OPERATIONAL')) throw new RwmError('Bed tidak operasional.', 409);
    if (m.includes('RWM_NOT_FOUND')) throw new RwmError('Bed tidak ditemukan.', 404);
    if (e.code === '23505') throw new RwmError('Bed/pasien sudah memiliki reservasi atau penempatan aktif (transaksi bersamaan). Muat ulang.', 409, { code: 'DUPLICATE' });
    if (/^RWM_/.test(m)) throw new RwmError(m.replace(/^RWM_[A-Z_]+:?\s*/, '') || 'Kondisi tidak terpenuhi.', 409);
    throw e;
  }
}
export const expire = () => q('SELECT rwm.expire_reservations()').catch(() => {});
/* Tampilan baca (dashboard/denah): kedaluwarsa reservasi cukup dibersihkan maks. sekali per 15 dtk per instance.
   Aksi reservasi/konfirmasi/alokasi tetap memanggil expire() penuh sebelum mengubah data. */
let lastExpire = 0;
const expireForRead = () => { if (Date.now() - lastExpire < 15_000) return null; lastExpire = Date.now(); return expire(); };

/* ---------- inventaris & denah ---------- */
const BED_SQL = `SELECT b.bed_id, b.code, b.label, b.status, b.capabilities, b.is_operational, b.status_changed_at, b.sort_order, b.bed_class, b.class_to::text AS class_to, b.verified_at,
    r.room_id, r.code AS room_code, r.name AS room_name, r.isolation, r.negative_pressure,
    COALESCE(r.class_code, w.class_code) AS class_code, COALESCE(r.gender_policy, w.gender_policy) AS gender_policy,
    w.ward_id, w.code AS ward_code, w.name AS ward_name, w.care_type, w.esi_zone, f.floor_id, f.level, f.name AS floor_name, bd.building_id, bd.code AS building_code, bd.name AS building_name
  FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = r.ward_id JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
  WHERE r.is_active AND w.is_active AND f.is_active AND bd.is_active`;

export async function wardMap(wardId, { showPatient }) {
  await expireForRead();
  const beds = await q(`${BED_SQL} AND w.ward_id = $1 ORDER BY r.sort_order, r.code, b.sort_order, b.code`, [wardId]);
  const ids = beds.map(b => b.bed_id);
  const [occ, res, tasks] = await Promise.all([
    ids.length ? q(`SELECT a.bed_id, a.assignment_id, a.started_at, a.encounter_id, p.full_name, p.mrn, p.gender_code, p.birth_date::text AS birth_date, p.patient_status,
        e.encounter_number, e.triage_level FROM rwm.assignment a JOIN reg.patient p ON p.patient_id = a.patient_id JOIN reg.encounter e ON e.encounter_id = a.encounter_id
        WHERE a.status = 'active' AND a.bed_id = ANY($1::uuid[])`, [ids]) : [],
    ids.length ? q(`SELECT rs.bed_id, rs.reservation_id, rs.status, rs.expires_at, rq.request_number, p.full_name, p.mrn FROM rwm.reservation rs JOIN rwm.bed_request rq ON rq.request_id = rs.request_id
        JOIN reg.patient p ON p.patient_id = rq.patient_id WHERE rs.status IN ('active','confirmed') AND rs.bed_id = ANY($1::uuid[])`, [ids]) : [],
    ids.length ? q(`SELECT bed_id, 'cleaning' AS kind, task_id AS id, opened_at, NULL AS reason FROM rwm.cleaning_task WHERE status = 'open' AND bed_id = ANY($1::uuid[])
        UNION ALL SELECT bed_id, kind, ticket_id, opened_at, reason FROM rwm.maintenance_ticket WHERE status = 'open' AND bed_id = ANY($1::uuid[])`, [ids]) : [],
  ]);
  const mask = n => String(n || '').split(' ').map((w, i) => (i === 0 ? w : `${w[0] || ''}.`)).join(' ');
  return beds.map(b => {
    const o = occ.find(x => x.bed_id === b.bed_id); const r = res.find(x => x.bed_id === b.bed_id);
    return { ...b,
      occupant: o ? { ...o, full_name: showPatient ? o.full_name : mask(o.full_name), mrn: showPatient ? o.mrn : null, birth_date: showPatient ? o.birth_date : null } : null,
      reservation: r ? { ...r, full_name: showPatient ? r.full_name : mask(r.full_name), mrn: showPatient ? r.mrn : null } : null,
      task: tasks.find(x => x.bed_id === b.bed_id) || null };
  });
}

export async function locationTree() {
  const [buildings, floors, wards] = await Promise.all([
    q(`SELECT * FROM rwm.building ORDER BY sort_order, code`),
    q(`SELECT * FROM rwm.floor ORDER BY level`),
    q(`SELECT w.*, (SELECT COUNT(*)::int FROM rwm.room r WHERE r.ward_id = w.ward_id) AS n_rooms,
        (SELECT COUNT(*)::int FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id WHERE r.ward_id = w.ward_id) AS n_beds
       FROM rwm.ward w ORDER BY w.name`),
  ]);
  return buildings.map(b => ({ ...b, floors: floors.filter(f => f.building_id === b.building_id).map(f => ({ ...f, wards: wards.filter(w => w.floor_id === f.floor_id) })) }));
}

/* Pilihan ruangan tujuan untuk permintaan bed: ruangan aktif yang kompatibel + jumlah bed tersedia */
export async function wardOptions(care) {
  const types = COMPAT[care] && care !== 'igd' ? COMPAT[care] : null;
  if (!types) return [];
  return q(`SELECT w.ward_id, w.name, w.care_type, f.level, bd.name AS building,
      COUNT(b.bed_id) FILTER (WHERE b.status = 'available' AND b.is_operational AND r.is_active)::int AS available
    FROM rwm.ward w JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
      LEFT JOIN rwm.room r ON r.ward_id = w.ward_id LEFT JOIN rwm.bed b ON b.room_id = r.room_id
    WHERE w.is_active AND f.is_active AND bd.is_active AND w.care_type = ANY($1)
    GROUP BY w.ward_id, f.level, bd.name, bd.sort_order ORDER BY bd.sort_order, bd.name, f.level, w.name`, [types]);
}

/* ---------- dashboard ---------- */
export async function dashboard() {
  await expireForRead();
  const [byStatus, wards, igd, requests] = await Promise.all([
    q(`SELECT b.status, COUNT(*)::int AS n FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = r.ward_id
       JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
       WHERE r.is_active AND w.is_active AND f.is_active AND bd.is_active GROUP BY b.status`),
    q(`SELECT w.ward_id, w.code, w.name, w.care_type, w.class_code, w.esi_zone, f.floor_id, f.level, f.name AS floor_name, bd.building_id, bd.code AS building_code, bd.name AS building_name,
        COUNT(b.bed_id)::int AS total, COUNT(*) FILTER (WHERE b.status = 'available')::int AS available, COUNT(*) FILTER (WHERE b.status = 'occupied')::int AS occupied,
        COUNT(*) FILTER (WHERE b.status = 'reserved')::int AS reserved, COUNT(*) FILTER (WHERE b.status IN ('cleaning','maintenance','closed'))::int AS non_operational
      FROM rwm.ward w JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
      LEFT JOIN rwm.room r ON r.ward_id = w.ward_id AND r.is_active LEFT JOIN rwm.bed b ON b.room_id = r.room_id
      WHERE w.is_active AND f.is_active AND bd.is_active GROUP BY w.ward_id, f.floor_id, bd.building_id ORDER BY bd.sort_order, bd.code, f.level, w.name`),
    // Antrean IGD hari ini yang belum mendapat bed rawat inap (prioritas klinis: ESI)
    q(`SELECT r.registration_id, e.encounter_id, e.encounter_number, e.triage_level, e.status AS encounter_status, r.created_at, p.patient_id, p.full_name, p.mrn, p.gender_code, p.patient_status,
        (SELECT rq.status FROM rwm.bed_request rq WHERE rq.encounter_id = e.encounter_id ORDER BY rq.created_at DESC LIMIT 1) AS request_status,
        (SELECT w.name || ' / ' || b.label FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id
          WHERE a.encounter_id = e.encounter_id AND a.status = 'active' LIMIT 1) AS location,
        (SELECT w.care_type FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id
          WHERE a.encounter_id = e.encounter_id AND a.status = 'active' LIMIT 1) AS location_care
      FROM reg.registration r JOIN reg.encounter e ON e.registration_id = r.registration_id JOIN reg.patient p ON p.patient_id = r.patient_id
      WHERE r.visit_type = 'emergency' AND r.registration_status <> 'cancelled' AND e.status NOT IN ('finished','cancelled') AND r.service_date >= $1::date - 1
      ORDER BY COALESCE(e.triage_level, 9), r.created_at LIMIT 50`, [todayJakarta()]),
    listRequests({ open: true }),
  ]);
  const igdQueue = igd.filter(x => !x.location_care || x.location_care === 'igd');
  // Rekomendasi tiap permintaan dihitung paralel (bukan satu per satu)
  await Promise.all(requests.filter(r => r.status === 'submitted').map(async r => { const m = await matchBeds(r, { limit: 1 }); r.recommendation = m.candidates[0] || null; r.excluded = m.excludedTotal; }));
  return { byStatus: Object.fromEntries(byStatus.map(x => [x.status, x.n])), wards, igdQueue, requests, synced_at: new Date().toISOString() };
}

/* ---------- bed request ---------- */
export async function listRequests({ open = false, encounterId = null } = {}) {
  return q(`SELECT rq.*, p.full_name, p.mrn, p.gender_code, p.patient_status, e.encounter_number, e.triage_level AS current_esi, u.nama AS created_by_nama,
      (SELECT jsonb_build_object('reservation_id', rs.reservation_id, 'status', rs.status, 'expires_at', rs.expires_at, 'bed_id', b.bed_id, 'bed', b.label, 'room', COALESCE(NULLIF(ro.name, ''), ro.code), 'ward', w.name, 'ward_id', w.ward_id, 'building', bd.name, 'level', f.level, 'override_reason', rs.override_reason)
        FROM rwm.reservation rs JOIN rwm.bed b ON b.bed_id = rs.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
        WHERE rs.request_id = rq.request_id AND rs.status IN ('active','confirmed') LIMIT 1) AS reservation,
      (SELECT jsonb_build_object('bed', b.label, 'room', COALESCE(NULLIF(ro.name, ''), ro.code), 'ward', w.name, 'building', bd.name, 'level', f.level, 'started_at', a.started_at, 'status', a.status)
        FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
        WHERE a.request_id = rq.request_id ORDER BY a.started_at DESC LIMIT 1) AS assignment,
      (SELECT jsonb_build_object('bed', b.label, 'room', COALESCE(NULLIF(ro.name, ''), ro.code), 'ward', w.name, 'building', bd.name, 'level', f.level, 'care_type', w.care_type)
        FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bd ON bd.building_id = f.building_id
        WHERE a.encounter_id = rq.encounter_id AND a.status = 'active' LIMIT 1) AS current_location,
      COALESCE(du.nama, rq.dpjp_name) AS dpjp_display, dg.nama AS dpjp_group,
      (SELECT jsonb_build_object('ward', pw.name, 'building', pb.name, 'level', pf.level) FROM rwm.ward pw JOIN rwm.floor pf ON pf.floor_id = pw.floor_id JOIN rwm.building pb ON pb.building_id = pf.building_id
        WHERE pw.ward_id = rq.preferred_ward_id) AS preferred_ward
    FROM rwm.bed_request rq JOIN reg.patient p ON p.patient_id = rq.patient_id JOIN reg.encounter e ON e.encounter_id = rq.encounter_id LEFT JOIN users u ON u.id = rq.created_by
      LEFT JOIN users du ON du.id = rq.dpjp_user_id LEFT JOIN user_groups dg ON dg.id = du.group_id
    WHERE ($1::boolean IS FALSE OR rq.status IN ('submitted','reserved','confirmed')) AND ($2::uuid IS NULL OR rq.encounter_id = $2)
    ORDER BY CASE WHEN rq.status IN ('submitted','reserved','confirmed') THEN 0 ELSE 1 END, rq.clinical_priority, rq.created_at LIMIT 200`, [open, encounterId]);
}

/* Notifikasi ke petugas penentu kamar (hak svc.bed.request.allocate via golongan, aktif). Permintaan dari IGD diutamakan ke
   petugas ber-unit kerja IGD; bila tidak ada, ke semua petugas berwenang. Gagal kirim tidak membatalkan permintaan. */
async function notifyAllocators(unitKode, title, message) {
  const base = `FROM users u JOIN role_menu_permissions p ON p.group_id = u.group_id WHERE p.menu_code = '${MENU.allocate}' AND p.can_write AND u.active`;
  try {
    const r = unitKode ? await q(`INSERT INTO notifications (user_id, level, title, message) SELECT DISTINCT u.id, 'warning', $1, $2 ${base}
        AND EXISTS (SELECT 1 FROM user_units uu JOIN units un ON un.id = uu.unit_id WHERE uu.user_id = u.id AND un.kode = $3) RETURNING id`, [title, message, unitKode]) : [];
    if (!r.length) await q(`INSERT INTO notifications (user_id, level, title, message) SELECT DISTINCT u.id, 'warning', $1, $2 ${base}`, [title, message]);
  } catch { /* notifikasi bersifat best-effort */ }
}

export async function createRequest(b, user) {
  const enc = await one(`SELECT e.encounter_id, e.patient_id, e.triage_level, e.status, e.encounter_class, r.payer_code, p.gender_code, p.patient_status
    FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id JOIN reg.patient p ON p.patient_id = e.patient_id WHERE e.encounter_id = $1`, [b.encounter_id]);
  if (!enc) throw new RwmError('Kunjungan (encounter) tidak ditemukan.', 404);
  if (['finished', 'cancelled'].includes(enc.status)) throw new RwmError('Kunjungan sudah selesai/dibatalkan.', 409);
  if (!COMPAT[b.target_care_type] || b.target_care_type === 'igd') throw new RwmError('Pilih tujuan unit perawatan.');
  const pr = Number(b.clinical_priority);
  if (![1, 2, 3, 4].includes(pr)) throw new RwmError('Tetapkan prioritas klinis.');
  // DPJP wajib dipilih dari master pengguna (dokter aktif); bila kosong pakai DPJP utama episode yang sudah ditugaskan
  let dpjpId = Number(b.dpjp_user_id) || null;
  if (!dpjpId) dpjpId = (await one(`SELECT user_id FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`, [enc.encounter_id]))?.user_id || null;
  if (!dpjpId) throw new RwmError('Pilih DPJP yang memutuskan rawat inap dari daftar dokter.', 400, { field: 'dpjp_user_id' });
  const dpjp = await one(`SELECT u.id, u.nama FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = $1 AND u.active AND g.kode = ANY($2)`, [dpjpId, DOCTOR_GROUPS]);
  if (!dpjp) throw new RwmError('DPJP harus dokter aktif di master pengguna.', 400, { field: 'dpjp_user_id' });
  // Ruangan tujuan (opsional): harus aktif & kompatibel dengan jenis unit — dipakai sebagai bobot matching, bukan hard constraint
  let wardId = null;
  if (b.preferred_ward_id) {
    const w = await one(`SELECT ward_id, care_type FROM rwm.ward WHERE ward_id = $1 AND is_active`, [String(b.preferred_ward_id)]).catch(() => null);
    if (!w || !COMPAT[b.target_care_type].includes(w.care_type)) throw new RwmError('Ruangan tujuan tidak sesuai dengan jenis unit perawatan.', 400, { field: 'preferred_ward_id' });
    wardId = w.ward_id;
  }
  const needs = (Array.isArray(b.needs) ? b.needs : []).filter(n => CAPABILITY[n]);
  const iso = ISOLATION[b.isolation_need] ? b.isolation_need : 'none';
  const cls = v => (CLASS_RANK[v] != null ? v : null);
  const id = crypto.randomUUID();
  const day = todayJakarta().replace(/-/g, '');
  const seq = (await one(`INSERT INTO reg.counter (scope, value) VALUES ($1, 1) ON CONFLICT (scope) DO UPDATE SET value = reg.counter.value + 1 RETURNING value`, [`BEDREQ|${day}`])).value;
  const number = `BR-${day}-${String(seq).padStart(3, '0')}`;
  await run([
    [`INSERT INTO rwm.bed_request (request_id, request_number, patient_id, encounter_id, source, decision, target_care_type, clinical_priority, esi_level, needs, isolation_need,
        patient_gender, class_entitlement, class_preference, payer_code, dpjp_name, clinical_notes, created_by, dpjp_user_id, preferred_ward_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20)`,
    [id, number, enc.patient_id, enc.encounter_id, enc.encounter_class === 'EMER' ? 'igd' : 'outpatient', b.decision === 'observation' ? 'observation' : 'admit', b.target_care_type, pr,
      enc.triage_level, needs, iso, enc.gender_code, cls(b.class_entitlement), cls(b.class_preference), b.payer_code || enc.payer_code, dpjp.nama, String(b.clinical_notes || '').trim().slice(0, 2000), user.id, dpjp.id, wardId]],
    auditQ(user.id, 'REQUEST_SUBMIT', 'bed_request', id, { patientId: enc.patient_id, detail: { number, care: b.target_care_type, priority: pr, needs, isolation: iso } }),
    outboxQ('BedRequestSubmitted', id, user.id, { request: number, careType: b.target_care_type, priority: pr }),
  ]).catch(e => { if (e.extra?.code === 'DUPLICATE') throw new RwmError('Pasien ini sudah memiliki permintaan bed yang masih berjalan.', 409); throw e; });
  await notifyAllocators(enc.encounter_class === 'EMER' ? 'IGD' : null, 'Permintaan bed baru — tentukan kamar',
    `${number} · DPJP ${dpjp.nama} · ${CARE_TYPE[b.target_care_type]}. Buka Loket/Permintaan Bed untuk menentukan kamar.`);
  return { request_id: id, request_number: number };
}

/* ---------- matching hybrid: hard constraints → klinis → administratif ---------- */
export async function matchBeds(reqOrId, { limit = 10 } = {}) {
  const r = typeof reqOrId === 'object' ? reqOrId : await one('SELECT * FROM rwm.bed_request WHERE request_id = $1', [reqOrId]);
  if (!r) throw new RwmError('Permintaan tidak ditemukan.', 404);
  const beds = await q(`${BED_SQL}`);
  const excluded = {}; const out = [];
  const ex = k => { excluded[k] = (excluded[k] || 0) + 1; };
  const isoOk = (need, room) => need === 'none' || (need === 'contact' && room.isolation !== 'none')
    || (need === 'droplet' && ['droplet', 'airborne'].includes(room.isolation)) || (need === 'airborne' && room.isolation === 'airborne' && room.negative_pressure);
  for (const b of beds) {
    // 1. Hard constraints (keselamatan) — gagal = tidak ditampilkan sebagai layak
    if (b.status !== 'available' || !b.is_operational) { ex(`Status ${BED_STATUS[b.status]}`); continue; }
    if (!COMPAT[r.target_care_type].includes(b.care_type)) { ex('Jenis unit tidak sesuai'); continue; }
    // Hanya alat yang tidak bisa dipindah/terbatas (ventilator, inkubator) yang menjadi hard constraint;
    // oksigen, infusion/syringe pump, suction, dan monitor dapat disiapkan portabel → syarat lunak (bobot skor).
    const missing = (r.needs || []).filter(n => !(b.capabilities || []).includes(n));
    if (missing.some(n => SCARCE.includes(n))) { ex('Alat kritis tidak tersedia (ventilator/inkubator)'); continue; }
    if (!isoOk(r.isolation_need, b)) { ex('Kebutuhan isolasi tidak terpenuhi'); continue; }
    if (r.target_care_type === 'isolation' && b.isolation === 'none') { ex('Bukan ruang isolasi'); continue; }
    if (b.gender_policy !== 'mixed' && r.patient_gender && ['male', 'female'].includes(r.patient_gender) && b.gender_policy !== r.patient_gender) { ex('Kebijakan gender ruang'); continue; }
    // 2. Prioritas/kecocokan klinis
    let score = 100; const reasons = []; const notes = [];
    if (b.care_type === r.target_care_type) { score += 15; reasons.push(`Unit ${CARE_TYPE[b.care_type]} sesuai tujuan`); }
    else { reasons.push(`Unit ${CARE_TYPE[b.care_type]} kompatibel`); notes.push('Bukan unit utama yang diminta'); }
    if (r.preferred_ward_id) {
      if (b.ward_id === r.preferred_ward_id) { score += 25; reasons.push(`Ruangan tujuan sesuai permintaan (${b.ward_name})`); }
      else notes.push('Di luar ruangan tujuan yang diminta');
    }
    const have = (r.needs || []).filter(n => !missing.includes(n));
    if (have.length) { score += 5 * have.length; reasons.push(`Alat tersedia: ${have.map(n => CAPABILITY[n]).join(', ')}`); }
    if (missing.length) notes.push(`Siapkan alat portabel: ${missing.map(n => PORTABLE[n] || CAPABILITY[n]).join(', ')}`);
    const wasted = (b.capabilities || []).filter(c => SCARCE.includes(c) && !(r.needs || []).includes(c));
    if (wasted.length) { score -= 12 * wasted.length; notes.push(`Memakai bed ber-${wasted.map(c => CAPABILITY[c].toLowerCase()).join(', ')} yang tidak dibutuhkan`); }
    if (r.isolation_need !== 'none') { score += b.isolation === r.isolation_need ? 8 : 3; reasons.push(`Isolasi ${ISOLATION[b.isolation].toLowerCase()}`); }
    // 3. Administratif — hanya setelah kelayakan klinis
    const rank = CLASS_RANK[b.class_code] ?? 0; const hak = r.class_entitlement ? CLASS_RANK[r.class_entitlement] : null;
    if (r.class_preference && b.class_code === r.class_preference) { score += 8; reasons.push(`Kelas ${b.class_code} sesuai pilihan`); }
    else if (hak != null && b.class_code === r.class_entitlement) { score += 6; reasons.push(`Kelas ${b.class_code} sesuai hak`); }
    if (hak != null && b.class_code !== 'NONE' && rank > hak && b.class_code !== r.class_preference) { score -= 6; notes.push(`Kelas ${b.class_code} di atas hak (${r.class_entitlement}) — perlu persetujuan naik kelas`); }
    if (hak != null && b.class_code !== 'NONE' && rank < hak) { score -= 4; notes.push(`Kelas ${b.class_code} di bawah hak (${r.class_entitlement}) — konfirmasi pasien/penjamin`); }
    out.push({ ...b, score, reasons, notes });
  }
  out.sort((a, b) => b.score - a.score || a.building_code.localeCompare(b.building_code) || a.level - b.level || a.ward_name.localeCompare(b.ward_name) || a.room_code.localeCompare(b.room_code) || a.code.localeCompare(b.code));
  return { candidates: out.slice(0, limit), total: out.length, excluded, excludedTotal: Object.values(excluded).reduce((a, b) => a + b, 0) };
}

/* ---------- reservasi → konfirmasi ruangan → alokasi ---------- */
export async function reserve({ request_id, bed_id, override_reason }, user) {
  await expire();
  const r = await one('SELECT * FROM rwm.bed_request WHERE request_id = $1', [request_id]);
  if (!r) throw new RwmError('Permintaan tidak ditemukan.', 404);
  if (r.status !== 'submitted') throw new RwmError('Permintaan ini sudah memiliki reservasi/alokasi.', 409);
  const m = await matchBeds(r, { limit: 500 });
  const idx = m.candidates.findIndex(c => c.bed_id === bed_id);
  if (idx < 0) throw new RwmError('Bed tidak lolos kriteria keselamatan (hard constraints) atau sudah tidak tersedia.', 409, { code: 'NOT_ELIGIBLE' });
  const pick = m.candidates[idx];
  const isOverride = idx > 0 && pick.score < m.candidates[0].score;
  if (isOverride && String(override_reason || '').trim().length < 10) throw new RwmError('Bed yang dipilih bukan rekomendasi teratas — tuliskan alasan override (min. 10 karakter).', 400, { code: 'OVERRIDE_REASON' });
  const rid = crypto.randomUUID();
  await run([
    transitionQ(bed_id, ['available'], 'reserved', `Reservasi ${r.request_number}`, 'reservation', rid, user.id),
    [`INSERT INTO rwm.reservation (reservation_id, bed_id, request_id, expires_at, match_score, match_reasons, override_reason, created_by)
      VALUES ($1,$2,$3, now() + interval '${RESERVE_MIN} minutes', $4, $5, $6, $7)`, [rid, bed_id, request_id, pick.score, JSON.stringify({ reasons: pick.reasons, notes: pick.notes }), isOverride ? String(override_reason).trim() : null, user.id]],
    [`SELECT rwm.assert((SELECT status FROM rwm.bed_request WHERE request_id = $1) = 'submitted', 'RWM_STATE:Permintaan sudah diproses petugas lain.')`, [request_id]],
    [`UPDATE rwm.bed_request SET status = 'reserved', updated_at = now() WHERE request_id = $1`, [request_id]],
    auditQ(user.id, isOverride ? 'RESERVE_OVERRIDE' : 'RESERVE', 'reservation', rid, { patientId: r.patient_id, detail: { request: r.request_number, bed: `${pick.ward_name} ${pick.room_code}/${pick.label}`, score: pick.score, rank: idx + 1, override: isOverride ? override_reason : null } }),
    outboxQ('BedReserved', bed_id, user.id, { reservationId: rid, request: r.request_number, expiresInMin: RESERVE_MIN }),
  ]);
  return { reservation_id: rid, expires_in_min: RESERVE_MIN, override: isOverride };
}

/* Ruangan pemilik bed / reservasi — untuk membatasi aksi perawat ke ruangannya sendiri */
export const bedWardId = async bedId => (await one(`SELECT r.ward_id FROM rwm.bed b JOIN rwm.room r ON r.room_id = b.room_id WHERE b.bed_id = $1`, [bedId]).catch(() => null))?.ward_id || null;
export const reservationWardId = async id => (await one(`SELECT r.ward_id FROM rwm.reservation rs JOIN rwm.bed b ON b.bed_id = rs.bed_id JOIN rwm.room r ON r.room_id = b.room_id WHERE rs.reservation_id = $1`, [id]).catch(() => null))?.ward_id || null;

async function reservationOf(id) {
  const rs = await one(`SELECT rs.*, rq.patient_id, rq.encounter_id, rq.request_number FROM rwm.reservation rs JOIN rwm.bed_request rq ON rq.request_id = rs.request_id WHERE rs.reservation_id = $1`, [id]);
  if (!rs) throw new RwmError('Reservasi tidak ditemukan.', 404);
  return rs;
}
export async function confirmReservation(id, user) {
  await expire();
  const rs = await reservationOf(id);
  if (rs.status !== 'active') throw new RwmError(rs.status === 'confirmed' ? 'Reservasi sudah dikonfirmasi.' : 'Reservasi sudah tidak aktif.', 409);
  await run([
    [`UPDATE rwm.reservation SET status = 'confirmed', confirmed_by = $2, confirmed_at = now(), expires_at = now() + interval '60 minutes' WHERE reservation_id = $1 AND status = 'active'`, [id, user.id]],
    [`UPDATE rwm.bed_request SET status = 'confirmed', updated_at = now() WHERE request_id = $1`, [rs.request_id]],
    auditQ(user.id, 'RESERVATION_CONFIRM', 'reservation', id, { patientId: rs.patient_id, detail: { request: rs.request_number } }),
  ]);
}
export async function releaseReservation(id, reason, user) {
  const rs = await reservationOf(id);
  if (!['active', 'confirmed'].includes(rs.status)) throw new RwmError('Reservasi sudah tidak aktif.', 409);
  if (String(reason || '').trim().length < 5) throw new RwmError('Alasan pelepasan wajib diisi.');
  await run([
    [`UPDATE rwm.reservation SET status = 'released', closed_at = now(), close_reason = $2 WHERE reservation_id = $1`, [id, String(reason).trim()]],
    [`UPDATE rwm.bed_request SET status = 'submitted', updated_at = now() WHERE request_id = $1`, [rs.request_id]],
    transitionQ(rs.bed_id, ['reserved'], 'available', `Reservasi dilepas: ${String(reason).trim()}`, 'reservation', id, user.id),
    auditQ(user.id, 'RESERVATION_RELEASE', 'reservation', id, { patientId: rs.patient_id, detail: { reason } }),
  ]);
}
// Alokasi final (idempotent): reservasi terkonfirmasi → penempatan aktif; lokasi lama (mis. bed IGD) ditutup → cleaning
export async function allocate(reservationId, user) {
  await expire();
  const rs = await reservationOf(reservationId);
  const rq = await one(`SELECT dpjp_user_id FROM rwm.bed_request WHERE request_id = $1`, [rs.request_id]);
  if (rs.status === 'converted') { const a = await one(`SELECT assignment_id FROM rwm.assignment WHERE request_id = $1 ORDER BY started_at DESC LIMIT 1`, [rs.request_id]); return { assignment_id: a?.assignment_id, idempotent: true }; }
  if (rs.status !== 'confirmed') throw new RwmError(rs.status === 'active' ? 'Menunggu konfirmasi kesiapan ruangan.' : 'Reservasi sudah tidak aktif.', 409);
  const prev = await one(`SELECT assignment_id, bed_id FROM rwm.assignment WHERE encounter_id = $1 AND status = 'active'`, [rs.encounter_id]);
  const aid = crypto.randomUUID();
  const qs = [];
  if (prev) {
    qs.push([`UPDATE rwm.assignment SET status = 'ended', ended_at = now(), end_reason = 'transfer', ended_by = $2 WHERE assignment_id = $1 AND status = 'active'`, [prev.assignment_id, user.id]]);
    qs.push(transitionQ(prev.bed_id, ['occupied'], 'cleaning', 'Pasien pindah ke rawat inap', 'assignment', prev.assignment_id, user.id));
    qs.push([`INSERT INTO rwm.cleaning_task (bed_id, reason) VALUES ($1, 'transfer') ON CONFLICT DO NOTHING`, [prev.bed_id]]);
  }
  qs.push(transitionQ(rs.bed_id, ['reserved'], 'occupied', `Alokasi ${rs.request_number}`, 'assignment', aid, user.id),
    [`INSERT INTO rwm.assignment (assignment_id, bed_id, patient_id, encounter_id, request_id, started_by) VALUES ($1,$2,$3,$4,$5,$6)`, [aid, rs.bed_id, rs.patient_id, rs.encounter_id, rs.request_id, user.id]],
    [`UPDATE rwm.reservation SET status = 'converted', closed_at = now() WHERE reservation_id = $1 AND status = 'confirmed'`, [reservationId]],
    [`UPDATE rwm.bed_request SET status = 'allocated', updated_at = now() WHERE request_id = $1`, [rs.request_id]],
    ...(rq?.dpjp_user_id ? dpjpSyncQ(rs.encounter_id, rq.dpjp_user_id, user.id, `DPJP rawat inap (${rs.request_number})`) : []),
    auditQ(user.id, 'ALLOCATE', 'assignment', aid, { patientId: rs.patient_id, detail: { request: rs.request_number, from_bed: prev?.bed_id || null } }),
    outboxQ('BedAllocated', rs.bed_id, user.id, { assignmentId: aid, request: rs.request_number }),
    outboxQ('PatientLocationChanged', rs.patient_id, user.id, { encounterId: rs.encounter_id, toBed: rs.bed_id, fromBed: prev?.bed_id || null }));
  await run(qs);
  return { assignment_id: aid };
}

/* Penempatan langsung ke bed zona IGD (tahap 2 workflow) — tidak menunda tindakan penyelamatan */
export async function placeInIgd({ encounter_id, bed_id }, user) {
  const b = await one(`${BED_SQL} AND b.bed_id = $1`, [bed_id]);
  if (!b) throw new RwmError('Bed tidak ditemukan.', 404);
  if (b.care_type !== 'igd') throw new RwmError('Penempatan langsung hanya untuk bed zona IGD; rawat inap melalui permintaan bed.', 409);
  const e = await one(`SELECT encounter_id, patient_id, status FROM reg.encounter WHERE encounter_id = $1`, [encounter_id]);
  if (!e || ['finished', 'cancelled'].includes(e.status)) throw new RwmError('Kunjungan tidak aktif.', 409);
  const prev = await one(`SELECT assignment_id, bed_id FROM rwm.assignment WHERE encounter_id = $1 AND status = 'active'`, [encounter_id]);
  const aid = crypto.randomUUID(); const qs = [];
  if (prev) {
    qs.push([`UPDATE rwm.assignment SET status = 'ended', ended_at = now(), end_reason = 'transfer', ended_by = $2 WHERE assignment_id = $1`, [prev.assignment_id, user.id]],
      transitionQ(prev.bed_id, ['occupied'], 'cleaning', 'Pindah zona IGD', 'assignment', prev.assignment_id, user.id),
      [`INSERT INTO rwm.cleaning_task (bed_id, reason) VALUES ($1, 'transfer') ON CONFLICT DO NOTHING`, [prev.bed_id]]);
  }
  qs.push(transitionQ(bed_id, ['available'], 'occupied', 'Penempatan IGD', 'assignment', aid, user.id),
    [`INSERT INTO rwm.assignment (assignment_id, bed_id, patient_id, encounter_id, started_by) VALUES ($1,$2,$3,$4,$5)`, [aid, bed_id, e.patient_id, encounter_id, user.id]],
    auditQ(user.id, 'PLACE_IGD', 'assignment', aid, { patientId: e.patient_id, detail: { bed: `${b.ward_name} ${b.label}`, zone: b.esi_zone } }),
    outboxQ('PatientLocationChanged', e.patient_id, user.id, { encounterId: encounter_id, toBed: bed_id, fromBed: prev?.bed_id || null }));
  await run(qs);
  return { assignment_id: aid };
}

/* ---------- pulang / meninggal / rujuk → bed cleaning (tidak langsung tersedia) ---------- */
export async function endAssignment(assignmentId, reason, note, user) {
  if (!['discharge', 'death', 'referral', 'cancel'].includes(reason)) throw new RwmError('Pilih alasan.');
  const a = await one(`SELECT * FROM rwm.assignment WHERE assignment_id = $1`, [assignmentId]);
  if (!a || a.status !== 'active') throw new RwmError('Penempatan sudah tidak aktif.', 409);
  if (await one(`SELECT 1 FROM rwm.transfer WHERE assignment_id = $1 AND status = 'requested'`, [assignmentId])) throw new RwmError('Masih ada permintaan transfer; batalkan dulu.', 409);
  await run([
    [`UPDATE rwm.assignment SET status = 'ended', ended_at = now(), end_reason = $2, ended_by = $3 WHERE assignment_id = $1 AND status = 'active'`, [assignmentId, reason, user.id]],
    transitionQ(a.bed_id, ['occupied'], 'cleaning', `Pasien keluar (${reason})${note ? `: ${note}` : ''}`, 'assignment', assignmentId, user.id),
    [`INSERT INTO rwm.cleaning_task (bed_id, reason) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [a.bed_id, reason]],
    // Pasien keluar fisik (bukan pembatalan) → episode ditutup agar tidak muncul lagi sebagai aktif di worklist IGD/RI
    ...(reason === 'cancel' ? [] : [
      [`UPDATE reg.encounter SET status = 'finished', period_end = COALESCE(period_end, now()) WHERE encounter_id = $1 AND status NOT IN ('finished','cancelled')`, [a.encounter_id]],
      [`UPDATE wl.encounter_state SET service_status = 'finished', version = version + 1, updated_at = now(), updated_by = $2 WHERE encounter_id = $1`, [a.encounter_id, user.id]],
    ]),
    auditQ(user.id, 'DISCHARGE', 'assignment', assignmentId, { patientId: a.patient_id, detail: { reason, note } }),
    outboxQ('PatientLocationChanged', a.patient_id, user.id, { encounterId: a.encounter_id, fromBed: a.bed_id, toBed: null, reason }),
  ]);
}

/* ---------- transfer: lokasi asal tidak ditutup sebelum tujuan menerima ---------- */
export async function requestTransfer({ assignment_id, to_bed_id, reason }, user) {
  const a = await one(`SELECT * FROM rwm.assignment WHERE assignment_id = $1`, [assignment_id]);
  if (!a || a.status !== 'active') throw new RwmError('Penempatan tidak aktif.', 409);
  if (String(reason || '').trim().length < 5) throw new RwmError('Alasan transfer wajib diisi.');
  if (a.bed_id === to_bed_id) throw new RwmError('Pilih bed tujuan yang berbeda.');
  const tid = crypto.randomUUID();
  await run([
    transitionQ(to_bed_id, ['available'], 'reserved', 'Tujuan transfer', 'transfer', tid, user.id),
    [`INSERT INTO rwm.transfer (transfer_id, assignment_id, from_bed_id, to_bed_id, reason, requested_by) VALUES ($1,$2,$3,$4,$5,$6)`, [tid, assignment_id, a.bed_id, to_bed_id, String(reason).trim(), user.id]],
    auditQ(user.id, 'TRANSFER_REQUEST', 'transfer', tid, { patientId: a.patient_id, detail: { reason } }),
  ]);
  return { transfer_id: tid };
}
export async function decideTransfer(id, accept, note, user) {
  const t = await one(`SELECT t.*, a.patient_id, a.encounter_id, a.request_id FROM rwm.transfer t JOIN rwm.assignment a ON a.assignment_id = t.assignment_id WHERE t.transfer_id = $1`, [id]);
  if (!t || t.status !== 'requested') throw new RwmError('Transfer sudah diproses.', 409);
  if (!accept) {
    await run([[`UPDATE rwm.transfer SET status = 'rejected', decided_by = $2, decided_at = now(), decision_note = $3 WHERE transfer_id = $1 AND status = 'requested'`, [id, user.id, note || null]],
      transitionQ(t.to_bed_id, ['reserved'], 'available', 'Transfer ditolak/dibatalkan', 'transfer', id, user.id),
      auditQ(user.id, 'TRANSFER_REJECT', 'transfer', id, { patientId: t.patient_id, detail: { note } })]);
    return;
  }
  const aid = crypto.randomUUID();
  await run([
    [`UPDATE rwm.transfer SET status = 'accepted', decided_by = $2, decided_at = now(), decision_note = $3 WHERE transfer_id = $1 AND status = 'requested'`, [id, user.id, note || null]],
    [`UPDATE rwm.assignment SET status = 'ended', ended_at = now(), end_reason = 'transfer', ended_by = $2 WHERE assignment_id = $1 AND status = 'active'`, [t.assignment_id, user.id]],
    transitionQ(t.from_bed_id, ['occupied'], 'cleaning', 'Pasien dipindah', 'transfer', id, user.id),
    [`INSERT INTO rwm.cleaning_task (bed_id, reason) VALUES ($1, 'transfer') ON CONFLICT DO NOTHING`, [t.from_bed_id]],
    transitionQ(t.to_bed_id, ['reserved'], 'occupied', 'Transfer diterima', 'transfer', id, user.id),
    [`INSERT INTO rwm.assignment (assignment_id, bed_id, patient_id, encounter_id, request_id, started_by) VALUES ($1,$2,$3,$4,$5,$6)`, [aid, t.to_bed_id, t.patient_id, t.encounter_id, t.request_id, user.id]],
    auditQ(user.id, 'TRANSFER_ACCEPT', 'transfer', id, { patientId: t.patient_id }),
    outboxQ('BedTransferAccepted', t.to_bed_id, user.id, { transferId: id }),
    outboxQ('PatientLocationChanged', t.patient_id, user.id, { encounterId: t.encounter_id, fromBed: t.from_bed_id, toBed: t.to_bed_id }),
  ]);
}

/* ---------- operasional: cleaning, maintenance, penutupan ---------- */
export async function completeCleaning(bedId, note, user) {
  const t = await one(`SELECT task_id FROM rwm.cleaning_task WHERE bed_id = $1 AND status = 'open'`, [bedId]);
  await run([
    ...(t ? [[`UPDATE rwm.cleaning_task SET status = 'done', done_at = now(), done_by = $2, note = $3 WHERE task_id = $1`, [t.task_id, user.id, note || null]]] : []),
    transitionQ(bedId, ['cleaning'], 'available', 'Cleaning selesai & terverifikasi', 'cleaning', t?.task_id || null, user.id),
    auditQ(user.id, 'CLEANING_DONE', 'bed', bedId, { detail: { note } }),
    outboxQ('BedCleaningCompleted', bedId, user.id, {}),
  ]);
}
export async function openTicket(bedId, kind, reason, user) {
  if (!['maintenance', 'closed'].includes(kind)) throw new RwmError('Jenis tidak dikenal.');
  if (String(reason || '').trim().length < 5) throw new RwmError('Alasan wajib diisi.');
  const id = crypto.randomUUID();
  await run([
    transitionQ(bedId, ['available', 'cleaning'], kind, String(reason).trim(), 'ticket', id, user.id),
    [`UPDATE rwm.cleaning_task SET status = 'done', done_at = now(), done_by = $2, note = 'Ditutup karena maintenance' WHERE bed_id = $1 AND status = 'open'`, [bedId, user.id]],
    [`INSERT INTO rwm.maintenance_ticket (ticket_id, bed_id, kind, reason, opened_by) VALUES ($1,$2,$3,$4,$5)`, [id, bedId, kind, String(reason).trim(), user.id]],
    auditQ(user.id, kind === 'closed' ? 'BED_CLOSE' : 'MAINTENANCE_OPEN', 'bed', bedId, { detail: { reason } }),
    outboxQ('BedMaintenanceOpened', bedId, user.id, { kind }),
  ]);
}
export async function closeTicket(bedId, note, user) {
  const t = await one(`SELECT * FROM rwm.maintenance_ticket WHERE bed_id = $1 AND status = 'open'`, [bedId]);
  if (!t) throw new RwmError('Tidak ada tiket terbuka.', 409);
  await run([
    [`UPDATE rwm.maintenance_ticket SET status = 'closed', closed_by = $2, closed_at = now(), close_note = $3 WHERE ticket_id = $1`, [t.ticket_id, user.id, note || null]],
    // setelah perbaikan bed dibersihkan dulu sebelum dipakai
    transitionQ(bedId, [t.kind], 'cleaning', 'Maintenance selesai, menunggu cleaning', 'ticket', t.ticket_id, user.id),
    [`INSERT INTO rwm.cleaning_task (bed_id, reason) VALUES ($1, 'maintenance') ON CONFLICT DO NOTHING`, [bedId]],
    auditQ(user.id, 'MAINTENANCE_CLOSE', 'bed', bedId, { detail: { note } }),
    outboxQ('BedMaintenanceClosed', bedId, user.id, {}),
  ]);
}

export async function bedDetail(bedId, { showPatient }) {
  const b = await one(`${BED_SQL} AND b.bed_id = $1`, [bedId]);
  if (!b) return null;
  const [mapRow] = (await wardMap(b.ward_id, { showPatient })).filter(x => x.bed_id === bedId);
  const [history, transfer] = await Promise.all([
    q(`SELECT h.*, u.nama AS actor_nama FROM rwm.bed_status_history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.bed_id = $1 ORDER BY h.occurred_at DESC LIMIT 30`, [bedId]),
    one(`SELECT t.*, fb.label AS from_label, tb.label AS to_label, tw.name AS to_ward FROM rwm.transfer t JOIN rwm.bed fb ON fb.bed_id = t.from_bed_id JOIN rwm.bed tb ON tb.bed_id = t.to_bed_id
      JOIN rwm.room tr ON tr.room_id = tb.room_id JOIN rwm.ward tw ON tw.ward_id = tr.ward_id WHERE (t.from_bed_id = $1 OR t.to_bed_id = $1) AND t.status = 'requested' LIMIT 1`, [bedId]),
  ]);
  return { ...mapRow, history, transfer };
}
