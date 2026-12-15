// Uji fungsi murni Laporan & Statistik (v0.92.0). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { ageGroup, icdIn, serviceIndicators, epiWeek, initials, monthOf, REPORTS, GROUPS, INM, AGE_GROUPS } from '../lib/report-const.js';

test('25 kelompok umur RL 4/5', () => {
  assert.equal(AGE_GROUPS.length, 25);
  assert.equal(ageGroup('2026-11-10', '2026-11-10'), 1);   // hari lahir → 1–23 jam
  assert.equal(ageGroup('2026-11-10', '2026-11-17'), 2);   // 7 hari
  assert.equal(ageGroup('2026-11-10', '2026-11-18'), 3);   // 8 hari
  assert.equal(ageGroup('2026-10-01', '2026-11-15'), 4);   // 1,5 bulan
  assert.equal(ageGroup('2026-06-01', '2026-11-15'), 5);   // 5 bulan
  assert.equal(ageGroup('2026-01-20', '2026-11-15'), 6);   // 9 bulan
  assert.equal(ageGroup('2024-11-16', '2026-11-15'), 7);   // 1 th
  assert.equal(ageGroup('2021-11-15', '2026-11-15'), 8);   // tepat 5 th
  assert.equal(ageGroup('1946-11-16', '2026-11-15'), 22);  // 79 th → 75–79 th
  assert.equal(ageGroup('1941-11-15', '2026-11-15'), 24);  // 85 th
  assert.equal(ageGroup(null, '2026-11-15'), null);
});
test('kelompok 75–79 & 80–84', () => {
  assert.equal(AGE_GROUPS[ageGroup('1947-01-01', '2026-11-15')], '75–79 th');
  assert.equal(AGE_GROUPS[ageGroup('1942-01-01', '2026-11-15')], '80–84 th');
});
test('pencocokan rentang ICD-10', () => {
  assert.ok(icdIn('J18.9', ['J12-J18']));
  assert.ok(!icdIn('J19', ['J12-J18']));
  assert.ok(icdIn('A06.0', ['A03', 'A06.0']));
  assert.ok(!icdIn('A06.1', ['A06.0']));
  assert.ok(icdIn('B20.1', ['B20-B24']));
  assert.ok(icdIn('c50.9', ['C00-C97']));
  assert.ok(!icdIn('', ['A09']));
});
test('indikator Barber-Johnson', () => {
  const r = serviceIndicators({ beds: 10, days: 30, patientDays: 240, discharges: 50, los: 230, deaths: 3, deaths48: 2 });
  assert.equal(r.bor, 80); assert.equal(r.alos, 4.6); assert.equal(r.toi, 1.2); assert.equal(r.bto, 5); assert.equal(r.ndr, 40); assert.equal(r.gdr, 60);
  assert.equal(serviceIndicators({ beds: 0, days: 30, patientDays: 0, discharges: 0, los: 0, deaths: 0, deaths48: 0 }).bor, null);
});
test('minggu epidemiologi ISO', () => {
  assert.deepEqual(epiWeek('2026-01-01'), { year: 2026, week: 1 });
  assert.deepEqual(epiWeek('2026-12-14'), { year: 2026, week: 51 });
  assert.deepEqual(epiWeek('2027-01-01'), { year: 2026, week: 53 });
});
test('inisial pasien & periode bulan', () => {
  assert.equal(initials('Tn. Budi Santoso'), 'B. S.');
  assert.equal(initials(''), '—');
  assert.equal(monthOf('2026-11-01', '2026-11-30'), '2026-11');
  assert.equal(monthOf('2026-11-01', '2026-11-29'), null);
  assert.equal(monthOf('2028-02-01', '2028-02-29'), '2028-02');
});
test('katalog: setiap laporan punya kelompok & status yang sah', () => {
  for (const r of REPORTS) { assert.ok(GROUPS[r.group], r.code); assert.ok(['verified', 'assumption'].includes(r.status), r.code); if (r.status === 'assumption') assert.ok(r.assume, r.code); }
  assert.equal(INM.length, 13);
});
