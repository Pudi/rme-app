/* SATUSEHAT — ServiceRequest Radiologi (v0.94.0): pembentuk payload FHIR murni (tanpa DB & jaringan), dipakai worker outbox (lib/satusehat.js)
   dan uji otomatis (tests/satusehat-rad.test.mjs).

   Dasar (dokumentasi SATUSEHAT, dibaca 2026-12-15 — ulangi verifikasi terhadap sandbox sebelum produksi):
   - Satu ServiceRequest = SATU pemeriksaan radiologi (dua foto = dua payload).
   - identifier wajib memuat ID permintaan lokal (http://sys-ids.kemkes.go.id/servicerequest/{ORGANIZATION_ID}) DAN Accession Number
     (http://sys-ids.kemkes.go.id/acsn/{ORGANIZATION_ID} — contoh pada halaman ImagingStudy & verifikasi DICOM Router). DICOM Router hanya mau
     memproses citra bila ServiceRequest ber-ACSN sama sudah ada, dan membatasi ACSN maksimal 16 karakter.
   - Elemen wajib: status, intent, code, subject (Patient/{IHS}), encounter (Encounter/{id SATUSEHAT}), occurrenceDateTime.
   - code = LOINC (atau kode nasional dari berkas terminologi Radiologi). Kode lokal TIDAK dikirim: pemeriksaan tanpa LOINC ditahan (CODE_UNMAPPED).
   - orderDetail.coding = jenis modalitas DICOM (+ AE Title bila ada); waktu dikirim UTC.
   Yang belum diverifikasi terhadap sandbox: system URL AE Title dan pengiriman >1 ServiceRequest ber-ACSN sama dalam satu order. */

export const ACSN_MAX = 16;
export const DCM_SYSTEM = 'http://dicom.nema.org/resources/ontology/DCM';
export const AE_TITLE_SYSTEM = 'http://sys-ids.kemkes.go.id/ae-title';
export const ssSystems = orgId => ({ request: `http://sys-ids.kemkes.go.id/servicerequest/${orgId}`, acsn: `http://sys-ids.kemkes.go.id/acsn/${orgId}` });

/* Waktu FHIR dalam UTC (SATUSEHAT: kirim UTC+00) */
export const ssDateTime = d => new Date(d).toISOString().replace(/\.\d{3}Z$/, '+00:00');
/* ID permintaan lokal per pemeriksaan: nomor order + urutan item (order dapat berisi beberapa pemeriksaan) */
export const radRequestValue = (number, seq) => `${number}-${Number(seq) + 1}`;
/* Accession Number DICOM = Short String (SH): ≤ 16 karakter, tanpa backslash/kontrol */
export const acsnProblem = n => {
  const v = String(n ?? '');
  if (!v) return 'Nomor order kosong.';
  if (v.length > ACSN_MAX) return `Nomor order ${v} melebihi ${ACSN_MAX} karakter (batas Accession Number DICOM Router).`;
  if (/[\\\u0000-\u001f]/.test(v)) return 'Nomor order memuat karakter yang tidak boleh ada pada Accession Number.';
  return null;
};

const PRIORITY = { routine: 'routine', urgent: 'urgent', stat: 'stat' };
const LOINC_RE = /^\d{1,7}-\d$/;
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const bad = (code, message) => ({ ok: false, code, message });

/* in: { orgId, order: { number, priority, ordered_at, clinical_indication }, item: { seq, name, loinc, loinc_display },
         modType, aeTitle, patientIhs, encounterId, requesterIhs, occurrence }
   out: { ok: true, resource, requestValue } | { ok: false, code, message } */
export function buildRadServiceRequest({ orgId, order, item, modType = null, aeTitle = null, patientIhs, encounterId, requesterIhs = null, occurrence = null }) {
  if (!orgId) return bad('NO_ORG', 'SATUSEHAT_ORG_ID belum diset di server.');
  const ap = acsnProblem(order?.number);
  if (ap) return bad('ACSN_INVALID', ap);
  if (!item?.loinc || !LOINC_RE.test(String(item.loinc))) {
    return bad('CODE_UNMAPPED', `Pemeriksaan "${clip(item?.name, 80)}" belum memiliki kode LOINC yang valid di Master Layanan. SATUSEHAT menolak kode lokal; isi LOINC (kode Radiologi) lalu antre ulang.`);
  }
  if (!patientIhs) return bad('PATIENT_IHS_MISSING', 'Pasien belum memiliki Nomor IHS.');
  if (!encounterId) return bad('ENCOUNTER_NOT_SENT', 'Encounter SATUSEHAT belum tersedia.');
  const sys = ssSystems(orgId);
  const requestValue = radRequestValue(order.number, item.seq);
  const when = occurrence || order.ordered_at;
  if (!when || Number.isNaN(Date.parse(when))) return bad('NO_TIME', 'Waktu pemeriksaan/order tidak valid.');
  const orderDetail = modType || aeTitle
    ? [{ coding: [...(modType ? [{ system: DCM_SYSTEM, code: String(modType).toUpperCase() }] : []), ...(aeTitle ? [{ system: AE_TITLE_SYSTEM, display: clip(aeTitle, 16) }] : [])], text: clip(item.name, 120) }]
    : null;
  const resource = {
    resourceType: 'ServiceRequest',
    identifier: [
      { use: 'official', system: sys.request, value: requestValue },
      { use: 'usual', type: { coding: [{ system: 'http://terminology.hl7.org/CodeSystem/v2-0203', code: 'ACSN' }] }, system: sys.acsn, value: String(order.number) },
    ],
    status: 'active',
    intent: 'original-order',
    priority: PRIORITY[order.priority] || 'routine',
    category: [{ coding: [{ system: 'http://snomed.info/sct', code: '363679005', display: 'Imaging' }] }],
    code: { coding: [{ system: 'http://loinc.org', code: String(item.loinc), display: clip(item.loinc_display || item.name, 200) }], text: clip(item.name, 200) },
    ...(orderDetail ? { orderDetail } : {}),
    subject: { reference: `Patient/${patientIhs}` },
    encounter: { reference: `Encounter/${encounterId}` },
    occurrenceDateTime: ssDateTime(when),
    authoredOn: ssDateTime(order.ordered_at || when),
    ...(requesterIhs ? { requester: { reference: `Practitioner/${requesterIhs}` } } : {}),
    ...(clip(order.clinical_indication, 300) ? { reasonCode: [{ text: clip(order.clinical_indication, 300) }] } : {}),
  };
  return { ok: true, resource, requestValue };
}

/* Teks alasan dari OperationOutcome SATUSEHAT (tanpa data lain) */
export function outcomeText(body, status) {
  const i = body?.issue?.[0];
  const t = i?.details?.text || i?.diagnostics || i?.code || '';
  return String(t).replace(/\s+/g, ' ').slice(0, 300) || `HTTP ${status}`;
}
