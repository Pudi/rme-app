import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeRacik, applyRacikDose, racikAlerts, groupItems, templateType, nextRacikNo, fmtDose, cleanPrep, racikLabel, strengthPerMl, takaranPerDay, isLiquidForm } from '../lib/rx-racik.js';
import { labelItems } from '../lib/etiket-racik.js';
import { parseSigna } from '../lib/signa.js';

const comp = (name, dose, extra = {}) => ({ name, racik_no: 1, racik_form: 'puyer', racik_qty: 10, racik_dose: dose, signa: '3 x 1', ...extra });

test('normalizeRacik: qty = takaran × jumlah sediaan, signa & jumlah dari baris pertama', () => {
  const r = normalizeRacik([comp('Parasetamol', 0.5), comp('CTM', 0.25, { racik_qty: 99, signa: 'abaikan' }), { name: 'Amoksisilin', qty: 15 }]);
  assert.equal(r.error, null);
  assert.deepEqual(r.rows[0], { racik_no: 1, racik_form: 'puyer', racik_qty: 10, racik_dose: 0.5, racik_note: null, qty: 5, unit: null, signa: '3 x 1' });
  assert.equal(r.rows[1].qty, 2.5);
  assert.equal(r.rows[1].signa, '3 x 1');
  assert.equal(r.rows[2], null);
  assert.deepEqual(r.groups, [{ no: 1, members: [0, 1] }]);
});

test('normalizeRacik: nomor racikan dirapikan 1..n sesuai urutan kemunculan', () => {
  const r = normalizeRacik([comp('A', 1, { racik_no: 7 }), comp('B', 1, { racik_no: 3 }), comp('C', 1, { racik_no: 7 })]);
  assert.deepEqual(r.rows.map(x => x.racik_no), [1, 2, 1]);
  assert.equal(r.groups.length, 2);
});

test('normalizeRacik: menolak bentuk/jumlah/takaran/signa yang tidak valid', () => {
  assert.match(normalizeRacik([comp('A', 1, { racik_form: 'ampul' })]).error, /Bentuk racikan 1/);
  assert.match(normalizeRacik([comp('A', 1, { racik_qty: 0 })]).error, /Jumlah bungkus/);
  assert.match(normalizeRacik([comp('A', 1, { racik_qty: 500 })]).error, /Jumlah bungkus/);
  assert.match(normalizeRacik([comp('A', 0)]).error, /Takaran A/);
  assert.match(normalizeRacik([comp('A', 1, { signa: '  ' })]).error, /Aturan pakai racikan 1/);
  assert.match(normalizeRacik([comp('A', 100, { racik_qty: 100 })]).error, /Jumlah total/);
  assert.equal(normalizeRacik([{ name: 'X', qty: 1 }]).error, null);
});

test('applyRacikDose: dosis harian komponen = sediaan/hari × takaran', () => {
  const sig = parseSigna('3 x 1');
  assert.equal(sig.perDay, 3);
  assert.equal(applyRacikDose(sig, comp('A', 0.5)).perDay, 1.5);
  assert.equal(applyRacikDose(sig, comp('A', 0.25, { racik_form: 'kapsul' })).perDay, 0.75);
  // bukan racikan → tidak berubah
  assert.equal(applyRacikDose(sig, { racik_no: null }).perDay, 3);
  // signa bersatuan dosis dibiarkan
  const du = parseSigna('3 x 500 mg');
  assert.equal(applyRacikDose(du, comp('A', 0.5)).perDay, du.perDay);
  // salep tidak dinilai
  assert.equal(applyRacikDose(sig, comp('A', 1, { racik_form: 'salep' })).perDay, null);
});

test('racikAlerts: sediaan salut enterik/lepas lambat tidak boleh digerus (danger)', () => {
  const a = racikAlerts([{ idx: 0, name: 'Diklofenak 50 mg', form: 'Tablet salut enterik', racik_no: 1, racik_form: 'puyer' }, { idx: 1, name: 'Nifedipin ER 30 mg', form: 'Tablet', racik_no: 1, racik_form: 'kapsul' },
    { idx: 2, name: 'Parasetamol 500 mg', form: 'Tablet', racik_no: 1, racik_form: 'puyer' }]);
  assert.deepEqual(a.filter(x => x.code === 'RACIK_CRUSH').map(x => [x.idx, x.level]), [[0, 'danger'], [1, 'danger']]);
  assert.ok(!a.some(x => x.idx === 2));
  // salep: tidak digerus, tidak dinilai
  assert.equal(racikAlerts([{ idx: 0, name: 'Diklofenak SR', form: 'Tablet', racik_no: 1, racik_form: 'salep' }]).length, 0);
  // bukan racikan: tidak dinilai
  assert.equal(racikAlerts([{ idx: 0, name: 'Diklofenak SR', form: 'Tablet' }]).length, 0);
});

test('racikAlerts: narkotika & > 5 komponen = peringatan', () => {
  const six = Array.from({ length: 6 }, (_, i) => ({ idx: i, name: `Obat ${i}`, form: 'Tablet', racik_no: 2, racik_form: 'puyer', narcotic: i === 0 }));
  const a = racikAlerts(six);
  assert.equal(a.filter(x => x.code === 'RACIK_MANY').length, 1);
  assert.equal(a.find(x => x.code === 'RACIK_MANY').level, 'warn');
  assert.equal(a.find(x => x.code === 'RACIK_NARC').idx, 0);
  assert.equal(racikAlerts(six.slice(0, 5).map(x => ({ ...x, narcotic: false }))).length, 0);
});

test('groupItems & templateType & nextRacikNo', () => {
  const items = [{ name: 'Amox' }, comp('A', 1), { name: 'Sirup' }, comp('B', 1)];
  const g = groupItems(items);
  assert.deepEqual(g.map(x => x.type), ['single', 'racik', 'single']);
  assert.deepEqual(g[1].idxs, [1, 3]);
  assert.equal(nextRacikNo(items), 2);
  assert.equal(nextRacikNo([]), 1);
  assert.equal(templateType([{ name: 'A' }]), 'obat');
  assert.equal(templateType([comp('A', 1)]), 'racik');
  assert.equal(templateType(items), 'campuran');
  assert.equal(templateType(items, { items: [{ name: 'Set' }] }), 'operasi');
});

test('fmtDose & racikLabel', () => {
  assert.equal(fmtDose(0.5), '½'); assert.equal(fmtDose(0.25), '¼'); assert.equal(fmtDose(1.5), '1½'); assert.equal(fmtDose(2), '2'); assert.equal(fmtDose('0,3'), '0,3');
  assert.equal(racikLabel(comp('A', 1)), 'Racik 1 · puyer · 10 bungkus');
});

test('cleanPrep: kategori, nama kosong dibuang, batas jumlah item', () => {
  assert.equal(cleanPrep(null), null);
  assert.equal(cleanPrep({ items: [{ cat: 'alkes', name: '  ' }] }), null);
  const p = cleanPrep({ name: ' Paket SC ', items: [{ cat: 'ngawur', name: 'Handscoen steril 7,5', qty: '4', unit: 'pasang' }, { cat: 'instrumen', name: 'Set SC', qty: '' }] });
  assert.equal(p.name, 'Paket SC');
  assert.equal(p.items[0].cat, 'alkes'); assert.equal(p.items[0].qty, 4);
  assert.equal(p.items[1].qty, null);
  assert.equal(cleanPrep({ items: Array.from({ length: 200 }, (_, i) => ({ name: `x${i}` })) }).items.length, 80);
});

/* ---------- Sirup racik (v0.103.0) ---------- */
const sir = (name, dose, extra = {}) => ({ name, racik_no: 1, racik_form: 'sirup', racik_qty: 60, racik_dose: dose, signa: '3 x 1 sdt', ...extra });

test('sirup racik: qty = takaran × (volume ÷ 5 mL); komponen cair dalam mL', () => {
  const r = normalizeRacik([sir('Parasetamol 500', 0.5, { form: 'Tablet', racik_note: ' Sirup simplex ' }), sir('Ambroksol sirup', 2.5, { form: 'Sirup' })]);
  assert.equal(r.error, null);
  assert.equal(r.rows[0].qty, 6); // ½ tab × 12 sendok
  assert.equal(r.rows[0].unit, null);
  assert.equal(r.rows[1].qty, 30); // 2,5 mL × 12 sendok
  assert.equal(r.rows[1].unit, 'mL');
  assert.equal(r.rows[0].racik_note, 'Sirup simplex');
  assert.equal(r.rows[1].racik_note, 'Sirup simplex');
});

test('sirup racik: validasi volume, takaran cair, dan total cair per sendok', () => {
  assert.match(normalizeRacik([sir('A', 1, { racik_qty: 5 })]).error, /Volume botol racikan 1/);
  assert.match(normalizeRacik([sir('A', 1, { racik_qty: 900 })]).error, /Volume botol racikan 1/);
  assert.match(normalizeRacik([sir('Sirup A', 6, { form: 'Sirup' })]).error, /melebihi satu sendok takar/);
  assert.match(normalizeRacik([sir('Sirup A', 3, { form: 'Sirup' }), sir('Sirup B', 3, { form: 'Sirup' })]).error, /Total komponen cair/);
  assert.equal(normalizeRacik([sir('Sirup A', 2.5, { form: 'Sirup' }), sir('Sirup B', 2.5, { form: 'Suspensi' }), sir('Tab', 1, { form: 'Tablet' })]).error, null);
  assert.match(normalizeRacik([sir('A', 1, { signa: '' })]).error, /Aturan pakai/);
});

test('takaranPerDay: signa sirup → sendok takar (5 mL) per hari', () => {
  const t = s => takaranPerDay(s, parseSigna(s));
  assert.equal(t('3 x 1 sdt'), 3);
  assert.equal(t('3 x 2 sdt'), 6);
  assert.equal(t('3 x 1 sdm'), 9);
  assert.equal(t('3 x 5 ml'), 3);
  assert.equal(t('2 x 1/2 sdt'), 1);
  assert.equal(t('tiap 8 jam 1 sdt'), 3);
  assert.equal(t('3 x 1'), 3); // tanpa satuan = sendok takar
  assert.equal(t('3 x 500 mg'), null); // bersatuan dosis
});

test('strengthPerMl & isLiquidForm', () => {
  assert.deepEqual(strengthPerMl('125 mg/5 mL'), { value: 25, uom: 'mg' });
  assert.deepEqual(strengthPerMl('100 mg/mL'), { value: 100, uom: 'mg' });
  assert.deepEqual(strengthPerMl('1000 IU/ml'), { value: 1000, uom: 'U' });
  assert.equal(strengthPerMl('500 mg'), null);
  assert.ok(isLiquidForm('Sirup') && isLiquidForm('Suspensi') && isLiquidForm('Tetes oral'));
  assert.ok(!isLiquidForm('Tablet') && !isLiquidForm(''));
});

test('applyRacikDose sirup: padat = tab per sendok × sendok/hari; cair = mL × mg/mL × sendok/hari', () => {
  const sig = parseSigna('3 x 1 sdt');
  assert.equal(applyRacikDose(sig, sir('Parasetamol', 0.5, { signa: '3 x 1 sdt' }), { form: 'Tablet', strength: '500 mg' }).perDay, 1.5);
  const liq = applyRacikDose(sig, sir('Ambroksol sirup', 2.5, { signa: '3 x 1 sdt' }), { form: 'Sirup', strength: '15 mg/5 mL' });
  assert.equal(liq.doseUom, 'mg');
  assert.equal(liq.perDay, 3 * 2.5 * 3); // 22,5 mg/hari
  // kekuatan cair tidak terbaca → tidak dinilai (tanpa alert signa palsu)
  const nu = applyRacikDose(sig, sir('Sirup X', 2.5, { signa: '3 x 1 sdt' }), { form: 'Sirup', strength: 'sesuai kemasan' });
  assert.equal(nu.perDay, null); assert.equal(nu.topical, true);
  // sendok makan: 3 × 1 sdm = 9 sendok takar/hari
  assert.equal(applyRacikDose(parseSigna('3 x 1 sdm'), sir('Parasetamol', 0.5, { signa: '3 x 1 sdm' }), { form: 'Tablet' }).perDay, 4.5);
});

test('racikAlerts sirup: tablet salut enterik tetap dilarang digerus, komponen cair tidak; info sirup sekali per racikan', () => {
  const a = racikAlerts([{ idx: 0, name: 'Diklofenak salut enterik', form: 'Tablet salut enterik', racik_no: 1, racik_form: 'sirup' }, { idx: 1, name: 'Ambroksol', form: 'Sirup', racik_no: 1, racik_form: 'sirup' }]);
  assert.deepEqual(a.filter(x => x.code === 'RACIK_CRUSH').map(x => x.idx), [0]);
  assert.equal(a.filter(x => x.code === 'RACIK_SIRUP').length, 1);
  assert.equal(a.find(x => x.code === 'RACIK_SIRUP').level, 'info');
});

test('etiket: sirup racik satu etiket, volume botol & pembawa, tanpa satuan obat pada signa', () => {
  const all = [
    { id: 'a', name: 'Parasetamol', qty: 6, unit: 'tab', signa: '3 x 1 sdt', racik_no: 1, racik_form: 'sirup', racik_qty: 60, racik_note: 'Sirup simplex', drug_form: 'Tablet' },
    { id: 'b', name: 'Ambroksol sirup', qty: 30, unit: 'mL', signa: '3 x 1 sdt', racik_no: 1, racik_form: 'sirup', racik_qty: 60, racik_note: 'Sirup simplex', drug_form: 'Sirup' },
  ];
  const out = labelItems(all, ['a', 'b']);
  assert.equal(out.length, 1);
  assert.match(out[0].name, /^Racikan 1 \(sirup\): Parasetamol \+ Ambroksol sirup$/);
  assert.equal(out[0].qty, 60); assert.equal(out[0].unit, 'mL'); assert.equal(out[0].signa_unit, '');
  assert.match(out[0].note, /ad 60 mL Sirup simplex/);
  assert.equal(out[0].drug_form, 'sirup');
});
