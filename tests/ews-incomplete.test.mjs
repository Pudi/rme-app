// Uji EWS: data tidak lengkap tidak boleh menurunkan level (temuan kritis uji 15 kasus, kasus 14). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../lib/ews.js';
import { EWS_RULESETS, EWS_GOLDEN_NEWS2 } from '../scripts/ews-schema.mjs';

const news2 = EWS_RULESETS.find(r => r[0] === 'NEWS2');
const rs = { instrument: 'NEWS2', band_code: 'ALL', config: news2[8] };

test('henti jantung tanpa suhu: skor parsial 15 → level Tinggi', () => {
  const r = evaluate(rs, { rr: 6, spo2: 70, o2: false, sbp: 60, hr: 30, avpu: 'U' });
  assert.equal(r.status, 'INCOMPLETE'); assert.equal(r.score, null); assert.equal(r.partial, 15); assert.equal(r.level, 'high');
});
test('parsial 5–6 tanpa parameter merah → Sedang', () => {
  const r = evaluate(rs, { rr: 22, spo2: 95, o2: true, sbp: 120, hr: 80 }); // tanpa ACVPU & suhu, parsial 5
  assert.equal(r.partial, 5); assert.equal(r.level, 'medium');
});
test('parsial rendah tetap tanpa level (data kosong ≠ normal)', () => {
  const r = evaluate(rs, { rr: 16, spo2: 97, o2: false, sbp: 120, hr: 80, temp: 37 });
  assert.equal(r.status, 'INCOMPLETE'); assert.equal(r.level, null);
});
test('nilai tidak valid tidak menurunkan level', () => {
  const r = evaluate(rs, { rr: 6, spo2: 70, o2: false, sbp: 60, hr: 30, avpu: 'U', temp: 'x' });
  assert.equal(r.status, 'INVALID'); assert.equal(r.level, 'high');
});
for (const [name, input, score, level] of EWS_GOLDEN_NEWS2) test(`golden NEWS2: ${name}`, () => {
  const r = evaluate(rs, input);
  assert.equal(r.score, score); assert.equal(r.level, level);
});
