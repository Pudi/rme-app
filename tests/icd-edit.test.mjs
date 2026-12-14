// Uji edit diagnosa ICD-10 vs jenis kelamin & usia (temuan Tinggi uji 15 kasus, kasus 10). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { dxEdits, sexOnly } from '../lib/icd-edit.js';

const Y = 365.25;
test('O80 pada laki-laki → temuan SEX', () => assert.deepEqual(dxEdits('O80', { sex: 'male', ageDays: 35 * Y }).map(e => e.code), ['SEX']));
test('O14.1 pada perempuan 29 th → aman', () => assert.equal(dxEdits('O14.1', { sex: 'female', ageDays: 29 * Y }).length, 0));
test('P07.3 pada umur 35 th → temuan AGE', () => assert.deepEqual(dxEdits('P07.3', { sex: 'male', ageDays: 35 * Y }).map(e => e.code), ['AGE']));
test('P07.3 pada bayi 10 hari → aman', () => assert.equal(dxEdits('P07.3', { sex: 'female', ageDays: 10 }).length, 0));
test('C61 (prostat) khusus laki-laki, N80 khusus perempuan', () => { assert.equal(sexOnly('C61'), 'male'); assert.equal(sexOnly('N80.0'), 'female'); assert.equal(sexOnly('I21.0'), null); });
test('N99.2 (perempuan) vs N99.0 (umum)', () => { assert.equal(sexOnly('N99.2'), 'female'); assert.equal(sexOnly('N99.0'), null); });
