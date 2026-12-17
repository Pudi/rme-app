import test from 'node:test';
import assert from 'node:assert/strict';
import { newKey, keyHash, keyMatches, bearer, parseCells, buildJob, evaluateResult } from '../lib/inv-machine-calc.js';

test('kunci mesin: hanya hash yang cocok, kunci salah/kosong ditolak', () => {
  const k = newKey();
  assert.match(k.key, /^ihsm_/);
  assert.equal(k.hash, keyHash(k.key));
  assert.ok(keyMatches(k.key, k.hash));
  assert.ok(!keyMatches(k.key + 'x', k.hash));
  assert.ok(!keyMatches('', k.hash));
  assert.ok(!keyMatches(k.key, ''));
  assert.notEqual(newKey().key, k.key);
});
test('bearer: ambil kunci dari header', () => {
  assert.equal(bearer('Bearer ihsm_abcdefghijklmnopqrstuvwxyz'), 'ihsm_abcdefghijklmnopqrstuvwxyz');
  assert.equal(bearer('Basic abc'), '');
  assert.equal(bearer('Bearer pendek'), '');
  assert.equal(bearer(null), '');
});
test('parseCells: pemisah campuran, komentar, baris rusak dilaporkan', () => {
  const r = parseCells('# daftar\nPCT500;A-01\namox250, B-02\n\nrusak\nxx;' + 'y'.repeat(31));
  assert.deepEqual(r.rows, [{ code: 'PCT500', cell: 'A-01' }, { code: 'AMOX250', cell: 'B-02' }]);
  assert.deepEqual(r.bad, [5, 6]);
});
const machine = { code: 'ATDPS-1', kind: 'ATDPS' };
const items = [{ seq: 1, item_id: 'a', code: 'PCT', name: 'Paracetamol 500 mg', qty: 10, unit: 'tab', signa: '3 x 1' }, { seq: 2, item_id: 'b', code: 'AMX', name: 'Amoxicillin', qty: 6, unit: 'kaps', signa: '2 x 1' }];
test('buildJob: sel terpetakan, yang belum dipetakan dilaporkan', () => {
  const j = buildJob({ machine, rx: { number: 'RX1' }, patient: { mrn: '1', name: 'Uji' }, items, cells: new Map([['a', 'A-01']]) });
  assert.equal(j.payload.lines[0].cell, 'A-01');
  assert.equal(j.payload.lines[1].cell, null);
  assert.deepEqual(j.unmapped, ['Amoxicillin']);
  assert.equal(j.payload.protocol, 'ihs-dispense-job/1');
});
test('evaluateResult: status dihitung dari angka, bukan dari kiriman', () => {
  const { payload } = buildJob({ machine, rx: { number: 'RX1' }, patient: {}, items, cells: new Map() });
  assert.equal(evaluateResult(payload, { status: 'DONE', lines: [{ seq: 1, qty_done: 10 }, { seq: 2, qty_done: 6 }] }).status, 'DONE');
  const p = evaluateResult(payload, { status: 'DONE', lines: [{ seq: 1, qty_done: 10 }, { seq: 2, qty_done: 4 }] });
  assert.equal(p.status, 'PARTIAL'); assert.deepEqual(p.short, ['Amoxicillin 4/6']);
  assert.equal(evaluateResult(payload, { lines: [] }).status, 'FAILED');
  const over = evaluateResult(payload, { lines: [{ seq: 1, qty_done: 11 }, { seq: 2, qty_done: 6 }] });
  assert.ok(over.problems.length === 1);
  const dup = evaluateResult(payload, { lines: [{ seq: 1, qty_done: 10 }, { seq: 1, qty_done: 10 }, { seq: 9, qty_done: 1 }] });
  assert.equal(dup.problems.length, 2); assert.equal(dup.status, 'PARTIAL');
  assert.equal(evaluateResult(payload, { lines: [{ seq: 1, qty_done: -1 }] }).problems.length, 1);
});
