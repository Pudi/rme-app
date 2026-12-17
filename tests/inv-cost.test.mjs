import test from 'node:test';
import assert from 'node:assert/strict';
import { ABC_DEFAULTS, activityMinutes, rxCost, aggregate, mergeConsumption, mergeAbc, groupLabel } from '../lib/inv-cost-calc.js';

test('menit aktivitas: obat jadi vs racikan', () => {
  const a = activityMinutes([{ racik: false }, { racik: false }]);
  assert.equal(a.total, 2 + 2 * 1 + 0 + 2 * 0.5 + 2);  // telaah + siap + etiket + serah = 7
  const b = activityMinutes([{ racik: true }, { racik: false }]);
  assert.equal(b.total, 2 + 1 + 3 + 1 + 2);              // 9
  assert.equal(b.parts.compound_item, 3);
});
test('biaya resep = HPP + tenaga + tidak langsung; margin dari harga jual', () => {
  const r = rxCost([{ qty: 10, racik: false, cost: 5000, price: 800 }, { qty: 2, racik: false, cost: 3000, price: 2000 }], { ...ABC_DEFAULTS, labor_per_min: 1000, overhead_pct: 10 });
  assert.equal(r.cogs, 8000); assert.equal(r.minutes, 7); assert.equal(r.labor, 7000); assert.equal(r.overhead, 700); assert.equal(r.total, 15700);
  assert.equal(r.revenue, 12000); assert.equal(r.margin, -3700);
});
test('HPP sebagian tidak diketahui → dihitung dari yang diketahui, cakupan tercatat; harga jual parsial → tanpa margin', () => {
  const r = rxCost([{ qty: 1, cost: 1000, price: 100 }, { qty: 1, cost: null, price: null }]);
  assert.equal(r.cogs, 1000); assert.equal(r.cogs_known, 1); assert.equal(r.lines, 2); assert.equal(r.revenue, null); assert.equal(r.margin, null);
});
test('agregasi per kelompok', () => {
  const rows = [{ group: 'A', ...rxCost([{ qty: 1, cost: 1000, price: 3000 }]) }, { group: 'A', ...rxCost([{ qty: 1, cost: 3000, price: 9000 }]) }, { group: 'B', ...rxCost([{ qty: 1, cost: null }]) }];
  const g = aggregate(rows);
  assert.equal(g.length, 2); assert.equal(g[0].group, 'A'); assert.equal(g[0].n, 2); assert.equal(g[0].avg_cogs, 2000); assert.equal(g[0].cost_coverage, 100);
  assert.equal(g[1].cost_coverage, 0); assert.equal(g[1].avg_margin, null);
  assert.ok(g[0].labor_share > 0 && g[0].labor_share < 100);
});
test('pengaturan sebagian digabung dengan bawaan; label kelompok', () => {
  const c = mergeAbc({ labor_per_min: 1200, minutes: { review: 5 } });
  assert.equal(c.labor_per_min, 1200); assert.equal(c.minutes.review, 5); assert.equal(c.minutes.dispense, 2); assert.equal(c.overhead_pct, 20);
  assert.equal(groupLabel('EMER', true), 'IGD · ada racikan');
});
test('umpan konsumsi menggabungkan sumber dan menjumlah per hari', () => {
  const m = mergeConsumption([{ item_id: 'x', d: '2026-12-01', qty: 2 }], [{ item_id: 'x', d: '2026-12-01', qty: 3 }, { item_id: 'y', d: '2026-12-02', qty: 1 }], null);
  assert.equal(m.get('x').get('2026-12-01'), 5); assert.equal(m.get('y').get('2026-12-02'), 1);
});
