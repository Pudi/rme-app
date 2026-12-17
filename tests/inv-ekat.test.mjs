import test from 'node:test';
import assert from 'node:assert/strict';
import { parsePrice, parseDate, parseCsv, parseEkatalog, referencePrice, comparePrice } from '../lib/inv-ekat-calc.js';

test('parsePrice: format Indonesia, internasional, Rp, tidak valid', () => {
  assert.equal(parsePrice('1.234.567,50'), 1234567.5);
  assert.equal(parsePrice('1,234,567.50'), 1234567.5);
  assert.equal(parsePrice('Rp 12.500'), 12500);
  assert.equal(parsePrice('12500'), 12500);
  assert.equal(parsePrice('12500.5'), 12500.5);
  assert.equal(parsePrice('1,5'), 1.5);
  assert.equal(parsePrice(1500), 1500);
  assert.ok(Number.isNaN(parsePrice('abc'))); assert.ok(Number.isNaN(parsePrice(''))); assert.ok(Number.isNaN(parsePrice('-5')));
});
test('parseDate: beberapa format, tanggal mustahil ditolak', () => {
  assert.equal(parseDate('2026-12-31'), '2026-12-31');
  assert.equal(parseDate('31/12/2026'), '2026-12-31');
  assert.equal(parseDate('31 Des 2026'), '2026-12-31');
  assert.equal(parseDate('1 agustus 2026'), '2026-08-01');
  assert.equal(parseDate('31/02/2026'), null);
  assert.equal(parseDate(''), null); assert.equal(parseDate('besok'), null);
});
test('parseCsv: pemisah titik-koma, kutip, koma di dalam kutip', () => {
  const g = parseCsv('a;b;c\n1;"x;y";3\n\n4;"q ""z""";6\n');
  assert.deepEqual(g, [['a', 'b', 'c'], ['1', 'x;y', '3'], ['4', 'q "z"', '6']]);
  assert.deepEqual(parseCsv('a,b\n1,"2,5"'), [['a', 'b'], ['1', '2,5']]);
});
test('parseEkatalog: CSV dengan sinonim kolom, baris rusak dilaporkan', () => {
  const csv = 'Kode Produk;Nama Produk;Nama Penyedia;Harga Satuan;Satuan;Berlaku Mulai;Berlaku Sampai\nEK-1;Paracetamol 500 mg;PBF A;"1.250,00";tablet;01/01/2026;31/12/2026\n;Tanpa kode;PBF A;100;tablet;;\nEK-3;Harga salah;PBF B;abc;tablet;;\nEK-4;Tanggal balik;PBF B;100;tablet;31/12/2026;01/01/2026';
  const r = parseEkatalog(csv);
  assert.equal(r.rows.length, 1); assert.deepEqual(r.rows[0], { ekatalog_code: 'EK-1', product_name: 'Paracetamol 500 mg', manufacturer: '', supplier: 'PBF A', price: 1250, unit: 'tablet', valid_from: '2026-01-01', valid_to: '2026-12-31' });
  assert.equal(r.bad.length, 3); assert.deepEqual(r.bad.map(b => b.line), [3, 4, 5]);
  assert.equal(r.columns.price, 'Harga Satuan');
});
test('parseEkatalog: JSON larik/dibungkus; kolom wajib hilang dilaporkan', () => {
  assert.equal(parseEkatalog(JSON.stringify([{ kode_produk: 'A', harga: 10 }])).rows.length, 1);
  assert.equal(parseEkatalog(JSON.stringify({ data: [{ product_code: 'A', price: '1.000' }] })).rows[0].price, 1000);
  const m = parseEkatalog('nama;satuan\nx;y'); assert.deepEqual(m.missing, ['ekatalog_code', 'price']);
  assert.equal(parseEkatalog('{rusak').bad[0].reason, 'JSON tidak valid.');
  assert.equal(parseEkatalog('').rows.length, 0);
});
test('referencePrice & comparePrice', () => {
  const list = [{ price: 1000, supplier: 'A', valid_from: '2026-01-01', valid_to: '2026-06-30' }, { price: 900, supplier: 'B', valid_from: '2026-07-01', valid_to: null }, { price: 950, supplier: 'C', valid_from: '2026-07-01', valid_to: '2026-12-31' }];
  assert.equal(referencePrice(list, '2026-08-01').price, 900);
  assert.equal(referencePrice(list, '2026-03-01').price, 1000);
  const old = referencePrice([{ price: 500, supplier: 'Z', valid_from: '2025-01-01', valid_to: '2025-12-31' }], '2026-08-01');
  assert.equal(old.state, 'kedaluwarsa');
  assert.equal(referencePrice([], '2026-01-01'), null);
  assert.equal(comparePrice(1000, { price: 900, state: 'berlaku' }).level, 'above');
  assert.equal(comparePrice(1000, { price: 900, state: 'berlaku' }, 15).level, 'ok'); // 11,1 % ≤ toleransi 15 %
  assert.equal(comparePrice(1000, { price: 900, state: 'berlaku' }).diff_pct, 11.1);
  assert.equal(comparePrice(900, { price: 900, state: 'berlaku' }).level, 'ok');
  assert.equal(comparePrice(800, { price: 900, state: 'berlaku' }).level, 'below');
  assert.equal(comparePrice(900, old).level, 'stale');
  assert.equal(comparePrice(900, null).level, 'none');
  assert.equal(comparePrice(null, { price: 900, supplier: 'B', state: 'berlaku' }).level, 'ref');
  assert.equal(comparePrice('', { price: 900, state: 'berlaku' }).diff_pct, null);
});
