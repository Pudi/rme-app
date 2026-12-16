import 'server-only';
import { randomUUID } from 'node:crypto';
import { q, one, tx } from './db';
import { WlError } from './worklist';
import { kfaSearch, kfaByCode, ssConfig } from './satusehat';
import { ALKES_CATEGORIES } from '../scripts/alkes-schema.mjs';
import { restQueries } from './alkes-rest';

/* Master Alat Kesehatan: katalog produk (selaras KFA alkes SATUSEHAT + izin edar Kemenkes) dan inventaris unit alat (FHIR Device). */
export const MENU_ALKES = 'master.pharmacy.alkes';
export const KIND = { BHP: 'Bahan Medis Habis Pakai', ALAT: 'Alat (aset/elektromedik)', IMPLAN: 'Implan', REAGEN: 'Reagen / IVD' };
export const REG = { AKL: 'AKL (produksi luar negeri)', AKD: 'AKD (produksi dalam negeri)', PKRT: 'PKRT', LAINNYA: 'Lainnya / belum ada' };
export const UNIT_STATUS = { active: 'Aktif', maintenance: 'Perbaikan/Pemeliharaan', inactive: 'Tidak dipakai', disposed: 'Dihapus (aset)' };
export { ALKES_CATEGORIES };
const KFA_SYSTEM = 'http://sys-ids.kemkes.go.id/kfa';

const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const bool = v => v === true || ['true', '1', 'ya', 'y'].includes(String(v).trim().toLowerCase());
const date = v => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : null);
const log = (actor, deviceId, unitId, action, detail) => [`INSERT INTO cws.device_log (device_id, unit_id, actor_id, action, detail) VALUES ($1,$2,$3,$4,$5)`,
  [deviceId, unitId, actor, action, detail ? JSON.stringify(detail) : null]];
const outbox = (localId, payload) => [`INSERT INTO integ.satusehat_integration_log (resource_type, local_resource_type, local_resource_id, operation, endpoint_code, idempotency_key, request_payload_redacted)
  VALUES ('Device', 'device_unit', $1, 'PUT', 'Device', $2, $3) ON CONFLICT (idempotency_key) DO NOTHING`, [localId, `device_unit:${localId}:${Date.now()}`, JSON.stringify(payload)]];

/* ---------- Katalog ---------- */
export async function listDevices({ q: s = '', kind = '', risk = '', category = '', mapped = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT d.*, (SELECT count(*)::int FROM cws.device_unit u WHERE u.device_id = d.id AND u.status <> 'disposed') AS units, ub.nama AS updated_by_name
    FROM cws.device d LEFT JOIN users ub ON ub.id = d.updated_by
    WHERE ($1 = '' OR d.name ILIKE $2 OR d.code ILIKE $2 OR d.kfa_code ILIKE $2 OR d.nie ILIKE $2 OR d.brand ILIKE $2 OR d.manufacturer ILIKE $2)
      AND ($3 = '' OR d.device_kind = $3) AND ($4 = '' OR d.risk_class = $4) AND ($5 = '' OR d.category = $5)
      AND ($6 = '' OR ($6 = 'yes' AND d.kfa_code IS NOT NULL) OR ($6 = 'no' AND d.kfa_code IS NULL))
    ORDER BY d.is_active DESC, d.name LIMIT 1000`, [t, `%${t}%`, txt(kind, 10), txt(risk, 1), txt(category, 80), txt(mapped, 3)]);
}
function cleanDevice(b, source) {
  const code = txt(b.code, 40).toUpperCase().replace(/\s+/g, '-'), name = txt(b.name, 300);
  if (!code || !name) throw new WlError(`Baris "${code || name || '?'}": kode dan nama alkes wajib diisi.`);
  const kfa = txt(b.kfa_code, 40) || null;
  if (kfa && !/^[0-9A-Za-z.-]{4,40}$/.test(kfa)) throw new WlError(`${code}: format kode KFA tidak valid.`);
  const risk = txt(b.risk_class, 1).toUpperCase() || null;
  if (risk && !'ABCD'.includes(risk)) throw new WlError(`${code}: kelas risiko harus A, B, C, atau D.`);
  const reg = txt(b.registration_type, 10).toUpperCase() || (/AKD/i.test(b.nie || '') ? 'AKD' : /PKRT/i.test(b.nie || '') ? 'PKRT' : /AKL/i.test(b.nie || '') ? 'AKL' : 'LAINNYA');
  if (!REG[reg]) throw new WlError(`${code}: jenis izin edar harus AKL/AKD/PKRT/LAINNYA.`);
  const kind = txt(b.device_kind, 10).toUpperCase() || 'BHP';
  if (!KIND[kind]) throw new WlError(`${code}: jenis alkes harus BHP/ALAT/IMPLAN/REAGEN.`);
  const cal = b.calibration_months === '' || b.calibration_months == null ? null : Math.max(1, Math.min(120, Number(b.calibration_months) || 12));
  return { code, name, kfa_code: kfa, kfa_display: txt(b.kfa_display, 300) || null, nie: txt(b.nie, 60) || null, registration_type: reg, risk_class: risk,
    category: txt(b.category, 80), subcategory: txt(b.subcategory, 120), device_kind: kind, brand: txt(b.brand, 120), model: txt(b.model, 120), manufacturer: txt(b.manufacturer, 160),
    origin_country: txt(b.origin_country, 60), uom: txt(b.uom, 30) || 'pcs', packaging: txt(b.packaging, 80), sterile: bool(b.sterile), single_use: bool(b.single_use),
    electromedic: bool(b.electromedic), latex: bool(b.latex), calibration_months: bool(b.electromedic) ? (cal || 12) : cal,
    source: ['SATUSEHAT', 'RS', 'SIMRS', 'CONTOH'].includes(String(b.source || source).toUpperCase()) ? String(b.source || source).toUpperCase() : 'RS',
    verified: bool(b.verified), is_active: b.is_active === undefined || b.is_active === '' ? true : bool(b.is_active), notes: txt(b.notes, 1000), kfa_raw: b.kfa_raw || null };
}
const COLS = ['code', 'name', 'kfa_code', 'kfa_display', 'nie', 'registration_type', 'risk_class', 'category', 'subcategory', 'device_kind', 'brand', 'model', 'manufacturer',
  'origin_country', 'uom', 'packaging', 'sterile', 'single_use', 'electromedic', 'latex', 'calibration_months', 'source', 'verified', 'is_active', 'notes', 'kfa_raw'];
const TYPES = 'code text, name text, kfa_code text, kfa_display text, nie text, registration_type text, risk_class text, category text, subcategory text, device_kind text, brand text, model text, manufacturer text, origin_country text, uom text, packaging text, sterile boolean, single_use boolean, electromedic boolean, latex boolean, calibration_months int, source text, verified boolean, is_active boolean, notes text, kfa_raw jsonb';
async function upsert(user, rows, source) {
  const clean = rows.map(r => cleanDevice(r, source));
  const dup = c => clean.map(r => r[c]).filter((x, i, a) => x && a.indexOf(x) !== i);
  if (dup('code').length) throw new WlError(`Kode ganda: ${[...new Set(dup('code'))].slice(0, 5).join(', ')}`);
  if (dup('kfa_code').length) throw new WlError(`Kode KFA ganda: ${[...new Set(dup('kfa_code'))].slice(0, 5).join(', ')}`);
  const clash = await q(`SELECT code, kfa_code FROM cws.device WHERE kfa_code = ANY($1) AND NOT (code = ANY($2))`, [clean.map(r => r.kfa_code).filter(Boolean), clean.map(r => r.code)]);
  if (clash.length) throw new WlError(`Kode KFA sudah dipakai item lain: ${clash.map(c => `${c.kfa_code} (${c.code})`).slice(0, 5).join(', ')}`, 409);
  const set = COLS.filter(c => c !== 'code').map(c => `${c} = EXCLUDED.${c}`).join(', ');
  const r = await q(`INSERT INTO cws.device (${COLS.join(', ')}, updated_by, updated_at) SELECT ${COLS.join(', ')}, $2, now() FROM jsonb_to_recordset($1::jsonb) AS x(${TYPES})
    ON CONFLICT (code) DO UPDATE SET ${set}, updated_by = EXCLUDED.updated_by, updated_at = now() RETURNING id, (xmax = 0) AS inserted`, [JSON.stringify(clean), user.id]);
  return { inserted: r.filter(x => x.inserted).length, updated: r.filter(x => !x.inserted).length, ids: r.map(x => x.id) };
}
export async function saveDevice(user, b) {
  if (b.id) {
    const cur = await one(`SELECT code FROM cws.device WHERE id = $1`, [b.id]);
    if (!cur) throw new WlError('Alkes tidak ditemukan.', 404);
    if (cur.code !== txt(b.code, 40).toUpperCase()) throw new WlError('Kode alkes tidak dapat diubah.');
  }
  const r = await upsert(user, [b], b.source || 'RS');
  await tx([log(user.id, r.ids[0], null, b.id ? 'UPDATE' : 'CREATE', { code: b.code, kfa: b.kfa_code || null })]);
  return { ok: true, id: r.ids[0] };
}
export async function importDevices(user, b) {
  const rows = Array.isArray(b.rows) ? b.rows.slice(0, 10000) : [];
  if (!rows.length) throw new WlError('Tidak ada baris untuk diimpor.');
  const r = await upsert(user, rows, b.source || 'RS');
  await tx([log(user.id, null, null, 'IMPORT', { source: b.source || 'RS', inserted: r.inserted, updated: r.updated })]);
  return { inserted: r.inserted, updated: r.updated };
}

/* ---------- KFA SATUSEHAT ---------- */
export async function kfa(term, page = 1) {
  const cfg = ssConfig();
  // 1) rilis KFA yang diimpor di Clinical Terminology (cts_concepts KFA), 2) API KFA SATUSEHAT bila kredensial tersedia
  const local = txt(term, 60).length >= 2 ? await q(`SELECT code AS kfa_code, display AS name, properties FROM cts_concepts WHERE system_code = 'KFA' AND status = 'active'
    AND (code ILIKE $1 OR display ILIKE $2) AND (properties->>'product_type' IS NULL OR properties->>'product_type' ILIKE 'alkes%') ORDER BY length(display) LIMIT 20`,
  [`${txt(term, 60)}%`, `%${txt(term, 60)}%`]) : [];
  let remote = { configured: false, items: [] }, error = null;
  try { remote = await kfaSearch({ keyword: txt(term, 60), page: Number(page) || 1, size: 20, productType: 'alkes' }); } catch (e) { error = e.message; }
  const used = await q(`SELECT kfa_code, code FROM cws.device WHERE kfa_code = ANY($1)`, [[...local.map(x => x.kfa_code), ...remote.items.map(x => x.kfa_code)]]);
  const mark = x => ({ ...x, linked_to: used.find(u => u.kfa_code === x.kfa_code)?.code || null });
  return { env: cfg.env, configured: remote.configured, error, local: local.map(mark), remote: remote.items.map(mark), total: remote.total ?? null };
}
/* Tarik ulang data KFA untuk item yang sudah ter-mapping (nama, NIE, produsen) */
export async function refreshFromKfa(user, id) {
  const d = await one(`SELECT * FROM cws.device WHERE id = $1`, [id]);
  if (!d?.kfa_code) throw new WlError('Item belum memiliki kode KFA.');
  const r = await kfaByCode(d.kfa_code);
  if (!r.configured) throw new WlError('Kredensial SATUSEHAT belum dikonfigurasi di server (SATUSEHAT_CLIENT_ID/SECRET).', 409);
  if (!r.item) throw new WlError('Kode KFA tidak ditemukan di SATUSEHAT.', 404);
  const x = r.item;
  await tx([[`UPDATE cws.device SET kfa_display = $2, nie = COALESCE(NULLIF($3, ''), nie), manufacturer = COALESCE(NULLIF($4, ''), manufacturer), kfa_raw = $5, source = 'SATUSEHAT', updated_by = $6, updated_at = now() WHERE id = $1`,
    [id, x.name, x.nie || '', x.manufacturer || '', JSON.stringify(x.raw), user.id]], log(user.id, id, null, 'KFA_REFRESH', { kfa: d.kfa_code })]);
  return { ok: true, item: x };
}

/* ---------- Inventaris unit alat & kalibrasi (FHIR Device) ---------- */
/* Lokasi terstruktur unit: register ruangan (rwm.space) → gedung › lantai › ruangan, serta unit layanan (units). Teks "location" tetap sebagai detail bebas. */
const LOC_JOIN = `LEFT JOIN units un ON un.id = u.unit_id LEFT JOIN rwm.space sp ON sp.space_id = u.space_id LEFT JOIN rwm.building bl ON bl.building_id = sp.building_id
    LEFT JOIN rwm.floor fl ON fl.floor_id = sp.floor_id LEFT JOIN units su ON su.id = sp.unit_id`;
const LOC_COLS = `un.nama AS unit_name, un.instalasi AS unit_instalasi, sp.code AS space_code, sp.name AS space_name, sp.pj_title AS space_pj, bl.code AS building_code, bl.name AS building_name,
      fl.level AS floor_level, fl.name AS floor_name, su.nama AS space_unit_name`;
const REST_COLS = `CASE WHEN r.unit_id IS NULL THEN NULL ELSE jsonb_build_object('enabled', r.enabled, 'base_url', r.base_url, 'method', r.method, 'path', r.path, 'query', r.query, 'headers', r.headers,
      'body', r.body, 'auth_type', r.auth_type, 'auth_name', r.auth_name, 'auth_in', r.auth_in, 'has_secret', r.auth_secret_enc IS NOT NULL, 'timeout_ms', r.timeout_ms, 'field_map', r.field_map,
      'last_test_at', r.last_test_at, 'last_test_ok', r.last_test_ok, 'last_test_status', r.last_test_status, 'last_test_ms', r.last_test_ms, 'last_test_error', r.last_test_error) END AS rest`;
export async function listUnits({ q: s = '', status = '', due = '' } = {}) {
  const t = txt(s, 60);
  return q(`SELECT u.*, d.name, d.code, d.kfa_code, d.brand, d.model, d.calibration_months, d.electromedic, ${LOC_COLS}, ${REST_COLS},
      CASE WHEN u.next_calibration IS NULL THEN NULL ELSE (u.next_calibration - (now() AT TIME ZONE 'Asia/Jakarta')::date) END AS days_left
    FROM cws.device_unit u JOIN cws.device d ON d.id = u.device_id ${LOC_JOIN} LEFT JOIN cws.device_unit_rest r ON r.unit_id = u.id
    WHERE ($1 = '' OR d.name ILIKE $2 OR u.asset_code ILIKE $2 OR u.serial_number ILIKE $2 OR u.location ILIKE $2 OR un.nama ILIKE $2 OR sp.name ILIKE $2 OR sp.code ILIKE $2 OR bl.name ILIKE $2)
      AND ($3 = '' OR u.status = $3)
      AND ($4 = '' OR ($4 = 'overdue' AND u.next_calibration < (now() AT TIME ZONE 'Asia/Jakarta')::date) OR ($4 = '30' AND u.next_calibration BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date AND (now() AT TIME ZONE 'Asia/Jakarta')::date + 30))
    ORDER BY u.next_calibration NULLS LAST, d.name LIMIT 1000`, [t, `%${t}%`, txt(status, 12), txt(due, 8)]);
}
export async function unitStats() {
  return one(`SELECT count(*) FILTER (WHERE status <> 'disposed')::int AS total, count(*) FILTER (WHERE status = 'maintenance')::int AS maintenance,
    count(*) FILTER (WHERE status IN ('active','maintenance') AND next_calibration < (now() AT TIME ZONE 'Asia/Jakarta')::date)::int AS overdue,
    count(*) FILTER (WHERE status IN ('active','maintenance') AND next_calibration BETWEEN (now() AT TIME ZONE 'Asia/Jakarta')::date AND (now() AT TIME ZONE 'Asia/Jakarta')::date + 30)::int AS due30,
    (SELECT count(*)::int FROM cws.device WHERE is_active) AS products, (SELECT count(*)::int FROM cws.device WHERE is_active AND kfa_code IS NOT NULL) AS mapped
    FROM cws.device_unit`);
}
const FHIR_STATUS = { active: 'active', maintenance: 'inactive', inactive: 'inactive', disposed: 'entered-in-error' };
export async function saveUnit(user, b) {
  const d = await one(`SELECT * FROM cws.device WHERE id = $1`, [b.device_id]);
  if (!d) throw new WlError('Pilih produk alkes dari katalog.');
  if (d.device_kind === 'BHP' || d.device_kind === 'REAGEN') throw new WlError('Inventaris unit hanya untuk alat/implan, bukan BHP/reagen (dikelola sebagai stok).');
  const asset = txt(b.asset_code, 60).toUpperCase(); if (!asset) throw new WlError('Nomor aset/inventaris wajib diisi.');
  const status = UNIT_STATUS[b.status] ? b.status : 'active';
  const last = date(b.last_calibration);
  let next = date(b.next_calibration);
  if (!next && last && d.calibration_months) { const n = new Date(last); n.setMonth(n.getMonth() + d.calibration_months); next = n.toISOString().slice(0, 10); }
  if (d.electromedic && status === 'active' && !last) throw new WlError('Alat elektromedik aktif wajib memiliki tanggal kalibrasi terakhir.');
  const id = b.id || randomUUID();
  const spaceId = txt(b.space_id, 40);
  if (spaceId && !/^[0-9a-f-]{36}$/i.test(spaceId)) throw new WlError('Ruangan tidak valid.', 400, { field: 'space_id' });
  const space = spaceId ? await one(`SELECT s.space_id, s.unit_id, s.name, b.name AS building, f.name AS floor FROM rwm.space s JOIN rwm.building b ON b.building_id = s.building_id JOIN rwm.floor f ON f.floor_id = s.floor_id WHERE s.space_id = $1`, [spaceId]) : null;
  if (spaceId && !space) throw new WlError('Ruangan tidak ditemukan di register ruangan.', 400, { field: 'space_id' });
  const unitId = b.unit_id ? Number(b.unit_id) : space?.unit_id || null; // ruangan terdaftar otomatis membawa unit layanan bila unit belum dipilih
  const where = [space?.building, space?.floor, space?.name, txt(b.location, 160)].filter(Boolean).join(' › ');
  const vals = [id, d.id, asset, txt(b.serial_number, 80) || null, txt(b.udi, 120) || null, txt(b.location, 160), unitId, status,
    date(b.acquired_on), last, next, txt(b.calibration_cert, 80) || null, txt(b.calibration_by, 120) || null, txt(b.notes, 1000), user.id, space?.space_id || null];
  const fhir = { resourceType: 'Device', identifier: [{ system: 'asset', value: asset }], status: FHIR_STATUS[status],
    ...(d.kfa_code ? { type: { coding: [{ system: KFA_SYSTEM, code: d.kfa_code, display: d.kfa_display || d.name }] } } : { type: { text: d.name } }),
    manufacturer: d.manufacturer || undefined, modelNumber: d.model || undefined, serialNumber: vals[3] || undefined, udiCarrier: vals[4] ? [{ carrierHRF: vals[4] }] : undefined,
    deviceName: [{ name: d.name, type: 'user-friendly-name' }], location: where || undefined, unmapped: !d.kfa_code };
  const rest = await restQueries(user, id, d.id, b.rest);
  await tx([[`INSERT INTO cws.device_unit (id, device_id, asset_code, serial_number, udi, location, unit_id, status, acquired_on, last_calibration, next_calibration, calibration_cert, calibration_by, notes, updated_by, space_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)
      ON CONFLICT (id) DO UPDATE SET device_id=EXCLUDED.device_id, asset_code=EXCLUDED.asset_code, serial_number=EXCLUDED.serial_number, udi=EXCLUDED.udi, location=EXCLUDED.location,
        unit_id=EXCLUDED.unit_id, status=EXCLUDED.status, acquired_on=EXCLUDED.acquired_on, last_calibration=EXCLUDED.last_calibration, next_calibration=EXCLUDED.next_calibration,
        calibration_cert=EXCLUDED.calibration_cert, calibration_by=EXCLUDED.calibration_by, notes=EXCLUDED.notes, updated_by=EXCLUDED.updated_by, space_id=EXCLUDED.space_id, updated_at=now()`, vals],
  log(user.id, d.id, id, b.id ? 'UNIT_UPDATE' : 'UNIT_CREATE', { asset, status, next_calibration: next, space: space?.space_id || null }), outbox(id, fhir), ...rest])
    .catch(e => { if (String(e.message).includes('asset_code')) throw new WlError('Nomor aset sudah dipakai.', 409); throw e; });
  return { ok: true, id, next_calibration: next };
}
export async function deviceHistory(id) {
  return q(`SELECT l.*, u.nama AS actor FROM cws.device_log l LEFT JOIN users u ON u.id = l.actor_id WHERE l.device_id = $1 OR l.unit_id = $1 ORDER BY l.at DESC LIMIT 50`, [id]);
}
export const unitOptions = () => q(`SELECT id, kode, nama, instalasi FROM units WHERE is_active ORDER BY instalasi, nama LIMIT 1000`);
/* Register ruangan untuk pilihan lokasi unit alat (gedung › lantai › ruangan + PJ + unit layanan) */
export const spaceOptions = () => q(`SELECT s.space_id, s.code, s.name, s.category, s.pj_title, s.unit_id, b.code AS building_code, b.name AS building_name, f.level AS floor_level, f.name AS floor_name, u.nama AS unit_name
  FROM rwm.space s JOIN rwm.building b ON b.building_id = s.building_id JOIN rwm.floor f ON f.floor_id = s.floor_id LEFT JOIN units u ON u.id = s.unit_id
  WHERE s.is_active ORDER BY b.sort_order, b.code, f.level, s.code LIMIT 3000`);
export { WlError };
