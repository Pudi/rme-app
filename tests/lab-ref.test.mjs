// Uji nilai rujukan lab per jenis kelamin/umur & flag kualitatif (temuan Sedang uji 15 kasus: kasus 3). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { pickRef, qualFlag } from '../lib/lab-ref.js';
import { REF_RANGES, toJson } from '../scripts/lab-ref-seed.mjs';

const hb = { ref_low: 12, ref_high: 18, ref_text: '', ref_ranges: toJson(REF_RANGES['PK-HB']) };
const at = new Date('2026-12-14T00:00:00Z');
test('Hb: rujukan laki-laki dewasa 13–17, perempuan 12–15, anak 11,5–15,5', () => {
  assert.deepEqual([pickRef(hb, { gender_code: 'male', birth_date: '1980-01-01' }, at).ref_low, pickRef(hb, { gender_code: 'male', birth_date: '1980-01-01' }, at).ref_high], [13, 17]);
  assert.deepEqual([pickRef(hb, { gender_code: 'female', birth_date: '1997-01-01' }, at).ref_low, pickRef(hb, { gender_code: 'female', birth_date: '1997-01-01' }, at).ref_high], [12, 15]);
  assert.equal(pickRef(hb, { gender_code: 'male', birth_date: '2023-06-01' }, at).ref_low, 11.5);
});
test('tanpa tanggal lahir / tanpa rentang khusus → rujukan dasar', () => {
  assert.equal(pickRef(hb, { gender_code: 'male' }, at).ref_high, 18);
  assert.equal(pickRef({ ref_low: 1, ref_high: 2 }, { gender_code: 'male', birth_date: '1980-01-01' }, at).ref_high, 2);
});
test('kasus 3: NS1 "Positif" dengan rujukan "Negatif" → abnormal otomatis', () => {
  assert.equal(qualFlag('Positif', 'Negatif'), 'A');
  assert.equal(qualFlag('Negatif', 'Negatif'), 'N');
  assert.equal(qualFlag('Non reaktif', 'Non reaktif'), 'N');
  assert.equal(qualFlag('Reaktif', 'Non reaktif'), 'A');
  assert.equal(qualFlag('1/320', 'Negatif'), 'A');
  assert.equal(qualFlag('Negatif', 'Negatif', true), 'A'); // centang manual analis tetap menang
  assert.equal(qualFlag('', 'Negatif'), null);
});
test('tanggal lahir berupa objek Date (dari driver pg) tetap terbaca', () => {
  assert.equal(pickRef(hb, { gender_code: 'female', birth_date: new Date('1997-01-01T00:00:00Z') }, at).ref_high, 15);
});
import { parseRanges, formatRanges } from '../lib/lab-ref.js';
test('teks rujukan per kelompok dapat diedit dan dibaca ulang', () => {
  const txt = formatRanges(toJson(REF_RANGES['PK-HB']));
  assert.deepEqual(parseRanges(txt).rows, toJson(REF_RANGES['PK-HB']));
  assert.match(parseRanges('L 12: 13-17').error, /Baris 1/);
  assert.match(parseRanges('L 12-200: 17-13').error, /rujukan atas/);
  assert.deepEqual(parseRanges('').rows, []);
});
test('rujukan khusus tidak menimpa teks rujukan (tampilan memakai angka)', () => {
  const r = pickRef(hb, { gender_code: 'female', birth_date: '1997-01-01' }, at);
  assert.equal(r.ref_text, ''); assert.match(r.ref_group, /perempuan/);
});
import { readFileSync, readdirSync } from 'node:fs';
test('skrip migrasi tidak mengimpor lib/*.js (agar build tetap jalan di Node 20 < 20.19)', () => {
  for (const f of readdirSync(new URL('../scripts/', import.meta.url)).filter(f => f.endsWith('.mjs'))) {
    const src = readFileSync(new URL(`../scripts/${f}`, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /from ['"]\.\.\/lib\/[^'"]+\.js['"]/, f);
  }
});
test('rujukan normal positif/reaktif yang dikonfigurasi diutamakan', () => {
  assert.equal(qualFlag('Reaktif', 'Reaktif'), 'N');
  assert.equal(qualFlag('Non reaktif', 'Reaktif'), 'A');
  assert.equal(qualFlag('Positif', 'Positif'), 'N');
  assert.equal(qualFlag('Negatif', 'Positif'), 'A');
  assert.equal(qualFlag('Positif', ''), 'A');
  assert.equal(qualFlag('Negatif', ''), 'N');
});
test('asam urat anak < 12 th punya rujukan sendiri', () => {
  const ua = { ref_low: 2.4, ref_high: 7, ref_text: '', ref_ranges: toJson(REF_RANGES['PK-UA']) };
  const r = pickRef(ua, { gender_code: 'male', birth_date: '2020-01-01' }, at);
  assert.deepEqual([r.ref_low, r.ref_high], [2, 5.5]);
});
test('rentang khusus jenis kelamin menang atas rentang "semua" yang tumpang tindih', () => {
  const svc = { ref_low: 1, ref_high: 2, ref_text: '', ref_ranges: parseRanges('semua 0-200: 10-20\nP 12-200: 12-15').rows };
  const r = pickRef(svc, { gender_code: 'female', birth_date: '1990-01-01' }, at);
  assert.deepEqual([r.ref_low, r.ref_high], [12, 15]);
  assert.equal(pickRef(svc, { gender_code: 'male', birth_date: '1990-01-01' }, at).ref_low, 10);
});
