import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, audit } from './worklist';
import { enforceForOrder } from './dcms';
import { patientRxContext } from './ddd';
import * as L from './ris-logic';

/* RIS Radiologi (v0.93.0) — jadwal, antrian, dan skrining keselamatan. Pola IHE SWF:
     order (ServiceRequest, ACSN = nomor order) → dijadwalkan (Appointment) → pasien hadir (identitas 2 penanda + skrining) → pemeriksaan (MPPS in progress)
     → selesai → citra tiba lewat gateway/PACS (lib/mdc.js, v0.90.0) → ekspertise & validasi di worklist penunjang (cws) → DiagnosticReport.
   Order & hasil TETAP di cws.service_order/result (tidak diduplikasi); modul ini hanya menambah dimensi waktu, sumber daya, dan keselamatan.
   Penjadwalan atomik: kunci advisory per modalitas + INSERT bersyarat dalam satu transaksi (tidak ada dua pasien pada slot yang sama). */
export const MENU = { rad: 'svc.penunjang_medis.rad', master: 'svc.penunjang_medis.rad.master', override: 'svc.penunjang_medis.rad.override' };
const ACTIVE = `('booked','arrived','in_progress')`;
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const num = v => (v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v));
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const notify = (userId, level, title, message) => [`INSERT INTO notifications (user_id, level, title, message) SELECT $1,$2,$3,$4 WHERE $1::int IS NOT NULL`, [userId, level, title, message]];
const lock = key => [`SELECT pg_advisory_xact_lock(hashtext($1))`, [key]];
const when = d => new Date(d).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
const queueLabel = a => `${a.modality_code || ''}-${String(a.queue_seq).padStart(3, '0')}`;

/* ================= Master: modalitas, protokol, penutupan ================= */
export async function masterData() {
  const [modalities, services, over, closures, devices] = await Promise.all([
    q(`SELECT m.*, m.field_tesla::float AS field_tesla_n, c.station_id AS ae_title, c.last_seen_at, c.enabled AS link_enabled, d.name AS device_name, u.asset_code,
        (SELECT count(*)::int FROM ris.appointment a WHERE a.modality_id = m.id) AS appt_total,
        (SELECT count(*)::int FROM ris.appointment a WHERE a.modality_id = m.id AND a.status = 'booked' AND a.scheduled_start > now()) AS appt_future
      FROM ris.modality m LEFT JOIN cws.device_unit u ON u.id = m.device_unit_id LEFT JOIN cws.device d ON d.id = u.device_id LEFT JOIN mdc.connection c ON c.unit_id = u.id ORDER BY m.sort, m.code`),
    q(`SELECT code, name, group_name, loinc, is_active FROM cws.service WHERE category = 'RAD' ORDER BY group_name, sort, name`),
    q(`SELECT * FROM ris.procedure`),
    q(`SELECT c.id, c.modality_id, c.starts_at, c.ends_at, c.kind, c.reason, m.code AS modality_code FROM ris.closure c LEFT JOIN ris.modality m ON m.id = c.modality_id
      WHERE c.ends_at > now() - interval '1 day' ORDER BY c.starts_at LIMIT 200`),
    q(`SELECT u.id AS unit_id, u.asset_code, d.name, c.station_id, c.protocol, c.enabled FROM mdc.connection c JOIN cws.device_unit u ON u.id = c.unit_id JOIN cws.device d ON d.id = u.device_id
      WHERE c.domain = 'RAD' AND u.status <> 'disposed' ORDER BY d.name, u.asset_code`),
  ]);
  const ov = Object.fromEntries(over.map(o => [o.service_code, o]));
  return {
    modalities: modalities.map(m => ({ ...m, field_tesla: m.field_tesla_n })), closures, devices, types: L.MOD_TYPES,
    procedures: services.map(s => ({ ...s, ...L.mergeProcedure(s, ov[s.code]), code: s.code, name: s.name, group_name: s.group_name, loinc: s.loinc, is_active: s.is_active, inferred: L.inferProcedure(s) })),
  };
}
export async function saveModality(user, b) {
  const code = txt(b.code, 20).toUpperCase(); if (!/^[A-Z0-9][A-Z0-9 _.\-]{1,19}$/.test(code)) throw new WlError('Kode modalitas 2–20 karakter (huruf, angka, spasi, titik, garis).', 400, { field: 'code' });
  const name = txt(b.name, 80); if (!name) throw new WlError('Nama modalitas wajib diisi.', 400, { field: 'name' });
  const modType = L.MOD_TYPES[b.mod_type] ? b.mod_type : null; if (!modType) throw new WlError('Pilih jenis modalitas (MRI, CT, USG, X-Ray, …).', 400, { field: 'mod_type' });
  let hours; try { hours = L.cleanHours(b.hours); } catch (e) { throw new WlError(e.message, 400, { field: 'hours' }); }
  const mode = b.mode === 'QUEUE' ? 'QUEUE' : 'SLOT';
  const status = ['active', 'maintenance', 'inactive'].includes(b.status) ? b.status : 'inactive';
  const slot = Math.round(num(b.slot_minutes) ?? 30), buf = Math.round(num(b.buffer_minutes) ?? 0), cap = Math.round(num(b.capacity) ?? 1), ahead = Math.round(num(b.max_days_ahead) ?? 60);
  if (!(slot >= 5 && slot <= 240)) throw new WlError('Interval slot 5–240 menit.', 400, { field: 'slot_minutes' });
  if (!(buf >= 0 && buf <= 120)) throw new WlError('Jeda antar pasien 0–120 menit.', 400, { field: 'buffer_minutes' });
  if (!(cap >= 1 && cap <= 20)) throw new WlError('Kapasitas paralel 1–20.', 400, { field: 'capacity' });
  if (!(ahead >= 1 && ahead <= 365)) throw new WlError('Batas penjadwalan ke depan 1–365 hari.', 400, { field: 'max_days_ahead' });
  const tesla = num(b.field_tesla); if (tesla != null && !(tesla > 0 && tesla <= 9.9)) throw new WlError('Kekuatan medan 0,1–9,9 Tesla.', 400, { field: 'field_tesla' });
  const wl = num(b.weight_limit_kg); if (wl != null && !(wl >= 20 && wl <= 500)) throw new WlError('Batas berat meja 20–500 kg.', 400, { field: 'weight_limit_kg' });
  let unit = b.device_unit_id || null;
  if (unit) { const c = await one(`SELECT 1 FROM mdc.connection WHERE unit_id = $1 AND domain = 'RAD'`, [unit]); if (!c) throw new WlError('Alat yang dipilih belum dikonfigurasi sebagai modalitas radiologi (Master Alkes › Konektivitas Alat).', 400, { field: 'device_unit_id' }); }
  const vals = [code, name, modType, txt(b.room, 80), unit, mode, status, JSON.stringify(hours), slot, buf, cap, ahead, b.stat_overbook !== false, !!b.stat_24h, tesla, wl, !!b.contrast_capable, txt(b.notes, 1000), Math.round(num(b.sort) ?? 0), user.id];
  try {
    if (b.id) {
      const r = await q(`UPDATE ris.modality SET code=$1, name=$2, mod_type=$3, room=$4, device_unit_id=$5, mode=$6, status=$7, hours=$8, slot_minutes=$9, buffer_minutes=$10, capacity=$11, max_days_ahead=$12,
          stat_overbook=$13, stat_24h=$14, field_tesla=$15, weight_limit_kg=$16, contrast_capable=$17, notes=$18, sort=$19, updated_by=$20, updated_at=now() WHERE id = $21 RETURNING id`, [...vals, b.id]);
      if (!r.length) throw new WlError('Modalitas tidak ditemukan.', 404);
      const fut = await one(`SELECT count(*)::int AS n FROM ris.appointment WHERE modality_id = $1 AND status = 'booked' AND scheduled_start > now()`, [b.id]);
      await audit(user.id, 'RIS_MODALITY_SAVE', { resource: 'ris.modality', detail: { code, status } });
      return { ok: true, id: b.id, future_booked: status === 'active' ? 0 : fut.n };
    }
    const r = await one(`INSERT INTO ris.modality (code, name, mod_type, room, device_unit_id, mode, status, hours, slot_minutes, buffer_minutes, capacity, max_days_ahead, stat_overbook, stat_24h, field_tesla, weight_limit_kg, contrast_capable, notes, sort, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) RETURNING id`, vals);
    await audit(user.id, 'RIS_MODALITY_SAVE', { resource: 'ris.modality', detail: { code, status, created: true } });
    return { ok: true, id: r.id, future_booked: 0 };
  } catch (e) { if (String(e.message).includes('uq_ris_modality_code')) throw new WlError('Kode modalitas sudah dipakai.', 409, { field: 'code' }); throw e; }
}
export async function deleteModality(user, id) {
  const n = await one(`SELECT count(*)::int AS n FROM ris.appointment WHERE modality_id = $1`, [id]);
  if (n.n) throw new WlError('Modalitas sudah punya riwayat jadwal. Nonaktifkan saja agar riwayat tetap utuh.', 409);
  await q(`DELETE FROM ris.modality WHERE id = $1`, [id]);
  await audit(user.id, 'RIS_MODALITY_DELETE', { resource: 'ris.modality', detail: { id } });
  return { ok: true };
}
export async function saveProcedure(user, b) {
  const s = await one(`SELECT code, name, group_name FROM cws.service WHERE code = $1 AND category = 'RAD'`, [txt(b.service_code, 30)]);
  if (!s) throw new WlError('Pemeriksaan radiologi tidak ditemukan di katalog.', 404);
  if (b.reset) { await q(`DELETE FROM ris.procedure WHERE service_code = $1`, [s.code]); return { ok: true, reset: true }; }
  const modType = L.MOD_TYPES[b.mod_type] ? b.mod_type : null; if (!modType) throw new WlError('Pilih jenis modalitas.', 400, { field: 'mod_type' });
  const dur = Math.round(num(b.duration_min) ?? 0); if (!(dur >= 5 && dur <= 480)) throw new WlError('Durasi pemeriksaan 5–480 menit.', 400, { field: 'duration_min' });
  const contrast = ['none', 'optional', 'required'].includes(b.contrast) ? b.contrast : 'none';
  const fast = Math.round(num(b.fasting_hours) ?? 0); if (!(fast >= 0 && fast <= 24)) throw new WlError('Puasa 0–24 jam.', 400, { field: 'fasting_hours' });
  await q(`INSERT INTO ris.procedure (service_code, mod_type, duration_min, contrast, fasting_hours, full_bladder, sedation_possible, prep, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now())
    ON CONFLICT (service_code) DO UPDATE SET mod_type=EXCLUDED.mod_type, duration_min=EXCLUDED.duration_min, contrast=EXCLUDED.contrast, fasting_hours=EXCLUDED.fasting_hours,
      full_bladder=EXCLUDED.full_bladder, sedation_possible=EXCLUDED.sedation_possible, prep=EXCLUDED.prep, updated_by=EXCLUDED.updated_by, updated_at=now()`,
  [s.code, modType, dur, contrast, fast, !!b.full_bladder, !!b.sedation_possible, txt(b.prep, 1500), user.id]);
  await audit(user.id, 'RIS_PROCEDURE_SAVE', { resource: 'ris.procedure', detail: { code: s.code } });
  return { ok: true };
}
export async function saveClosure(user, b) {
  const a = new Date(b.starts_at), z = new Date(b.ends_at);
  if (Number.isNaN(+a) || Number.isNaN(+z) || z <= a) throw new WlError('Waktu mulai dan selesai penutupan tidak valid (selesai harus setelah mulai).', 400);
  if (z - a > 366 * 86400000) throw new WlError('Penutupan maksimal 1 tahun.', 400);
  const kind = ['maintenance', 'qa', 'holiday', 'other'].includes(b.kind) ? b.kind : 'maintenance';
  if (b.modality_id && !(await one(`SELECT 1 FROM ris.modality WHERE id = $1`, [b.modality_id]))) throw new WlError('Modalitas tidak ditemukan.', 404);
  const r = await one(`INSERT INTO ris.closure (modality_id, starts_at, ends_at, kind, reason, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [b.modality_id || null, a.toISOString(), z.toISOString(), kind, txt(b.reason, 200), user.id]);
  // jadwal yang sudah ada pada rentang ini TIDAK dibatalkan otomatis — petugas menjadwal ulang (pasien perlu dihubungi)
  const hit = await q(`SELECT a.id FROM ris.appointment a WHERE a.status = 'booked' AND ($1::uuid IS NULL OR a.modality_id = $1) AND a.scheduled_start < $3 AND a.scheduled_end > $2`, [b.modality_id || null, a.toISOString(), z.toISOString()]);
  await audit(user.id, 'RIS_CLOSURE_SAVE', { resource: 'ris.closure', detail: { id: r.id, kind, affected: hit.length } });
  return { ok: true, id: r.id, affected: hit.length };
}
export async function deleteClosure(user, id) { await q(`DELETE FROM ris.closure WHERE id = $1`, [id]); await audit(user.id, 'RIS_CLOSURE_DELETE', { resource: 'ris.closure', detail: { id } }); return { ok: true }; }

/* ================= Order → kelompok pemeriksaan per jenis modalitas ================= */
async function loadOrder(orderId) {
  const o = await one(`SELECT o.id, o.number, o.category, o.status, o.priority, o.encounter_id, o.patient_id, o.clinical_indication, o.requester_id, o.ordered_at, p.full_name, p.mrn, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code, e.encounter_class
    FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id JOIN reg.encounter e ON e.encounter_id = o.encounter_id WHERE o.id = $1`, [orderId]);
  if (!o) throw new WlError('Order tidak ditemukan.', 404);
  if (o.category !== 'RAD') throw new WlError('Hanya order radiologi yang dapat dijadwalkan di RIS.', 400);
  o.items = await q(`SELECT i.id, i.service_code, i.name, i.status, s.name AS svc_name, s.group_name, pr.service_code AS has_override, pr.mod_type, pr.duration_min, pr.contrast, pr.fasting_hours, pr.full_bladder, pr.sedation_possible, pr.prep
    FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code LEFT JOIN ris.procedure pr ON pr.service_code = i.service_code WHERE i.order_id = $1 AND i.status <> 'cancelled' ORDER BY i.seq`, [orderId]);
  return o;
}
/* Kelompokkan item (belum tervalidasi) per jenis modalitas. Satu order = beberapa jadwal bila jenisnya berbeda (mis. foto thorax + CT thorax). */
export function groupItems(items) {
  const by = {};
  for (const i of items) {
    if (['validated'].includes(i.status)) continue;
    const pr = L.mergeProcedure({ name: i.svc_name, group_name: i.group_name }, i.has_override ? i : null);
    (by[pr.mod_type] ||= []).push({ id: i.id, service_code: i.service_code, name: i.name, status: i.status, pr });
  }
  return Object.entries(by).map(([mod_type, list]) => {
    const prs = list.map(x => x.pr);
    const uniq = a => [...new Set(a.filter(Boolean))];
    return { mod_type, items: list.map(({ pr, ...x }) => ({ ...x, duration_min: pr.duration_min, contrast: pr.contrast })), duration_min: Math.min(480, prs.reduce((s, p) => s + p.duration_min, 0)),
      contrast: prs.some(p => p.contrast === 'required') ? 'required' : prs.some(p => p.contrast === 'optional') ? 'optional' : 'none',
      fasting_hours: Math.max(0, ...prs.map(p => p.fasting_hours)), full_bladder: prs.some(p => p.full_bladder), sedation_possible: prs.some(p => p.sedation_possible), prep: uniq(prs.map(p => p.prep)).join('\n\n') };
  });
}
export async function orderInfo(orderId) {
  const o = await loadOrder(orderId);
  const appts = await q(`SELECT a.id, a.mod_type, a.status, a.scheduled_start, a.queue_seq, m.code AS modality_code, m.name AS modality_name FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id WHERE a.order_id = $1 AND a.status IN ('booked','arrived','in_progress','completed')`, [orderId]);
  return { order: { id: o.id, number: o.number, priority: o.priority, status: o.status, full_name: o.full_name, mrn: o.mrn, indication: o.clinical_indication }, groups: groupItems(o.items).map(g => ({ ...g, appointment: appts.find(a => a.mod_type === g.mod_type) || null })) };
}

/* ================= Slot ================= */
export async function slots({ modalityId, date, days = 1, durationMin, priority = 'routine' }) {
  const m = await one(`SELECT * FROM ris.modality WHERE id = $1`, [modalityId]); if (!m) throw new WlError('Modalitas tidak ditemukan.', 404);
  const from = L.isDate(date) ? date : L.wibDate(new Date()); const n = Math.max(1, Math.min(14, Number(days) || 1));
  const a = L.atWib(from, 0), z = L.atWib(L.addDays(from, n), 0); const stat = priority === 'stat';
  const [booked, closures] = await Promise.all([
    q(`SELECT scheduled_start AS start, scheduled_end AS "end" FROM ris.appointment WHERE modality_id = $1 AND status IN ${ACTIVE} AND scheduled_start < $3 AND scheduled_end > $2::timestamptz - interval '1 day'`, [m.id, a.toISOString(), z.toISOString()]),
    q(`SELECT starts_at AS start, ends_at AS "end", kind FROM ris.closure WHERE (modality_id IS NULL OR modality_id = $1) AND starts_at < $3 AND ends_at > $2`, [m.id, a.toISOString(), z.toISOString()]),
  ]);
  const cl = stat && m.stat_24h ? closures.filter(c => c.kind !== 'holiday') : closures;
  const out = [];
  for (let i = 0; i < n; i++) {
    const d = L.addDays(from, i);
    if (Date.parse(`${d}T00:00:00Z`) - Date.parse(`${L.wibDate(new Date())}T00:00:00Z`) > m.max_days_ahead * 86400000) break; // melewati batas jadwal ke depan
    out.push({ date: d, dow: L.dowOf(d), slots: m.mode === 'QUEUE' ? [] : L.freeSlots({ modality: m, dateStr: d, durationMin: durationMin || m.slot_minutes, booked, closures: cl, stat }),
      closed: !(stat && m.stat_24h) && !L.windowsOf(m, d).length ? 'Tidak ada jam operasional' : null });
  }
  return { modality: { id: m.id, code: m.code, name: m.name, mod_type: m.mod_type, mode: m.mode, status: m.status, slot_minutes: m.slot_minutes, buffer_minutes: m.buffer_minutes, capacity: m.capacity }, days: out };
}

/* ================= Penjadwalan ================= */
async function place(user, o, g, m, b, { replaces = null, from = null } = {}) {
  if (['completed', 'cancelled'].includes(o.status)) throw new WlError(`Order ${o.number} sudah ${o.status === 'completed' ? 'selesai' : 'dibatalkan'}.`, 409);
  if (m.status !== 'active') throw new WlError(`${m.name} tidak aktif${m.status === 'maintenance' ? ' (sedang perawatan)' : ''}. Pilih modalitas lain.`, 409);
  if (m.mod_type !== g.mod_type) throw new WlError(`${m.name} adalah ${L.MOD_TYPES[m.mod_type].label}, sedangkan pemeriksaan ini ${L.MOD_TYPES[g.mod_type].label}.`, 400, { field: 'modality_id' });
  const stat = o.priority === 'stat'; const now = new Date();
  const walkIn = m.mode === 'QUEUE' && !b.start;
  const start = walkIn ? new Date(Math.ceil(now.getTime() / 60000) * 60000) : new Date(b.start);
  if (Number.isNaN(+start)) throw new WlError('Pilih tanggal dan jam pemeriksaan.', 400, { field: 'start' });
  const dur = Math.round(Math.max(g.duration_min, num(b.duration_min) ?? 0)); // klien hanya boleh memperpanjang (mis. sedasi), tidak memperpendek durasi protokol
  if (!(dur >= 5 && dur <= 480)) throw new WlError('Durasi 5–480 menit.', 400, { field: 'duration_min' });
  const end = new Date(start.getTime() + dur * 60000);
  if (!walkIn && start.getTime() < now.getTime() - 5 * 60000) throw new WlError('Waktu pemeriksaan sudah lewat. Pilih slot berikutnya.', 400, { field: 'start' });
  if ((start.getTime() - now.getTime()) / 86400000 > m.max_days_ahead) throw new WlError(`Penjadwalan maksimal ${m.max_days_ahead} hari ke depan.`, 400, { field: 'start' });
  const anyTime = stat && m.stat_24h;
  if (!anyTime && !L.inHours(m, start, end)) throw new WlError(`Di luar jam operasional ${m.name} (${L.DAYS[L.dowOf(L.wibDate(start)) - 1]}). Pilih slot yang tersedia.`, 409, { code: 'RIS-HOURS' });
  const clo = await one(`SELECT kind, reason FROM ris.closure WHERE (modality_id IS NULL OR modality_id = $1) AND starts_at < $3 AND ends_at > $2 ${anyTime ? `AND kind <> 'holiday'` : ''} LIMIT 1`, [m.id, start.toISOString(), end.toISOString()]);
  if (clo) throw new WlError(`${m.name} ditutup pada waktu tersebut (${clo.reason || clo.kind}).`, 409, { code: 'RIS-CLOSED' });
  const contrast = g.contrast === 'required' ? true : g.contrast === 'none' ? false : !!b.contrast;
  if (contrast && CONTRAST_MODS.includes(g.mod_type) && !m.contrast_capable) throw new WlError(`${m.name} belum ditandai mampu pemeriksaan dengan kontras (injektor). Pilih modalitas lain atau ubah pengaturan modalitas.`, 409, { code: 'RIS-NOCONTRAST', field: 'modality_id' });
  const cap = m.mode === 'QUEUE' ? 9999 : m.capacity; const overbook = stat && m.stat_overbook;
  const id = randomUUID(); const qd = L.wibDate(start);
  const countSql = `(SELECT count(*) FROM ris.appointment a WHERE a.modality_id = $5 AND a.status IN ${ACTIVE} AND ($22::uuid IS NULL OR a.id <> $22)
      AND a.scheduled_start < $9::timestamptz + make_interval(mins => $17) AND $8::timestamptz < a.scheduled_end + make_interval(mins => $17))`;
  const params = [id, o.id, o.encounter_id, o.patient_id, m.id, g.mod_type, g.items.map(i => i.id), start.toISOString(), end.toISOString(), dur, qd, o.priority, contrast, !!b.sedation, walkIn,
    cap, m.buffer_minutes, txt(b.note, 500), replaces, user.id, overbook, replaces];
  // $19 = rescheduled_from, $22 = id yang digantikan (dikecualikan dari hitungan kapasitas & duplikasi)
  const qs = [lock(`ris:m:${m.id}`), lock(`ris:o:${o.id}`), ...(replaces ? [lock(`ris:a:${replaces}`)] : []),
    [`INSERT INTO ris.appointment (id, order_id, encounter_id, patient_id, modality_id, mod_type, item_ids, scheduled_start, scheduled_end, duration_min, queue_date, queue_seq, priority, contrast, sedation, walk_in, overbooked, note, rescheduled_from, booked_by)
      SELECT $1,$2,$3,$4,$5,$6::varchar,$7,$8,$9,$10,$11, COALESCE((SELECT max(queue_seq) FROM ris.appointment WHERE modality_id = $5 AND queue_date = $11), 0) + 1, $12,$13,$14,$15, ${countSql} >= $16, $18, $19, $20
      WHERE ($21::boolean OR ${countSql} < $16)
        AND ($22::uuid IS NULL OR EXISTS (SELECT 1 FROM ris.appointment r WHERE r.id = $22 AND r.status IN ('booked','arrived')))
        AND NOT EXISTS (SELECT 1 FROM ris.appointment x WHERE x.order_id = $2 AND x.mod_type = $6::varchar AND x.status IN ${ACTIVE} AND ($22::uuid IS NULL OR x.id <> $22))`, params]];
  const ok = `EXISTS (SELECT 1 FROM ris.appointment WHERE id = $1)`;
  let keepScreening = false, hadScreening = false;
  if (replaces) {
    qs.push([`UPDATE ris.appointment SET status = 'cancelled', status_reason = 'Dijadwal ulang', updated_at = now() WHERE id = $2 AND status IN ('booked','arrived') AND ${ok}`, [id, replaces]]);
    // Skrining hanya dibawa bila modalitas & status kontras TIDAK berubah (batas berat meja, medan magnet, dan pertanyaan kontras bergantung padanya); selain itu wajib skrining ulang.
    keepScreening = !!from && from.modality_id === m.id && !!from.contrast === !!contrast;
    if (keepScreening) qs.push([`INSERT INTO ris.screening (appointment_id, mod_type, answers, result, flags, egfr, creatinine, weight_kg, prep, note, screened_by, screened_at, ack_by, ack_at)
      SELECT $1, mod_type, answers, result, flags, egfr, creatinine, weight_kg, prep, note, screened_by, screened_at, ack_by, ack_at FROM ris.screening WHERE appointment_id = $2 AND ${ok}`, [id, replaces]]);
    else hadScreening = !!(await one(`SELECT 1 FROM ris.screening WHERE appointment_id = $1`, [replaces]));
  }
  qs.push([`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) SELECT $2,$3,$4,'ris_appointment',$1,$5,$6 WHERE ${ok}`,
    [id, user.id, o.encounter_id, o.patient_id, replaces ? 'RIS_RESCHEDULE' : 'RIS_BOOK', JSON.stringify({ modality: m.code, start: start.toISOString(), duration: dur, mod_type: g.mod_type, walk_in: walkIn })]]);
  qs.push([`INSERT INTO notifications (user_id, level, title, message) SELECT $2,'info',$3,$4 WHERE $2::int IS NOT NULL AND ${ok}`,
    [id, o.requester_id, `${L.MOD_TYPES[g.mod_type].label} ${replaces ? 'dijadwal ulang' : 'dijadwalkan'}: ${o.full_name}`,
      `${g.items.map(i => i.name).join(', ')} — ${walkIn ? 'antrian hari ini' : when(start)} di ${m.name}${m.room ? ` (${m.room})` : ''}. Order ${o.number}.`.slice(0, 300)]]);
  await tx(qs);
  const row = await one(`SELECT id, queue_seq, overbooked FROM ris.appointment WHERE id = $1`, [id]);
  if (!row && replaces) { const cur = await one(`SELECT status FROM ris.appointment WHERE id = $1`, [replaces]); if (cur && !['booked', 'arrived'].includes(cur.status)) throw new WlError(`Jadwal sudah ${L.APPT_STATUS[cur.status] || cur.status}; tidak dapat dijadwal ulang. Muat ulang papan jadwal.`, 409, { code: 'RIS-STALE' }); }
  if (!row) throw new WlError(replaces ? 'Slot baru saja terisi atau jadwal sudah berubah. Muat ulang dan pilih slot lain.' : 'Slot baru saja terisi, atau pemeriksaan ini sudah terjadwal. Muat ulang dan pilih slot lain.', 409, { code: 'RIS-CONFLICT' });
  await audit(user.id, replaces ? 'RIS_RESCHEDULE' : 'RIS_BOOK', { patientId: o.patient_id, encounterId: o.encounter_id, resource: 'ris.appointment', detail: { modality: m.code } });
  return { ok: true, id, queue_label: `${m.code}-${String(row.queue_seq).padStart(3, '0')}`, overbooked: row.overbooked, start: start.toISOString(), end: end.toISOString(), screening_reset: hadScreening };
}
export async function book(user, b) {
  const o = await loadOrder(b.order_id);
  const g = groupItems(o.items).find(x => x.mod_type === b.mod_type); if (!g) throw new WlError('Order ini tidak memiliki pemeriksaan jenis tersebut yang belum selesai.', 400);
  const m = await one(`SELECT * FROM ris.modality WHERE id = $1`, [b.modality_id]); if (!m) throw new WlError('Pilih modalitas.', 400, { field: 'modality_id' });
  const dup = await one(`SELECT id FROM ris.appointment WHERE order_id = $1 AND mod_type = $2 AND status IN ${ACTIVE}`, [o.id, g.mod_type]);
  if (dup) throw new WlError('Pemeriksaan ini sudah terjadwal. Gunakan Jadwal ulang bila perlu mengubah.', 409, { code: 'RIS-DUP' });
  return place(user, o, g, m, b);
}
export async function reschedule(user, id, b) {
  const a = await one(`SELECT * FROM ris.appointment WHERE id = $1`, [id]); if (!a) throw new WlError('Jadwal tidak ditemukan.', 404);
  if (!['booked', 'arrived'].includes(a.status)) throw new WlError('Hanya jadwal yang belum dimulai yang dapat dijadwal ulang.', 409);
  const o = await loadOrder(a.order_id);
  const g = groupItems(o.items).find(x => x.mod_type === a.mod_type); if (!g) throw new WlError('Pemeriksaan pada order ini sudah selesai.', 409);
  const m = await one(`SELECT * FROM ris.modality WHERE id = $1`, [b.modality_id || a.modality_id]);
  return place(user, o, g, m, { ...b, contrast: b.contrast ?? a.contrast, sedation: b.sedation ?? a.sedation, duration_min: b.duration_min ?? a.duration_min }, { replaces: a.id, from: a });
}

/* ================= Papan jadwal & antrian ================= */
const APPT_SQL = `SELECT a.id, a.order_id, a.encounter_id, a.patient_id, a.modality_id, a.mod_type, a.scheduled_start, a.scheduled_end, a.duration_min, to_char(a.queue_date, 'YYYY-MM-DD') AS queue_date, a.queue_seq, a.priority, a.status, a.contrast, a.sedation,
    a.walk_in, a.overbooked, a.note, a.status_reason, a.arrived_at, a.called_at, a.started_at, a.ended_at, a.tech_note, a.contrast_ml, a.rescheduled_from, m.code AS modality_code, m.name AS modality_name, m.room,
    o.number AS order_number, o.clinical_indication, o.status AS order_status, p.full_name, p.mrn, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code, e.encounter_class, ur.nama AS requester_name,
    (SELECT string_agg(i.name, ', ' ORDER BY i.seq) FROM cws.service_order_item i WHERE i.id = ANY(a.item_ids)) AS exams,
    s.result AS screening, (s.override_at IS NOT NULL) AS overridden, (s.ack_at IS NOT NULL) AS acked,
    (SELECT count(*)::int FROM mdc.imaging_study st WHERE st.order_id = a.order_id) AS studies
  FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id JOIN cws.service_order o ON o.id = a.order_id JOIN reg.patient p ON p.patient_id = a.patient_id
  JOIN reg.encounter e ON e.encounter_id = a.encounter_id LEFT JOIN users ur ON ur.id = o.requester_id LEFT JOIN ris.screening s ON s.appointment_id = a.id`;
/* Order RAD aktif yang belum terjadwal. Order terjadwal ikut dihitung di SQL, jadi dibaca per halaman
   (bukan LIMIT tunggal) agar order belum terjadwal di urutan belakang tidak hilang dari papan. */
const ORDER_PAGE = 300;
async function unscheduledOrders() {
  const out = [];
  for (let page = 0; ; page++) { // berhenti saat halaman tidak penuh; tanpa batas halaman agar daftar tidak terpotong diam-diam
    const orders = await q(`SELECT o.id, o.number, o.priority, o.status, o.ordered_at, o.clinical_indication, o.encounter_id, p.full_name, p.mrn, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code, e.encounter_class, ur.nama AS requester_name
      FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id JOIN reg.encounter e ON e.encounter_id = o.encounter_id LEFT JOIN users ur ON ur.id = o.requester_id
      WHERE o.category = 'RAD' AND o.status IN ('ordered','accepted','in_progress') ORDER BY o.priority = 'stat' DESC, o.priority = 'urgent' DESC, o.ordered_at, o.id LIMIT $1 OFFSET $2`, [ORDER_PAGE, page * ORDER_PAGE]);
    if (!orders.length) break;
    // belum dijadwalkan: kelompok (order × jenis modalitas) tanpa jadwal aktif/selesai
    const ids = orders.map(o => o.id);
    const [items, have] = await Promise.all([
      q(`SELECT i.order_id, i.id, i.service_code, i.name, i.status, s.name AS svc_name, s.group_name, pr.service_code AS has_override, pr.mod_type, pr.duration_min, pr.contrast, pr.fasting_hours, pr.full_bladder, pr.sedation_possible, pr.prep
        FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code LEFT JOIN ris.procedure pr ON pr.service_code = i.service_code WHERE i.order_id = ANY($1::uuid[]) AND i.status <> 'cancelled' ORDER BY i.order_id, i.seq`, [ids]),
      q(`SELECT order_id, mod_type FROM ris.appointment WHERE order_id = ANY($1::uuid[]) AND status IN ('booked','arrived','in_progress','completed')`, [ids]),
    ]);
    for (const o of orders) {
      const its = items.filter(i => i.order_id === o.id).filter(i => !['resulted', 'validated'].includes(i.status));
      for (const g of groupItems(its)) if (!have.some(h => h.order_id === o.id && h.mod_type === g.mod_type)) out.push({ ...o, mod_type: g.mod_type, items: g.items, duration_min: g.duration_min, contrast: g.contrast, fasting_hours: g.fasting_hours });
    }
    if (orders.length < ORDER_PAGE) break;
  }
  return out;
}
export async function board(dateStr) {
  const today = L.wibDate(new Date()); const date = L.isDate(dateStr) ? dateStr : today;
  const a = L.atWib(date, 0), z = L.atWib(L.addDays(date, 1), 0);
  const [mods, appts, overdue, closures, reading, unscheduled] = await Promise.all([
    q(`SELECT m.id, m.code, m.name, m.mod_type, m.room, m.mode, m.status, m.hours, m.slot_minutes, m.buffer_minutes, m.capacity, m.stat_24h, m.field_tesla::float AS field_tesla, m.weight_limit_kg, m.contrast_capable,
        m.device_unit_id, (m.device_unit_id IS NOT NULL) AS linked FROM ris.modality m WHERE m.status <> 'inactive' OR EXISTS (SELECT 1 FROM ris.appointment x WHERE x.modality_id = m.id AND x.queue_date = $1) ORDER BY m.sort, m.code`, [date]),
    q(`${APPT_SQL} WHERE a.queue_date = $1 ORDER BY a.scheduled_start, a.queue_seq`, [date]),
    date === today ? q(`${APPT_SQL} WHERE a.status = 'booked' AND a.queue_date < $1 ORDER BY a.scheduled_start DESC LIMIT 50`, [date]) : [],
    q(`SELECT c.id, c.modality_id, c.starts_at, c.ends_at, c.kind, c.reason FROM ris.closure c WHERE c.starts_at < $2 AND c.ends_at > $1 ORDER BY c.starts_at`, [a.toISOString(), z.toISOString()]),
    q(`${APPT_SQL} WHERE a.status = 'completed' AND o.status <> 'completed' AND a.ended_at > now() - interval '14 days' ORDER BY a.priority = 'stat' DESC, a.priority = 'urgent' DESC, a.ended_at LIMIT 100`),
    unscheduledOrders(),
  ]);
  const day = appts;
  const by = k => day.filter(x => x.status === k).length;
  const waits = day.filter(x => x.arrived_at && x.started_at).map(x => (new Date(x.started_at) - new Date(x.arrived_at)) / 60000);
  const stats = { total: day.filter(x => !['cancelled'].includes(x.status)).length, booked: by('booked'), arrived: by('arrived'), in_progress: by('in_progress'), completed: by('completed'), noshow: by('noshow'), cancelled: by('cancelled'),
    unscheduled: unscheduled.length, reading: reading.length, overdue: overdue.length, avg_wait_min: waits.length ? Math.round(waits.reduce((s, v) => s + v, 0) / waits.length) : null };
  return { date, today, now: new Date().toISOString(), modalities: mods, appointments: day.map(x => ({ ...x, queue_label: queueLabel(x) })), overdue: overdue.map(x => ({ ...x, queue_label: queueLabel(x) })), closures, unscheduled, reading: reading.map(x => ({ ...x, queue_label: queueLabel(x) })), stats };
}

/* ================= Detail & aksi jadwal ================= */
export async function detail(id) {
  const a = (await q(`${APPT_SQL} WHERE a.id = $1`, [id]))[0]; if (!a) throw new WlError('Jadwal tidak ditemukan.', 404);
  const [m, scr, ctx, o] = await Promise.all([
    one(`SELECT id, code, name, mod_type, field_tesla::float AS field_tesla, weight_limit_kg, contrast_capable, room FROM ris.modality WHERE id = $1`, [a.modality_id]),
    one(`SELECT s.*, s.egfr::float AS egfr, s.creatinine::float AS creatinine, s.weight_kg::float AS weight_kg, su.nama AS screened_by_name, au.nama AS ack_by_name, ou.nama AS override_by_name
      FROM ris.screening s LEFT JOIN users su ON su.id = s.screened_by LEFT JOIN users au ON au.id = s.ack_by LEFT JOIN users ou ON ou.id = s.override_by WHERE s.appointment_id = $1`, [id]),
    patientRxContext(a.patient_id, a.encounter_id).catch(() => ({})),
    loadOrder(a.order_id),
  ]);
  const g = groupItems(o.items).find(x => x.mod_type === a.mod_type) || { fasting_hours: 0, full_bladder: false, prep: '', sedation_possible: false, contrast: 'none', items: [] };
  const age = ctx.age ?? null; const sex = ctx.sex === 'female' || ctx.sex === 'male' ? ctx.sex : null;
  return { appointment: { ...a, queue_label: queueLabel(a) }, modality: m, screening: scr, patient: { age, sex, weight: ctx.weight ?? null, egfr: ctx.egfr ?? null, egfr_src: ctx.egfr_src || null, pregnant: ctx.pregnant || null },
    required: L.screeningRequired(a.mod_type, { sex, age }), exam: { fasting_hours: g.fasting_hours, full_bladder: g.full_bladder, prep: g.prep, sedation_possible: g.sedation_possible, contrast_mode: g.contrast },
    questions: L.questionsFor(a.mod_type, { contrast: a.contrast, sex, age }) };
}
const CONTRAST_MODS = ['MR', 'CT', 'RF', 'XA'];
const reasonOf = (b, min = 5) => { const r = txt(b.reason, 300); if (r.length < min) throw new WlError(`Alasan wajib diisi (minimal ${min} karakter).`, 400, { field: 'reason' }); return r; };
export async function act(user, id, b, { canOverride = false } = {}) {
  const a = await one(`SELECT a.*, (a.queue_date = (now() AT TIME ZONE 'Asia/Jakarta')::date) AS is_today, m.code AS modality_code, m.name AS modality_name, m.weight_limit_kg, m.contrast_capable, m.field_tesla::float AS field_tesla, o.number AS order_number, o.requester_id, o.status AS order_status, p.full_name
    FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id JOIN cws.service_order o ON o.id = a.order_id JOIN reg.patient p ON p.patient_id = a.patient_id WHERE a.id = $1`, [id]);
  if (!a) throw new WlError('Jadwal tidak ditemukan.', 404);
  const action = txt(b.action, 20); const base = [id];
  const is = st => `EXISTS (SELECT 1 FROM ris.appointment WHERE id = $1 AND status = '${st}')`;
  const E = (name, detail) => ev(user.id, a.encounter_id, a.patient_id, 'ris_appointment', id, name, detail);
  const guardEv = (name, detail, st) => [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) SELECT $2,$3,$4,'ris_appointment',$1,$5,$6 WHERE ${is(st)}`,
    [id, user.id, a.encounter_id, a.patient_id, name, detail ? JSON.stringify(detail) : null]];
  const fail = () => { throw new WlError('Status jadwal sudah berubah. Muat ulang papan jadwal.', 409, { code: 'RIS-STALE' }); };
  if (action === 'checkin') {
    if (a.status !== 'booked') throw new WlError(a.status === 'arrived' ? 'Pasien sudah dicatat hadir.' : 'Hanya jadwal berstatus Terjadwal yang dapat check-in.', 409);
    if (!a.is_today) throw new WlError('Check-in hanya pada hari jadwal. Jadwalkan ulang ke hari ini bila pasien datang di luar tanggal.', 409, { code: 'RIS-DATE' });
    const c = b.id_check || {};
    if (c.name !== true || c.dob !== true) throw new WlError('Verifikasi identitas 2 penanda wajib: minta pasien/keluarga menyebut nama lengkap dan tanggal lahir, cocokkan dengan gelang/order, lalu centang keduanya.', 400, { field: 'id_check' });
    const r = await q(`UPDATE ris.appointment SET status = 'arrived', arrived_at = now(), arrived_by = $2, id_check = $3, updated_at = now() WHERE id = $1 AND status = 'booked' RETURNING id`, [id, user.id, JSON.stringify({ name: true, dob: true, at: new Date().toISOString() })]);
    if (!r.length) fail();
    await tx([[`UPDATE cws.service_order_item SET status = 'received', collected_at = COALESCE(collected_at, now()), received_at = now() WHERE id = ANY($2::uuid[]) AND status = 'pending' AND ${is('arrived')}`, [id, a.item_ids]],
      [`UPDATE cws.service_order SET status = 'accepted', accepted_at = now() WHERE id = $2 AND status = 'ordered' AND ${is('arrived')}`, [id, a.order_id]], guardEv('RIS_CHECKIN', { modality: a.modality_code }, 'arrived')]);
    return { ok: true };
  }
  if (action === 'call') {
    if (a.status !== 'arrived') throw new WlError('Hanya pasien yang sudah hadir yang dapat dipanggil.', 409);
    await tx([[`UPDATE ris.appointment SET called_at = now(), updated_at = now() WHERE id = $1 AND status = 'arrived'`, base], guardEv('RIS_CALL', { room: a.modality_name }, 'arrived')]);
    return { ok: true };
  }
  if (action === 'screen') {
    if (!['booked', 'arrived'].includes(a.status)) throw new WlError('Skrining dilakukan sebelum pemeriksaan dimulai.', 409);
    const d = await detail(id); const ans = {};
    let contrast = a.contrast;
    if (typeof b.contrast === 'boolean' && d.exam.contrast_mode === 'optional') contrast = b.contrast;
    if (contrast && !a.contrast && CONTRAST_MODS.includes(a.mod_type) && !a.contrast_capable) throw new WlError(`${a.modality_name} belum ditandai mampu pemeriksaan dengan kontras (injektor). Jadwal ulang ke modalitas lain.`, 409, { code: 'RIS-NOCONTRAST' });
    // pertanyaan bergantung kontras/jenis kelamin; jawaban di luar pilihan yang sah DITOLAK (tidak boleh dianggap terjawab/aman)
    const qs = L.allQuestions(a.mod_type, { contrast, sex: d.patient.sex, age: d.patient.age });
    for (const qq of qs) {
      const v = b.answers?.[qq.id]; if (v == null || v === '') continue;
      if (!L.validAnswer(qq, v)) throw new WlError(`Jawaban tidak valid untuk "${qq.label}".`, 400, { field: qq.id });
      ans[qq.id] = v;
    }
    const prep = { fasting_hours: d.exam.fasting_hours, fasted: b.prep?.fasted === true, full_bladder: d.exam.full_bladder, bladder_ok: b.prep?.bladder_ok === true };
    const weight = num(b.weight_kg) ?? d.patient.weight; if (weight != null && !(weight >= 1 && weight <= 500)) throw new WlError('Berat badan 1–500 kg.', 400, { field: 'weight_kg' });
    const crea = num(b.creatinine); if (crea != null && !(crea > 0 && crea < 30)) throw new WlError('Kreatinin 0–30 mg/dL.', 400, { field: 'creatinine' });
    const egfrIn = num(b.egfr); if (egfrIn != null && !(egfrIn >= 0 && egfrIn <= 200)) throw new WlError('eGFR 0–200.', 400, { field: 'egfr' });
    const ev0 = L.evaluateScreening({ mod_type: a.mod_type, answers: ans, contrast, sex: d.patient.sex, age: d.patient.age, egfr: egfrIn ?? (crea == null ? d.patient.egfr : null), creatinine: crea, weight_kg: weight,
      weight_limit_kg: a.weight_limit_kg, field_tesla: a.field_tesla, prep });
    const ack = b.acknowledge === true && ev0.result === 'caution';
    // perubahan status kontras & penyimpanan skrining = SATU transaksi terkunci (tidak ada jadwal berkontras dengan skrining lama)
    const contrastQ = contrast !== a.contrast ? [[`UPDATE ris.appointment SET contrast = $2, updated_at = now() WHERE id = $1 AND status IN ('booked','arrived')`, [id, contrast]]] : [];
    await tx([lock(`ris:a:${id}`), ...contrastQ, [`INSERT INTO ris.screening (appointment_id, mod_type, answers, result, flags, egfr, creatinine, weight_kg, prep, note, screened_by, screened_at, ack_by, ack_at)
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,now(),$12,CASE WHEN $12::int IS NULL THEN NULL ELSE now() END WHERE ${is(a.status)}
        ON CONFLICT (appointment_id) DO UPDATE SET mod_type=EXCLUDED.mod_type, answers=EXCLUDED.answers, result=EXCLUDED.result, flags=EXCLUDED.flags, egfr=EXCLUDED.egfr, creatinine=EXCLUDED.creatinine, weight_kg=EXCLUDED.weight_kg,
          prep=EXCLUDED.prep, note=EXCLUDED.note, screened_by=EXCLUDED.screened_by, screened_at=now(), ack_by=EXCLUDED.ack_by, ack_at=EXCLUDED.ack_at, override_by=NULL, override_reason=NULL, override_at=NULL`,
    [id, a.mod_type, JSON.stringify(ans), ev0.result, JSON.stringify(ev0.flags), ev0.egfr, crea, weight, JSON.stringify(prep), txt(b.note, 500), user.id, ack ? user.id : null]],
    guardEv('RIS_SCREEN', { result: ev0.result, flags: ev0.flags.filter(f => f.level !== 'info').map(f => f.code) }, a.status)]);
    // bila pemeriksaan keburu dimulai/ditutup (penyimpanan dilewati oleh penjaga status), jangan laporkan hasil yang tidak tersimpan
    const saved = await one(`SELECT result FROM ris.screening WHERE appointment_id = $1`, [id]);
    if (!saved || saved.result !== ev0.result) fail();
    return { ok: true, ...ev0, acknowledged: ack };
  }
  if (action === 'override') {
    if (!canOverride) throw new WlError('Override skrining hanya untuk dokter spesialis radiologi / pejabat berwenang.', 403, { code: 'ACC-403' });
    if (!['booked', 'arrived'].includes(a.status)) throw new WlError('Override hanya sebelum pemeriksaan dimulai.', 409);
    const reason = reasonOf(b, 15);
    const s = await one(`SELECT result FROM ris.screening WHERE appointment_id = $1`, [id]);
    if (!s || s.result !== 'blocked') throw new WlError('Tidak ada hambatan skrining yang perlu di-override.', 409);
    await tx([lock(`ris:a:${id}`), [`UPDATE ris.screening SET override_by = $2, override_reason = $3, override_at = now(), ack_by = COALESCE(ack_by, $2), ack_at = COALESCE(ack_at, now()) WHERE appointment_id = $1 AND result = 'blocked'`, [id, user.id, reason]], E('RIS_OVERRIDE', { reason })]);
    await audit(user.id, 'RIS_OVERRIDE', { patientId: a.patient_id, encounterId: a.encounter_id, resource: 'ris.screening', detail: { reason } });
    return { ok: true };
  }
  if (action === 'start') {
    if (a.status !== 'arrived') throw new WlError('Pasien harus check-in (hadir) sebelum pemeriksaan dimulai.', 409);
    const d = await detail(id);
    if (d.required) {
      const s = d.screening;
      if (!s || s.result === 'incomplete') throw new WlError('Skrining keselamatan belum lengkap. Lengkapi sebelum pemeriksaan dimulai.', 409, { code: 'RIS-SCREEN' });
      if (s.result === 'blocked' && !s.override_at) throw new WlError('Skrining menemukan HAMBATAN. Pemeriksaan tidak boleh dimulai kecuali radiolog melakukan override beralasan.', 409, { code: 'RIS-BLOCKED' });
      // pertahanan berlapis: skrining tersimpan harus masih lengkap untuk kondisi jadwal saat ini (mis. kontras)
      const re = L.evaluateScreening({ mod_type: a.mod_type, answers: s.answers || {}, contrast: a.contrast, sex: d.patient.sex, age: d.patient.age, egfr: s.egfr, creatinine: s.creatinine, weight_kg: s.weight_kg, weight_limit_kg: a.weight_limit_kg, field_tesla: a.field_tesla, prep: s.prep || {} });
      if (re.result === 'incomplete') throw new WlError('Skrining tidak lagi sesuai kondisi jadwal (mis. kontras berubah). Ulangi skrining sebelum memulai.', 409, { code: 'RIS-SCREEN' });
      // hasil evaluasi ulang yang LEBIH BERAT dari hasil tersimpan (mis. batas berat meja diturunkan, data pasien berubah) → wajib skrining ulang, tidak boleh lolos dengan hasil lama
      const RANK = { clear: 0, caution: 1, blocked: 2 };
      if ((RANK[re.result] ?? 0) > (RANK[s.result] ?? 0)) throw new WlError(`Kondisi berubah sejak skrining (hasil terbaru: ${re.result === 'blocked' ? 'HAMBATAN' : 'peringatan'}). Ulangi skrining agar hasil, konfirmasi, atau override sesuai kondisi terkini.`, 409, { code: 'RIS-SCREEN' });
      if (s.result === 'caution' && !s.ack_at) throw new WlError('Ada peringatan skrining. Tinjau dan centang "Peringatan telah ditinjau" sebelum memulai.', 409, { code: 'RIS-ACK' });
    }
    const gate = await enforceForOrder(user, a.order_id);
    // Serialisasi dengan skrining/override (kunci per jadwal) + syarat skrining dicek ULANG di pernyataan UPDATE yang sama:
    // skrining yang berubah menjadi hambatan saat "mulai" diproses tidak boleh lolos.
    const scrOk = `(NOT $3::boolean OR EXISTS (SELECT 1 FROM ris.screening s WHERE s.appointment_id = $1 AND (s.result = 'clear' OR (s.result = 'caution' AND s.ack_at IS NOT NULL) OR (s.result = 'blocked' AND s.override_at IS NOT NULL))))`;
    await tx([lock(`ris:a:${id}`), [`UPDATE ris.appointment SET status = 'in_progress', started_at = now(), started_by = $2, updated_at = now() WHERE id = $1 AND status = 'arrived' AND ${scrOk}`, [id, user.id, !!d.required]],
      [`UPDATE cws.service_order_item SET status = 'in_progress', collected_at = COALESCE(collected_at, now()), received_at = COALESCE(received_at, now()) WHERE id = ANY($2::uuid[]) AND status IN ('pending','collected','received') AND ${is('in_progress')}`, [id, a.item_ids]],
      [`UPDATE cws.service_order SET status = 'in_progress', accepted_at = COALESCE(accepted_at, now()) WHERE id = $2 AND status IN ('ordered','accepted') AND ${is('in_progress')}`, [id, a.order_id]], guardEv('RIS_START', { modality: a.modality_code }, 'in_progress')]);
    const after = await one(`SELECT status FROM ris.appointment WHERE id = $1`, [id]);
    if (after?.status !== 'in_progress') { if (after?.status === 'arrived') throw new WlError('Skrining berubah saat pemeriksaan akan dimulai. Tinjau skrining terbaru, lalu mulai lagi.', 409, { code: 'RIS-SCREEN' }); fail(); }
    return { ok: true, consent_warnings: gate.warnings };
  }
  if (action === 'complete') {
    if (a.status !== 'in_progress') throw new WlError('Hanya pemeriksaan yang sedang berlangsung yang dapat diselesaikan.', 409);
    const ml = num(b.contrast_ml); if (ml != null && !(ml >= 0 && ml <= 500)) throw new WlError('Volume kontras 0–500 mL.', 400, { field: 'contrast_ml' });
    const r = await q(`UPDATE ris.appointment SET status = 'completed', ended_at = now(), ended_by = $2, tech_note = $3, contrast_ml = $4, updated_at = now() WHERE id = $1 AND status = 'in_progress' RETURNING id`, [id, user.id, txt(b.tech_note, 1000) || null, ml]);
    if (!r.length) fail();
    const extra = a.priority !== 'routine' ? [[`INSERT INTO notifications (user_id, level, title, message) SELECT u.id, 'warning', $2, $3 FROM users u JOIN user_groups g ON g.id = u.group_id WHERE g.kode = 'DOKTER_SP_RAD' AND u.active AND ${is('completed')}`,
      [id, `Studi ${a.priority === 'stat' ? 'CITO' : 'urgent'} siap dibaca: ${a.full_name}`, `${a.order_number} — ${a.modality_name}. Buka Radiologi › Order & Hasil untuk menulis ekspertise.`]]] : [];
    await tx([guardEv('RIS_COMPLETE', { modality: a.modality_code, contrast_ml: ml }, 'completed'), ...extra]);
    return { ok: true };
  }
  if (['noshow', 'cancel', 'discontinue'].includes(action)) {
    const from = { noshow: ['booked'], cancel: ['booked', 'arrived'], discontinue: ['arrived', 'in_progress'] }[action];
    if (!from.includes(a.status)) throw new WlError(`Aksi tidak tersedia untuk status "${L.APPT_STATUS[a.status]}".`, 409);
    const reason = reasonOf(b);
    const to = { noshow: 'noshow', cancel: 'cancelled', discontinue: 'discontinued' }[action];
    const r = await q(`UPDATE ris.appointment SET status = $2::varchar, status_reason = $3, ended_at = CASE WHEN $2::varchar = 'discontinued' THEN now() ELSE ended_at END, updated_at = now() WHERE id = $1 AND status = ANY($4::text[]) RETURNING id`, [id, to, reason, from]);
    if (!r.length) fail();
    const label = { noshow: 'tidak hadir', cancel: 'dibatalkan', discontinue: 'dihentikan' }[action];
    await tx([guardEv(`RIS_${action.toUpperCase()}`, { reason }, to),
      [`INSERT INTO notifications (user_id, level, title, message) SELECT $2,'warning',$3,$4 WHERE $2::int IS NOT NULL AND ${is(to)}`,
        [id, a.requester_id, `Jadwal ${a.modality_name} ${label}: ${a.full_name}`, `${a.order_number} — ${reason}. Pemeriksaan perlu dijadwalkan ulang oleh Radiologi.`.slice(0, 300)]]]);
    return { ok: true };
  }
  throw new WlError('Aksi tidak dikenal.');
}

/* ================= Integrasi: Modality Worklist (DICOM JSON PS3.18) untuk lib/mdc.js ================= */
const da = d => d.replace(/-/g, '');
const tm = d => `${String(Math.floor(L.wibMinutes(d) / 60)).padStart(2, '0')}${String(L.wibMinutes(d) % 60).padStart(2, '0')}00`;
const pn = n => { const p = String(n || '').trim().split(/\s+/); return `${p[p.length - 1] || ''}^${p.slice(0, -1).join(' ')}`; };
/* Pasien yang sudah HADIR (identitas terverifikasi) pada modalitas ini hari ini — privasi: pasien yang baru terjadwal tidak dikirim ke gateway. */
export async function scheduledWorklist(unitId, stationId) {
  const rows = await q(`SELECT a.id, a.queue_seq, a.scheduled_start, a.priority, a.status, a.mod_type, a.contrast, o.number, p.mrn, p.full_name, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code AS gender,
      m.code AS modality_code, m.room, ur.nama AS requester, s.weight_kg::float AS weight, s.answers, s.flags, s.result AS screening,
      (SELECT string_agg(i.name, '; ' ORDER BY i.seq) FROM cws.service_order_item i WHERE i.id = ANY(a.item_ids)) AS exams,
      (SELECT i.service_code FROM cws.service_order_item i WHERE i.id = ANY(a.item_ids) ORDER BY i.seq LIMIT 1) AS service_code
    FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id JOIN cws.service_order o ON o.id = a.order_id JOIN reg.patient p ON p.patient_id = a.patient_id LEFT JOIN users ur ON ur.id = o.requester_id LEFT JOIN ris.screening s ON s.appointment_id = a.id
    WHERE m.device_unit_id = $1 AND a.status IN ('arrived','in_progress') AND a.queue_date = $2 ORDER BY a.priority = 'stat' DESC, a.priority = 'urgent' DESC, a.scheduled_start LIMIT 500`, [unitId, L.wibDate(new Date())]);
  return rows.map(r => {
    const preg = { no: 1, unsure: 2, yes: 3 }[r.answers?.pregnant] ?? 4; const start = new Date(r.scheduled_start);
    const alerts = (r.flags || []).filter(f => f.level !== 'info').map(f => f.code).join(',').slice(0, 64);
    const ds = {
      '00080050': { vr: 'SH', Value: [r.number] }, '00080090': { vr: 'PN', Value: [{ Alphabetic: pn(r.requester) }] },
      '00100020': { vr: 'LO', Value: [r.mrn || ''] }, '00100010': { vr: 'PN', Value: [{ Alphabetic: pn(r.full_name) }] },
      '00100030': { vr: 'DA', Value: [r.birth_date ? da(r.birth_date) : ''] }, '00100040': { vr: 'CS', Value: [r.gender === 'female' || r.gender === 'P' ? 'F' : r.gender === 'male' || r.gender === 'L' ? 'M' : 'O'] },
      '0020000D': { vr: 'UI', Value: [L.uuidToOid(r.id)] }, '00321060': { vr: 'LO', Value: [String(r.exams || '').slice(0, 64)] }, '00321032': { vr: 'PN', Value: [{ Alphabetic: r.requester || '' }] },
      '00401001': { vr: 'SH', Value: [r.number] }, '00401003': { vr: 'SH', Value: [L.DICOM_PRIORITY[r.priority] || 'ROUTINE'] },
      '00400100': { vr: 'SQ', Value: [{ '00080060': { vr: 'CS', Value: [r.mod_type] }, '00400001': { vr: 'AE', Value: [stationId || ''] }, '00400002': { vr: 'DA', Value: [da(L.wibDate(start))] }, '00400003': { vr: 'TM', Value: [tm(start)] },
        '00400007': { vr: 'LO', Value: [String(r.exams || '').slice(0, 64)] }, '00400009': { vr: 'SH', Value: [`${r.modality_code}-${String(r.queue_seq).padStart(3, '0')}`] }, '00400010': { vr: 'SH', Value: [String(r.modality_code).slice(0, 16)] },
        '00400011': { vr: 'SH', Value: [String(r.room || '').slice(0, 16)] }, '00400020': { vr: 'CS', Value: [L.SPS_STATUS[r.status]] }, '00400400': { vr: 'LT', Value: [r.contrast ? 'Dengan kontras' : 'Tanpa kontras'] } }] },
    };
    if (r.weight) ds['00101030'] = { vr: 'DS', Value: [r.weight] };
    if (r.gender === 'female' || r.gender === 'P') ds['001021C0'] = { vr: 'US', Value: [preg] };
    if (alerts) ds['00102000'] = { vr: 'LO', Value: [alerts] };
    return ds;
  });
}
/* Dipakai ingest studi (mdc.js): citra tiba = pemeriksaan selesai (MPPS COMPLETED) bila jadwal belum ditutup petugas. */
export const completeFromStudyQ = (orderId, modalities) => [`UPDATE ris.appointment SET status = 'completed', started_at = COALESCE(started_at, now()), ended_at = COALESCE(ended_at, now()), updated_at = now(),
    tech_note = COALESCE(tech_note, 'Ditutup otomatis: citra DICOM tiba di PACS.') WHERE order_id = $1 AND status IN ('booked','arrived','in_progress') AND (cardinality($2::text[]) = 0 OR mod_type = ANY($2::text[]))`,
[orderId, (modalities || []).filter(Boolean).map(x => (String(x).toUpperCase() === 'CR' ? 'DX' : String(x).toUpperCase()))]]; // CR (computed radiography) = jenis DX pada jadwal
/* EHR: jadwal per order untuk satu episode (peminta melihat kapan & persiapan pasien) */
export async function forEncounter(encounterId) {
  return q(`SELECT a.id, a.order_id, a.mod_type, a.status, a.scheduled_start, a.queue_seq, a.contrast, m.code AS modality_code, m.name AS modality_name, m.room,
      (SELECT string_agg(i.name, ', ' ORDER BY i.seq) FROM cws.service_order_item i WHERE i.id = ANY(a.item_ids)) AS exams
    FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id WHERE a.encounter_id = $1 AND a.status IN ('booked','arrived','in_progress','completed','noshow') ORDER BY a.scheduled_start`, [encounterId]).catch(() => []);
}
export const cancelForOrderQ = orderId => [`UPDATE ris.appointment SET status = 'cancelled', status_reason = 'Order dibatalkan', updated_at = now() WHERE order_id = $1 AND status IN ('booked','arrived')`, [orderId]];
