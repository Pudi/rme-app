import test from 'node:test';
import assert from 'node:assert/strict';
import { ruleMatches, mismatch, sortRules, pickRule, resolveDepo, trace, buildUniverse, coverage, cleanRule, describeRule, specificity, toList, normCtx } from '../lib/inv-depo-calc.js';

/* Depo bayangan (Farmasi 1/3/5/11 sesuai contoh Pak Pudi) */
const D = { f1: { id: 'd1', code: 'F1' }, f3: { id: 'd3', code: 'F3' }, f5: { id: 'd5', code: 'F5' }, f11: { id: 'd11', code: 'F11' }, onk: { id: 'dk', code: 'ONK' } };
const depoById = new Map(Object.values(D).map(d => [d.id, d])), depoByCode = new Map(Object.values(D).map(d => [d.code, d]));
const R = (o) => ({ id: o.name, priority: 50, klass: '', line: '', payer: '', clinic: '', ward: '', chemo: '', is_active: true, ...o });
const RULES = [
  R({ name: 'IGD semua', priority: 10, klass: 'EMER', depo_id: 'd3' }),
  R({ name: 'RWJ eksekutif', priority: 20, klass: 'AMB', line: 'EKSEKUTIF', depo_id: 'd11' }),
  R({ name: 'RWJ reguler BPJS', priority: 30, klass: 'AMB', line: 'REGULER', payer: 'JKN', depo_id: 'd5' }),
  R({ name: 'RWJ reguler umum', priority: 30, klass: 'AMB', line: 'REGULER', payer: 'UMUM,ASURANSI,KSO', depo_id: 'd1' }),
];
const ctx = o => ({ klass: 'AMB', line: 'reguler', payer_group: 'umum', payer_code: 'UMUM', clinic: 'INT', ward: '', chemo: false, ...o });
const via = (c, rules = RULES, routing = {}) => resolveDepo({ rules, routing, ctx: c, depoById, depoByCode });

test('contoh Pudi: IGD → F3, reguler umum → F1, reguler BPJS → F5, eksekutif → F11', () => {
  assert.equal(via(ctx({ klass: 'EMER', line: 'igd', clinic: 'IGD' })).depo.code, 'F3');
  assert.equal(via(ctx({ klass: 'EMER', line: 'igd', payer_group: 'jkn', payer_code: 'BPJS' })).depo.code, 'F3'); // semua penjamin di IGD
  assert.equal(via(ctx({})).depo.code, 'F1');
  assert.equal(via(ctx({ payer_group: 'jkn', payer_code: 'BPJS' })).depo.code, 'F5');
  assert.equal(via(ctx({ line: 'eksekutif', clinic: 'EKS-INT', payer_group: 'jkn', payer_code: 'BPJS' })).depo.code, 'F11'); // eksekutif tidak dibedakan penjamin
  assert.equal(via(ctx({ payer_group: 'asuransi', payer_code: 'ASURANSI' })).depo.code, 'F1');
});

test('tidak ada aturan cocok → depo bawaan jenis kunjungan, lalu kosong', () => {
  const inpatient = ctx({ klass: 'IMP', line: '', clinic: '', ward: 'A1' });
  assert.deepEqual(via(inpatient), { depo: null, via: null, rule: null });
  const r = via(inpatient, RULES, { IMP: 'F1' });
  assert.equal(r.depo.code, 'F1'); assert.equal(r.via, 'routing');
  assert.equal(via(inpatient, [], { IMP: 'KODE-TIDAK-ADA' }).depo, null);
  assert.equal(via(ctx({}), [], { AMB: 'F5' }).via, 'routing');
});

test('aturan menang menurut prioritas, lalu kekhususan', () => {
  const rules = [R({ name: 'umum luas', priority: 50, klass: 'AMB', depo_id: 'd1' }), R({ name: 'poli khusus', priority: 50, klass: 'AMB', clinic: 'INT', depo_id: 'd5' })];
  assert.equal(pickRule(rules, ctx({})).name, 'poli khusus');           // prioritas sama → lebih spesifik
  assert.equal(pickRule(rules, ctx({ clinic: 'ANA' })).name, 'umum luas');
  const top = [...rules, R({ name: 'paling atas', priority: 1, depo_id: 'd3' })];
  assert.equal(pickRule(top, ctx({})).name, 'paling atas');
  assert.deepEqual(sortRules(top).map(r => r.name), ['paling atas', 'poli khusus', 'umum luas']);
  assert.equal(specificity(rules[1]), 2);
});

test('penjamin bisa berupa kelompok atau kode; poli & ruang rawat', () => {
  const byCode = R({ name: 'kode', payer: 'PERUSAHAAN', depo_id: 'd1' });
  assert.equal(ruleMatches(byCode, ctx({ payer_group: 'kso', payer_code: 'PERUSAHAAN' })), true);
  assert.equal(ruleMatches(byCode, ctx({ payer_group: 'kso', payer_code: 'KSO' })), false);
  const ward = R({ name: 'bangsal', klass: 'IMP', ward: 'ICU,HCU', depo_id: 'd3' });
  assert.equal(ruleMatches(ward, ctx({ klass: 'IMP', ward: 'icu' })), true);
  assert.equal(ruleMatches(ward, ctx({ klass: 'IMP', ward: 'A1' })), false);
  assert.equal(ruleMatches(R({ name: 'poli', clinic: 'INT, ANA', depo_id: 'd1' }), ctx({ clinic: 'ANA' })), true);
});

test('sitostatika: chemo yes / no / semua; aturan nonaktif dilewati', () => {
  const rules = [R({ name: 'onk', priority: 5, chemo: 'yes', depo_id: 'dk' }), R({ name: 'rwj', priority: 20, klass: 'AMB', chemo: 'no', depo_id: 'd1' })];
  assert.equal(via(ctx({ chemo: true }), rules).depo.code, 'ONK');
  assert.equal(via(ctx({ chemo: false }), rules).depo.code, 'F1');
  assert.deepEqual(mismatch(rules[0], ctx({ chemo: false })), ['hanya untuk sitostatika']);
  const off = [R({ name: 'mati', priority: 1, is_active: false, depo_id: 'd3' }), R({ name: 'hidup', priority: 2, depo_id: 'd1' })];
  assert.equal(via(ctx({}), off).depo.code, 'F1');
});

test('aturan menuju depo nonaktif/tak dikenal diabaikan', () => {
  const rules = [R({ name: 'hantu', priority: 1, depo_id: 'tidak-ada' }), R({ name: 'ok', priority: 2, depo_id: 'd1' })];
  assert.equal(via(ctx({}), rules).depo.code, 'F1');
});

test('jejak simulator menjelaskan alasan dilewati dan pemenang', () => {
  const t = trace(RULES, ctx({ payer_group: 'jkn', payer_code: 'BPJS' }));
  assert.deepEqual(t.map(x => [x.name, x.win]), [['IGD semua', false], ['RWJ eksekutif', false], ['RWJ reguler BPJS', true], ['RWJ reguler umum', false]]);
  assert.match(t[0].why[0], /Jenis kunjungan/); assert.match(t[1].why[0], /Jalur layanan/); assert.match(t[3].why[0], /Penjamin/);
  assert.equal(t[2].match, true);
});

test('pemeriksa cakupan: temukan kombinasi tanpa depo dan aturan tak terpakai', () => {
  const universe = buildUniverse({
    clinics: [{ code: 'IGD', line: 'igd' }, { code: 'INT', line: 'reguler' }, { code: 'EKS-INT', line: 'eksekutif' }],
    wards: [{ code: 'A1' }], payers: [{ code: 'UMUM', group: 'umum' }, { code: 'BPJS', group: 'jkn' }, { code: 'KSO', group: 'kso' }] });
  assert.equal(universe.length, 12);
  const rules = [...RULES, R({ name: 'tertutup', priority: 90, klass: 'EMER', depo_id: 'd1' })];
  const c = coverage({ rules, routing: {}, universe, depoById, depoByCode });
  assert.equal(c.total, 12); assert.equal(c.covered, 9);                 // rawat inap (3 kombinasi) belum ada depo
  const imp = c.cells.filter(x => x.klass === 'IMP');
  assert.equal(imp.length, 3); assert.ok(imp.every(x => x.covered === 0 && x.uncovered[0] === 'A1'));
  assert.deepEqual(c.unused, ['tertutup']);                              // selalu kalah dari "IGD semua"
  assert.equal(c.hits['RWJ reguler BPJS'], 1);
  const c2 = coverage({ rules, routing: { IMP: 'F1' }, universe, depoById, depoByCode });
  assert.equal(c2.covered, 12);                                          // depo cadangan menutup rawat inap
  assert.deepEqual(c2.cells.find(x => x.klass === 'IMP').via, ['routing']);
});

test('validasi masukan aturan', () => {
  assert.equal(cleanRule({ name: '', priority: 10 }).ok, false);
  assert.equal(cleanRule({ name: 'x', priority: 0 }).ok, false);
  assert.equal(cleanRule({ name: 'x', priority: 10, klass: 'XYZ' }).field, 'klass');
  assert.equal(cleanRule({ name: 'x', priority: 10, line: 'vip' }).field, 'line');
  const ok = cleanRule({ name: ' Aturan ', priority: '15', klass: 'amb, emer', line: 'reguler', payer: 'jkn ,jkn', chemo: 'maybe' });
  assert.equal(ok.ok, true); assert.deepEqual(ok.value, { name: 'Aturan', priority: 15, klass: 'AMB,EMER', line: 'REGULER', payer: 'JKN', clinic: '', ward: '', chemo: '', note: '' });
});

test('ringkasan aturan & normalisasi', () => {
  assert.equal(describeRule(RULES[2], {}), 'Rawat jalan · Reguler (poli spesialis) · penjamin BPJS Kesehatan (JKN)');
  assert.equal(describeRule(R({ name: 'x', depo_id: 'd1' })), 'Semua resep');
  assert.deepEqual(toList(' a, b;a  c '), ['A', 'B', 'C']);
  assert.equal(normCtx({ chemo: 1 }).chemo, true);
});
