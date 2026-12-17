import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMedication, buildMedicationRequest, buildMedicationDispense, medSystems, medItemValue } from '../lib/satusehat-med.js';

const org = 'ORG-UJI';
const drug = { code: 'PCT500', name: 'Paracetamol 500 mg tablet', kfa_code: '93001234' };
const rx = { number: 'RX-2026-0001', created_at: '2026-12-17T01:00:00Z', dispensed_at: '2026-12-17T02:00:00.123Z', compounded_at: '2026-12-17T01:40:00Z', encounter_class: 'AMB' };
const item = { seq: 0, name: 'Paracetamol 500 mg', qty: 10, unit: 'tablet', signa: '3 x 1 tablet sesudah makan' };

test('Medication: identifier lokal + kode KFA, tanpa KFA ditolak', () => {
  const m = buildMedication({ orgId: org, drug });
  assert.ok(m.ok); assert.equal(m.resource.resourceType, 'Medication');
  assert.equal(m.resource.code.coding[0].system, 'http://sys-ids.kemkes.go.id/kfa');
  assert.equal(m.resource.code.coding[0].code, '93001234');
  assert.equal(m.resource.identifier[0].system, medSystems(org).medication);
  assert.equal(m.resource.form, undefined);
  assert.equal(buildMedication({ orgId: org, drug, kfaForm: { code: 'BS023', name: 'Tablet' } }).resource.form.coding[0].code, 'BS023');
  const x = buildMedication({ orgId: org, drug: { ...drug, kfa_code: '' } });
  assert.equal(x.ok, false); assert.equal(x.code, 'KFA_UNMAPPED');
  assert.equal(buildMedication({ orgId: '', drug }).code, 'NO_ORG');
});
test('MedicationRequest: identifier resep + butir, rujukan pasien/encounter/dokter', () => {
  const r = buildMedicationRequest({ orgId: org, rx, item, medicationId: 'M1', patientIhs: 'P1', encounterId: 'E1', requesterIhs: 'D1' });
  assert.ok(r.ok);
  assert.equal(r.requestValue, 'RX-2026-0001-1'); assert.equal(medItemValue('A', 2), 'A-3');
  const res = r.resource;
  assert.equal(res.subject.reference, 'Patient/P1'); assert.equal(res.encounter.reference, 'Encounter/E1'); assert.equal(res.requester.reference, 'Practitioner/D1');
  assert.equal(res.medicationReference.reference, 'Medication/M1');
  assert.equal(res.category[0].coding[0].code, 'outpatient');
  assert.equal(res.authoredOn, '2026-12-17T01:00:00+00:00');
  assert.equal(res.dispenseRequest.quantity.value, 10);
  assert.equal(buildMedicationRequest({ orgId: org, rx: { ...rx, encounter_class: 'IMP' }, item, medicationId: 'M1', patientIhs: 'P1', encounterId: 'E1', requesterIhs: 'D1' }).resource.category[0].coding[0].code, 'inpatient');
});
test('MedicationRequest: data tidak lengkap / jumlah tidak valid ditolak dengan sebab', () => {
  const base = { orgId: org, rx, item, medicationId: 'M1', patientIhs: 'P1', encounterId: 'E1', requesterIhs: 'D1' };
  for (const [k, w] of [['medicationId', 'ID Medication'], ['patientIhs', 'Nomor IHS pasien'], ['encounterId', 'Encounter'], ['requesterIhs', 'dokter peresep']]) {
    const r = buildMedicationRequest({ ...base, [k]: '' }); assert.equal(r.ok, false); assert.match(r.message, new RegExp(w));
  }
  assert.equal(buildMedicationRequest({ ...base, item: { ...item, qty: 0 } }).code, 'QTY');
});
test('MedicationDispense: menunjuk MedicationRequest, waktu UTC tanpa milidetik', () => {
  const d = buildMedicationDispense({ orgId: org, rx, item, medicationId: 'M1', requestId: 'R1', patientIhs: 'P1', encounterId: 'E1', performerIhs: 'A1', locationId: 'L1' });
  assert.ok(d.ok);
  const r = d.resource;
  assert.equal(r.authorizingPrescription[0].reference, 'MedicationRequest/R1');
  assert.equal(r.whenHandedOver, '2026-12-17T02:00:00+00:00'); assert.equal(r.whenPrepared, '2026-12-17T01:40:00+00:00');
  assert.equal(r.performer[0].actor.reference, 'Practitioner/A1'); assert.equal(r.location.reference, 'Location/L1');
  const n = buildMedicationDispense({ orgId: org, rx, item, medicationId: 'M1', requestId: 'R1', patientIhs: 'P1', encounterId: 'E1' }).resource;
  assert.equal(n.performer, undefined); assert.equal(n.location, undefined);
  assert.equal(buildMedicationDispense({ orgId: org, rx, item, medicationId: 'M1', requestId: '', patientIhs: 'P1', encounterId: 'E1' }).ok, false);
  assert.equal(buildMedicationDispense({ orgId: org, rx: { ...rx, dispensed_at: null }, item, medicationId: 'M1', requestId: 'R1', patientIhs: 'P1', encounterId: 'E1' }).ok, false);
});
test('tanpa data pribadi pasien di payload (hanya referensi IHS)', () => {
  const r = buildMedicationRequest({ orgId: org, rx, item, medicationId: 'M1', patientIhs: 'P1', encounterId: 'E1', requesterIhs: 'D1' });
  assert.ok(!/nik|mrn|full_name/i.test(JSON.stringify(r.resource)));
});
