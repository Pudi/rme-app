// Uji logika murni RIS Radiologi (v0.93.0): slot & kapasitas, jam operasional, skrining keselamatan MRI/CT, UID DICOM. Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { needsPregnancy, validAnswer, cleanHours, freeSlots, inHours, inferProcedure, evaluateScreening, questionsFor, screeningRequired, uuidToOid, wibDate, wibMinutes, atWib, hm, parseHm, dowOf, addDays } from '../lib/ris-logic.js';

const MRI = { slot_minutes: 30, buffer_minutes: 10, capacity: 1, hours: { 1: [['07:00', '10:00'], ['13:00', '15:00']] } };
const MON = '2026-12-14'; // Senin
const PAST = new Date('2026-12-01T00:00:00Z');
const slotsOf = (arg) => freeSlots({ modality: MRI, dateStr: MON, durationMin: 45, now: PAST, ...arg }).map(s => `${hm(wibMinutes(s.start))}${s.full ? '*' : ''}`);

test('waktu WIB: hari, menit, ISO weekday', () => {
  assert.equal(dowOf(MON), 1);
  assert.equal(dowOf('2026-12-20'), 7);
  assert.equal(wibDate('2026-12-14T20:30:00Z'), '2026-12-15'); // 03:30 WIB hari berikutnya
  assert.equal(hm(wibMinutes('2026-12-14T00:15:00Z')), '07:15');
  assert.equal(atWib(MON, 7 * 60).toISOString(), '2026-12-14T00:00:00.000Z');
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(parseHm('7:05'), 425); assert.equal(parseHm('24:00'), 1440); assert.equal(parseHm('25:00'), null);
});

test('jam operasional: validasi & normalisasi', () => {
  assert.deepEqual(cleanHours({ 1: [['08:00', '12:00'], ['07:00', '07:30']] })[1], [['07:00', '07:30'], ['08:00', '12:00']]);
  assert.throws(() => cleanHours({ 2: [['10:00', '09:00']] }), /tidak valid/);
  assert.throws(() => cleanHours({ 3: [['07:00', '10:00'], ['09:00', '11:00']] }), /tumpang tindih/);
  assert.deepEqual(cleanHours({ 9: [['07:00', '08:00']] }), {}); // hari tak dikenal diabaikan
});

test('slot: MRI 45 mnt + jeda 10 mnt pada grid 30 mnt; slot terakhir harus muat dalam jendela', () => {
  assert.deepEqual(slotsOf({}), ['07:00', '07:30', '08:00', '08:30', '09:00', '13:00', '13:30', '14:00']);
  assert.equal(freeSlots({ modality: MRI, dateStr: '2026-12-15', durationMin: 45, now: PAST }).length, 0); // Selasa tutup
});

test('slot: jadwal terisi memblokir durasi + jeda; kapasitas 1 → penuh, kapasitas 2 → masih ada', () => {
  const booked = [{ start: atWib(MON, 8 * 60), end: atWib(MON, 8 * 60 + 45) }]; // 08:00–08:45, jeda sampai 08:55
  const out = slotsOf({ booked });
  assert.ok(out.includes('07:30*'), 'slot 07:30–08:15 bentrok');
  assert.ok(out.includes('08:00*') && out.includes('08:30*'));
  assert.ok(out.includes('07:00') && !out.includes('07:00*'), '07:00–07:45 + jeda 07:55 tidak bentrok');
  assert.ok(out.includes('09:00') && !out.includes('09:00*'));
  const two = freeSlots({ modality: { ...MRI, capacity: 2 }, dateStr: MON, durationMin: 45, booked, now: PAST }).find(s => hm(wibMinutes(s.start)) === '08:00');
  assert.equal(two.free, 1); assert.equal(two.full, false);
});

test('slot: penutupan & slot yang sudah lewat tidak ditawarkan; CITO 24 jam di luar jam operasional', () => {
  assert.ok(!slotsOf({ closures: [{ start: atWib(MON, 7 * 60), end: atWib(MON, 8 * 60) }] }).some(s => ['07:00', '07:30'].includes(s.replace('*', ''))));
  assert.ok(!slotsOf({ now: atWib(MON, 8 * 60 + 1) }).some(s => ['07:00', '07:30', '08:00'].includes(s.replace('*', ''))));
  const ct = { ...MRI, stat_24h: true };
  assert.equal(freeSlots({ modality: ct, dateStr: '2026-12-15', durationMin: 30, now: PAST, stat: true }).length, 48); // Selasa tanpa jam reguler, CITO 24 jam
  assert.equal(freeSlots({ modality: ct, dateStr: '2026-12-15', durationMin: 30, now: PAST, stat: false }).length, 0);
});

test('inHours: harus seluruhnya dalam satu jendela', () => {
  assert.equal(inHours(MRI, atWib(MON, 9 * 60), atWib(MON, 9 * 60 + 45)), true);
  assert.equal(inHours(MRI, atWib(MON, 9 * 60 + 30), atWib(MON, 10 * 60 + 15)), false);
  assert.equal(inHours(MRI, atWib(MON, 11 * 60), atWib(MON, 11 * 60 + 30)), false);
});

test('protokol bawaan: jenis modalitas, kontras, puasa, kandung kemih dari nama pemeriksaan', () => {
  const p = n => inferProcedure({ name: n, group_name: '' });
  assert.equal(p('MRI Kepala').mod_type, 'MR'); assert.equal(p('MRI Kepala').contrast, 'optional');
  assert.equal(p('CT Scan Kepala Tanpa Kontras').contrast, 'none');
  assert.equal(p('CT Scan Abdomen dengan Kontras').contrast, 'required'); assert.equal(p('CT Scan Abdomen dengan Kontras').fasting_hours, 4);
  assert.equal(p('CT Scan Thorax').mod_type, 'CT');
  assert.equal(p('USG Abdomen').fasting_hours, 6); assert.equal(p('USG Ginekologi / Obstetri').full_bladder, true);
  assert.equal(p('BNO-IVP').mod_type, 'RF'); assert.equal(p('Mammografi Bilateral').mod_type, 'MG'); assert.equal(p('Foto Panoramik Gigi').mod_type, 'PX');
  assert.equal(p('Foto Thorax PA').mod_type, 'DX'); assert.equal(p('Foto Thorax PA').duration_min, 10);
});

test('UID DICOM dari UUID (PS3.5 B.2)', () => {
  assert.equal(uuidToOid('00000000-0000-0000-0000-000000000001'), '2.25.1');
  assert.equal(uuidToOid('ffffffff-ffff-ffff-ffff-ffffffffffff'), '2.25.340282366920938463463374607431768211455');
  assert.equal(uuidToOid('bukan-uuid'), null);
  assert.ok(uuidToOid('123e4567-e89b-12d3-a456-426614174000').length <= 64);
});

/* ---------- Skrining ---------- */
const mrAll = v => Object.fromEntries(questionsFor('MR', { sex: 'male', age: 40 }).flatMap(g => g.items).map(q => [q.id, v(q)]));
const base = { mod_type: 'MR', sex: 'male', age: 40, weight_kg: 70, weight_limit_kg: 150, field_tesla: 1.5 };
const flagCodes = r => r.flags.filter(f => f.level !== 'info').map(f => `${f.level}:${f.code}`);

test('skrining MRI: semua "tidak" → aman; jawaban kosong → belum lengkap (bukan aman)', () => {
  assert.equal(evaluateScreening({ ...base, answers: mrAll(() => 'no') }).result, 'clear');
  const partial = mrAll(() => 'no'); delete partial.pacemaker;
  const r = evaluateScreening({ ...base, answers: partial });
  assert.equal(r.result, 'incomplete'); assert.deepEqual(r.missing, ['pacemaker']);
  assert.equal(evaluateScreening({ ...base, weight_kg: null, answers: mrAll(() => 'no') }).result, 'incomplete'); // berat wajib
});

test('skrining MRI: implan kritis tipe tidak diketahui → terhambat; dokumen MR-Conditional → perlu perhatian', () => {
  const blocked = evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), pacemaker: 'unknown' } });
  assert.equal(blocked.result, 'blocked'); assert.ok(flagCodes(blocked).includes('block:pacemaker'));
  const ok = evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), pacemaker: 'ok' } });
  assert.equal(ok.result, 'caution'); assert.match(ok.flags[0].text, /1\.5 T|1,5 T/);
  assert.equal(evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), ortho: 'unknown' } }).result, 'caution'); // implan ortopedi: bukan hambatan
  assert.equal(evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), eye_metal: 'unknown' } }).result, 'blocked');
});

test('skrining MRI: berat melebihi meja, klaustrofobia, tato', () => {
  assert.equal(evaluateScreening({ ...base, weight_kg: 180, answers: mrAll(() => 'no') }).result, 'blocked');
  const c = evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), claustro: 'yes', tattoo: 'yes' } });
  assert.equal(c.result, 'caution'); assert.deepEqual(flagCodes(c).sort(), ['caution:claustro', 'caution:tattoo']);
});

test('skrining kontras: eGFR dari kreatinin (CKD-EPI 2021), ambang 30 & 45, data hilang = terhambat', () => {
  const ctx = { ...base, contrast: true };
  const q = r => ({ ...mrAll(() => 'no'), renal_risk: r, contrast_allergy: 'no' });
  assert.equal(evaluateScreening({ ...ctx, answers: q('no') }).result, 'clear');
  assert.equal(evaluateScreening({ ...ctx, answers: q('yes') }).result, 'blocked'); // risiko ginjal tapi eGFR tidak diketahui
  const n = evaluateScreening({ ...ctx, answers: q('yes'), creatinine: 1.0 }); assert.ok(n.egfr >= 95 && n.egfr <= 101, `eGFR ${n.egfr}`); assert.equal(n.result, 'clear');
  assert.equal(evaluateScreening({ ...ctx, answers: q('yes'), egfr: 38 }).result, 'caution');
  const low = evaluateScreening({ ...ctx, answers: q('yes'), egfr: 22 }); assert.equal(low.result, 'blocked'); assert.ok(flagCodes(low).includes('block:egfr_low'));
  assert.equal(evaluateScreening({ ...ctx, answers: { ...q('no'), contrast_allergy: 'severe' } }).result, 'blocked');
  assert.equal(evaluateScreening({ ...ctx, answers: { ...q('no'), contrast_allergy: 'mild' } }).result, 'caution');
});

test('skrining CT: kontras iodin, metformin & persiapan puasa', () => {
  const answers = { renal_risk: 'yes', contrast_allergy: 'no', metformin: 'yes', thyroid: 'no', iv_access_missing: 'no' };
  const r = evaluateScreening({ mod_type: 'CT', answers, contrast: true, sex: 'male', age: 60, egfr: 40, weight_kg: 80, prep: { fasting_hours: 4, fasted: false } });
  assert.equal(r.result, 'caution');
  assert.deepEqual(flagCodes(r).sort(), ['caution:egfr_mid', 'caution:fasting', 'caution:metformin_hold']);
  assert.equal(evaluateScreening({ mod_type: 'CT', answers, contrast: true, sex: 'male', age: 60, egfr: 40, weight_kg: 80, prep: { fasting_hours: 4, fasted: true } }).result, 'caution'); // egfr 40 + metformin tetap
});

test('skrining kehamilan: wajib untuk perempuan 10–55 pada modalitas pengion & MRI', () => {
  assert.equal(screeningRequired('MR', { sex: 'male', age: 30 }), true);
  assert.equal(screeningRequired('DX', { sex: 'male', age: 30 }), false);
  assert.equal(screeningRequired('DX', { sex: 'female', age: 30 }), true);
  assert.equal(screeningRequired('DX', { sex: 'female', age: 70 }), false);
  assert.equal(screeningRequired('US', { sex: 'female', age: 30 }), false);
  const dx = a => evaluateScreening({ mod_type: 'DX', answers: { pregnant: a }, sex: 'female', age: 28 });
  assert.equal(dx('no').result, 'clear'); assert.equal(dx('unsure').result, 'caution'); assert.equal(dx('yes').result, 'caution');
  assert.equal(evaluateScreening({ mod_type: 'DX', answers: {}, sex: 'female', age: 28 }).result, 'incomplete');
  const mr = c => evaluateScreening({ ...base, sex: 'female', contrast: c, answers: { ...Object.fromEntries(questionsFor('MR', { contrast: c, sex: 'female', age: 40 }).flatMap(g => g.items).map(x => [x.id, 'no'])), pregnant: 'yes' } });
  assert.equal(mr(false).result, 'caution'); assert.equal(mr(true).result, 'blocked'); // gadolinium pada kehamilan
});

test('skrining: jawaban di luar pilihan yang sah tidak dianggap terjawab (tidak boleh menghasilkan "aman")', () => {
  const r = evaluateScreening({ ...base, answers: mrAll(() => 'whatever') });
  assert.equal(r.result, 'incomplete'); assert.ok(r.missing.length >= 15, `missing ${r.missing.length}`);
  const one = evaluateScreening({ ...base, answers: { ...mrAll(() => 'no'), pacemaker: 'maybe' } });
  assert.equal(one.result, 'incomplete'); assert.deepEqual(one.missing, ['pacemaker']);
  const qs = questionsFor('MR', { sex: 'male', age: 40 }).flatMap(g => g.items);
  assert.ok(validAnswer(qs.find(q => q.type === 'imp'), 'unknown'));
  assert.ok(!validAnswer(qs.find(q => q.type === 'yn'), 'unknown')); // yn hanya ya/tidak
  assert.ok(!validAnswer(qs[0], undefined));
});

test('kehamilan: jenis kelamin tidak diketahui/lainnya tetap ditanyakan; hanya laki-laki dikecualikan', () => {
  assert.equal(needsPregnancy({ sex: 'male', age: 30 }), false);
  assert.equal(needsPregnancy({ sex: 'female', age: 30 }), true);
  assert.equal(needsPregnancy({ sex: null, age: 30 }), true);   // other/unknown dinormalisasi menjadi null
  assert.equal(needsPregnancy({ sex: null, age: 70 }), false);  // di luar usia subur
  assert.equal(needsPregnancy({ sex: null, age: null }), true);
  assert.equal(screeningRequired('DX', { sex: null, age: 28 }), true);
  assert.ok(questionsFor('MR', { contrast: true, sex: null, age: 28 }).some(g => g.items.some(i => i.id === 'pregnant')));
});
