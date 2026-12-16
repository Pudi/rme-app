import 'server-only';
import { q, one } from './db';
import { WlError } from './worklist';
import { encrypt, decrypt } from './pii';
import { cleanRest, hashConfig, RestCfgError } from './alkes-rest-core';
import { callRest, allowPrivate } from './alkes-rest-net';

/* REST client unit alat (v0.100.0)
   Server RME memanggil endpoint REST alat/gateway/vendor dari konfigurasi unit untuk (a) menguji koneksi dan (b) mengambil data unit
   (nomor seri, UDI, kalibrasi) yang dipetakan dari respons JSON ke isian form. Lapisan jaringan & pengamannya: lib/alkes-rest-net.js.
   Di sini: penyimpanan konfigurasi, kredensial dienkripsi AES-256-GCM (PII_ENC_KEY, tidak pernah dikirim balik ke browser), dan pencatatan:
   tiap uji masuk log perangkat (host, status, waktu; tanpa kredensial & tanpa isi respons) dan dibatasi 20 kali / 5 menit per pengguna. */
export { allowPrivate };
const fail = e => { if (e instanceof RestCfgError) throw new WlError(e.message, 400, { field: e.field }); throw e; };
export const cleanConfig = b => { try { return cleanRest(b, { allowPrivate: allowPrivate() }); } catch (e) { return fail(e); } };

/* ---------- Penyimpanan konfigurasi (dipanggil dari lib/alkes.js, satu transaksi dengan simpan unit) ---------- */
const storedRow = unitId => one(`SELECT auth_type, auth_secret_enc, config_hash FROM cws.device_unit_rest WHERE unit_id = $1`, [unitId]);
function sealSecret(secret) {
  try { return encrypt(secret); } catch { throw new WlError('Kunci enkripsi server (PII_ENC_KEY) belum dikonfigurasi, sehingga kredensial tidak dapat disimpan dengan aman.', 409); }
}
/* rest === undefined → tidak diubah; null → hapus; objek → simpan. Mengembalikan daftar query untuk tx(). */
export async function restQueries(user, unitId, deviceId, rest) {
  if (rest === undefined) return [];
  const del = [[`DELETE FROM cws.device_unit_rest WHERE unit_id = $1`, [unitId]], [`INSERT INTO cws.device_log (device_id, unit_id, actor_id, action, detail) VALUES ($1,$2,$3,'REST_DELETE',NULL)`, [deviceId, unitId, user.id]]];
  if (rest === null || (typeof rest === 'object' && rest.remove)) return (await storedRow(unitId)) ? del : [];
  if (typeof rest !== 'object') throw new WlError('Konfigurasi REST tidak valid.');
  const c = cleanConfig(rest);
  const cur = await storedRow(unitId);
  const newSecret = typeof rest.auth_secret === 'string' && rest.auth_secret !== '' ? rest.auth_secret : null;
  if (newSecret && /[\u0000-\u001f\u007f]/.test(newSecret)) throw new WlError('Kredensial tidak boleh berisi karakter kontrol.', 400, { field: 'auth_secret' });
  if (c.auth_type !== 'NONE' && !newSecret && !(cur?.auth_secret_enc && cur.auth_type === c.auth_type)) throw new WlError('Isi kredensial autentikasi (token/kata sandi/API key).', 400, { field: 'auth_secret' });
  // kredensial: NONE → hapus; ada isian baru → enkripsi; selain itu pertahankan yang tersimpan
  const mode = c.auth_type === 'NONE' ? 'clear' : newSecret ? 'set' : 'keep';
  const enc = mode === 'set' ? sealSecret(newSecret) : null;
  const hash = hashConfig(c);
  let host = ''; try { host = new URL(c.base_url).host; } catch { /* sudah divalidasi */ }
  return [[`INSERT INTO cws.device_unit_rest (unit_id, enabled, base_url, method, path, query, headers, body, auth_type, auth_name, auth_in, auth_secret_enc, timeout_ms, field_map, config_hash, updated_by, updated_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, CASE WHEN $12 = 'set' THEN $13 ELSE NULL END, $14,$15,$16,$17, now())
      ON CONFLICT (unit_id) DO UPDATE SET enabled=EXCLUDED.enabled, base_url=EXCLUDED.base_url, method=EXCLUDED.method, path=EXCLUDED.path, query=EXCLUDED.query, headers=EXCLUDED.headers, body=EXCLUDED.body,
        auth_type=EXCLUDED.auth_type, auth_name=EXCLUDED.auth_name, auth_in=EXCLUDED.auth_in,
        auth_secret_enc = CASE WHEN $12 = 'set' THEN EXCLUDED.auth_secret_enc WHEN $12 = 'clear' THEN NULL ELSE cws.device_unit_rest.auth_secret_enc END,
        timeout_ms=EXCLUDED.timeout_ms, field_map=EXCLUDED.field_map, config_hash=EXCLUDED.config_hash, updated_by=EXCLUDED.updated_by, updated_at=now(),
        last_test_at = CASE WHEN cws.device_unit_rest.config_hash = EXCLUDED.config_hash AND $12 <> 'set' THEN cws.device_unit_rest.last_test_at END,
        last_test_ok = CASE WHEN cws.device_unit_rest.config_hash = EXCLUDED.config_hash AND $12 <> 'set' THEN cws.device_unit_rest.last_test_ok END,
        last_test_status = CASE WHEN cws.device_unit_rest.config_hash = EXCLUDED.config_hash AND $12 <> 'set' THEN cws.device_unit_rest.last_test_status END,
        last_test_ms = CASE WHEN cws.device_unit_rest.config_hash = EXCLUDED.config_hash AND $12 <> 'set' THEN cws.device_unit_rest.last_test_ms END,
        last_test_error = CASE WHEN cws.device_unit_rest.config_hash = EXCLUDED.config_hash AND $12 <> 'set' THEN cws.device_unit_rest.last_test_error END`,
  [unitId, c.enabled, c.base_url, c.method, c.path, JSON.stringify(c.query), JSON.stringify(c.headers), c.body, c.auth_type, c.auth_name, c.auth_in, mode, enc, c.timeout_ms, JSON.stringify(c.field_map), hash, user.id]],
  [`INSERT INTO cws.device_log (device_id, unit_id, actor_id, action, detail) VALUES ($1,$2,$3,'REST_CONFIG',$4)`,
    [deviceId, unitId, user.id, JSON.stringify({ host, method: c.method, auth: c.auth_type, enabled: c.enabled, mapped: c.field_map.length })]]];
}

/* ---------- Uji koneksi / ambil data ---------- */
export async function testRest(user, b) {
  const recent = await one(`SELECT count(*)::int AS n FROM cws.device_log WHERE actor_id = $1 AND action = 'REST_TEST' AND at > now() - interval '5 minutes'`, [user.id]);
  if (recent.n >= 20) throw new WlError('Terlalu banyak uji koneksi. Tunggu beberapa menit lalu coba lagi.', 429);
  if (!b.rest || typeof b.rest !== 'object') throw new WlError('Isi konfigurasi REST terlebih dahulu.');
  const c = cleanConfig(b.rest);
  const unit = b.unit_id ? await one(`SELECT id, device_id FROM cws.device_unit WHERE id = $1`, [String(b.unit_id)]).catch(() => null) : null;
  const cur = unit ? await one(`SELECT auth_type, auth_secret_enc, config_hash FROM cws.device_unit_rest WHERE unit_id = $1`, [unit.id]) : null;
  const draftSecret = typeof b.rest.auth_secret === 'string' && b.rest.auth_secret !== '' ? b.rest.auth_secret : null;
  let secret = '';
  if (c.auth_type !== 'NONE') {
    if (draftSecret) secret = draftSecret;
    else if (cur?.auth_secret_enc && cur.auth_type === c.auth_type) { try { secret = decrypt(cur.auth_secret_enc) || ''; } catch { throw new WlError('Kredensial tersimpan tidak dapat dibuka (kunci enkripsi berubah). Isi ulang kredensial.', 409, { field: 'auth_secret' }); } }
    else throw new WlError('Isi kredensial autentikasi (token/kata sandi/API key) sebelum menguji.', 400, { field: 'auth_secret' });
  }
  const r = await callRest(c, secret);
  const host = new URL(c.base_url).host;
  const same = !!cur && cur.config_hash === hashConfig(c) && !draftSecret;
  await q(`INSERT INTO cws.device_log (device_id, unit_id, actor_id, action, detail) VALUES ($1,$2,$3,'REST_TEST',$4)`,
    [unit?.device_id || null, unit?.id || null, user.id, JSON.stringify({ host, method: c.method, status: r.status, ms: r.ms, ok: r.ok, error: r.error })]);
  if (same) await q(`UPDATE cws.device_unit_rest SET last_test_at = now(), last_test_ok = $2, last_test_status = $3, last_test_ms = $4, last_test_error = $5 WHERE unit_id = $1`, [unit.id, r.ok, r.status, r.ms, r.error || (r.ok ? null : `HTTP ${r.status}`)]);
  return { ...r, persisted: same };
}
