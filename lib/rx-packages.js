/* Rekomendasi paket resep & persiapan operasi (v0.98.0) — data murni (tanpa DB), diselesaikan ke formularium RS oleh lib/cws.js › rxPackages().
   STATUS: REKOMENDASI AWAL, bukan protokol RS. Isi, dosis, dan jumlah adalah ASUMSI yang wajib ditinjau dan disahkan
   Komite Farmasi dan Terapi (KFT), Komite Medik/KSM terkait, Komite/Tim PPI, PPRA (antibiogram RS), dan Instalasi Bedah Sentral
   sebelum dijadikan baku. Dokter selalu dapat mengubah isi paket sebelum mengirim; semua validasi resep (alergi, duplikasi,
   ATC/DDD, kondisi pasien) tetap berjalan dan telaah apoteker tetap wajib.

   Bentuk item obat: { phase: pra|intra|pasca, label, match: [kata kunci nama di formularium, berurutan], alt?: [pengganti bila match tidak ada],
                       qty, unit, signa, alt_qty?, alt_signa?, note }
   Bentuk item persiapan: { cat: instrumen|alkes|persiapan, name, qty?, unit?, note?, std? }  (std = butir standar yang dituju) */

export const RX_PKG_VERSION = '2026-12';
export const RX_PHASE = { pra: 'Pra-bedah', intra: 'Intra-bedah', pasca: 'Pascabedah' };

/* Acuan (judul singkat). Nomor bab/standar/elemen penilaian per butir perlu dicocokkan Komite Mutu dengan dokumen asli. */
export const RX_REFS = {
  PMK28: 'Permenkes 28/2021 tentang Pedoman Penggunaan Antibiotik (antibiotik profilaksis bedah, Lampiran)',
  PPRA: 'Permenkes 8/2015 tentang Program Pengendalian Resistensi Antimikroba di RS (antibiogram & kebijakan lokal)',
  PKPO: 'Permenkes 72/2016 Standar Pelayanan Kefarmasian di RS; SNARS Ed. 1.1 / STARKES (KMK HK.01.07/MENKES/1128/2022): PKPO',
  SKP4: 'SNARS Ed. 1.1 / STARKES: Sasaran Keselamatan Pasien — tepat lokasi, tepat prosedur, tepat pasien operasi; Permenkes 11/2017 Keselamatan Pasien',
  PAB: 'SNARS Ed. 1.1 / STARKES: Pelayanan Anestesi & Bedah — asesmen pra-anestesi/pra-bedah, persetujuan tindakan, rencana asuhan',
  PPI: 'Permenkes 27/2017 Pedoman PPI di Fasyankes; WHO Global Guidelines for the Prevention of Surgical Site Infection (2016, update 2018)',
  WHO: 'WHO Surgical Safety Checklist (2009): Sign In, Time Out, Sign Out',
  ASHP: 'ASHP/IDSA/SIS/SHEA Clinical Practice Guidelines for Antimicrobial Prophylaxis in Surgery (2013): waktu ≤ 60 menit sebelum insisi, sefazolin 2 g (3 g bila BB ≥ 120 kg), dosis ulang tiap 4 jam, hentikan ≤ 24 jam',
  ASA: 'ASA Practice Guidelines for Preoperative Fasting (2017)',
  ACOG: 'ACOG Practice Bulletin 199 (2018): antibiotik profilaksis pada persalinan; WHO: uterotonika setelah bayi lahir',
};

const BASE_ASSUMPTIONS = [
  'Dosis untuk dewasa. Anak: hitung per kgBB (sefazolin ± 30 mg/kgBB, maks 2 g); BB ≥ 120 kg: sefazolin 3 g.',
  'Sefazolin dipilih sebagai profilaksis lini pertama; bila tidak ada di formularium, pengganti (seftriakson) hanya mengikuti antibiogram & kebijakan PPRA RS.',
  'Jumlah alkes/BMHP adalah contoh kebutuhan satu operasi; sesuaikan dengan ukuran/teknik operator dan stok Instalasi Farmasi/CSSD.',
  'Butir persiapan ditautkan ke standar secara garis besar; nomor standar/elemen penilaian SNARS/STARKES dicocokkan Komite Mutu.',
  'Checklist Keselamatan Bedah WHO (Sign In/Time Out/Sign Out) dicatat di modul Jadwal Operasi; paket ini hanya mengingatkan.',
];

/* Persiapan pasien yang berlaku untuk hampir semua operasi elektif */
const P = (name, std, note) => ({ cat: 'persiapan', name, std, ...(note ? { note } : {}) });
const KONSEN = P('Persetujuan tindakan bedah & anestesi tertulis (informed consent)', 'PAB');
const MARK = P('Lokasi operasi ditandai operator; identitas, prosedur & sisi (kanan/kiri) dikonfirmasi', 'SKP 4');
const PUASA = P('Puasa: makanan padat ≥ 6–8 jam, cairan jernih ≥ 2 jam (ikuti instruksi anestesi)', 'PAB · ASA');
const PRAANESTESI = P('Asesmen pra-anestesi & pra-bedah selesai oleh DPJP', 'PAB');
const LAB = P('Darah lengkap, golongan darah, PT/aPTT, gula darah; EKG bila usia > 40 th atau ada penyakit jantung', 'PAB', 'Sesuaikan dengan kondisi pasien & kebijakan RS');
const DARAH = P('Darah tersedia/dipesan (crossmatch) bila perkiraan perdarahan > 500 mL', 'WHO');
const KULIT = P('Persiapan kulit: mandi/antiseptik; bila perlu cukur dengan clipper, bukan pisau cukur', 'PPI');
const IDENT = P('Gelang identitas terpasang, akses IV terpasang, alergi dikonfirmasi ulang', 'SKP 4');
const LEPAS = P('Perhiasan, gigi palsu, lensa kontak & cat kuku dilepas', 'PAB');
const OBATRUTIN = P('Obat rutin (antikoagulan, antidiabetik, antihipertensi) diatur sesuai instruksi dokter anestesi', 'PAB');
const WHOCL = P('Checklist Keselamatan Bedah WHO (Sign In · Time Out · Sign Out) dicatat di Jadwal Operasi', 'SKP 4 · WHO');

const I = (name, qty, unit, note) => ({ cat: 'instrumen', name, qty, unit, ...(note ? { note } : {}) });
const A = (name, qty, unit, note) => ({ cat: 'alkes', name, qty, unit, ...(note ? { note } : {}) });
const LINEN = I('Linen steril: gaun operasi & duk (set)', 1, 'set');
const ESU = I('Elektrokauter + plat netral, dicek berfungsi', 1, 'unit');
const SUCTION = I('Unit suction + selang, dicek berfungsi', 1, 'unit');
const GLOVE = A('Handscoen steril (ukuran sesuai tim)', 8, 'pasang');
const KASA = A('Kasa steril', 1, 'set');
const ANTISEPSIS = A('Antiseptik kulit: klorheksidin–alkohol atau povidon-iodin', 1, 'botol', 'WHO merekomendasikan klorheksidin–alkohol; sesuaikan alergi & kebijakan PPI');
const DRESSING = A('Plester & dressing luka', 1, 'set');

const CEFAZ = (extra = {}) => ({
  phase: 'pra', label: 'Sefazolin 1 g inj', match: ['cefazolin', 'sefazolin'], alt: ['ceftriaxone', 'seftriakson'],
  qty: 2, unit: 'vial', signa: '2 g IV dosis tunggal, 30 s.d. 60 menit sebelum insisi', alt_qty: 1, alt_signa: '1 g IV dosis tunggal, 30 s.d. 60 menit sebelum insisi',
  note: 'Ulang dosis sama bila operasi > 4 jam atau perdarahan > 1.500 mL; hentikan ≤ 24 jam pascabedah. BB ≥ 120 kg: 3 g.', ...extra,
});
const PARA_IV = { phase: 'pasca', label: 'Parasetamol infus 1 g/100 mL', match: ['paracetamol infus', 'parasetamol infus', 'paracetamol inj'], qty: 3, unit: 'botol', signa: '1 g IV tiap 8 jam', note: '24 jam pertama pascabedah, lanjut oral bila sudah bisa minum.' };
const KETOROLAK = { phase: 'pasca', label: 'Ketorolak 30 mg/mL inj', match: ['ketorolac', 'ketorolak'], qty: 3, unit: 'ampul', signa: '30 mg IV tiap 8 jam', note: 'Maksimal 48 jam. Hindari bila gangguan ginjal, risiko perdarahan, atau lansia (60 mg/hari).' };
const ONDAN = { phase: 'pasca', label: 'Ondansetron 4 mg/2 mL inj', match: ['ondansetron 4 mg/2', 'ondansetron inj', 'ondansetron'], qty: 3, unit: 'ampul', signa: '4 mg IV k/p bila mual/muntah maks 3 x 1', note: 'Pencegahan/terapi mual-muntah pascabedah (PONV).' };
const RL = { phase: 'pasca', label: 'Ringer laktat 500 mL', match: ['ringer laktat', 'ringer lactate'], qty: 2, unit: 'kolf', signa: '20 tpm IV rumatan sampai bisa minum', note: 'Sesuaikan kebutuhan cairan & instruksi anestesi.' };

export const RX_PACKAGES = [
  {
    id: 'op-umum', group: 'operasi', name: 'Paket bedah umum / digestif elektif', summary: 'Apendektomi, laparotomi, kolesistektomi terbuka (dewasa)',
    refs: ['PMK28', 'ASHP', 'PPRA', 'PKPO', 'PAB', 'SKP4', 'PPI', 'WHO', 'ASA'],
    assumptions: [...BASE_ASSUMPTIONS, 'Metronidazol ditambahkan untuk cakupan anaerob pada apendektomi/kolorektal/saluran empedu; apendisitis perforasi memakai terapi (bukan profilaksis) dan tidak termasuk paket ini.',
      'Ketorolak & parasetamol IV dipilih sebagai analgesia dasar; opioid sesuai instruksi dokter anestesi (tidak dimasukkan karena high alert/narkotika).'],
    items: [CEFAZ(), { phase: 'pra', label: 'Metronidazol infus 500 mg/100 mL', match: ['metronidazole', 'metronidazol'], qty: 1, unit: 'botol', signa: '500 mg IV dosis tunggal, bersama sefazolin sebelum insisi', note: 'Cakupan anaerob; tidak diulang sebagai profilaksis.' },
      PARA_IV, KETOROLAK, ONDAN, RL],
    prep: [I('Set instrumen laparotomi / bedah digestif (steril, CSSD)', 1, 'set'), LINEN, ESU, SUCTION, GLOVE, A('Mata pisau bedah No. 10/11/15 sesuai prosedur', 2, 'buah'),
      A('Benang jahit sesuai prosedur (mis. polyglactin 2/0–3/0, sutra 2/0)', null, 'sesuai kebutuhan'), KASA, ANTISEPSIS, A('Kateter Foley + urine bag', 1, 'set', 'Bila operasi > 2 jam atau ada indikasi'),
      A('Drain (bila direncanakan operator)', null, 'sesuai rencana'), DRESSING,
      KONSEN, MARK, PUASA, PRAANESTESI, LAB, DARAH, KULIT, IDENT, LEPAS, OBATRUTIN, WHOCL],
  },
  {
    id: 'op-sc', group: 'operasi', name: 'Paket sectio caesarea', summary: 'Seksio sesarea elektif/emergensi (dewasa)',
    refs: ['PMK28', 'ACOG', 'ASHP', 'PPRA', 'PKPO', 'PAB', 'SKP4', 'PPI', 'WHO', 'ASA'],
    assumptions: [...BASE_ASSUMPTIONS, 'Sefazolin diberikan sebelum insisi kulit (bukan setelah klem tali pusat). Azitromisin 500 mg IV tambahan untuk persalinan yang sudah berjalan/ketuban pecah ditetapkan SpOG & KFT (tidak dimasukkan otomatis).',
      'Oksitosin 10 IU setelah bayi lahir sebagai uterotonika dasar; obat perdarahan pascasalin lain (misoprostol, asam traneksamat, metilergometrin) mengikuti protokol obstetri RS dan tidak dimasukkan.'],
    items: [CEFAZ(), { phase: 'intra', label: 'Oksitosin 10 IU/mL inj', match: ['oksitosin', 'oxytocin'], qty: 2, unit: 'ampul', signa: '10 IU IV drip dalam RL 500 mL setelah bayi lahir, dosis tunggal', note: 'Uterotonika; dosis lanjutan sesuai protokol perdarahan pascasalin RS.' },
      PARA_IV, { ...KETOROLAK, note: 'Maksimal 48 jam. Hindari bila perdarahan banyak atau gangguan ginjal; pertimbangkan pada ibu menyusui sesuai SpOG.' }, ONDAN, RL],
    prep: [I('Set instrumen sectio caesarea (steril, CSSD)', 1, 'set'), LINEN, ESU, SUCTION, I('Set resusitasi neonatus & penghangat bayi siap', 1, 'set', 'Informasikan tim neonatologi/perinatologi'),
      GLOVE, A('Mata pisau bedah No. 10 & 20', 2, 'buah'), A('Benang (polyglactin 1 & 2/0; kulit sesuai operator)', null, 'sesuai kebutuhan'), A('Kasa steril / laparotomy sponge', 1, 'set', 'Hitung sebelum & sesudah operasi (Sign Out)'),
      ANTISEPSIS, A('Kateter Foley + urine bag', 1, 'set'), DRESSING,
      KONSEN, P('Penandaan lokasi tidak berlaku (garis tengah); identitas & prosedur dikonfirmasi', 'SKP 4'), PUASA, PRAANESTESI,
      P('DJJ/CTG & indikasi seksio dicatat; Hb/Hct, golongan darah, HBsAg', 'PAB'), DARAH, KULIT, P('Akses IV 2 jalur bila risiko perdarahan (plasenta previa, riwayat SC ≥ 2, anemia)', 'WHO'), IDENT, LEPAS, WHOCL],
  },
  {
    id: 'op-hernia', group: 'operasi', name: 'Paket hernia (herniorafi / hernioplasti mesh)', summary: 'Hernia inguinal/umbilikal, elektif (dewasa)',
    refs: ['PMK28', 'ASHP', 'PPRA', 'PKPO', 'PAB', 'SKP4', 'PPI', 'WHO', 'ASA'],
    assumptions: [...BASE_ASSUMPTIONS, 'Profilaksis sefazolin mengikuti ASHP untuk herniorafi/hernioplasti; sebagian pedoman membatasinya pada pemasangan mesh/pasien risiko tinggi. Hapus baris ini bila KFT/KSM Bedah memutuskan tanpa profilaksis.',
      'Mesh adalah implan: konfirmasi ukuran dan catat nomor lot pada rekam operasi.'],
    items: [CEFAZ({ note: 'Bila dipasang mesh/implan atau risiko tinggi (opsional, ditetapkan KFT/KSM Bedah). Ulang bila operasi > 4 jam. BB ≥ 120 kg: 3 g.' }),
      { phase: 'pasca', label: 'Parasetamol 500 mg tab', match: ['paracetamol 500', 'parasetamol 500'], qty: 15, unit: 'tab', signa: '3 x 1 tab bila nyeri', note: 'Analgesia dasar pascabedah; lanjutkan sesuai nyeri.' }, ONDAN],
    prep: [I('Set instrumen hernia / bedah minor-mayor (steril)', 1, 'set'), LINEN, ESU, GLOVE, A('Mata pisau bedah No. 15', 2, 'buah'),
      A('Mesh polipropilen (ukuran sesuai operator)', 1, 'lembar', 'Implan: konfirmasi ukuran, steril, catat nomor lot'), A('Benang polipropilen 2/0 & polyglactin 3/0', null, 'sesuai kebutuhan'), KASA, ANTISEPSIS, DRESSING,
      KONSEN, MARK, PUASA, PRAANESTESI, LAB, KULIT, IDENT, LEPAS, OBATRUTIN, WHOCL],
  },
  {
    id: 'op-ortho', group: 'operasi', name: 'Paket ortopedi (ORIF / fraktur)', summary: 'Fiksasi internal fraktur tertutup, elektif (dewasa)',
    refs: ['PMK28', 'ASHP', 'PPRA', 'PKPO', 'PAB', 'SKP4', 'PPI', 'WHO', 'ASA'],
    assumptions: [...BASE_ASSUMPTIONS, 'Bila torniket dipakai, antibiotik harus tuntas diberikan sebelum torniket dikembangkan. Vankomisin 15 mg/kgBB (mulai 120 menit sebelum insisi) hanya untuk alergi beta-laktam/risiko MRSA berdasarkan kebijakan PPRA.',
      'Enoksaparin untuk profilaksis tromboemboli mengikuti penilaian risiko (mis. Caprini) dan fungsi ginjal; waktu mulai ditetapkan DPJP & anestesi (terutama anestesi regional).',
      'Implan (plat, sekrup, pen) ditetapkan pada perencanaan pra-bedah; ukuran dan nomor lot dicatat saat operasi.'],
    items: [CEFAZ({ signa: '2 g IV dosis tunggal, 30 s.d. 60 menit sebelum insisi dan sebelum torniket dikembangkan', alt_signa: '1 g IV dosis tunggal, 30 s.d. 60 menit sebelum insisi dan sebelum torniket dikembangkan' }),
      { phase: 'pasca', label: 'Enoksaparin 40 mg/0,4 mL', match: ['enoxaparin', 'enoksaparin'], qty: 7, unit: 'pen', signa: '40 mg SC 1 x 1 mulai 12 jam pascabedah', note: 'Sesuai risiko tromboemboli & fungsi ginjal; lama sesuai DPJP.' },
      PARA_IV, KETOROLAK, ONDAN, RL],
    prep: [I('Set ORIF / ortopedi (steril, CSSD)', 1, 'set'), I('Bor/power tool + baterai steril', 1, 'set'), I('C-arm + radiografer dijadwalkan', 1, 'unit', 'Perlindungan radiasi sesuai prosedur'), I('Torniket + manset steril', 1, 'set', 'Bila ekstremitas'), LINEN, ESU, SUCTION,
      GLOVE, A('Mata pisau bedah No. 10/15/20', 2, 'buah'), A('Implan ortopedi (plat/sekrup/pen) sesuai rencana pra-bedah', null, 'sesuai rencana', 'Implan: konfirmasi ukuran, steril, catat nomor lot'),
      A('Benang jahit sesuai prosedur', null, 'sesuai kebutuhan'), KASA, ANTISEPSIS, A('Drain (bila direncanakan)', null, 'sesuai rencana'), A('Gips/bidai & perban elastis pascabedah', 1, 'set'), DRESSING,
      KONSEN, MARK, P('Foto rontgen/CT pra-bedah tersedia di kamar operasi; sisi kanan/kiri sesuai foto', 'SKP 4'), PUASA, PRAANESTESI, LAB, DARAH, KULIT, P('Status neurovaskular distal dicatat sebelum operasi', 'PAB'), IDENT, LEPAS, OBATRUTIN, WHOCL],
  },
  {
    id: 'op-minor', group: 'operasi', name: 'Paket bedah minor (anestesi lokal)', summary: 'Eksisi/insisi kecil, debridemen, rawat jalan (dewasa)',
    refs: ['PMK28', 'PKPO', 'PAB', 'SKP4', 'PPI', 'WHO'],
    assumptions: [...BASE_ASSUMPTIONS, 'Antibiotik profilaksis TIDAK rutin untuk bedah minor bersih tanpa implan (ASHP/PMK 28/2021); tidak dimasukkan. Tambahkan hanya atas indikasi.',
      'Dosis maksimum lidokain tanpa epinefrin 4,5 mg/kgBB (7 mg/kgBB dengan epinefrin); hitung per BB sebelum infiltrasi.'],
    items: [{ phase: 'intra', label: 'Lidokain 2% inj', match: ['lidocaine', 'lidokain'], qty: 2, unit: 'ampul', signa: 'infiltrasi lokal sebelum insisi, dosis tunggal', note: 'Maksimum 4,5 mg/kgBB tanpa epinefrin; konfirmasi alergi anestesi lokal.' },
      { phase: 'pasca', label: 'Parasetamol 500 mg tab', match: ['paracetamol 500', 'parasetamol 500'], qty: 10, unit: 'tab', signa: '3 x 1 tab bila nyeri', note: '' }],
    prep: [I('Set bedah minor (steril)', 1, 'set'), I('Duk bolong steril', 2, 'buah'), GLOVE, A('Mata pisau bedah No. 15', 1, 'buah'), A('Benang jahit sesuai luka', null, 'sesuai kebutuhan'), KASA, ANTISEPSIS, DRESSING,
      A('Pot spesimen berlabel + formulir PA (bila jaringan dikirim)', 1, 'set'),
      KONSEN, MARK, P('Alergi anestesi lokal & riwayat perdarahan dikonfirmasi', 'PAB'), IDENT, WHOCL],
  },
];

/* Saran paket dari nama tindakan pada permintaan operasi (v0.104.0). Pencocokan kata kunci sederhana — ASUMSI KERJA: hanya urutan saran,
   dokter tetap memilih sendiri paketnya; disahkan bersama isi paket oleh Komite Farmasi & Terapi (KFT) dan KSM bedah. */
const SUGGEST = [
  ['op-sc', /sectio|seksio|caesar|\bsc\b|sesar/i],
  ['op-hernia', /hernia|herniorafi|herniotomi|hernioplasti/i],
  ['op-ortho', /fraktur|orif|ortop|artroplasti|arthroplasty|artroskop|osteotomi|plate|screw|\bpen\b|tulang|sendi/i],
  ['op-minor', /kista|lipoma|ekstirpasi|eksisi|excision|insisi|debridemen|abses|sirkumsisi|biopsi|jahit|\bfna\b/i],
  ['op-umum', /laparotomi|apendek|appendic|kolesistek|cholecyst|mastektomi|tiroid|hemoroid|laparoskop|kolostomi|splenektomi|gaster|usus|bedah/i],
];
export const suggestPackages = text => SUGGEST.filter(([, re]) => re.test(String(text || ''))).map(([id]) => id);
