import test from 'node:test';
import assert from 'node:assert/strict';
import { edTier, monthsLeft, fefoPlan, evaluateReceiptLine, threeWayMatch, parRequest, weightedAvg, stdev, zScore, serviceLevel, reorderCalc, abcClassify, vendorScore, rankVendors, splitOrder, fornasStatus, tallManSuggest, tallManParts, binCompare, INV_DEFAULTS, lineTotal } from '../lib/inv-calc.js';

const NOW = new Date('2026-12-17T00:00:00Z');

test('ED bertingkat 12/6/3 bulan dan kedaluwarsa', () => {
  assert.equal(edTier('2026-12-16', NOW).key, 'EXPIRED');
  assert.equal(edTier('2027-02-17', NOW).key, 'ED3');      // 2 bulan
  assert.equal(edTier('2027-03-17', NOW).key, 'ED3');      // tepat 3 bulan
  assert.equal(edTier('2027-05-01', NOW).key, 'ED6');
  assert.equal(edTier('2027-12-01', NOW).key, 'ED12');
  assert.equal(edTier('2028-06-01', NOW).key, 'OK');
  assert.equal(monthsLeft('2028-12-17', NOW), 24);
  assert.equal(monthsLeft('2028-12-16', NOW), 23);
});

test('FEFO: ED terdekat dulu, seri terima tertua jika ED sama, lewati karantina/kedaluwarsa', () => {
  const rows = [
    { batch_id: 'b3', expiry: '2028-01-01', received_at: '2026-01-01', qty: 10, status: 'RELEASED' },
    { batch_id: 'b1', expiry: '2027-06-30', received_at: '2026-03-01', qty: 5, status: 'RELEASED' },
    { batch_id: 'b2', expiry: '2027-06-30', received_at: '2026-02-01', qty: 4, status: 'RELEASED' },
    { batch_id: 'bq', expiry: '2027-01-30', received_at: '2026-02-01', qty: 99, status: 'QUARANTINE' },
    { batch_id: 'bx', expiry: '2026-12-01', received_at: '2026-02-01', qty: 99, status: 'RELEASED' },
  ];
  const p = fefoPlan(rows, 12, { now: NOW });
  assert.deepEqual(p.picks.map(x => [x.batch_id, x.qty]), [['b2', 4], ['b1', 5], ['b3', 3]]);
  assert.equal(p.short, 0);
  const s = fefoPlan(rows, 30, { now: NOW });
  assert.equal(s.short, 11); assert.equal(s.available, 19);
});

test('FEFO untuk distribusi reguler tidak mengambil batch ≤ 3 bulan (near-ED), pelayanan pasien tetap boleh', () => {
  const rows = [{ batch_id: 'near', expiry: '2027-02-01', qty: 5, status: 'RELEASED' }, { batch_id: 'ok', expiry: '2028-06-01', qty: 5, status: 'RELEASED' }];
  assert.deepEqual(fefoPlan(rows, 3, { now: NOW, forTransfer: true }).picks.map(x => x.batch_id), ['ok']);
  assert.deepEqual(fefoPlan(rows, 3, { now: NOW }).picks.map(x => x.batch_id), ['near']);
});

test('penerimaan: batch & ED wajib, kedaluwarsa ditolak, rantai dingin → karantina', () => {
  const ok = evaluateReceiptLine({ batch_no: 'A1', expiry: '2029-01-01', qty: 5 }, {}, INV_DEFAULTS, NOW);
  assert.equal(ok.disposition, 'RELEASED'); assert.deepEqual(ok.errors, []);
  const nb = evaluateReceiptLine({ batch_no: ' ', expiry: '', qty: 5 }, {}, INV_DEFAULTS, NOW);
  assert.equal(nb.disposition, null); assert.deepEqual(nb.errors.map(e => e.field), ['batch_no', 'expiry']);
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2026-01-01', qty: 1 }, {}, INV_DEFAULTS, NOW).errors[0].field, 'expiry');
  const cold = { cold_chain: true };
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2029-01-01', qty: 1 }, cold, INV_DEFAULTS, NOW).errors[0].field, 'temp_c');
  const ex = evaluateReceiptLine({ batch_no: 'A', expiry: '2029-01-01', qty: 1, temp_c: 11.4 }, cold, INV_DEFAULTS, NOW);
  assert.equal(ex.disposition, 'QUARANTINE'); assert.match(ex.reasons[0], /11.4/);
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2029-01-01', qty: 1, temp_c: 5 }, cold, INV_DEFAULTS, NOW).disposition, 'RELEASED');
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2029-01-01', qty: 1, pack_ok: false }, {}, INV_DEFAULTS, NOW).disposition, 'QUARANTINE');
  // sisa ED kurang dari minimal 24 bulan → selisih → karantina menunggu keputusan
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2027-12-01', qty: 1 }, {}, INV_DEFAULTS, NOW).disposition, 'QUARANTINE');
  assert.equal(evaluateReceiptLine({ batch_no: 'A', expiry: '2027-12-01', qty: 1 }, { shelf_min_months: 6 }, INV_DEFAULTS, NOW).disposition, 'RELEASED');
});

test('three-way matching: PO ↔ faktur ↔ fisik', () => {
  const po = { qty: 100, qty_received: 40, unit_price: 1000, discount_pct: 5 };
  assert.equal(threeWayMatch({ qty: 60, unit_price: 1000, discount_pct: 5 }, po).status, 'MATCH');
  assert.equal(threeWayMatch({ qty: 30, unit_price: 1000, discount_pct: 5 }, po).status, 'MATCH'); // kirim parsial wajar
  assert.deepEqual(threeWayMatch({ qty: 70, unit_price: 1000, discount_pct: 5 }, po).variances.map(v => v.field), ['qty_over']);
  assert.deepEqual(threeWayMatch({ qty: 60, unit_price: 1100, discount_pct: 5 }, po).variances.map(v => v.field), ['price']);
  assert.deepEqual(threeWayMatch({ qty: 60, unit_price: 1000, discount_pct: 0 }, po).variances.map(v => v.field), ['discount']);
  assert.deepEqual(threeWayMatch({ qty: 55, qty_invoice: 60, unit_price: 1000, discount_pct: 5 }, po).variances.map(v => v.field), ['qty_invoice']);
  assert.equal(threeWayMatch({ qty: 5, unit_price: 1, discount_pct: 0 }, null).status, 'MATCH'); // tanpa PO: tidak ada pembanding
  assert.equal(lineTotal({ qty: 10, unit_price: 1000, discount_pct: 10 }), 9000);
});

test('permintaan otomatis par level', () => {
  assert.equal(parRequest(3, 10, 50), 47);
  assert.equal(parRequest(11, 10, 50), 0);
  assert.equal(parRequest(10, 10, 50), 40);
  assert.equal(parRequest(0, 0, 0), 0);
});

test('Z-score tingkat layanan (V-A 99,5% ≈ 2,58)', () => {
  assert.ok(Math.abs(zScore(0.995) - 2.5758) < 0.01);
  assert.ok(Math.abs(zScore(0.95) - 1.645) < 0.01);
  assert.ok(Math.abs(zScore(0.5)) < 0.001);
  assert.equal(serviceLevel('V', 'A'), 0.995);
  assert.equal(serviceLevel('N', 'C'), 0.8);
});

test('rata-rata bergerak berbobot memihak hari terbaru; stdev sampel', () => {
  assert.equal(weightedAvg([]), 0);
  assert.equal(weightedAvg([5, 5, 5]), 5);
  assert.ok(weightedAvg([0, 0, 10]) > 10 / 3);
  assert.ok(Math.abs(stdev([2, 4, 4, 4, 5, 5, 7, 9]) - 2.138) < 0.01);
  assert.equal(stdev([5]), 0);
});

test('ROP dinamis = d×LT + Z×√(LT·σD² + d²·σLT²); pemicu & jumlah pesan', () => {
  const daily = Array.from({ length: 30 }, (_, i) => (i % 2 ? 12 : 8)); // rata ~10
  const r = reorderCalc({ daily, lead: [6, 8, 7, 7], ven: 'V', abc: 'A', onHand: 50, onOrder: 0, reserved: 5 });
  assert.ok(r.d_avg > 9.5 && r.d_avg < 10.5);
  assert.equal(r.lt_avg, 7); assert.equal(r.service, 0.995);
  const expectedSs = r.z * Math.sqrt(r.lt_avg * r.sigma_d ** 2 + r.d_avg ** 2 * r.sigma_lt ** 2);
  assert.ok(Math.abs(r.safety - expectedSs) < 0.1);
  assert.ok(Math.abs(r.rop - (r.d_avg * r.lt_avg + r.safety)) < 0.1);
  assert.equal(r.trigger, true); assert.ok(r.suggest > 0);
  const enough = reorderCalc({ daily, lead: [7], ven: 'E', abc: 'C', onHand: 1000, onOrder: 0, reserved: 0 });
  assert.equal(enough.trigger, false); assert.equal(enough.suggest, 0);
  const none = reorderCalc({ daily: [0, 0, 0], onHand: 0 });
  assert.equal(none.suggest, 0); // tidak ada pemakaian → tidak memesan
  const pack = reorderCalc({ daily, lead: [7], onHand: 0, packSize: 50 });
  assert.equal(pack.suggest % 50, 0);
  const onOrder = reorderCalc({ daily, lead: [7], ven: 'V', abc: 'A', onHand: 0, onOrder: 5000 });
  assert.equal(onOrder.trigger, false);
});

test('ABC Pareto 70/90 (item yang melintasi batas ikut kelas yang sedang berjalan)', () => {
  const rows = [{ id: 'a', value: 600 }, { id: 'b', value: 200 }, { id: 'c', value: 100 }, { id: 'd', value: 60 }, { id: 'e', value: 40 }, { id: 'z', value: 0 }];
  assert.deepEqual(abcClassify(rows), { a: 'A', b: 'A', c: 'B', d: 'C', e: 'C', z: 'C' });
  assert.deepEqual(abcClassify([]), {});
});

test('skor PBF berbobot 30/25/20/15/10 dan peringkat', () => {
  const best = vendorScore({ on_time_rate: 1, fill_rate: 1, avg_shelf_months: 30, reject_rate: 0, excursion_rate: 0, price_index: 1, pay_term_days: 60, license_valid: true, cdob_valid: true, tax_invoice_rate: 1, n_deliveries: 10 });
  assert.equal(best.score, 100);
  const mid = vendorScore({ on_time_rate: 0.5, fill_rate: 0.8, avg_shelf_months: 12, price_index: 0.9, pay_term_days: 30, license_valid: true, cdob_valid: false, tax_invoice_rate: 1, n_deliveries: 4 });
  assert.ok(mid.score < best.score && mid.score > 40);
  assert.equal(mid.parts.lead, 50);
  const fresh = vendorScore({ n_deliveries: 0, license_valid: true, cdob_valid: true });
  assert.equal(fresh.thin, true);
  const r = rankVendors([{ supplier_id: 'x', ...mid }, { supplier_id: 'y', ...best }]);
  assert.deepEqual(r.map(v => [v.supplier_id, v.rank]), [['y', 1], ['x', 2]]);
});

test('split-order ke peringkat berikutnya bila kapasitas PBF utama tidak cukup', () => {
  const ranked = [{ supplier_id: 's1' }, { supplier_id: 's2' }, { supplier_id: 's3' }];
  assert.deepEqual(splitOrder(100, ranked, { s1: 60, s2: 30 }), { lines: [{ supplier_id: 's1', qty: 60 }, { supplier_id: 's2', qty: 30 }, { supplier_id: 's3', qty: 10 }], unmet: 0 });
  assert.equal(splitOrder(100, ranked, { s1: 10, s2: 10, s3: 10 }).unmet, 70);
  assert.deepEqual(splitOrder(5, ranked).lines, [{ supplier_id: 's1', qty: 5 }]);
});

test('status Fornas hijau / kuning / merah', () => {
  assert.equal(fornasStatus({ fornas: false }).key, 'MERAH');
  assert.equal(fornasStatus({ fornas: true, restriction: 'Hanya untuk DM tipe 2' }).key, 'KUNING');
  assert.equal(fornasStatus({ fornas: true, ekatalog_code: 'EK-1' }).key, 'HIJAU');
  assert.equal(fornasStatus({ fornas: true }).note, true);
});

test('Tall Man Lettering: saran nama & pemecahan huruf kapital', () => {
  assert.equal(tallManSuggest('Hydroxyzine 25 mg'), 'hydrOXYzine 25 mg');
  assert.equal(tallManSuggest('Prednisolone 5 mg'), 'prednisoLONE 5 mg');
  assert.equal(tallManSuggest('Paracetamol'), null);
  assert.deepEqual(tallManParts('hydrOXYzine').map(p => [p.t, p.up]), [['hydr', false], ['OXY', true], ['zine', false]]);
});

test('urutan rak alfanumerik untuk picking list', () => {
  const list = ['A-2-10', 'A-2-3', '', 'B-1-1', 'A-1-1'].sort(binCompare);
  assert.deepEqual(list, ['A-1-1', 'A-2-3', 'A-2-10', 'B-1-1', '']);
});
