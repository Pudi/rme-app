import test from 'node:test';
import assert from 'node:assert/strict';
import { budCalc, buildWorksheet, bsaMosteller, bsaDubois, USP_CAPS, STABILITY } from '../lib/inv-bud.js';

const T0 = new Date('2026-12-17T01:00:00Z');
test('BUD = yang paling awal antara batas USP dan stabilitas komponen', () => {
  const r = budCalc({ components: [{ name: 'Carboplatin 450 mg', kind: 'sitostatika' }, { name: 'NaCl 0,9%', kind: 'pelarut' }], storage: 'RT', facility: 'cat1', prepared_at: T0 });
  assert.equal(r.hours, 8); assert.equal(r.limiting, 'Carboplatin 450 mg'); assert.equal(r.bud.toISOString(), '2026-12-17T09:00:00.000Z'); assert.equal(r.ok, true);
  const c2 = budCalc({ components: [{ name: 'Cyclophosphamide 500 mg', kind: 'sitostatika' }], storage: 'RT', facility: 'cat2', prepared_at: T0 });
  assert.equal(c2.hours, 24); assert.equal(c2.limiting, 'Cyclophosphamide 500 mg');
  const cap = budCalc({ components: [{ name: 'Cyclophosphamide', kind: 'sitostatika' }], storage: 'RT', facility: 'cat1', prepared_at: T0 });
  assert.equal(cap.hours, 12); assert.match(cap.limiting, /USP/);       // batas USP lebih ketat dari stabilitas obat
});
test('beberapa komponen: terpendek yang menang; lemari es', () => {
  const r = budCalc({ components: [{ name: 'Doxorubicin', kind: 'sitostatika' }, { name: 'Cyclophosphamide', kind: 'sitostatika' }], storage: 'FRIDGE', facility: 'cat2', prepared_at: T0 });
  assert.equal(r.hours, 48); assert.equal(r.limiting, 'Doxorubicin'); assert.equal(r.light, true);
});
test('obat yang tak boleh didinginkan memblokir usulan lemari es', () => {
  const r = budCalc({ components: [{ name: 'Cisplatin 50 mg', kind: 'sitostatika' }], storage: 'FRIDGE', facility: 'cat2', prepared_at: T0 });
  assert.equal(r.ok, false); assert.deepEqual(r.blocked, ['Cisplatin 50 mg']); assert.match(r.warning, /lemari es/);
  assert.equal(budCalc({ components: [{ name: 'Cisplatin 50 mg', kind: 'sitostatika' }], storage: 'RT', facility: 'cat2', prepared_at: T0 }).hours, 24);
});
test('obat tanpa data stabilitas → batas USP + peringatan; pelarut tidak dihitung', () => {
  const r = budCalc({ components: [{ name: 'Obat Baru XYZ', kind: 'sitostatika' }, { name: 'Dekstrosa 5%', kind: 'infus' }], storage: 'RT', facility: 'cat1', prepared_at: T0 });
  assert.equal(r.hours, USP_CAPS.cat1.RT); assert.deepEqual(r.unknown, ['Obat Baru XYZ']); assert.match(r.warning, /Tidak ada data stabilitas/);
});
test('tabel stabilitas konsisten', () => { assert.ok(STABILITY.every(s => s.re instanceof RegExp && (s.rt == null || s.rt > 0) && (s.fridge == null || s.fridge > 0))); assert.equal(new Set(STABILITY.map(s => s.key)).size, STABILITY.length); });

test('BSA Mosteller & DuBois', () => {
  assert.equal(Math.round(bsaMosteller(70, 170) * 1000) / 1000, 1.818); assert.equal(Math.round(bsaDubois(70, 170) * 1000) / 1000, 1.810);
  assert.equal(bsaMosteller(0, 170), null);
});
const S = { weight: 70, height: 170, bsa: 1.818, crcl: null, bsa_formula: 'mosteller' };
const dose = (o = {}) => ({ id: 'd1', name: 'Doxorubicin', phase: 'kemo', basis: 'm2', dose: 60, unit: 'mg', pct: 100, calc_dose: 109.08, final_dose: 109.08, ...o });
test('lembar kerja: BSA & dosis cocok → ok', () => {
  const w = buildWorksheet({ s: S, doses: [dose()], cfg: { bsa_cap: 2, dose_tolerance_pct: 5 } });
  assert.equal(w.ok, true); assert.equal(w.bsa.ok, true); assert.equal(w.bsa.expected, 1.818); assert.equal(w.doses[0].calc, 109.08);
});
test('lembar kerja: BSA tersimpan salah / dibatasi kap', () => {
  assert.equal(buildWorksheet({ s: { ...S, bsa: 1.95 }, doses: [], cfg: { bsa_cap: 2 } }).bsa.ok, false);
  const big = buildWorksheet({ s: { weight: 110, height: 185, bsa: 2, bsa_formula: 'mosteller' }, doses: [], cfg: { bsa_cap: 2 } });
  assert.equal(big.bsa.expected, 2); assert.equal(big.bsa.ok, true);                         // dibatasi 2,0 m² sesuai kebijakan
});
test('lembar kerja: dosis tersimpan ≠ rumus, penyimpangan dosis final, AUC dan data kurang', () => {
  const bad = buildWorksheet({ s: S, doses: [dose({ calc_dose: 150, final_dose: 150 })], cfg: { dose_tolerance_pct: 5 } });
  assert.equal(bad.ok, false); assert.match(bad.doses[0].issues[0], /hitung-ulang/);
  const dev = buildWorksheet({ s: S, doses: [dose({ pct: 80, final_dose: 109.08 })], cfg: { dose_tolerance_pct: 5 } });
  assert.match(dev.doses[0].issues.join(' '), /menyimpang/);
  const auc = buildWorksheet({ s: { ...S, crcl: 80 }, doses: [dose({ name: 'Carboplatin', basis: 'auc', dose: 5, unit: 'mg', calc_dose: 525, final_dose: 525 })], cfg: {} });
  assert.equal(auc.doses[0].calc, 525); assert.equal(auc.doses[0].ok, true);
  const missing = buildWorksheet({ s: { ...S, crcl: null }, doses: [dose({ basis: 'auc', dose: 5, calc_dose: 525, final_dose: 525 })], cfg: {} });
  assert.equal(missing.doses[0].ok, false); assert.match(missing.doses[0].issues[0], /tidak lengkap/);
});
test('dosis dengan persen pengurangan (80 %)', () => {
  const w = buildWorksheet({ s: S, doses: [dose({ pct: 80, final_dose: 87.26 })], cfg: {} });
  assert.equal(w.doses[0].ok, true);
});
