// Uji telaah resep apoteker: tombol Validasi setelah obat diubah (v0.91.1). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { reviewChanges, reviewBlockers, parseQty, drugAllergy } from '../lib/rx-review.js';

const items = [
  { id: 'a', drug_id: 'd-pct', name: 'Paracetamol 500 mg', qty: '10.00', unit: 'tab', signa: '3 x 1', excluded: false },
  { id: 'b', drug_id: 'd-cet', name: 'Cetirizine 10 mg', qty: '5.00', unit: 'tab', signa: '1 x 1', excluded: false },
];
const ok = { administratif: true, farmasetik: true, klinis: true };
const amlo = { id: 'd-amlo', name: 'Amlodipine 10 mg', unit: 'tab', atc_code: 'C08CA01' };
const amox = { id: 'd-amox', name: 'Amoxicillin 500 mg', unit: 'kaps', atc_code: 'J01CA04' };
const pen = [{ substance: 'Penisilin', severity: 'berat' }];

test('ganti obat + alasan → satu perubahan, tanpa penghalang', () => {
  const { changes, issues } = reviewChanges(items, { a: { drug: amlo, reason: 'Stok kosong — diganti sediaan setara' } });
  assert.deepEqual(changes, [{ item_id: 'a', reason: 'Stok kosong — diganti sediaan setara', drug_id: 'd-amlo' }]);
  assert.equal(reviewBlockers({ items, checks: ok, changes, issues }).length, 0);
});

test('ganti obat tanpa alasan → penghalang menunjuk kolom alasan obat itu (bukan tombol mati tanpa keterangan)', () => {
  const { changes, issues } = reviewChanges(items, { a: { drug: amlo } });
  const b = reviewBlockers({ items, checks: ok, changes, issues });
  assert.equal(b.length, 1);
  assert.equal(b[0].item_id, 'a'); assert.equal(b[0].field, 'reason');
  assert.match(b[0].msg, /alasan perubahan Paracetamol/);
});

test('"Pesan untuk dokter" tidak menggantikan alasan per obat; alasan < 5 karakter tetap ditandai', () => {
  const { issues } = reviewChanges(items, { a: { qty: '20', reason: 'stok' } });
  assert.equal(issues[0]?.field, 'reason');
});

test('jumlah tidak valid tidak lagi dibuang diam-diam', () => {
  assert.ok(Number.isNaN(parseQty('10 tab'))); assert.equal(parseQty('1,5'), 1.5);
  const { changes, issues } = reviewChanges(items, { a: { qty: '10 tab', reason: 'Penyesuaian dosis' } });
  assert.equal(changes.length, 0);
  assert.equal(issues[0].field, 'qty');
  assert.equal(reviewBlockers({ items, checks: ok, changes, issues })[0].field, 'qty');
});

test('jumlah sama dengan semula (10 vs "10.00") bukan perubahan', () => {
  const { changes, issues } = reviewChanges(items, { a: { qty: '10', reason: '' } });
  assert.equal(changes.length, 0); assert.equal(issues.length, 0);
});

test('membuka "Ubah" tanpa mengubah apa pun tidak menghalangi validasi', () => {
  const { changes, issues } = reviewChanges(items, { a: { reason: 'Penyesuaian dosis' } });
  assert.equal(reviewBlockers({ items, checks: ok, changes, issues }).length, 0);
});

test('telaah belum dicentang → penghalang checks', () => {
  const b = reviewBlockers({ items, checks: { administratif: true }, changes: [], issues: [] });
  assert.equal(b[0].field, 'checks'); assert.match(b[0].msg, /1\/3/);
});

test('semua obat tidak diberikan → arahkan ke Kembalikan ke dokter', () => {
  const { changes, issues } = reviewChanges(items, { a: { excluded: true, reason: 'Stok kosong total' }, b: { excluded: true, reason: 'Stok kosong total' } });
  assert.ok(reviewBlockers({ items, checks: ok, changes, issues }).some(x => x.field === 'excluded'));
});

test('obat pengganti bersinggungan alergi → wajib konfirmasi apoteker, lalu dikirim allergy_ack', () => {
  assert.equal(drugAllergy(amox, pen)?.level, 'danger');
  assert.equal(drugAllergy(amlo, pen), null);
  let r = reviewChanges(items, { a: { drug: amox, reason: 'Duplikasi terapi' } }, pen);
  assert.equal(r.issues[0]?.field, 'allergy');
  r = reviewChanges(items, { a: { drug: amox, reason: 'Duplikasi terapi', allergy_ack: amox.id } }, pen);
  assert.equal(r.issues.length, 0); assert.equal(r.changes[0].allergy_ack, true);
});

test('konfirmasi alergi tidak terbawa saat obat pengganti diganti lagi', () => {
  const ampi = { id: 'd-ampi', name: 'Ampicillin 1 g', unit: 'vial', atc_code: 'J01CA01' };
  // konfirmasi diberikan untuk amoxicillin, lalu pilihan diganti ke ampicillin
  const r = reviewChanges(items, { a: { drug: ampi, reason: 'Duplikasi terapi', allergy_ack: amox.id } }, pen);
  assert.equal(r.issues[0]?.field, 'allergy'); assert.equal(r.changes[0].allergy_ack, undefined);
  const legacy = reviewChanges(items, { a: { drug: ampi, reason: 'Duplikasi terapi', allergy_ack: true } }, pen);
  assert.equal(legacy.issues[0]?.field, 'allergy');
});
