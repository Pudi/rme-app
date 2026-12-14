/* Cek obat vs alergi pasien (v0.81.3) — murni (tanpa DB), dipakai checkPrescription dan uji otomatis.
   Pencocokan:
   1. Nama zat: kata pada catatan alergi (≥ 4 huruf) muncul di nama obat / nama zat ATC → BAHAYA.
   2. Kelas obat: kata kunci kelas (mis. "penisilin", "sulfa", "NSAID") atau zat anggota kelas → semua obat ber-ATC kelas itu → BAHAYA.
   3. Reaksi silang: penisilin ↔ sefalosporin/karbapenem (beta-laktam) → PERINGATAN.
   Ejaan Indonesia & Inggris disamakan (amoksisilin = amoxicillin, seftriakson = ceftriaxone).
   Ini alat bantu keselamatan, bukan pengganti telaah klinis; daftar kelas dapat diperluas Komite Farmasi & Terapi. */

export const norm = s => ` ${String(s || '').toLowerCase()
  .replace(/ph/g, 'f').replace(/x/g, 'ks').replace(/c([eiy])/g, 's$1').replace(/c/g, 'k').replace(/q/g, 'k')
  .replace(/([a-z])\1+/g, '$1').replace(/[^a-z0-9]+/g, ' ').trim()} `;

const STOP = new Set(['alergi', 'obat', 'tablet', 'kapsul', 'injeksi', 'sirup', 'golongan', 'turunan', 'semua', 'reaksi', 'gatal', 'ruam', 'sesak', 'berat', 'ringan', 'sedang',
  /* kata generik / garam: tidak boleh memicu kecocokan sendiri (asam mefenamat ≠ asam folat) */
  'asam', 'acid', 'natrium', 'sodium', 'kalium', 'potasium', 'kalsium', 'garam', 'hidroklorida', 'hydrokloride', 'klorida', 'sulfat',
  'fosfat', 'sitrat', 'maleat', 'mesilat', 'besilat', 'tartrat', 'suksinat', 'asetat', 'glukonat', 'karbonat', 'bikarbonat', 'dengan']);

/* Kelas: kata kunci (sudah dinormalisasi oleh norm) → prefiks ATC; cross = prefiks ATC reaksi silang (peringatan) */
export const CLASSES = [
  { key: 'penisilin', label: 'golongan penisilin', words: ['penisilin', 'amoksisilin', 'ampisilin', 'kloksasilin', 'dikloksasilin', 'flukloksasilin', 'piperasilin', 'benzatin', 'sulbasilin'], atc: ['J01C'],
    cross: { atc: ['J01DB', 'J01DC', 'J01DD', 'J01DE', 'J01DI', 'J01DH'], why: 'reaksi silang beta-laktam (penisilin ↔ sefalosporin/karbapenem)' } },
  { key: 'sefalosporin', label: 'golongan sefalosporin', words: ['sefalosporin', 'sefadroksil', 'sefaleksin', 'sefazolin', 'sefuroksim', 'sefiksim', 'seftriakson', 'sefotaksim', 'seftazidim', 'sefoperazon', 'sefepim'], atc: ['J01DB', 'J01DC', 'J01DD', 'J01DE', 'J01DI'],
    cross: { atc: ['J01C', 'J01DH'], why: 'reaksi silang beta-laktam (sefalosporin ↔ penisilin/karbapenem)' } },
  { key: 'betalaktam', label: 'golongan beta-laktam', words: ['beta laktam', 'betalaktam'], atc: ['J01C', 'J01D'] },
  { key: 'karbapenem', label: 'golongan karbapenem', words: ['karbapenem', 'meropenem', 'imipenem', 'ertapenem'], atc: ['J01DH'] },
  { key: 'sulfa', label: 'golongan sulfonamida', words: ['sulfa', 'sulfonamid', 'kotrimoksazol', 'sulfametoksazol'], atc: ['J01E'] },
  { key: 'kuinolon', label: 'golongan kuinolon', words: ['kuinolon', 'fluorokuinolon', 'siprofloksasin', 'levofloksasin', 'moksifloksasin', 'ofloksasin'], atc: ['J01MA'] },
  { key: 'makrolid', label: 'golongan makrolida', words: ['makrolid', 'eritromisin', 'azitromisin', 'klaritromisin'], atc: ['J01FA'] },
  { key: 'tetrasiklin', label: 'golongan tetrasiklin', words: ['tetrasiklin', 'doksisiklin', 'minosiklin'], atc: ['J01AA'] },
  { key: 'aminoglikosida', label: 'golongan aminoglikosida', words: ['aminoglikosid', 'gentamisin', 'amikasin', 'streptomisin'], atc: ['J01G'] },
  { key: 'nsaid', label: 'golongan OAINS/NSAID', words: ['nsaid', 'oains', 'antiinflamasi nonsteroid', 'ibuprofen', 'ketorolak', 'diklofenak', 'meloksikam', 'piroksikam', 'asam mefenamat', 'naproksen', 'aspirin', 'asetosal', 'asam asetilsalisilat'], atc: ['M01A', 'N02BA', 'B01AC06'] },
  { key: 'metamizol', label: 'metamizol', words: ['metamizol', 'antalgin', 'dipiron'], atc: ['N02BB02'] },
  { key: 'opioid', label: 'golongan opioid', words: ['opioid', 'morfin', 'kodein', 'tramadol', 'fentanil', 'petidin'], atc: ['N02A'] },
  { key: 'parasetamol', label: 'parasetamol', words: ['parasetamol', 'asetaminofen'], atc: ['N02BE01'] },
];

const has = (hay, word) => hay.includes(` ${word.trim()}`); // awal kata; akhiran ejaan (mis. -e) tetap cocok
/* kata ≥ 6 huruf: cocok sebagai awal kata (seftriakson ~ seftriaksone); kata 4–5 huruf: harus kata utuh (sulfa ≠ sulfat) */
const hit = (hay, w) => (w.length >= 6 ? has(hay, w) : hay.includes(` ${w} `));
const atcIn = (atc, list) => !!atc && list.some(p => atc.toUpperCase().startsWith(p));

/* items: [{ idx, name, atc, atc_name }] · allergies: [{ substance, severity, category, reaction }]
   → alerts [{ level, code: 'ALLERGY'|'ALLERGY_CROSS', idx, title, detail }] */
export function allergyAlerts(items = [], allergies = []) {
  const list = allergies.filter(a => a && a.category !== 'nka' && String(a.substance || '').trim());
  const out = [];
  for (const it of items) {
    const hay = norm(`${it.name || ''} ${it.atc_name || ''}`);
    const atc = String(it.atc || '').toUpperCase() || null;
    let found = null, cross = null;
    for (const a of list) {
      const s = norm(a.substance);
      const words = s.trim().split(' ').filter(w => w.length >= 4 && !/^\d/.test(w) && !STOP.has(w));
      const classes = CLASSES.filter(c => c.words.some(w => hit(s, w)));
      const direct = words.find(w => hit(hay, w));
      const cls = classes.find(c => atcIn(atc, c.atc) || c.words.some(w => hit(hay, w)));
      if (direct || cls) { found = { a, why: direct ? `nama zat cocok ("${a.substance}")` : `${cls.label} ("${a.substance}")` }; break; }
      const cr = classes.find(c => c.cross && atcIn(atc, c.cross.atc));
      if (cr && !cross) cross = { a, why: cr.cross.why };
    }
    const sev = x => (x.a.severity ? ` · derajat ${x.a.severity}` : '') + (x.a.reaction ? ` · reaksi: ${x.a.reaction}` : '');
    if (found) out.push({ level: 'danger', code: 'ALLERGY', idx: it.idx, key: `ALLERGY:${it.idx}`, title: `${it.name}: pasien alergi ${found.a.substance}`,
      detail: `Cocok karena ${found.why}${sev(found)}. Ganti obat; bila tetap diberikan, tulis alasan klinis dan siapkan penanganan reaksi.` });
    else if (cross) out.push({ level: 'warn', code: 'ALLERGY_CROSS', idx: it.idx, key: `ALLERGY_CROSS:${it.idx}`, title: `${it.name}: kemungkinan reaksi silang dengan alergi ${cross.a.substance}`,
      detail: `${cross.why}${sev(cross)}. Pertimbangkan alternatif atau pantau ketat.` });
  }
  return out;
}
