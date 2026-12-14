// Uji keselamatan resep berbasis kondisi pasien (temuan Tinggi uji 15 kasus: kasus 4, 5, 6, 8, 11). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { patientAlerts, egfrCkdEpi2021 } from '../lib/rx-safety.js';
import { parseSigna } from '../lib/signa.js';

const codes = (items, ctx) => patientAlerts(items, ctx).map(a => `${a.code}:${a.level}`);

test('kasus 5: captopril pada kehamilan → bahaya', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Captopril 25 mg', atc: 'C09AA01', daily: 75, daily_uom: 'mg' }], { age: 29, pregnant: 'diagnosa O14.1' }), ['PREGNANCY:danger']);
});
test('kasus 6: metformin dengan kreatinin 3,4 (eGFR < 30) → bahaya', () => {
  const egfr = egfrCkdEpi2021(3.4, 66, 'male');
  assert.ok(egfr < 30, `eGFR ${egfr}`);
  assert.deepEqual(codes([{ idx: 0, name: 'Metformin 500 mg', atc: 'A10BA02', daily: 1500, daily_uom: 'mg' }], { age: 66, egfr, egfr_src: 'uji' }), ['RENAL:danger']);
});
test('eGFR CKD-EPI 2021 sesuai nilai rujukan (perempuan 50 th, kreatinin 1,0 → ±69)', () => {
  assert.ok(Math.abs(egfrCkdEpi2021(1.0, 50, 'female') - 69) <= 1);
});
test('kasus 4: parasetamol 1.500 mg/hari untuk anak 13 kg → bahaya (115 mg/kgBB)', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Paracetamol 500 mg', atc: 'N02BE01', daily: 1500, daily_uom: 'mg' }], { age: 3, weight: 13 }), ['PEDIATRIC_DOSE:danger']);
});
test('anak: dosis sesuai kgBB tidak memicu alert; BB kosong → minta BB', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Paracetamol', atc: 'N02BE01', daily: 600, daily_uom: 'mg' }], { age: 3, weight: 13 }), []);
  assert.deepEqual(codes([{ idx: 0, name: 'Paracetamol', atc: 'N02BE01', daily: 600, daily_uom: 'mg' }], { age: 3 }), ['PEDIATRIC_WEIGHT:warn']);
});
test('kasus 4: siprofloksasin pada anak 3 th → peringatan + dosis per kgBB', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Ciprofloxacin 500 mg', atc: 'J01MA02', daily: 1000, daily_uom: 'mg' }], { age: 3, weight: 13 }), ['PEDIATRIC_AVOID:warn', 'PEDIATRIC_DOSE:danger']);
});
test('kasus 11: ketorolak 90 mg/hari pada 82 th → bahaya; 30 mg/hari → peringatan', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Ketorolac', atc: 'M01AB15', daily: 90, daily_uom: 'mg' }], { age: 82 }), ['GERIATRIC:danger']);
  assert.deepEqual(codes([{ idx: 0, name: 'Ketorolac', atc: 'M01AB15', daily: 30, daily_uom: 'mg' }], { age: 82 }), ['GERIATRIC:warn']);
});
test('kasus 8: insulin "3 x 10 IU" terbaca 30 U/hari dan ditandai high alert', () => {
  const sig = parseSigna('3 x 10 IU SC');
  assert.equal(sig.perDay, 30); assert.equal(sig.per, 10); assert.equal(sig.doseUom, 'U');
  assert.deepEqual(codes([{ idx: 0, name: 'Insulin aspart', atc: 'A10AB05', daily: 30, daily_uom: 'U', high_alert: true, sig }], { age: 45 }), ['HIGH_ALERT:warn']);
});
test('signa lama tetap terbaca (3 x 1, 1-0-1, tiap 8 jam)', () => {
  assert.equal(parseSigna('3 x 1').perDay, 3);
  assert.equal(parseSigna('1-0-1').perDay, 2);
  assert.equal(parseSigna('2 tab tiap 6 jam').perDay, 8);
  assert.equal(parseSigna('3 x 1').doseUom, undefined);
});
test('pasien dewasa tanpa kondisi khusus → tanpa alert', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Captopril', atc: 'C09AA01', daily: 75, daily_uom: 'mg' }], { age: 40, egfr: 95 }), []);
});
test('metformin pada eGFR 30–44: > 1.000 mg/hari → bahaya, ≤ 1.000 mg → peringatan', () => {
  const it = daily => [{ idx: 0, name: 'Metformin 500 mg', atc: 'A10BA02', daily, daily_uom: 'mg' }];
  assert.deepEqual(codes(it(1500), { age: 60, egfr: 38, egfr_src: 'uji' }), ['RENAL:danger']);
  assert.deepEqual(codes(it(1000), { age: 60, egfr: 38, egfr_src: 'uji' }), ['RENAL:warn']);
});
test('metformin 2 g/hari (satuan gram) pada eGFR 38 tetap bahaya', () => {
  assert.deepEqual(codes([{ idx: 0, name: 'Metformin', atc: 'A10BA02', daily: 2, daily_uom: 'g' }], { age: 60, egfr: 38, egfr_src: 'uji' }), ['RENAL:danger']);
});
