import 'server-only';
import { q, one, tx } from './db';
import { encrypt, token, decrypt } from './pii';
import { SYS } from './registration';

/* Worker outbox SATUSEHAT (Blueprint 7.3): idempotent, retry exponential backoff, dead-letter, log tersanitasi.
   Konfigurasi lewat env (tidak pernah di repo):
     SATUSEHAT_ENV=sandbox|production, SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET, SATUSEHAT_ORG_ID
   Cakupan saat ini:
     - Patient search by NIK → simpan Nomor IHS dari MPI (IHS tidak pernah dibuat lokal).
     - Encounter create → menunggu pemetaan Lokasi SATUSEHAT poli & Nomor IHS praktisi (status failed: MAPPING_REQUIRED).
   Endpoint wajib diverifikasi ulang terhadap playbook terbaru sebelum produksi. */
const BASE = {
  sandbox: { auth: 'https://api-satusehat-stg.dto.kemkes.go.id/oauth2/v1', fhir: 'https://api-satusehat-stg.dto.kemkes.go.id/fhir-r4/v1', kfa: 'https://api-satusehat-stg.dto.kemkes.go.id/kfa-v2', masterdata: 'https://api-satusehat-stg.dto.kemkes.go.id/masterdata/v1' },
  production: { auth: 'https://api-satusehat.kemkes.go.id/oauth2/v1', fhir: 'https://api-satusehat.kemkes.go.id/fhir-r4/v1', kfa: 'https://api-satusehat.kemkes.go.id/kfa-v2', masterdata: 'https://api-satusehat.kemkes.go.id/masterdata/v1' },
};
/* Nilai env dibersihkan dari spasi/baris baru/tanda kutip yang sering ikut tersalin saat ditempel di Vercel */
const envv = k => String(process.env[k] ?? '').trim().replace(/^(['"])(.*)\1$/, '$2').trim();
const CRED = () => ({ id: envv('SATUSEHAT_CLIENT_ID'), secret: envv('SATUSEHAT_CLIENT_SECRET') });
export function ssConfig() {
  const env = ['production', 'prod', 'produksi'].includes(envv('SATUSEHAT_ENV').toLowerCase()) ? 'production' : 'sandbox';
  const c = CRED();
  const ok = !!(c.id && c.secret && envv('SATUSEHAT_ORG_ID'));
  return { configured: ok, env, ...BASE[env], orgId: envv('SATUSEHAT_ORG_ID') || null };
}

const MAX_ATTEMPTS = 6;
const backoff = n => new Date(Date.now() + Math.min(60, 2 ** n) * 60_000).toISOString(); // 2,4,8,16,32,60 menit

let cachedToken = null;
async function accessToken(cfg) {
  if (cachedToken && cachedToken.env === cfg.env && cachedToken.exp > Date.now() + 60_000) return cachedToken.value;
  const c = CRED();
  if (!c.id || !c.secret) throw Object.assign(new Error('Kredensial SATUSEHAT belum diset di server (SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET).'), { status: 409, code: 'NOT_CONFIGURED' });
  const where = `mode ${cfg.env === 'production' ? 'produksi' : 'sandbox'}`;
  let r;
  try {
    r = await fetch(`${cfg.auth}/accesstoken?grant_type=client_credentials`, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: c.id, client_secret: c.secret }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    throw Object.assign(new Error(`Server autentikasi SATUSEHAT (${where}) tidak dapat dihubungi: ${e.name === 'TimeoutError' ? 'waktu habis' : 'koneksi gagal'}.`), { status: 502, code: 'AUTH_UNREACHABLE' });
  }
  if (!r.ok) {
    // Alasan dari server (OperationOutcome) tanpa menampilkan isi kredensial
    const raw = await r.text().catch(() => '');
    let why = '';
    try { const j = JSON.parse(raw); why = j?.issue?.[0]?.details?.text || j?.issue?.[0]?.diagnostics || j?.error_description || j?.message || ''; } catch { why = ''; }
    why = String(why).replace(/\s+/g, ' ').slice(0, 200);
    const hint = r.status === 401 ? ` Pastikan Client ID/Secret milik ${where} (SATUSEHAT_ENV=${cfg.env === 'production' ? 'production' : 'sandbox atau kosong'}), lalu redeploy setelah env diubah.` : '';
    throw Object.assign(new Error(`Autentikasi SATUSEHAT gagal (${where}, HTTP ${r.status})${why ? `: ${why.replace(/[.\s]+$/, '')}.` : '.'}${hint}`), { status: r.status, code: 'AUTH_FAILED' });
  }
  const j = await r.json();
  if (!j.access_token) throw Object.assign(new Error(`Respons token SATUSEHAT (${where}) tidak memuat access_token.`), { status: 502, code: 'AUTH_FAILED' });
  cachedToken = { env: cfg.env, value: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3000) * 1000 };
  return cachedToken.value;
}

async function fhirGet(cfg, path) {
  const r = await fetch(`${cfg.fhir}${path}`, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(20_000) });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}

const transient = s => !s || s === 408 || s === 429 || s >= 500;

async function finish(job, patch) {
  await q(`UPDATE integ.satusehat_integration_log SET status = $2, response_status = $3, response_payload_redacted = $4, external_resource_id = COALESCE($5, external_resource_id),
      last_error_code = $6, last_error_message = $7, next_retry_at = $8, processed_at = now() WHERE integration_id = $1`,
  [job.integration_id, patch.status, patch.httpStatus ?? null, patch.response ? JSON.stringify(patch.response) : null, patch.externalId ?? null,
    patch.code ?? null, patch.message ? String(patch.message).slice(0, 500) : null, patch.nextRetry ?? null]);
}
function failOrRetry(job, e) {
  const status = e.status;
  if (transient(status) && job.attempt_count < MAX_ATTEMPTS) return { status: 'retry', httpStatus: status, code: e.code || (status ? `HTTP_${status}` : 'NETWORK'), message: e.message, nextRetry: backoff(job.attempt_count) };
  if (transient(status)) return { status: 'dead_letter', httpStatus: status, code: e.code || 'MAX_RETRY', message: `Gagal setelah ${job.attempt_count} percobaan: ${e.message}` };
  return { status: 'failed', httpStatus: status, code: e.code || `HTTP_${status}`, message: e.message };
}

async function patientSearch(cfg, job) {
  const ihs = await one(`SELECT display_masked FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'IHS' AND is_active`, [job.local_resource_id]);
  if (ihs) return { status: 'succeeded', externalId: ihs.display_masked, response: { note: 'IHS sudah tersimpan' } };
  const row = await one(`SELECT encode(identifier_value_encrypted, 'hex') AS v FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'NIK' AND is_active ORDER BY created_at DESC LIMIT 1`, [job.local_resource_id]);
  if (!row?.v) return { status: 'failed', code: 'NO_NIK', message: 'Pasien tidak memiliki NIK aktif.' };
  const nik = decrypt(row.v);
  const r = await fhirGet(cfg, `/Patient?identifier=${encodeURIComponent(`${SYS.NIK}|${nik}`)}`);
  if (r.status !== 200) throw Object.assign(new Error(r.body?.issue?.[0]?.diagnostics?.slice?.(0, 200) || `HTTP ${r.status}`), { status: r.status });
  const entries = r.body?.entry || [];
  if (!entries.length) return { status: 'failed', httpStatus: 200, code: 'NOT_FOUND_IN_MPI', response: { total: 0 },
    message: 'NIK belum ditemukan di MPI SATUSEHAT. Pembuatan Patient baru memerlukan data sesuai playbook MPI (belum diaktifkan).' };
  if (entries.length > 1) return { status: 'failed', httpStatus: 200, code: 'MULTIPLE_MATCH', response: { total: entries.length }, message: 'MPI mengembalikan lebih dari satu pasien; perlu verifikasi manual.' };
  const ihsNumber = entries[0].resource?.id;
  if (!ihsNumber) return { status: 'failed', httpStatus: 200, code: 'NO_ID', message: 'Respons MPI tanpa ID pasien.' };
  await tx([[`INSERT INTO reg.patient_identifier (patient_id, identifier_system, identifier_type, identifier_value_encrypted, identifier_value_token, display_masked, verification_status, source_system, issuer)
    VALUES ($1,$2,'IHS',decode($3,'hex'),$4,$5,'verified','SATUSEHAT','SATUSEHAT') ON CONFLICT DO NOTHING`, [job.local_resource_id, SYS.IHS, encrypt(ihsNumber), token('IHS', ihsNumber), ihsNumber]]]);
  return { status: 'succeeded', httpStatus: 200, externalId: ihsNumber, response: { total: 1, id: ihsNumber } };
}

async function encounterCreate(cfg, job) {
  const e = await one(`SELECT e.*, c.satusehat_location_id FROM reg.encounter e LEFT JOIN reg.clinic c ON c.code = e.service_type_code WHERE e.encounter_id = $1`, [job.local_resource_id]);
  if (!e) return { status: 'failed', code: 'NOT_FOUND', message: 'Encounter lokal tidak ditemukan.' };
  const ihs = await one(`SELECT 1 FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'IHS' AND is_active`, [e.patient_id]);
  if (!ihs) {
    const pj = await one(`SELECT status FROM integ.satusehat_integration_log WHERE local_resource_type = 'patient' AND local_resource_id = $1 ORDER BY created_at DESC LIMIT 1`, [e.patient_id]);
    if (!pj || ['failed', 'dead_letter'].includes(pj.status)) return { status: 'failed', code: 'PATIENT_IHS_MISSING', message: 'Pasien belum memiliki Nomor IHS. Selesaikan pencarian/pendaftaran Patient di MPI terlebih dahulu.' };
    throw Object.assign(new Error('Menunggu Nomor IHS pasien dari MPI.'), { code: 'WAIT_PATIENT' });
  }
  if (!e.practitioner_ihs_number) { // Nomor IHS DPJP dari Master Tenaga Kesehatan (v0.20)
    const dp = await one(`SELECT p.ihs_number FROM wl.provider_assignment a JOIN mdi.practitioner p ON p.user_id = a.user_id
      WHERE a.encounter_id = $1 AND a.assignment_role = 'PRIMARY_DPJP' AND a.valid_to IS NULL AND p.ihs_status = 'found' LIMIT 1`, [e.encounter_id]).catch(() => null);
    if (dp?.ihs_number) e.practitioner_ihs_number = dp.ihs_number;
  }
  if (!e.satusehat_location_id || !e.practitioner_ihs_number) {
    return { status: 'failed', code: 'MAPPING_REQUIRED', message: 'Encounter belum dikirim: ID Lokasi SATUSEHAT poli dan Nomor IHS praktisi belum dipetakan (fase integrasi Encounter).' };
  }
  return { status: 'failed', code: 'NOT_ENABLED', message: 'Pengiriman Encounter mengikuti playbook layanan dan belum diaktifkan.' };
}

/* Proses antrean outbox. Klaim job dengan FOR UPDATE SKIP LOCKED agar aman bila ada beberapa worker. */
export async function processOutbox(limit = 10) {
  const cfg = ssConfig();
  if (!cfg.configured) return { configured: false, processed: 0 };
  const jobs = await q(`UPDATE integ.satusehat_integration_log SET status = 'processing', attempt_count = attempt_count + 1
    WHERE integration_id IN (SELECT integration_id FROM integ.satusehat_integration_log
      WHERE status IN ('queued','retry') AND (next_retry_at IS NULL OR next_retry_at <= now()) ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED)
    RETURNING *`, [limit]);
  const out = [];
  for (const job of jobs) {
    let res;
    try {
      res = job.resource_type === 'Patient' ? await patientSearch(cfg, job)
        : job.resource_type === 'Encounter' ? await encounterCreate(cfg, job)
          : { status: 'failed', code: 'UNSUPPORTED', message: 'Jenis resource belum didukung.' };
    } catch (e) {
      res = e.code === 'WAIT_PATIENT'
        ? (job.attempt_count >= MAX_ATTEMPTS ? { status: 'dead_letter', code: 'WAIT_PATIENT', message: 'Nomor IHS pasien tidak kunjung tersedia.' } : { status: 'retry', code: 'WAIT_PATIENT', message: e.message, nextRetry: backoff(1) })
        : failOrRetry(job, e);
    }
    await finish(job, res);
    out.push({ id: job.integration_id, status: res.status, code: res.code || null });
  }
  return { configured: true, processed: out.length, results: out };
}

/* ---------- KFA (Kamus Farmasi & Alat Kesehatan) v2 ----------
   GET {kfa}/products/all?page&size&product_type=alkes|farmasi&keyword  ·  GET {kfa}/products?identifier=kfa&code=
   Bentuk respons diparse defensif; verifikasi terhadap dokumentasi KFA terbaru. Hanya baca — tidak mengubah data SATUSEHAT. */
function kfaItem(x) {
  const pick = (...k) => { for (const key of k) { const v = key.split('.').reduce((o, p) => (o == null ? o : o[p]), x); if (v != null && v !== '') return v; } return null; };
  return {
    kfa_code: String(pick('kfa_code', 'code') ?? ''), name: pick('name', 'display_name', 'nama_dagang') || '',
    nie: pick('nie', 'nomor_izin_edar', 'registrar.nie') || null, manufacturer: pick('manufacturer', 'farmalkes_company.name', 'produsen.name') || '',
    brand: pick('nama_dagang', 'brand') || '', active: pick('active', 'is_active') !== false,
    category: pick('alkes_category.name', 'kategori.name', 'category.name', 'category') || '', risk_class: pick('kelas_risiko', 'risk_class', 'class') || null,
    uom: pick('uom.name', 'satuan.name', 'uom') || '', raw: x,
  };
}
export async function kfaSearch({ keyword = '', page = 1, size = 20, productType = 'alkes' } = {}) {
  const cfg = ssConfig();
  if (!ssCredentialed()) return { configured: false, items: [], env: cfg.env };
  const u = new URL(`${cfg.kfa}/products/all`);
  u.search = new URLSearchParams({ page: String(page), size: String(Math.min(100, size)), product_type: productType, ...(keyword ? { keyword } : {}) }).toString();
  const r = await fetch(u, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`KFA SATUSEHAT menolak permintaan (HTTP ${r.status}).`), { status: r.status });
  const list = j?.items?.data || j?.data || j?.items || [];
  return { configured: true, env: cfg.env, total: j?.total ?? j?.items?.total ?? list.length, page, items: (Array.isArray(list) ? list : []).map(kfaItem) };
}
export async function kfaByCode(code, productType = 'alkes') {
  const cfg = ssConfig();
  if (!ssCredentialed()) return { configured: false };
  const u = new URL(`${cfg.kfa}/products`); u.search = new URLSearchParams({ identifier: 'kfa', code: String(code), product_type: productType }).toString();
  const r = await fetch(u, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`KFA SATUSEHAT menolak permintaan (HTTP ${r.status}).`), { status: r.status });
  const x = j?.result || j?.data || j;
  return { configured: true, item: x && typeof x === 'object' ? kfaItem(x) : null };
}

/* ---------- Akses baca generik (Master Data Integration) ---------- */
export const ssCredentialed = () => { const c = CRED(); return !!(c.id && c.secret); };
export async function ssFhirGet(path) {
  const cfg = ssConfig();
  if (!ssCredentialed()) return { configured: false };
  const r = await fhirGet(cfg, path);
  return { configured: true, ...r };
}
/* Master wilayah SATUSEHAT: /provinces, /cities?province_codes=, /districts?city_codes=, /sub-districts?district_codes= (verifikasi terhadap dokumentasi terbaru) */
export async function ssMasterWilayah(level, parentPlain) {
  const cfg = ssConfig();
  if (!ssCredentialed()) return { configured: false, items: [] };
  const path = { 1: '/provinces', 2: `/cities?province_codes=${parentPlain}`, 3: `/districts?city_codes=${parentPlain}`, 4: `/sub-districts?district_codes=${parentPlain}` }[level];
  const r = await fetch(`${cfg.masterdata}${path}`, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(20_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(`Master wilayah SATUSEHAT menolak permintaan (HTTP ${r.status}).`), { status: r.status });
  const list = j?.data || j?.items || j?.result || [];
  return { configured: true, items: (Array.isArray(list) ? list : []).map(x => ({ code: String(x.code ?? x.kode ?? ''), name: String(x.name ?? x.nama ?? ''), parent: String(x.parent_code ?? x.parent ?? '') })).filter(x => x.code && x.name) };
}
