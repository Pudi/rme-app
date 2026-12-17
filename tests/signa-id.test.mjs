import test from 'node:test';
import assert from 'node:assert/strict';
import { translateSigna, etiketSigna, blockedItems, SIGNA_THRESHOLD } from '../lib/signa-id.js';

/* Matriks uji validasi ("golden test cases") dari Blueprint SIM-Farmasi Bab 6.4 */
const GOLDEN = [
  ['S 1 dd 1 tab m. a.c.', { name: 'Omeprazole 20 mg', form: 'Kapsul/Tablet', unit: 'tablet' }, 'Diminum 1 kali sehari 1 tablet pada pagi hari, sebelum makan (30–60 menit sebelum makan).', 'PUTIH'],
  ['S b.i.d. 1 cap p.c.', { name: 'Cefixime 100 mg', form: 'Kapsul', unit: 'kapsul', atc: 'J01DD08' }, 'Diminum 2 kali sehari 1 kapsul, sesudah makan. Dihabiskan.', 'PUTIH'],
  ['S t.d.d. II cth p.c. agit.', { name: 'Amoxicillin 125 mg/5 mL', form: 'Dry Syrup', unit: 'botol', atc: 'J01CA04' }, 'Diminum 3 kali sehari 2 sendok takar (10 mL), sesudah makan. Kocok dahulu sebelum digunakan. Dihabiskan.', 'PUTIH'],
  ['S 3 dd 1 tab p.c. p.r.n. febris', { name: 'Paracetamol 500 mg', form: 'Tablet', unit: 'tablet' }, 'Diminum 3 kali sehari 1 tablet, sesudah makan, bila perlu jika demam.', 'PUTIH'],
  ['S 2 dd gtt II o.d.s.', { name: 'Tobramycin 0.3%', form: 'Tetes Mata', unit: 'botol' }, 'Diteteskan 2 kali sehari 2 tetes pada kedua mata (kanan dan kiri).', 'BIRU'],
  ['S 3 dd gtt III a.d.', { name: 'Ofloxacin', form: 'Tetes Telinga', unit: 'botol' }, 'Diteteskan 3 kali sehari 3 tetes pada telinga kanan.', 'BIRU'],
  ['S u.e. applic. loc. dol. 2 dd', { name: 'Natrium Diklofenak', form: 'Gel', unit: 'tube' }, 'Dioleskan 2 kali sehari tipis pada bagian yang sakit (untuk pemakaian luar).', 'BIRU'],
  ['S 1 dd 1 supp h.s. p.r.n. dolor', { name: 'Ketoprofen 100 mg', form: 'Suppositoria', unit: 'supp' }, 'Dimasukkan 1 kali sehari 1 suppositoria ke dalam dubur (anus) pada malam hari sebelum tidur, bila perlu jika nyeri.', 'BIRU'],
  ['S 1 tab s.l. stat (jika nyeri dada)', { name: 'Isosorbide Dinitrate 5 mg', form: 'Tablet SL', unit: 'tablet' }, 'Diletakkan 1 tablet di bawah lidah hingga larut segera (1 kali saja), bila perlu jika nyeri dada. Jangan dikunyah atau ditelan utuh.', 'PUTIH'],
  ['S 2 dd 2 puff inh.', { name: 'Salbutamol 100 mcg', form: 'Inhaler', unit: 'inhaler' }, 'Dihisap 2 kali sehari 2 semprot melalui alat inhaler. Kocok dahulu sebelum digunakan.', 'BIRU'],
];
GOLDEN.forEach(([raw, ctx, text, color], i) => test(`golden #${i + 1}: ${raw}`, () => {
  const r = translateSigna(raw, ctx);
  assert.equal(r.text, text);
  assert.equal(r.color, color);
  assert.equal(r.blocked, false, JSON.stringify(r.flags));
  assert.ok(r.confidence >= SIGNA_THRESHOLD);
}));

test('contoh Bab 4: "S 3 dd 1 tab pc (habiskan)" dan tetes mata o.d.', () => {
  assert.equal(translateSigna('S 3 dd 1 tab pc (habiskan)', { form: 'Tablet' }).text, 'Diminum 3 kali sehari 1 tablet, sesudah makan. Dihabiskan.');
  assert.equal(translateSigna('S 2 dd gtt II od', { form: 'Tetes Mata' }).text, 'Diteteskan 2 kali sehari 2 tetes pada mata kanan.');
  assert.equal(translateSigna('S 1 dd 1 cap ac mane', { form: 'Kapsul' }).text, 'Diminum 1 kali sehari 1 kapsul pada pagi hari, sebelum makan (30–60 menit sebelum makan).');
});

test('pecahan, campuran, dan Romawi: ss, I ss, ½, ¼', () => {
  assert.match(translateSigna('S 2 dd ½ tab', { form: 'Tablet' }).text, /^Diminum 2 kali sehari ½ tablet\.$/);
  assert.match(translateSigna('S 2 dd I ss tab', { form: 'Tablet' }).text, /1½ tablet/);
  assert.match(translateSigna('S 1 dd ¼ tab', { form: 'Tablet' }).text, /¼ tablet/);
  assert.match(translateSigna('S 3 dd 1 1/2 tab', { form: 'Tablet' }).text, /1½ tablet/);
  assert.match(translateSigna('S 3 dd IV gtt', { form: 'Tetes Mata' }).flags.map(f => f.code).join(), /LOKASI-TETES/);
});

test('vektor pagi-siang-malam dan rentang dosis', () => {
  assert.equal(translateSigna('1-0-1 tab', { form: 'Tablet' }).text, 'Diminum 2 kali sehari: 1 tablet pada pagi hari dan 1 tablet pada malam hari.');
  const r = translateSigna('S 3-4 dd 1-2 tab', { form: 'Tablet' });
  assert.equal(r.text, 'Diminum 3–4 kali sehari 1–2 tablet.');
});

test('interval jam (q.8.h, tiap 6 jam) dan mingguan/selang sehari', () => {
  assert.equal(translateSigna('S o.8.h 1 tab', { form: 'Tablet' }).text, 'Diminum tiap 8 jam 1 tablet.');
  assert.equal(translateSigna('1 tab tiap 6 jam', { form: 'Tablet' }).text, 'Diminum tiap 6 jam 1 tablet.');
  assert.equal(translateSigna('S alt. dieb. 1 tab', { form: 'Tablet' }).text, 'Diminum selang sehari (tiap 2 hari sekali) 1 tablet.');
  const w = translateSigna('1x seminggu 1 tab', { form: 'Tablet', name: 'Metotreksat' });
  assert.equal(w.text, 'Diminum 1 kali seminggu 1 tablet.');
  assert.ok(w.flags.some(f => f.code === 'MINGGUAN'));
});

test('bahasa Indonesia umum: 3x1, 3 x sehari 1, sesudah makan, malam', () => {
  assert.equal(translateSigna('3x1 tablet sesudah makan', { form: 'Tablet' }).text, 'Diminum 3 kali sehari 1 tablet, sesudah makan.');
  assert.equal(translateSigna('3 x 1', { form: 'Tablet', unit: 'tablet' }).text, 'Diminum 3 kali sehari 1 tablet.');
  assert.equal(translateSigna('2 x sehari 1 kapsul sebelum makan', { form: 'Kapsul' }).text, 'Diminum 2 kali sehari 1 kapsul, sebelum makan (30–60 menit sebelum makan).');
  assert.equal(translateSigna('1x1 tab malam', { form: 'Tablet' }).text, 'Diminum 1 kali sehari 1 tablet pada malam hari.');
  assert.equal(translateSigna('3 x 1 tab bila demam', { form: 'Tablet' }).text, 'Diminum 3 kali sehari 1 tablet, bila perlu jika demam.');
});

test('satuan dari master obat dipakai bila signa tidak menyebut satuan (keyakinan tetap lolos)', () => {
  const r = translateSigna('S 3 dd 1', { form: 'Tablet', unit: 'tablet' });
  assert.equal(r.text, 'Diminum 3 kali sehari 1 tablet.');
  assert.equal(r.blocked, false);
  const nu = translateSigna('S 3 dd 1', {});
  assert.equal(nu.blocked, true);
  assert.ok(nu.flags.some(f => f.code === 'SATUAN'));
});

test('guardrail: token tak dikenal, frekuensi/dosis hilang, DNU, s.u.c. → diblokir', () => {
  const oov = translateSigna('S 3 dd 1 tab xyz', { form: 'Tablet' });
  assert.equal(oov.blocked, true); assert.ok(oov.confidence < SIGNA_THRESHOLD); assert.ok(oov.flags.some(f => f.code === 'OOV'));
  assert.equal(translateSigna('S 1 tab', { form: 'Tablet' }).blocked, true); // tanpa frekuensi
  assert.equal(translateSigna('S 3 dd', { form: 'Tablet' }).blocked, true); // tanpa dosis
  assert.ok(translateSigna('S 10 U sc', { form: 'Injeksi' }).flags.some(f => f.code === 'DNU-U'));
  assert.equal(translateSigna('S 10 U sc', { form: 'Injeksi' }).blocked, true);
  assert.equal(translateSigna('S s.u.c.', { form: 'Tablet' }).blocked, true);
  assert.equal(translateSigna('', {}).blocked, true);
  assert.equal(translateSigna('S q.d. 1 tab', { form: 'Tablet' }).blocked, true); // q.d. dilarang → wajib dikonfirmasi apoteker
  assert.ok(translateSigna('S 3 dd 1.0 tab', { form: 'Tablet' }).flags.some(f => f.code === 'DNU-TRAILING-ZERO'));
});

test('o.d. dua arti: omni die untuk oral, oculus dexter untuk tetes mata, ambigu bila konteks tak jelas', () => {
  const oral = translateSigna('S o.d. 1 tab', { form: 'Tablet' });
  assert.equal(oral.text, 'Diminum 1 kali sehari 1 tablet.');
  assert.ok(oral.flags.some(f => f.code === 'OD-OMNIDIE'));
  assert.equal(translateSigna('S 2 dd gtt II o.d.', { form: 'Tetes Mata' }).text, 'Diteteskan 2 kali sehari 2 tetes pada mata kanan.');
  assert.equal(translateSigna('S o.d.', {}).blocked, true);
});

test('konflik rute × bentuk sediaan diblokir; tetes tanpa lokasi diblokir', () => {
  assert.equal(translateSigna('S 3 dd 1 tab u.e.', { form: 'Tablet' }).blocked, true);
  assert.equal(translateSigna('S 2 dd gtt II', { form: 'Tetes Mata' }).blocked, true);
});

test('warna etiket: oral putih; luar/tetes/inhaler/injeksi biru', () => {
  assert.equal(translateSigna('S 3 dd 1 tab', { form: 'Tablet' }).color, 'PUTIH');
  assert.equal(translateSigna('S 1 dd 1 amp i.v.', { form: 'Injeksi', unit: 'ampul' }).color, 'BIRU');
  assert.equal(translateSigna('S 1 dd 1 amp i.v.', { form: 'Injeksi', unit: 'ampul' }).text, 'Disuntikkan 1 kali sehari 1 ampul ke dalam pembuluh darah vena.');
  assert.equal(translateSigna('S 2 dd 1 ovul', { form: 'Ovula' }).color, 'BIRU');
});

test('etiketSigna: teks final apoteker menggantikan hasil mesin; blockedItems menyaring yang belum disetujui', () => {
  const a = etiketSigna('S 3 dd 1 tab xyz', { form: 'Tablet' }, '');
  assert.equal(a.needsApproval, true);
  const b = etiketSigna('S 3 dd 1 tab xyz', { form: 'Tablet' }, 'Diminum 3 kali sehari 1 tablet.');
  assert.equal(b.text, 'Diminum 3 kali sehari 1 tablet.'); assert.equal(b.needsApproval, false);
  const items = [{ id: 'a', name: 'X', signa: 'S 3 dd 1 tab xyz' }, { id: 'b', name: 'Y', signa: '3x1' }, { id: 'c', name: 'Z', signa: 'S 3 dd 1 tab xyz', signa_final: 'Diminum 3 kali sehari 1 tablet.' }];
  const bl = blockedItems(items, {}, () => ({ form: 'Tablet', unit: 'tablet' }));
  assert.deepEqual(bl.map(x => x.id), ['a']);
  assert.deepEqual(blockedItems(items, { a: 'Diminum 3 kali sehari 1 tablet.' }, () => ({ form: 'Tablet', unit: 'tablet' })), []);
});

test('deterministik: masukan sama → keluaran identik', () => {
  const x = translateSigna('S 3 dd 1 tab p.c. p.r.n. febris', { form: 'Tablet' }), y = translateSigna('S 3 dd 1 tab p.c. p.r.n. febris', { form: 'Tablet' });
  assert.deepEqual(x, y);
});
