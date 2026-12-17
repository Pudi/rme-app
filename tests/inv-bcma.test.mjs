import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateScan } from '../lib/inv-bcma-calc.js';
import { rxItemCode, parseRxItemCode } from '../lib/inv-qr.js';

const info = { encounter_number: 'EN-2026-0001', mrn: 'RM0001234', rx_number: 'RX-UI-ABC12', seq: 2, racik_no: null, name: 'Amoksisilin 500 mg', patient_id: 'p1' };
const ok = (over = {}) => evaluateScan(info, { patient: 'EN-2026-0001', labelRaw: rxItemCode('RX-UI-ABC12', 2), label: parseRxItemCode(rxItemCode('RX-UI-ABC12', 2)), labelOwner: 'p1', labelItem: { name: info.name, racik_no: null }, batches: [{ batch_no: 'B1', expiry: '2027-06-01', expired: false, recall: false }], ...over });

test('pasien dan obat cocok → ok', () => { const r = ok(); assert.equal(r.ok, true); assert.deepEqual(r.checks, { pasien: true, obat: true }); assert.deepEqual(r.problems, []); });
test('gelang boleh berisi nomor episode atau No. RM (tanpa tanda baca / dengan nol di depan)', () => {
  assert.equal(ok({ patient: 'en 2026 0001' }).checks.pasien, true);
  assert.equal(ok({ patient: 'RM0001234' }).checks.pasien, true);
  assert.equal(ok({ patient: '0001234' }).checks.pasien, true);
});
test('gelang pasien lain → blokir', () => { const r = ok({ patient: 'EN-2026-0099' }); assert.equal(r.ok, false); assert.equal(r.checks.pasien, false); assert.equal(r.problems[0].code, 'BCMA-PATIENT'); });
test('belum memindai salah satu → blokir dengan pesan jelas', () => {
  assert.equal(ok({ patient: '' }).problems[0].code, 'BCMA-NOPAT');
  assert.equal(ok({ labelRaw: '', label: null }).problems[0].code, 'BCMA-NODRUG');
});
test('etiket rusak / bukan etiket farmasi', () => {
  assert.equal(ok({ labelRaw: 'F1.RX-UI-ABC12.2.ZZ', label: parseRxItemCode('F1.RX-UI-ABC12.2.ZZ') }).problems[0].code, 'BCMA-LABEL');
  assert.equal(ok({ labelRaw: 'hello', label: parseRxItemCode('hello') }).problems[0].code, 'BCMA-LABEL');
});
test('etiket pasien lain / resep lain / obat lain', () => {
  const other = rxItemCode('RX-UI-XYZ99', 1), pl = parseRxItemCode(other);
  assert.equal(ok({ labelRaw: other, label: pl, labelOwner: 'p2' }).problems[0].code, 'BCMA-OTHERPT');
  assert.equal(ok({ labelRaw: other, label: pl, labelOwner: 'p1' }).problems[0].code, 'BCMA-RX');
  const l3 = rxItemCode('RX-UI-ABC12', 3);
  const r = ok({ labelRaw: l3, label: parseRxItemCode(l3), labelItem: { name: 'Parasetamol', racik_no: null } });
  assert.equal(r.problems[0].code, 'BCMA-ITEM'); assert.match(r.problems[0].msg, /Parasetamol/); assert.equal(r.checks.obat, false);
});
test('racikan: etiket satu racikan cocok dengan semua komponen yang sama racik_no', () => {
  const racik = { ...info, racik_no: 1, seq: 4 }; const code = rxItemCode('RX-UI-ABC12', 3);
  const r = evaluateScan(racik, { patient: 'EN20260001', labelRaw: code, label: parseRxItemCode(code), labelOwner: 'p1', labelItem: { racik_no: 1, name: 'x' }, batches: [] });
  assert.equal(r.ok, true);
});
test('batch kedaluwarsa atau ditarik (recall) → blokir; tanpa catatan batch → hanya informasi', () => {
  assert.equal(ok({ batches: [{ batch_no: 'B1', expiry: '2026-01-01', expired: true, recall: false }] }).problems[0].code, 'BCMA-ED');
  const rc = ok({ batches: [{ batch_no: 'B2', expiry: '2027-01-01', expired: false, recall: true }] });
  assert.equal(rc.ok, false); assert.equal(rc.problems[0].code, 'BCMA-RECALL');
  const none = ok({ batches: [] }); assert.equal(none.ok, true); assert.equal(none.problems[0].level, 'info');
});
test('QR etiket: bolak-balik dan deteksi salah baca', () => {
  const c = rxItemCode('RX-UI-ABC12', 2);
  assert.deepEqual(parseRxItemCode(c), { number: 'RX-UI-ABC12', seq: 2 });
  assert.deepEqual(parseRxItemCode(c.toLowerCase()), { number: 'RX-UI-ABC12', seq: 2 });
  assert.equal(parseRxItemCode(c.replace('ABC12', 'ABC13')).error, 'checksum');
  assert.equal(parseRxItemCode('').error, 'format');
});
