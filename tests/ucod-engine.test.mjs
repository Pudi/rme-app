// Uji perilaku engine penyebab dasar kematian (UCoD) — v0.103.0. Jalankan: npm test
// Kasus di bawah menguji PENERAPAN ATURAN (Prinsip Umum, Aturan 1–3, modifikasi A–F, cedera, kewajaran) pada tabel aturan bawaan.
// Ini BUKAN validasi terhadap contoh resmi WHO/MUSE; hasil tabel perlu ditinjau koder sebelum dipakai untuk statistik resmi.
import test from 'node:test';
import assert from 'node:assert/strict';
import { codeCertificate, buildEntries } from '../lib/ucod-engine.js';
import { compileRules, DEFAULT_RULES, validateRule, verdict } from '../lib/ucod-rules.js';
import { matchAny, normCode, intervalDays, ageInDays } from '../lib/ucod-codes.js';

const T = compileRules(DEFAULT_RULES);
const L = (...codes) => ({ conditions: codes.map(c => (typeof c === 'string' ? { code: c } : c)) });
const run = (cert, tables = T) => codeCertificate({ sex: 'male', age_days: 60 * 365, ...cert }, tables);
const flagCodes = r => r.flags.map(f => f.code);

test('pola kode: awalan, rentang, grup, pengecualian', () => {
  assert.equal(normCode('i219'), 'I21.9'); assert.equal(normCode(' I21.9† '), 'I21.9');
  assert.ok(matchAny('I21.9', ['I20-I25'])); assert.ok(!matchAny('I26.0', ['I20-I25']));
  assert.ok(matchAny('E11.2', ['E11'])); assert.ok(matchAny('E11.2', ['E11.2'])); assert.ok(!matchAny('E11.9', ['E11.2']));
  assert.ok(matchAny('A41.9', ['@INFEKSI'])); assert.ok(!matchAny('B20.0', ['B00-B99', '!B20-B24']));
  assert.ok(matchAny('', ['*']) === false && matchAny('J18.9', ['*']));
  assert.equal(intervalDays('2', 'jam'), 2 / 24); assert.equal(intervalDays('x', 'jam'), null);
  assert.equal(ageInDays('2026-01-01', '2026-01-29'), 28);
});

test('tabel aturan: putusan hubungan & aturan admin mengalahkan bawaan', () => {
  assert.equal(verdict(T, 'A09.9', 'E86').v, 'yes');
  assert.equal(verdict(T, 'J18.9', 'Q21.0').v, 'no');
  assert.equal(verdict(T, 'K29.7', 'J18.9').v, 'unknown');
  const rows = [...DEFAULT_RULES, { key: 'causal.admin', kind: 'causal', builtin: false, data: { cause: ['K29'], effect: ['J18'], verdict: 'yes' } }];
  assert.equal(verdict(compileRules(rows), 'K29.7', 'J18.9').v, 'yes');
  const off = DEFAULT_RULES.map(r => (r.key === 'causal.dehidrasi' ? { ...r, enabled: false } : r));
  assert.equal(verdict(compileRules(off), 'A09.9', 'E86').v, 'unknown');
});

test('Prinsip Umum: kondisi tunggal di baris terendah yang dapat menyebabkan semua di atasnya', () => {
  const r = run({ part1: [L('N17.9'), L('E86'), L('A09')] });
  assert.equal(r.ucod.code, 'A09'); assert.equal(r.ucod.rule, 'GP'); assert.equal(r.status, 'auto');
  assert.deepEqual(r.sequence.map(s => s.code), ['A09', 'E86', 'N17.9']);
});

test('Aturan C: hipertensi + gagal jantung → I11.0; + gagal ginjal → I13.2', () => {
  let r = run({ part1: [L('I50.9'), L('I10')] });
  assert.equal(r.ucod.code, 'I11.0'); assert.equal(r.ucod.derivedFrom, 'I10'); assert.ok(r.trace.some(t => t.id === 'C'));
  r = run({ part1: [L('I50.9', 'N18.9'), L('I10')] });
  assert.equal(r.ucod.code, 'I13.2');
});

test('Aturan C: diabetes tanpa komplikasi + nefropati → E11.2; ganda → .7', () => {
  assert.equal(run({ part1: [L('N18.9'), L('E11.9')] }).ucod.code, 'E11.2');
  assert.equal(run({ part1: [L('N18.9', 'I73.9'), L('E11.9')] }).ucod.code, 'E11.7');
  assert.equal(run({ part1: [L('N18.9'), L('E11.5')] }).ucod.code, 'E11.5', 'subkategori yang sudah spesifik tidak ditimpa');
});

test('Aturan C: HIV tak spesifik + TB → B20.0; TB + kandidiasis → B20.7; Kaposi → B21.0', () => {
  assert.equal(run({ part1: [L('A16.2'), L('B24')] }).ucod.code, 'B20.0');
  assert.equal(run({ part1: [L('A16.2', 'B37.0'), L('B24')] }).ucod.code, 'B20.7');
  assert.equal(run({ part1: [L('C46.9'), L('B24')] }).ucod.code, 'B21.0');
});

test('Aturan 1: baris terendah memuat dua kondisi → penyebab awal urutan pertama', () => {
  const r = run({ part1: [L('I21.9'), L('I25.1', 'E11.9')] });
  assert.equal(r.ucod.code, 'I25.1'); assert.equal(r.ucod.rule, 'R1');
});

test('Aturan 2: tidak ada urutan menuju kondisi pertama → kondisi pertama dipilih', () => {
  const r = run({ part1: [L('J18.9', 'K29.7')] });
  assert.equal(r.ucod.code, 'J18.9'); assert.equal(r.ucod.rule, 'R2'); assert.equal(r.status, 'auto');
});

test('Aturan 3: akibat langsung kondisi lain di Bagian II', () => {
  const r = run({ part1: [L('I64')], part2: [{ code: 'I10' }] });
  assert.equal(r.ucod.code, 'I10'); assert.ok(r.trace.some(t => t.id === 'R3'));
  assert.equal(run({ part1: [L('J18.9')], part2: [{ code: 'E11.9' }] }).ucod.code, 'J18.9', 'hubungan tidak ada di tabel → tidak dianggap jelas');
});

test('Aturan A: kondisi tidak jelas (senilitas) diabaikan bila ada kondisi lain', () => {
  const r = run({ part1: [L('J18.9'), L('R54')] });
  assert.equal(r.ucod.code, 'J18.9'); assert.ok(r.trace.some(t => t.id === 'A')); assert.equal(r.status, 'auto');
});

test('cara meninggal (henti jantung) tidak pernah menjadi penyebab dasar bila ada kondisi lain', () => {
  assert.equal(run({ part1: [L('I46.9'), L('J18.9')] }).ucod.code, 'J18.9');
  const only = run({ part1: [L('I46.9')], part2: [{ code: 'E11.9' }] });
  assert.equal(only.ucod.code, 'I46.9'); assert.equal(only.status, 'review'); assert.ok(flagCodes(only).includes('ILL_DEFINED'));
  assert.equal(only.queryCertifier, true);
});

test('Aturan B: kondisi remeh diabaikan; komplikasinya dipilih bila ia penyebab kematian', () => {
  const r = run({ part1: [L('J18.9'), L('L84')] });
  assert.equal(r.ucod.code, 'J18.9'); // L84 → J18 tidak ada hubungan: komplikasi = kondisi pertama
  assert.ok(r.trace.some(t => t.id === 'B'));
  const two = run({ part1: [L('K92.2', 'L84')] });
  assert.equal(two.ucod.code, 'K92.2');
});

test('Aturan D: spesifisitas (stroke tak spesifik + perdarahan intraserebral)', () => {
  const r = run({ part1: [L('I64')], part2: [{ code: 'I61.9' }] });
  assert.equal(r.ucod.code, 'I61.9'); assert.ok(r.trace.some(t => t.id === 'D'));
});

test('Aturan E: tahap awal → tahap lanjut', () => {
  const r = run({ part1: [L('I01.9')], part2: [{ code: 'I09.9' }] });
  assert.equal(r.ucod.code, 'I09.9'); assert.ok(r.trace.some(t => t.id === 'E'));
});

test('Aturan F: stroke ≥ 1 tahun atau dinyatakan sekuele → I69.x', () => {
  const lama = run({ part1: [L({ code: 'I63.9', interval_value: '2', interval_unit: 'tahun' })] });
  assert.equal(lama.ucod.code, 'I69.3');
  const tanda = run({ part1: [L({ code: 'I64', late_effect: true })] });
  assert.equal(tanda.ucod.code, 'I69.4');
  assert.equal(run({ part1: [L({ code: 'I63.9', interval_value: '3', interval_unit: 'hari' })] }).ucod.code, 'I63.9');
});

test('cedera: penyebab dasar = penyebab eksternal', () => {
  let r = run({ part1: [L('S06.9'), L('V89.2')], external: { code: 'V89.2', manner: 'accident' } });
  assert.equal(r.ucod.code, 'V89.2'); assert.equal(r.status, 'auto');
  r = run({ part1: [L('S06.9')], external: { code: 'W19', manner: 'accident' } });
  assert.equal(r.ucod.code, 'W19'); assert.deepEqual(r.ucod.derived.map(d => d.rule), ['EXT']);
  r = run({ part1: [L('S06.9')], external: { manner: 'accident' } });
  assert.equal(r.ucod.code, 'S06.9'); assert.equal(r.status, 'review');
  assert.equal(r.flags.find(f => f.code === 'EXT_MISSING').suggest, 'X59');
});

test('cara kematian tidak cocok dengan penyebab', () => {
  assert.ok(flagCodes(run({ part1: [L('J18.9')], external: { manner: 'suicide' } })).includes('MANNER_MISMATCH'));
  assert.ok(flagCodes(run({ part1: [L('S06.9'), L('W19')], external: { code: 'W19', manner: 'natural' } })).includes('MANNER_MISMATCH'));
});

test('urutan tidak masuk akal ditolak & meminta klarifikasi dokter', () => {
  const r = run({ part1: [L('Q21.0'), L('J18.9')] });
  assert.equal(r.ucod.code, 'Q21.0'); assert.ok(flagCodes(r).includes('LINK_REJECTED')); assert.equal(r.status, 'review'); assert.equal(r.queryCertifier, true);
});

test('hubungan tidak ada di tabel: urutan dokter diterima tetapi perlu tinjauan koder', () => {
  const r = run({ part1: [L('I21.9'), L('E11.9')] });
  assert.equal(r.ucod.code, 'E11.9'); assert.equal(r.status, 'review'); assert.ok(flagCodes(r).includes('LINK_UNKNOWN'));
  assert.equal(r.queryCertifier, false);
});

test('metastasis → keganasan primer', () => {
  assert.equal(run({ part1: [L('C78.0'), L('C50.9')] }).ucod.code, 'C50.9');
  assert.equal(run({ part1: [L('C80.9')], part2: [{ code: 'C25.0' }] }).ucod.code, 'C25.0', 'lokasi tidak spesifik → lokasi primer (Aturan D)');
});

test('kewajaran: jenis kelamin, umur, selang waktu, kehamilan', () => {
  assert.ok(flagCodes(run({ sex: 'male', part1: [L('C53.9')] })).includes('EDIT_SEX'));
  assert.ok(flagCodes(run({ age_days: 5 * 365, part1: [L('P22.0')] })).includes('EDIT_AGE'));
  const iv = run({ part1: [L({ code: 'I21.9', interval_value: '2', interval_unit: 'hari' }), L({ code: 'I10', interval_value: '1', interval_unit: 'hari' })] });
  assert.ok(flagCodes(iv).includes('INTERVAL'));
  const mat = run({ sex: 'female', age_days: 28 * 365, pregnancy: 'within42d', part1: [L('O72.1')] });
  assert.equal(mat.status, 'auto'); assert.ok(flagCodes(mat).includes('MATERNAL'));
  const non = run({ sex: 'female', age_days: 28 * 365, pregnancy: 'pregnant', part1: [L('J18.9')] });
  assert.equal(non.status, 'review'); assert.ok(flagCodes(non).includes('MATERNAL_NOT_O'));
  assert.ok(flagCodes(run({ sex: 'female', age_days: 30 * 365, part1: [L('J18.9')] })).includes('PREG_UNKNOWN'));
});

test('kondisi tanpa kode / Bagian I kosong', () => {
  const r = run({ part1: [L({ code: '', text: 'Gagal napas' }), L('J18.9')] });
  assert.equal(r.ucod.code, 'J18.9'); assert.ok(flagCodes(r).includes('UNCODED')); assert.equal(r.status, 'review');
  const e = run({ part1: [L({ code: '', text: 'sesak' })] });
  assert.equal(e.status, 'incomplete'); assert.equal(e.ucod, null);
  assert.equal(run({ part1: [] }).status, 'incomplete');
});

test('deterministik & aman terhadap aturan kosong; entri bernomor stabil', () => {
  const c = { part1: [L('N17.9'), L('E86'), L('A09')], part2: [{ code: 'E11.9' }] };
  assert.deepEqual(run(c), run(c));
  assert.equal(buildEntries(c).map(e => e.id).join(), 'I1.1,I2.1,I3.1,II.1');
  const none = compileRules([]);
  const r = run({ part1: [L('N17.9'), L('E86'), L('A09')] }, none);
  assert.equal(r.ucod.code, 'A09'); assert.equal(r.status, 'review', 'tanpa tabel semua hubungan tidak diketahui → tinjau');
});

test('validateRule menolak bentuk yang salah', () => {
  assert.equal(validateRule('causal', { cause: ['I10'], effect: ['I50'], verdict: 'yes' }), null);
  assert.match(validateRule('causal', { cause: ['xx'], effect: ['I50'], verdict: 'yes' }), /Sebab/);
  assert.match(validateRule('causal', { cause: ['I10'], effect: ['I50'], verdict: 'maybe' }), /Putusan/);
  assert.match(validateRule('x', {}), /tidak dikenal/);
});
