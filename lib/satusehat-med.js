/* SATUSEHAT — Medication, MedicationRequest & MedicationDispense (SIM-Farmasi v0.107.0): pembentuk payload FHIR murni (tanpa DB & jaringan),
   dipakai worker outbox (lib/satusehat.js) dan uji otomatis (tests/satusehat-med.test.mjs).

   Dasar: alur "Medication" pada playbook SATUSEHAT (Medication → MedicationRequest → MedicationDispense; obat dikenali lewat kode KFA).
   BELUM DIUJI terhadap sandbox SATUSEHAT (container pengembangan tidak dapat menjangkau SATUSEHAT) — nama sistem identifier, profil, dan elemen wajib
   harus diverifikasi ulang terhadap playbook terbaru; penolakan sandbox muncul apa adanya pada pesan galat job (OperationOutcome) di antrean integrasi.
   Cakupan sengaja inti: obat jadi (non-racik). Elemen lanjutan (rute SNOMED, timing terstruktur, bahan racikan/ingredient, tipe racikan) belum diisi;
   racikan dilewati dan dilaporkan pada hasil job. */

export const medSystems = org => ({
  medication: `http://sys-ids.kemkes.go.id/medication/${org}`,
  prescription: `http://sys-ids.kemkes.go.id/prescription/${org}`,
  prescriptionItem: `http://sys-ids.kemkes.go.id/prescription-item/${org}`,
  kfa: 'http://sys-ids.kemkes.go.id/kfa',
  form: 'http://terminology.kemkes.go.id/CodeSystem/medication-form',
});
const CAT_REQ = 'http://terminology.hl7.org/CodeSystem/medicationrequest-category';
const CAT_DISP = 'http://terminology.hl7.org/CodeSystem/medicationdispense-category';
export const medItemValue = (number, seq) => `${number}-${Number(seq) + 1}`;
const iso = d => new Date(d).toISOString().replace(/\.\d{3}Z$/, '+00:00');
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
const bad = (code, message) => ({ ok: false, code, message });
const catOf = cls => (cls === 'IMP' ? 'inpatient' : 'outpatient');

/* drug: { code, name, kfa_code, kfa_name?, strength?, form? } ; kfaForm: { code, name } (opsional, dari KFA) */
export function buildMedication({ orgId, drug, kfaForm = null }) {
  if (!orgId) return bad('NO_ORG', 'ID Organisasi SATUSEHAT belum diisi.');
  if (!drug?.kfa_code) return bad('KFA_UNMAPPED', `Obat "${clip(drug?.name, 80)}" belum memiliki kode KFA.`);
  if (!drug.code) return bad('CODE_MISSING', 'Kode obat lokal kosong.');
  const s = medSystems(orgId), value = clip(drug.code, 60);
  return {
    ok: true, identifierSystem: s.medication, identifierValue: value,
    resource: {
      resourceType: 'Medication',
      meta: { profile: ['https://fhir.kemkes.go.id/r4/StructureDefinition/Medication'] },
      identifier: [{ system: s.medication, use: 'official', value }],
      code: { coding: [{ system: s.kfa, code: String(drug.kfa_code), display: clip(drug.kfa_name || drug.name, 200) }] },
      status: 'active',
      manufacturer: { reference: `Organization/${orgId}` },
      ...(kfaForm?.code ? { form: { coding: [{ system: s.form, code: String(kfaForm.code), ...(kfaForm.name ? { display: clip(kfaForm.name, 100) } : {}) }] } } : {}),
      extension: [{ url: 'https://fhir.kemkes.go.id/r4/StructureDefinition/MedicationType', valueCodeableConcept: { coding: [{ system: 'http://terminology.kemkes.go.id/CodeSystem/medication-type', code: 'NC', display: 'Non-compound' }] } }],
    },
  };
}

/* in: { orgId, rx: { number, created_at, encounter_class }, item: { seq, name, qty, unit, signa }, medicationId, patientIhs, encounterId, requesterIhs, locationId? } */
export function buildMedicationRequest({ orgId, rx, item, medicationId, patientIhs, encounterId, requesterIhs, requesterName = '' }) {
  const miss = !medicationId ? 'ID Medication' : !patientIhs ? 'Nomor IHS pasien' : !encounterId ? 'ID Encounter SATUSEHAT' : !requesterIhs ? 'Nomor IHS dokter peresep' : '';
  if (miss) return bad('INCOMPLETE', `Data belum lengkap: ${miss}.`);
  if (!(Number(item?.qty) > 0)) return bad('QTY', `Jumlah obat "${clip(item?.name, 60)}" tidak valid.`);
  const s = medSystems(orgId), value = medItemValue(rx.number, item.seq);
  return {
    ok: true, requestValue: value, prescriptionValue: String(rx.number),
    resource: {
      resourceType: 'MedicationRequest',
      identifier: [{ system: s.prescription, use: 'official', value: String(rx.number) }, { system: s.prescriptionItem, use: 'official', value }],
      status: 'completed', intent: 'order',
      category: [{ coding: [{ system: CAT_REQ, code: catOf(rx.encounter_class), display: catOf(rx.encounter_class) === 'inpatient' ? 'Inpatient' : 'Outpatient' }] }],
      priority: 'routine',
      medicationReference: { reference: `Medication/${medicationId}`, display: clip(item.name, 200) },
      subject: { reference: `Patient/${patientIhs}` },
      encounter: { reference: `Encounter/${encounterId}` },
      authoredOn: iso(rx.created_at || Date.now()),
      requester: { reference: `Practitioner/${requesterIhs}`, ...(requesterName ? { display: clip(requesterName, 120) } : {}) },
      dosageInstruction: [{ sequence: 1, text: clip(item.signa, 400) || 'Sesuai petunjuk dokter' }],
      dispenseRequest: { quantity: { value: Number(item.qty), unit: clip(item.unit, 30) || undefined }, performer: { reference: `Organization/${orgId}` } },
    },
  };
}

/* in: { orgId, rx: { number, encounter_class, compounded_at, dispensed_at }, item, medicationId, requestId, patientIhs, encounterId, performerIhs?, locationId? } */
export function buildMedicationDispense({ orgId, rx, item, medicationId, requestId, patientIhs, encounterId, performerIhs = null, locationId = null }) {
  const miss = !medicationId ? 'ID Medication' : !requestId ? 'ID MedicationRequest' : !patientIhs ? 'Nomor IHS pasien' : !encounterId ? 'ID Encounter SATUSEHAT' : !rx?.dispensed_at ? 'waktu penyerahan' : '';
  if (miss) return bad('INCOMPLETE', `Data belum lengkap: ${miss}.`);
  const s = medSystems(orgId), value = medItemValue(rx.number, item.seq);
  return {
    ok: true, dispenseValue: value,
    resource: {
      resourceType: 'MedicationDispense',
      identifier: [{ system: s.prescription, use: 'official', value: String(rx.number) }, { system: s.prescriptionItem, use: 'official', value }],
      status: 'completed',
      category: { coding: [{ system: CAT_DISP, code: catOf(rx.encounter_class), display: catOf(rx.encounter_class) === 'inpatient' ? 'Inpatient' : 'Outpatient' }] },
      medicationReference: { reference: `Medication/${medicationId}`, display: clip(item.name, 200) },
      subject: { reference: `Patient/${patientIhs}` },
      context: { reference: `Encounter/${encounterId}` },
      ...(performerIhs ? { performer: [{ actor: { reference: `Practitioner/${performerIhs}` } }] } : {}),
      ...(locationId ? { location: { reference: `Location/${locationId}` } } : {}),
      authorizingPrescription: [{ reference: `MedicationRequest/${requestId}` }],
      quantity: { value: Number(item.qty), unit: clip(item.unit, 30) || undefined },
      whenPrepared: iso(rx.compounded_at || rx.dispensed_at),
      whenHandedOver: iso(rx.dispensed_at),
      dosageInstruction: [{ sequence: 1, text: clip(item.signa, 400) || 'Sesuai petunjuk dokter' }],
    },
  };
}
