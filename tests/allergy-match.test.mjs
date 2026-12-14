// Uji cek alergi obat (temuan kritis uji 15 kasus, kasus 7). Jalankan: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { allergyAlerts } from '../lib/allergy-match.js';

const pen = [{ category: 'obat', substance: 'Penisilin (amoksisilin)', severity: 'berat', reaction: 'Urtikaria, sesak' }];
const one = (item, allergies) => allergyAlerts([{ idx: 0, ...item }], allergies);

test('amoxicillin pada alergi penisilin → bahaya', () => {
  const a = one({ name: 'Amoxicillin 500 mg', atc: 'J01CA04', atc_name: 'amoxicillin' }, pen);
  assert.equal(a.length, 1); assert.equal(a[0].level, 'danger'); assert.equal(a[0].code, 'ALLERGY');
});
test('kelas penisilin dikenali lewat ATC walau nama berbeda (ampisilin-sulbaktam)', () => {
  const a = one({ name: 'Sultamicillin 375 mg', atc: 'J01CR04' }, [{ category: 'obat', substance: 'penicillin' }]);
  assert.equal(a[0]?.level, 'danger');
});
test('ceftriaxone pada alergi penisilin → peringatan reaksi silang', () => {
  const a = one({ name: 'Ceftriaxone 1 g', atc: 'J01DD04' }, pen);
  assert.equal(a[0]?.level, 'warn'); assert.equal(a[0]?.code, 'ALLERGY_CROSS');
});
test('obat tidak terkait → tanpa alert', () => {
  assert.equal(one({ name: 'Paracetamol 500 mg', atc: 'N02BE01' }, pen).length, 0);
});
test('ejaan Indonesia vs Inggris (seftriakson ~ ceftriaxone)', () => {
  assert.equal(one({ name: 'Ceftriaxone 1 g', atc: 'J01DD04' }, [{ category: 'obat', substance: 'Seftriakson' }])[0]?.level, 'danger');
});
test('alergi sulfa → kotrimoksazol bahaya, magnesium sulfat tidak', () => {
  const sulfa = [{ category: 'obat', substance: 'sulfa' }];
  assert.equal(one({ name: 'Kotrimoksazol 480 mg', atc: 'J01EE01' }, sulfa)[0]?.level, 'danger');
  assert.equal(one({ name: 'Magnesium sulfat 20%', atc: 'B05XA05' }, sulfa).length, 0);
});
test('alergi NSAID → ketorolac bahaya', () => {
  assert.equal(one({ name: 'Ketorolac 30 mg/mL', atc: 'M01AB15' }, [{ category: 'obat', substance: 'OAINS / NSAID' }])[0]?.level, 'danger');
});
test('obat racikan tanpa ATC tetap dicek lewat nama', () => {
  assert.equal(one({ name: 'Puyer amoksisilin 250 mg', atc: null }, pen)[0]?.level, 'danger');
});
test('"tidak ada alergi" (nka) diabaikan', () => {
  assert.equal(one({ name: 'Amoxicillin 500 mg', atc: 'J01CA04' }, [{ category: 'nka', substance: 'Tidak ada alergi yang diketahui' }]).length, 0);
});
test('kata generik "asam" tidak memicu alergi: alergi asam mefenamat vs asam folat → aman', () => {
  const a = allergyAlerts([{ idx: 0, name: 'Asam folat 1 mg', atc: 'B03BB01' }], [{ substance: 'asam mefenamat', category: 'drug' }]);
  assert.deepEqual(a, []);
  const b = allergyAlerts([{ idx: 0, name: 'Asam mefenamat 500 mg', atc: 'M01AG01' }], [{ substance: 'asam mefenamat', category: 'drug' }]);
  assert.equal(b[0]?.code, 'ALLERGY');
});
