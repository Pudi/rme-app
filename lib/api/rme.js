/* REST client untuk API RME NOTOPURO (/api/...).
   Dapat dipakai di dua lingkungan:
     1) Browser, origin yang sama → sesi cookie login web (tanpa token):
          import { RmeClient } from '@/lib/api/rme';
          const rme = new RmeClient();
          const antrean = await rme.pharmacy.queue({ status: 'ordered' });
     2) Luar aplikasi (skrip Node, integrasi SIMRS, dsb.) → login REST (JWT Bearer):
          const rme = new RmeClient({ baseUrl: 'https://<domain-rme>' });
          await rme.auth.login(process.env.RME_USERNAME, process.env.RME_PASSWORD);   // jangan menulis password di kode
          const pasien = await rme.patients.search('budi');
          await rme.auth.logout();
   Token akses diperbarui otomatis memakai refresh token saat 401 (sekali), lalu permintaan diulang.
   Hak akses = hak akun yang login (RBAC/ABAC server tetap berlaku). Galat → RmeApiError { status, code, field, body }. */

export class RmeApiError extends Error {
  constructor(message, { status, code, field, body } = {}) { super(message); this.name = 'RmeApiError'; this.status = status; this.code = code; this.field = field; this.body = body; }
}

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';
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
const enc = encodeURIComponent;

export class RmeClient {
  /**
   * @param {{ baseUrl?: string, accessToken?: string, refreshToken?: string, fetch?: Function, timeoutMs?: number,
   *           onTokens?: (t: { access_token: string, refresh_token: string, expires_at: string }) => void }} opt
   *   baseUrl   kosong di browser (origin yang sama); wajib di luar browser, mis. 'https://rme.contoh.id'
   *   onTokens  dipanggil setiap token baru diterima (login/refresh) — simpan di tempat aman bila perlu dipakai ulang
   */
  constructor(opt = {}) {
    this.baseUrl = String(opt.baseUrl || '').replace(/\/+$/, '');
    if (!this.baseUrl && !isBrowser) throw new RmeApiError('baseUrl wajib diisi di luar browser.', { code: 'NO_BASE_URL' });
    this.timeoutMs = opt.timeoutMs ?? 30_000;
    this.onTokens = opt.onTokens || null;
    this._fetch = opt.fetch || ((...a) => fetch(...a));
    this.#access = opt.accessToken || null;
    this.#refresh = opt.refreshToken || null;
    this.#build();
  }
  #access; #refresh; #refreshing = null;

  get authenticated() { return !!this.#access; }
  #setTokens(t) {
    this.#access = t.access_token || null; this.#refresh = t.refresh_token || null;
    if (this.onTokens) try { this.onTokens({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: t.expires_at }); } catch { /* abaikan */ }
  }

  /**
   * Permintaan generik. path diawali '/api/...'.
   * @param {{ method?: string, query?: object, body?: any, headers?: object, idempotencyKey?: string, raw?: boolean, auth?: boolean }} o
   *   raw: true → kembalikan Response mentah (mis. unduhan berkas); auth: false → tanpa header Authorization
   */
  async request(path, o = {}) {
    const { method = 'GET', query, body, headers = {}, idempotencyKey, raw = false, auth = true } = o;
    const url = `${this.baseUrl}${path}${qs(query)}`;
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    for (let attempt = 0; ; attempt++) {
      const h = { accept: 'application/json', ...headers };
      if (body != null && !isForm) h['content-type'] ||= 'application/json';
      if (auth && this.#access) h.authorization = `Bearer ${this.#access}`;
      if (idempotencyKey) h['x-idempotency-key'] = idempotencyKey;
      let r;
      try {
        r = await this._fetch(url, { method, headers: h, body: body == null ? undefined : isForm || typeof body === 'string' ? body : JSON.stringify(body),
          credentials: this.baseUrl ? 'omit' : 'same-origin', signal: AbortSignal.timeout(this.timeoutMs) });
      } catch (e) {
        throw new RmeApiError(e.name === 'TimeoutError' ? 'Server RME tidak merespons (waktu habis).' : 'Server RME tidak dapat dihubungi.', { code: 'NETWORK' });
      }
      if (r.status === 401 && auth && attempt === 0 && this.#refresh) {
        try { await this.auth.refresh(); continue; } catch { /* refresh gagal → laporkan 401 asli */ }
      }
      if (raw) { if (!r.ok) throw await this.#error(r); return r; }
      if (!r.ok) throw await this.#error(r);
      if (r.status === 204) return null;
      const ct = r.headers.get('content-type') || '';
      return ct.includes('json') ? r.json() : r.text();
    }
  }
  async #error(r) {
    const body = await r.json().catch(() => null);
    // Format lama { error, code, field } dan format v1 { error: { code, message, field } }
    const e = body?.error && typeof body.error === 'object' ? body.error : body;
    const msg = typeof e?.message === 'string' ? e.message : typeof body?.error === 'string' ? body.error : '';
    return new RmeApiError(msg || `Permintaan gagal (HTTP ${r.status}).`, { status: r.status, code: e?.code, field: e?.field, body });
  }
  get(path, query, o) { return this.request(path, { ...o, query }); }
  post(path, body, o) { return this.request(path, { ...o, method: 'POST', body }); }
  put(path, body, o) { return this.request(path, { ...o, method: 'PUT', body }); }
  patch(path, body, o) { return this.request(path, { ...o, method: 'PATCH', body }); }
  del(path, o) { return this.request(path, { ...o, method: 'DELETE' }); }

  #build() {
    const c = this;
    /* ---- Autentikasi REST (JWT). Di browser, sesi cookie login web sudah cukup. ---- */
    this.auth = {
      /** POST /api/auth/token → { token_type, access_token, expires_in, expires_at, refresh_token, user } */
      async login(username, password) {
        const t = await c.request('/api/auth/token', { method: 'POST', body: { username, password }, auth: false });
        c.#setTokens(t); return t;
      },
      /** POST /api/auth/token/refresh — refresh token dirotasi (yang lama tidak berlaku lagi) */
      async refresh() {
        if (!c.#refresh) throw new RmeApiError('Refresh token tidak tersedia; login ulang.', { status: 401, code: 'NO_REFRESH' });
        c.#refreshing ||= c.request('/api/auth/token/refresh', { method: 'POST', body: { refresh_token: c.#refresh }, auth: false })
          .then(t => { c.#setTokens(t); return t; }).finally(() => { c.#refreshing = null; });
        return c.#refreshing;
      },
      /** POST /api/auth/token/revoke — mencabut sesi token ini (idempoten) */
      async logout() { if (c.#access) await c.request('/api/auth/token/revoke', { method: 'POST' }).catch(() => {}); c.#access = null; c.#refresh = null; },
      /** GET /api/me — profil & hak akses akun yang login */
      me: () => c.get('/api/me'),
    };
    this.notifications = { list: query => c.get('/api/notifications', query) };

    /* ---- Pendaftaran & MPI ---- */
    this.patients = {
      /** GET /api/reg/patients?q=&birth=YYYY-MM-DD */
      search: (q, { birth } = {}) => c.get('/api/reg/patients', { q, birth }),
      get: id => c.get(`/api/reg/patients/${enc(id)}`),
      create: body => c.post('/api/reg/patients', body),
      update: (id, body) => c.put(`/api/reg/patients/${enc(id)}`, body),
    };
    this.registrations = {
      list: query => c.get('/api/reg/registrations', query),
      get: id => c.get(`/api/reg/registrations/${enc(id)}`),
      /** POST /api/reg/register — pendaftaran kunjungan */
      register: (body, o) => c.post('/api/reg/register', body, o),
    };
    this.queue = { list: query => c.get('/api/reg/queue', query), action: (id, body) => c.post(`/api/reg/queue/${enc(id)}`, body) };

    /* ---- Worklist & EHR (Unified Clinical Workspace) ---- */
    this.worklist = {
      list: query => c.get('/api/rme/worklist', query),
      encounter: id => c.get(`/api/rme/encounters/${enc(id)}`),
      units: () => c.get('/api/rme/units'),
      providers: query => c.get('/api/rme/providers', query),
    };
    this.ehr = {
      /** GET /api/cws/encounters/:id — data EHR lengkap satu episode */
      get: id => c.get(`/api/cws/encounters/${enc(id)}`),
      vitals: id => c.get(`/api/cws/encounters/${enc(id)}/vitals`),
      addVitals: (id, body, o) => c.post(`/api/cws/encounters/${enc(id)}/vitals`, body, o),
      addNote: (id, body, o) => c.post(`/api/cws/encounters/${enc(id)}/notes`, body, o),
      addDiagnosis: (id, body, o) => c.post(`/api/cws/encounters/${enc(id)}/diagnoses`, body, o),
      addAllergy: (id, body, o) => c.post(`/api/cws/encounters/${enc(id)}/allergies`, body, o),
      orderService: (id, body, o) => c.post(`/api/cws/encounters/${enc(id)}/orders`, body, o),
      history: id => c.get(`/api/cws/encounters/${enc(id)}/history`),
    };
    this.prescriptions = {
      /** POST /api/cws/encounters/:id/prescriptions { items:[{ drug_id, qty, signa }], cito?, kind?, note?, idempotency_key? } */
      create: (encounterId, body, o) => c.post(`/api/cws/encounters/${enc(encounterId)}/prescriptions`, body, o),
      /** Cek ATC/DDD tanpa menyimpan */
      check: (encounterId, items) => c.post(`/api/cws/encounters/${enc(encounterId)}/prescriptions/check`, { items }),
      /** Batalkan resep (hanya selama belum ditelaah farmasi) */
      cancel: (id, reason) => c.post(`/api/cws/prescriptions/${enc(id)}`, { reason }),
    };
    this.drugs = { search: (q, { all } = {}) => c.get('/api/cws/drugs', { q, all: all ? 1 : undefined }) };

    /* ---- Farmasi: alur TRES (Telaah → Racik → Etiket → Serah) ---- */
    this.pharmacy = {
      /** status: ordered | racik | etiket | serah | verified | dispensed | cancelled; origin (khusus cancelled): farmasi | dokter */
      queue: ({ status = 'ordered', q, origin } = {}) => c.get('/api/cws/farmasi', { status, q, origin }),
      summary: () => c.get('/api/cws/farmasi', { summary: 1 }),
      action: (id, body) => c.post(`/api/cws/farmasi/${enc(id)}`, body),
      /** T — checks: { administratif, farmasetik, klinis }; changes: [{ item_id, drug_id?, qty?, signa?, excluded?, reason }] */
      verify: (id, { checks, note, changes, category } = {}) => c.post(`/api/cws/farmasi/${enc(id)}`, { action: 'verify', checks, note, changes, category }),
      reject: (id, note, category) => c.post(`/api/cws/farmasi/${enc(id)}`, { action: 'reject', note, category }),
      /** R — items: daftar item_id yang sudah disiapkan; checks.double wajib true */
      compound: (id, { items, note } = {}) => c.post(`/api/cws/farmasi/${enc(id)}`, { action: 'compound', items, checks: { double: true }, note }),
      /** E — catat pencetakan etiket (mode: 'browser' | 'qz') */
      label: (id, mode = 'browser') => c.post(`/api/cws/farmasi/${enc(id)}`, { action: 'label', mode }),
      /** S — served: { item_id: jumlah }, recipient, teach_back, ack_pending */
      dispense: (id, body = {}) => c.post(`/api/cws/farmasi/${enc(id)}`, { action: 'dispense', checks: { id: true, pio: true }, ...body }),
      /** Profil obat & farmasi klinik satu episode (IMMS) */
      medProfile: encounterId => c.get(`/api/imms/encounters/${enc(encounterId)}`),
      medAction: (encounterId, body) => c.post(`/api/imms/encounters/${enc(encounterId)}`, body),
    };

    /* ---- Terminologi: KFA (data lokal & pencarian langsung SATUSEHAT lewat server) ---- */
    this.kfa = {
      summary: () => c.get('/api/cts/kfa', { view: 'summary' }),
      list: ({ q, level, page } = {}) => c.get('/api/cts/kfa', { view: 'list', q, level, page }),
      live: ({ q, page } = {}) => c.get('/api/cts/kfa', { view: 'live', q, page }),
      save: item => c.post('/api/cts/kfa', { action: 'save', item }),
      /** Sinkron bertahap; ulangi dengan `next` sampai done = true */
      sync: page => c.post('/api/cts/kfa', { action: 'sync', page }),
      async syncAll(onProgress) {
        let page = 1, last;
        do { last = await c.kfa.sync(page); if (onProgress) onProgress(last); page = last.next; } while (!last.done && page);
        return last;
      },
    };
  }
}
