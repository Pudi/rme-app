/* Katalog form Pengkajian (Dynamic Assessment, Blueprint UCW 5.3) — dipakai server (hitung skor, validasi) & klien (render form).
   Setiap form terversi (version) agar histori tetap dapat ditafsirkan; perubahan item/ambang skor = versi baru.
   Ambang skor mengikuti literatur instrumen asli dan WAJIB diverifikasi Komite Medik/Keperawatan sebelum dipakai sebagai kebijakan RS.

   Tipe field: text | textarea | radio | multi | select | number | score (radio berpoin, dijumlah menjadi skor). */

const opt = (...a) => a.map(x => (Array.isArray(x) ? x : [x, x]));

/* ================= Pengkajian Nyeri (multi-instrumen, v2) =================
   Instrumen dipilih sesuai usia & kemampuan pasien melaporkan nyeri:
   - NIPS      : neonatus (< 1 bulan)                               skor 0–7
   - FLACC     : 1 bulan – < 3 tahun, atau anak yang tidak dapat melapor  skor 0–10
   - Wong-Baker: anak 3 – 7 tahun yang dapat menunjuk wajah          skor 0–10 (genap)
   - NRS       : ≥ 8 tahun & dewasa sadar kooperatif                 skor 0–10
   - COMFORT-B : anak < 18 tahun terintubasi/tersedasi (PICU/NICU)   skor 6–30
   - CPOT      : dewasa tidak dapat melapor / terintubasi (ICU)      skor 0–8 (> 2 = nyeri bermakna)
   Kunci 'skor' (NRS/WB) tetap dipakai agar rekaman versi 1 tetap terbaca. */
const sc = (key, label, opts, show) => ({ key, label, type: 'score', options: opts.map(([v, l]) => [String(v), l, Number(v)]), required: true, ...(show ? { show } : {}) });
const hasK = (d, k) => (Array.isArray(d.kondisi) ? d.kondisi : []).includes(k);
export const PAIN_TOOLS = {
  NIPS: { name: 'NIPS', full: 'Neonatal Infant Pain Scale', who: 'Neonatus (< 1 bulan)', min: 0, max: 7, items: [
    sc('nips_wajah', 'Ekspresi wajah', [[0, 'Rileks — wajah tenang, ekspresi netral'], [1, 'Meringis — otot wajah tegang, alis & dagu berkerut']]),
    sc('nips_tangis', 'Menangis', [[0, 'Tidak menangis — tenang'], [1, 'Merengek — merintih ringan, hilang timbul'], [2, 'Menangis keras — melengking, terus-menerus']]),
    sc('nips_napas', 'Pola napas', [[0, 'Rileks — pola napas biasa'], [1, 'Berubah — tidak teratur, lebih cepat, tersedak, menahan napas']]),
    sc('nips_lengan', 'Lengan', [[0, 'Rileks / terkendali — tidak kaku, sesekali bergerak acak'], [1, 'Fleksi / ekstensi — tegang, lurus, kaku, ekstensi atau fleksi cepat']]),
    sc('nips_kaki', 'Tungkai', [[0, 'Rileks / terkendali — tidak kaku, sesekali bergerak acak'], [1, 'Fleksi / ekstensi — tegang, lurus, kaku, ekstensi atau fleksi cepat']]),
    sc('nips_sadar', 'Tingkat kesadaran', [[0, 'Tidur / bangun — tenang, damai, tidur atau terjaga & tenang'], [1, 'Rewel — waspada, gelisah, meronta']]),
  ], level: s => (s >= 5 ? ['berat', 'Nyeri berat'] : s >= 3 ? ['sedang', 'Nyeri ringan–sedang'] : ['ringan', 'Tidak nyeri – nyeri ringan']),
    guide: ['0–2: tidak nyeri – nyeri ringan', '3–4: nyeri ringan – sedang', '5–7: nyeri berat'] },
  FLACC: { name: 'FLACC', full: 'Face, Legs, Activity, Cry, Consolability', who: '1 bulan – < 3 tahun / anak tidak dapat melapor', min: 0, max: 10, items: [
    sc('flacc_face', 'Face — wajah', [[0, 'Tidak ada ekspresi khusus atau tersenyum'], [1, 'Sesekali meringis / mengerutkan dahi, menarik diri, tidak tertarik'], [2, 'Sering–terus-menerus dagu bergetar, rahang mengatup']]),
    sc('flacc_legs', 'Legs — tungkai', [[0, 'Posisi normal atau rileks'], [1, 'Gelisah, resah, tegang'], [2, 'Menendang atau kaki ditarik ke atas']]),
    sc('flacc_activity', 'Activity — aktivitas', [[0, 'Berbaring tenang, posisi normal, bergerak mudah'], [1, 'Menggeliat, bolak-balik berpindah, tegang'], [2, 'Melengkung, kaku, atau menyentak']]),
    sc('flacc_cry', 'Cry — menangis', [[0, 'Tidak menangis (terjaga atau tidur)'], [1, 'Merintih / merengek, sesekali mengeluh'], [2, 'Menangis terus, menjerit, terisak, sering mengeluh']]),
    sc('flacc_consol', 'Consolability — dapat ditenangkan', [[0, 'Tenang, rileks'], [1, 'Tenang bila disentuh, dipeluk, atau diajak bicara; dapat dialihkan'], [2, 'Sulit ditenangkan atau dibuat nyaman']]),
  ], level: s => (s >= 7 ? ['berat', 'Nyeri berat'] : s >= 4 ? ['sedang', 'Nyeri sedang'] : s >= 1 ? ['ringan', 'Nyeri ringan'] : ['tidak', 'Rileks / tidak nyeri']),
    guide: ['0: rileks dan nyaman', '1–3: nyeri ringan', '4–6: nyeri sedang', '7–10: nyeri berat'] },
  WB: { name: 'Wong-Baker', full: 'Wong-Baker FACES Pain Rating Scale', who: 'Anak 3 – 7 tahun', min: 0, max: 10, self: true, items: [
    { key: 'skor', label: 'Minta pasien menunjuk wajah yang paling sesuai dengan rasa sakitnya', type: 'faces', options: [[0, 'Tidak sakit'], [2, 'Sedikit sakit'], [4, 'Agak sakit'], [6, 'Lebih sakit'], [8, 'Sangat sakit'], [10, 'Sakit sekali']], required: true },
  ], level: s => (s >= 7 ? ['berat', 'Nyeri berat'] : s >= 4 ? ['sedang', 'Nyeri sedang'] : s >= 1 ? ['ringan', 'Nyeri ringan'] : ['tidak', 'Tidak nyeri']),
    guide: ['0: tidak nyeri', '2: nyeri ringan', '4–6: nyeri sedang', '8–10: nyeri berat'] },
  NRS: { name: 'NRS', full: 'Numeric Rating Scale', who: '≥ 8 tahun & dewasa sadar kooperatif', min: 0, max: 10, self: true, items: [
    { key: 'skor', label: 'Skor nyeri yang dilaporkan pasien (0 = tidak nyeri, 10 = nyeri terhebat)', type: 'scale', min: 0, max: 10, required: true },
  ], level: s => (s >= 7 ? ['berat', 'Nyeri berat'] : s >= 4 ? ['sedang', 'Nyeri sedang'] : s >= 1 ? ['ringan', 'Nyeri ringan'] : ['tidak', 'Tidak nyeri']),
    guide: ['0: tidak nyeri', '1–3: nyeri ringan', '4–6: nyeri sedang', '7–10: nyeri berat'] },
  COMFORTB: { name: 'COMFORT-B', full: 'COMFORT Behavior Scale', who: 'Anak < 18 tahun terintubasi / tersedasi', min: 6, max: 30, items: [
    sc('cb_sadar', 'Kewaspadaan', [[1, 'Tidur lelap'], [2, 'Tidur ringan'], [3, 'Mengantuk'], [4, 'Terjaga penuh dan waspada'], [5, 'Sangat waspada (hiperalert)']]),
    sc('cb_tenang', 'Ketenangan / agitasi', [[1, 'Tenang'], [2, 'Sedikit cemas'], [3, 'Cemas'], [4, 'Sangat cemas'], [5, 'Panik']]),
    sc('cb_napas', 'Respons pernapasan (terintubasi)', [[1, 'Tidak ada napas spontan, tidak batuk'], [2, 'Napas spontan, hampir tanpa respons terhadap ventilator'], [3, 'Sesekali batuk atau melawan ventilator'], [4, 'Napas aktif melawan ventilator atau batuk teratur'], [5, 'Melawan ventilator, batuk, atau tersedak']], d => hasK(d, 'vent')),
    sc('cb_tangis', 'Menangis (tidak terintubasi)', [[1, 'Napas tenang, tidak menangis'], [2, 'Sesekali terisak atau merintih'], [3, 'Merengek monoton'], [4, 'Menangis'], [5, 'Menjerit']], d => !hasK(d, 'vent')),
    sc('cb_gerak', 'Gerakan tubuh', [[1, 'Tidak ada gerakan'], [2, 'Sesekali gerakan halus (≤ 3 kali)'], [3, 'Sering gerakan halus (> 3 kali)'], [4, 'Gerakan kuat terbatas pada ekstremitas'], [5, 'Gerakan kuat termasuk badan dan kepala']]),
    sc('cb_tonus', 'Tonus otot', [[1, 'Otot sepenuhnya rileks, tanpa tonus'], [2, 'Tonus otot berkurang'], [3, 'Tonus otot normal'], [4, 'Tonus meningkat, fleksi jari tangan & kaki'], [5, 'Kekakuan otot ekstrem, fleksi jari tangan & kaki']]),
    sc('cb_wajah', 'Ketegangan wajah', [[1, 'Otot wajah sepenuhnya rileks'], [2, 'Tonus wajah normal'], [3, 'Tegang pada sebagian otot wajah (alis)'], [4, 'Tegang pada seluruh otot wajah'], [5, 'Otot wajah berkerut, meringis']]),
  ], level: s => (s >= 23 ? ['berat', 'Distres / nyeri — perlu tatalaksana'] : s >= 11 ? ['tidak', 'Nyaman — nyeri & sedasi adekuat'] : ['sedasi', 'Sedasi berlebih — evaluasi dosis sedasi']),
    guide: ['6–10: sedasi berlebih — evaluasi dosis sedasi bersama DPJP', '11–22: nyaman, nyeri & sedasi adekuat', '23–30: distres / nyeri — tatalaksana nyeri/sedasi'] },
  CPOT: { name: 'CPOT', full: 'Critical-Care Pain Observation Tool', who: 'Dewasa tidak dapat melapor / terintubasi', min: 0, max: 8, items: [
    sc('cpot_wajah', 'Ekspresi wajah', [[0, 'Rileks, netral — tidak ada ketegangan otot'], [1, 'Tegang — mengerutkan alis, kelopak mata tertekan'], [2, 'Meringis — semua tanda di atas + kelopak mata menutup rapat']]),
    sc('cpot_gerak', 'Gerakan tubuh', [[0, 'Tidak bergerak atau posisi normal'], [1, 'Protektif — gerakan pelan & hati-hati, menyentuh area nyeri'], [2, 'Gelisah / agitasi — menarik selang, mencoba duduk, tidak mengikuti perintah']]),
    sc('cpot_tonus', 'Ketegangan otot (fleksi/ekstensi pasif ekstremitas atas)', [[0, 'Rileks — tidak ada tahanan'], [1, 'Tegang, kaku — ada tahanan'], [2, 'Sangat tegang / kaku — tahanan kuat, tidak dapat dituntaskan']]),
    sc('cpot_vent', 'Kepatuhan terhadap ventilator (terintubasi)', [[0, 'Toleran — alarm jarang berbunyi'], [1, 'Batuk tetapi toleran — alarm berhenti spontan'], [2, 'Melawan ventilator — asinkron, alarm sering berbunyi']], d => hasK(d, 'vent')),
    sc('cpot_vokal', 'Vokalisasi (tidak terintubasi)', [[0, 'Berbicara nada normal atau tidak bersuara'], [1, 'Mengeluh, merintih'], [2, 'Menangis, terisak']], d => !hasK(d, 'vent')),
  ], level: s => (s >= 3 ? ['berat', 'Nyeri bermakna (> 2) — perlu tatalaksana'] : s >= 1 ? ['ringan', 'Nyeri minimal (≤ 2)'] : ['tidak', 'Tidak ada tanda nyeri']),
    guide: ['0: tidak ada tanda nyeri', '1–2: nyeri minimal — pantau', '3–8 (> 2): nyeri bermakna — tatalaksana & kaji ulang'] },
};
/* Tindak lanjut & interval kaji ulang menurut kategori (nilai bawaan — sesuaikan SPO Komite) */
export const PAIN_ADVICE = {
  tidak: 'Kaji ulang setiap 8 jam (tiap shift) atau bila ada keluhan baru.',
  ringan: 'Tatalaksana nonfarmakologis (posisi, kompres, distraksi, relaksasi) ± analgesik sesuai advis; kaji ulang 1 jam setelah intervensi, lalu setiap 8 jam.',
  sedang: 'Analgesik sesuai advis DPJP + nonfarmakologis; kaji ulang 30–60 menit setelah intervensi (IV 15–30 menit, oral 1 jam), lalu setiap 4 jam.',
  berat: 'Lapor DPJP segera; analgesik sesuai advis/protokol; kaji ulang 15–30 menit setelah intervensi, lalu setiap 1–2 jam sampai nyeri terkontrol.',
  sedasi: 'Evaluasi dosis sedasi/analgesik bersama DPJP; pantau jalan napas & hemodinamik; kaji ulang setiap 4 jam.',
};
const toolItems = (t, d) => (PAIN_TOOLS[t]?.items || []).filter(x => !x.show || x.show(d));
/* Skor nyeri sesuai instrumen terpilih; null bila belum lengkap */
export function painScore(d = {}) {
  const t = PAIN_TOOLS[d.metode]; if (!t) return null;
  const its = toolItems(d.metode, d);
  if (t.self) { const v = d.skor; return v === '' || v == null ? null : Number(v); }
  if (!its.every(x => d[x.key] != null && d[x.key] !== '')) return null;
  return its.reduce((s, x) => s + (x.options.find(o => o[0] === String(d[x.key]))?.[2] || 0), 0);
}
/* Rekomendasi instrumen menurut usia, ruang rawat & kondisi pasien */
export function painRecommend({ birthDate, careType, kondisi = [] } = {}) {
  const days = birthDate ? Math.floor((Date.now() - new Date(birthDate).getTime()) / 864e5) : null;
  const yrs = days == null ? null : days / 365.25;
  const vent = kondisi.includes('vent'), sed = kondisi.includes('sedasi');
  const cannot = vent || sed || kondisi.includes('nonverbal');
  const crit = ['icu', 'picu', 'nicu', 'hcu'].includes(careType);
  if (days != null && days < 30) return { code: 'NIPS', why: 'Neonatus (usia < 1 bulan)' };
  if (yrs != null && yrs < 18 && (vent || sed)) return { code: 'COMFORTB', why: 'Anak terintubasi / tersedasi' };
  if (yrs != null && yrs < 3) return { code: 'FLACC', why: 'Bayi / anak usia 1 bulan – < 3 tahun' };
  if (yrs != null && yrs < 18 && cannot) return { code: 'FLACC', why: 'Anak tidak dapat melaporkan nyeri' };
  if (yrs != null && yrs < 8) return { code: 'WB', why: 'Anak usia 3 – 7 tahun' };
  if (cannot) return { code: 'CPOT', why: crit ? 'Pasien kritis tidak dapat melaporkan nyeri' : 'Dewasa tidak dapat melaporkan nyeri' };
  return { code: 'NRS', why: yrs != null && yrs < 18 ? 'Anak ≥ 8 tahun, dapat melaporkan nyeri' : 'Dewasa sadar & kooperatif' };
}
const NYERI_FORM = {
  code: 'NYERI', version: '2', title: 'Pengkajian Nyeri', subtitle: 'NIPS · FLACC · Wong-Baker · NRS · COMFORT-B · CPOT', icon: 'Activity', who: 'Dokter & perawat', desc: 'Instrumen sesuai usia & kondisi, PQRST',
  sections: [
    { title: 'Kategori pasien & instrumen', fields: [
      { key: 'kondisi', label: 'Kondisi pasien', type: 'multi', options: opt(['vent', 'Terintubasi / ventilator mekanik'], ['sedasi', 'Tersedasi'], ['nonverbal', 'Tidak dapat melaporkan nyeri (penurunan kesadaran, gangguan kognitif, afasia)']) },
      { key: 'metode', label: 'Instrumen pengkajian', type: 'radio', options: Object.entries(PAIN_TOOLS).map(([k, t]) => [k, t.name, t.who]), required: true },
    ] },
    ...Object.entries(PAIN_TOOLS).map(([k, t]) => ({ title: `${t.name} — ${t.full}`, tool: k, show: d => d.metode === k, fields: t.items })),
    { title: 'Karakteristik nyeri (PQRST)', show: d => (painScore(d) || 0) > 0 && !(d.metode === 'COMFORTB' && painScore(d) < 23), fields: [
      { key: 'r', label: 'Region — lokasi / penjalaran', type: 'text', placeholder: 'mis. perut kanan bawah, menjalar ke pinggang' },
      { key: 'q', label: 'Quality — kualitas', type: 'multi', options: opt('Tajam', 'Tumpul', 'Panas / terbakar', 'Tertusuk', 'Berdenyut', 'Kram', 'Ditekan', 'Lainnya') },
      { key: 'p', label: 'Provocative — pemicu / yang memperberat', type: 'text' },
      { key: 'peringan', label: 'Palliative — yang memperingan', type: 'text' },
      { key: 't', label: 'Time — onset & pola', type: 'select', options: opt('Akut (< 3 bulan)', 'Kronik (≥ 3 bulan)', 'Terus-menerus', 'Hilang timbul', 'Kadang-kadang') },
    ] },
  ],
  score: d => painScore(d),
  level: (s, d = {}) => (PAIN_TOOLS[d.metode] || PAIN_TOOLS.NRS).level(s),
  advice: lv => PAIN_ADVICE[lv] || '',
  range: d => { const t = PAIN_TOOLS[d.metode]; return t ? [t.min, t.max] : null; },
  label: d => PAIN_TOOLS[d.metode]?.name || 'Nyeri',
  guide: d => PAIN_TOOLS[d.metode]?.guide || ['Pilih instrumen sesuai kategori pasien untuk melihat panduan interpretasi.'],
};

export const ASSESSMENT_FORMS = [
  {
    code: 'UMUM', version: '1', title: 'Pengkajian Umum', icon: 'ClipboardList', who: 'Dokter & perawat', desc: 'Anamnesis, riwayat, kondisi umum & psikososial',
    sections: [
      { title: 'Anamnesis', fields: [
        { key: 'jenis_anamnesis', label: 'Jenis anamnesis', type: 'radio', options: opt(['auto', 'Autoanamnesis'], ['allo', 'Alloanamnesis']), required: true },
        { key: 'sumber', label: 'Sumber informasi (bila alloanamnesis)', type: 'text', show: d => d.jenis_anamnesis === 'allo', placeholder: 'mis. Istri, anak, pengantar' },
        { key: 'keluhan_utama', label: 'Keluhan utama', type: 'textarea', required: true },
        { key: 'rps', label: 'Riwayat penyakit sekarang', type: 'textarea' },
        { key: 'rpd', label: 'Riwayat penyakit dahulu', type: 'textarea' },
        { key: 'rpk', label: 'Riwayat penyakit keluarga', type: 'textarea' },
        { key: 'obat_rutin', label: 'Riwayat pengobatan / obat rutin', type: 'textarea' },
      ] },
      { title: 'Kondisi umum', fields: [
        { key: 'keadaan_umum', label: 'Keadaan umum', type: 'radio', options: opt('Baik', 'Sedang', 'Lemah', 'Buruk'), required: true },
        { key: 'kesadaran', label: 'Kesadaran', type: 'select', options: opt('Compos mentis', 'Apatis', 'Somnolen', 'Sopor', 'Koma', 'Delirium'), required: true },
        { key: 'fungsional', label: 'Status fungsional', type: 'radio', options: opt('Mandiri', 'Dibantu sebagian', 'Tergantung penuh') },
        { key: 'alat_bantu', label: 'Alat bantu', type: 'multi', options: opt('Tidak ada', 'Kacamata', 'Alat bantu dengar', 'Gigi palsu', 'Kursi roda', 'Tongkat/kruk', 'Protesa') },
      ] },
      { title: 'Psikososial & spiritual', fields: [
        { key: 'psikologis', label: 'Status psikologis', type: 'multi', options: opt('Tenang', 'Cemas', 'Takut', 'Marah', 'Sedih', 'Kecenderungan bunuh diri') },
        { key: 'tinggal', label: 'Tinggal bersama', type: 'select', options: opt('Keluarga', 'Sendiri', 'Panti', 'Lainnya') },
        { key: 'bahasa', label: 'Hambatan bahasa / komunikasi', type: 'radio', options: opt('Tidak ada', 'Ada — perlu penerjemah', 'Ada — gangguan bicara/dengar') },
        { key: 'spiritual', label: 'Kebutuhan spiritual / nilai keyakinan terkait perawatan', type: 'text', placeholder: 'mis. Minta didoakan rohaniwan, tidak bersedia transfusi' },
        { key: 'ekonomi', label: 'Kendala biaya / sosial', type: 'text' },
      ] },
    ],
  },
  {
    code: 'MORSE', version: '1', title: 'Risiko Jatuh Dewasa', subtitle: 'Morse Fall Scale', icon: 'PersonStanding', who: 'Perawat', desc: 'Pasien ≥ 18 tahun', ageMin: 18,
    sections: [{ title: 'Penilaian Morse', fields: [
      { key: 'riwayat_jatuh', label: 'Riwayat jatuh (3 bulan terakhir)', type: 'score', options: [['0', 'Tidak', 0], ['1', 'Ya', 25]], required: true },
      { key: 'dx_sekunder', label: 'Diagnosis sekunder (> 1 diagnosis)', type: 'score', options: [['0', 'Tidak', 0], ['1', 'Ya', 15]], required: true },
      { key: 'alat_bantu', label: 'Alat bantu berjalan', type: 'score', options: [['0', 'Tidak ada / tirah baring / dibantu perawat', 0], ['1', 'Kruk / tongkat / walker', 15], ['2', 'Berpegangan pada furnitur', 30]], required: true },
      { key: 'infus', label: 'Terpasang infus / heparin lock', type: 'score', options: [['0', 'Tidak', 0], ['1', 'Ya', 20]], required: true },
      { key: 'gaya_jalan', label: 'Gaya berjalan', type: 'score', options: [['0', 'Normal / tirah baring / kursi roda', 0], ['1', 'Lemah', 10], ['2', 'Terganggu', 20]], required: true },
      { key: 'mental', label: 'Status mental', type: 'score', options: [['0', 'Menyadari kemampuan diri', 0], ['1', 'Lupa / melebih-lebihkan kemampuan', 15]], required: true },
    ] }],
    level: s => (s >= 45 ? ['tinggi', 'Risiko tinggi'] : s >= 25 ? ['sedang', 'Risiko sedang'] : ['rendah', 'Risiko rendah']),
    guide: ['0–24: risiko rendah — pencegahan standar', '25–44: risiko sedang — pencegahan risiko jatuh', '≥ 45: risiko tinggi — pencegahan risiko tinggi, gelang kuning'],
  },
  {
    code: 'HUMPTY', version: '1', title: 'Risiko Jatuh Anak', subtitle: 'Humpty Dumpty', icon: 'Baby', who: 'Perawat', desc: 'Pasien < 18 tahun', ageMax: 17,
    sections: [{ title: 'Penilaian Humpty Dumpty', fields: [
      { key: 'usia', label: 'Usia', type: 'score', options: [['a', '< 3 tahun', 4], ['b', '3 – < 7 tahun', 3], ['c', '7 – < 13 tahun', 2], ['d', '≥ 13 tahun', 1]], required: true },
      { key: 'jk', label: 'Jenis kelamin', type: 'score', options: [['L', 'Laki-laki', 2], ['P', 'Perempuan', 1]], required: true },
      { key: 'diagnosis', label: 'Diagnosis', type: 'score', options: [['a', 'Gangguan neurologis', 4], ['b', 'Perubahan oksigenasi (respirasi, dehidrasi, anemia, anoreksia, sinkop)', 3], ['c', 'Gangguan perilaku / psikiatri', 2], ['d', 'Diagnosis lain', 1]], required: true },
      { key: 'kognitif', label: 'Gangguan kognitif', type: 'score', options: [['a', 'Tidak menyadari keterbatasan', 3], ['b', 'Lupa keterbatasan', 2], ['c', 'Orientasi baik terhadap diri sendiri', 1]], required: true },
      { key: 'lingkungan', label: 'Faktor lingkungan', type: 'score', options: [['a', 'Riwayat jatuh / bayi diletakkan di tempat tidur dewasa', 4], ['b', 'Memakai alat bantu / bayi di boks', 3], ['c', 'Pasien di tempat tidur', 2], ['d', 'Area rawat jalan', 1]], required: true },
      { key: 'operasi', label: 'Respons terhadap operasi / sedasi / anestesi', type: 'score', options: [['a', 'Dalam 24 jam', 3], ['b', 'Dalam 48 jam', 2], ['c', '> 48 jam / tidak ada', 1]], required: true },
      { key: 'obat', label: 'Penggunaan obat', type: 'score', options: [['a', '≥ 2 obat: sedatif, hipnotik, barbiturat, fenotiazin, antidepresan, laksatif/diuretik, narkotik', 3], ['b', 'Salah satu obat di atas', 2], ['c', 'Obat lain / tidak ada', 1]], required: true },
    ] }],
    level: s => (s >= 12 ? ['tinggi', 'Risiko tinggi'] : ['rendah', 'Risiko rendah']),
    guide: ['7–11: risiko rendah', '≥ 12: risiko tinggi — pencegahan risiko tinggi, gelang kuning'],
  },
  NYERI_FORM,
  {
    code: 'GCS', version: '1', title: 'Glasgow Coma Scale', subtitle: 'GCS', icon: 'Brain', who: 'Dokter & perawat', desc: 'Tingkat kesadaran E-V-M',
    sections: [{ title: 'Penilaian GCS', fields: [
      { key: 'e', label: 'Eye — membuka mata', type: 'score', options: [['4', 'Spontan', 4], ['3', 'Terhadap suara', 3], ['2', 'Terhadap nyeri', 2], ['1', 'Tidak ada respons', 1]], required: true },
      { key: 'v', label: 'Verbal', type: 'score', options: [['5', 'Orientasi baik', 5], ['4', 'Bingung', 4], ['3', 'Kata-kata tidak tepat', 3], ['2', 'Suara tidak jelas', 2], ['1', 'Tidak ada respons / terintubasi', 1]], required: true },
      { key: 'm', label: 'Motorik', type: 'score', options: [['6', 'Mengikuti perintah', 6], ['5', 'Melokalisasi nyeri', 5], ['4', 'Menghindari nyeri (fleksi normal)', 4], ['3', 'Fleksi abnormal (dekortikasi)', 3], ['2', 'Ekstensi (deserebrasi)', 2], ['1', 'Tidak ada respons', 1]], required: true },
    ] }],
    level: s => (s >= 14 ? ['ringan', s === 15 ? 'Compos mentis (15)' : 'Cedera ringan'] : s >= 9 ? ['sedang', 'Penurunan sedang'] : ['berat', 'Penurunan berat (≤ 8)']),
    guide: ['14–15: ringan', '9–13: sedang', '3–8: berat — pertimbangkan proteksi jalan napas'],
  },
  {
    code: 'GIZI', version: '1', title: 'Skrining Gizi', subtitle: 'Malnutrition Screening Tool', icon: 'Apple', who: 'Perawat', desc: 'Risiko malnutrisi (MST)',
    sections: [{ title: 'Skrining MST', fields: [
      { key: 'bb_turun', label: 'Apakah berat badan turun tanpa disengaja dalam 6 bulan terakhir?', type: 'score', options: [['0', 'Tidak', 0], ['ragu', 'Tidak yakin', 2], ['a', 'Ya, 1–5 kg', 1], ['b', 'Ya, 6–10 kg', 2], ['c', 'Ya, 11–15 kg', 3], ['d', 'Ya, > 15 kg', 4]], required: true },
      { key: 'makan_kurang', label: 'Asupan makan berkurang karena nafsu makan menurun?', type: 'score', options: [['0', 'Tidak', 0], ['1', 'Ya', 1]], required: true },
      { key: 'kondisi_khusus', label: 'Kondisi khusus', type: 'multi', options: opt('Diabetes', 'Kemoterapi', 'Hemodialisis', 'Geriatri', 'Imunitas menurun', 'Luka bakar') },
    ] }],
    level: s => (s >= 2 ? ['berisiko', 'Berisiko malnutrisi — konsul gizi'] : ['tidak', 'Tidak berisiko']),
    guide: ['0–1: tidak berisiko — skrining ulang 7 hari', '≥ 2: berisiko — rujuk dietisien / ahli gizi'],
  },
];

export const FORM = Object.fromEntries(ASSESSMENT_FORMS.map(f => [f.code, f]));
/* Label kategori untuk rekaman tersimpan (instrumen nyeri bergantung data) */
export const levelLabel = a => FORM[a.form_code]?.level?.(Number(a.score), a.data || {})?.[1] || a.summary || '';
const allFields = (f, d = {}) => f.sections.filter(s => !s.show || s.show(d)).flatMap(s => s.fields.filter(x => !x.show || x.show(d)));

/* Hitung ulang skor, level, ringkasan & kelengkapan dari isi form (server tidak mempercayai skor dari klien). */
export function evaluate(code, data = {}) {
  const f = FORM[code]; if (!f) return null;
  const fields = allFields(f, data);
  const filled = x => (Array.isArray(data[x.key]) ? data[x.key].length > 0 : data[x.key] !== undefined && data[x.key] !== null && String(data[x.key]).trim() !== '');
  const req = fields.filter(x => x.required);
  const done = req.filter(filled).length;
  const completeness = req.length ? Math.round((done / req.length) * 100) : 100;
  const scored = fields.filter(x => x.type === 'score');
  let score = null;
  if (f.score) score = f.score(data);
  else if (scored.length && scored.every(filled)) score = scored.reduce((t, x) => t + (x.options.find(o => o[0] === String(data[x.key]))?.[2] || 0), 0);
  const lv = score != null && f.level ? f.level(score, data) : null;
  let summary = '';
  if (code === 'UMUM') summary = String(data.keluhan_utama || '').slice(0, 160);
  else if (lv) summary = `${f.label ? f.label(data) : f.subtitle || f.title}: ${score} — ${lv[1]}`;
  return { score, level: lv?.[0] || null, level_label: lv?.[1] || null, completeness, missing: req.filter(x => !filled(x)).map(x => x.label), summary, advice: lv && f.advice ? f.advice(lv[0]) : '' };
}

/* Bersihkan data: hanya kunci yang dikenal form, nilai pilihan harus valid, teks dipotong. */
export function sanitize(code, data = {}) {
  const f = FORM[code]; if (!f) return {};
  const out = {};
  for (const x of allFields(f, data)) {
    const v = data[x.key];
    if (v === undefined || v === null || v === '') continue;
    if (x.type === 'multi') { const ok = (Array.isArray(v) ? v : []).map(String).filter(s => x.options.some(o => o[0] === s)); if (ok.length) out[x.key] = ok; }
    else if (['radio', 'select', 'score'].includes(x.type)) { if (x.options.some(o => o[0] === String(v))) out[x.key] = String(v); }
    else if (x.type === 'faces') { const n = Number(v); if (x.options.some(o => o[0] === n)) out[x.key] = n; }
    else if (x.type === 'scale') { const n = Number(v); if (Number.isInteger(n) && n >= x.min && n <= x.max) out[x.key] = n; }
    else out[x.key] = String(v).slice(0, x.type === 'textarea' ? 4000 : 300);
  }
  return out;
}

/* Rekomendasi form sesuai usia (dynamic assessment: pengkajian khusus dipilih menurut kondisi pasien) */
export const suitable = (f, age) => (age == null || ((f.ageMin == null || age >= f.ageMin) && (f.ageMax == null || age <= f.ageMax)));

export const ALLERGY_CAT = { obat: 'Obat', makanan: 'Makanan', lingkungan: 'Lingkungan', lainnya: 'Lainnya', nka: 'Tidak ada alergi' };
export const SEVERITY = { ringan: 'Ringan', sedang: 'Sedang', berat: 'Berat' };
