import { BlockList, isIP } from 'node:net';
import { createHash } from 'node:crypto';
import { METHODS, AUTH, MAP_TARGETS, LIMITS } from './alkes-rest-const.js';

/* REST client unit alat (v0.100.0) — bagian MURNI (tanpa DB/jaringan): validasi konfigurasi, perakitan URL, penjaga alamat (anti-SSRF),
   pembacaan jalur JSON, dan pemetaan respons → isian unit. Dipakai server (lib/alkes-rest.js) dan uji. */
export { METHODS, AUTH, MAP_TARGETS, LIMITS };
const DATE_TARGETS = new Set(['acquired_on', 'last_calibration', 'next_calibration']);
const TARGET_MAX = { serial_number: 80, udi: 120, location: 160, calibration_cert: 80, calibration_by: 120, notes: 1000 };

export class RestCfgError extends Error { constructor(message, field) { super(message); this.field = field; } }

const txt = (v, n = 300) => String(v ?? '').trim().slice(0, n);
const CTRL = /[\u0000-\u001f\u007f]/;
/* Header yang tidak boleh diatur manual: dikelola klien HTTP, atau berisi kredensial (harus lewat bagian Autentikasi agar tersimpan terenkripsi) */
const HEADER_DENY = /^(host|content-length|transfer-encoding|connection|upgrade|te|trailer|keep-alive|expect|proxy-[a-z-]+|cookie|set-cookie)$/i;
const HEADER_SECRET = /^(authorization|x-api-key|api-key|apikey|x-auth-token|x-access-token|x-token|x-secret|x-signature)$/i;

/* ---------- Penjaga alamat: jaringan privat/lokal ditolak kecuali ALKES_REST_ALLOW_PRIVATE=1 (RME dijalankan on-premise) ---------- */
const BLOCK = new BlockList();
for (const [n, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCK.addSubnet(n, p, 'ipv4');
for (const [n, p] of [['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96], ['100::', 64]]) BLOCK.addSubnet(n, p, 'ipv6');
export function isPrivateAddress(ip) {
  const v = isIP(String(ip || '').replace(/^\[|\]$/g, ''));
  if (!v) return false;
  return BLOCK.check(String(ip).replace(/^\[|\]$/g, ''), v === 4 ? 'ipv4' : 'ipv6');
}
const bareHost = h => String(h || '').replace(/^\[|\]$/g, '').toLowerCase();
export function isLocalName(host) { const h = bareHost(host); return h === 'localhost' || h.endsWith('.localhost') || h.endsWith('.local') || h.endsWith('.internal') || h.endsWith('.lan') || (!h.includes('.') && !isIP(h)); }

const pairs = (list, what, { header = false } = {}) => {
  const out = [];
  for (const r of (Array.isArray(list) ? list : []).slice(0, LIMITS.rows)) {
    const key = txt(r?.key, 64), value = String(r?.value ?? '').slice(0, 500);
    if (!key && !value) continue;
    if (!key) throw new RestCfgError(`${what}: nama kosong.`, header ? 'headers' : 'query');
    if (CTRL.test(value) || CTRL.test(key)) throw new RestCfgError(`${what} "${key}": tidak boleh berisi karakter kontrol.`, header ? 'headers' : 'query');
    if (header) {
      if (!/^[A-Za-z0-9-]+$/.test(key)) throw new RestCfgError(`Nama header "${key}" hanya boleh huruf, angka, dan tanda hubung.`, 'headers');
      if (HEADER_DENY.test(key)) throw new RestCfgError(`Header "${key}" diatur otomatis oleh sistem dan tidak boleh diisi manual.`, 'headers');
      if (HEADER_SECRET.test(key)) throw new RestCfgError(`Header "${key}" berisi kredensial. Isi lewat bagian Autentikasi agar disimpan terenkripsi.`, 'headers');
    } else if (!/^[\w.\-[\]]+$/.test(key)) throw new RestCfgError(`Nama parameter "${key}" tidak valid.`, 'query');
    out.push({ key, value });
  }
  return out;
};
const cleanPath = v => {
  const raw = String(v ?? '').trim();
  const p = raw === '' ? '/' : raw.startsWith('/') ? raw : `/${raw}`;
  if (/[\s#\\]/.test(p) || CTRL.test(p)) throw new RestCfgError('Path tidak boleh berisi spasi, # atau karakter kontrol. Parameter query diisi di bagian Parameter.', 'path');
  if (p.length > 300) throw new RestCfgError('Path terlalu panjang (maks 300 karakter).', 'path');
  return p;
};
export const cleanJsonPath = v => txt(v, 120).replace(/^\$\.?/, '');
const mapRows = list => {
  const seen = new Set(), out = [];
  for (const m of (Array.isArray(list) ? list : []).slice(0, LIMITS.maps)) {
    const target = txt(m?.target, 30), path = cleanJsonPath(m?.path);
    if (!target && !path) continue;
    if (!MAP_TARGETS[target]) throw new RestCfgError('Pilih isian unit untuk setiap pemetaan respons.', 'field_map');
    if (!path || !/^[\w\-.[\]]+$/.test(path)) throw new RestCfgError(`Jalur JSON untuk "${MAP_TARGETS[target]}" tidak valid. Contoh: data.serialNumber atau items[0].serial`, 'field_map');
    if (seen.has(target)) throw new RestCfgError(`Isian "${MAP_TARGETS[target]}" dipetakan dua kali.`, 'field_map');
    seen.add(target); out.push({ target, path });
  }
  return out;
};

/* Validasi & normalisasi konfigurasi. Kredensial (auth_secret) TIDAK ikut: ditangani terpisah agar tidak pernah tersimpan/terkirim balik sebagai teks. */
export function cleanRest(b = {}, { allowPrivate = false } = {}) {
  let url;
  const rawBase = txt(b.base_url, 300);
  if (!rawBase) throw new RestCfgError('Alamat dasar (base URL) wajib diisi, mis. https://gateway.rs/api.', 'base_url');
  try { url = new URL(rawBase); } catch { throw new RestCfgError('Alamat dasar tidak valid. Awali dengan https://', 'base_url'); }
  if (url.protocol !== 'https:' && !(allowPrivate && url.protocol === 'http:')) throw new RestCfgError('Alamat dasar harus memakai https://', 'base_url');
  if (url.username || url.password) throw new RestCfgError('Jangan menaruh pengguna/kata sandi di alamat. Isi di bagian Autentikasi.', 'base_url');
  if (url.search || url.hash) throw new RestCfgError('Alamat dasar tidak boleh memuat ? atau #. Isi parameter di bagian Parameter.', 'base_url');
  if (!allowPrivate && (isLocalName(url.hostname) || isPrivateAddress(bareHost(url.hostname)))) {
    throw new RestCfgError('Alamat tujuan berada di jaringan lokal/privat. Server RME di cloud tidak dapat menjangkaunya: pakai alamat HTTPS publik (gateway RS atau API vendor).', 'base_url');
  }
  const base = `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
  const method = METHODS.includes(String(b.method || 'GET').toUpperCase()) ? String(b.method || 'GET').toUpperCase() : null;
  if (!method) throw new RestCfgError(`Metode harus salah satu dari ${METHODS.join(', ')}.`, 'method');
  let path = cleanPath(b.path), query = pairs(b.query, 'Parameter');
  if (path.includes('?')) { // path "/x?a=1" → pisahkan menjadi path + parameter
    const [p0, qs] = path.split('?', 2); path = p0 || '/';
    for (const [k, v] of new URLSearchParams(qs)) if (!query.some(r => r.key === k)) query.push({ key: k, value: v });
    query = pairs(query, 'Parameter');
  }
  const headers = pairs(b.headers, 'Header', { header: true });
  const hasBody = ['POST', 'PUT', 'PATCH'].includes(method);
  const body = hasBody ? String(b.body ?? '').slice(0, LIMITS.body) : '';
  const authType = AUTH[b.auth_type] ? b.auth_type : 'NONE';
  const authIn = authType === 'APIKEY' && b.auth_in === 'query' ? 'query' : 'header';
  const authName = authType === 'BASIC' || authType === 'APIKEY' ? txt(b.auth_name, 120) : '';
  if (authType === 'BASIC' && (!authName || authName.includes(':'))) throw new RestCfgError('Isi nama pengguna Basic (tanpa tanda titik dua).', 'auth_name');
  if (authType === 'APIKEY' && !/^[\w.\-]{1,64}$/.test(authName)) throw new RestCfgError('Isi nama header/parameter API key, mis. X-API-Key.', 'auth_name');
  if (authType === 'APIKEY' && authIn === 'header' && (HEADER_DENY.test(authName) || !/^[A-Za-z0-9-]+$/.test(authName))) throw new RestCfgError('Nama header API key tidak valid.', 'auth_name');
  const timeout = Math.max(LIMITS.timeoutMin, Math.min(LIMITS.timeoutMax, Number(b.timeout_ms) || LIMITS.timeoutDefault));
  return { enabled: b.enabled !== false, base_url: base, method, path, query, headers, body, auth_type: authType, auth_name: authName, auth_in: authIn, timeout_ms: timeout, field_map: mapRows(b.field_map) };
}

/* Hash konfigurasi (tanpa kredensial & tanpa pemetaan): dipakai agar hasil "uji terakhir" hanya tercatat bila yang diuji sama dengan yang tersimpan */
export function hashConfig(c) {
  const k = { e: c.enabled, b: c.base_url, m: c.method, p: c.path, q: c.query, h: c.headers, bd: c.body, a: [c.auth_type, c.auth_name, c.auth_in], t: c.timeout_ms };
  return createHash('sha256').update(JSON.stringify(k)).digest('hex');
}

/* URL tampilan (tanpa kredensial) dan permintaan siap kirim (dengan kredensial) */
export function displayUrl(c) {
  const u = new URL(`${c.base_url}${c.path}`);
  for (const r of c.query) u.searchParams.append(r.key, r.value);
  return u.toString();
}
export function buildRequest(c, secret = '') {
  const u = new URL(`${c.base_url}${c.path}`);
  for (const r of c.query) u.searchParams.append(r.key, r.value);
  const h = { 'user-agent': 'RME-NOTOPURO-REST/1.0', accept: 'application/json, text/plain;q=0.8, */*;q=0.5', 'accept-encoding': 'identity' };
  for (const r of c.headers) h[r.key.toLowerCase()] = r.value;
  if (c.auth_type === 'BEARER') h.authorization = `Bearer ${secret}`;
  else if (c.auth_type === 'BASIC') h.authorization = `Basic ${Buffer.from(`${c.auth_name}:${secret}`).toString('base64')}`;
  else if (c.auth_type === 'APIKEY') { if (c.auth_in === 'query') u.searchParams.set(c.auth_name, secret); else h[c.auth_name.toLowerCase()] = secret; }
  let body;
  if (c.body && ['POST', 'PUT', 'PATCH'].includes(c.method)) {
    body = Buffer.from(c.body, 'utf8');
    if (!h['content-type']) { let isJson = true; try { JSON.parse(c.body); } catch { isJson = false; } h['content-type'] = isJson ? 'application/json' : 'text/plain; charset=utf-8'; }
    h['content-length'] = String(body.length);
  }
  return { url: u, method: c.method, headers: h, body };
}

/* ---------- Pembacaan respons JSON ---------- */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);
export function getPath(obj, path) {
  const toks = String(path || '').replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean);
  let cur = obj;
  for (const t of toks) {
    if (UNSAFE.has(t) || cur == null || typeof cur !== 'object') return undefined;
    if (Array.isArray(cur)) { if (!/^\d+$/.test(t)) return undefined; cur = cur[Number(t)]; }
    else { if (!Object.hasOwn(cur, t)) return undefined; cur = cur[t]; }
  }
  return cur;
}
/* Daftar jalur daun (nilai tunggal) untuk saran pemetaan; array diwakili elemen pertama */
export function flattenPaths(obj, { max = 60, depth = 5 } = {}) {
  const out = [];
  const walk = (v, p, d) => {
    if (out.length >= max) return;
    if (v === null || typeof v !== 'object') { if (p) out.push({ path: p, preview: String(v).slice(0, 48) }); return; }
    if (d >= depth) return;
    if (Array.isArray(v)) { if (v.length) walk(v[0], `${p}[0]`, d + 1); return; }
    for (const [k, x] of Object.entries(v)) { if (!/^[\w-]+$/.test(k) || UNSAFE.has(k)) continue; walk(x, p ? `${p}.${k}` : k, d + 1); }
  };
  walk(obj, '', 0);
  return out;
}
const toIsoDate = v => {
  const s = String(v).trim();
  let m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|[T\s])/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/); if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return null;
};
/* Terapkan pemetaan → [{target, label, path, found, value, note}] ; nilai tidak ditimpa ke form oleh server, hanya diusulkan */
export function applyFieldMap(json, map) {
  return (map || []).map(({ target, path }) => {
    const base = { target, label: MAP_TARGETS[target], path };
    const raw = getPath(json, path);
    if (raw === undefined || raw === null || raw === '') return { ...base, found: false, value: null, note: 'Jalur tidak ada di respons.' };
    if (typeof raw === 'object') return { ...base, found: false, value: null, note: 'Jalur menunjuk ke objek/daftar, bukan nilai tunggal.' };
    if (DATE_TARGETS.has(target)) {
      const d = toIsoDate(raw);
      return d && !Number.isNaN(Date.parse(d)) ? { ...base, found: true, value: d } : { ...base, found: false, value: null, note: `Format tanggal "${String(raw).slice(0, 20)}" tidak dikenali (gunakan YYYY-MM-DD).` };
    }
    return { ...base, found: true, value: String(raw).trim().slice(0, TARGET_MAX[target] || 300) };
  });
}
/* Samarkan kredensial yang tak sengaja dipantulkan oleh server tujuan */
export function redact(text, secrets) {
  let t = String(text ?? '');
  for (const s of secrets) if (s && String(s).length >= 4) t = t.split(String(s)).join('••••');
  return t;
}
export const RESPONSE_HEADERS = ['content-type', 'content-length', 'date', 'server', 'cache-control', 'etag', 'last-modified', 'x-request-id', 'location', 'retry-after', 'www-authenticate'];
