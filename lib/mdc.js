import 'server-only';
import { createHash, randomBytes } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError, authorizeEncounter, audit } from './worklist';
import { loadUser } from './auth';
import { addVital, deptAction } from './cws';
import { deptOfCategory } from './pm';
import { parse, detect, toVitalBody, toResults, linkStatus, hl7Ack, fingerprint, DOMAINS, PROTOCOLS, TRANSPORTS, VITAL_TARGETS, presetMapping } from './mdc-parse';
import { simulate, simProtocol } from './mdc-sim';
import { scheduledWorklist, completeFromStudyQ } from './ris';

/* Medical Device Connectivity (MDC, v0.90.0)
   Alur: gateway RS (atau simulator) → POST /api/mdc/ingest (token per alat) → parse → tentukan pasien → simpan ke rekam medis.
   Penentuan pasien, urutan prioritas:
     1) Nomor order/sampel (accession) di pesan = nomor order penunjang RME → episode & order pasti
     2) Sesi "pilih alat" yang aktif di EHR pasien (petugas memilih alat di samping pasien)
   Pengaman salah pasien: bila MRN di pesan milik pasien lain, atau nomor order milik pasien lain, pesan TIDAK disimpan
   ke rekam medis tetapi ditahan untuk ditinjau. Data simulasi hanya dari alat yang berstatus "mode simulator". */
export const MENU_MDC = 'master.pharmacy.alkes';
export { DOMAINS, PROTOCOLS, TRANSPORTS, VITAL_TARGETS };
const DOMAIN_CATS = { LAB: ['LAB_PK', 'MIKRO', 'LAB_PA'], EKG: ['EKG', 'ECHO'], RAD: ['RAD'] };
const MAX_RAW = 512 * 1024;
export const CONTEXT_MIN = 60;
const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const sha = t => createHash('sha256').update(String(t)).digest('hex');
const ev = (actor, encounterId, patientId, resource, resourceId, action, detail = null) =>
  [`INSERT INTO cws.event_log (actor_id, encounter_id, patient_id, resource, resource_id, action, detail) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
    [actor, encounterId, patientId, resource, resourceId, action, detail ? JSON.stringify(detail) : null]];
const dlog = (actor, deviceId, unitId, action, detail) => [`INSERT INTO cws.device_log (device_id, unit_id, actor_id, action, detail) VALUES ($1,$2,$3,$4,$5)`,
  [deviceId, unitId, actor, action, detail ? JSON.stringify(detail) : null]];

const CONN_SQL = `SELECT u.id AS unit_id, u.asset_code, u.serial_number, u.location, u.status AS unit_status, u.next_calibration, u.device_id,
    CASE WHEN u.next_calibration IS NULL THEN NULL ELSE (u.next_calibration - (now() AT TIME ZONE 'Asia/Jakarta')::date) END AS cal_days_left,
    d.name, d.code, d.brand, d.model, d.manufacturer, d.category, d.electromedic, un.nama AS unit_name,
    sp.name AS space_name, bl.name AS building_name, fl.name AS floor_name, fl.level AS floor_level,
    c.domain, c.protocol, c.transport, c.station_id, c.host, c.port, c.mode, c.simulator, c.enabled, c.mapping, c.viewer_url, c.session_minutes,
    c.token_hint, c.token_at, (c.token_hash IS NOT NULL) AS has_token, c.last_seen_at, c.last_message_at, c.last_error, c.last_error_at, c.msg_count, c.gateway_info, c.notes,
    (c.unit_id IS NOT NULL) AS configured, c.updated_at AS conn_updated_at
  FROM cws.device_unit u JOIN cws.device d ON d.id = u.device_id LEFT JOIN units un ON un.id = u.unit_id LEFT JOIN mdc.connection c ON c.unit_id = u.id
    LEFT JOIN rwm.space sp ON sp.space_id = u.space_id LEFT JOIN rwm.building bl ON bl.building_id = sp.building_id LEFT JOIN rwm.floor fl ON fl.floor_id = sp.floor_id`;
const withStatus = r => (r ? { ...r, link: r.configured ? linkStatus(r) : 'none' } : r);

/* ================= Master: konektivitas alat ================= */
export async function listConnections({ q: s = '', domain = '', link = '' } = {}) {
  const t = txt(s, 60);
  const rows = await q(`${CONN_SQL.replace('\n  FROM cws.device_unit u', ', m.msg24, m.review, ss.session\n  FROM cws.device_unit u')}
      LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE m.received_at > now() - interval '24 hours')::int AS msg24,
          count(*) FILTER (WHERE m.status IN ('review','error') AND m.received_at > now() - interval '7 days')::int AS review
        FROM mdc.message m WHERE m.unit_id = u.id) m ON true
      LEFT JOIN LATERAL (SELECT json_build_object('id', ss.id, 'patient', p.full_name, 'mrn', p.mrn, 'started_at', ss.started_at, 'expires_at', ss.expires_at) AS session
        FROM mdc.session ss JOIN reg.patient p ON p.patient_id = ss.patient_id WHERE ss.unit_id = u.id AND ss.status = 'active' AND ss.expires_at > now() LIMIT 1) ss ON true
    WHERE d.device_kind = 'ALAT' AND u.status <> 'disposed'
      AND ($1 = '' OR d.name ILIKE $2 OR u.asset_code ILIKE $2 OR c.station_id ILIKE $2 OR u.location ILIKE $2 OR un.nama ILIKE $2 OR sp.name ILIKE $2 OR bl.name ILIKE $2 OR d.brand ILIKE $2)
      AND ($3 = '' OR c.domain = $3)
    ORDER BY (c.unit_id IS NULL), d.name, u.asset_code LIMIT 500`, [t, `%${t}%`, txt(domain, 8)]);
  const list = rows.map(withStatus).filter(r => !link || r.link === link);
  const stats = { total: rows.length, configured: rows.filter(r => r.configured).length };
  for (const k of ['online', 'idle', 'offline', 'never', 'simulator', 'disabled']) stats[k] = rows.filter(r => r.configured && linkStatus(r) === k).length;
  stats.review = rows.reduce((a, r) => a + (r.review || 0), 0); stats.msg24 = rows.reduce((a, r) => a + (r.msg24 || 0), 0);
  return { rows: list, stats, meta: { domains: DOMAINS, protocols: PROTOCOLS, transports: TRANSPORTS, vital_targets: VITAL_TARGETS } };
}
export const getConnection = async unitId => withStatus(await one(`${CONN_SQL} WHERE u.id = $1`, [unitId]));

function cleanMapping(list, domain) {
  return (Array.isArray(list) ? list : []).slice(0, 300).map(m => ({ code: txt(m?.code, 64), target: txt(m?.target, 80), factor: m?.factor === '' || m?.factor == null ? undefined : Number(m.factor), label: txt(m?.label, 80) || undefined }))
    .filter(m => m.code && m.target).map(m => {
      if (m.factor !== undefined && !(Number.isFinite(m.factor) && m.factor > 0)) throw new WlError(`Faktor konversi untuk kode ${m.code} harus angka positif.`);
      if (domain === 'VITAL' && !VITAL_TARGETS[m.target]) throw new WlError(`Target "${m.target}" untuk kode ${m.code} bukan parameter TTV yang dikenal.`);
      if (domain === 'LAB' && !/^svc:[A-Z0-9-]{2,30}$/i.test(m.target)) throw new WlError(`Target untuk kode ${m.code} harus kode layanan penunjang (contoh svc:PK-HB).`);
      return m;
    });
}
export async function saveConnection(user, unitId, b) {
  const u = await one(`SELECT u.id, u.device_id, u.asset_code, d.device_kind FROM cws.device_unit u JOIN cws.device d ON d.id = u.device_id WHERE u.id = $1`, [unitId]);
  if (!u) throw new WlError('Unit alat tidak ditemukan. Tambahkan dulu di tab Inventaris & Kalibrasi.', 404);
  if (u.device_kind !== 'ALAT') throw new WlError('Konektivitas hanya untuk alat (aset), bukan BMHP/implan/reagen.');
  const domain = DOMAINS[b.domain] ? b.domain : null; if (!domain) throw new WlError('Pilih fungsi alat (TTV, Laboratorium, Radiologi, atau EKG).', 400, { field: 'domain' });
  const protocol = PROTOCOLS[b.protocol] ? b.protocol : null; if (!protocol) throw new WlError('Pilih protokol komunikasi.', 400, { field: 'protocol' });
  if (domain === 'RAD' && protocol !== 'DICOM') throw new WlError('Alat radiologi terhubung lewat DICOM (worklist + PACS).', 400, { field: 'protocol' });
  if (domain !== 'RAD' && protocol === 'DICOM') throw new WlError('Protokol DICOM hanya untuk modalitas radiologi.', 400, { field: 'protocol' });
  const transport = TRANSPORTS[b.transport] ? b.transport : 'GATEWAY';
  const station = txt(b.station_id, 64).toUpperCase() || null;
  if (station && !/^[A-Z0-9 _.\-]{2,64}$/.test(station)) throw new WlError('ID stasiun hanya huruf, angka, spasi, titik, garis bawah, dan tanda hubung.', 400, { field: 'station_id' });
  if (protocol === 'DICOM' && station && station.length > 16) throw new WlError('AE Title DICOM maksimal 16 karakter.', 400, { field: 'station_id' });
  const port = b.port === '' || b.port == null ? null : Number(b.port);
  if (port != null && !(Number.isInteger(port) && port > 0 && port < 65536)) throw new WlError('Port harus 1–65535.', 400, { field: 'port' });
  const viewer = txt(b.viewer_url, 400);
  if (viewer && !/^https:\/\//i.test(viewer)) throw new WlError('Tautan viewer PACS harus diawali https://', 400, { field: 'viewer_url' });
  const minutes = Math.max(10, Math.min(1440, Number(b.session_minutes) || 120));
  const mapping = cleanMapping(b.mapping, domain);
  const vals = [unitId, domain, protocol, transport, station, txt(b.host, 160), port, b.mode === 'REVIEW' ? 'REVIEW' : 'AUTO', !!b.simulator, b.enabled !== false,
    JSON.stringify(mapping), viewer, minutes, txt(b.notes, 1000), user.id];
  await tx([[`INSERT INTO mdc.connection (unit_id, domain, protocol, transport, station_id, host, port, mode, simulator, enabled, mapping, viewer_url, session_minutes, notes, updated_by)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
      ON CONFLICT (unit_id) DO UPDATE SET domain=EXCLUDED.domain, protocol=EXCLUDED.protocol, transport=EXCLUDED.transport, station_id=EXCLUDED.station_id, host=EXCLUDED.host, port=EXCLUDED.port,
        mode=EXCLUDED.mode, simulator=EXCLUDED.simulator, enabled=EXCLUDED.enabled, mapping=EXCLUDED.mapping, viewer_url=EXCLUDED.viewer_url, session_minutes=EXCLUDED.session_minutes,
        notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, updated_at=now()`, vals],
  dlog(user.id, u.device_id, unitId, 'MDC_CONFIG', { domain, protocol, transport, station, mode: vals[7], simulator: !!b.simulator, enabled: b.enabled !== false, mapping: mapping.length })])
    .catch(e => { if (String(e.message).includes('uq_mdc_station')) throw new WlError('ID stasiun sudah dipakai alat lain.', 409, { field: 'station_id' }); throw e; });
  return { ok: true };
}
/* Token gateway: ditampilkan SEKALI, server hanya menyimpan hash SHA-256 */
export async function rotateToken(user, unitId) {
  const c = await one(`SELECT c.unit_id, u.device_id FROM mdc.connection c JOIN cws.device_unit u ON u.id = c.unit_id WHERE c.unit_id = $1`, [unitId]);
  if (!c) throw new WlError('Simpan konfigurasi koneksi terlebih dahulu.', 409);
  const token = `mdc_${randomBytes(24).toString('base64url')}`;
  await tx([[`UPDATE mdc.connection SET token_hash = $2, token_hint = $3, token_at = now(), updated_by = $4, updated_at = now() WHERE unit_id = $1`, [unitId, sha(token), `…${token.slice(-6)}`, user.id]],
    dlog(user.id, c.device_id, unitId, 'MDC_TOKEN', { hint: `…${token.slice(-6)}` })]);
  return { token };
}
export async function revokeToken(user, unitId) {
  const c = await one(`SELECT u.device_id FROM mdc.connection c JOIN cws.device_unit u ON u.id = c.unit_id WHERE c.unit_id = $1`, [unitId]);
  if (!c) throw new WlError('Koneksi tidak ditemukan.', 404);
  await tx([[`UPDATE mdc.connection SET token_hash = NULL, token_hint = NULL, token_at = NULL, updated_by = $2, updated_at = now() WHERE unit_id = $1`, [unitId, user.id]], dlog(user.id, c.device_id, unitId, 'MDC_TOKEN_REVOKE', null)]);
  return { ok: true };
}
export async function messages({ unit = '', status = '', encounter = '', limit = 50 } = {}) {
  return q(`SELECT m.id, m.unit_id, m.protocol, m.kind, m.control_id, m.status, m.note, m.target, m.simulated, m.received_at, m.applied_at, m.encounter_id, m.order_id,
      m.parsed->'items' AS items, m.parsed->'study' AS study, m.parsed->>'accession' AS accession, p.full_name AS patient, p.mrn, au.nama AS applied_by_name, u.asset_code, d.name AS device_name
    FROM mdc.message m LEFT JOIN reg.patient p ON p.patient_id = m.patient_id LEFT JOIN users au ON au.id = m.applied_by
    LEFT JOIN cws.device_unit u ON u.id = m.unit_id LEFT JOIN cws.device d ON d.id = u.device_id
    WHERE ($1 = '' OR m.unit_id::text = $1) AND ($2 = '' OR m.status = $2) AND ($3 = '' OR m.encounter_id::text = $3)
    ORDER BY m.received_at DESC LIMIT $4`, [txt(unit, 40), txt(status, 10), txt(encounter, 40), Math.min(200, Number(limit) || 50)]);
}
export async function rawMessage(id) {
  const m = await one(`SELECT id, protocol, raw, parsed, status, note FROM mdc.message WHERE id = $1`, [Number(id) || 0]);
  if (!m) throw new WlError('Pesan tidak ditemukan.', 404);
  return m;
}
/* Uji pemetaan tanpa menyimpan apa pun: tempel contoh pesan dari vendor → lihat parameter yang dikenali */
export async function dryRun(unitId, b) {
  const c = await getConnection(unitId);
  if (!c?.configured) throw new WlError('Simpan konfigurasi koneksi terlebih dahulu.', 409);
  const payload = typeof b.payload === 'string' ? b.payload : JSON.stringify(b.payload || '');
  if (!payload.trim()) throw new WlError('Tempel contoh pesan dari alat.');
  let parsed; try { parsed = parse(b.protocol || detect(payload) || c.protocol, payload); } catch (e) { throw new WlError(`Pesan tidak dapat dibaca: ${e.message}`); }
  const mapping = b.mapping ? cleanMapping(b.mapping, c.domain) : c.mapping;
  if (c.domain === 'VITAL') { const r = toVitalBody(parsed, mapping); return { parsed: brief(parsed), vital: r.body, used: r.used, skipped: r.skipped }; }
  if (c.domain === 'RAD') return { parsed: brief(parsed) };
  const svc = await q(`SELECT code AS service_code, code AS id, name, loinc, result_type, category FROM cws.service WHERE is_active AND category = ANY($1)`, [DOMAIN_CATS[c.domain]]);
  const r = toResults(parsed, mapping, svc, c.domain);
  return { parsed: brief(parsed), results: r.results.map(x => ({ ...x, service: svc.find(s => s.id === x.item_id)?.name })), unmatched: r.unmatched };
}
const brief = p => ({ protocol: p.protocol, kind: p.kind, station: p.station || null, control_id: p.control_id || null, accession: p.accession || null, patient_ids: p.patient?.ids || [],
  observed_at: p.observed_at || null, study: p.study || null, items: (p.items || []).map(i => ({ code: i.code, text: i.text, value: i.value, unit: i.unit, flag: i.flag })) });

/* ================= Ingest (gateway / simulator) ================= */
export async function connectionByToken(token) {
  const t = txt(token, 200);
  if (!/^mdc_[\w-]{20,80}$/.test(t)) return null;
  return one(`${CONN_SQL} WHERE c.token_hash = $1`, [sha(t)]);
}
export async function heartbeat(conn, info = {}) {
  const gi = { agent: txt(info.agent, 80), version: txt(info.version, 30), host: txt(info.host, 80), port_state: txt(info.port_state, 40), at: new Date().toISOString() };
  await q(`UPDATE mdc.connection SET last_seen_at = now(), gateway_info = $2 WHERE unit_id = $1`, [conn.unit_id, JSON.stringify(gi)]);
  return { ok: true, status: 'online', server_time: new Date().toISOString() };
}
async function activeSession(unitId) {
  await q(`UPDATE mdc.session SET status = 'ended', ended_at = now(), end_reason = 'expired' WHERE unit_id = $1 AND status = 'active' AND expires_at <= now()`, [unitId]);
  return one(`SELECT s.*, p.mrn, p.full_name FROM mdc.session s JOIN reg.patient p ON p.patient_id = s.patient_id WHERE s.unit_id = $1 AND s.status = 'active'`, [unitId]);
}
async function orderByAccession(acc) {
  const a = txt(acc, 40).toUpperCase(); if (!a) return null;
  return one(`SELECT o.id, o.number, o.category, o.status, o.encounter_id, o.patient_id, p.mrn FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id
    WHERE upper(o.number) = $1 OR replace(upper(o.number), '-', '') = replace($1, '-', '') ORDER BY o.ordered_at DESC LIMIT 1`, [a]);
}
/* MRN dari pesan yang benar-benar dikenal sebagai pasien RME (ID lokal alat/nomor bed diabaikan) */
async function knownMrns(ids) {
  const list = [...new Set((ids || []).map(x => txt(x, 40)).filter(Boolean))];
  if (!list.length) return [];
  return (await q(`SELECT mrn, patient_id FROM reg.patient WHERE mrn = ANY($1)`, [list]));
}
async function resolveTarget(conn, parsed) {
  const session = await activeSession(conn.unit_id);
  const accOrder = await orderByAccession(parsed.accession);
  const mrns = await knownMrns(parsed.patient?.ids);
  const r = { session, order: null, encounter_id: null, patient_id: null, actor_id: null, review: null };
  if (accOrder && DOMAIN_CATS[conn.domain] && !DOMAIN_CATS[conn.domain].includes(accOrder.category)) r.review = `Nomor order ${accOrder.number} bukan order ${DOMAINS[conn.domain].label}.`;
  if (session) {
    Object.assign(r, { encounter_id: session.encounter_id, patient_id: session.patient_id, actor_id: session.started_by, order: accOrder || (session.order_id ? { id: session.order_id } : null) });
    if (accOrder && accOrder.patient_id !== session.patient_id) r.review = `Nomor order/sampel ${accOrder.number} milik pasien lain (MRN ${accOrder.mrn}), bukan pasien yang dipilih di alat (MRN ${session.mrn}).`;
    else if (mrns.some(m => m.patient_id !== session.patient_id)) r.review = `Identitas pasien di alat (MRN ${mrns.map(m => m.mrn).join(', ')}) tidak sama dengan pasien yang dipilih (MRN ${session.mrn}).`;
  } else if (accOrder) {
    Object.assign(r, { encounter_id: accOrder.encounter_id, patient_id: accOrder.patient_id, order: accOrder });
    if (mrns.some(m => m.patient_id !== accOrder.patient_id)) r.review = `MRN di alat (${mrns.map(m => m.mrn).join(', ')}) berbeda dengan pemilik order ${accOrder.number} (MRN ${accOrder.mrn}).`;
    // petugas yang menerima sampel / pasien di unit penunjang menjadi pelapor hasil sementara
    const by = await one(`SELECT actor_id FROM cws.event_log WHERE resource = 'service_order' AND resource_id = $1 AND action IN ('DEPT_COLLECT','DEPT_ACCEPT') AND actor_id IS NOT NULL ORDER BY occurred_at DESC LIMIT 1`, [accOrder.id]).catch(() => null);
    r.actor_id = by?.actor_id || null;
    // v0.93.0: pasien yang sudah check-in / dimulai lewat jadwal RIS juga dianggap "diterima" (petugasnya menjadi pelapor sementara)
    if (!r.actor_id && accOrder.category === 'RAD') {
      const ra = await one(`SELECT COALESCE(started_by, arrived_by) AS actor_id FROM ris.appointment WHERE order_id = $1 AND status IN ('arrived','in_progress','completed') AND COALESCE(started_by, arrived_by) IS NOT NULL ORDER BY updated_at DESC LIMIT 1`, [accOrder.id]).catch(() => null);
      r.actor_id = ra?.actor_id || null;
    }
    if (!r.actor_id && !r.review) r.review = `Order ${accOrder.number} belum diterima petugas di unit penunjang. Terima sampel/pasien lalu terapkan hasil ini.`;
  } else {
    r.review = conn.domain === 'VITAL' ? 'Alat belum dipilih untuk pasien mana pun. Buka EHR pasien › TTV & EWS › Ambil dari alat.' : 'Nomor order/sampel tidak dikenali dan alat tidak sedang dipilih untuk pasien.';
    if (mrns.length === 1) r.patient_id = mrns[0].patient_id;
  }
  return r;
}
async function applyParsed(conn, parsed, t, actor, { simulated = false, messageId = null } = {}) {
  const tag = `${conn.name} · ${conn.asset_code}${simulated ? ' [SIMULASI]' : ''}`;
  if (conn.domain === 'VITAL') {
    const { body, used, skipped } = toVitalBody(parsed, conn.mapping);
    if (!used.length) throw new WlError(`Tidak ada parameter TTV yang dikenali dari alat${skipped.length ? ` (${skipped.slice(0, 5).join(', ')})` : ''}. Periksa pemetaan kode.`);
    if (!body.measured_at || new Date(body.measured_at) > new Date(Date.now() + 5 * 60000)) body.measured_at = new Date().toISOString();
    // ACVPU & O₂ tambahan tidak diukur monitor: diambil dari input petugas di sesi (maks. 60 menit) agar NEWS2 lengkap
    const cx = t.session?.context || {}; const fresh = cx.at && Date.now() - new Date(cx.at).getTime() <= CONTEXT_MIN * 60000;
    if (fresh && cx.avpu) body.consciousness = cx.avpu;
    if (fresh && typeof cx.o2 === 'boolean') body.o2_supplement = cx.o2;
    body.note = `Dari alat: ${tag}${fresh && (cx.avpu || typeof cx.o2 === 'boolean') ? ` · ACVPU/O₂ diisi ${cx.by || 'petugas'} ${new Date(cx.at).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })}` : ''}`.slice(0, 500);
    body.late_reason = 'Data alat terkirim tertunda (antrean gateway)';
    const r = await addVital(actor, t.encounter_id, body, { device: { id: conn.asset_code, label: conn.name } });
    return { type: 'vital_sign', id: r.id, ews: r.ews ? { instrument: r.ews.instrument, score: r.ews.score, level: r.ews.level, status: r.ews.status } : null, values: used, skipped };
  }
  if (!t.order?.id) {
    // tanpa nomor order: pakai order terbuka satu-satunya di episode untuk domain ini
    const open = await q(`SELECT id FROM cws.service_order WHERE encounter_id = $1 AND category = ANY($2) AND status IN ('ordered','accepted','in_progress') ORDER BY ordered_at DESC LIMIT 2`, [t.encounter_id, DOMAIN_CATS[conn.domain]]);
    if (open.length !== 1) throw new WlError(open.length ? 'Pasien punya lebih dari satu order terbuka. Pilih order saat memilih alat.' : `Pasien belum punya order ${DOMAINS[conn.domain].label} yang terbuka.`, 409);
    t.order = open[0];
  }
  const o = await one(`SELECT o.*, p.mrn FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id WHERE o.id = $1`, [t.order.id]);
  if (!o || o.encounter_id !== t.encounter_id) throw new WlError('Order tidak sesuai dengan episode pasien.', 409);
  // hard stop (juga saat pesan ditinjau manual): hasil alat hanya ke order sesuai fungsinya, mis. EKG tidak boleh masuk order lab
  if (!DOMAIN_CATS[conn.domain]?.includes(o.category)) throw new WlError(`Order ${o.number} bukan order ${DOMAINS[conn.domain].label}; hasil alat tidak disimpan.`, 409);
  if (['completed', 'cancelled'].includes(o.status)) throw new WlError(`Order ${o.number} sudah ${o.status === 'completed' ? 'selesai' : 'dibatalkan'}; hasil alat tidak ditulis ulang. Gunakan koreksi hasil bila perlu.`, 409);
  const items = await q(`SELECT i.id, i.service_code, i.name, i.status, s.loinc, s.result_type, s.category FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code WHERE i.order_id = $1 AND i.status NOT IN ('cancelled','validated') ORDER BY i.seq`, [o.id]);
  if (conn.domain === 'RAD') {
    const st = parsed.study; const it = items.find(i => i.status !== 'cancelled') || null;
    const viewer = conn.viewer_url ? conn.viewer_url.replace('{study_uid}', encodeURIComponent(st.uid)).replace('{accession}', encodeURIComponent(o.number)) : (st.retrieve_url || null);
    const row = await one(`INSERT INTO mdc.imaging_study (study_uid, order_id, item_id, encounter_id, patient_id, unit_id, accession, modality, description, series_count, instance_count, study_at, viewer_url, message_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
      ON CONFLICT (study_uid) DO UPDATE SET series_count = EXCLUDED.series_count, instance_count = EXCLUDED.instance_count, viewer_url = COALESCE(EXCLUDED.viewer_url, mdc.imaging_study.viewer_url), received_at = now()
      RETURNING id`, [st.uid, o.id, it?.id || null, o.encounter_id, o.patient_id, conn.unit_id, o.number, txt(st.modality, 20), txt(st.description, 300), st.series, st.instances, parsed.observed_at, viewer, messageId]);
    await tx([[`UPDATE cws.service_order_item SET status = 'in_progress', collected_at = COALESCE(collected_at, now()), received_at = COALESCE(received_at, now()) WHERE order_id = $1 AND status IN ('pending','collected','received')`, [o.id]],
      [`UPDATE cws.service_order SET status = 'in_progress', accepted_at = COALESCE(accepted_at, now()) WHERE id = $1 AND status IN ('ordered','accepted')`, [o.id]],
      completeFromStudyQ(o.id, (st.modality || '').split('/')), // v0.93.0: citra tiba = pemeriksaan di jadwal RIS selesai (MPPS COMPLETED)
      ev(actor?.id || null, o.encounter_id, o.patient_id, 'service_order', o.id, 'IMAGING_AVAILABLE', { study_uid: st.uid, modality: st.modality, device: conn.asset_code, simulated }),
      [`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
        VALUES ('ImagingStudy','imaging_study',$1,'POST','ImagingStudy',$2,$3) ON CONFLICT (idempotency_key) DO NOTHING`,
      [row.id, `imaging_study:${row.id}`, JSON.stringify({ resourceType: 'ImagingStudy', status: 'available', identifier: [{ system: 'urn:dicom:uid', value: `urn:oid:${st.uid}` }, { type: { text: 'ACSN' }, value: o.number }],
        modality: (st.modality || '').split('/').filter(Boolean).map(code => ({ system: 'http://dicom.nema.org/resources/ontology/DCM', code })), subject: o.patient_id, encounter: o.encounter_id, basedOn: o.id,
        numberOfSeries: st.series, numberOfInstances: st.instances, started: parsed.observed_at })]]]);
    return { type: 'imaging_study', id: row.id, order_id: o.id, number: o.number, modality: st.modality, viewer_url: viewer };
  }
  const { results, unmatched } = toResults(parsed, conn.mapping, items, conn.domain);
  if (!results.length) throw new WlError(`Kode pemeriksaan dari alat tidak cocok dengan item order ${o.number}${unmatched.length ? ` (${unmatched.slice(0, 6).join(', ')})` : ''}. Periksa pemetaan kode.`, 409);
  // data simulasi wajib terlihat pada hasil itu sendiri (termasuk hasil angka), bukan hanya di log pesan
  if (simulated) for (const r of results) r.report_text = r.report_text ? `[SIMULASI] ${r.report_text}` : '[SIMULASI] Data uji dari simulator alat — bukan hasil pemeriksaan pasien. Jangan divalidasi.';
  await deptAction(actor, deptOfCategory(o.category), o.id, { action: 'result', results });
  return { type: 'result', order_id: o.id, number: o.number, count: results.length, unmatched, note: 'Hasil sementara — wajib divalidasi petugas berwenang di worklist penunjang.' };
}
/* Inti pipeline: dipakai gateway (token) dan simulator. Selalu mencatat pesan; tidak pernah melempar ke gateway kecuali payload kosong. */
export async function ingest(conn, { protocol, payload }, { simulated = false } = {}) {
  if (!conn.enabled) throw new WlError('Koneksi alat dinonaktifkan di master.', 403, { code: 'MDC-OFF' });
  const raw = typeof payload === 'string' ? payload : JSON.stringify(payload ?? '');
  if (!raw.trim()) throw new WlError('Payload kosong.');
  if (raw.length > MAX_RAW) throw new WlError('Pesan terlalu besar (maks. 512 KB). Kirim hasil, bukan citra.', 413);
  let parsed = null, perr = null;
  const proto = PROTOCOLS[protocol] ? protocol : detect(payload) || conn.protocol;
  try { parsed = parse(proto, payload); } catch (e) { perr = e.message; }
  await q(`UPDATE mdc.connection SET last_seen_at = now(), last_message_at = now(), msg_count = msg_count + 1 ${perr ? ', last_error = $2, last_error_at = now()' : ''} WHERE unit_id = $1`, perr ? [conn.unit_id, perr.slice(0, 300)] : [conn.unit_id]);
  if (perr) {
    const m = await one(`INSERT INTO mdc.message (unit_id, protocol, raw, status, note, simulated) VALUES ($1,$2,$3,'error',$4,$5) RETURNING id`, [conn.unit_id, proto || 'JSON', raw, perr.slice(0, 500), simulated]);
    return { ok: false, status: 'error', message_id: m.id, note: perr, ack: proto === 'HL7V2' ? hl7Ack(null, 'AE', perr) : null };
  }
  // tanpa id kontrol: sidik isi; bila pesan juga tanpa waktu ukur, deduplikasi hanya dalam jendela 5 menit (kiriman ulang gateway)
  // agar pembacaan sah berikutnya dengan nilai sama tidak terbuang
  const timed = parsed.observed_at || parsed.items.some(i => i.at);
  const ctl = txt(parsed.control_id, 90) || (timed ? fingerprint(parsed) : `${fingerprint(parsed)}-w${Math.floor(Date.now() / 300000)}`);
  const ins = await one(`INSERT INTO mdc.message (unit_id, protocol, kind, control_id, raw, parsed, simulated) VALUES ($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (unit_id, control_id) WHERE control_id IS NOT NULL DO NOTHING RETURNING id`, [conn.unit_id, parsed.protocol, parsed.kind, ctl, raw, JSON.stringify(parsed), simulated]);
  if (!ins) { // kiriman ulang dari gateway (retry): jawab sukses tanpa mencatat ganda
    const prev = await one(`SELECT id, status FROM mdc.message WHERE unit_id = $1 AND control_id = $2`, [conn.unit_id, ctl]);
    return { ok: true, duplicate: true, status: prev?.status, message_id: prev?.id, ack: parsed.protocol === 'HL7V2' ? hl7Ack(parsed, 'AA', 'duplikat') : null };
  }
  try { return await processMessage(conn, ins.id, parsed, { simulated }); }
  catch (e) { // pesan tetap tercatat; gateway menerima AE agar alat/operator tahu
    console.error('[mdc] proses', e);
    await q(`UPDATE mdc.message SET status = 'error', note = 'Galat server saat memproses pesan.' WHERE id = $1`, [ins.id]).catch(() => {});
    return { ok: false, status: 'error', message_id: ins.id, note: 'Galat server saat memproses pesan.', ack: parsed.protocol === 'HL7V2' ? hl7Ack(parsed, 'AE', 'galat server') : null };
  }
}
async function processMessage(conn, messageId, parsed, { simulated = false, forceActor = null, forceEncounter = null } = {}) {
  let t = await resolveTarget(conn, parsed);
  if (forceEncounter) {
    const e = await one(`SELECT encounter_id, patient_id FROM reg.encounter WHERE encounter_id = $1`, [forceEncounter]);
    t = { ...t, encounter_id: e.encounter_id, patient_id: e.patient_id, review: null, order: t.order && t.order.encounter_id && t.order.encounter_id !== e.encounter_id ? null : t.order };
  }
  const upd = (status, note, target = null, actorId = null) => q(`UPDATE mdc.message SET status = $2::text, note = $3, target = $4, session_id = $5, encounter_id = $6, patient_id = $7, order_id = $8,
      applied_at = CASE WHEN $2::text = 'applied' THEN now() ELSE applied_at END, applied_by = CASE WHEN $2::text = 'applied' THEN $9::int ELSE applied_by END WHERE id = $1`,
  [messageId, status, note ? String(note).slice(0, 500) : null, target ? JSON.stringify(target) : null, t.session?.id || null, t.encounter_id, t.patient_id, t.order?.id || null, actorId]);
  const ack = st => (parsed.protocol === 'HL7V2' ? hl7Ack(parsed, st === 'error' ? 'AE' : 'AA', st === 'review' ? 'ditahan untuk ditinjau' : '') : null);
  if (t.review && !forceActor) { await upd('review', t.review); return { ok: true, status: 'review', message_id: messageId, note: t.review, ack: ack('review') }; }
  if (conn.mode === 'REVIEW' && !forceActor) { const n = 'Mode tinjau: menunggu petugas menyimpan ke rekam medis.'; await upd('review', n); return { ok: true, status: 'review', message_id: messageId, note: n, ack: ack('review') }; }
  const actor = forceActor || (t.actor_id ? await loadUser(t.actor_id) : null);
  if (!actor) { const n = 'Petugas pemilih alat tidak ditemukan/aktif.'; await upd('review', n); return { ok: true, status: 'review', message_id: messageId, note: n, ack: ack('review') }; }
  try {
    const target = await applyParsed(conn, parsed, t, actor, { simulated, messageId });
    await upd('applied', null, target, actor.id);
    if (t.encounter_id) await tx([ev(actor.id, t.encounter_id, t.patient_id, 'device_message', null, 'DEVICE_RESULT', { message: messageId, device: conn.asset_code, domain: conn.domain, target: target.type, simulated })]);
    return { ok: true, status: 'applied', message_id: messageId, target, ack: ack('applied') };
  } catch (e) {
    const n = e instanceof WlError ? e.message : 'Gagal menyimpan ke rekam medis (galat server).';
    if (!(e instanceof WlError)) console.error('[mdc] apply', e);
    await upd('review', n);
    await q(`UPDATE mdc.connection SET last_error = $2, last_error_at = now() WHERE unit_id = $1`, [conn.unit_id, n.slice(0, 300)]);
    return { ok: true, status: 'review', message_id: messageId, note: n, ack: ack('review') };
  }
}

/* Modality Worklist (DICOM MWL) dalam format DICOM JSON: gateway/PACS (mis. Orthanc worklist plugin) mengubahnya menjadi
   respons C-FIND ke modalitas. Hanya order pasien yang sedang dipilih pada modalitas ini (sesi aktif); tanpa sesi = daftar kosong. */
export async function modalityWorklist(conn) {
  if (conn.domain !== 'RAD') throw new WlError('Worklist hanya untuk alat radiologi.', 400);
  // v0.93.0: jadwal RIS — pasien yang sudah HADIR (identitas terverifikasi, check-in) pada modalitas ini hari ini
  const scheduled = await scheduledWorklist(conn.unit_id, conn.station_id).catch(e => { console.error('[mdc] worklist RIS', e); return []; });
  // Data pasien hanya untuk pasien yang sedang dipilih pada modalitas ini (sesi aktif): order sesi, atau order RAD terbuka episode sesi
  const s = await activeSession(conn.unit_id);
  if (!s) return scheduled;
  const rows = await q(`SELECT o.id, o.number, o.priority, o.ordered_at, p.mrn, p.full_name, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code AS gender, i.name AS procedure, i.service_code, u.nama AS requester
    FROM cws.service_order o JOIN reg.patient p ON p.patient_id = o.patient_id JOIN LATERAL (SELECT name, service_code FROM cws.service_order_item WHERE order_id = o.id AND status <> 'cancelled' ORDER BY seq LIMIT 1) i ON true
    LEFT JOIN users u ON u.id = o.requester_id
    WHERE o.category = 'RAD' AND o.status IN ('ordered','accepted','in_progress') AND o.encounter_id = $2 AND ($1::uuid IS NULL OR o.id = $1)
    ORDER BY o.priority = 'stat' DESC, o.ordered_at LIMIT 20`, [s.order_id || null, s.encounter_id]);
  const da = d => (d ? new Date(new Date(d).getTime() + 7 * 3600000).toISOString().slice(0, 10).replace(/-/g, '') : '');
  const nm = n => { const p = String(n || '').trim().split(/\s+/); return `${p[p.length - 1] || ''}^${p.slice(0, -1).join(' ')}`; };
  const have = new Set(scheduled.map(d => d['00080050'].Value[0]));
  return [...scheduled, ...rows.filter(r => !have.has(r.number)).map(r => ({
    '00080050': { vr: 'SH', Value: [r.number] }, '00100020': { vr: 'LO', Value: [r.mrn || ''] }, '00100010': { vr: 'PN', Value: [{ Alphabetic: nm(r.full_name) }] },
    '00100030': { vr: 'DA', Value: [r.birth_date ? String(r.birth_date).slice(0, 10).replace(/-/g, '') : ''] }, '00100040': { vr: 'CS', Value: [r.gender === 'female' || r.gender === 'P' ? 'F' : r.gender === 'male' || r.gender === 'L' ? 'M' : 'O'] },
    '00321060': { vr: 'LO', Value: [r.procedure] }, '00401001': { vr: 'SH', Value: [r.service_code] }, '00321032': { vr: 'PN', Value: [{ Alphabetic: r.requester || '' }] },
    '00400100': { vr: 'SQ', Value: [{ '00400001': { vr: 'AE', Value: [conn.station_id || ''] }, '00400002': { vr: 'DA', Value: [da(r.ordered_at)] }, '00400009': { vr: 'SH', Value: [r.number] }, '00400007': { vr: 'LO', Value: [r.procedure] } }] },
  }))];
}

/* ================= RME pasien: pilih alat ================= */
export async function encounterDevices(user, encounterId) {
  const { e } = await authorizeEncounter(user, encounterId);
  const [devices, sessions, orders, recent, studies] = await Promise.all([
    q(`${CONN_SQL} WHERE c.unit_id IS NOT NULL AND c.enabled AND u.status = 'active' ORDER BY c.domain, d.name, u.asset_code LIMIT 300`),
    q(`SELECT s.id, s.unit_id, s.order_id, s.context, s.started_at, s.expires_at, s.encounter_id, s.patient_id, p.full_name, p.mrn, ub.nama AS started_by_name, so.number AS order_number
      FROM mdc.session s JOIN reg.patient p ON p.patient_id = s.patient_id LEFT JOIN users ub ON ub.id = s.started_by LEFT JOIN cws.service_order so ON so.id = s.order_id
      WHERE s.status = 'active' AND s.expires_at > now()`),
    q(`SELECT o.id, o.number, o.category, o.status, o.ordered_at, (SELECT string_agg(i.name, ', ' ORDER BY i.seq) FROM cws.service_order_item i WHERE i.order_id = o.id AND i.status <> 'cancelled') AS items
      FROM cws.service_order o WHERE o.encounter_id = $1 AND o.status IN ('ordered','accepted','in_progress') AND o.category = ANY($2) ORDER BY o.ordered_at DESC`, [encounterId, ['LAB_PK', 'MIKRO', 'LAB_PA', 'EKG', 'ECHO', 'RAD']]),
    messages({ encounter: encounterId, limit: 30 }),
    q(`SELECT s.id, s.study_uid, s.accession, s.modality, s.description, s.series_count, s.instance_count, s.study_at, s.viewer_url, s.received_at FROM mdc.imaging_study s WHERE s.encounter_id = $1 ORDER BY s.received_at DESC LIMIT 20`, [encounterId]),
  ]);
  const bySession = Object.fromEntries(sessions.map(s => [s.unit_id, s]));
  return {
    patient_id: e.patient_id,
    devices: devices.map(withStatus).map(d => {
      const s = bySession[d.unit_id];
      return { unit_id: d.unit_id, asset_code: d.asset_code, name: d.name, brand: d.brand, model: d.model, location: d.location, unit_name: d.unit_name, domain: d.domain, protocol: d.protocol,
        mode: d.mode, simulator: d.simulator, link: d.link, last_seen_at: d.last_seen_at, cal_days_left: d.cal_days_left, station_id: d.station_id,
        session: s ? { id: s.id, mine: s.encounter_id === encounterId, patient: s.encounter_id === encounterId ? s.full_name : null, mrn: s.encounter_id === encounterId ? s.mrn : null,
          other: s.encounter_id !== encounterId, started_by: s.started_by_name, context: s.encounter_id === encounterId ? s.context : null, started_at: s.started_at, expires_at: s.expires_at, order_number: s.order_number } : null };
    }),
    orders: orders.map(o => ({ ...o, domain: o.category === 'RAD' ? 'RAD' : ['EKG', 'ECHO'].includes(o.category) ? 'EKG' : 'LAB' })),
    messages: recent, studies,
  };
}
export async function startSession(user, encounterId, b) {
  const { e } = await authorizeEncounter(user, encounterId);
  if (['cancelled', 'finished'].includes(e.status)) throw new WlError('Episode sudah selesai/dibatalkan.', 409);
  const c = await getConnection(b.unit_id);
  if (!c?.configured || !c.enabled) throw new WlError('Alat belum dikonfigurasi atau dinonaktifkan di Master Alat Kesehatan.', 409);
  if (c.unit_status !== 'active') throw new WlError('Alat sedang dalam pemeliharaan/tidak dipakai.', 409);
  if (c.cal_days_left != null && c.cal_days_left < 0) throw new WlError(`Kalibrasi alat ${c.asset_code} sudah lewat ${-c.cal_days_left} hari. Alat tidak boleh dipakai sampai dikalibrasi ulang.`, 409, { code: 'MDC-CAL' });
  let orderId = null;
  if (b.order_id) {
    const o = await one(`SELECT id, encounter_id, category, status FROM cws.service_order WHERE id = $1`, [b.order_id]);
    if (!o || o.encounter_id !== encounterId) throw new WlError('Order tidak ditemukan pada episode ini.', 404);
    if (!DOMAIN_CATS[c.domain]?.includes(o.category)) throw new WlError('Order tidak sesuai dengan fungsi alat.');
    if (!['ordered', 'accepted', 'in_progress'].includes(o.status)) throw new WlError('Order sudah selesai/dibatalkan.', 409);
    orderId = o.id;
  }
  const cur = await activeSession(c.unit_id);
  if (cur && cur.encounter_id !== encounterId && !b.takeover) throw new WlError(`Alat ini sedang dipakai untuk pasien lain (dipilih ${new Date(cur.started_at).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' })}). Pastikan alat sudah dipindah ke pasien ini, lalu pilih "Pindahkan ke pasien ini".`, 409, { code: 'MDC-BUSY' });
  const qs = [];
  if (cur) qs.push([`UPDATE mdc.session SET status = 'ended', ended_at = now(), ended_by = $2, end_reason = $3 WHERE id = $1`, [cur.id, user.id, cur.encounter_id === encounterId ? 'restart' : 'pindah_pasien']]);
  const r = await one(`SELECT gen_random_uuid() AS id`);
  qs.push([`INSERT INTO mdc.session (id, unit_id, encounter_id, patient_id, order_id, started_by, expires_at) VALUES ($1,$2,$3,$4,$5,$6, now() + make_interval(mins => $7))`,
    [r.id, c.unit_id, encounterId, e.patient_id, orderId, user.id, c.session_minutes || 120]]);
  qs.push(ev(user.id, encounterId, e.patient_id, 'device_session', r.id, 'DEVICE_SELECT', { device: c.asset_code, domain: c.domain, order: orderId, takeover: !!cur && cur.encounter_id !== encounterId }));
  await tx(qs);
  await audit(user.id, 'DEVICE_SELECT', { patientId: e.patient_id, encounterId, resource: 'device_session' });
  return { ok: true, session_id: r.id, minutes: c.session_minutes || 120 };
}
export async function endSession(user, encounterId, sessionId) {
  const { e } = await authorizeEncounter(user, encounterId);
  const s = await one(`SELECT id FROM mdc.session WHERE id = $1 AND encounter_id = $2 AND status = 'active'`, [sessionId, encounterId]);
  if (!s) return { ok: true };
  await tx([[`UPDATE mdc.session SET status = 'ended', ended_at = now(), ended_by = $2, end_reason = 'selesai' WHERE id = $1`, [sessionId, user.id]], ev(user.id, encounterId, e.patient_id, 'device_session', sessionId, 'DEVICE_RELEASE')]);
  return { ok: true };
}
/* ACVPU & O₂ tambahan dari pengamatan petugas untuk sesi alat TTV */
export async function sessionContext(user, encounterId, b) {
  await authorizeEncounter(user, encounterId);
  const s = await one(`SELECT id FROM mdc.session WHERE id = $1 AND encounter_id = $2 AND status = 'active'`, [b.session_id, encounterId]);
  if (!s) throw new WlError('Sesi alat tidak aktif.', 409);
  const avpu = ['A', 'C', 'V', 'P', 'U'].includes(b.avpu) ? b.avpu : null;
  const o2 = b.o2 === true || b.o2 === false ? b.o2 : null;
  const cx = { avpu, o2, at: new Date().toISOString(), by: txt(user.nama, 80) };
  await q(`UPDATE mdc.session SET context = $2 WHERE id = $1`, [s.id, JSON.stringify(cx)]);
  return { ok: true, context: cx };
}
/* Simulator: hanya alat ber-mode simulator; data ditandai [SIMULASI] di rekam medis */
export async function simulateFor(user, encounterId, b) {
  await authorizeEncounter(user, encounterId);
  const s = await one(`SELECT s.*, p.mrn, p.full_name, to_char(p.birth_date, 'YYYY-MM-DD') AS birth_date, p.gender_code AS gender FROM mdc.session s JOIN reg.patient p ON p.patient_id = s.patient_id WHERE s.id = $1 AND s.encounter_id = $2 AND s.status = 'active'`, [b.session_id, encounterId]);
  if (!s) throw new WlError('Pilih alat terlebih dahulu.', 409);
  const c = await one(`${CONN_SQL} WHERE u.id = $1`, [s.unit_id]);
  if (!c.simulator) throw new WlError('Simulasi hanya untuk alat ber-mode simulator. Alat nyata mengirim data sendiri lewat gateway.', 403);
  let order = null;
  if (c.domain !== 'VITAL') {
    const oid = s.order_id || (await one(`SELECT id FROM cws.service_order WHERE encounter_id = $1 AND category = ANY($2) AND status IN ('ordered','accepted','in_progress') ORDER BY ordered_at DESC LIMIT 1`, [encounterId, DOMAIN_CATS[c.domain]]))?.id;
    if (!oid) throw new WlError(`Belum ada order ${DOMAINS[c.domain].label} yang terbuka untuk disimulasikan.`, 409);
    const o = await one(`SELECT id, number FROM cws.service_order WHERE id = $1`, [oid]);
    order = { ...o, items: await q(`SELECT i.service_code, i.name, s.loinc, s.result_type, s.unit, s.ref_low, s.ref_high, s.ref_text FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code WHERE i.order_id = $1 AND i.status NOT IN ('cancelled','validated') ORDER BY i.seq`, [oid]) };
    if (c.domain === 'LAB' && !s.order_id) await q(`UPDATE mdc.session SET order_id = $2 WHERE id = $1`, [s.id, oid]);
  }
  const sex = /^(female|P|F)$/i.test(s.gender || '') ? 'F' : /^(male|L|M)$/i.test(s.gender || '') ? 'M' : 'U';
  const patient = { mrn: s.mrn, name: s.full_name, birth_date: s.birth_date || '', sex };
  const { raw } = simulate(c, { patient, order, abnormal: !!b.abnormal });
  return ingest(c, { protocol: simProtocol(c), payload: raw }, { simulated: true });
}
/* Pesan yang ditahan: petugas memastikan identitas lalu menyimpan ke episode yang sedang dibuka */
export async function applyReviewed(user, encounterId, b) {
  const { e } = await authorizeEncounter(user, encounterId);
  const m = await one(`SELECT * FROM mdc.message WHERE id = $1`, [Number(b.message_id) || 0]);
  if (!m) throw new WlError('Pesan alat tidak ditemukan.', 404);
  if (m.status !== 'review') throw new WlError('Pesan ini sudah diproses.', 409);
  if (m.patient_id && m.patient_id !== e.patient_id && !b.confirm_identity) throw new WlError('Pesan alat ini tercatat untuk pasien lain. Pastikan identitas pasien sebelum menyimpan.', 409, { code: 'MDC-ID' });
  if (!b.confirm_identity) throw new WlError('Centang konfirmasi bahwa identitas pasien di alat sudah dicocokkan (2 identitas).', 400, { code: 'MDC-ID' });
  const c = await one(`${CONN_SQL} WHERE u.id = $1`, [m.unit_id]);
  const r = await processMessage(c, m.id, m.parsed, { simulated: m.simulated, forceActor: user, forceEncounter: encounterId });
  if (r.status !== 'applied') throw new WlError(r.note || 'Gagal menyimpan.', 409);
  return r;
}
/* encounterId diisi bila dipanggil dari EHR: hanya pesan milik episode/pasien yang sedang dibuka yang boleh ditolak.
   Pesan tanpa episode hanya dapat ditolak pengelola master alat (route /api/mdc/messages). */
export async function rejectMessage(user, id, reason, { encounterId = null } = {}) {
  if (!txt(reason)) throw new WlError('Alasan penolakan wajib diisi.');
  const m = await one(`SELECT id, unit_id, encounter_id, patient_id FROM mdc.message WHERE id = $1 AND status IN ('review','error')`, [Number(id) || 0]);
  if (!m) throw new WlError('Pesan tidak ditemukan atau sudah diproses.', 404);
  if (encounterId) {
    const { e } = await authorizeEncounter(user, encounterId);
    if (m.encounter_id !== encounterId && (!m.patient_id || m.patient_id !== e.patient_id)) throw new WlError('Pesan ini bukan milik pasien yang sedang dibuka. Tolak dari Master › Konektivitas Alat.', 403);
  } else if (m.encounter_id) await authorizeEncounter(user, m.encounter_id);
  await q(`UPDATE mdc.message SET status = 'rejected', note = $2, applied_by = $3, applied_at = now() WHERE id = $1`, [m.id, `Ditolak: ${txt(reason, 300)}`, user.id]);
  return { ok: true };
}
export { presetMapping, WlError };
