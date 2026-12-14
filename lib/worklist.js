import 'server-only';
import { matchUnits } from './unit-match';
import { q, one, tx } from './db';
import { deathInput, markDeceasedQ, unmarkDeceasedQ } from './deceased';
import { verifyPassword } from './auth';

/* Patient Worklist Management (Blueprint Patient Worklist RME v1.0)
   - Unit memakai master yang ada: IGD (reg.clinic IGD), Rawat Jalan (reg.clinic outpatient), Rawat Inap (rwm.ward non-IGD)
   - Episode = reg.encounter; RI = penempatan bed aktif (rwm.assignment)
   - Otorisasi selalu di backend: mapping unit ∪ care team ∪ sesi Break Glass aktif */

export class WlError extends Error {
  constructor(message, status = 400, extra = {}) { super(message); this.status = status; this.extra = extra; }
}
export const MENU = {
  layanan: 'svc.rekam_medis.layanan', worklist: 'svc.rekam_medis.worklist', status: 'svc.rekam_medis.worklist.status',
  assign: 'svc.rekam_medis.worklist.assign', breakglass: 'svc.rekam_medis.worklist.breakglass', review: 'svc.rekam_medis.review',
};
const TODAY_START = `(date_trunc('day', now() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta')`;
const TODAY = `(now() AT TIME ZONE 'Asia/Jakarta')::date`;

export const STATUS = {
  IGD: { waiting: 'Menunggu', in_service: 'Dilayani', monitoring: 'Monitoring', finished: 'Selesai' },
  RJ: { waiting: 'Menunggu', called: 'Dipanggil', examining: 'Sedang Diperiksa', done: 'Selesai', referred: 'Rujuk/Rawat Inap', cancelled: 'Batal/Tidak Hadir' },
  RI: { active: 'Aktif Dirawat', transfer_plan: 'Rencana Pindah', discharge_plan: 'Rencana Pulang' },
};
const ACTIVE = { IGD: ['waiting', 'in_service', 'monitoring'], RJ: ['waiting', 'called', 'examining'], RI: ['active', 'transfer_plan', 'discharge_plan'] };
export const DISPOSITION = { admit: 'Rawat inap', discharge: 'Pulang', refer: 'Rujuk keluar', transfer: 'Pindah unit', deceased: 'Meninggal', aps: 'Pulang atas permintaan sendiri' };
export const ROLE = { PRIMARY_DPJP: 'DPJP Utama', CONSULTANT: 'Dokter Konsulen', ATTENDING: 'Dokter Pendamping', PPA: 'PPA / Care Team' };
const DOCTOR_GROUPS = ['DOKTER', 'DOKTER_SP', 'DOKTER_SP_RAD', 'DOKTER_SP_LAB'];
const PPA_GROUPS = ['DOKTER', 'DOKTER_SP', 'DOKTER_SP_RAD', 'DOKTER_SP_LAB', 'PPDS', 'PERAWAT', 'PERAWAT_BEDAH', 'PERAWAT_ANESTESI', 'BIDAN', 'APOTEKER', 'ASISTEN_APOTEKER',
  'FISIO', 'AHLI_GIZI', 'TERAPI_OKUPASI', 'TERAPI_WICARA', 'PSIKOLOG', 'REFRAKSIONIS', 'ORTOTIK_PROSTETIK', 'ANALIS', 'MIKROBIOLOGI', 'TTD', 'RADIOGRAFER', 'RADIOTERAPI', 'FISIKAWAN_MEDIS'];
export const BG_REASON = {
  LIFE_THREAT: 'Kondisi mengancam nyawa', EMERGENCY_CARE: 'Penanganan gawat darurat', CONSULT_URGENT: 'Konsultasi/cito di luar penugasan',
  DPJP_UNAVAILABLE: 'DPJP/tim tidak dapat dihubungi', OTHER: 'Lainnya (jelaskan)',
};
const CARE_LABEL = { inpatient: 'Rawat Inap', icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'Isolasi', maternity: 'Kebidanan', perinatology: 'Perinatologi', observation: 'Observasi' };

export const age = d => { if (!d) return null; const b = new Date(d); const n = new Date(); let a = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--; return a; };
const sex = g => ({ male: 'L', female: 'P', L: 'L', P: 'P' }[g] || '-');
const auditQ = (actor, action, { patientId = null, encounterId = null, unitKey = null, resource = null, outcome = 'success', sessionId = null, detail = null } = {}) =>
  [`INSERT INTO wl.access_audit_log (actor_id, patient_id, encounter_id, unit_key, action, resource, outcome, emergency_session_id, detail) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
    [actor, patientId, encounterId, unitKey, action, resource, outcome, sessionId, detail ? JSON.stringify(detail) : null]];
export const audit = (...a) => { const [s, p] = auditQ(...a); return q(s, p); };

/* ---------- Unit ---------- */
export async function allUnits() {
  const [clinics, wards] = await Promise.all([
    q(`SELECT code, name, service_type FROM reg.clinic WHERE is_active ORDER BY sort_order, name`),
    q(`SELECT w.ward_id, w.code, w.name, w.care_type, w.class_code, b.name AS building, f.level FROM rwm.ward w JOIN rwm.floor f USING (floor_id) JOIN rwm.building b USING (building_id)
       WHERE w.is_active AND w.care_type <> 'igd' ORDER BY f.level, w.name`).catch(() => []),
  ]);
  const igd = clinics.find(c => c.service_type === 'emergency');
  return [
    ...(igd ? [{ key: `igd:${igd.code}`, type: 'IGD', code: igd.code, name: igd.name, sub: 'Triase ESI • prioritas klinis' }] : []),
    ...clinics.filter(c => c.service_type === 'outpatient').map(c => ({ key: `rj:${c.code}`, type: 'RJ', code: c.code, name: `Poli ${c.name}`, sub: 'Antrean & status pemeriksaan' })),
    ...wards.map(w => ({ key: `ri:${w.ward_id}`, type: 'RI', code: w.code, ward_id: w.ward_id, care_type: w.care_type, name: w.name,
      sub: `${CARE_LABEL[w.care_type] || w.care_type}${w.class_code !== 'NONE' ? ` • Kelas ${w.class_code}` : ''} • ${w.building} Lt ${w.level}` })),
  ];
}
const isSystemUser = async user => (typeof user.group_is_system === 'boolean' ? user.group_is_system : !!(await one('SELECT is_system FROM user_groups WHERE id = $1', [user.group_id]))?.is_system);

/* BR-01/02: unit yang boleh dipilih = mapping aktif (wl) ∪ unit kerja (user_units). Administrator sistem: semua unit (diaudit). */
export async function userUnits(user) {
  const units = await allUnits();
  if (await isSystemUser(user)) return { units: units.map(u => ({ ...u, via: 'admin' })), admin: true };
  const [mem, uu] = await Promise.all([
    q(`SELECT unit_key FROM wl.user_unit_membership WHERE user_id = $1 AND status = 'active' AND valid_from <= ${TODAY} AND (valid_to IS NULL OR valid_to >= ${TODAY})`, [user.id]),
    q(`SELECT un.kode, un.nama, un.instalasi FROM user_units uu JOIN units un ON un.id = uu.unit_id WHERE uu.user_id = $1 AND un.is_active`, [user.id]),
  ]);
  return { units: matchUnits(units, uu, mem.map(m => m.unit_key)), admin: false };
}
export async function requireUnit(user, key) {
  const { units, admin } = await userUnits(user);
  const u = units.find(x => x.key === key);
  if (!u) throw new WlError('Unit ini tidak termasuk unit kerja Anda. Pilih unit dari halaman Pilih Layanan.', 403, { code: 'WL-UNIT' });
  return { unit: u, admin };
}

/* ---------- Worklist ---------- */
const BASE = `SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status AS enc_status, e.triage_level, e.period_start, e.period_end, e.service_type_code,
    r.registration_number, r.arrival_at, r.registered_at, r.payer_code, r.registration_status, r.service_date, py.name AS payer_name,
    p.patient_id, p.full_name, p.mrn, p.gender_code, p.birth_date, p.patient_status,
    (SELECT i.display_masked FROM reg.patient_identifier i WHERE i.patient_id = p.patient_id AND i.identifier_type = 'NIK' AND i.is_active ORDER BY i.created_at DESC LIMIT 1) AS nik_masked,
    s.service_status, s.disposition, s.clinical_note, s.discharge_plan, s.version, s.updated_at AS state_at,
    dp.user_id AS dpjp_id, du.nama AS dpjp_name,
    (SELECT count(*)::int FROM wl.provider_assignment t WHERE t.encounter_id = e.encounter_id AND t.valid_to IS NULL) AS team_count,
    (SELECT string_agg(cu.nama, ', ') FROM wl.provider_assignment t JOIN users cu ON cu.id = t.user_id WHERE t.encounter_id = e.encounter_id AND t.valid_to IS NULL AND t.assignment_role IN ('CONSULTANT','ATTENDING')) AS consultants
  FROM reg.encounter e JOIN reg.registration r USING (registration_id) JOIN reg.patient p ON p.patient_id = e.patient_id
  LEFT JOIN reg.payer py ON py.code = r.payer_code
  LEFT JOIN wl.encounter_state s ON s.encounter_id = e.encounter_id
  LEFT JOIN wl.provider_assignment dp ON dp.encounter_id = e.encounter_id AND dp.assignment_role = 'PRIMARY_DPJP' AND dp.valid_to IS NULL
  LEFT JOIN users du ON du.id = dp.user_id`;

function igdStatus(r) {
  if (r.enc_status === 'finished' || r.service_status === 'finished' || r.inpatient_ward) return 'finished';
  if (r.service_status === 'monitoring') return 'monitoring';
  if (r.service_status === 'in_service' || r.enc_status === 'in-progress') return 'in_service';
  return 'waiting';
}
function rjStatus(r) {
  if (r.registration_status === 'cancelled' || r.enc_status === 'cancelled' || r.queue_status === 'skipped') return 'cancelled';
  if (['admit', 'refer', 'transfer'].includes(r.disposition)) return 'referred';
  if (r.enc_status === 'finished' || r.queue_status === 'done' || r.service_status === 'done') return 'done';
  if (r.queue_status === 'serving' || r.enc_status === 'in-progress' || r.service_status === 'examining') return 'examining';
  if (r.queue_status === 'called' || r.service_status === 'called') return 'called';
  return 'waiting';
}

/* Kolom tambahan (bed/antrean) disisipkan setelah daftar SELECT dasar: rakit ulang kueri dengan aman */
function compose(extraSelect, rest) { return `${BASE.replace('\n  FROM reg.encounter e', `,\n    ${extraSelect}\n  FROM reg.encounter e`)}\n  ${rest}`; }

async function rowsFor(unit, batch = null) {
  if (unit.type === 'IGD') {
    return (await q(compose(`ib.label AS bed_label, ib.room_code, ib.ward_name AS igd_area,
      (SELECT w2.name FROM rwm.assignment a2 JOIN rwm.bed b2 USING (bed_id) JOIN rwm.room r2 ON r2.room_id = b2.room_id JOIN rwm.ward w2 ON w2.ward_id = r2.ward_id
        WHERE a2.encounter_id = e.encounter_id AND a2.status = 'active' AND w2.care_type <> 'igd' LIMIT 1) AS inpatient_ward,
      tg.seq AS tg_seq, tg.next_due_at AS tg_due`,
      `LEFT JOIN LATERAL (SELECT b.label, rm.code AS room_code, w.name AS ward_name FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
        WHERE a.encounter_id = e.encounter_id AND a.status = 'active' AND w.care_type = 'igd' LIMIT 1) ib ON true
      LEFT JOIN LATERAL (SELECT x.seq, x.next_due_at FROM triage.assessment x WHERE x.encounter_id = e.encounter_id ORDER BY x.seq DESC LIMIT 1) tg ON true
      WHERE e.encounter_class = 'EMER' AND r.registration_status <> 'cancelled'
        AND (e.status IN ('planned','arrived','in-progress') OR COALESCE(e.period_end, s.updated_at, e.created_at) >= ${TODAY_START})`))).map(r => ({ ...r, wl_status: igdStatus(r) }));
  }
  if (unit.type === 'RJ') {
    return (await q(compose(`qt.queue_number, qt.status AS queue_status, qt.issued_at, qt.called_at`,
      `LEFT JOIN LATERAL (SELECT * FROM reg.queue_ticket x WHERE x.encounter_id = e.encounter_id ORDER BY x.issued_at DESC LIMIT 1) qt ON true
      WHERE e.encounter_class = 'AMB' AND e.service_type_code = ANY($1::text[]) AND r.service_date = ${TODAY}`), [batch || [unit.code]])).map(r => ({ ...r, wl_status: rjStatus(r) }));
  }
  return (await q(compose(`a.assignment_id, w.ward_id AS ri_ward_id, a.started_at AS admitted_at, b.label AS bed_label, b.code AS bed_code, rm.code AS room_code, rm.isolation, COALESCE(rm.class_code, w.class_code) AS class_code,
      br.dpjp_name AS request_dpjp, (SELECT count(*)::int FROM rwm.transfer t WHERE t.assignment_id = a.assignment_id AND t.status = 'requested') AS open_transfer`,
    `JOIN rwm.assignment a ON a.encounter_id = e.encounter_id AND a.status = 'active'
      JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      LEFT JOIN rwm.bed_request br ON br.request_id = a.request_id
      WHERE w.ward_id = ANY($1::uuid[])`), [batch || [unit.ward_id]])).map(r => ({ ...r, wl_status: r.open_transfer ? 'transfer_plan' : r.discharge_plan ? 'discharge_plan' : 'active',
    los_days: Math.max(1, Math.ceil((Date.now() - new Date(r.admitted_at)) / 86400000)) }));
}

const waitMin = r => Math.max(0, Math.round((Date.now() - new Date(r.arrival_at || r.period_start || r.registered_at)) / 60000));
function summarize(unit, rows) {
  const by = k => rows.filter(r => r.wl_status === k).length;
  const active = rows.filter(r => ACTIVE[unit.type].includes(r.wl_status));
  const s = { total: unit.type === 'RJ' ? rows.length : active.length, status: Object.fromEntries(Object.keys(STATUS[unit.type]).map(k => [k, by(k)])) };
  if (unit.type === 'IGD') {
    s.esi = Object.fromEntries([1, 2, 3, 4, 5].map(l => [l, active.filter(r => r.triage_level === l).length]));
    s.esi.none = active.filter(r => !r.triage_level).length;
    s.triage_due = active.filter(triageDue).length; // v0.87.0: belum dikaji triase atau retriage jatuh tempo
  }
  if (unit.type === 'RI') s.isolation = rows.filter(r => r.isolation && r.isolation !== 'none').length;
  return s;
}
/* v0.87.0: pasien IGD aktif yang perlu dikaji triase (belum ada pengkajian) atau retriage-nya jatuh tempo */
const triageDue = r => !r.tg_seq || (r.tg_due && new Date(r.tg_due) <= new Date());
const ESI_TARGET_MIN = { 1: 0, 2: 10, 3: 30, 4: 60, 5: 120 }; // indikator keterlambatan (konfigurasi awal, perlu disahkan IGD)

function shape(unit, r, showClinical) {
  const base = {
    encounter_id: r.encounter_id, encounter_number: r.encounter_number, patient_id: r.patient_id,
    name: r.full_name, mrn: r.mrn, temporary: r.patient_status === 'temporary', sex: sex(r.gender_code), age: age(r.birth_date), birth_date: r.birth_date, nik: r.nik_masked || null,
    payer_code: r.payer_code, payer: r.payer_name || r.payer_code, status: r.wl_status, status_label: STATUS[unit.type][r.wl_status],
    dpjp: r.dpjp_name || r.request_dpjp || null, dpjp_assigned: !!r.dpjp_id, team_count: r.team_count, consultants: r.consultants,
    disposition: r.disposition, version: r.version || 0,
  };
  if (unit.type === 'IGD') {
    const w = waitMin(r);
    return { ...base, esi: r.triage_level, arrival_at: r.arrival_at || r.period_start || r.registered_at, wait_min: w,
      overdue: r.triage_level && r.wl_status === 'waiting' && w > ESI_TARGET_MIN[r.triage_level], area: r.igd_area, bed: r.bed_label, inpatient_ward: r.inpatient_ward,
      triaged: !!r.tg_seq, retriage_at: ACTIVE.IGD.includes(r.wl_status) ? r.tg_due || null : null,
      note: showClinical ? r.clinical_note : undefined };
  }
  if (unit.type === 'RJ') return { ...base, queue_number: r.queue_number, time: r.issued_at || r.registered_at, called_at: r.called_at, wait_min: waitMin(r) };
  return { ...base, room: r.room_code, bed: r.bed_label, bed_code: r.bed_code, class_code: r.class_code, isolation: r.isolation, admitted_at: r.admitted_at, los_days: r.los_days,
    discharge_plan: r.discharge_plan, open_transfer: r.open_transfer };
}

function sortRows(unit, rows) {
  const actRank = r => (ACTIVE[unit.type].includes(r.wl_status) ? 0 : 1);
  if (unit.type === 'IGD') // prioritas ESI tertinggi, lalu waktu datang (FR-008, 7.2)
    return rows.sort((a, b) => actRank(a) - actRank(b) || (a.triage_level || 9) - (b.triage_level || 9) || new Date(a.arrival_at || a.period_start || a.registered_at) - new Date(b.arrival_at || b.period_start || b.registered_at));
  if (unit.type === 'RJ') return rows.sort((a, b) => actRank(a) - actRank(b) || String(a.queue_number || '~').localeCompare(String(b.queue_number || '~'), 'id', { numeric: true }) || new Date(a.registered_at) - new Date(b.registered_at));
  return rows.sort((a, b) => String(a.room_code).localeCompare(String(b.room_code), 'id', { numeric: true }) || String(a.bed_label).localeCompare(String(b.bed_label), 'id', { numeric: true }));
}

export async function worklist(user, unitKey, { status = 'all', q: search = '', dpjp = '', esi = '', payer = '', page = 1, limit = 10, all = false } = {}, { showClinical = true } = {}) {
  const { unit, admin } = await requireUnit(user, unitKey);
  let rows = await rowsFor(unit);
  const summary = summarize(unit, rows);
  if (unit.type === 'RI') {
    const cap = await one(`SELECT count(*) FILTER (WHERE b.is_operational AND b.status NOT IN ('maintenance','closed'))::int AS capacity, count(*) FILTER (WHERE b.status = 'occupied')::int AS occupied,
      count(*) FILTER (WHERE b.status = 'available' AND b.is_operational)::int AS available FROM rwm.bed b JOIN rwm.room r USING (room_id) WHERE r.ward_id = $1 AND r.is_active`, [unit.ward_id]);
    summary.beds = { ...cap, bor: cap.capacity ? Math.round((cap.occupied / cap.capacity) * 1000) / 10 : 0 };
  }
  const doctors = [...new Map(rows.filter(r => r.dpjp_name || r.request_dpjp).map(r => [r.dpjp_name || r.request_dpjp, r.dpjp_name || r.request_dpjp])).values()].sort();
  if (status === 'active') rows = rows.filter(r => ACTIVE[unit.type].includes(r.wl_status));
  else if (status && status !== 'all') rows = rows.filter(r => r.wl_status === status);
  if (dpjp === '__none') rows = rows.filter(r => !r.dpjp_name && !r.request_dpjp);
  else if (dpjp) rows = rows.filter(r => (r.dpjp_name || r.request_dpjp) === dpjp);
  if (esi) rows = rows.filter(r => (esi === 'none' ? !r.triage_level : esi === 'due' ? unit.type === 'IGD' && ACTIVE.IGD.includes(r.wl_status) && triageDue(r) : String(r.triage_level) === esi));
  if (payer) rows = rows.filter(r => r.payer_code === payer);
  const s = search.trim().toLowerCase();
  if (s) rows = rows.filter(r => [r.full_name, r.mrn, r.encounter_number, r.registration_number, r.queue_number, r.bed_label, r.room_code].some(v => v && String(v).toLowerCase().includes(s)));
  sortRows(unit, rows);
  const total = rows.length;
  const lim = Math.min(100, Math.max(5, Number(limit) || 10));
  const pg = Math.max(1, Math.min(Number(page) || 1, Math.max(1, Math.ceil(total / lim))));
  const items = (all ? rows : rows.slice((pg - 1) * lim, pg * lim)).map(r => shape(unit, r, showClinical));
  return { unit, admin, summary, doctors, items, page: pg, limit: lim, total, synced_at: new Date().toISOString(), status_labels: STATUS[unit.type] };
}

/* Ringkasan kartu unit (FR-003, BR-09): definisi hitung = sama dengan worklist */
export async function unitCards(user) {
  const { units, admin } = await userUnits(user);
  // Satu kueri per jenis layanan (bukan per unit), lalu dikelompokkan — definisi hitung tetap sama dengan worklist
  const rj = units.filter(u => u.type === 'RJ'); const ri = units.filter(u => u.type === 'RI'); const igd = units.find(u => u.type === 'IGD');
  const [igdRows, rjRows, riRows] = await Promise.all([
    igd ? rowsFor(igd).catch(() => []) : [],
    rj.length ? rowsFor(rj[0], rj.map(u => u.code)).catch(() => []) : [],
    ri.length ? rowsFor(ri[0], ri.map(u => u.ward_id)).catch(() => []) : [],
  ]);
  const rowsOf = u => u.type === 'IGD' ? igdRows : u.type === 'RJ' ? rjRows.filter(r => r.service_type_code === u.code) : riRows.filter(r => r.ri_ward_id === u.ward_id);
  const cards = units.map(u => ({ ...u, summary: summarize(u, rowsOf(u)) }));
  return { units: cards, admin, synced_at: new Date().toISOString(), definitions: {
    IGD: 'Episode IGD (EMER) aktif: belum selesai & belum dirawat inap. Selesai = diselesaikan hari ini.',
    RJ: 'Kunjungan rawat jalan dengan tanggal layanan hari ini (WIB), termasuk yang selesai/batal.',
    RI: 'Pasien dengan penempatan bed aktif di ruangan tersebut.' } };
}

/* ---------- Otorisasi episode ---------- */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
async function encounterUnits(encounterId) {
  if (!UUID_RE.test(String(encounterId || ''))) throw new WlError('Episode tidak ditemukan.', 404, { code: 'WL-404' }); // v0.84.0: ID tidak valid → 404, bukan 500
  const e = await one(`SELECT e.encounter_id, e.patient_id, e.encounter_class, e.service_type_code, e.status FROM reg.encounter e WHERE e.encounter_id = $1`, [encounterId]);
  if (!e) throw new WlError('Episode tidak ditemukan.', 404);
  const wards = await q(`SELECT rm.ward_id, w.care_type FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
    WHERE a.encounter_id = $1 AND a.status = 'active'`, [encounterId]).catch(() => []);
  const keys = [];
  const admitted = wards.some(w => w.care_type !== 'igd');
  // Setelah diterima rawat inap, konteks IGD menjadi riwayat: akses mengikuti ruangan (5.4)
  if (e.encounter_class === 'EMER' && !admitted) keys.push(`igd:${e.service_type_code || 'IGD'}`);
  if (e.encounter_class === 'AMB') keys.push(`rj:${e.service_type_code}`);
  for (const w of wards) if (w.care_type !== 'igd') keys.push(`ri:${w.ward_id}`);
  return { e, keys };
}
/* Hasil: { e, via: 'unit'|'care_team'|'admin'|'break_glass', session } atau WlError 403 */
export async function authorizeEncounter(user, encounterId) {
  const { e, keys } = await encounterUnits(encounterId);
  const { units, admin } = await userUnits(user);
  if (admin) return { e, keys, via: 'admin' };
  if (units.some(u => keys.includes(u.key))) return { e, keys, via: 'unit' };
  if (await one(`SELECT 1 FROM wl.provider_assignment WHERE encounter_id = $1 AND user_id = $2 AND valid_to IS NULL`, [encounterId, user.id])) return { e, keys, via: 'care_team' };
  const s = await one(`SELECT session_id, started_at, expires_at FROM wl.emergency_access_session WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > now()
      AND (encounter_id = $2 OR (scope = 'PATIENT' AND patient_id = $3)) ORDER BY expires_at DESC LIMIT 1`, [user.id, encounterId, e.patient_id]);
  if (s) return { e, keys, via: 'break_glass', session: s };
  await audit(user.id, 'VIEW_DENIED', { patientId: e.patient_id, encounterId, outcome: 'denied' });
  throw new WlError('Episode ini di luar unit kerja dan tim asuhan Anda. Gunakan Emergency Break Glass hanya bila kebutuhan klinis mendesak.', 403, { code: 'WL-403', breakGlass: true });
}

/* ---------- Detail episode ---------- */
export async function encounterDetail(user, encounterId, { prefetch = false } = {}) {
  const auth = await authorizeEncounter(user, encounterId);
  const r = await one(compose(`e.created_at, r.arrival_source, r.clinic_code, c.name AS clinic_name, s.updated_by AS state_by, sb.nama AS state_by_name`,
    `LEFT JOIN reg.clinic c ON c.code = e.service_type_code LEFT JOIN users sb ON sb.id = s.updated_by WHERE e.encounter_id = $1`), [encounterId]);
  const [team, beds, visits, queue] = await Promise.all([
    q(`SELECT t.assignment_id, t.user_id, u.nama, g.nama AS group_name, COALESCE(u.gender, CASE WHEN u.nip ~ '^[0-9]{18}$' THEN CASE substr(u.nip, 15, 1) WHEN '1' THEN 'L' WHEN '2' THEN 'P' END END) AS gender, (EXTRACT(EPOCH FROM ph.updated_at) * 1000)::bigint AS photo_v, t.assignment_role, t.profession, t.care_role, t.valid_from, t.valid_to, t.reason, t.end_reason,
         ab.nama AS assigned_by_name, eb.nama AS ended_by_name
       FROM wl.provider_assignment t JOIN users u ON u.id = t.user_id LEFT JOIN user_groups g ON g.id = u.group_id LEFT JOIN user_photos ph ON ph.user_id = u.id
       LEFT JOIN users ab ON ab.id = t.assigned_by LEFT JOIN users eb ON eb.id = t.ended_by
       WHERE t.encounter_id = $1 ORDER BY (t.valid_to IS NULL) DESC, t.assignment_role = 'PRIMARY_DPJP' DESC, t.valid_from DESC`, [encounterId]),
    q(`SELECT a.assignment_id, a.status, a.started_at, a.ended_at, a.end_reason, b.label AS bed, rm.code AS room, w.name AS ward, w.care_type, COALESCE(rm.class_code, w.class_code) AS class_code,
         rm.isolation, bl.name AS building, f.level
       FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
       JOIN rwm.floor f ON f.floor_id = w.floor_id JOIN rwm.building bl ON bl.building_id = f.building_id
       WHERE a.encounter_id = $1 ORDER BY a.started_at DESC`, [encounterId]).catch(() => []),
    q(`SELECT e.encounter_id, e.encounter_number, e.encounter_class, e.status, COALESCE(e.period_start, e.created_at) AS at, c.name AS clinic
       FROM reg.encounter e LEFT JOIN reg.clinic c ON c.code = e.service_type_code WHERE e.patient_id = $1 AND e.encounter_id <> $2 ORDER BY at DESC LIMIT 10`, [r.patient_id, encounterId]),
    q(`SELECT queue_number, status, issued_at, called_at, completed_at FROM reg.queue_ticket WHERE encounter_id = $1 ORDER BY issued_at DESC LIMIT 1`, [encounterId]),
  ]);
  const type = beds.some(b => b.status === 'active' && b.care_type !== 'igd') ? 'RI' : r.encounter_class === 'EMER' ? 'IGD' : 'RJ';
  const row = { ...r, queue_status: queue[0]?.queue_status, inpatient_ward: type === 'RI' ? beds.find(b => b.status === 'active')?.ward : null };
  const st = type === 'IGD' ? igdStatus(row) : type === 'RJ' ? rjStatus({ ...row, queue_status: queue[0]?.status }) : (r.discharge_plan ? 'discharge_plan' : 'active');
  await audit(user.id, prefetch ? 'PREFETCH_OFFLINE' : auth.via === 'break_glass' ? 'VIEW_ENCOUNTER_BG' : 'VIEW_ENCOUNTER', { patientId: r.patient_id, encounterId, sessionId: auth.session?.session_id || null, detail: { via: auth.via } });
  return {
    access: { via: auth.via, started_at: auth.session?.started_at || null, expires_at: auth.session?.expires_at || null, session_id: auth.session?.session_id || null },
    type, status: st, status_label: STATUS[type][st],
    patient: { patient_id: r.patient_id, name: r.full_name, mrn: r.mrn, nik: r.nik_masked || null, sex: sex(r.gender_code), age: age(r.birth_date), birth_date: r.birth_date, temporary: r.patient_status === 'temporary' },
    encounter: { encounter_id: r.encounter_id, encounter_number: r.encounter_number, registration_number: r.registration_number, class: r.encounter_class, clinic: r.clinic_name,
      arrival_at: r.arrival_at || r.period_start || r.registered_at, period_start: r.period_start, period_end: r.period_end, esi: r.triage_level, payer: r.payer_name || r.payer_code, payer_code: r.payer_code,
      arrival_source: r.arrival_source, queue: queue[0] || null },
    state: { service_status: r.service_status, disposition: r.disposition, note: r.clinical_note, discharge_plan: r.discharge_plan, version: r.version || 0, updated_at: r.state_at, updated_by: r.state_by_name },
    team, beds, visits,
  };
}

/* ---------- Kelengkapan sebelum menyelesaikan pelayanan IGD (dinamis, untuk dialog Selesaikan) ---------- */
export async function finishCheck(user, encounterId) {
  await authorizeEncounter(user, encounterId);
  const safe = p => p.catch(() => null);
  const [e, dpjp, dx, note, crit, rx, ord, bed, op] = await Promise.all([
    one(`SELECT e.triage_level, COALESCE(r.arrival_at, e.period_start, e.created_at) AS arrival_at FROM reg.encounter e LEFT JOIN reg.registration r USING (registration_id) WHERE e.encounter_id = $1`, [encounterId]),
    one(`SELECT u.nama FROM wl.provider_assignment a JOIN users u ON u.id = a.user_id WHERE a.encounter_id = $1 AND a.assignment_role = 'PRIMARY_DPJP' AND a.valid_to IS NULL LIMIT 1`, [encounterId]),
    safe(one(`SELECT code, display FROM cws.diagnosis WHERE encounter_id = $1 AND status = 'active' AND rank = 'primary' AND code_system IS DISTINCT FROM 'ICD-9-CM' LIMIT 1`, [encounterId])),
    safe(one(`SELECT count(*)::int AS n FROM cws.clinical_note WHERE encounter_id = $1 AND status IN ('signed','amended')`, [encounterId])),
    safe(one(`SELECT count(*)::int AS n FROM cws.result r JOIN cws.service_order o ON o.id = r.order_id WHERE o.encounter_id = $1 AND r.critical AND r.critical_ack_at IS NULL AND r.status IN ('final','amended')`, [encounterId])),
    safe(one(`SELECT count(*)::int AS n FROM cws.prescription WHERE encounter_id = $1 AND status = 'ordered'`, [encounterId])),
    safe(one(`SELECT count(*)::int AS n FROM cws.service_order WHERE encounter_id = $1 AND status IN ('ordered','accepted','in_progress')`, [encounterId])),
    safe(one(`SELECT w.name AS ward, b.label AS bed FROM rwm.assignment a JOIN rwm.bed b USING (bed_id) JOIN rwm.room rm ON rm.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = rm.ward_id
      WHERE a.encounter_id = $1 AND a.status = 'active' AND w.care_type <> 'igd' ORDER BY a.started_at DESC LIMIT 1`, [encounterId])),
    safe(one(`SELECT number, status FROM orms.surgical_case WHERE encounter_id = $1 AND status IN ('PLANNED','CONFIRMED','PREPARATION','IN_OR','SIGNED_IN','IN_PROCEDURE','SIGNED_OUT') LIMIT 1`, [encounterId])),
  ]);
  const items = [
    { key: 'triage', label: 'Triase ESI tercatat', ok: !!e?.triage_level, hint: e?.triage_level ? `ESI level ${e.triage_level}` : 'Belum ada level triase', tab: 'asm' },
    { key: 'dpjp', label: 'DPJP utama ditetapkan', ok: !!dpjp, hint: dpjp?.nama || 'Tetapkan di tab Kolaborasi', tab: null },
    { key: 'dx', label: 'Diagnosa utama ICD-10', ok: !!dx, hint: dx ? `${dx.code} ${dx.display}` : 'Dibutuhkan untuk resume & klaim', tab: 'dx' },
    { key: 'cppt', label: 'CPPT / asesmen ditandatangani', ok: (note?.n || 0) > 0, hint: note?.n ? `${note.n} catatan` : 'Belum ada catatan bertanda tangan', tab: 'cppt' },
    { key: 'critical', label: 'Nilai kritis dikonfirmasi', ok: !(crit?.n), hint: crit?.n ? `${crit.n} hasil kritis belum dikonfirmasi` : 'Tidak ada yang tertunda', tab: 'pen' },
  ];
  const info = [];
  if (rx?.n) info.push(`${rx.n} resep belum diverifikasi farmasi`);
  if (ord?.n) info.push(`${ord.n} order penunjang masih berjalan (boleh berlanjut)`);
  if (op) info.push(`Operasi ${op.number} masih aktif di IBS`);
  return { items, info, bed: bed || null, arrival_at: e?.arrival_at || null };
}

/* ---------- Status pelayanan (FR-016: kontrol versi) ---------- */
const IGD_NEXT = { in_service: ['waiting', 'monitoring'], monitoring: ['in_service', 'waiting'], waiting: ['in_service', 'monitoring'], finished: ['waiting', 'in_service', 'monitoring'] };
export async function setStatus(user, encounterId, b) {
  const d = await encounterDetail(user, encounterId); // termasuk otorisasi & audit akses
  const ver = Number(b.version ?? d.state.version) || 0;
  if (ver !== (Number(d.state.version) || 0)) throw new WlError('Data episode sudah diubah pengguna lain. Muat ulang lalu ulangi.', 409, { code: 'WL-VERSION' });
  const note = b.note != null ? String(b.note).trim().slice(0, 500) : d.state.note;
  const qs = [];
  let service = d.state.service_status, disposition = d.state.disposition, plan = d.state.discharge_plan;
  if (d.type === 'IGD') {
    if (b.status && b.status !== d.status) {
      if (!IGD_NEXT[b.status]?.includes(d.status)) throw new WlError(`Status "${STATUS.IGD[d.status]}" tidak dapat diubah ke "${STATUS.IGD[b.status] || b.status}".`, 409);
      service = b.status;
      if (b.status === 'finished') {
        if (!DISPOSITION[b.disposition]) throw new WlError('Pilih disposisi saat menyelesaikan pelayanan IGD.');
        if (b.disposition === 'admit' && !d.beds.some(x => x.status === 'active' && x.care_type !== 'igd')) throw new WlError('Disposisi rawat inap dicatat setelah bed dialokasikan lewat Permintaan Bed.', 409, { code: 'WL-ADMIT' });
        qs.push(...await dpjpForClosing(user, encounterId, !!b.assume_dpjp));
        if (b.disposition === 'deceased') { // v0.81.3: waktu & sebab kematian wajib; master pasien ditandai meninggal
          const death = deathInput(b);
          if (death.error) throw new WlError(death.error, 400, { field: death.field, code: 'WL-DEATH' });
          qs.push(markDeceasedQ(d.patient.patient_id, encounterId, death, user.id));
        }
        disposition = b.disposition;
        qs.push([`UPDATE reg.encounter SET status = 'finished', period_end = now() WHERE encounter_id = $1 AND status <> 'finished'`, [encounterId]]);
      } else {
        if (d.state.disposition === 'deceased') { qs.push(unmarkDeceasedQ(d.patient.patient_id, encounterId, user.id)); disposition = null; }
        qs.push([`UPDATE reg.encounter SET status = 'in-progress', period_start = COALESCE(period_start, now()) WHERE encounter_id = $1 AND status IN ('planned','arrived') AND $2::varchar <> 'waiting'`, [encounterId, b.status]]);
      }
    }
  } else if (d.type === 'RJ') {
    const MAP = { called: ['waiting'], examining: ['waiting', 'called'], done: ['examining', 'called'], cancelled: ['waiting', 'called'], referred: ['examining', 'called', 'done'] };
    if (b.status && b.status !== d.status) {
      if (!MAP[b.status]?.includes(d.status)) throw new WlError(`Status "${STATUS.RJ[d.status]}" tidak dapat diubah ke "${STATUS.RJ[b.status] || b.status}".`, 409);
      service = b.status;
      const qt = d.encounter.queue;
      const qStatus = { called: 'called', examining: 'serving', done: 'done', cancelled: 'skipped', referred: 'done' }[b.status];
      if (qt) qs.push([`UPDATE reg.queue_ticket SET status = $2::varchar, called_at = CASE WHEN $2::varchar = 'called' THEN now() ELSE called_at END,
        completed_at = CASE WHEN $2::varchar = 'done' THEN now() ELSE completed_at END WHERE encounter_id = $1 AND status <> 'done'`, [encounterId, qStatus]]);
      if (['examining', 'called'].includes(b.status)) qs.push([`UPDATE reg.encounter SET status = CASE WHEN $2::varchar = 'examining' THEN 'in-progress' ELSE 'arrived' END, period_start = COALESCE(period_start, now())
        WHERE encounter_id = $1 AND status IN ('planned','arrived')`, [encounterId, b.status]]);
      if (['done', 'referred'].includes(b.status)) qs.push([`UPDATE reg.encounter SET status = 'finished', period_end = now() WHERE encounter_id = $1 AND status <> 'finished'`, [encounterId]]);
      if (b.status === 'cancelled') qs.push([`UPDATE reg.encounter SET status = 'cancelled', period_end = now() WHERE encounter_id = $1 AND status IN ('planned','arrived')`, [encounterId]]);
      if (b.status === 'referred') { if (!['admit', 'refer', 'transfer'].includes(b.disposition)) throw new WlError('Pilih tujuan: rawat inap, rujuk keluar, atau pindah unit.'); disposition = b.disposition; }
    }
  } else if (b.discharge_plan != null) plan = !!b.discharge_plan;
  // optimistic lock pada wl.encounter_state
  qs.unshift([`INSERT INTO wl.encounter_state (encounter_id, service_status, disposition, clinical_note, discharge_plan, version, updated_by)
      VALUES ($1,$2,$3,$4,$5,1,$6)
      ON CONFLICT (encounter_id) DO UPDATE SET service_status = EXCLUDED.service_status, disposition = EXCLUDED.disposition, clinical_note = EXCLUDED.clinical_note,
        discharge_plan = EXCLUDED.discharge_plan, version = wl.encounter_state.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by
      WHERE wl.encounter_state.version = $7`, [encounterId, service, disposition, note || null, !!plan, user.id, ver]]);
  qs.push(auditQ(user.id, 'STATUS_CHANGE', { patientId: d.patient.patient_id, encounterId, resource: 'encounter_state', detail: { from: d.status, to: b.status || d.status, disposition, discharge_plan: plan } }));
  // verifikasi kontrol versi dalam transaksi: gagal bila baris tidak berubah
  qs.push([`SELECT rwm.assert((SELECT version FROM wl.encounter_state WHERE encounter_id = $1) = $2::int + 1 AND (SELECT updated_by FROM wl.encounter_state WHERE encounter_id = $1) = $3::int, 'WL_VERSION')`, [encounterId, ver, user.id]]);
  try { await tx(qs); }
  catch (e) { if (String(e.message).includes('WL_VERSION')) throw new WlError('Data episode sudah diubah pengguna lain. Muat ulang lalu ulangi.', 409, { code: 'WL-VERSION' }); throw e; }
  return { ok: true };
}

/* ---------- Penugasan DPJP & PPA (FR-006/007, BR-03/04) ---------- */
const NURSE_GROUPS = ['PERAWAT_BEDAH', 'PERAWAT_ANESTESI', 'PERAWAT', 'BIDAN'];
export async function providers(search = '', kind = 'doctor', prefer = '') {
  const groups = kind === 'doctor' ? DOCTOR_GROUPS : kind === 'nurse' ? NURSE_GROUPS : PPA_GROUPS;
  return q(`SELECT u.id, u.nama, g.kode AS group_kode, g.nama AS group_name, COALESCE(u.gender, CASE WHEN u.nip ~ '^[0-9]{18}$' THEN CASE substr(u.nip, 15, 1) WHEN '1' THEN 'L' WHEN '2' THEN 'P' END END) AS gender, (EXTRACT(EPOCH FROM ph.updated_at) * 1000)::bigint AS photo_v
    FROM users u JOIN user_groups g ON g.id = u.group_id LEFT JOIN user_photos ph ON ph.user_id = u.id
    WHERE u.active AND g.kode = ANY($1) AND ($2 = '' OR lower(u.nama) LIKE '%' || lower($2) || '%') ORDER BY (g.kode = $3) DESC, u.nama LIMIT 30`, [groups, String(search).trim(), String(prefer || '')]);
}
/* v0.82.0: disposisi yang menutup episode wajib punya DPJP utama (resume medis & klaim). Bila belum ada, dokter yang memutuskan
   dapat menetapkan dirinya sebagai DPJP utama (assume = true, bukan PPDS) — tercatat di audit. Mengembalikan query tambahan. */
export async function dpjpForClosing(user, encounterId, assume) {
  const cur = await one(`SELECT user_id FROM wl.provider_assignment WHERE encounter_id = $1 AND assignment_role = 'PRIMARY_DPJP' AND valid_to IS NULL`, [encounterId]);
  if (cur) return [];
  const self = DOCTOR_GROUPS.includes(user.group_kode) && !/^PPDS/.test(user.group_kode || '');
  if (!assume || !self) throw new WlError(self ? 'DPJP utama belum ditetapkan. Tetapkan DPJP utama, atau centang "Saya DPJP utama pasien ini".'
    : 'DPJP utama belum ditetapkan. Minta DPJP/dokter penanggung jawab ditetapkan di Kolaborasi sebelum status pasien disimpan.', 409, { code: 'CWS-DPJP', can_assume: self });
  return [[`INSERT INTO wl.provider_assignment (encounter_id, user_id, assignment_role, profession, care_role, reason, assigned_by) VALUES ($1,$2,'PRIMARY_DPJP',$3,NULL,$4,$2)`,
    [encounterId, user.id, user.group_kode, 'Ditetapkan sendiri saat menetapkan status pasien']],
  auditQ(user.id, 'ASSIGN', { encounterId, resource: 'provider_assignment', detail: { role: 'PRIMARY_DPJP', provider: user.nama, reason: 'self-assign saat status pasien' } })];
}
export async function addAssignment(user, encounterId, b) {
  const d = await encounterDetail(user, encounterId);
  if (d.status === 'finished' || d.status === 'done' || d.status === 'cancelled') throw new WlError('Episode sudah selesai; penugasan tidak dapat ditambah.', 409);
  const role = ROLE[b.assignment_role] ? b.assignment_role : null;
  if (!role) throw new WlError('Pilih peran penugasan.');
  // alasan/dasar penugasan opsional (kolom NOT NULL → string kosong bila tidak diisi)
  const reason = String(b.reason || '').trim().slice(0, 300);
  const p = await one(`SELECT u.id, u.nama, u.active, g.kode FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = $1`, [Number(b.user_id)]);
  if (!p || !p.active) throw new WlError('Tenaga kesehatan tidak ditemukan atau tidak aktif.');
  if (role !== 'PPA' && !DOCTOR_GROUPS.includes(p.kode)) throw new WlError(`${ROLE[role]} harus dokter aktif.`);
  if (role === 'PPA' && !PPA_GROUPS.includes(p.kode)) throw new WlError('Anggota PPA harus tenaga kesehatan (dokter, perawat, bidan, apoteker, dll).');
  const qs = [];
  if (role === 'PRIMARY_DPJP') {
    const cur = d.team.find(t => t.assignment_role === 'PRIMARY_DPJP' && !t.valid_to);
    if (cur?.user_id === p.id) throw new WlError(`${p.nama} sudah menjadi DPJP utama.`, 409);
    if (cur) qs.push([`UPDATE wl.provider_assignment SET valid_to = now(), ended_by = $2, end_reason = $3 WHERE assignment_id = $1 AND valid_to IS NULL`, [cur.assignment_id, user.id, `Digantikan oleh ${p.nama}${reason ? `: ${reason}` : ''}`]]);
  }
  qs.push([`INSERT INTO wl.provider_assignment (encounter_id, user_id, assignment_role, profession, care_role, reason, assigned_by) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [encounterId, p.id, role, p.kode, String(b.care_role || '').trim().slice(0, 60) || null, reason, user.id]]);
  qs.push(auditQ(user.id, 'ASSIGN', { patientId: d.patient.patient_id, encounterId, resource: 'provider_assignment', detail: { role, provider: p.nama, reason } }));
  try { await tx(qs); }
  catch (e) { if (e.code === '23505') throw new WlError(role === 'PRIMARY_DPJP' ? 'DPJP utama baru saja diubah pengguna lain. Muat ulang.' : `${p.nama} sudah aktif dengan peran ini.`, 409); throw e; }
  return { ok: true };
}
export async function endAssignment(user, assignmentId, reason) {
  const a = await one('SELECT * FROM wl.provider_assignment WHERE assignment_id = $1', [assignmentId]);
  if (!a) throw new WlError('Penugasan tidak ditemukan.', 404);
  if (a.valid_to) throw new WlError('Penugasan sudah berakhir.', 409);
  const d = await encounterDetail(user, a.encounter_id);
  const why = String(reason || '').trim().slice(0, 300) || null; // opsional
  await tx([[`UPDATE wl.provider_assignment SET valid_to = now(), ended_by = $2, end_reason = $3 WHERE assignment_id = $1 AND valid_to IS NULL`, [assignmentId, user.id, why]],
    auditQ(user.id, 'ASSIGN_END', { patientId: d.patient.patient_id, encounterId: a.encounter_id, resource: 'provider_assignment', detail: { role: a.assignment_role, reason: why } })]);
  return { ok: true };
}

/* ---------- Emergency Break Glass (FR-013, BR-08) ---------- */
export async function breakGlassSearch(user, term) {
  const t = String(term || '').trim();
  if (t.length < 3) throw new WlError('Ketik minimal 3 karakter (nama, No. RM, atau no. kunjungan).');
  const rows = await q(`SELECT p.patient_id, p.full_name, p.mrn, p.gender_code, p.birth_date,
      (SELECT json_agg(json_build_object('encounter_id', e.encounter_id, 'encounter_number', e.encounter_number, 'class', e.encounter_class, 'status', e.status, 'clinic', c.name) ORDER BY e.created_at DESC)
         FROM reg.encounter e LEFT JOIN reg.clinic c ON c.code = e.service_type_code WHERE e.patient_id = p.patient_id AND e.status IN ('planned','arrived','in-progress')) AS active
    FROM reg.patient p WHERE p.patient_status IN ('active','temporary')
      AND (lower(p.full_name) LIKE '%' || lower($1) || '%' OR p.mrn = $1 OR EXISTS (SELECT 1 FROM reg.encounter e WHERE e.patient_id = p.patient_id AND e.encounter_number = upper($1)))
    ORDER BY p.full_name LIMIT 10`, [t]);
  await audit(user.id, 'BG_SEARCH', { detail: { term_length: t.length, results: rows.length } });
  return rows.map(r => ({ patient_id: r.patient_id, name: r.full_name, mrn: r.mrn, sex: sex(r.gender_code), age: age(r.birth_date), active: r.active || [] }));
}
export async function startBreakGlass(user, b, ip) {
  const reason_code = BG_REASON[b.reason_code] ? b.reason_code : null;
  const text = String(b.reason_text || '').trim();
  if (!reason_code) throw new WlError('Pilih alasan akses darurat.');
  if (text.length < 15) throw new WlError('Jelaskan kebutuhan klinis darurat (min. 15 karakter).');
  const minutes = [15, 30, 60].includes(Number(b.duration)) ? Number(b.duration) : 30;
  const u = await one('SELECT password_hash FROM users WHERE id = $1', [user.id]);
  if (!b.password || !u?.password_hash || !verifyPassword(String(b.password), u.password_hash)) {
    await audit(user.id, 'BG_DENIED', { patientId: b.patient_id || null, outcome: 'denied', detail: { reason: 'konfirmasi identitas gagal' } });
    throw new WlError('Konfirmasi identitas gagal: kata sandi salah.', 401, { code: 'WL-BG-AUTH' });
  }
  const p = await one('SELECT patient_id FROM reg.patient WHERE patient_id = $1', [b.patient_id]);
  if (!p) throw new WlError('Pasien tidak ditemukan.', 404);
  let enc = null;
  if (b.encounter_id) { enc = await one('SELECT encounter_id FROM reg.encounter WHERE encounter_id = $1 AND patient_id = $2', [b.encounter_id, p.patient_id]); if (!enc) throw new WlError('Episode tidak sesuai pasien.'); }
  const s = await one(`INSERT INTO wl.emergency_access_session (user_id, patient_id, encounter_id, reason_code, reason_text, scope, expires_at, client_ip)
      VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7), $8) RETURNING session_id, expires_at`,
    [user.id, p.patient_id, enc?.encounter_id || null, reason_code, text, enc ? 'ENCOUNTER' : 'PATIENT', minutes, ip || null]);
  await audit(user.id, 'BG_START', { patientId: p.patient_id, encounterId: enc?.encounter_id || null, sessionId: s.session_id, detail: { reason_code, minutes, scope: enc ? 'ENCOUNTER' : 'PATIENT' } });
  return s;
}
export async function revokeBreakGlass(user, id, isReviewer) {
  const s = await one('SELECT * FROM wl.emergency_access_session WHERE session_id = $1', [id]);
  if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
  if (s.user_id !== user.id && !isReviewer) throw new WlError('Hanya pemilik sesi atau reviewer yang dapat mengakhiri sesi.', 403);
  await tx([[`UPDATE wl.emergency_access_session SET revoked_at = now(), revoked_by = $2 WHERE session_id = $1 AND revoked_at IS NULL`, [id, user.id]],
    auditQ(user.id, 'BG_REVOKE', { patientId: s.patient_id, encounterId: s.encounter_id, sessionId: id })]);
  return { ok: true };
}
export async function myBreakGlass(user) {
  return q(`SELECT s.session_id, s.patient_id, s.encounter_id, s.expires_at, p.full_name, p.mrn,
      COALESCE(s.encounter_id, (SELECT e.encounter_id FROM reg.encounter e WHERE e.patient_id = s.patient_id ORDER BY e.created_at DESC LIMIT 1)) AS open_encounter_id
    FROM wl.emergency_access_session s JOIN reg.patient p USING (patient_id) WHERE s.user_id = $1 AND s.revoked_at IS NULL AND s.expires_at > now() ORDER BY s.started_at DESC`, [user.id]);
}
export async function breakGlassReviewList({ status = 'pending' } = {}) {
  return q(`SELECT s.*, u.nama AS user_name, g.nama AS user_group, p.full_name, p.mrn, e.encounter_number, rv.nama AS reviewer_name,
      (SELECT count(*)::int FROM wl.access_audit_log a WHERE a.emergency_session_id = s.session_id) AS actions
    FROM wl.emergency_access_session s JOIN users u ON u.id = s.user_id LEFT JOIN user_groups g ON g.id = u.group_id JOIN reg.patient p USING (patient_id)
    LEFT JOIN reg.encounter e ON e.encounter_id = s.encounter_id LEFT JOIN users rv ON rv.id = s.reviewed_by
    WHERE ($1 = 'all' OR s.review_status = $1) ORDER BY s.started_at DESC LIMIT 200`, [status]);
}
export async function reviewBreakGlass(user, id, b) {
  if (!['appropriate', 'flagged'].includes(b.review_status)) throw new WlError('Pilih hasil review.');
  if (b.review_status === 'flagged' && String(b.note || '').trim().length < 5) throw new WlError('Catatan wajib untuk akses yang ditandai.');
  const s = await one('SELECT user_id, patient_id FROM wl.emergency_access_session WHERE session_id = $1', [id]);
  if (!s) throw new WlError('Sesi tidak ditemukan.', 404);
  if (s.user_id === user.id) throw new WlError('Anda tidak dapat mereview akses darurat milik sendiri.', 403);
  await tx([[`UPDATE wl.emergency_access_session SET review_status = $2, review_note = $3, reviewed_by = $4, reviewed_at = now() WHERE session_id = $1`, [id, b.review_status, String(b.note || '').trim() || null, user.id]],
    auditQ(user.id, 'BG_REVIEW', { patientId: s.patient_id, sessionId: id, detail: { result: b.review_status } })]);
  return { ok: true };
}
export async function breakGlassActions(id) {
  return q(`SELECT a.action, a.resource, a.outcome, a.occurred_at, e.encounter_number FROM wl.access_audit_log a LEFT JOIN reg.encounter e ON e.encounter_id = a.encounter_id
    WHERE a.emergency_session_id = $1 ORDER BY a.occurred_at`, [id]);
}

/* Form Master User: samakan mapping worklist aktif dengan daftar unit layanan yang dipilih (tambah baru, akhiri yang dilepas; histori tetap) */
export async function syncMemberships(actor, userId, keys) {
  if (!Array.isArray(keys)) return;
  const valid = new Map((await allUnits()).map(u => [u.key, u]));
  const want = new Set(keys.filter(k => valid.has(k)));
  const cur = await q(`SELECT membership_id, unit_key FROM wl.user_unit_membership WHERE user_id = $1 AND status = 'active' AND (valid_to IS NULL OR valid_to >= current_date)`, [userId]);
  const have = new Set(cur.map(m => m.unit_key));
  const qs = [];
  for (const m of cur) if (!want.has(m.unit_key)) qs.push([`UPDATE wl.user_unit_membership SET status = 'ended', valid_to = current_date, updated_at = now(), updated_by = $2 WHERE membership_id = $1`, [m.membership_id, actor.id]], auditQ(actor.id, 'MEMBERSHIP_END', { unitKey: m.unit_key, detail: { user_id: userId, via: 'master_user' } }));
  for (const k of want) if (!have.has(k)) qs.push([`INSERT INTO wl.user_unit_membership (user_id, unit_key, service_type, reason, created_by, updated_by) VALUES ($1,$2,$3,'Penempatan dari Master User',$4,$4)`, [userId, k, valid.get(k).type, actor.id]], auditQ(actor.id, 'MEMBERSHIP_ADD', { unitKey: k, detail: { user_id: userId, via: 'master_user' } }));
  if (qs.length) await tx(qs);
}
