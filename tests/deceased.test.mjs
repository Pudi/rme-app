// Uji validasi status meninggal (temuan kritis uji 15 kasus, kasus 14). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { deathInput, markDeceasedQ, unmarkDeceasedQ } from '../lib/deceased.js';

const now = new Date('2026-12-14T03:00:00Z');
test('waktu & sebab wajib', () => {
  assert.equal(deathInput({}, now).field, 'death_at');
  assert.equal(deathInput({ death_at: '2026-12-14T02:30:00Z' }, now).field, 'death_cause');
});
test('waktu tidak boleh di masa depan atau > 7 hari', () => {
  assert.equal(deathInput({ death_at: '2026-12-14T04:00:00Z', death_cause: 'Henti jantung' }, now).field, 'death_at');
  assert.equal(deathInput({ death_at: '2026-12-01T00:00:00Z', death_cause: 'Henti jantung' }, now).field, 'death_at');
});
test('input sah → query penanda & pembatalan hanya untuk episode asal', () => {
  const d = deathInput({ death_at: '2026-12-14T02:30:00Z', death_cause: '  Henti jantung  e.c. IMA ' }, now);
  assert.equal(d.cause, 'Henti jantung e.c. IMA');
  const [sql, p] = markDeceasedQ('pid', 'enc', d, 7);
  assert.match(sql, /deceased = true/); assert.deepEqual(p.slice(0, 2), ['pid', 'enc']);
  assert.match(unmarkDeceasedQ('pid', 'enc', 7)[0], /deceased_encounter_id = \$2/);
});
