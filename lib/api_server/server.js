import 'server-only';
import { NextRequest, NextResponse } from 'next/server';
import { matchRoute, ROUTES } from './routes';
import { openApiSpec, API_VERSION, BASE_PATH } from './openapi';
import { APP_VERSION } from '../build';

/* REST API server v1 — gateway di atas handler route aplikasi.
   Alur: CORS/preflight → cocokkan rute → teruskan ke handler asli (auth, hak akses, validasi, audit tetap di sana)
         → bungkus respons JSON dalam amplop seragam { data, meta } / { error: { code, message, field?, details? }, meta }.
   Konfigurasi (env, opsional):
     API_CORS_ORIGINS   daftar origin yang boleh memanggil lintas domain, pisah koma (bawaan: tidak ada → hanya origin sendiri).
                        Lintas origin hanya dengan token Bearer (cookie tidak pernah diizinkan lintas origin).
     API_MAX_BODY_KB    batas ukuran body (bawaan 2048 KB). */

const MAX_BODY = (Number(process.env.API_MAX_BODY_KB) || 2048) * 1024;
const corsOrigins = () => String(process.env.API_CORS_ORIGINS || '').split(',').map(s => s.trim().replace(/\/+$/, '')).filter(Boolean);
const ALLOW_HEADERS = 'authorization, content-type, x-request-id, x-idempotency-key, x-rme-background';
const METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';

function requestId(req) {
  const given = req.headers.get('x-request-id') || '';
  return /^[\w.-]{8,80}$/.test(given) ? given : crypto.randomUUID();
}
function corsHeaders(req) {
  const origin = req.headers.get('origin');
  if (!origin) return {};
  const list = corsOrigins();
  if (!list.includes(origin) && !list.includes('*')) return {};
  return { 'access-control-allow-origin': origin, vary: 'Origin', 'access-control-expose-headers': 'x-request-id, x-api-version, www-authenticate' };
}
function baseHeaders(req, rid) {
  return { 'x-request-id': rid, 'x-api-version': API_VERSION, 'cache-control': 'no-store', ...corsHeaders(req) };
}
const meta = rid => ({ api_version: API_VERSION, request_id: rid });

/** Respons galat dalam format v1 */
export function apiError(req, rid, status, code, message, extra = {}) {
  const { field, ...details } = extra;
  return NextResponse.json({ error: { code, message, ...(field ? { field } : {}), ...(Object.keys(details).length ? { details } : {}) }, meta: meta(rid) },
    { status, headers: baseHeaders(req, rid) });
}

/* Ubah respons handler asli ke amplop v1. Non-JSON (CSV, berkas) diteruskan apa adanya + header v1. */
async function wrap(req, rid, res) {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(baseHeaders(req, rid))) headers.set(k, v);
  const ct = res.headers.get('content-type') || '';
  if (!ct.includes('application/json')) return new Response(res.body, { status: res.status, headers });
  const body = await res.json().catch(() => null);
  headers.delete('content-length');
  headers.set('content-type', 'application/json');
  if (res.status >= 400) {
    const { error, code, field, ...rest } = body && typeof body === 'object' ? body : {};
    const fallback = { 400: 'BAD_REQUEST', 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 404: 'NOT_FOUND', 405: 'METHOD_NOT_ALLOWED', 409: 'CONFLICT', 413: 'PAYLOAD_TOO_LARGE', 423: 'LOCKED', 429: 'TOO_MANY_REQUESTS' }[res.status] || (res.status >= 500 ? 'SERVER_ERROR' : 'ERROR');
    const out = { error: { code: code || fallback, message: typeof error === 'string' ? error : 'Permintaan gagal.', ...(field ? { field } : {}), ...(Object.keys(rest).length ? { details: rest } : {}) }, meta: meta(rid) };
    return new Response(JSON.stringify(out), { status: res.status, headers });
  }
  return new Response(JSON.stringify({ data: body, meta: meta(rid) }), { status: res.status, headers });
}

/* Indeks API (publik) */
function index(req, rid) {
  const groups = {};
  for (const r of ROUTES) (groups[r.tag] ||= []).push(`${r.method} ${BASE_PATH}${r.path}`);
  return NextResponse.json({ data: { name: 'RME NOTOPURO REST API', api_version: API_VERSION, app_version: APP_VERSION, openapi: `${BASE_PATH}/openapi.json`, auth: `POST ${BASE_PATH}/auth/token`, endpoints: groups }, meta: meta(rid) },
    { headers: baseHeaders(req, rid) });
}

/** Tangani satu permintaan /api/v1/... (dipanggil dari app/api/v1/[[...path]]/route.js) */
export async function handle(req) {
  const rid = requestId(req);
  const url = new URL(req.url);
  const path = url.pathname.slice(BASE_PATH.length).replace(/\/+$/, '') || '/';

  // Preflight CORS
  if (req.method === 'OPTIONS') {
    const h = corsHeaders(req);
    if (!h['access-control-allow-origin']) return new Response(null, { status: 204, headers: { 'x-request-id': rid, allow: METHODS } });
    return new Response(null, { status: 204, headers: { ...h, 'x-request-id': rid, 'access-control-allow-methods': METHODS, 'access-control-allow-headers': ALLOW_HEADERS, 'access-control-max-age': '600' } });
  }
  // Lintas origin dengan cookie sesi tidak diizinkan (cegah CSRF): wajib Bearer
  const origin = req.headers.get('origin');
  if (origin && origin !== url.origin && req.method !== 'GET' && req.method !== 'HEAD' && !/^Bearer\s/i.test(req.headers.get('authorization') || '')) {
    return apiError(req, rid, 403, 'CORS_BEARER_REQUIRED', 'Permintaan lintas origin wajib memakai token Bearer.');
  }

  if (path === '/' && (req.method === 'GET' || req.method === 'HEAD')) return index(req, rid);
  if (path === '/openapi.json' && (req.method === 'GET' || req.method === 'HEAD')) {
    return NextResponse.json(openApiSpec({ version: APP_VERSION, serverUrl: `${url.origin}${BASE_PATH}` }), { headers: baseHeaders(req, rid) });
  }

  const m = matchRoute(req.method, path);
  if (!m) return apiError(req, rid, 404, 'ROUTE_NOT_FOUND', `Endpoint ${req.method} ${BASE_PATH}${path} tidak ada. Lihat ${BASE_PATH}/openapi.json.`);
  if (!m.route) {
    const res = apiError(req, rid, 405, 'METHOD_NOT_ALLOWED', `Metode ${req.method} tidak didukung untuk ${BASE_PATH}${path}.`, { allowed: m.allowed });
    res.headers.set('allow', m.allowed.join(', '));
    return res;
  }
  const { route, params } = m;
  if (route.auth === 'token' && !/^Bearer\s/i.test(req.headers.get('authorization') || '')) {
    return apiError(req, rid, 401, 'AUTH-014', 'Endpoint ini memerlukan token Bearer.');
  }

  // Body: batasi ukuran, teruskan apa adanya
  let payload;
  if (!['GET', 'HEAD'].includes(req.method)) {
    const len = Number(req.headers.get('content-length') || 0);
    if (len > MAX_BODY) return apiError(req, rid, 413, 'PAYLOAD_TOO_LARGE', `Body melebihi ${Math.round(MAX_BODY / 1024)} KB.`);
    payload = await req.arrayBuffer();
    if (payload.byteLength > MAX_BODY) return apiError(req, rid, 413, 'PAYLOAD_TOO_LARGE', `Body melebihi ${Math.round(MAX_BODY / 1024)} KB.`);
  }

  // Bangun permintaan untuk handler asli: jalur tujuan + query asli (+ query tetap)
  const target = new URL(route.to.replace(/\{(\w+)\}/g, (_, k) => encodeURIComponent(params[k])), url.origin);
  url.searchParams.forEach((v, k) => target.searchParams.append(k, v));
  for (const [k, v] of Object.entries(route.fixed || {})) target.searchParams.set(k, v);
  const headers = new Headers(req.headers);
  headers.set('x-request-id', rid);
  const inner = new NextRequest(target, { method: req.method === 'HEAD' ? 'GET' : req.method, headers, body: payload && payload.byteLength ? payload : undefined });

  try {
    const mod = await route.target();
    const fn = mod[route.method];
    if (typeof fn !== 'function') return apiError(req, rid, 501, 'NOT_IMPLEMENTED', 'Endpoint belum tersedia.');
    const res = await fn(inner, { params: Promise.resolve(params) });
    return await wrap(req, rid, res);
  } catch (e) {
    console.error('[api v1]', rid, e);
    return apiError(req, rid, 500, 'SERVER_ERROR', 'Terjadi kesalahan server.');
  }
}

/** Handler HTTP siap ekspor untuk file route Next.js */
export function createApiServer() {
  const h = req => handle(req);
  return { GET: h, HEAD: h, POST: h, PUT: h, PATCH: h, DELETE: h, OPTIONS: h };
}
