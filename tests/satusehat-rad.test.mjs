// Uji pembentuk ServiceRequest Radiologi SATUSEHAT (v0.94.0): identifier ACSN, kode LOINC, referensi, waktu UTC. Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildRadServiceRequest, ssSystems, ssDateTime, radRequestValue, acsnProblem, outcomeText, ACSN_MAX } from '../lib/satusehat-rad.js';

const ORG = '10000004';
const order = { number: 'RAD-261215-00007', priority: 'stat', ordered_at: '2026-12-15T03:04:05.678Z', clinical_indication: 'Nyeri dada, curiga pneumonia' };
const item = { seq: 1, name: 'Foto Thorax PA', loinc: '36643-5', loinc_display: 'XR Chest 2 Views' };
const base = { orgId: ORG, order, item, modType: 'DX', aeTitle: 'XR0001', patientIhs: 'P02478375538', encounterId: 'a1b2c3d4-0000-4000-8000-000000000001', requesterIhs: 'N10000001', occurrence: '2026-12-15T07:30:00+07:00' };

test('nomor order RAD-YYMMDD-NNNNN tepat 16 karakter = batas ACSN DICOM Router', () => {
  assert.equal(order.number.length, ACSN_MAX);
  assert.equal(acsnProblem(order.number), null);
  assert.match(acsnProblem('RAD-261215-100000'), /melebihi 16/);
  assert.match(acsnProblem('A\\B'), /karakter/);
  assert.match(acsnProblem(''), /kosong/);
});

test('payload lengkap: dua identifier (ID permintaan + ACSN), LOINC, referensi, UTC', () => {
  const r = buildRadServiceRequest(base);
  assert.equal(r.ok, true);
  const sr = r.resource, sys = ssSystems(ORG);
  assert.equal(sr.resourceType, 'ServiceRequest');
  assert.deepEqual(sr.identifier.map(i => [i.system, i.value]), [[sys.request, 'RAD-261215-00007-2'], [sys.acsn, 'RAD-261215-00007']]);
  assert.equal(sr.identifier[1].type.coding[0].code, 'ACSN');
  assert.equal(sys.acsn, 'http://sys-ids.kemkes.go.id/acsn/10000004');
  assert.deepEqual([sr.status, sr.intent, sr.priority], ['active', 'original-order', 'stat']);
  assert.deepEqual(sr.category[0].coding[0], { system: 'http://snomed.info/sct', code: '363679005', display: 'Imaging' });
  assert.deepEqual(sr.code.coding, [{ system: 'http://loinc.org', code: '36643-5', display: 'XR Chest 2 Views' }]);
  assert.equal(sr.subject.reference, 'Patient/P02478375538');
  assert.equal(sr.encounter.reference, 'Encounter/a1b2c3d4-0000-4000-8000-000000000001');
  assert.equal(sr.requester.reference, 'Practitioner/N10000001');
  assert.equal(sr.occurrenceDateTime, '2026-12-15T00:30:00+00:00'); // 07:30 WIB → 00:30 UTC
  assert.equal(sr.authoredOn, '2026-12-15T03:04:05+00:00');
  assert.deepEqual(sr.orderDetail[0].coding.map(c => c.code ?? c.display), ['DX', 'XR0001']);
  assert.equal(sr.reasonCode[0].text, 'Nyeri dada, curiga pneumonia');
});

test('LOINC kosong/tidak valid ditahan (kode lokal tidak dikirim)', () => {
  for (const loinc of [null, '', 'RAD-THPA', '36643']) {
    const r = buildRadServiceRequest({ ...base, item: { ...item, loinc } });
    assert.equal(r.ok, false); assert.equal(r.code, 'CODE_UNMAPPED'); assert.match(r.message, /Foto Thorax PA/);
  }
});

test('referensi wajib: tanpa IHS pasien / Encounter / organisasi / ACSN valid tidak dikirim', () => {
  assert.equal(buildRadServiceRequest({ ...base, patientIhs: null }).code, 'PATIENT_IHS_MISSING');
  assert.equal(buildRadServiceRequest({ ...base, encounterId: null }).code, 'ENCOUNTER_NOT_SENT');
  assert.equal(buildRadServiceRequest({ ...base, orgId: '' }).code, 'NO_ORG');
  assert.equal(buildRadServiceRequest({ ...base, order: { ...order, number: 'RAD-261215-100000' } }).code, 'ACSN_INVALID');
});

test('elemen opsional dihilangkan, bukan diisi kosong; waktu jatuh ke waktu order bila belum dijadwalkan', () => {
  const r = buildRadServiceRequest({ ...base, requesterIhs: null, modType: null, aeTitle: null, occurrence: null, order: { ...order, clinical_indication: '  ', priority: 'aneh' } });
  assert.equal(r.ok, true);
  for (const k of ['requester', 'orderDetail', 'reasonCode']) assert.equal(k in r.resource, false, k);
  assert.equal(r.resource.priority, 'routine');
  assert.equal(r.resource.occurrenceDateTime, '2026-12-15T03:04:05+00:00');
  const onlyMod = buildRadServiceRequest({ ...base, aeTitle: null });
  assert.deepEqual(onlyMod.resource.orderDetail[0].coding.map(c => c.code), ['DX']);
});

test('format waktu & nomor permintaan', () => {
  assert.equal(ssDateTime('2026-12-15T10:11:12.999Z'), '2026-12-15T10:11:12+00:00');
  assert.equal(radRequestValue('RAD-1', 0), 'RAD-1-1');
  assert.equal(buildRadServiceRequest({ ...base, occurrence: 'bukan tanggal', order: { ...order, ordered_at: null } }).code, 'NO_TIME');
});

test('teks OperationOutcome diringkas, tanpa data lain', () => {
  assert.equal(outcomeText({ issue: [{ code: 'invalid', details: { text: 'Patient tidak ditemukan' } }] }, 400), 'Patient tidak ditemukan');
  assert.equal(outcomeText({ issue: [{ code: 'processing', diagnostics: 'a\n  b' }] }, 400), 'a b');
  assert.equal(outcomeText({}, 502), 'HTTP 502');
});
