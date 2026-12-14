// Uji temuan Sedang/Rendah: loading dose (kasus 1) & ringkasan rujukan (kasus 2). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSigna } from '../lib/signa.js';
import { referralInput } from '../lib/referral.js';

test('kasus 1: penanda loading/stat dikenali sebagai dosis tunggal', () => {
  assert.equal(parseSigna('1 x 4 (loading)').once, true);
  assert.equal(parseSigna('4 tab stat').perDay, 4);
  assert.deepEqual([parseSigna('loading 300 mg').perDay, parseSigna('loading 300 mg').doseUom], [300, 'mg']);
  assert.equal(parseSigna('3 x 1').once, undefined);
  assert.equal(parseSigna('sekali sehari 1 tab').once, undefined);
});
test('kasus 2: rujukan wajib alasan, kondisi, terapi, pendamping', () => {
  assert.equal(referralInput({}).field, 'referral.reason');
  assert.equal(referralInput({ referral: { reason: 'butuh PCI', condition: 'GCS 15', therapy: 'DAPT', escort: '' } }).field, 'referral.escort');
  assert.ok(referralInput({ referral: { reason: 'butuh PCI', condition: 'GCS 15', therapy: 'DAPT', escort: 'perawat + ambulans' } }).data);
});
