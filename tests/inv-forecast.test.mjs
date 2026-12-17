import test from 'node:test';
import assert from 'node:assert/strict';
import { clusterOf, forecast, outbreakSignal, drugNeed, weekStart, weekSeries, addWeeks, trendPct, CLUSTERS } from '../lib/inv-forecast.js';

test('klaster ICD-10: dengue, diare, ISPA, influenza didahulukan dari ISPA, diabetes; kode asing → null', () => {
  assert.equal(clusterOf('A90'), 'DBD'); assert.equal(clusterOf('a91.1'), 'DBD');
  assert.equal(clusterOf('A09'), 'DIARE'); assert.equal(clusterOf('J10.1'), 'INFLUENZA'); assert.equal(clusterOf('J18.9'), 'ISPA'); assert.equal(clusterOf('J03'), 'ISPA');
  assert.equal(clusterOf('E11.9'), 'DM'); assert.equal(clusterOf('I10'), 'HIPERTENSI'); assert.equal(clusterOf('U07.1'), 'INFLUENZA');
  assert.equal(clusterOf('Z00'), null); assert.equal(clusterOf(''), null); assert.equal(clusterOf('xx'), null);
  assert.ok(CLUSTERS.every(c => c.ranges.every(([a, b]) => a <= b)));
});
test('deret datar → ramalan datar; interval tidak negatif dan melebar', () => {
  const f = forecast(Array(20).fill(10), 4);
  assert.ok(f.forecast.every(x => Math.abs(x.mid - 10) < 0.6));
  assert.ok(f.forecast.every(x => x.lo >= 0 && x.hi >= x.mid && x.mid >= x.lo));
});
test('deret naik → ramalan naik (Holt)', () => {
  const y = Array.from({ length: 24 }, (_, i) => 10 + 2 * i);
  const f = forecast(y, 4);
  assert.equal(f.method, 'HOLT'); assert.ok(f.forecast[0].mid > 50); assert.ok(f.forecast[3].mid > f.forecast[0].mid);
});
test('data pendek memakai rata-rata/SES, bukan tren', () => {
  assert.equal(forecast([5, 6], 3).method, 'MEAN'); assert.equal(forecast([5, 6, 7, 8, 7], 2).method, 'SES');
});
test('musiman (periode 4) terdeteksi dan puncaknya diramalkan', () => {
  const pat = [10, 30, 10, 5]; const y = Array.from({ length: 16 }, (_, i) => pat[i % 4]);
  const f = forecast(y, 4, { period: 4 });
  assert.equal(f.method, 'HW');
  const mids = f.forecast.map(x => x.mid);
  assert.equal(mids.indexOf(Math.max(...mids)), 1);                      // minggu ke-2 setelah data = puncak (30)
  assert.ok(mids[1] > 20 && mids[3] < 12);
});
test('sinyal lonjakan: normal, waspada, siaga; data kurang → na', () => {
  const base = [6, 5, 7, 6, 5, 6, 7, 6];
  assert.equal(outbreakSignal([...base, 6, 7]).level, 'normal');
  assert.equal(outbreakSignal([...base, 14, 15]).level, 'alert');
  assert.equal(outbreakSignal([...base, 10, 10]).level, 'watch');
  assert.equal(outbreakSignal([1, 2, 3]).level, 'na');
  assert.equal(outbreakSignal([0, 0, 0, 0, 0, 0, 1, 2]).level, 'normal');   // kasus kecil tidak memicu alarm
});
test('kebutuhan obat = kasus ramalan × obat per kasus; cakupan minggu dan kekurangan', () => {
  const n = drugNeed([10, 12, 14, 14], 3, 100);
  assert.equal(n.need, 150); assert.equal(n.weekly, 37.5); assert.equal(n.weeks_cover, 2.7); assert.equal(n.short, 50);
  assert.equal(drugNeed([0, 0], 3, 10).weeks_cover, null); assert.equal(drugNeed([5], 1, 100).short, 0);
});
test('minggu mulai Senin dan deret terisi nol', () => {
  assert.equal(weekStart('2026-12-17'), '2026-12-14'); assert.equal(weekStart('2026-12-14'), '2026-12-14'); assert.equal(weekStart('2026-12-20'), '2026-12-14');
  const s = weekSeries(new Map([['2026-12-07', 4]]), '2026-12-14', 3);
  assert.deepEqual(s, [{ wk: '2026-11-30', n: 0 }, { wk: '2026-12-07', n: 4 }, { wk: '2026-12-14', n: 0 }]);
  assert.equal(addWeeks('2026-12-14', 2), '2026-12-28');
  assert.equal(trendPct([1, 1, 1, 1, 2, 2, 2, 2]), 100); assert.equal(trendPct([1, 2]), null);
});
