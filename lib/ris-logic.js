/* RIS Radiologi (v0.93.0) — logika murni (tanpa DB), dipakai server, klien, dan uji otomatis.
   Rujukan: IHE Radiology Scheduled Workflow (SWF.b) — order → jadwal → pasien hadir → pemeriksaan (MPPS) → citra → ekspertise;
   DICOM PS3.4 Modality Worklist; ACR Manual on MR Safety (skrining implan & gadolinium); ACR Manual on Contrast Media (iodin & eGFR);
   BAPETEN (justifikasi & proteksi radiasi pada pasien hamil). Ambang & teks di bawah = DEFAULT konservatif yang wajib ditinjau
   dan disahkan Instalasi Radiologi / Komite Medik sebelum dipakai klinis. */
import { egfrCkdEpi2021 } from './rx-safety.js';

export const WIB_MS = 7 * 3600e3;
export const MOD_TYPES = {
  MR: { label: 'MRI', long: 'Magnetic Resonance Imaging', ionizing: false },
  CT: { label: 'CT Scan', long: 'Computed Tomography', ionizing: true },
  US: { label: 'USG', long: 'Ultrasonografi', ionizing: false },
  DX: { label: 'X-Ray', long: 'Radiografi digital (foto polos)', ionizing: true },
  MG: { label: 'Mamografi', long: 'Mamografi', ionizing: true },
  RF: { label: 'Fluoroskopi', long: 'Fluoroskopi / radiografi kontras (IVP, barium)', ionizing: true },
  PX: { label: 'Panoramik', long: 'Panoramik gigi', ionizing: true },
  XA: { label: 'Angiografi', long: 'Angiografi / intervensi', ionizing: true },
};
export const MOD_KEYS = Object.keys(MOD_TYPES);
export const DAYS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'];
export const DAYS_SHORT = ['Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab', 'Min'];
export const APPT_ACTIVE = ['booked', 'arrived', 'in_progress'];
export const APPT_STATUS = { booked: 'Terjadwal', arrived: 'Hadir', in_progress: 'Diperiksa', completed: 'Selesai', noshow: 'Tidak hadir', cancelled: 'Batal', discontinued: 'Dihentikan' };
/* Pemetaan ke FHIR Appointment.status (HL7) dan DICOM Scheduled Procedure Step Status — untuk bridging/MWL */
export const FHIR_APPT = { booked: 'booked', arrived: 'arrived', in_progress: 'checked-in', completed: 'fulfilled', noshow: 'noshow', cancelled: 'cancelled', discontinued: 'cancelled' };
export const SPS_STATUS = { booked: 'SCHEDULED', arrived: 'ARRIVED', in_progress: 'STARTED', completed: 'COMPLETED', noshow: 'DISCONTINUED', cancelled: 'DISCONTINUED', discontinued: 'DISCONTINUED' };
export const PRIORITY = { routine: 'Rutin', urgent: 'Urgent', stat: 'CITO' };
export const DICOM_PRIORITY = { routine: 'ROUTINE', urgent: 'HIGH', stat: 'STAT' };

/* ---------- Waktu (semua jadwal dihitung dalam WIB, UTC+7 tanpa DST) ---------- */
export const wibDate = d => new Date(new Date(d).getTime() + WIB_MS).toISOString().slice(0, 10);
export const wibMinutes = d => { const w = new Date(new Date(d).getTime() + WIB_MS); return w.getUTCHours() * 60 + w.getUTCMinutes(); };
export const dowOf = dateStr => ((new Date(`${dateStr}T00:00:00Z`).getUTCDay() + 6) % 7) + 1; // 1 = Senin … 7 = Minggu
export const atWib = (dateStr, min) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + min * 60000 - WIB_MS);
export const addDays = (dateStr, n) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
export const hm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
export const parseHm = s => { const m = /^(?:([01]?\d|2[0-3]):([0-5]\d)|24:00)$/.exec(String(s ?? '').trim()); return m ? (m[1] == null ? 1440 : Number(m[1]) * 60 + Number(m[2])) : null; };
const overlap = (a1, a2, b1, b2) => new Date(a1) < new Date(b2) && new Date(b1) < new Date(a2);
export const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/* Jam operasional: { "1": [["07:00","12:00"],["13:00","15:00"]], … } (1 = Senin). Mengembalikan versi bersih atau melempar Error berpesan. */
export function cleanHours(h) {
  const out = {};
  for (const [k, list] of Object.entries(h && typeof h === 'object' ? h : {})) {
    const d = Number(k); if (!(d >= 1 && d <= 7)) continue;
    const wins = (Array.isArray(list) ? list : []).map(w => [parseHm(w?.[0]), parseHm(w?.[1])]).filter(w => w[0] != null || w[1] != null);
    for (const w of wins) if (w[0] == null || w[1] == null || w[1] <= w[0]) throw new Error(`Jam operasional ${DAYS[d - 1]} tidak valid: jam selesai harus setelah jam mulai (format HH:MM).`);
    wins.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < wins.length; i++) if (wins[i][0] < wins[i - 1][1]) throw new Error(`Jam operasional ${DAYS[d - 1]} saling tumpang tindih.`);
    if (wins.length) out[d] = wins.map(w => [hm(w[0]), w[1] === 1440 ? '24:00' : hm(w[1])]);
  }
  return out;
}
export const windowsOf = (m, dateStr) => ((m.hours || {})[dowOf(dateStr)] || []).map(w => [parseHm(w[0]), parseHm(w[1])]).filter(w => w[0] != null && w[1] != null && w[1] > w[0]);

/* Apakah [start, end] berada penuh dalam satu jendela jam operasional (WIB, hari yang sama dengan start)? */
export function inHours(m, start, end) {
  const d = wibDate(start); const s = wibMinutes(start); const len = Math.round((new Date(end) - new Date(start)) / 60000);
  return windowsOf(m, d).some(([a, b]) => s >= a && s + len <= b);
}

/* Slot kosong untuk satu modalitas pada satu tanggal.
   booked: [{ start, end }] jadwal aktif modalitas itu; closures: [{ start, end }] penutupan (perawatan/QA/libur).
   Slot memblokir [mulai, selesai + jeda] (jeda = bersih-bersih/ganti koil). Kapasitas > 1 = beberapa meja/ruang paralel.
   stat: pemeriksaan CITO — boleh di luar jam bila modalitas stat_24h, dan boleh overbook (tetap ditandai). */
export function freeSlots({ modality: m, dateStr, durationMin, booked = [], closures = [], now = new Date(), stat = false }) {
  const step = Math.max(5, Number(m.slot_minutes) || 30), buf = Number(m.buffer_minutes) || 0, cap = Number(m.capacity) || 1;
  const dur = Math.max(5, Number(durationMin) || step);
  const wins = stat && m.stat_24h ? [[0, 1440]] : windowsOf(m, dateStr);
  const out = [];
  for (const [a, b] of wins) for (let t = a; t + dur <= b; t += step) {
    const s = atWib(dateStr, t), e = new Date(s.getTime() + dur * 60000), eb = new Date(e.getTime() + buf * 60000);
    if (s < new Date(now)) continue;
    if (closures.some(c => overlap(s, e, c.start, c.end))) continue;
    const used = booked.filter(x => overlap(s, eb, x.start, new Date(new Date(x.end).getTime() + buf * 60000))).length;
    out.push({ start: s.toISOString(), end: e.toISOString(), free: Math.max(0, cap - used), full: used >= cap });
  }
  return out;
}

/* ---------- Katalog pemeriksaan → jenis modalitas, durasi, kontras, persiapan (default; dapat ditimpa di Master) ---------- */
const PREP_DEFAULT = {
  MR: 'Datang 30 menit sebelum jadwal. Lepaskan semua logam: perhiasan, jam, ikat pinggang, kartu magnetik/ATM, alat bantu dengar, gigi palsu lepasan, kacamata, hairpin. Bawa kartu implan/laporan operasi bila memiliki implan. Pemeriksaan ±30–60 menit dan pasien harus berbaring diam; ruangan berisik (diberi pelindung telinga).',
  CT: 'Datang 30 menit sebelum jadwal. Lepaskan logam di area pemeriksaan. Bawa hasil kreatinin/ureum terbaru bila akan memakai kontras. Beri tahu petugas bila hamil, alergi kontras/obat, asma, atau memakai metformin.',
  US: 'Datang 15 menit sebelum jadwal.',
  DX: 'Lepaskan logam, perhiasan, dan pakaian bermotif/berbahan logam di area pemeriksaan. Beri tahu petugas bila sedang hamil atau kemungkinan hamil.',
  MG: 'Jangan memakai deodoran, bedak, atau krim di area dada dan ketiak. Sebaiknya dilakukan 1 minggu setelah haid selesai. Beri tahu petugas bila hamil atau menyusui, memakai implan payudara, atau membawa hasil mamografi sebelumnya.',
  RF: 'Ikuti instruksi puasa dan persiapan usus dari Instalasi Radiologi. Beri tahu petugas bila hamil, alergi kontras, atau penyakit ginjal.',
  PX: 'Lepaskan perhiasan di kepala dan leher, kacamata, serta gigi palsu lepasan.',
  XA: 'Puasa sesuai instruksi dokter, pasien memerlukan persetujuan tindakan (informed consent) dan pendamping. Bawa hasil laboratorium (kreatinin, koagulasi) terbaru.',
};
const DUR_DEFAULT = { MR: 45, CT: 20, US: 20, DX: 10, MG: 20, RF: 45, PX: 10, XA: 90 };
export function inferProcedure(svc = {}) {
  const n = `${svc.name || ''} ${svc.group_name || ''}`.toLowerCase();
  let t = 'DX';
  if (/\bmri\b|magnetic|\bmra\b|mrcp/.test(n)) t = 'MR';
  else if (/\bct\b|ct[- ]scan|ctscan|\bcta\b/.test(n)) t = 'CT';
  else if (/usg|ultraso|doppler|ekokardio/.test(n) && !/ekg/.test(n)) t = 'US';
  else if (/mammo|mamo/.test(n)) t = 'MG';
  else if (/panoram|\bpano\b/.test(n)) t = 'PX';
  else if (/ivp|barium|\bbno\b|fluoro|\bbof\b.*kontras|rontgen dengan kontras|oesofagus|colon in loop|\bcil\b|\bhsg\b|mcu|uretrografi|fistulografi/.test(n)) t = 'RF';
  else if (/angiograf|\bdsa\b|kateterisasi|intervensi/.test(n)) t = 'XA';
  const noContrast = /tanpa kontras|non[- ]?kontras|polos/.test(n);
  const withContrast = !noContrast && /dengan kontras|kontras|\bwith contrast\b/.test(n);
  let contrast = 'none';
  if (t === 'RF' || t === 'XA') contrast = 'required';
  else if (['MR', 'CT'].includes(t)) contrast = noContrast ? 'none' : withContrast ? 'required' : 'optional';
  const abdPelvic = /abdomen|abdominal|pelvis|hepar|hati|ginjal|vesica|kandung kemih|prostat|uterus|mrcp|bno|ivp|bof/.test(n);
  let fasting = 0, bladder = false;
  if (t === 'US' && /abdomen|hepar|hati|empedu|pankreas|upper|lien/.test(n)) fasting = 6;
  if (t === 'US' && /pelvis|ginekolog|obstetri|vesica|kandung kemih|prostat|uterus|kebidanan/.test(n) && !/obstetri.*(2|3)|trimester/.test(n)) bladder = true;
  if (t === 'MR' && abdPelvic) fasting = 6;
  if (t === 'CT' && contrast !== 'none') fasting = 4;
  if (t === 'RF') fasting = /ivp|bno|barium|colon|cil/.test(n) ? 8 : 6;
  if (t === 'XA') fasting = 6;
  let dur = DUR_DEFAULT[t];
  if (t === 'MR' && /whole spine|seluruh|abdomen|mrcp|cardiac|jantung/.test(n)) dur = 60;
  if (t === 'MR' && /lumbosakral|lumbal|servikal|vertebra|lutut|bahu|sendi/.test(n)) dur = 40;
  if (t === 'CT' && contrast !== 'none') dur = 30;
  if (t === 'DX' && /3 posisi|bof|skeletal|survey|babygram/.test(n)) dur = 15;
  return { mod_type: t, duration_min: dur, contrast, fasting_hours: fasting, full_bladder: bladder, sedation_possible: t === 'MR', prep: PREP_DEFAULT[t] };
}
export const mergeProcedure = (svc, o) => ({ ...inferProcedure(svc), ...(o || {}), customized: !!o });

/* UID DICOM turunan UUID (PS3.5 B.2: 2.25.<UUID sebagai bilangan bulat>) — dipakai sebagai Study Instance UID di Modality Worklist
   agar studi yang dikirim modalitas dapat dipasangkan persis dengan jadwal/order. */
export function uuidToOid(uuid) {
  const hex = String(uuid || '').replace(/-/g, '');
  if (!/^[0-9a-f]{32}$/i.test(hex)) return null;
  return `2.25.${BigInt(`0x${hex}`).toString(10)}`;
}

/* ---------- Skrining keselamatan pra-pemeriksaan ---------- */
/* Jenis pertanyaan: imp = ada/tidak + status dokumentasi ('no' | 'ok' dokumen MR-Conditional/aman tersedia | 'unknown'),
   yn = ya/tidak, sev = tidak | ringan | berat (reaksi alergi). unknown/yes → block | caution | info */
const IMP = (id, label, hint, unk = 'block') => ({ id, type: 'imp', label, hint, unk });
const YN = (id, label, hint, yes = 'caution') => ({ id, type: 'yn', label, hint, yes });
const MR_Q = [
  { group: 'Implan & alat elektronik', items: [
    IMP('pacemaker', 'Alat pacu jantung / ICD / CRT / kawat pacu', 'Wajib kartu implan & persetujuan radiolog. Tipe tidak diketahui = tidak boleh masuk ruang MRI.'),
    IMP('neurostim', 'Neurostimulator (DBS, stimulator saraf/spinal, vagus) atau pompa tertanam', 'Hanya bila sistem MR-Conditional dan syarat pabrikan terpenuhi.'),
    IMP('cochlear', 'Implan koklea / implan telinga tengah', 'Banyak model memiliki magnet internal; periksa dokumen pabrikan.'),
    IMP('clip', 'Klip aneurisma serebral / coil / stent intrakranial', 'Klip tipe lama bersifat feromagnetik. Perlu laporan operasi atau kartu implan.'),
    IMP('pump', 'Pompa insulin / infus yang terpasang di badan, atau pompa intratekal', 'Lepaskan pompa eksternal sebelum masuk; pompa tertanam perlu pemeriksaan pabrikan.'),
    IMP('eye_metal', 'Pernah cedera mata oleh serpihan logam, atau pekerjaan las/bubut logam', 'Serpihan logam di orbita dapat bergerak dan melukai mata. Bila ragu, lakukan foto/CT orbita terlebih dahulu.'),
    IMP('foreign_body', 'Pecahan peluru / proyektil / benda logam asing di tubuh', 'Tentukan lokasi dan jenis logam; dekat struktur vital = tidak boleh.'),
    IMP('life_support', 'Terpasang ventilator, monitor, pompa infus, atau tabung oksigen logam', 'Hanya peralatan MR-Conditional yang boleh masuk ruang MRI; pendamping terlatih diperlukan.'),
    IMP('valve_stent', 'Katup jantung buatan, stent, filter vena kava, atau coil vaskular', 'Umumnya MR-Conditional; cocokkan syarat pabrikan.', 'caution'),
    IMP('shunt', 'Shunt ventrikel (VP shunt), terutama tipe programmable', 'Tipe programmable perlu dicek ulang setelah MRI.', 'caution'),
    IMP('ortho', 'Implan ortopedi: pelat, sekrup, sendi buatan, fiksasi tulang belakang', 'Umumnya aman; artefak dapat mengganggu gambar.', 'caution'),
    IMP('other_implant', 'Implan/klip logam lain, IUD, atau alat tertanam lain', 'Sebutkan di catatan.', 'caution'),
  ] },
  { group: 'Kondisi pasien', items: [
    YN('tattoo', 'Tato besar, make-up permanen, atau tato lama (pigmen logam)', 'Risiko panas/luka bakar ringan; tempel kompres dingin bila perlu.'),
    YN('claustro', 'Takut ruang sempit (klaustrofobia)', 'Pertimbangkan edukasi, kacamata cermin, atau sedasi terjadwal bersama tim anestesi.'),
    YN('cooperate', 'Tidak dapat berbaring diam 30–45 menit (nyeri berat, gelisah, anak kecil)', 'Pertimbangkan analgesik/sedasi/anestesi; jadwalkan dengan tim anestesi.'),
  ] },
];
const CONTRAST_Q = [
  { group: 'Kontras', items: [
    YN('renal_risk', 'Penyakit ginjal, dialisis/transplantasi ginjal, diabetes, hipertensi, atau usia ≥ 60 tahun', 'Bila ya, fungsi ginjal (eGFR) wajib diketahui sebelum kontras.', 'info'),
    { id: 'contrast_allergy', type: 'sev', label: 'Pernah reaksi alergi terhadap kontras', hint: 'Reaksi berat (syok/edema laring) = hindari kontras kecuali radiolog memutuskan lain.' },
  ] },
];
const CT_Q = [{ group: 'Kontras & persiapan CT', items: [
  YN('metformin', 'Minum metformin', 'Tahan metformin 48 jam setelah kontras bila eGFR < 45 atau ada gagal ginjal akut; cek ulang ginjal.', 'info'),
  YN('thyroid', 'Hipertiroid belum terkontrol', 'Kontras iodin dapat memicu krisis tiroid; konsultasikan dengan radiolog/DPJP.'),
  YN('iv_access_missing', 'Akses IV 18–20 G BELUM terpasang', 'Akses vena yang baik diperlukan untuk injektor kontras.', 'caution'),
] }];
const PREG_Q = { group: 'Kehamilan', items: [{ id: 'pregnant', type: 'preg', label: 'Status kehamilan (perempuan usia 10–55 tahun)', hint: 'Tanyakan HPHT. Radiasi pengion hanya bila manfaat melebihi risiko (prinsip justifikasi & ALARA).' }] };

/* Jenis kelamin tidak diketahui/lainnya TIDAK berarti aman: status kehamilan tetap ditanyakan (hanya laki-laki tercatat yang dikecualikan). */
export const needsPregnancy = ({ sex, age }) => sex !== 'male' && (age == null || (age >= 10 && age <= 55));
export const screeningRequired = (modType, { sex, age } = {}) => ['MR', 'CT', 'RF', 'XA'].includes(modType) || (['DX', 'MG', 'PX'].includes(modType) && needsPregnancy({ sex, age }));

/* Daftar pertanyaan skrining untuk jenis modalitas & konteks pasien. */
export function questionsFor(modType, { contrast = false, sex = null, age = null } = {}) {
  const groups = [];
  if (modType === 'MR') groups.push(...MR_Q);
  if (contrast && ['MR', 'CT', 'RF', 'XA'].includes(modType)) groups.push(...CONTRAST_Q);
  if (contrast && modType === 'CT') groups.push(...CT_Q);
  if (needsPregnancy({ sex, age }) && modType !== 'US') groups.push(PREG_Q);
  return groups;
}
export const allQuestions = (modType, ctx) => questionsFor(modType, ctx).flatMap(g => g.items);
/* Nilai jawaban yang sah per jenis pertanyaan. Nilai di luar daftar TIDAK dianggap terjawab (tidak boleh membuat skrining "aman"). */
export const ANSWER_VALUES = { imp: ['no', 'ok', 'unknown'], yn: ['no', 'yes'], sev: ['no', 'mild', 'severe'], preg: ['no', 'unsure', 'yes'] };
export const validAnswer = (q, a) => (ANSWER_VALUES[q.type] || []).includes(a);

const unsureText = t => (t === 'MR' ? 'Kemungkinan hamil: lakukan tes kehamilan/konfirmasi HPHT sebelum MRI (terutama bila kontras).' : 'Kemungkinan hamil: lakukan tes kehamilan/konfirmasi HPHT sebelum pemeriksaan radiasi; radiolog memutuskan.');

/* Evaluasi skrining → { result: incomplete | clear | caution | blocked, flags: [{ level, code, text }], missing: [id], egfr, egfr_src }
   Prinsip "tidak ada data ≠ aman": pertanyaan wajib yang belum dijawab = incomplete (pemeriksaan tidak boleh dimulai). */
export function evaluateScreening({ mod_type: modType, answers = {}, contrast = false, sex = null, age = null, egfr = null, creatinine = null, weight_kg = null, weight_limit_kg = null, field_tesla = null, prep = {} }) {
  const flags = []; const missing = [];
  const F = (level, code, text) => flags.push({ level, code, text });
  const qs = allQuestions(modType, { contrast, sex, age });
  for (const q of qs) {
    const a = answers[q.id];
    if (a == null || a === '' || !validAnswer(q, a)) { missing.push(q.id); continue; }
    if (q.type === 'imp') {
      if (a === 'unknown') F(q.unk, q.id, `${q.label}: ada, tetapi tipe/kondisi MR belum diketahui. ${q.unk === 'block' ? 'JANGAN masuk ruang MRI sebelum radiolog/fisikawan medis memverifikasi dokumen pabrikan.' : 'Verifikasi dokumen pabrikan sebelum pemeriksaan.'}`);
      else if (a === 'ok') F('caution', q.id, `${q.label}: tersedia dokumen MR-Conditional/aman — cocokkan syarat pabrikan (kekuatan medan${field_tesla ? ` unit ini ${field_tesla} T` : ''}, SAR, gradien spasial) dan catat modelnya.`);
    } else if (q.type === 'yn') {
      if (a === 'yes') F(q.yes, q.id, `${q.label}. ${q.hint}`);
    } else if (q.type === 'sev') {
      if (a === 'severe') F('block', q.id, 'Riwayat reaksi berat terhadap kontras — hindari kontras kecuali radiolog memutuskan lain (premedikasi & kesiapan resusitasi).');
      else if (a === 'mild') F('caution', q.id, 'Riwayat reaksi ringan terhadap kontras — radiolog menentukan premedikasi/agen alternatif; siapkan obat & alat emergensi.');
    } else if (q.type === 'preg') {
      if (a === 'yes') F(modType === 'MR' ? (contrast ? 'block' : 'caution') : 'caution', 'pregnant', modType === 'MR'
        ? (contrast ? 'Hamil: gadolinium menembus plasenta — hindari kecuali esensial dan diputuskan radiolog bersama DPJP.' : 'Hamil: MRI tanpa kontras dapat dilakukan bila manfaat melebihi risiko; konfirmasi radiolog dan catat persetujuan.')
        : 'Hamil: radiasi pengion pada janin. Pastikan indikasi kuat, tidak ada alternatif (USG/MRI), dosis serendah mungkin, dan radiolog menyetujui. Tunda bila elektif.');
      else if (a === 'unsure') F('caution', 'pregnant', unsureText(modType));
    }
  }
  // fungsi ginjal untuk kontras
  let ge = Number.isFinite(Number(egfr)) && egfr !== '' && egfr != null ? Number(egfr) : null; let src = ge != null ? 'eGFR dimasukkan petugas' : null;
  if (ge == null && Number(creatinine) > 0) { ge = egfrCkdEpi2021(Number(creatinine), age, sex); if (ge != null) src = `kreatinin ${String(creatinine).replace('.', ',')} mg/dL (CKD-EPI 2021)`; }
  const needRenal = contrast && ['MR', 'CT', 'RF', 'XA'].includes(modType) && answers.renal_risk === 'yes';
  if (needRenal) {
    if (ge == null) { F('block', 'egfr_missing', 'Ada faktor risiko ginjal tetapi eGFR belum diketahui — isi kreatinin/eGFR terbaru sebelum kontras.'); missing.push('egfr'); }
    else if (ge < 30) F('block', 'egfr_low', modType === 'MR' ? `eGFR ${ge} (< 30): risiko nephrogenic systemic fibrosis — gunakan hanya agen gadolinium grup II bila esensial, keputusan radiolog.` : `eGFR ${ge} (< 30): risiko nefropati akibat kontras — kontras iodin hanya bila esensial (hidrasi, keputusan radiolog).`);
    else if (ge < 45) F('caution', 'egfr_mid', `eGFR ${ge} (30–44): ${modType === 'MR' ? 'pakai agen gadolinium grup II.' : 'hidrasi sebelum/sesudah kontras dan hindari obat nefrotoksik.'}`);
  } else if (contrast && ge != null && ge < 30) F('caution', 'egfr_low', `eGFR ${ge} (< 30) tercatat. Tinjau kembali kebutuhan kontras.`);
  if (modType === 'CT' && contrast && answers.metformin === 'yes' && (ge == null || ge < 45)) F('caution', 'metformin_hold', 'Pasien minum metformin dengan eGFR < 45/tidak diketahui — tahan metformin 48 jam setelah kontras dan cek ulang fungsi ginjal.');
  const w = Number(weight_kg);
  if (modType === 'MR' || modType === 'CT') {
    if (!(w > 0)) missing.push('weight_kg');
    else if (Number(weight_limit_kg) > 0 && w > Number(weight_limit_kg)) F('block', 'weight_limit', `Berat badan ${w} kg melebihi batas meja unit ini (${weight_limit_kg} kg).`);
  }
  if (prep.fasting_hours > 0 && prep.fasted !== true) F('caution', 'fasting', `Persiapan puasa ${prep.fasting_hours} jam belum dikonfirmasi.`);
  if (prep.full_bladder && prep.bladder_ok !== true) F('caution', 'bladder', 'Kandung kemih penuh belum dikonfirmasi (minum ±1 L, tahan BAK).');
  const level = flags.some(f => f.level === 'block') ? 'blocked' : missing.length ? 'incomplete' : flags.some(f => f.level === 'caution') ? 'caution' : 'clear';
  flags.sort((a, b) => ({ block: 0, caution: 1, info: 2 })[a.level] - ({ block: 0, caution: 1, info: 2 })[b.level]);
  return { result: level, flags, missing: [...new Set(missing)], egfr: ge, egfr_src: src };
}
