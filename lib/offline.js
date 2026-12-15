/* Mode offline RME (sisi perangkat).
   - Cache baca: respons GET yang diizinkan (worklist, detail episode, EHR, katalog, formularium) disimpan di IndexedDB,
     TERENKRIPSI AES-GCM dengan kunci per pengguna yang non-extractable (WebCrypto), kedaluwarsa 24 jam, dihapus saat logout/ganti pengguna.
   - Antrean tulis: input klinis saat offline (TTV, CPPT, diagnosa, resep, order penunjang, status pelayanan, pathway) disimpan di outbox
     terenkripsi lalu dikirim otomatis saat online, berurutan (FIFO), dengan header x-idempotency-key → server tidak mencatat ganda.
   - Konflik/penolakan dari server (validasi, versi data berubah) TIDAK dibuang: ditandai dan ditampilkan untuk ditinjau pengguna. */
const DB = 'rme-offline', VER = 1, TTL = 24 * 3600e3;
const CACHEABLE = [/^\/api\/rme\/(units|worklist)(\?|$)/, /^\/api\/rme\/encounters\/[\w-]+$/, /^\/api\/cws\/encounters\/[\w-]+$/, /^\/api\/cws\/(catalog|drugs|templates|stats|specimens)(\?|$)/];
const QUEUEABLE = [
  [/^\/api\/cws\/encounters\/([\w-]+)\/vitals$/, 'TTV'], [/^\/api\/cws\/encounters\/([\w-]+)\/notes$/, 'CPPT'], [/^\/api\/cws\/encounters\/([\w-]+)\/diagnoses$/, 'Diagnosa'],
  [/^\/api\/cws\/encounters\/([\w-]+)\/procedures$/, 'Tindakan'],
  [/^\/api\/cws\/encounters\/([\w-]+)\/assessments$/, 'Pengkajian'], [/^\/api\/cws\/encounters\/([\w-]+)\/allergies$/, 'Alergi'],
  [/^\/api\/cws\/encounters\/([\w-]+)\/prescriptions$/, 'Resep'], [/^\/api\/cws\/encounters\/([\w-]+)\/orders$/, 'Order penunjang'],
  [/^\/api\/rme\/encounters\/([\w-]+)\/status$/, 'Status pelayanan'], [/^\/api\/cws\/encounter-pathways\/([\w-]+)$/, 'Clinical pathway'],
];
let dbp = null, userId = null, keyp = null, syncing = false;
const isBrowser = typeof window !== 'undefined' && typeof indexedDB !== 'undefined';
const emit = (type, detail) => { try { window.dispatchEvent(new CustomEvent(type, { detail })); } catch { /* abaikan */ } };
const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`);

function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VER);
    r.onupgradeneeded = () => { const d = r.result; for (const s of ['cache', 'outbox', 'keys', 'meta']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function store(name, mode, fn) {
  const d = await db();
  return new Promise((res, rej) => { const t = d.transaction(name, mode); const s = t.objectStore(name); let out; Promise.resolve(fn(s)).then(v => { out = v; }); t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const get = (s, k) => store(s, 'readonly', st => req(st.get(k)));
const put = (s, k, v) => store(s, 'readwrite', st => req(st.put(v, k)));
const del = (s, k) => store(s, 'readwrite', st => req(st.delete(k)));
const all = s => store(s, 'readonly', async st => { const [keys, vals] = await Promise.all([req(st.getAllKeys()), req(st.getAll())]); return keys.map((k, i) => [k, vals[i]]); });
const clear = s => store(s, 'readwrite', st => req(st.clear()));

async function key() {
  if (!userId) throw new Error('offline: user belum diset');
  if (!keyp) keyp = (async () => {
    const k = await get('keys', `u${userId}`);
    if (k) return k;
    const nk = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']); // tidak dapat diekspor
    await put('keys', `u${userId}`, nk); return nk;
  })();
  return keyp;
}
async function seal(obj) { const iv = crypto.getRandomValues(new Uint8Array(12)); const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(), new TextEncoder().encode(JSON.stringify(obj))); return { iv, ct }; }
async function open(box) { const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.iv }, await key(), box.ct); return JSON.parse(new TextDecoder().decode(pt)); }

/* Dipanggil Shell setelah login: ganti pengguna → cache pengguna sebelumnya dihapus (outbox tetap, hanya dikirim oleh pemiliknya) */
export async function initOffline(id) {
  if (!isBrowser || !id) return;
  userId = String(id); keyp = null;
  try {
    const last = await get('meta', 'user');
    if (last && last !== userId) await clear('cache');
    await put('meta', 'user', userId);
    for (const [k, v] of await all('cache')) if (!v || Date.now() - v.at > TTL) await del('cache', k);
  } catch { /* IndexedDB tidak tersedia (mode privat) → mode offline nonaktif */ }
  emit('rme-offline', await status());
  if (navigator.onLine) syncNow();
}
const pathOf = url => { try { const u = new URL(url, location.origin); return u.pathname + u.search; } catch { return url; } };
export const cacheable = url => isBrowser && !!userId && CACHEABLE.some(r => r.test(pathOf(url)));
export const queueable = url => QUEUEABLE.find(([r]) => r.test(pathOf(url).split('?')[0]));
export async function cachePut(url, data) {
  if (!cacheable(url)) return;
  try { await put('cache', `u${userId}|${pathOf(url)}`, { at: Date.now(), box: await seal(data) }); } catch { /* kuota penuh dll. */ }
}
export async function cacheGet(url) {
  if (!userId) return null;
  try {
    const p = pathOf(url);
    let v = await get('cache', `u${userId}|${p}`);
    // pencarian obat offline: pakai daftar formularium yang tersimpan lalu saring di perangkat
    if (!v && p.startsWith('/api/cws/drugs')) {
      const base = await get('cache', `u${userId}|/api/cws/drugs?all=1`);
      if (base && Date.now() - base.at <= TTL) {
        const q = (new URLSearchParams(p.split('?')[1] || '').get('q') || '').toLowerCase();
        return { data: (await open(base.box)).filter(d => !q || `${d.name} ${d.code}`.toLowerCase().includes(q)).slice(0, 30), at: base.at };
      }
    }
    if (!v || Date.now() - v.at > TTL) return null;
    let data = await open(v.box);
    const m = p.match(/^\/api\/cws\/encounters\/([\w-]+)$/);
    if (m && data && typeof data === 'object') data = await overlay(m[1], data);
    return { data, at: v.at };
  } catch { return null; }
}
/* Tampilkan input yang masih antre pada data EHR dari cache (ditandai _pending) */
async function overlay(encId, w) {
  const items = (await outboxItems()).filter(i => i.encounterId === encId && i.state !== 'done');
  const vit = items.filter(i => i.kind === 'TTV').map(i => ({ ...i.body, id: i.id, measured_at: i.body.measured_at || i.createdAt, recorded_by_name: 'Anda (belum terkirim)', status: 'final', _pending: true }));
  const notes = items.filter(i => i.kind === 'CPPT' && !i.body.id).map(i => ({ ...i.body, id: i.id, status: i.body.sign ? 'signed' : 'draft', author_name: 'Anda (belum terkirim)', created_at: i.createdAt, signed_at: i.body.sign ? i.createdAt : null, version: 1, _pending: true }));
  const dx = items.filter(i => i.kind === 'Diagnosa' || i.kind === 'Tindakan').map(i => ({ ...i.body, ...(i.kind === 'Tindakan' ? { code_system: 'ICD-9-CM' } : {}), id: i.id, status: 'active', recorded_by_name: 'Anda (belum terkirim)', created_at: i.createdAt, _pending: true }));
  return { ...w, vitals: [...vit.reverse(), ...(w.vitals || [])], notes: [...notes.reverse(), ...(w.notes || [])], diagnoses: [...(w.diagnoses || []), ...dx], _offline: true };
}

/* ---------- Outbox ---------- */
export async function enqueue(url, method, body, label) {
  const p = pathOf(url); const q = queueable(p);
  const id = uuid();
  if (q?.[1] === 'TTV' && body && !body.measured_at) body = { ...body, measured_at: new Date().toISOString() }; // waktu ukur = waktu di perangkat
  const item = { id, url: p, method, body: body ?? null, kind: q?.[1] || 'Data', label: label || q?.[1] || 'Data', encounterId: q && /encounters\//.test(p) ? p.match(q[0])?.[1] : null,
    createdAt: new Date().toISOString(), user: userId, state: 'pending', attempts: 0, error: null };
  await put('outbox', id, { user: userId, box: await seal(item), state: 'pending', createdAt: item.createdAt });
  emit('rme-queued', { label: item.label });
  emit('rme-offline', await status());
  return item;
}
export async function outboxItems() {
  if (!userId) return [];
  const out = [];
  for (const [, v] of await all('outbox').catch(() => [])) if (v.user === userId) { try { out.push(await open(v.box)); } catch { /* kunci lama */ } }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
async function saveItem(it) { await put('outbox', it.id, { user: it.user, box: await seal(it), state: it.state, createdAt: it.createdAt }); }
export async function discard(id) { await del('outbox', id); emit('rme-offline', await status()); }
export async function retry(id) { const it = (await outboxItems()).find(x => x.id === id); if (it) { it.state = 'pending'; it.error = null; await saveItem(it); } syncNow(); }
export async function status() {
  const items = await outboxItems().catch(() => []);
  return { online: isBrowser ? navigator.onLine : true, pending: items.filter(i => i.state === 'pending').length, problems: items.filter(i => ['conflict', 'failed'].includes(i.state)).length, syncing };
}
/* Kirim antrean berurutan. Gagal jaringan/5xx → coba lagi nanti; 4xx/409 → ditandai untuk ditinjau (tidak diulang otomatis). */
export async function syncNow() {
  if (!isBrowser || syncing || !navigator.onLine || !userId) return;
  syncing = true; emit('rme-offline', await status());
  let sent = 0;
  try {
    for (const it of await outboxItems()) {
      if (it.state !== 'pending') continue;
      let r;
      try {
        r = await fetch(it.url, { method: it.method, headers: { 'Content-Type': 'application/json', 'x-idempotency-key': it.id, 'x-rme-offline': '1', 'x-rme-queued-at': it.createdAt },
          body: it.body ? JSON.stringify(it.body) : undefined });
      } catch { break; } // masih offline
      const data = await r.json().catch(() => ({}));
      if (r.ok) { await del('outbox', it.id); sent++; continue; }
      if (r.status === 401) { it.error = 'Sesi berakhir — login ulang untuk melanjutkan sinkronisasi.'; await saveItem(it); break; }
      if (r.status >= 500 || r.status === 429) { it.attempts++; it.error = data.error || `Server ${r.status}`; await saveItem(it); break; }
      it.state = r.status === 409 ? 'conflict' : 'failed'; it.error = data.error || `Ditolak (${r.status})`; it.response = data; await saveItem(it);
    }
  } finally {
    syncing = false;
    const st = await status(); emit('rme-offline', st);
    if (sent) emit('rme-synced', { sent, ...st });
  }
}
/* Sesi diambil alih perangkat lain: hapus data pasien ter-cache, antrean input tetap disimpan (terkirim saat login lagi) */
export async function clearCache() {
  try { await clear('cache'); } catch { /* abaikan */ }
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_PAGES' }); } catch { /* abaikan */ }
}
/* Logout / ganti pengguna: hapus cache data pasien & halaman ter-cache; antrean belum terkirim dikembalikan agar bisa diperingatkan */
export async function wipeOnLogout({ force = false } = {}) {
  const pending = (await outboxItems().catch(() => [])).filter(i => i.state !== 'done');
  if (pending.length && !force) return { blocked: true, pending: pending.length };
  try { await clear('cache'); if (force) for (const it of pending) await del('outbox', it.id); } catch { /* abaikan */ }
  try { navigator.serviceWorker?.controller?.postMessage({ type: 'CLEAR_PAGES' }); } catch { /* abaikan */ }
  return { blocked: false };
}
if (isBrowser) {
  window.addEventListener('online', () => { status().then(s => emit('rme-offline', s)); syncNow(); });
  window.addEventListener('offline', () => status().then(s => emit('rme-offline', s)));
  setInterval(() => { if (navigator.onLine) syncNow(); }, 60000);
}
