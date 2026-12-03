/* Katalog form Pengkajian (Dynamic Assessment, Blueprint UCW 5.3) — dipakai server (hitung skor, validasi) & klien (render form).
   Setiap form terversi (version) agar histori tetap dapat ditafsirkan; perubahan item/ambang skor = versi baru.
   Ambang skor mengikuti literatur instrumen asli dan WAJIB diverifikasi Komite Medik/Keperawatan sebelum dipakai sebagai kebijakan RS.

   Tipe field: text | textarea | radio | multi | select | number | score (radio berpoin, dijumlah menjadi skor). */

const opt = (...a) => a.map(x => (Array.isArray(x) ? x : [x, x]));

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
  {
    code: 'NYERI', version: '1', title: 'Pengkajian Nyeri', subtitle: 'NRS / Wong-Baker', icon: 'Activity', who: 'Dokter & perawat', desc: 'Skala nyeri & PQRST',
    sections: [
      { title: 'Skala nyeri', fields: [
        { key: 'metode', label: 'Metode', type: 'radio', options: opt(['NRS', 'Numeric Rating Scale (0–10)'], ['WB', 'Wong-Baker Faces']), required: true },
        { key: 'skor', label: 'Skor nyeri (0–10)', type: 'scale', min: 0, max: 10, required: true },
      ] },
      { title: 'Karakteristik (PQRST)', show: d => Number(d.skor) > 0, fields: [
        { key: 'p', label: 'Provokasi — pemicu / yang memperberat', type: 'text' },
        { key: 'q', label: 'Kualitas', type: 'multi', options: opt('Tajam', 'Tumpul', 'Terbakar', 'Tertusuk', 'Berdenyut', 'Kram', 'Ditekan') },
        { key: 'r', label: 'Lokasi / penjalaran', type: 'text' },
        { key: 't', label: 'Durasi / frekuensi', type: 'select', options: opt('Terus-menerus', 'Hilang timbul', 'Kadang-kadang') },
      ] },
    ],
    score: d => (d.skor === '' || d.skor == null ? null : Number(d.skor)),
    level: s => (s >= 7 ? ['berat', 'Nyeri berat'] : s >= 4 ? ['sedang', 'Nyeri sedang'] : s >= 1 ? ['ringan', 'Nyeri ringan'] : ['tidak', 'Tidak nyeri']),
    guide: ['0: tidak nyeri', '1–3: ringan', '4–6: sedang — kaji ulang 1 jam setelah intervensi', '7–10: berat — lapor DPJP, kaji ulang 30 menit'],
  },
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
  const lv = score != null && f.level ? f.level(score) : null;
  let summary = '';
  if (code === 'UMUM') summary = String(data.keluhan_utama || '').slice(0, 160);
  else if (lv) summary = `${f.subtitle || f.title}: ${score} — ${lv[1]}`;
  return { score, level: lv?.[0] || null, level_label: lv?.[1] || null, completeness, missing: req.filter(x => !filled(x)).map(x => x.label), summary };
}

/* Bersihkan data: hanya kunci yang dikenal form, nilai pilihan harus valid, teks dipotong. */
export function sanitize(code, data = {}) {
  const f = FORM[code]; if (!f) return {};
  const out = {};
  for (const x of f.sections.flatMap(s => s.fields)) {
    const v = data[x.key];
    if (v === undefined || v === null || v === '') continue;
    if (x.type === 'multi') { const ok = (Array.isArray(v) ? v : []).map(String).filter(s => x.options.some(o => o[0] === s)); if (ok.length) out[x.key] = ok; }
    else if (['radio', 'select', 'score'].includes(x.type)) { if (x.options.some(o => o[0] === String(v))) out[x.key] = String(v); }
    else if (x.type === 'scale') { const n = Number(v); if (Number.isInteger(n) && n >= x.min && n <= x.max) out[x.key] = n; }
    else out[x.key] = String(v).slice(0, x.type === 'textarea' ? 4000 : 300);
  }
  return out;
}

/* Rekomendasi form sesuai usia (dynamic assessment: pengkajian khusus dipilih menurut kondisi pasien) */
export const suitable = (f, age) => (age == null || ((f.ageMin == null || age >= f.ageMin) && (f.ageMax == null || age <= f.ageMax)));

export const ALLERGY_CAT = { obat: 'Obat', makanan: 'Makanan', lingkungan: 'Lingkungan', lainnya: 'Lainnya', nka: 'Tidak ada alergi' };
export const SEVERITY = { ringan: 'Ringan', sedang: 'Sedang', berat: 'Berat' };
