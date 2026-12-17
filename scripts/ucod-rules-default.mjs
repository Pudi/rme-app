/* Tabel aturan BAWAAN engine UCoD (v0.103.0) — data murni, dipakai migrasi (benih ke tabel ucod.rule) dan lib/ucod-rules.js (cadangan bila DB kosong).
   Baris yang sudah ada di DB tidak ditimpa oleh benih (perubahan admin aman); baris bawaan baru ditambahkan dengan `key` baru.
   Keterbatasan & bentuk data tiap jenis baris: lihat lib/ucod-rules.js. */
export const MODE = ['I46', 'R09.2', 'R57.0', 'R57.1', 'R57.8', 'R57.9'];
const SRC = 'ICD-10 WHO Vol. 2 §4 (prinsip) + praktik klinis umum — benih kerja, belum divalidasi koder';

const c = (key, cause, effect, verdict, note) => ({ key: `causal.${key}`, kind: 'causal', data: { cause, effect, verdict }, source: SRC, note });
const sp = (key, general, specific, note) => ({ key: `specific.${key}`, kind: 'specific', data: { general, specific }, source: SRC, note });

export const DEFAULT_RULES = [
  /* ---------- Hubungan sebab-akibat yang diterima ('yes') ---------- */
  c('infeksi-sepsis', ['@INFEKSI'], ['A40-A41', 'R57.2'], 'yes', 'Infeksi → sepsis / syok septik'),
  c('sepsis-organ', ['A40-A41', 'R57.2'], ['N17', 'J80', 'J96', 'K72', 'D65', 'G93.4'], 'yes', 'Sepsis → gagal ginjal akut, ARDS, gagal napas, gagal hati, DIC, ensefalopati'),
  c('pneumonia-komplikasi', ['J12-J18', 'J69'], ['J80', 'J96', 'J90', 'J85', 'A40-A41', 'R57.2'], 'yes', 'Pneumonia → ARDS, gagal napas, efusi pleura, abses paru, sepsis'),
  c('saraf-pneumonia', ['I60-I66', 'I69', 'G20', 'G30', 'G35', 'G40', 'F00-F03'], ['J12-J18', 'J69'], 'yes', 'Stroke / demensia / penyakit saraf → pneumonia (termasuk aspirasi)'),
  c('stroke-komplikasi', ['I60-I66'], ['G81', 'G93.5', 'G93.6', 'L89', 'N39.0', 'G40'], 'yes', 'Stroke → hemiplegia, edema/herniasi otak, dekubitus, ISK, kejang'),
  c('htn-gagaljantung', ['I10-I15'], ['I50', 'I11', 'I12', 'I13'], 'yes', 'Hipertensi → gagal jantung / penyakit jantung hipertensif'),
  c('htn-serebrovaskular', ['I10-I15'], ['I60-I64', 'I67.4'], 'yes', 'Hipertensi → stroke / ensefalopati hipertensif'),
  c('htn-ginjal', ['I10-I15'], ['N18', 'N19', 'N26'], 'yes', 'Hipertensi → penyakit ginjal kronik'),
  c('pjk-komplikasi', ['I20-I25'], ['I50', 'I47-I49', 'R57.0', 'I51.1-I51.3'], 'yes', 'Penyakit jantung iskemik → gagal jantung, aritmia, syok kardiogenik, komplikasi infark'),
  c('pjk-kronik-infark', ['I25'], ['I20-I24'], 'yes', 'PJK kronik → infark miokard / angina akut'),
  c('katup-gagaljantung', ['I05-I09', 'I34-I38', 'I42', 'I43', 'I27', 'I11', 'I13'], ['I50'], 'yes', 'Penyakit katup / kardiomiopati / jantung paru → gagal jantung'),
  c('af-emboli', ['I48'], ['I63-I64', 'I50', 'I74'], 'yes', 'Fibrilasi atrium → stroke emboli, gagal jantung, emboli arteri'),
  c('dvt-emboli', ['I80-I82'], ['I26'], 'yes', 'Trombosis vena → emboli paru'),
  c('dm-komplikasi', ['E10-E14'], ['E10-E14', 'N03', 'N04', 'N08', 'N18', 'N19', 'I70', 'I73', 'L97', 'R02', 'H25-H28', 'H30-H36', 'G59', 'G63', 'G73'], 'yes', 'Diabetes → komplikasi ginjal, mata, saraf, pembuluh perifer'),
  c('ginjal-komplikasi', ['N17', 'N18', 'N19'], ['E87', 'E83.3', 'D63.1', 'N25', 'I12', 'I13'], 'yes', 'Gagal ginjal → gangguan elektrolit, anemia, hipertensi ginjal'),
  c('ginjal-ke-gagal', ['N00-N08', 'N10-N16', 'N13'], ['N17', 'N18', 'N19'], 'yes', 'Penyakit ginjal (glomerulus / pielonefritis / obstruksi) → gagal ginjal'),
  c('hati-komplikasi', ['K70', 'K71', 'K73', 'K74', 'K75', 'K76', 'B15-B19'], ['K72', 'K76.6', 'K76.7', 'I85', 'K65.2', 'K92.2', 'K74'], 'yes', 'Penyakit hati / sirosis / hepatitis → gagal hati, hipertensi porta, varises, SBP, perdarahan'),
  c('ulkus-komplikasi', ['K25-K28'], ['K92.2', 'K63.1', 'K65', 'D62'], 'yes', 'Ulkus peptik → perdarahan, perforasi, peritonitis, anemia akut'),
  c('ppok-komplikasi', ['J40-J47', 'J84', 'J60-J70'], ['J96', 'I27', 'J12-J18', 'J81'], 'yes', 'PPOK / penyakit paru interstisial → gagal napas, jantung paru, pneumonia'),
  c('tb-komplikasi', ['A15-A19'], ['J96', 'J94', 'J90', 'R04', 'I27', 'J12-J18', 'A41'], 'yes', 'Tuberkulosis → gagal napas, pneumotoraks, efusi, hemoptisis, jantung paru'),
  c('dengue-komplikasi', ['A90-A91'], ['R57.1', 'R57.9', 'D65-D69', 'K92.2', 'K72', 'N17', 'J96', 'J90', 'G93.4'], 'yes', 'Dengue → syok, perdarahan, gagal organ'),
  c('malaria-komplikasi', ['B50-B54'], ['N17', 'J80', 'J96', 'K72', 'D61', 'R57'], 'yes', 'Malaria berat → gagal organ'),
  c('hiv-infeksi', ['B20-B24'], ['A00-B99', 'C46', 'C53', 'C81-C85', 'C96', 'R64', 'J12-J18', 'J96', 'G00-G05', 'G93.4'], 'yes', 'HIV → infeksi oportunistik, keganasan terkait HIV, wasting'),
  c('neo-metastasis', ['C00-C75', 'C81-C97'], ['C77-C79'], 'yes', 'Keganasan primer → metastasis (sekunder)'),
  c('neo-komplikasi', ['C00-C97'], ['D63.0', 'R64', 'J90', 'K56', 'G93.5', 'J96'], 'yes', 'Keganasan → anemia, kaheksia, efusi pleura, obstruksi usus, edema otak'),
  c('ssp-infeksi', ['G00-G05'], ['G93.5', 'G91', 'G93.6'], 'yes', 'Infeksi SSP → edema otak, hidrosefalus'),
  c('epilepsi-status', ['G40'], ['G41'], 'yes', 'Epilepsi → status epileptikus'),
  c('dehidrasi', ['A00-A09', 'K50-K52'], ['E86', 'E87', 'N17'], 'yes', 'Diare / gastroenteritis → dehidrasi, gangguan elektrolit, gagal ginjal akut'),
  c('hipovolemia', ['E86', 'K92', 'D62'], ['R57.1', 'N17'], 'yes', 'Dehidrasi / perdarahan → syok hipovolemik / gagal ginjal akut'),
  c('cedera-komplikasi', ['@CEDERA'], ['A40-A41', 'I26', 'J12-J18', 'J80', 'J96', 'J95', 'N17', 'R57.1', 'T79', 'G93.5', 'G93.6', 'D62', 'D65'], 'yes', 'Cedera → komplikasi (sepsis, emboli, pneumonia, syok, perdarahan)'),
  c('eksternal-cedera', ['@EKSTERNAL'], ['@CEDERA'], 'yes', 'Penyebab eksternal (kecelakaan/kekerasan/keracunan) → cedera'),
  c('obstetri', ['O00-O99'], ['O00-O99', 'D65-D68', 'I26', 'J80', 'J96', 'N17', 'A40-A41', 'R57', 'K72'], 'yes', 'Kondisi obstetri → komplikasi obstetri / gagal organ'),
  c('perinatal', ['P05-P08'], ['P20-P29', 'P36', 'P52', 'P77', 'P90-P91'], 'yes', 'Prematuritas / berat lahir rendah → RDS, sepsis neonatal, perdarahan intraventrikel, NEC'),
  c('kongenital-jantung', ['Q20-Q28'], ['I50', 'J96', 'J12-J18'], 'yes', 'Kelainan jantung bawaan → gagal jantung / gagal napas / pneumonia'),
  c('mode-of-dying', ['*'], MODE, 'yes', 'Apa pun dapat berakhir pada henti jantung / henti napas / syok (cara meninggal)'),
  /* ---------- Hubungan yang tidak mungkin ('no') ---------- */
  c('tidak-kongenital', ['A00-N99', 'R00-R99', 'S00-T98', 'V01-Y98'], ['Q00-Q99'], 'no', 'Kondisi didapat tidak dapat menyebabkan kelainan kongenital'),
  c('tidak-penyakit-ke-eksternal', ['A00-R99'], ['V01-Y98'], 'no', 'Penyakit bukan akibat dari penyebab eksternal; penyebab eksternal adalah awal rangkaian cedera'),

  /* ---------- Aturan C — keterkaitan (linkage) ---------- */
  { key: 'linkage.htn-jantung-ginjal-gagal', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 I11–I13 + Vol. 2 (hipertensi dengan penyakit jantung/ginjal)', note: 'Hipertensi + gagal jantung + gagal ginjal → I13.2',
    data: { order: 10, base: ['I10', 'I11', 'I12'], all: [['I50'], ['N17-N19']], result: 'I13.2' } },
  { key: 'linkage.htn-jantung-ginjal', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 I13', note: 'Hipertensi + penyakit jantung lain + gagal ginjal → I13.1',
    data: { order: 11, base: ['I10', 'I11', 'I12'], all: [['I51.4-I51.9'], ['N17-N19']], result: 'I13.1' } },
  { key: 'linkage.htn-gagaljantung', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 I11.0', note: 'Hipertensi + gagal jantung → I11.0',
    data: { order: 20, base: ['I10'], all: [['I50']], result: 'I11.0' } },
  { key: 'linkage.htn-jantung', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 I11.9', note: 'Hipertensi + penyakit jantung (I51.4–I51.9) → I11.9',
    data: { order: 21, base: ['I10'], all: [['I51.4-I51.9']], result: 'I11.9' } },
  { key: 'linkage.htn-ginjal', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 I12.0', note: 'Hipertensi + penyakit ginjal kronik → I12.0',
    data: { order: 22, base: ['I10'], all: [['N18-N19']], result: 'I12.0' } },
  { key: 'linkage.diabetes', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 E10–E14 (karakter ke-4)', note: 'Diabetes tanpa komplikasi + komplikasi yang dilaporkan → subkategori komplikasi (.2 ginjal, .3 mata, .4 saraf, .5 sirkulasi perifer, .7 ganda)',
    data: { order: 30, base: ['E10-E14'], baseUnspecified: true, multiple: '{cat}.7', links: [
      { with: ['N03', 'N04', 'N08', 'N18', 'N19'], result: '{cat}.2', group: 'renal' }, { with: ['H25-H28', 'H30-H36'], result: '{cat}.3', group: 'mata' },
      { with: ['G59', 'G63', 'G73'], result: '{cat}.4', group: 'saraf' }, { with: ['I70.2', 'I73', 'R02', 'L97'], result: '{cat}.5', group: 'perifer' }] } },
  { key: 'linkage.hiv', kind: 'linkage', source: 'ICD-10 WHO Vol. 1 B20–B24', note: 'HIV tak spesifik + penyakit yang dilaporkan → B20.x infeksi, B21.x keganasan, B22.x lain-lain; ganda → .7',
    data: { order: 40, base: ['B24'], multiple: { same: { inf: 'B20.7', neo: 'B21.7' }, mixed: 'B22.7' }, links: [
      { with: ['A15-A19'], result: 'B20.0', group: 'inf' }, { with: ['B25'], result: 'B20.2', group: 'inf' }, { with: ['B00', 'B01', 'B02', 'A81.2', 'B34'], result: 'B20.3', group: 'inf' },
      { with: ['B37'], result: 'B20.4', group: 'inf' }, { with: ['B38-B49'], result: 'B20.5', group: 'inf' }, { with: ['B59'], result: 'B20.6', group: 'inf' },
      { with: ['A00-B99', 'J12-J18', '!A15-A19', '!B25', '!B00', '!B01', '!B02', '!B34', '!B37', '!B38-B49', '!B59', '!B20-B24'], result: 'B20.8', group: 'inf' },
      { with: ['C46'], result: 'B21.0', group: 'neo' }, { with: ['C83.7'], result: 'B21.1', group: 'neo' }, { with: ['C82-C85', 'C96', '!C83.7'], result: 'B21.2', group: 'neo' },
      { with: ['G93.4'], result: 'B22.0', group: 'lain' }, { with: ['R64'], result: 'B22.2', group: 'lain' }] } },

  /* ---------- Aturan D — spesifisitas ---------- */
  sp('stroke', ['I64'], ['I60-I63'], 'Stroke tidak spesifik → jenis stroke yang disebutkan'),
  sp('jantung', ['I51.6', 'I51.9'], ['I05-I09', 'I20-I25', 'I34-I38', 'I42-I43'], 'Penyakit jantung tidak spesifik → penyakit jantung yang lebih spesifik'),
  sp('neoplasma-lokasi', ['C76', 'C80', 'C97'], ['C00-C75'], 'Keganasan lokasi tidak spesifik → lokasi primer yang disebutkan'),
  sp('sepsis', ['A41.9'], ['A40', 'A41.0', 'A41.1', 'A41.2', 'A41.3', 'A41.4', 'A41.5', 'A41.8'], 'Sepsis tidak spesifik → sepsis dengan kuman penyebab'),
  sp('pneumonia', ['J18.9'], ['J12-J16'], 'Pneumonia tidak spesifik → pneumonia virus/bakteri yang disebutkan'),
  sp('diabetes', ['E14'], ['E10-E13'], 'Diabetes tidak spesifik → tipe yang disebutkan'),
  sp('hiv', ['B24'], ['B20-B23'], 'HIV tidak spesifik → manifestasi yang disebutkan'),
  sp('ginjal', ['N19'], ['N18'], 'Gagal ginjal tidak spesifik → penyakit ginjal kronik'),

  /* ---------- Aturan E — tahap awal dan lanjut ---------- */
  { key: 'early_late.rematik', kind: 'early_late', data: { early: ['I00-I02'], late: ['I05-I09'] }, source: SRC, note: 'Demam rematik akut → penyakit jantung rematik kronik' },
  { key: 'early_late.sifilis', kind: 'early_late', data: { early: ['A51'], late: ['A52'] }, source: SRC, note: 'Sifilis dini → sifilis lanjut' },
  { key: 'early_late.nefritis', kind: 'early_late', data: { early: ['N00'], late: ['N03'] }, source: SRC, note: 'Sindrom nefritik akut → kronik' },
  { key: 'early_late.pielonefritis', kind: 'early_late', data: { early: ['N10'], late: ['N11'] }, source: SRC, note: 'Pielonefritis akut → kronik' },
  { key: 'early_late.hepatitis-b', kind: 'early_late', data: { early: ['B16'], late: ['B18'] }, source: SRC, note: 'Hepatitis B akut → kronik' },

  /* ---------- Aturan F — sekuele ---------- */
  { key: 'sequela.stroke', kind: 'sequela', source: 'ICD-10 WHO I69 (≥ 1 tahun setelah awitan atau dinyatakan sekuele)', note: 'Stroke lama → I69.x',
    data: { from: ['I60-I64'], minIntervalDays: 365, to: [['I60', 'I69.0'], ['I61', 'I69.1'], ['I62', 'I69.2'], ['I63', 'I69.3'], ['*', 'I69.4']] } },
  { key: 'sequela.tb', kind: 'sequela', source: 'ICD-10 WHO B90', note: 'TB dinyatakan sekuele → B90.x',
    data: { from: ['A15-A19'], to: [['A17', 'B90.0'], ['A18', 'B90.8'], ['*', 'B90.9']] } },
  { key: 'sequela.polio', kind: 'sequela', source: 'ICD-10 WHO B91', note: 'Polio dinyatakan sekuele → B91', data: { from: ['A80'], to: [['*', 'B91']] } },
  { key: 'sequela.eksternal', kind: 'sequela', source: 'ICD-10 WHO Y85–Y89', note: 'Penyebab eksternal dinyatakan sekuele → Y85–Y89',
    data: { from: ['V01-Y09', '!Y85-Y89'], to: [['V01-V99', 'Y85.9'], ['W00-X59', 'Y86'], ['X60-X84', 'Y87.0'], ['X85-Y09', 'Y87.1'], ['*', 'Y89.9']] } },

  /* ---------- Aturan B / A / kode khusus ---------- */
  { key: 'trivial.bawaan', kind: 'trivial', source: 'ICD-10 WHO Vol. 2 Aturan B (daftar ditetapkan tiap negara) — benih kerja', note: 'Kondisi remeh yang jarang menyebabkan kematian',
    data: { codes: ['B07', 'B35.1', 'B35.3', 'H00', 'H01', 'H10', 'J00', 'K02', 'L70', 'L72', 'L82', 'L84'] } },
  { key: 'illdefined.bawaan', kind: 'illdefined', source: 'ICD-10 WHO Vol. 2 Aturan A', note: 'Gejala, tanda, dan kondisi tidak jelas (Bab XVIII, kecuali SIDS R95)',
    data: { codes: ['R00-R94', 'R96-R99'] } },
  { key: 'mode.bawaan', kind: 'mode', source: 'Kebijakan kerja: cara meninggal diperlakukan seperti kondisi tidak jelas (ICD-10 Vol. 2 §4.1 panduan pengisian)', note: 'Henti jantung, henti napas, syok tak spesifik',
    data: { codes: MODE } },
  { key: 'unlikely.bawaan', kind: 'unlikely', source: 'Kebijakan kerja (kode yang jarang menjadi penyebab dasar → tinjau)', note: 'Kode yang hampir tidak pernah menjadi penyebab dasar kematian',
    data: { codes: ['H00-H95', 'Z00-Z99', 'K00-K14', 'L60-L75', 'L80-L87', 'N60-N64', 'M20-M25'] } },
];
