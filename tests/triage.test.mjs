// Uji mesin triase ESI (v0.87.0). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { suggest, nextDue, verifyState, dangerBand } from '../lib/triage.js';
import { TRIAGE_CONFIG_V1 as cfg } from '../scripts/triage-schema.mjs';

test('langkah A: henti jantung → ESI 1, langkah lain tidak dinilai', () => {
  const r = suggest(cfg, { a: ['arrest'], resources: null });
  assert.equal(r.level, 1); assert.equal(r.step, 'A');
});
test('AVPU P/U → ESI 1; C/V → ESI 2', () => {
  assert.equal(suggest(cfg, { avpu: 'U' }).level, 1);
  assert.equal(suggest(cfg, { avpu: 'P' }).level, 1);
  assert.equal(suggest(cfg, { avpu: 'V' }).level, 2);
  assert.equal(suggest(cfg, { avpu: 'C' }).level, 2);
});
test('langkah B: nyeri dada curiga SKA atau nyeri ≥ 7 → ESI 2', () => {
  assert.equal(suggest(cfg, { b: ['chest_pain'] }).level, 2);
  assert.equal(suggest(cfg, { pain: 8, resources: [] }).level, 2);
});
test('langkah C: jumlah sumber daya menentukan ESI 5/4/3', () => {
  assert.equal(suggest(cfg, { resources: [] }).level, 5);
  assert.equal(suggest(cfg, { resources: ['lab'] }).level, 4);
  assert.equal(suggest(cfg, { resources: ['complex_proc'] }).level, 3); // tindakan kompleks = 2 sumber daya
  assert.equal(suggest(cfg, { resources: ['lab', 'rad'], vitals: { hr: 88, rr: 18, spo2: 98 } }).level, 3);
});
test('sumber daya belum dijawab → belum ada saran (tidak dianggap ESI 5)', () => {
  const r = suggest(cfg, { resources: null });
  assert.equal(r.level, null); assert.equal(r.complete, false);
});
test('langkah D: calon ESI 3 dengan zona bahaya dewasa → ESI 2', () => {
  const r = suggest(cfg, { resources: ['lab', 'iv_fluid'], vitals: { hr: 124, rr: 18, spo2: 97 } }, { months: 40 * 12 });
  assert.equal(r.level, 2); assert.equal(r.step, 'D');
  assert.equal(suggest(cfg, { resources: ['lab', 'iv_fluid'], vitals: { hr: 90, rr: 18, spo2: 90 } }).level, 2);
});
test('langkah D anak: nadi 150 normal untuk bayi 2 tahun, bahaya untuk dewasa', () => {
  assert.equal(suggest(cfg, { resources: ['lab', 'rad'], vitals: { hr: 150, rr: 30, spo2: 98 } }, { months: 24 }).level, 3);
  assert.equal(dangerBand(cfg, 24).hr, 160);
});
test('calon ESI 3 tanpa TTV inti ditandai belum lengkap', () => {
  const r = suggest(cfg, { resources: ['lab', 'rad'] });
  assert.equal(r.level, 3); assert.equal(r.complete, false); assert.deepEqual(r.missing, ['hr', 'rr', 'spo2']);
});
test('jadwal retriage mengikuti level; ESI 1 tidak dijadwalkan', () => {
  const at = '2026-12-14T05:00:00.000Z';
  assert.equal(nextDue(cfg, 1, at), null);
  assert.equal(nextDue(cfg, 2, at), '2026-12-14T05:15:00.000Z');
  assert.equal(nextDue(cfg, 5, at), '2026-12-14T07:00:00.000Z');
});
test('verifikasi: perlu ulang bila level berubah setelah verifikasi dokter', () => {
  const h = [{ level: 3, profession: 'perawat' }, { level: 3, profession: 'dokter' }];
  assert.equal(verifyState(h).needed, false);
  assert.equal(verifyState([...h, { level: 3, profession: 'perawat' }]).needed, false);
  assert.equal(verifyState([...h, { level: 2, profession: 'perawat' }]).needed, true);
});
test('safety catch: GCS ≤ 8 → ESI 1', () => {
  const r = suggest(cfg, { gcs: 7, resources: [] });
  assert.equal(r.level, 1); assert.equal(r.step, 'A');
  assert.equal(suggest(cfg, { gcs: 9, resources: [] }).level, 5);
});
test('suhu bayi: < 28 hari demam ≥ 38 °C dan < 90 hari hipotermia → ESI 2', () => {
  const base = { resources: ['lab', 'rad'], vitals: { hr: 150, rr: 40, spo2: 98 } };
  assert.equal(suggest(cfg, { ...base, vitals: { ...base.vitals, temp: 38.4 } }, { months: 0, days: 20 }).level, 2);
  assert.equal(suggest(cfg, { ...base, vitals: { ...base.vitals, temp: 36.2 } }, { months: 2, days: 70 }).level, 2);
  assert.equal(suggest(cfg, { ...base, vitals: { ...base.vitals, temp: 38.4 } }, { months: 2, days: 70 }).level, 3);
});
test('suhu bayi tetap ESI 2 walau sumber daya 0, 1, atau belum dijawab (temuan review)', () => {
  for (const resources of [[], ['lab'], null]) assert.equal(suggest(cfg, { resources, vitals: { temp: 38.2 } }, { months: 0, days: 10 }).level, 2);
});
const OB = (o = {}) => ({ status: 'hamil', ga: 36, ...o });
test('obstetri: hipertensi berat, DJJ abnormal, gerak janin berkurang → ESI 2', () => {
  assert.equal(suggest(cfg, { resources: [], ob: OB(), vitals: { sbp: 165, dbp: 100 } }).level, 2);
  assert.equal(suggest(cfg, { resources: [], ob: OB({ fhr: 100 }) }).level, 2);
  assert.equal(suggest(cfg, { resources: [], ob: OB({ fm: 'berkurang' }) }).level, 2);
});
test('obstetri: kontraksi teratur / ketuban pecah sebelum 37 minggu → ESI 2; aterm tanpa tanda bahaya ikut sumber daya', () => {
  assert.equal(suggest(cfg, { resources: [], ob: OB({ ga: 33, contraction: 'regular' }) }).level, 2);
  assert.equal(suggest(cfg, { resources: [], ob: OB({ ga: 34, membranes: 'ruptured' }) }).level, 2);
  assert.equal(suggest(cfg, { resources: ['lab'], ob: OB({ ga: 39, contraction: 'regular', fhr: 140, fm: 'normal' }), vitals: { sbp: 120, dbp: 80 } }).level, 4);
});
test('obstetri: eklampsia (langkah A ob) → ESI 1; kode ob ditolak bila pasien tidak hamil/nifas', () => {
  assert.equal(suggest(cfg, { a: ['ob_eclampsia'], ob: OB() }).level, 1);
  assert.equal(suggest(cfg, { a: ['ob_eclampsia'], resources: [] }).level, 5);
});
test('obstetri: DJJ tidak dinilai sebelum 20 minggu; nifas perdarahan banyak → ESI 2', () => {
  assert.equal(suggest(cfg, { resources: [], ob: OB({ ga: 14, fhr: 170 }) }).level, 5);
  assert.equal(suggest(cfg, { resources: [], ob: { status: 'nifas', bleeding: 'heavy' } }).level, 2);
});
