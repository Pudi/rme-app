/* Mesin penerjemah signa Latin → kalimat aturan pakai Bahasa Indonesia untuk etiket (SIM-Farmasi, Blueprint Bab 6 / ADR-002).
   Deterministik (kamus + aturan, TANPA model generatif): hasil dapat diaudit dan identik untuk masukan yang sama.
   Pipeline 6 tahap: (1) normalisasi, (2) frasa majemuk, (3) tag kamus (FREQ/DOSE/UNIT/ROUTE/TIME/COND/DUR), (4) disambiguasi konteks
   (bentuk sediaan/rute/ATC dari master obat), (5) pagar keamanan (singkatan terlarang, token tak dikenal, konflik rute) + skor keyakinan,
   (6) perakitan kalimat 7 slot: KATA KERJA + FREKUENSI + DOSIS & SATUAN + LOKASI + WAKTU + KONDISI + INSTRUKSI TAMBAHAN.
   Keyakinan < ambang (bawaan 0,95) = cetak diblokir sampai apoteker menyunting/menyetujui teks (human-in-the-loop).
   Modul murni tanpa impor agar dipakai server, klien, dan uji otomatis. Tabel singkatan = praktik umum farmasetika; wajib disahkan KFT. */

export const SIGNA_THRESHOLD = 0.95;

const ROMAN = { i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8 };
const fmtNum = n => {
  if (n == null || Number.isNaN(n)) return '';
  const whole = Math.floor(n + 1e-9), frac = Math.round((n - whole) * 100) / 100;
  const F = { 0: '', 0.25: '¼', 0.5: '½', 0.75: '¾' };
  if (frac in F) return whole === 0 && frac > 0 ? F[frac] : `${whole}${F[frac]}`;
  return String(Math.round(n * 100) / 100).replace('.', ',');
};
const toNum = s => { const m = String(s).match(/^(\d+)\/(\d+)$/); return m ? Number(m[1]) / Number(m[2]) : Number(String(s).replace(',', '.')); };

/* ---------- Kamus (Tahap 3) ---------- */
const UNITS = {
  tab: { id: 'tab', one: 'tablet', verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, tabs: 'tab', tablet: 'tab', tabella: 'tab',
  cap: { id: 'cap', one: 'kapsul', verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, caps: 'cap', kaps: 'cap', kapsul: 'cap', capsula: 'cap',
  kapl: { id: 'kapl', one: 'kaplet', verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, capl: 'kapl', kaplet: 'kapl', caplet: 'kapl',
  pulv: { id: 'pulv', one: 'bungkus', verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, puv: 'pulv', pulveres: 'pulv', puyer: 'pulv', bungkus: 'pulv', bks: 'pulv', pot: { id: 'pot', one: 'pot', verb: 'Dioleskan', color: 'BIRU', cat: 'topikal' },
  cth: { id: 'cth', one: 'sendok takar', ml: 5, verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, cochlear: 'cth', sdt: 'cth', sendok: 'cth',
  cp: { id: 'cp', one: 'sendok makan', ml: 15, verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, corig: 'cp', sdm: 'cp',
  ml: { id: 'ml', one: 'mL', verb: 'Diminum', color: 'PUTIH', cat: 'oral' }, cc: 'ml', milliliter: 'ml',
  gtt: { id: 'gtt', one: 'tetes', verb: 'Diteteskan', color: 'BIRU', cat: 'tetes' }, guttae: 'gtt', tetes: 'gtt', tts: 'gtt',
  puff: { id: 'puff', one: 'semprot', verb: 'Disemprotkan', color: 'BIRU', cat: 'inhalasi' }, semprot: 'puff', hisap: 'puff', inhalatio: 'puff',
  supp: { id: 'supp', one: 'suppositoria', verb: 'Dimasukkan', color: 'BIRU', cat: 'rektal', loc: 'ke dalam dubur (anus)' }, suppos: 'supp', suppositoria: 'supp',
  ovul: { id: 'ovul', one: 'ovula', verb: 'Dimasukkan', color: 'BIRU', cat: 'vagina', loc: 'ke dalam vagina' }, ovula: 'ovul',
  ung: { id: 'ung', one: 'salep', verb: 'Dioleskan', color: 'BIRU', cat: 'topikal' }, ungt: 'ung', unguentum: 'ung', salep: 'ung',
  cr: { id: 'cr', one: 'krim', verb: 'Dioleskan', color: 'BIRU', cat: 'topikal' }, cream: 'cr', krim: 'cr', cremor: 'cr',
  gel: { id: 'gel', one: 'gel', verb: 'Dioleskan', color: 'BIRU', cat: 'topikal' },
  lot: { id: 'lot', one: 'losion', verb: 'Dioleskan', color: 'BIRU', cat: 'topikal' }, lotio: 'lot', losion: 'lot',
  emp: { id: 'emp', one: 'koyo', verb: 'Ditempelkan', color: 'BIRU', cat: 'topikal' }, patch: 'emp', koyo: 'emp', emplastrum: 'emp',
  collut: { id: 'collut', one: 'obat kumur', verb: 'Dikumur (jangan ditelan)', color: 'BIRU', cat: 'topikal' }, garg: 'collut', gargarisma: 'collut', collutio: 'collut',
  amp: { id: 'amp', one: 'ampul', verb: 'Disuntikkan', color: 'BIRU', cat: 'injeksi' }, ampul: 'amp', ampulla: 'amp',
  vial: { id: 'vial', one: 'vial', verb: 'Disuntikkan', color: 'BIRU', cat: 'injeksi' }, flakon: 'vial',
  inj: { id: 'inj', one: 'suntikan', verb: 'Disuntikkan', color: 'BIRU', cat: 'injeksi' }, injectio: 'inj', suntikan: 'inj',
  syr: { id: 'syr', one: 'sendok takar', ml: 5, verb: 'Diminum', color: 'PUTIH', cat: 'oral', implicit: true }, susp: { id: 'susp', one: 'sendok takar', ml: 5, verb: 'Diminum', color: 'PUTIH', cat: 'oral', implicit: true },
};
const unitOf = w => { let u = UNITS[w]; if (typeof u === 'string') u = UNITS[u]; return u && !u.implicit ? u : null; };

const FREQ_WORDS = { sdd: 1, semel: 1, bdd: 2, bid: 2, bis: 2, tdd: 3, tid: 3, ter: 3, qdd: 4, qid: 4, quater: 4, quinq: 5, quinquies: 5, sex: 6, sexies: 6 };
const TIME = {
  ac: ['meal', 'sebelum makan (30–60 menit sebelum makan)'], pc: ['meal', 'sesudah makan'], dc: ['meal', 'saat makan (bersama suapan makanan)'],
  sebelum_makan: ['meal', 'sebelum makan (30–60 menit sebelum makan)'], sesudah_makan: ['meal', 'sesudah makan'], saat_makan: ['meal', 'saat makan (bersama suapan makanan)'],
  ante_jentac: ['meal', 'sebelum sarapan pagi'], post_prand: ['meal', 'sesudah makan siang'],
  mane: ['tod', 'pada pagi hari'], pagi: ['tod', 'pada pagi hari'], siang: ['tod', 'pada siang hari'], vesp: ['tod', 'pada sore hari'], vespere: ['tod', 'pada sore hari'], sore: ['tod', 'pada sore hari'],
  nocte: ['tod', 'pada malam hari'], malam: ['tod', 'pada malam hari'], hs: ['tod', 'pada malam hari sebelum tidur'], an: ['tod', 'pada malam hari sebelum tidur'], sebelum_tidur: ['tod', 'pada malam hari sebelum tidur'],
  mv: ['tod', 'pada pagi dan sore hari'], mn: ['tod', 'pada pagi dan malam hari'], om: ['tod', 'setiap pagi'], on: ['tod', 'setiap malam'],
};
const SYMPTOM = {
  febris: 'demam', febr: 'demam', demam: 'demam', dolor: 'nyeri', dol: 'nyeri', nyeri: 'nyeri', tussis: 'batuk', batuk: 'batuk', nausea: 'mual atau muntah', vomit: 'mual atau muntah', mual: 'mual atau muntah', muntah: 'mual atau muntah',
  pruritus: 'gatal', gatal: 'gatal', diarrh: 'diare', diare: 'diare', dyspnea: 'sesak napas', sesak: 'sesak napas', insomnia: 'sulit tidur',
};
const ROUTES = {
  po: { id: 'po', cat: 'oral', color: 'PUTIH' }, ui: { id: 'ui', cat: 'oral', color: 'PUTIH' },
  sl: { id: 'sl', cat: 'oral', color: 'PUTIH', verb: 'Diletakkan', loc: 'di bawah lidah hingga larut', extra: 'Jangan dikunyah atau ditelan utuh.' },
  bucc: { id: 'bucc', cat: 'oral', color: 'PUTIH', verb: 'Diletakkan', loc: 'di antara gusi dan pipi bagian dalam' },
  ue: { id: 'ue', cat: 'topikal', color: 'BIRU', verb: 'Dioleskan', paren: 'untuk pemakaian luar' },
  applic: { id: 'applic', cat: 'topikal', color: 'BIRU', verb: 'Dioleskan' },
  nasal: { id: 'nasal', cat: 'nasal', color: 'BIRU', verb: 'Diteteskan', loc: 'ke dalam lubang hidung' },
  inh: { id: 'inh', cat: 'inhalasi', color: 'BIRU', verb: 'Dihisap', loc: 'melalui alat inhaler' },
  rect: { id: 'rect', cat: 'rektal', color: 'BIRU', verb: 'Dimasukkan', loc: 'ke dalam dubur (anus)' },
  vag: { id: 'vag', cat: 'vagina', color: 'BIRU', verb: 'Dimasukkan', loc: 'ke dalam vagina' },
  iv: { id: 'iv', cat: 'injeksi', color: 'BIRU', verb: 'Disuntikkan', loc: 'ke dalam pembuluh darah vena' },
  im: { id: 'im', cat: 'injeksi', color: 'BIRU', verb: 'Disuntikkan', loc: 'ke dalam otot' },
  sc: { id: 'sc', cat: 'injeksi', color: 'BIRU', verb: 'Disuntikkan', loc: 'di bawah jaringan kulit' },
  ic: { id: 'ic', cat: 'injeksi', color: 'BIRU', verb: 'Disuntikkan', loc: 'di dalam lapisan kulit' },
  locdol: { id: 'locdol', cat: 'topikal', color: 'BIRU', loc: 'pada bagian yang sakit' },
};
const EYE = { od: 'pada mata kanan', os: 'pada mata kiri', ods: 'pada kedua mata (kanan dan kiri)', ou: 'pada kedua mata (kanan dan kiri)', ol: 'pada mata kiri' };
const EAR = { ad: 'pada telinga kanan', as: 'pada telinga kiri', ads: 'pada kedua telinga (kanan dan kiri)', au: 'pada kedua telinga (kanan dan kiri)', al: 'pada telinga kiri' };
const ROUTE_ALIAS = { ext: 'ue', per_os: 'po', subling: 'sl', buccalis: 'bucc', usus_externus: 'ue', usus_internus: 'ui', intranasal: 'nasal', inhalasi: 'inh', per_rectum: 'rect', rektal: 'rect', per_vaginam: 'vag', vagina: 'vag', intravena: 'iv', intramuskular: 'im', subkutan: 'sc', intrakutan: 'ic', intraderm: 'ic', subcut: 'sc', rect: 'rect', vag: 'vag', oral: 'po' };
const STOP = new Set(['s', 'sig', 'signa', 'dd', 'et', 'dan', 'x', 'kali', 'sehari', 'hari', 'per', 'de', 'die', 'pada', 'untuk', 'obat', 'diminum', 'minum', 'tiap', 'setiap', 'sekali', 'saja', 'secara', 'satu', 'dua', 'tiga']);
const NUMWORD = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6 };
const ANTIBIOTIC_NAME = /(amoksisilin|amoxicillin|ampisilin|ampicillin|cefix|sefiks|cefadroxil|sefadroksil|cefotaxim|ceftriax|ceftazid|cefazolin|sefaleksin|cephalexin|cefuroxim|siprofloksasin|ciprofloxacin|levofloxacin|levofloksasin|moxifloxacin|azithromycin|azitromisin|klaritromisin|clarithromycin|eritromisin|erythromycin|doksisiklin|doxycycline|klindamisin|clindamycin|metronidazol|metronidazole|kotrimoksazol|cotrimoxazole|meropenem|gentamisin|gentamicin|rifampisin|rifampicin|isoniazid|etambutol|ethambutol|pirazinamid|pyrazinamide|linezolid|kloramfenikol|chloramphenicol)/i;

/* ---------- Tahap 1–2: normalisasi & frasa majemuk ---------- */
function prep(raw) {
  let s = String(raw ?? '').replace(/½/g, ' 1/2 ').replace(/¼/g, ' 1/4 ').replace(/¾/g, ' 3/4 ').normalize('NFKC').replace(/\u2044/g, '/').toLowerCase();
  const paren = [];
  s = s.replace(/\(([^)]*)\)/g, (_, t) => { paren.push(t.trim()); return ' '; });
  s = s.replace(/[×✕]/g, ' x ').replace(/[–—]/g, '-').replace(/[;,]/g, ' ').replace(/\s+/g, ' ');
  return { s: ` ${s.trim()} `, paren };
}
const PHRASES = [
  // [pola, pengganti] — urutan penting (spesifik → umum)
  [/\bp\.?\s?r\.?\s?n\.?(?=\s|$)/g, ' ~prn '], [/\bs\.?\s?n\.?\s?s\.?(?=\s|$)/g, ' ~prn '], [/\bs\.?\s?o\.?\s?s\.?(?=\s|$)/g, ' ~prn '], [/\bk\/p\b|\bkalau perlu\b|\bbila perlu\b|\bjika perlu\b|\bapabila perlu\b/g, ' ~prn '],
  [/\bloc\.?\s?dol\.?(?=\s|$)/g, ' ~locdol '], [/\bloco\s+dolenti\b/g, ' ~locdol '],
  [/\bper\s+os\b/g, ' ~po '], [/\bp\.\s?o\.(?=\s|$)/g, ' ~po '], [/\bu\.\s?i\.(?=\s|$)/g, ' ~ui '], [/\bu\.\s?e\.(?=\s|$)/g, ' ~ue '], [/\bext(?:ernus)?\.?(?=\s|$)/g, ' ~ue '],
  [/\bs\.\s?l\.(?=\s|$)|\bsubling\.?(?=\s|$)|\bsublingual\w*/g, ' ~sl '], [/\bbucc\w*\.?/g, ' ~bucc '], [/\bi\.\s?n\.(?=\s|$)/g, ' ~nasal '], [/\bintranasal\b/g, ' ~nasal '],
  [/\bi\.\s?v\.(?=\s|$)/g, ' ~iv '], [/\bi\.\s?m\.(?=\s|$)/g, ' ~im '], [/\bs\.\s?c\.(?=\s|$)|\bsubcut\.?(?=\s|$)/g, ' ~sc '], [/\bi\.\s?c\.(?=\s|$)|\bintraderm\.?(?=\s|$)/g, ' ~ic '],
  [/\bp\.\s?r\.(?=\s|$)|\brect\.?(?=\s|$)|\bper\s+rectum\b/g, ' ~rect '], [/\bp\.\s?v\.(?=\s|$)|\bvag\.?(?=\s|$)|\bper\s+vaginam\b/g, ' ~vag '],
  [/\ba\.\s?c\.(?=\s|$)/g, ' ~ac '], [/\bp\.\s?c\.(?=\s|$)/g, ' ~pc '], [/\bd\.\s?c\.(?=\s|$)|\bc\.\s?c\.(?=\s|$)|\bdurante\s+coenam\b|\bcum\s+cibo\b|\bc\.\s?cibo\b/g, ' ~dc '],
  [/\bh\.\s?s\.(?=\s|$)|\bhora\s+somni\b/g, ' ~hs '], [/\ba\.\s?n\.(?=\s|$)|\bante\s+noctem\b/g, ' ~hs '],
  [/\bm\.\s?et\s+v\.?(?=\s|$)|\bmane\s+et\s+vespere\b/g, ' ~mv '], [/\bm\.\s?et\s+n\.?(?=\s|$)|\bmane\s+et\s+nocte\b/g, ' ~mn '],
  [/\bo\.\s?m\.(?=\s|$)|\bomni\s+mane\b/g, ' ~om '], [/\bo\.\s?n\.(?=\s|$)|\bomni\s+nocte\b/g, ' ~on '], [/\bm\.(?=\s|$)/g, ' ~mane '], [/\bv\.(?=\s|$)/g, ' ~vesp '], [/\bn\.(?=\s|$)/g, ' ~nocte '],
  [/\bante\s+jentac\w*\.?/g, ' ~ante_jentac '], [/\bpost\s+prand\w*\.?/g, ' ~post_prand '],
  [/\b(?:sebelum|sblm)\s+makan\b/g, ' ~ac '], [/\b(?:sesudah|setelah|stlh|ssdh)\s+makan\b/g, ' ~pc '], [/\b(?:saat|waktu|bersama)\s+(?:makan|makanan)\b/g, ' ~dc '], [/\b(?:sebelum)\s+tidur\b/g, ' ~hs '],
  [/\bad\s+finem\b|\bhabiskan\b|\bdihabiskan\b|\bhabis\b/g, ' ~finem '], [/\bad\s+lib\w*\.?/g, ' ~adlib '], [/\bq\.\s?s\.(?=\s|$)|\bquantum\s+satis\b|\bsecukupnya\b/g, ' ~qs '],
  [/\bagit\w*\.?|\ba\.\s?u\.(?=\s|$)|\bkocok\s+dahulu\b/g, ' ~agit '], [/\bne\s+iter\w*\.?|\bn\.\s?i\.(?=\s|$)/g, ' ~ni '], [/\bcaut\w*\.?/g, ' ~caut '],
  [/\bs\.\s?u\.\s?c\.?(?=\s|$)|\bu\.\s?c\.(?=\s|$)|\busus\s+cognitus\b/g, ' ~suc '], [/\bs\.\s?u\.\s?p\.?(?=\s|$)|\bu\.\s?p\.(?=\s|$)|\busus\s+proprius\b/g, ' ~sup '],
  [/\balt\.?\s?dieb\w*\.?|\bselang\s+sehari\b|\bsehari\s+selang\s+sehari\b/g, ' ~alt '], [/\bq\.\s?o\.\s?d\.?(?=\s|$)/g, ' ~qod '], [/\bq\.\s?d\.(?=\s|$)/g, ' ~qd '],
  [/\b(?:1\s*x\s*seminggu|1\s*kali\s*seminggu|seminggu\s+sekali|o\.\s?w\.|omni\s+hebdomad\w*)(?=\s|$)/g, ' ~weekly '],
  [/\bstat\.?(?=\s|$)|\bstatim\b|\bcito\b|\bsegera\b/g, ' ~stat '], [/\bo\.\s?h\.(?=\s|$)|\bomni\s+hora\b/g, ' ~int1 '],
  [/\b(?:o|q)\.?\s*(\d{1,2})\s*\.?\s*h\b\.?/g, ' ~int$1 '], [/\b(?:tiap|setiap|per|setiap)\s+(\d{1,2})\s*(?:jam|j)\b/g, ' ~int$1 '],
  [/\b(semel|bis|ter|quater|quinq(?:uies)?|sex(?:ies)?)\s*(?:de\s*die|d\.?\s?d\.?|in\s*die)\b\.?/g, ' ~f$1 '],
  [/\b([sbtq])\.\s?(?:d|i)\.\s?(?:d|d)\.?(?=\s|$)/g, ' ~w$1dd '], [/\b([bq])\.\s?i\.\s?d\.?(?=\s|$)/g, ' ~w$1id '], [/\bt\.\s?i\.\s?d\.?(?=\s|$)/g, ' ~wtid '], [/\bo\.\s?d\.(?=\s|$)/g, ' od '],
  [/\bo\.\s?d\.\s?s\.?(?=\s|$)|\bo\.\s?u\.?(?=\s|$)/g, ' ~ods '], [/\bo\.\s?s\.(?=\s|$)|\bo\.\s?l\.(?=\s|$)|\boc\.\s?sin\.?/g, ' ~os '], [/\boc\.\s?dext?\.?/g, ' ~od '],
  [/\ba\.\s?d\.\s?s\.?(?=\s|$)/g, ' ~ads '], [/\ba\.\s?d\.(?=\s|$)|\baur\.\s?dext?\.?/g, ' ~ad '], [/\ba\.\s?s\.(?=\s|$)|\ba\.\s?l\.(?=\s|$)|\baur\.\s?sin\.?/g, ' ~as '], [/\ba\.\s?u\.?(?=\s|$)/g, ' ~au '],
  [/\bc\.\s?th\.?(?=\s|$)|\bcochlear\s+theae\b/g, ' ~cth '], [/\bc\.\s?p\.?(?=\s|$)|\bc\.\s?orig\.?|\bcochlear\s+cibarium\b/g, ' ~cp '],
  [/\b(\d+(?:[.,]\d+)?)\s*[x×]\s*(?:sehari|hari)\b/g, ' $1 dd '], [/\b(\d+(?:[.,]\d+)?)\s*kali\s*(?:sehari|hari)\b/g, ' $1 dd '], [/\bselama\s+(\d+)\s*(hari|minggu|bulan)\b|\bx\s*(\d+)\s*hari\b/g, (m, a, b, c) => ` ~dur${a || c}_${b || 'hari'} `],
];
function tokenize(raw) {
  const { s: s0, paren } = prep(raw);
  let s = s0;
  // vektor Pagi-Siang-Malam (1-0-1 / 1-1-1-1)
  let vector = null;
  s = s.replace(/(?:^|\s)(\d+(?:[.,]\d+)?(?:\/\d+)?)\s*-\s*(\d+(?:[.,]\d+)?(?:\/\d+)?)\s*-\s*(\d+(?:[.,]\d+)?(?:\/\d+)?)(?:\s*-\s*(\d+(?:[.,]\d+)?(?:\/\d+)?))?(?=\s|$)/, (_, a, b, c, d) => { vector = [a, b, c, d].filter(x => x != null).map(toNum); return ' ~vector '; });
  for (const [re, to] of PHRASES) s = s.replace(re, to);
  // rentang "3-4" / "1-2"
  s = s.replace(/(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)/g, ' ~r$1_$2 ');
  const out = [];
  for (let w of s.split(/\s+/).filter(Boolean).flatMap(x => (x.startsWith('~') ? [x] : x.replace(/(\d)([a-z])/g, '$1 $2').replace(/([a-z])(\d)/g, '$1 $2').split(' ')))) {
    const raw0 = w;
    if (!/^[~]/.test(w) && /[a-z]/.test(w)) w = w.replace(/\./g, '');
    w = w.replace(/^\.+|\.+$/g, '');
    if (w) out.push({ w, raw: raw0 });
  }
  return { tokens: out, paren, vector };
}

/* ---------- Konteks master obat (Tahap 4) ---------- */
export function ctxCategory(ctx = {}) {
  const t = `${ctx.form || ''} ${ctx.route || ''} ${ctx.name || ''}`.toLowerCase();
  if (/tetes\s*mata|eye|oftalm|ophth|mata\b/.test(t)) return 'mata';
  if (/tetes\s*telinga|ear|otik|telinga/.test(t)) return 'telinga';
  if (/nasal|hidung/.test(t)) return 'nasal';
  if (/inhal|aerosol|nebul|turbuhaler|accuhaler|mdi\b/.test(t)) return 'inhalasi';
  if (/supp|rekt/.test(t)) return 'rektal';
  if (/ovul|vagin/.test(t)) return 'vagina';
  if (/inj|infus|amp(?:ul)?\b|vial|parenter|\biv\b|\bim\b|\bsc\b|intravena/.test(t)) return 'injeksi';
  if (/salep|krim|cream|gel\b|losion|lotion|ointment|topik|luar|kulit|patch|koyo|obat kumur|kumur/.test(t)) return 'topikal';
  if (/tab|kaps|cap\b|sirup|syrup|suspensi|susp|puyer|pulv|oral|drop|tetes oral|po\b|kaplet|sachet|serbuk|elixir/.test(t)) return 'oral';
  return null;
}
const isShake = ctx => /(suspensi|susp\b|emulsi|dry\s*syrup|sirup\s*kering|inhaler|aerosol|\bmdi\b)/i.test(`${ctx.form || ''} ${ctx.name || ''}`);
const isAntiInfective = ctx => /^J0[14]/i.test(ctx.atc || '') || ANTIBIOTIC_NAME.test(ctx.name || '');
const ctxUnit = ctx => {
  const t = `${ctx.unit || ''} ${ctx.form || ''}`.toLowerCase();
  for (const [re, id] of [[/kaplet|caplet/, 'kapl'], [/tablet|\btab\b/, 'tab'], [/kapsul|capsul|\bcap\b/, 'cap'], [/supp/, 'supp'], [/ovul/, 'ovul'], [/sirup|syrup|susp/, 'cth'], [/tetes|drop|gtt/, 'gtt'], [/puyer|pulv|bungkus/, 'pulv'], [/ampul|amp\b/, 'amp'], [/vial|flakon/, 'vial'],
    [/salep|ointment/, 'ung'], [/krim|cream/, 'cr'], [/\bgel\b/, 'gel'], [/losion|lotion/, 'lot'], [/koyo|patch/, 'emp'], [/inhal|puff|semprot/, 'puff']]) if (re.test(t)) return unitOf(id);
  return null;
};

/* ---------- Penerjemah ---------- */
export function translateSigna(raw, ctx = {}, opts = {}) {
  const threshold = opts.threshold ?? SIGNA_THRESHOLD;
  const flags = []; // { code, level: 'block'|'warn'|'info', msg }
  const flag = (code, level, msg, minus = 0) => { flags.push({ code, level, msg }); conf -= minus; };
  let conf = 1;
  const rawText = String(raw ?? '').trim();
  if (!rawText) return { text: '', color: 'PUTIH', confidence: 0, blocked: true, flags: [{ code: 'KOSONG', level: 'block', msg: 'Aturan pakai (signa) kosong.' }], parts: {}, raw: rawText };

  const { tokens: toks, paren, vector } = tokenize(rawText);
  const used = new Array(toks.length).fill(false);
  const P = { freq: null, interval: null, dose: null, doseRange: null, unit: null, route: null, eye: null, ear: null, tod: [], meal: null, prn: false, symptoms: [], extras: [], stat: false, alt: false, weekly: false, duration: null, qs: false, adlib: false, vector: null };

  // --- kata-kata bernomor & token khusus
  const num = i => { const t = toks[i]; if (!t || used[i]) return null; if (/^\d+(?:[.,]\d+)?$/.test(t.w) || /^\d+\/\d+$/.test(t.w)) return { v: toNum(t.w), raw: t.w }; if (t.w === 'ss') return { v: 0.5, raw: 'ss' };
    if (t.w in NUMWORD && toks[i + 1] && unitOf(toks[i + 1].w)) return { v: NUMWORD[t.w], raw: t.w }; return null; };
  const roman = i => { const t = toks[i]; return t && !used[i] && !/^~/.test(t.w) && ROMAN[t.w] != null && !t.raw.includes('.') ? ROMAN[t.w] : null; };
  const rng = i => { const m = toks[i] && !used[i] && toks[i].w.match(/^~r(\d+(?:[.,]\d+)?)_(\d+(?:[.,]\d+)?)$/); return m ? [toNum(m[1]), toNum(m[2])] : null; };

  // --- Tahap 3a: frekuensi
  for (let i = 0; i < toks.length; i++) {
    const w = toks[i].w;
    if (used[i]) continue;
    let m;
    if ((m = w.match(/^~w([sbtq])dd$/)) || (m = w.match(/^~w([bqt])id$/))) { P.freq = { n: { s: 1, b: 2, t: 3, q: 4 }[m[1]] }; used[i] = true; continue; }
    if ((m = w.match(/^~f(semel|bis|ter|quater|quinq(?:uies)?|sex(?:ies)?)$/))) { P.freq = { n: FREQ_WORDS[m[1]] }; used[i] = true; continue; }
    if (w in FREQ_WORDS && (w.length === 3 || w === 'bid' || w === 'tid' || w === 'qid')) { P.freq = { n: FREQ_WORDS[w] }; used[i] = true; continue; }
    if ((m = w.match(/^~int(\d{1,2})$/))) { const h = Number(m[1]); if (h > 0 && h <= 24) P.interval = h; used[i] = true; continue; }
    if (w === '~stat') { P.stat = true; used[i] = true; continue; }
    if (w === '~alt') { P.alt = true; used[i] = true; continue; }
    if (w === '~weekly') { P.weekly = true; used[i] = true; continue; }
    if (w === '~qd') { P.freq = { n: 1 }; flag('DNU-QD', 'warn', "Singkatan 'q.d.' termasuk daftar singkatan yang dilarang (mudah tertukar dengan q.i.d.). Tulis '1 dd'.", 0.1); used[i] = true; continue; }
    if (w === '~qod') { P.alt = true; flag('DNU-QOD', 'warn', "Singkatan 'q.o.d.' termasuk daftar singkatan yang dilarang (tertukar dengan 'q.d.'). Tulis 'alt. dieb.'.", 0.1); used[i] = true; continue; }
    if (w === '~vector') { P.vector = vector; used[i] = true; continue; }
    if ((m = w.match(/^~dur(\d+)_(hari|minggu|bulan)$/))) { P.duration = `${m[1]} ${m[2]}`; used[i] = true; continue; }
  }
  // "N dd" / "N x" (frekuensi bilangan) — rentang "3-4 dd"
  for (let i = 0; i < toks.length - 0; i++) {
    if (used[i]) continue;
    const a = num(i), r = rng(i);
    const nx = toks[i + 1];
    if ((a || r) && nx && !used[i + 1] && (nx.w === 'dd' || nx.w === 'x') && !P.freq && P.interval == null && !P.vector) {
      // "3 x 1 tab": 'x' sesudah angka frekuensi; hindari "1 x" pada akhir kalimat tanpa dosis
      if (r) P.freq = { n: r[0], max: r[1] }; else P.freq = { n: a.v };
      used[i] = used[i + 1] = true;
    }
  }
  // "x 3" (frekuensi sebagai kata) tidak didukung; token 'x' yang tersisa diabaikan
  for (let i = 0; i < toks.length; i++) if (!used[i] && (toks[i].w === 'x' || toks[i].w === 'dd')) used[i] = true;

  // --- Tahap 3b: rute/lokasi, waktu, kondisi, tambahan
  let oddFlag = null;
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const w = toks[i].w, nm = w.replace(/^~/, '');
    let m;
    if (w === '~prn') { P.prn = true; used[i] = true; continue; }
    if ((m = w.match(/^~(finem)$/))) { P.extras.push('FINEM'); used[i] = true; continue; }
    if (w === '~agit') { P.extras.push('AGIT'); used[i] = true; continue; }
    if (w === '~ni') { P.extras.push('NI'); used[i] = true; continue; }
    if (w === '~caut') { P.extras.push('CAUT'); used[i] = true; continue; }
    if (w === '~suc') { flag('USUS-COGNITUS', 'block', "'s.u.c.' (aturan pakai sudah diketahui pasien) tidak boleh dicetak apa adanya: tuliskan instruksi eksplisit (syarat akreditasi JCI/STARKES).", 0.6); used[i] = true; continue; }
    if (w === '~sup') { flag('USUS-PROPRIUS', 'block', "'s.u.p.' (untuk dipakai sendiri oleh dokter/klinik) bukan terapi mandiri pasien — jangan diserahkan dengan etiket pasien.", 0.6); used[i] = true; continue; }
    if (w === '~qs') { P.qs = true; used[i] = true; continue; }
    if (w === '~adlib') { P.adlib = true; used[i] = true; continue; }
    if (w in { '~od': 1, '~os': 1, '~ods': 1 }) { P.eye = nm; used[i] = true; continue; }
    if (w in { '~ad': 1, '~as': 1, '~ads': 1 }) { P.ear = nm; used[i] = true; continue; }
    if (w === '~au') { P.earOrShake = true; used[i] = true; continue; }
    if (w === '~cth' || w === '~cp') { toks[i].unit = w.slice(1); continue; }
    if (nm in ROUTES && w.startsWith('~')) { P.route = P.route && P.route !== nm ? (['po', 'ui'].includes(P.route) || P.route === 'applic' ? nm : P.route) : nm; if (nm === 'locdol') { P.locdol = true; P.route = P.route === 'locdol' ? null : P.route; } used[i] = true; continue; }
    if (w.startsWith('~') && nm in TIME) { const [k, txt] = TIME[nm]; if (k === 'meal') P.meal = txt; else P.tod.push(txt); used[i] = true; continue; }
    if (w in TIME && !['on', 'an', 'om'].includes(w)) { const [k, txt] = TIME[w]; if (k === 'meal') P.meal = txt; else P.tod.push(txt); used[i] = true; continue; }
    if (w in SYMPTOM) { P.symptoms.push(SYMPTOM[w]); used[i] = true; continue; }
    if (w === 'sehari' || w === 'hari' || w === 'selama') continue;
    if (['po', 'sl', 'ue', 'ui'].includes(w) && w in ROUTES) { P.route = w; used[i] = true; continue; }
    if (w in ROUTE_ALIAS) { P.route = ROUTE_ALIAS[w]; used[i] = true; continue; }
    if (w === 'im' || w === 'sc' || w === 'ic') { P.route = w; used[i] = true; continue; }
    if (w === 'inh') { P.route = 'inh'; used[i] = true; continue; }
    if (w === 'applic' || w === 'applicandum') { P.route = P.route || 'applic'; P.applic = true; used[i] = true; continue; }
    if (w === 'od' || w === 'oculus') { oddFlag = oddFlag || i; continue; }
  }

  // --- Tahap 3c: satuan & dosis
  const cu = ctxUnit(ctx);
  const cat0 = ctxCategory(ctx);
  let unit = null, unitIdx = -1;
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const w = toks[i].w;
    const u = toks[i].unit ? unitOf(toks[i].unit) : unitOf(w.replace(/^~/, ''));
    if (u) { unit = u; unitIdx = i; break; }
    if (w === 'c' && (num(i + 1) || roman(i + 1))) { unit = unitOf('cp'); unitIdx = i; break; }
  }
  // 'iv' tanpa titik: rute intravena bila sediaannya injeksi; selain itu angka Romawi 4
  for (let i = 0; i < toks.length; i++) if (!used[i] && toks[i].w === 'iv' && (unit?.cat === 'injeksi' || cat0 === 'injeksi')) { P.route = 'iv'; used[i] = true; }
  const takeNumGroup = (start, step) => {
    // kumpulkan angka berurutan (arah step) lalu gabungkan "1 1/2" / "i ss"
    const vals = []; const idx = [];
    for (let i = start; i >= 0 && i < toks.length; i += step) {
      if (used[i]) break;
      const n = num(i), rm = (!n && roman(i) != null) ? { v: roman(i), roman: true } : null;
      const r = rng(i);
      if (r) { vals.push({ range: r }); idx.push(i); break; }
      if (!n && !rm) break;
      vals.push(n || rm); idx.push(i);
    }
    if (!vals.length) return null;
    if (step < 0) { vals.reverse(); idx.reverse(); }
    if (vals[0].range) return { v: vals[0].range[0], range: vals[0].range, idx };
    let v = vals[0].v;
    if (vals.length >= 2 && (vals[1].raw?.includes('/') || vals[1].raw === 'ss')) { v += vals[1].v; idx.length = 2; } else idx.length = 1;
    return { v, idx, roman: !!vals[0].roman, raw: vals[0].raw };
  };
  let g = null;
  if (unit && unitIdx >= 0) {
    // dosis sebelum satuan ("1 tab", "II cth") lalu sesudah ("gtt II", "puff 2")
    g = takeNumGroup(unitIdx - 1, -1);
    if (!g) g = takeNumGroup(unitIdx + 1, +1);
    // angka Romawi tunggal 'v' yang sebenarnya "sore" tidak ada di sini ('v.' sudah diubah ke ~vesp)
    if (g) { g.idx.forEach(k => { used[k] = true; }); used[unitIdx] = true; }
    else used[unitIdx] = true;
  } else {
    // tanpa satuan eksplisit: angka sisa pertama (setelah frekuensi) = dosis; 'II'/'iv' hanya bila berdampingan dengan dd/gtt
    for (let i = 0; i < toks.length && !g; i++) if (!used[i] && (num(i) || rng(i) || (roman(i) != null && ROMAN[toks[i].w] <= 8 && !['v'].includes(toks[i].w)))) { g = takeNumGroup(i, +1); if (g) g.idx.forEach(k => { used[k] = true; }); }
  }
  if (g) { if (g.range) P.doseRange = g.range; P.dose = g.v; }
  if (P.doseRange || P.freq?.max) flag('RENTANG', 'warn', 'Dosis/frekuensi berupa rentang (mis. 1–2 tablet): pasien dapat salah paham — apoteker perlu menegaskan batas yang dipakai.', 0.1);

  // satuan: dari token, lalu konteks master obat
  P.unit = unit;
  let unitFromCtx = false;
  if (!P.unit && cu) { P.unit = cu; unitFromCtx = true; }
  if (P.vector && !P.unit && cu) { P.unit = cu; unitFromCtx = true; }

  // rute dari konteks bila tidak disebut
  const unitCat = P.unit?.cat || null;

  // --- DNU & token sisa (OOV)
  const left = [];
  for (let i = 0; i < toks.length; i++) {
    if (used[i]) continue;
    const w = toks[i].w;
    if (w === 'u' && toks[i - 1] && /^\d/.test(toks[i - 1].w)) { flag('DNU-U', 'block', "Jangan menulis 'U' untuk unit (terbaca '0' atau '4'). Tulis 'unit'.", 0.5); used[i] = true; continue; }
    if (w === 'iu') { flag('DNU-IU', 'warn', "'IU' mudah terbaca 'IV'/'10'. Tulis 'unit internasional'.", 0.1); used[i] = true; continue; }
    if (w === 'od' || w === 'oculus') continue;
    if (STOP.has(w)) { used[i] = true; continue; }
    if (/^\d+(?:[.,]\d+)?$/.test(w) || /^\d+\/\d+$/.test(w)) { left.push(w); continue; }
    left.push(w);
  }
  // sisa angka setelah dosis & frekuensi = ambigu
  const leftWords = left.filter(w => !/^\d/.test(w) && !/^~/.test(w));
  const leftNums = left.filter(w => /^\d/.test(w));
  for (const w of leftWords.filter(x => !/^\d/.test(x) && !/^~/.test(x))) flag('OOV', 'block', `Token tidak dikenal: "${w}". Periksa penulisan signa atau edit teks etiket.`, 0.35);
  for (const w of left.filter(x => /^~/.test(x))) flag('OOV', 'block', `Token tidak dikenal: "${w.slice(1)}".`, 0.35);
  if (leftNums.length) flag('ANGKA-SISA', 'block', `Ada angka yang tidak terpakai (${leftNums.join(', ')}). Periksa dosis/frekuensi.`, 0.3);
  // angka berformat berisiko: "1.0" (trailing zero) dan ".5"
  if (/(?:^|\s)\d+[.,]0+(?=\s|[a-z]|$)/.test(rawText.toLowerCase())) flag('DNU-TRAILING-ZERO', 'warn', "Hindari angka nol di belakang koma ('1.0' terbaca '10').", 0.1);
  if (/(?:^|\s)[.,]\d/.test(rawText)) flag('DNU-LEADING-ZERO', 'warn', "Tulis nol di depan koma ('0,5', bukan ',5').", 0.1);

  // --- disambiguasi 'o.d.' (omni die vs oculus dexter)
  if (oddFlag != null) {
    if (P.unit?.id === 'gtt' || cat0 === 'mata') { P.eye = 'od'; used[oddFlag] = true; }
    else if (P.unit && ['tab', 'cap', 'kapl', 'cth', 'pulv', 'cp', 'ml'].includes(P.unit.id) && !P.freq) { P.freq = { n: 1 }; used[oddFlag] = true; flag('OD-OMNIDIE', 'warn', "'o.d.' dibaca 'omni die' (1 kali sehari). Tulis '1 dd' untuk menghindari salah baca sebagai 'oculus dexter'.", 0.1); }
    else flag('OD-AMBIGU', 'block', "'o.d.' ambigu (omni die = 1× sehari atau oculus dexter = mata kanan). Tulis '1 dd' atau 'o. dext.'.", 0.4);
  }
  if (P.earOrShake) {
    if (cat0 === 'telinga' || P.unit?.id === 'gtt') { P.ear = 'au'; } else if (isShake(ctx)) P.extras.push('AGIT'); else flag('AU-AMBIGU', 'block', "'a.u.' ambigu (auris uterque = kedua telinga atau agita ante usum = kocok dahulu).", 0.4);
  }
  if (P.eye && !(P.eye in EYE)) P.eye = null;
  // rute/kategori
  let cat = unitCat;
  if (P.eye) cat = 'mata'; else if (P.ear) cat = 'telinga';
  else if (P.route && ROUTES[P.route]) cat = ROUTES[P.route].cat === 'oral' && unitCat && unitCat !== 'oral' && !['sl', 'bucc', 'po', 'ui'].includes(P.route) ? unitCat : ROUTES[P.route].cat;
  if (P.unit?.id === 'gtt' && !P.eye && !P.ear && !P.route) {
    cat = ['mata', 'telinga', 'nasal'].includes(cat0) ? cat0 : null;
    if (cat === 'mata') flag('LOKASI-TETES', 'block', "Lokasi tetes mata (kanan/kiri/kedua) belum ditulis. Tambahkan 'o. dext.', 'o. sin.' atau 'o.d.s.'.", 0.35);
    else if (cat === 'telinga') flag('LOKASI-TETES', 'block', "Lokasi tetes telinga (kanan/kiri/kedua) belum ditulis.", 0.35);
    else if (cat !== 'nasal') { flag('LOKASI-TETES', 'block', 'Rute tetes (mata/telinga/hidung/oral) tidak jelas.', 0.35); }
  }
  if (!cat) cat = cat0 || 'oral';
  // konflik rute ↔ sediaan master obat
  const explicitCat = P.eye ? 'mata' : P.ear ? 'telinga' : P.route ? ROUTES[P.route]?.cat : P.unit && !unitFromCtx ? P.unit.cat : null;
  if (explicitCat && cat0 && explicitCat !== cat0 && !(cat0 === 'oral' && ['po', 'ui', 'sl', 'bucc'].includes(P.route)) && !(explicitCat === 'oral' && cat0 === 'oral')) {
    const compat = (explicitCat === 'tetes' && ['mata', 'telinga', 'nasal'].includes(cat0)) || (explicitCat === 'oral' && cat0 === 'oral') || (['tetes'].includes(cat0) && ['mata', 'telinga', 'nasal'].includes(explicitCat));
    if (!compat && !(explicitCat === 'inhalasi' && cat0 === 'inhalasi')) flag('KONFLIK-RUTE', 'block', `Rute/satuan pada signa (${explicitCat}) tidak sesuai bentuk sediaan obat (${cat0}).`, 0.5);
  }

  // --- kelengkapan
  const hasFreq = P.freq || P.interval != null || P.stat || P.alt || P.weekly || P.vector || (P.prn && P.symptoms.length);
  if (!hasFreq) flag('FREKUENSI', 'block', 'Frekuensi pemakaian tidak ditemukan (mis. 3 dd, tiap 8 jam).', 0.3);
  if (P.prn && !P.symptoms.length && !paren.some(t => /^(?:jika|bila|apabila)\s+\S+/.test(t))) flag('PRN-INDIKASI', 'warn', "Instruksi 'bila perlu' belum menyebut indikasi (demam, nyeri, dst.).", 0.1);
  const topical = ['topikal'].includes(cat) || P.route === 'applic' || ['ung', 'cr', 'gel', 'lot', 'emp', 'collut', 'pot'].includes(P.unit?.id);
  if (P.dose == null && !P.vector && !(topical || P.qs || P.adlib)) {
    flag('DOSIS', 'block', 'Jumlah per pemakaian (dosis) tidak ditemukan.', 0.3);
  }
  if (!P.unit && !topical && !P.qs) flag('SATUAN', 'block', 'Satuan pemakaian (tablet, kapsul, tetes, dst.) tidak diketahui dan tidak ada di master obat.', 0.25);
  else if (unitFromCtx && !topical) flag('SATUAN-KONTEKS', 'info', `Satuan "${P.unit.one}" diambil dari sediaan obat.`, 0.01);

  // --- Tahap 6: perakitan kalimat
  const color = cat === 'oral' || (P.route && ['po', 'ui', 'sl', 'bucc'].includes(P.route)) ? 'PUTIH' : ['mata', 'telinga', 'nasal', 'inhalasi', 'rektal', 'vagina', 'injeksi', 'topikal'].includes(cat) ? 'BIRU' : (P.unit?.color || 'PUTIH');
  let verb = ROUTES[P.route]?.verb || P.unit?.verb || 'Diminum';
  if (P.unit?.id === 'gtt') verb = ['mata', 'telinga', 'nasal'].includes(cat) ? 'Diteteskan' : cat === 'oral' ? 'Diminum' : 'Diteteskan';
  if (P.unit?.id === 'puff') verb = P.route === 'inh' || cat === 'inhalasi' ? 'Dihisap' : 'Disemprotkan';
  if (P.route === 'sl' || P.route === 'bucc') verb = 'Diletakkan';
  if (P.unit?.id === 'ml' && ['iv', 'im', 'sc', 'ic'].includes(P.route)) verb = 'Disuntikkan';
  if (P.unit?.id === 'ml' && cat === 'oral') verb = 'Diminum';
  if (P.unit?.cat === 'topikal' || P.applic) verb = P.unit?.id === 'emp' ? 'Ditempelkan' : P.unit?.id === 'collut' ? 'Dikumur (jangan ditelan)' : 'Dioleskan';
  if (cat === 'topikal' && !P.unit && !P.route) verb = 'Dioleskan';

  const unitTxt = n => {
    const u = P.unit; if (!u) return '';
    if (u.ml) return `${n} ${u.one} (${fmtNum((typeof n === 'number' ? n : toNum(String(n).replace('½', '.5'))) * u.ml)} mL)`;
    return `${n} ${u.one}`;
  };
  const doseTxt = (() => {
    if (P.vector) return null;
    if (P.qs) return 'secukupnya'; if (P.adlib) return 'secukupnya (sesuka hati)';
    if (P.dose != null) {
      if (P.doseRange) return unitTxt(`${fmtNum(P.doseRange[0])}–${fmtNum(P.doseRange[1])}`).replace(/\(NaN mL\)/, '');
      return unitTxt(fmtNum(P.dose));
    }
    if (topical) return 'tipis';
    return P.unit ? `… ${P.unit.one}` : '…';
  })();
  const freqTxt = (() => {
    if (P.vector) { const nz = P.vector.filter(v => v > 0).length; return `${nz} kali sehari`; }
    if (P.freq) return P.freq.max ? `${fmtNum(P.freq.n)}–${fmtNum(P.freq.max)} kali sehari` : `${fmtNum(P.freq.n)} kali sehari`;
    if (P.interval != null) return `tiap ${P.interval} jam`;
    if (P.alt) return 'selang sehari (tiap 2 hari sekali)';
    if (P.weekly) return '1 kali seminggu';
    return '';
  })();
  let loc = '';
  if (P.eye && EYE[P.eye]) loc = EYE[P.eye]; else if (P.ear && EAR[P.ear]) loc = EAR[P.ear];
  else if (P.locdol) loc = ROUTES.locdol.loc;
  else if (P.route && ROUTES[P.route]?.loc) loc = ROUTES[P.route].loc;
  else if (P.unit?.loc) loc = P.unit.loc;
  else if (P.unit?.id === 'gtt' && cat === 'nasal') loc = ROUTES.nasal.loc;
  let paren2 = P.route && ROUTES[P.route]?.paren ? ROUTES[P.route].paren : '';
  if (cat === 'topikal' && !paren2 && !P.unit && !P.route) paren2 = 'untuk pemakaian luar';

  const parts = [];
  let s1 = verb;
  if (P.vector) {
    const slots = ['pagi hari', 'siang hari', 'malam hari', 'sebelum tidur']; const labels = P.vector.length === 4 ? ['pagi hari', 'siang hari', 'sore hari', 'malam hari'] : P.vector.length === 3 ? ['pagi hari', 'siang hari', 'malam hari'] : slots;
    const segs = P.vector.map((v, i) => (v > 0 ? `${unitTxt(fmtNum(v))} pada ${labels[i]}` : null)).filter(Boolean);
    s1 += ` ${freqTxt}: ${segs.length > 1 ? `${segs.slice(0, -1).join(', ')} dan ${segs[segs.length - 1]}` : segs[0] || ''}`;
    if (P.vector.every(v => v === 0)) flag('VEKTOR-NOL', 'block', 'Semua dosis bernilai 0.', 0.5);
  } else {
    if (freqTxt) s1 += ` ${freqTxt}`;
    if (doseTxt) s1 += ` ${doseTxt}`;
  }
  if (loc) s1 += ` ${loc}`;
  if (P.stat) s1 += ' segera (1 kali saja)';
  const tod = [...new Set(P.tod)];
  if (tod.length) s1 += ` ${tod.join(' dan ').replace(/ dan pada /g, ' dan ')}`;
  if (P.meal) s1 += `, ${P.meal}`;
  if (P.prn || P.symptoms.length) {
    const fromParen = paren.map(t => t.match(/^(?:jika|bila|apabila)\s+(.+)$/)).find(Boolean)?.[1];
    const sym = [...new Set(P.symptoms)];
    s1 += `, bila perlu${sym.length ? ` jika ${sym.join(' atau ')}` : fromParen ? ` jika ${fromParen}` : ''}`;
  } else {
    const fromParen = paren.map(t => t.match(/^(?:jika|bila|apabila)\s+(.+)$/)).find(Boolean)?.[1];
    if (fromParen) s1 += `, bila perlu jika ${fromParen}`;
  }
  if (paren2) s1 = s1.replace(/([^,]*)(,.*)?$/, (m0, a, b) => `${a} (${paren2})${b || ''}`) || s1;
  const sentences = [s1.replace(/\s+/g, ' ').trim()];
  const other = paren.filter(t => t && !/^(?:jika|bila|apabila)\s+/.test(t) && !/^(?:habiskan|dihabiskan)$/.test(t));
  if (other.length) { flag('CATATAN-BEBAS', 'warn', `Catatan bebas pada signa: "${other.join('; ')}" — tidak diterjemahkan otomatis.`, 0.1); }
  if (paren.some(t => /^(?:habiskan|dihabiskan)$/.test(t))) P.extras.push('FINEM');
  // instruksi tambahan (slot 7) — urutan tetap: kocok, khusus rute, dihabiskan, lain-lain
  const ex = new Set(P.extras);
  if (ROUTES[P.route]?.extra) sentences.push(ROUTES[P.route].extra);
  if (ex.has('AGIT') || isShake(ctx) || ((P.unit?.id === 'cth' || P.unit?.id === 'cp') && /(susp|emulsi|dry)/i.test(`${ctx.form || ''}${ctx.name || ''}`)) || (P.unit?.id === 'puff' && cat === 'inhalasi' && isShake(ctx))) sentences.splice(1, 0, 'Kocok dahulu sebelum digunakan.');
  if (ex.has('FINEM') || isAntiInfective(ctx)) sentences.push('Dihabiskan.');
  if (ex.has('NI')) sentences.push('Tidak boleh diulang tanpa resep dokter baru.');
  if (ex.has('CAUT')) sentences.push('Gunakan dengan hati-hati.');
  if (P.duration) sentences.push(`Pemakaian selama ${P.duration}.`);
  if (P.alt) flag('SELANG-SEHARI', 'info', 'Frekuensi "selang sehari" — cetak tebal pada etiket.', 0);
  if (P.weekly) flag('MINGGUAN', 'warn', 'Obat dipakai 1 kali SEMINGGU (mis. metotreksat/alendronat) — pastikan etiket memuat peringatan khusus.', 0.05);
  if (ctx.highAlert) flag('HIGH-ALERT', 'info', 'Obat HIGH ALERT: wajib double check independen sebelum diserahkan.', 0);

  // normalisasi keyakinan
  conf = Math.max(0, Math.round(conf * 100) / 100);
  const blocked = conf < threshold || flags.some(f => f.level === 'block');
  const text = sentences.map(x => x.replace(/\s+([,.])/g, '$1').replace(/\s+/g, ' ').trim()).filter(Boolean).map(x => (/[.!?]$/.test(x) ? x : `${x}.`)).join(' ');
  return { text, color, confidence: conf, blocked, flags, raw: rawText,
    parts: { verb, freq: freqTxt, dose: doseTxt, location: loc, tod, meal: P.meal, prn: P.prn, symptoms: P.symptoms, category: cat, unit: P.unit?.id || null, alt: P.alt } };
}

/* Teks etiket final yang dipakai cetak: teks yang disetujui apoteker (jika ada), jika tidak hasil mesin */
export function etiketSigna(raw, ctx = {}, finalText = '') {
  const r = translateSigna(raw, ctx);
  const f = String(finalText || '').trim();
  return { ...r, final: f || null, text: f || r.text, needsApproval: !f && r.blocked };
}
/* Pemeriksaan sebelum cetak: setiap item yang diblokir harus punya teks final dari apoteker */
export function blockedItems(items, finals = {}, ctxOf = i => ({})) {
  const out = [];
  for (const i of items) {
    const f = String(finals[i.id] ?? i.signa_final ?? '').trim();
    if (f) continue;
    const r = translateSigna(i.signa, ctxOf(i));
    if (r.blocked) out.push({ id: i.id, name: i.name, signa: i.signa, text: r.text, confidence: r.confidence, flags: r.flags });
  }
  return out;
}
