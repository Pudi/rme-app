import 'server-only';
import { q, one, tx } from './db';
import { encrypt, token, decrypt } from './pii';
import { SYS } from './registration';
import { inferProcedure } from './ris-logic';
import { satusehat, SATUSEHAT_BASE } from './api/satusehat';
import { buildRadServiceRequest, ssSystems, outcomeText } from './satusehat-rad';
import { buildMedication, buildMedicationRequest, buildMedicationDispense, medSystems } from './satusehat-med';

/* Worker outbox SATUSEHAT (Blueprint 7.3): idempotent, retry exponential backoff, dead-letter, log tersanitasi.
   Konfigurasi lewat env (tidak pernah di repo):
     SATUSEHAT_ENV=sandbox|production, SATUSEHAT_CLIENT_ID, SATUSEHAT_CLIENT_SECRET, SATUSEHAT_ORG_ID
   Cakupan saat ini:
     - Patient search by NIK → simpan Nomor IHS dari MPI (IHS tidak pernah dibuat lokal).
     - Encounter create → menunggu pemetaan Lokasi SATUSEHAT poli & Nomor IHS praktisi (status failed: MAPPING_REQUIRED).
     - ServiceRequest Radiologi (v0.94.0): satu ServiceRequest per pemeriksaan, ber-ACSN = nomor order; butuh Nomor IHS pasien, Encounter SATUSEHAT
       yang sudah terkirim, dan LOINC pada Master Layanan. Penunjang lain (lab, dst.) tetap UNSUPPORTED.
   Endpoint wajib diverifikasi ulang terhadap playbook terbaru sebelum produksi. */
const BASE = SATUSEHAT_BASE;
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

/* Token OAuth2 dikelola REST client bersama (lib/api/satusehat.js): cache per env/kredensial, permintaan paralel digabung,
   pesan galat sama (NOT_CONFIGURED / AUTH_UNREACHABLE / AUTH_FAILED) tanpa isi kredensial. */
const accessToken = () => satusehat().token();

async function fhirGet(cfg, path) {
  const r = await fetch(`${cfg.fhir}${path}`, { headers: { authorization: `Bearer ${await accessToken(cfg)}` }, signal: AbortSignal.timeout(20_000) });
  const body = await r.json().catch(() => ({}));
  return { status: r.status, body };
}

/* POST/PUT JSON ke FHIR SATUSEHAT. Token kedaluwarsa (401) → ambil token baru satu kali. Galat jaringan dilempar tanpa status (dicoba ulang oleh worker). */
async function fhirSend(cfg, method, path, payload) {
  for (let attempt = 0; ; attempt++) {
    let r;
    try {
      r = await fetch(`${cfg.fhir}${path}`, { method, headers: { authorization: `Bearer ${await accessToken(cfg)}`, 'content-type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
    } catch (e) {
      if (e.code === 'AUTH_UNREACHABLE' || e.code === 'AUTH_FAILED' || e.code === 'NOT_CONFIGURED') throw e;
      throw Object.assign(new Error(`SATUSEHAT tidak dapat dihubungi: ${e.name === 'TimeoutError' ? 'waktu habis' : 'koneksi gagal'}.`), { code: 'NETWORK' });
    }
    if (r.status === 401 && attempt === 0) { satusehat().clearToken(); continue; }
    return { status: r.status, body: await r.json().catch(() => ({})) };
  }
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

/* ---------- ServiceRequest Radiologi (v0.94.0) ----------
   Satu job outbox = satu order radiologi (cws.service_order). Worker mengirim SATU ServiceRequest per pemeriksaan (item) di order itu.
   Kemajuan disimpan di response_payload_redacted ({ items: { <item_id>: { id, request } } }) agar percobaan ulang tidak mengirim ganda;
   sebelum POST dicari dulu ServiceRequest ber-identifier sama (pengaman bila respons POST hilang / waktu habis); lihat `sending` di bawah. */
const waitErr = (code, message) => Object.assign(new Error(message), { code });

async function ihsOfPatient(patientId) {
  const r = await one(`SELECT display_masked FROM reg.patient_identifier WHERE patient_id = $1 AND identifier_type = 'IHS' AND is_active ORDER BY created_at DESC LIMIT 1`, [patientId]);
  if (r?.display_masked) return r.display_masked;
  const pj = await one(`SELECT status FROM integ.satusehat_integration_log WHERE local_resource_type = 'patient' AND local_resource_id = $1 ORDER BY created_at DESC LIMIT 1`, [patientId]);
  if (!pj || ['failed', 'dead_letter'].includes(pj.status)) return null;
  throw waitErr('WAIT_PATIENT', 'Menunggu Nomor IHS pasien dari MPI.');
}
/* ID Encounter di SATUSEHAT = hasil job Encounter yang sudah sukses (bukan UUID lokal) */
async function ssEncounterId(encounterId) {
  const j = await one(`SELECT status, external_resource_id FROM integ.satusehat_integration_log WHERE resource_type = 'Encounter' AND local_resource_type = 'encounter' AND local_resource_id = $1
    ORDER BY (status = 'succeeded' AND external_resource_id IS NOT NULL) DESC, created_at DESC LIMIT 1`, [encounterId]);
  if (j?.status === 'succeeded' && j.external_resource_id) return j.external_resource_id;
  if (j && ['queued', 'retry', 'processing'].includes(j.status)) throw waitErr('WAIT_ENCOUNTER', 'Menunggu Encounter terkirim ke SATUSEHAT.');
  return null;
}

async function serviceRequestSend(cfg, job) {
  const o = await one(`SELECT id, number, category, status, priority, ordered_at, clinical_indication, encounter_id, patient_id, requester_id FROM cws.service_order WHERE id = $1`, [job.local_resource_id]);
  if (!o) return { status: 'failed', code: 'NOT_FOUND', message: 'Order lokal tidak ditemukan.' };
  if (o.category !== 'RAD') return { status: 'failed', code: 'UNSUPPORTED', message: `Order ${o.category} belum didukung; baru radiologi (RAD).` };
  const done = job.response_payload_redacted?.items && typeof job.response_payload_redacted.items === 'object' ? { ...job.response_payload_redacted.items } : {};
  if (o.status === 'cancelled') {
    return { status: 'failed', code: 'ORDER_CANCELLED', response: Object.keys(done).length ? { items: done } : undefined,
      message: Object.keys(done).length ? 'Order dibatalkan setelah sebagian terkirim; ServiceRequest di SATUSEHAT perlu dicabut (revoked) secara manual.' : 'Order dibatalkan sebelum dikirim.' };
  }
  const items = await q(`SELECT i.id, i.seq, i.name, i.service_code, s.loinc, s.loinc_display, s.name AS svc_name, s.group_name FROM cws.service_order_item i JOIN cws.service s ON s.code = i.service_code
    WHERE i.order_id = $1 AND i.status <> 'cancelled' ORDER BY i.seq`, [o.id]);
  if (!items.length) return { status: 'failed', code: 'NO_ITEMS', message: 'Semua pemeriksaan pada order ini dibatalkan.' };

  const ihs = await ihsOfPatient(o.patient_id);
  if (!ihs) return { status: 'failed', code: 'PATIENT_IHS_MISSING', message: 'Pasien belum memiliki Nomor IHS. Selesaikan pencarian/pendaftaran Patient di MPI terlebih dahulu.' };
  const encId = await ssEncounterId(o.encounter_id);
  if (!encId) return { status: 'failed', code: 'ENCOUNTER_NOT_SENT', message: 'Encounter episode ini belum terkirim ke SATUSEHAT (pengiriman Encounter belum diaktifkan atau gagal). Setelah Encounter terkirim, antre ulang job ini.' };
  const prac = o.requester_id ? await one(`SELECT ihs_number FROM mdi.practitioner WHERE user_id = $1 AND ihs_status = 'found' AND ihs_number IS NOT NULL ORDER BY is_active DESC, updated_at DESC LIMIT 1`, [o.requester_id]).catch(() => null) : null;

  // jadwal RIS (waktu pemeriksaan, jenis modalitas, AE Title) & penyesuaian jenis modalitas per pemeriksaan — opsional
  const appts = await q(`SELECT a.mod_type, a.scheduled_start, a.item_ids, c.station_id FROM ris.appointment a JOIN ris.modality m ON m.id = a.modality_id LEFT JOIN mdc.connection c ON c.unit_id = m.device_unit_id
    WHERE a.order_id = $1 AND a.status IN ('booked','arrived','in_progress','completed') ORDER BY a.scheduled_start`, [o.id]).catch(() => []);
  const ovr = Object.fromEntries((await q(`SELECT service_code, mod_type FROM ris.procedure WHERE service_code = ANY($1)`, [items.map(i => i.service_code)]).catch(() => [])).map(r => [r.service_code, r.mod_type]));

  const org = cfg.orgId, sys = ssSystems(org);
  const built = [];
  for (const it of items) {
    const ap = appts.find(a => (a.item_ids || []).includes(it.id));
    const b = buildRadServiceRequest({ orgId: org, order: o, item: it, modType: ap?.mod_type || ovr[it.service_code] || inferProcedure({ name: it.svc_name || it.name, group_name: it.group_name }).mod_type,
      aeTitle: ap?.station_id || null, patientIhs: ihs, encounterId: encId, requesterIhs: prac?.ihs_number || null, occurrence: ap?.scheduled_start || null });
    if (!b.ok) return { status: 'failed', code: b.code, message: b.message, response: Object.keys(done).length ? { items: done } : undefined };
    built.push({ it, ...b });
  }

  /* `sending` = pemeriksaan yang POST-nya pernah dicoba tetapi hasilnya tidak tercatat (waktu habis, proses terhenti, respons hilang). Untuk
     pemeriksaan itu pencarian identifier WAJIB berhasil sebelum POST lagi; bila pencarian gagal job dicoba ulang/gagal, tidak mengirim ganda. */
  const sending = job.response_payload_redacted?.sending && typeof job.response_payload_redacted.sending === 'object' ? { ...job.response_payload_redacted.sending } : {};
  const progress = () => ({ items: done, sending, sent: Object.keys(done).length, of: built.length });
  const persist = externalId => q(`UPDATE integ.satusehat_integration_log SET response_payload_redacted = $2, external_resource_id = COALESCE(external_resource_id, $3) WHERE integration_id = $1`,
    [job.integration_id, JSON.stringify(progress()), externalId]);
  for (const b of built) {
    if (done[b.it.id]?.id) continue;
    try {
      let id = null;
      try { id = await findServiceRequest(cfg, sys.request, b.requestValue); } catch (e) { if (sending[b.it.id]) throw e; } // percobaan pertama: pencarian hanya pengaman tambahan
      if (!id) {
        sending[b.it.id] = b.requestValue; await persist(null); // tercatat SEBELUM POST agar proses yang terhenti tidak dianggap belum pernah mengirim
        const r = await fhirSend(cfg, 'POST', '/ServiceRequest', b.resource);
        if (r.status !== 200 && r.status !== 201) {
          if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) delete sending[b.it.id]; // ditolak tegas: pasti tidak terbuat
          throw Object.assign(new Error(`ServiceRequest "${clipName(b.it.name)}" ditolak SATUSEHAT: ${outcomeText(r.body, r.status)}`), { status: r.status });
        }
        id = r.body?.id;
        if (!id) throw Object.assign(new Error('Respons SATUSEHAT tidak memuat ID ServiceRequest.'), { status: 502, code: 'NO_ID' });
      }
      done[b.it.id] = { id, request: b.requestValue }; delete sending[b.it.id];
      await persist(id);
    } catch (e) { e.progress = progress(); throw e; }
  }
  const first = done[built[0].it.id].id;
  return { status: 'succeeded', httpStatus: 201, externalId: first, response: progress() };
}
async function findServiceRequest(cfg, system, value) {
  const r = await fhirGet(cfg, `/ServiceRequest?identifier=${encodeURIComponent(`${system}|${value}`)}`);
  if (r.status !== 200) throw Object.assign(new Error(`Pencarian ServiceRequest di SATUSEHAT gagal: ${outcomeText(r.body, r.status)}`), { status: r.status });
  return r.body?.entry?.find(e => e.resource?.resourceType === 'ServiceRequest')?.resource?.id || null;
}
const clipName = n => String(n || '').slice(0, 60);

/* ---------- Medication / MedicationRequest / MedicationDispense (SIM-Farmasi v0.107.0) ----------
   Satu job outbox = satu resep yang sudah diserahkan (dibuat saat penyerahan di lib/cws.js). Per obat jadi (non-racik) dikirim berurutan:
   Medication (dicari dulu lewat identifier kode obat — satu entri katalog dipakai ulang) → MedicationRequest → MedicationDispense.
   Kemajuan per obat disimpan di response_payload_redacted ({ items: { <item_id>: { medication, request, dispense } }, sending }) agar percobaan ulang tidak mengirim ganda;
   sebelum POST dicari dulu resource ber-identifier sama (pola sama dengan ServiceRequest radiologi). Racikan dilewati (dilaporkan di `skipped`).
   BELUM DIUJI terhadap sandbox SATUSEHAT — lihat catatan di lib/satusehat-med.js. */
async function findByIdentifier(cfg, type, system, value) {
  const r = await fhirGet(cfg, `/${type}?identifier=${encodeURIComponent(`${system}|${value}`)}`);
  if (r.status !== 200) throw Object.assign(new Error(`Pencarian ${type} di SATUSEHAT gagal: ${outcomeText(r.body, r.status)}`), { status: r.status });
  return r.body?.entry?.find(e => e.resource?.resourceType === type)?.resource?.id || null;
}
const practitionerIhs = userId => (userId ? one(`SELECT ihs_number FROM mdi.practitioner WHERE user_id = $1 AND ihs_status = 'found' AND ihs_number IS NOT NULL ORDER BY is_active DESC, updated_at DESC LIMIT 1`, [userId]).catch(() => null) : null);

async function medicationSend(cfg, job) {
  const p = await one(`SELECT p.id, p.number, p.status, p.created_at, p.compounded_at, p.dispensed_at, p.patient_id, p.encounter_id, p.prescriber_id, p.dispensed_by, e.encounter_class, c.satusehat_location_id, u.nama AS prescriber_name
    FROM cws.prescription p JOIN reg.encounter e ON e.encounter_id = p.encounter_id LEFT JOIN reg.clinic c ON c.code = e.service_type_code LEFT JOIN users u ON u.id = p.prescriber_id WHERE p.id = $1`, [job.local_resource_id]);
  if (!p) return { status: 'failed', code: 'NOT_FOUND', message: 'Resep lokal tidak ditemukan.' };
  if (p.status !== 'dispensed') return { status: 'failed', code: 'NOT_DISPENSED', message: 'Resep belum diserahkan; MedicationDispense dikirim setelah penyerahan.' };
  const all = await q(`SELECT pi.id, pi.seq, pi.name, pi.qty::float8 AS qty, pi.unit, COALESCE(NULLIF(pi.signa_final, ''), pi.signa) AS signa, pi.racik_no, d.code, d.kfa_code, d.name AS drug_name
    FROM cws.prescription_item pi LEFT JOIN cws.drug d ON d.id = pi.drug_id WHERE pi.prescription_id = $1 AND NOT pi.excluded ORDER BY pi.seq`, [p.id]);
  const items = all.filter(i => i.racik_no == null), skipped = all.filter(i => i.racik_no != null).map(i => i.name);
  if (!items.length) return { status: 'failed', code: 'COMPOUND_UNSUPPORTED', message: 'Resep hanya berisi racikan; pengiriman racikan (Medication compound) belum didukung.' };
  const noKfa = items.filter(i => !i.kfa_code || !i.code);
  if (noKfa.length) return { status: 'failed', code: 'KFA_UNMAPPED', message: `Obat belum memiliki kode KFA di Formularium: ${noKfa.map(i => i.name).slice(0, 6).join(', ')}${noKfa.length > 6 ? ` (+${noKfa.length - 6})` : ''}. Lengkapi lalu antre ulang job ini.` };

  const ihs = await ihsOfPatient(p.patient_id);
  if (!ihs) return { status: 'failed', code: 'PATIENT_IHS_MISSING', message: 'Pasien belum memiliki Nomor IHS. Selesaikan pencarian/pendaftaran Patient di MPI terlebih dahulu.' };
  const encId = await ssEncounterId(p.encounter_id);
  if (!encId) return { status: 'failed', code: 'ENCOUNTER_NOT_SENT', message: 'Encounter episode ini belum terkirim ke SATUSEHAT. Setelah Encounter terkirim, antre ulang job ini.' };
  const req = await practitionerIhs(p.prescriber_id);
  if (!req?.ihs_number) return { status: 'failed', code: 'PRACTITIONER_IHS_MISSING', message: 'Dokter peresep belum memiliki Nomor IHS di Master Tenaga Kesehatan.' };
  const perf = await practitionerIhs(p.dispensed_by);

  const org = cfg.orgId, sys = medSystems(org);
  const stored = job.response_payload_redacted || {};
  const done = stored.items && typeof stored.items === 'object' ? { ...stored.items } : {};
  const sending = stored.sending && typeof stored.sending === 'object' ? { ...stored.sending } : {};
  const progress = () => ({ items: done, sending, sent: Object.values(done).filter(x => x.dispense).length, of: items.length, ...(skipped.length ? { skipped } : {}) });
  const persist = externalId => q(`UPDATE integ.satusehat_integration_log SET response_payload_redacted = $2, external_resource_id = COALESCE(external_resource_id, $3) WHERE integration_id = $1`, [job.integration_id, JSON.stringify(progress()), externalId]);

  /* kirim satu resource dengan pengaman ganda: tercatat sebelum POST; bila POST pernah dicoba tanpa hasil tercatat, pencarian WAJIB berhasil dulu */
  const ensure = async (key, type, system, value, resource) => {
    let id = null;
    try { id = await findByIdentifier(cfg, type, system, value); } catch (e) { if (sending[key]) throw e; }
    if (id) return id;
    sending[key] = value; await persist(null);
    const r = await fhirSend(cfg, 'POST', `/${type}`, resource);
    if (r.status !== 200 && r.status !== 201) {
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429) delete sending[key];
      throw Object.assign(new Error(`${type} "${String(resource.medicationReference?.display || value).slice(0, 60)}" ditolak SATUSEHAT: ${outcomeText(r.body, r.status)}`), { status: r.status });
    }
    id = r.body?.id;
    if (!id) throw Object.assign(new Error(`Respons SATUSEHAT tidak memuat ID ${type}.`), { status: 502, code: 'NO_ID' });
    delete sending[key];
    return id;
  };
  const formCache = new Map();
  const kfaForm = async code => {
    if (formCache.has(code)) return formCache.get(code);
    let f = null;
    try { const k = await kfaByCode(code, 'farmasi'); const df = k?.item?.raw?.dosage_form; f = df?.code ? { code: df.code, name: df.name || '' } : null; } catch { f = null; }
    formCache.set(code, f); return f;
  };

  for (const it of items) {
    const st = done[it.id] || (done[it.id] = {});
    try {
      if (!st.dispense) {
        if (!st.medication) {
          const m = buildMedication({ orgId: org, drug: { code: it.code, name: it.drug_name || it.name, kfa_code: it.kfa_code }, kfaForm: await kfaForm(it.kfa_code) });
          if (!m.ok) return { status: 'failed', code: m.code, message: m.message, response: progress() };
          st.medication = await ensure(`m:${it.id}`, 'Medication', m.identifierSystem, m.identifierValue, m.resource); await persist(null);
        }
        if (!st.request) {
          const r = buildMedicationRequest({ orgId: org, rx: p, item: it, medicationId: st.medication, patientIhs: ihs, encounterId: encId, requesterIhs: req.ihs_number, requesterName: p.prescriber_name });
          if (!r.ok) return { status: 'failed', code: r.code, message: r.message, response: progress() };
          st.request = await ensure(`r:${it.id}`, 'MedicationRequest', sys.prescriptionItem, r.requestValue, r.resource); await persist(null);
        }
        const d = buildMedicationDispense({ orgId: org, rx: p, item: it, medicationId: st.medication, requestId: st.request, patientIhs: ihs, encounterId: encId, performerIhs: perf?.ihs_number || null, locationId: p.satusehat_location_id || null });
        if (!d.ok) return { status: 'failed', code: d.code, message: d.message, response: progress() };
        st.dispense = await ensure(`d:${it.id}`, 'MedicationDispense', sys.prescriptionItem, d.dispenseValue, d.resource);
        await persist(st.dispense);
      }
    } catch (e) { e.progress = progress(); throw e; }
  }
  const first = done[items[0].id].dispense;
  return { status: 'succeeded', httpStatus: 201, externalId: first, response: progress() };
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
          : job.resource_type === 'ServiceRequest' && job.local_resource_type === 'service_order' ? await serviceRequestSend(cfg, job)
            : job.resource_type === 'MedicationDispense' && job.local_resource_type === 'prescription' ? await medicationSend(cfg, job)
              : { status: 'failed', code: 'UNSUPPORTED', message: 'Jenis resource belum didukung.' };
    } catch (e) {
      if (e.code === 'WAIT_PATIENT' || e.code === 'WAIT_ENCOUNTER') {
        const what = e.code === 'WAIT_PATIENT' ? 'Nomor IHS pasien' : 'Encounter SATUSEHAT';
        res = job.attempt_count >= MAX_ATTEMPTS ? { status: 'dead_letter', code: e.code, message: `${what} tidak kunjung tersedia.` } : { status: 'retry', code: e.code, message: e.message, nextRetry: backoff(1) };
      } else {
        res = failOrRetry(job, e);
        if (e.progress) res.response = e.progress; // kemajuan pengiriman per pemeriksaan ikut tersimpan agar percobaan ulang tidak mengirim ganda
      }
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
