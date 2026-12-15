// Uji parser & pemetaan konektivitas alat medis (v0.90.0). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, detect, parseHL7, toVitalBody, toResults, normalizeVital, linkStatus, hl7Ack, fingerprint } from '../lib/mdc-parse.js';
import { simVitalHL7, simVitalFHIR, simLabASTM, simLabHL7, simEkgHL7, simStudyDICOM } from '../lib/mdc-sim.js';

const patient = { mrn: '00123456', name: 'Budi Santoso', birth_date: '1980-02-03', sex: 'M' };
const order = { number: 'LAB-261214-00001', items: [
  { id: 'i1', service_code: 'PK-HB', name: 'Hemoglobin', loinc: '718-7', result_type: 'numeric', unit: 'g/dL', ref_low: 12, ref_high: 18 },
  { id: 'i2', service_code: 'PK-GDS', name: 'Glukosa Darah Sewaktu', loinc: '2345-7', result_type: 'numeric', unit: 'mg/dL', ref_low: 70, ref_high: 200 },
] };

test('deteksi format', () => {
  assert.equal(detect('MSH|^~\\&|A'), 'HL7V2');
  assert.equal(detect('H|\\^&|||X'), 'ASTM');
  assert.equal(detect({ resourceType: 'Observation' }), 'FHIR');
  assert.equal(detect({ '0020000D': { Value: ['1.2.3'] } }), 'DICOM');
  assert.equal(detect('{"observations":[]}'), 'JSON');
  assert.equal(detect('halo'), null);
});

test('HL7 ORU monitor (IHE PCD-01) → body TTV lengkap', () => {
  const { raw, values } = simVitalHL7({ patient });
  const p = parse('HL7V2', raw);
  assert.equal(p.patient.ids[0], '00123456');
  assert.ok(p.control_id);
  const { body, used } = toVitalBody(p, []);
  for (const k of ['sbp', 'dbp', 'hr', 'rr', 'spo2', 'temp']) assert.equal(body[k], values[k], k);
  assert.equal(used.length, 6);
  assert.ok(body.measured_at);
});

test('FHIR Bundle vital (komponen TD) → body TTV', () => {
  const { raw, values } = simVitalFHIR({ patient });
  const { body } = toVitalBody(parse(null, raw), []);
  assert.equal(body.sbp, values.sbp); assert.equal(body.dbp, values.dbp); assert.equal(body.spo2, values.spo2);
});

test('konversi satuan: °F, mmol/L, lb', () => {
  assert.equal(normalizeVital('temp', 98.6, '[degF]'), 37);
  assert.equal(normalizeVital('obs:bg', 5.5, 'mmol/L'), 99);
  assert.equal(normalizeVital('weight', 154, 'lb'), 69.9);
});

test('pemetaan khusus RS menimpa bawaan, faktor dikalikan', () => {
  const raw = 'MSH|^~\\&|X|Y|RME|R|20261214101500||ORU^R01|C1|P|2.5\rPID|||777\rOBX|1|NM|NADI^Nadi^L||88|/min|||||F\rOBX|2|NM|SUHU^Suhu^L||370|Cel|||||F';
  const { body } = toVitalBody(parseHL7(raw), [{ code: 'NADI', target: 'hr' }, { code: 'suhu', target: 'temp', factor: 0.1 }]);
  assert.equal(body.hr, 88); assert.equal(body.temp, 37);
  assert.equal(body.measured_at, null); // tanpa waktu OBR/OBX → server memakai waktu terima
});

test('ASTM analyzer → hasil per item order (kode alat HGB/GLU)', () => {
  const { raw } = simLabASTM({ patient, order });
  const p = parse(null, raw);
  assert.equal(p.accession, order.number);
  const { results, unmatched } = toResults(p, [], order.items);
  assert.equal(results.length, 2); assert.equal(unmatched.length, 0);
  assert.ok(Number(results[0].value) > 0);
});

test('ASTM dengan framing STX/ETX tetap terbaca', () => {
  const framed = '\x021H|\\^&|||AN^1\r\x03A1\r\n\x022P|1||555\r\x03B2\r\n\x023O|1|LAB-1||^^^ALL\r\x03C3\r\n\x024R|1|^^^HGB|13.2|g/dL\r\x03D4\r\n';
  const p = parse('ASTM', framed);
  assert.equal(p.items[0].num, 13.2); assert.equal(p.accession, 'LAB-1');
});

test('HL7 lab dengan LOINC → cocok lewat LOINC layanan', () => {
  const p = parse(null, simLabHL7({ patient, order }).raw);
  const { results } = toResults(p, [], order.items);
  assert.equal(results.length, 2);
});

test('EKG → satu laporan teks pada item EKG', () => {
  const p = parse(null, simEkgHL7({ patient, order: { number: 'EKG-1' } }).raw);
  const { results } = toResults(p, [], [{ id: 'e1', service_code: 'EKG-12', category: 'EKG', result_type: 'report' }], 'EKG');
  assert.equal(results.length, 1); assert.match(results[0].report_text, /QTc: \d+ ms/); assert.match(results[0].report_text, /Interpretasi/);
});

test('DICOM JSON studi → kind IMAGING + accession', () => {
  const p = parse(null, simStudyDICOM({ patient, order: { number: 'RAD-261214-00002', items: [{ name: 'CT Scan Kepala Tanpa Kontras' }] } }).raw);
  assert.equal(p.kind, 'IMAGING'); assert.equal(p.accession, 'RAD-261214-00002'); assert.equal(p.study.modality, 'CT');
  assert.equal(p.patient.ids[0], '00123456'); assert.ok(p.observed_at);
});

test('pesan rusak ditolak dengan pesan jelas', () => {
  assert.throws(() => parse('HL7V2', 'PID|1'), /MSH/);
  assert.throws(() => parse('DICOM', '{"0020000D":{"Value":["abc"]}}'), /StudyInstanceUID/);
  assert.throws(() => parse(null, 'acak'), /tidak dikenali/);
});

test('ACK HL7 membawa id kontrol', () => {
  const a = hl7Ack({ control_id: 'C77', station: 'MON' }, 'AA');
  assert.match(a, /MSA\|AA\|C77/);
});

test('status koneksi dari heartbeat', () => {
  const now = Date.now();
  assert.equal(linkStatus({ enabled: true, last_seen_at: new Date(now - 30000) }, now), 'online');
  assert.equal(linkStatus({ enabled: true, last_seen_at: new Date(now - 10 * 60000) }, now), 'idle');
  assert.equal(linkStatus({ enabled: true, last_seen_at: new Date(now - 3600000) }, now), 'offline');
  assert.equal(linkStatus({ enabled: true, simulator: true }, now), 'simulator');
  assert.equal(linkStatus({ enabled: false }, now), 'disabled');
});

test('sidik isi stabil untuk deduplikasi', () => {
  const p = parse('ASTM', 'H|\\^&\rP|1||1\rO|1|A\rR|1|^^^K|4.1|mmol/L');
  assert.equal(fingerprint(p), fingerprint(parse('ASTM', 'H|\\^&\rP|1||1\rO|1|A\rR|1|^^^K|4.1|mmol/L')));
});

test('observasi berstatus D/W/X (dihapus/ditarik) tidak menjadi data klinis', () => {
  const del = (raw) => raw.split(/\r\n?|\n/).map(l => { if (!l.startsWith('OBX|')) return l; const f = l.split('|'); f[11] = 'D'; return f.join('|'); }).join('\r');
  const v = parse('HL7V2', del(simVitalHL7({ patient }).raw));
  const { used, skipped } = toVitalBody(v, []);
  assert.equal(used.length, 0);
  assert.ok(skipped.length > 0);
  const l = parse(null, del(simLabHL7({ patient, order }).raw));
  assert.equal(toResults(l, [], order.items).results.length, 0);
  const f = parse('FHIR', { resourceType: 'Observation', status: 'entered-in-error', code: { coding: [{ system: 'http://loinc.org', code: '8867-4' }] }, valueQuantity: { value: 80, code: '/min' } });
  assert.equal(toVitalBody(f, []).used.length, 0);
});
