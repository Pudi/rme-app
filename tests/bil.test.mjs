import test from 'node:test';
import assert from 'node:assert/strict';
import { accommodationDays, buildLines, totalsOf, capState, payerScope, rupiahShort, dayDiff } from '../lib/bil-calc.js';
import { BIL_DEFAULTS } from '../scripts/bil-schema.mjs';

/* Buku harga tiruan: tarif per kode (kelas II) + harga barang */
const PRICES = { 'LAYANAN|RI-REG': 250000, 'LAYANAN|RI-ICU': 1250000, 'TINDAKAN|TK-VIS-SP': 75000, 'TINDAKAN|TK-PEM-IGD': 50000, 'TINDAKAN|TK-KONS-SP': 100000, 'TINDAKAN|TK-EKG': 60000, 'TINDAKAN|TK-VENT': 1200000, 'TINDAKAN|TK-LAB': 40000 };
const book = {
  cito_pct: 25,
  tariff: (type, code, date, scope, classes) => (PRICES[`${type}|${code}`] ? { total: PRICES[`${type}|${code}`], class_used: classes[0], schedule_code: 'T-UJI', estimate: false } : null),
  meta: (type, code) => (PRICES[`${type}|${code}`] ? { name: `Item ${code}`, charge_unit: type === 'LAYANAN' ? 'HARI' : 'TINDAKAN', cito_allowed: true } : null),
  clinicService: () => null,
  procByIcd9: icd => ({ '89.52': { proc: { code: 'TK-EKG' }, ambiguous: 1 }, '96.71': { proc: { code: 'TK-VENT' }, ambiguous: 1 }, '38.93': { proc: { code: 'TK-EKG' }, ambiguous: 2 } }[icd] || null),
  serviceMap: src => (src === 'PK-GDS' ? { item_type: 'TINDAKAN', item_code: 'TK-LAB' } : null),
  goods: (kind, code) => (kind === 'OBAT' && code === 'PCT500' ? { price: 350, ef: '2026-01-01' } : null),
};
const S = { ...BIL_DEFAULTS, base_class: 'II' };
const asg = (id, care, start, end, klass = 'II') => ({ assignment_id: id, care_type: care, class_code: klass, started_at: start, ended_at: end, ward_name: 'Melati', bed_label: 'M-1' });
const enc = (extra = {}) => ({ encounter_id: 'e1', encounter_class: 'IMP', payer_code: 'UMUM', period_start: '2026-12-10T01:00:00Z', ...extra });
const build = (c = {}) => buildLines({ enc: enc(), today: '2026-12-14', assignments: [], procs: [], orders: [], resp: [], rx: [], manual: [], exclusions: new Map(), settings: S, book, ...c });

test('hari akomodasi: hitungan tengah malam, masuk-pulang hari yang sama = 1 hari', () => {
  const segs = accommodationDays([asg('a', 'inpatient', '2026-12-10T03:00:00Z', '2026-12-13T02:00:00Z')], '2026-12-14');
  assert.equal(segs[0].days, 3);
  const same = accommodationDays([asg('a', 'inpatient', '2026-12-10T03:00:00Z', '2026-12-10T09:00:00Z')], '2026-12-14');
  assert.equal(same[0].days, 1);
  const act = accommodationDays([asg('a', 'inpatient', '2026-12-10T03:00:00Z', null)], '2026-12-14');
  assert.equal(act[0].days, 4);
  assert.equal(dayDiff('2026-12-10', '2026-12-14'), 4);
});

test('akomodasi + visite per hari rawat dijumlahkan; kelas dari ruang', () => {
  const { lines, los } = build({ assignments: [asg('a', 'inpatient', '2026-12-10T03:00:00Z', null)] });
  const t = totalsOf(lines);
  assert.equal(los, 4);
  assert.equal(t.by_cat.AKOMODASI, 4 * 250000);
  assert.equal(t.by_cat.DOKTER, 4 * 75000);
  assert.equal(t.total, 1300000);
  assert.equal(t.unpriced, 0);
});

test('item tanpa tarif: tidak dijumlahkan, tercatat sebagai belum bertarif', () => {
  const { lines } = build({ orders: [{ item_id: 'o1', service_code: 'RAD-XX', name: 'USG', ordered_at: '2026-12-11T02:00:00Z', priority: 'routine' }, { item_id: 'o2', service_code: 'PK-GDS', name: 'Gula darah', ordered_at: '2026-12-11T02:00:00Z', priority: 'routine' }] });
  const t = totalsOf(lines);
  assert.equal(t.total, 40000);
  assert.equal(t.unpriced, 1);
  assert.equal(t.unpriced_items[0].name, 'USG');
});

test('baris dikecualikan keluar dari total tetapi tetap tampil dengan alasan', () => {
  const key = 'VIS:e1';
  const { lines } = build({ assignments: [asg('a', 'inpatient', '2026-12-10T03:00:00Z', null)], exclusions: new Map([[key, 'ditanggung paket']]) });
  const v = lines.find(l => l.key === key);
  assert.equal(v.excluded, true);
  assert.equal(v.excluded_reason, 'ditanggung paket');
  assert.equal(totalsOf(lines).total, 1000000);
  assert.equal(totalsOf(lines).excluded, 1);
});

test('ventilator per hari (ceil jam/24) dan kode ICD-9 ventilator tidak dihitung ganda', () => {
  const { lines } = build({
    assignments: [asg('a', 'icu', '2026-12-10T03:00:00Z', null)],
    procs: [{ id: 'p1', code: '96.71', display: 'Ventilasi mekanik', created_at: '2026-12-10T04:00:00Z' }],
    resp: [{ id: 'r1', kind: 'INVASIVE', start_at: '2026-12-10T04:00:00Z', end_at: '2026-12-12T07:00:00Z' }],
  });
  const ven = lines.filter(l => l.src === 'VENTILASI');
  assert.equal(ven.length, 1);
  assert.equal(ven[0].qty, 3); // 51 jam → 3 hari
  assert.equal(lines.filter(l => l.src === 'TINDAKAN').length, 0);
  assert.equal(totalsOf(lines).by_cat.TINDAKAN, 3 * 1200000);
});

test('tindakan ICD-9-CM ambigu ditandai periksa; kode tak terpetakan belum bertarif', () => {
  const { lines } = build({ procs: [{ id: 'p1', code: '38.93', display: 'Kateterisasi vena', created_at: '2026-12-11T02:00:00Z' }, { id: 'p2', code: '99.99', display: 'Lainnya', created_at: '2026-12-11T02:00:00Z' }] });
  assert.equal(lines.find(l => l.key === 'TDK:p1').check, true);
  const t = totalsOf(lines);
  assert.equal(t.check, 1);
  assert.equal(t.unpriced, 1);
});

test('resep: obat berharga terhitung, tanpa harga ditandai', () => {
  const { lines } = build({ rx: [{ item_id: 'i1', number: 'RX-1', dispensed_at: '2026-12-11T02:00:00Z', name: 'Parasetamol', qty: 20, unit: 'tab', drug_code: 'PCT500' }, { item_id: 'i2', number: 'RX-1', dispensed_at: '2026-12-11T02:00:00Z', name: 'Obat X', qty: 5, unit: 'tab', drug_code: 'XXX' }] });
  const t = totalsOf(lines);
  assert.equal(t.by_cat.OBAT, 7000);
  assert.equal(t.unpriced, 1);
});

test('entri manual: yang VOID diabaikan, harga beku dari saat entri', () => {
  const m = (id, status, price) => ({ id, status, kind: 'LAINNYA', name: 'Ambulans', qty: 2, unit: 'kali', unit_price: price, amount: 2 * price, service_date: '2026-12-12', price_source: 'MANUAL' });
  const { lines } = build({ manual: [m('m1', 'ACTIVE', 150000), m('m2', 'VOID', 999999)] });
  const t = totalsOf(lines);
  assert.equal(t.total, 300000);
  assert.equal(lines.filter(l => l.manual).length, 1);
  assert.equal(t.by_cat.LAIN, 300000);
});

test('rawat jalan/IGD: satu pemeriksaan dokter per kunjungan', () => {
  assert.equal(totalsOf(build({ enc: enc({ encounter_class: 'AMB' }) }).lines).total, 100000);
  assert.equal(totalsOf(build({ enc: enc({ encounter_class: 'EMER' }) }).lines).total, 50000);
});

test('plafon INA-CBG: rasio, sisa, dan status OK/WARN/OVER', () => {
  assert.equal(capState(1, null), null);
  assert.equal(capState(1, { cbg_tariff: 0 }), null);
  assert.equal(capState(5e6, { cbg_tariff: 10e6 }, 85).state, 'OK');
  assert.equal(capState(8.5e6, { cbg_tariff: 10e6 }, 85).state, 'WARN');
  const o = capState(10.5e6, { cbg_tariff: 10e6, cbg_code: 'A-1' }, 85);
  assert.equal(o.state, 'OVER');
  assert.equal(o.headroom, -500000);
  assert.equal(o.ratio, 105);
});

test('payerScope & format rupiah singkat', () => {
  assert.equal(payerScope('bpjs'), 'BPJS');
  assert.equal(payerScope('KSO'), 'PERUSAHAAN');
  assert.equal(payerScope('??'), 'UMUM');
  assert.equal(rupiahShort(1_500_000), 'Rp1,5 jt');
  assert.equal(rupiahShort(2_300_000_000), 'Rp2,3 M');
  assert.equal(rupiahShort(950), 'Rp950');
});
