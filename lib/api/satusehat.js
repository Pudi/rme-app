/* REST client SATUSEHAT (Kemenkes) — OAuth2 client credentials, FHIR R4, KFA v2, Master Data.
   HANYA untuk sisi server: Client Secret tidak boleh sampai ke browser. Modul ini sengaja tanpa `import 'server-only'`
   agar juga bisa dipakai skrip Node (mis. scripts/*.mjs); jangan mengimpornya dari komponen 'use client'.

   Pemakaian:
     import { satusehat, SatusehatClient } from '@/lib/api';
     const ss = satusehat();                                  // dari env: SATUSEHAT_ENV, SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET, SATUSEHAT_ORG_ID
     const pasien = await ss.fhir.search('Patient', { identifier: 'https://fhir.kemkes.go.id/id/nik|<NIK>' });
     const obat = await ss.kfa.search({ keyword: 'parasetamol', productType: 'farmasi' });
     const prov = await ss.masterdata.get('/provinces');
     // klien terpisah (mis. uji sandbox): new SatusehatClient({ env: 'sandbox', clientId, clientSecret, orgId })

   Galat dilempar sebagai SatusehatError { code, status, issue }:
     NOT_CONFIGURED   kredensial kosong
     AUTH_UNREACHABLE server autentikasi tak terjangkau (layak dicoba ulang)
     AUTH_FAILED      kredensial ditolak / respons token tidak sah
     NETWORK          API tak terjangkau / waktu habis (layak dicoba ulang)
     HTTP_<status>    API menjawab galat (pesan dari OperationOutcome bila ada)
   Pesan galat tidak pernah memuat isi kredensial maupun token. */

export const SATUSEHAT_BASE = {
  sandbox: {
    auth: 'https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1', fhir: 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1',
    kfa: 'https://api-satusehat-stg.dto.kemkes.go.id/kfa-v2', masterdata: 'https://api-satusehat-stg.dto.kemkes.go.id/masterdata/v1',
  },
  production: {
    auth: 'https://api-satusehat.kemkes.go.id/oauth2/v1', fhir: 'https://api-satusehat.kemkes.go.id/fhir-r4/v1',
    kfa: 'https://api-satusehat.kemkes.go.id/kfa-v2', masterdata: 'https://api-satusehat.kemkes.go.id/masterdata/v1',
  },
};

export class SatusehatError extends Error {
  constructor(message, { code, status, issue } = {}) { super(message); this.name = 'SatusehatError'; this.code = code; this.status = status; this.issue = issue; }
}

/* Nilai env dibersihkan dari spasi/baris baru/tanda kutip yang sering ikut tersalin saat ditempel di Vercel */
const clean = v => String(v ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
export const normalizeEnv = v => (['production', 'prod', 'produksi'].includes(clean(v).toLowerCase()) ? 'production' : 'sandbox');

/* Konfigurasi dari env proses (tanpa membuka isi rahasia ke pemanggil kecuali yang diperlukan client) */
export function satusehatEnvConfig(env = process.env) {
  const e = normalizeEnv(env.SATUSEHAT_ENV);
  const clientId = clean(env.SATUSEHAT_CLIENT_ID), clientSecret = clean(env.SATUSEHAT_CLIENT_SECRET), orgId = clean(env.SATUSEHAT_ORG_ID) || null;
  return { env: e, ...SATUSEHAT_BASE[e], clientId, clientSecret, orgId, credentialed: !!(clientId && clientSecret), configured: !!(clientId && clientSecret && orgId) };
}

/* Alasan galat dari OperationOutcome / respons OAuth (dipendekkan, tanpa data sensitif) */
export function outcomeReason(body) {
  if (!body || typeof body !== 'object') return '';
  const i = body.issue?.[0];
  const why = i?.details?.text || i?.diagnostics || body.error_description || body.message || body.error || '';
  return String(why).replace(/\s+/g, ' ').trim().slice(0, 200);
}
const qs = query => {
  if (!query) return '';
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) {
    if (v == null || v === '') continue;
    for (const x of Array.isArray(v) ? v : [v]) p.append(k, String(x));
  }
  const s = p.toString();
  return s ? `?${s}` : '';
};
const parse = async r => { const t = await r.text().catch(() => ''); if (!t) return null; try { return JSON.parse(t); } catch { return t; } };

export class SatusehatClient {
  /** @param {{ env?: 'sandbox'|'production'|string, clientId?: string, clientSecret?: string, orgId?: string, baseUrls?: object, timeoutMs?: number, tokenTimeoutMs?: number, fetch?: Function }} opt */
  constructor(opt = {}) {
    const fromEnv = satusehatEnvConfig();
    this.env = opt.env ? normalizeEnv(opt.env) : fromEnv.env;
    this.urls = { ...SATUSEHAT_BASE[this.env], ...(opt.baseUrls || {}) };
    // rahasia disimpan di properti privat agar tidak ikut ter-log/terserialisasi
    this.#id = clean(opt.clientId !== undefined ? opt.clientId : fromEnv.clientId);
    this.#secret = clean(opt.clientSecret !== undefined ? opt.clientSecret : fromEnv.clientSecret);
    this.orgId = clean(opt.orgId !== undefined ? opt.orgId : fromEnv.orgId) || null;
    this.timeoutMs = opt.timeoutMs ?? 20_000;
    this.tokenTimeoutMs = opt.tokenTimeoutMs ?? 15_000;
    this._fetch = opt.fetch || ((...a) => fetch(...a));
    this.fhir = {
      /** GET /{type}/{id} */
      read: (type, id) => this.get('fhir', `/${type}/${encodeURIComponent(id)}`),
      /** GET /{type}?param=… → Bundle */
      search: (type, params) => this.get('fhir', `/${type}`, params),
      /** POST /{type} */
      create: resource => this.post('fhir', `/${resource.resourceType}`, resource),
      /** PUT /{type}/{id} */
      update: resource => this.put('fhir', `/${resource.resourceType}/${encodeURIComponent(resource.id)}`, resource),
      /** PATCH /{type}/{id} (JSON Patch) */
      patch: (type, id, ops) => this.request('fhir', `/${type}/${encodeURIComponent(id)}`, { method: 'PATCH', body: ops, contentType: 'application/json-patch+json' }),
    };
    this.kfa = {
      /** GET /products/all — daftar produk (productType: 'farmasi' | 'alkes') */
      search: ({ keyword = '', page = 1, size = 20, productType = 'farmasi' } = {}) =>
        this.get('kfa', '/products/all', { page, size: Math.min(100, size), product_type: productType, keyword: keyword || undefined }),
      /** GET /products?identifier=kfa&code=… — satu produk menurut kode KFA */
      byCode: (code, productType = 'farmasi') => this.get('kfa', '/products', { identifier: 'kfa', code: String(code), product_type: productType }),
    };
    this.masterdata = { get: (path, query) => this.get('masterdata', path, query) };
  }
  #id; #secret; #token = null; #pending = null;

  get credentialed() { return !!(this.#id && this.#secret); }
  get configured() { return this.credentialed && !!this.orgId; }
  get label() { return `mode ${this.env === 'production' ? 'produksi' : 'sandbox'}`; }
  clearToken() { this.#token = null; }

  /** Access token OAuth2 (client credentials); di-cache hingga 60 detik sebelum kedaluwarsa, permintaan paralel digabung. */
  async token({ force = false } = {}) {
    if (!force && this.#token && this.#token.exp > Date.now() + 60_000) return this.#token.value;
    this.#pending ||= this.#fetchToken().finally(() => { this.#pending = null; });
    return this.#pending;
  }
  async #fetchToken() {
    if (!this.credentialed) throw new SatusehatError('Kredensial SATUSEHAT belum diset di server (SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET).', { code: 'NOT_CONFIGURED', status: 409 });
    let r;
    try {
      r = await this._fetch(`${this.urls.auth}/accesstoken?grant_type=client_credentials`, {
        method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: this.#id, client_secret: this.#secret }), signal: AbortSignal.timeout(this.tokenTimeoutMs),
      });
    } catch (e) {
      throw new SatusehatError(`Server autentikasi SATUSEHAT (${this.label}) tidak dapat dihubungi: ${e.name === 'TimeoutError' ? 'waktu habis' : 'koneksi gagal'}.`, { code: 'AUTH_UNREACHABLE', status: 502 });
    }
    const body = await parse(r);
    if (!r.ok) {
      const why = outcomeReason(body);
      const hint = r.status === 401 ? ` Pastikan Client ID/Secret milik ${this.label} (SATUSEHAT_ENV=${this.env === 'production' ? 'production' : 'sandbox atau kosong'}), lalu redeploy setelah env diubah.` : '';
      throw new SatusehatError(`Autentikasi SATUSEHAT gagal (${this.label}, HTTP ${r.status})${why ? `: ${why.replace(/[.\s]+$/, '')}.` : '.'}${hint}`, { code: 'AUTH_FAILED', status: r.status, issue: why || undefined });
    }
    if (!body?.access_token) throw new SatusehatError(`Respons token SATUSEHAT (${this.label}) tidak memuat access_token.`, { code: 'AUTH_FAILED', status: 502 });
    this.#token = { value: body.access_token, exp: Date.now() + (Number(body.expires_in) || 3000) * 1000 };
    return this.#token.value;
  }

  /**
   * Permintaan mentah ke salah satu layanan. Mengembalikan { status, ok, body } TANPA melempar untuk status HTTP galat
   * (agar pemanggil dapat membaca OperationOutcome); melempar SatusehatError hanya untuk galat token/jaringan.
   * Token kedaluwarsa (401) → token baru diambil sekali lalu permintaan diulang.
   * @param {'fhir'|'kfa'|'masterdata'|string} service  nama layanan atau URL dasar lengkap
   */
  async raw(service, path, { method = 'GET', query, body, headers = {}, contentType = 'application/json' } = {}) {
    const base = this.urls[service] || service;
    const url = `${base}${path}${qs(query)}`;
    for (let attempt = 0; ; attempt++) {
      const auth = `Bearer ${await this.token()}`;
      let r;
      try {
        r = await this._fetch(url, { method, headers: { accept: 'application/json', ...(body != null ? { 'content-type': contentType } : {}), ...headers, authorization: auth },
          body: body == null ? undefined : typeof body === 'string' ? body : JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs) });
      } catch (e) {
        throw new SatusehatError(`SATUSEHAT tidak dapat dihubungi: ${e.name === 'TimeoutError' ? 'waktu habis' : 'koneksi gagal'}.`, { code: 'NETWORK' });
      }
      if (r.status === 401 && attempt === 0) { this.clearToken(); continue; }
      return { status: r.status, ok: r.ok, body: await parse(r) };
    }
  }
  /** Seperti raw(), tetapi melempar SatusehatError (HTTP_<status>) bila respons bukan 2xx; mengembalikan body. */
  async request(service, path, opt = {}) {
    const r = await this.raw(service, path, opt);
    if (!r.ok) {
      const why = outcomeReason(r.body);
      throw new SatusehatError(`SATUSEHAT menolak permintaan ${opt.method || 'GET'} ${path} (HTTP ${r.status})${why ? `: ${why}` : '.'}`, { code: `HTTP_${r.status}`, status: r.status, issue: why || undefined });
    }
    return r.body;
  }
  get(service, path, query) { return this.request(service, path, { query }); }
  post(service, path, body) { return this.request(service, path, { method: 'POST', body }); }
  put(service, path, body) { return this.request(service, path, { method: 'PUT', body }); }
}

/* Client bawaan dari env proses. Dibuat ulang bila env/kredensial berubah (mis. setelah redeploy di runtime yang sama). */
let shared = null, sharedKey = '';
export function satusehat() {
  const c = satusehatEnvConfig();
  const key = [c.env, c.clientId, c.clientSecret, c.orgId].join('\n'); // hanya di memori, tidak pernah dicatat
  if (!shared || key !== sharedKey) { shared = new SatusehatClient({ env: c.env, clientId: c.clientId, clientSecret: c.clientSecret, orgId: c.orgId || '' }); sharedKey = key; }
  return shared;
}
