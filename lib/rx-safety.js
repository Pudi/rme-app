/* Keselamatan peresepan berbasis kondisi pasien (v0.82.0) — murni (tanpa DB), dipakai checkPrescription dan uji otomatis.
   Melengkapi alert ATC/DDD dengan: kehamilan, fungsi ginjal (eGFR), dosis anak per kgBB, pasien lansia, dan obat high alert.
   Tabel di bawah adalah DEFAULT keselamatan yang konservatif; wajib ditinjau & disahkan Komite Farmasi dan Terapi.
   items: [{ idx, name, atc, daily, daily_uom, high_alert, sig }] · ctx: { age, sex, pregnant, egfr, egfr_src, weight } */

/* Kontraindikasi / hati-hati pada kehamilan (prefiks ATC) */
export const PREGNANCY = [
  { atc: ['C09A', 'C09B', 'C09C', 'C09D'], level: 'danger', why: 'ACE inhibitor/ARB bersifat fetotoksik (gagal ginjal janin, oligohidramnion). Pada hipertensi kehamilan gunakan metildopa, nifedipin, atau labetalol.' },
  { atc: ['C10AA', 'C10BA'], level: 'danger', why: 'Statin dikontraindikasikan selama kehamilan.' },
  { atc: ['B01AA'], level: 'danger', why: 'Antagonis vitamin K (warfarin) teratogenik; gunakan heparin/LMWH.' },
  { atc: ['D10BA01'], level: 'danger', why: 'Isotretinoin sangat teratogenik.' },
  { atc: ['A02BB01'], level: 'danger', why: 'Misoprostol dapat memicu abortus/kontraksi uterus (kecuali indikasi obstetri terencana).' },
  { atc: ['L04AX03', 'L01BA01'], level: 'danger', why: 'Metotreksat teratogenik dan abortifaien.' },
  { atc: ['N03AG01'], level: 'danger', why: 'Valproat: risiko defek tabung saraf & gangguan perkembangan janin.' },
  { atc: ['J01AA'], level: 'warn', why: 'Tetrasiklin: gangguan gigi & tulang janin (hindari setelah trimester 1).' },
  { atc: ['J01MA'], level: 'warn', why: 'Kuinolon umumnya dihindari pada kehamilan; pilih alternatif bila ada.' },
  { atc: ['J01EE'], level: 'warn', why: 'Kotrimoksazol: antagonis folat (trimester 1) dan kernikterus (menjelang persalinan).' },
  { atc: ['M01A', 'N02BA01'], level: 'warn', why: 'OAINS dihindari terutama ≥ 20 minggu (oligohidramnion, penutupan duktus arteriosus).' },
];

/* Penyesuaian fungsi ginjal: [prefiks ATC, eGFR batas bahaya, eGFR batas peringatan, catatan] */
export const RENAL = [
  [['A10BA02'], 30, 45, 'Metformin: kontraindikasi bila eGFR < 30; turunkan dosis (maks 1.000 mg/hari) bila 30–44 (risiko asidosis laktat).', 1000],
  [['M01A', 'N02BA01'], 30, 60, 'OAINS memperburuk fungsi ginjal; hindari pada CKD lanjut.'],
  [['C03DA'], 30, 45, 'Antagonis aldosteron: risiko hiperkalemia pada fungsi ginjal turun.'],
  [['A10BB'], null, 30, 'Sulfonilurea: risiko hipoglikemia berkepanjangan bila eGFR < 30; pertimbangkan alternatif/dosis rendah.'],
  [['J01G'], null, 60, 'Aminoglikosida: sesuaikan dosis/interval dan pantau kadar & fungsi ginjal.'],
  [['J01MA02', 'J01MA12'], null, 30, 'Kuinolon: sesuaikan dosis bila eGFR < 30.'],
  [['J01XD01'], null, 15, 'Metronidazol: pertimbangkan penyesuaian pada gagal ginjal berat.'],
];

/* Dosis anak maksimum per kgBB per hari (mg/kg/hari) dan batas absolut harian (mg) */
export const PEDIATRIC = {
  N02BE01: { max: 75, cap: 4000, label: 'parasetamol' },
  M01AE01: { max: 40, cap: 2400, label: 'ibuprofen' },
  J01CA04: { max: 100, cap: 4000, label: 'amoksisilin' },
  J01CR02: { max: 100, cap: 4000, label: 'amoksisilin-klavulanat' },
  J01DD04: { max: 100, cap: 4000, label: 'seftriakson' },
  J01DD08: { max: 8, cap: 400, label: 'sefiksim' },
  J01FA10: { max: 10, cap: 500, label: 'azitromisin' },
  J01MA02: { max: 30, cap: 1500, label: 'siprofloksasin' },
  J01XD01: { max: 30, cap: 4000, label: 'metronidazol' },
  R06AE07: { max: 0.5, cap: 10, label: 'setirizin' },
  A04AA01: { max: 0.45, cap: 24, label: 'ondansetron' },
};
/* Hindari pada anak kecuali indikasi khusus */
export const PEDIATRIC_AVOID = [
  { atc: ['J01MA'], maxAge: 17, why: 'Kuinolon pada anak hanya untuk indikasi khusus (risiko artropati).' },
  { atc: ['J01AA'], maxAge: 7, why: 'Tetrasiklin pada anak < 8 tahun menyebabkan pewarnaan gigi permanen.' },
  { atc: ['N02BA01'], maxAge: 15, why: 'Aspirin pada anak < 16 tahun: risiko sindrom Reye.' },
  { atc: ['M01AB15'], maxAge: 15, why: 'Ketorolak tidak dianjurkan untuk anak.' },
];

/* Lansia (≥ 65 th) — kriteria Beers/STOPP ringkas */
export const GERIATRIC = [
  { atc: ['M01AB15'], maxDaily: 60, why: 'Ketorolak pada lansia: maks 60 mg/hari parenteral, maksimal 5 hari (risiko perdarahan GI & gagal ginjal).' },
  { atc: ['M01A'], why: 'OAINS pada lansia: risiko perdarahan GI, gagal ginjal, dan gagal jantung; gunakan dosis terendah & durasi singkat, pertimbangkan PPI.' },
  { atc: ['N05BA', 'N05CD', 'N05CF'], why: 'Benzodiazepin/hipnotik-Z: risiko jatuh, delirium, dan fraktur pada lansia.' },
  { atc: ['A10BB01'], why: 'Glibenklamid pada lansia: risiko hipoglikemia berkepanjangan; pilih sulfonilurea kerja pendek.' },
  { atc: ['R06AA', 'R06AB'], why: 'Antihistamin generasi 1 bersifat antikolinergik kuat (bingung, retensi urin, jatuh).' },
  { atc: ['M03B'], why: 'Pelemas otot sentral: efek antikolinergik & sedasi, risiko jatuh.' },
];

const has = (atc, list) => !!atc && list.some(p => atc.toUpperCase().startsWith(p));
const toMg = (v, u) => (v == null ? null : u === 'g' ? v * 1000 : u === 'mg' ? v : u === 'mcg' ? v / 1000 : null);
const r1 = v => String(Math.round(v * 10) / 10).replace('.', ',');

/* CKD-EPI 2021 (tanpa ras): kreatinin mg/dL, umur tahun, sex male/female → mL/menit/1,73 m² */
export function egfrCkdEpi2021(crea, age, sex) {
  if (!(crea > 0) || !(age >= 18) || !['male', 'female'].includes(sex)) return null;
  const f = sex === 'female';
  const k = f ? 0.7 : 0.9, a = f ? -0.241 : -0.302;
  const v = 142 * Math.min(crea / k, 1) ** a * Math.max(crea / k, 1) ** -1.2 * 0.9938 ** age * (f ? 1.012 : 1);
  return Math.round(v);
}

export function patientAlerts(items = [], ctx = {}) {
  const out = [];
  const A = (level, code, idx, title, detail) => out.push({ key: `${code}:${idx}`, level, code, idx, title, detail });
  const { age, pregnant, egfr, egfr_src, weight } = ctx;
  for (const x of items) {
    const atc = String(x.atc || '').toUpperCase() || null;
    if (x.high_alert) A('warn', 'HIGH_ALERT', x.idx, `${x.name}: obat high alert`, 'Lakukan verifikasi ganda independen (dosis, rute, pasien) sebelum diberikan.');
    if (x.sig?.doseUom === 'U' && x.sig.per > 50) A('warn', 'UNIT_DOSE', x.idx, `${x.name}: ${r1(x.sig.per)} unit per pemberian`, 'Dosis per pemberian tidak lazim tinggi. Pastikan satuan (unit vs mL) dan dosis sesuai.');
    if (!atc) continue;
    if (pregnant) for (const r of PREGNANCY) if (has(atc, r.atc)) { A(r.level, 'PREGNANCY', x.idx, `${x.name}: ${r.level === 'danger' ? 'kontraindikasi' : 'hati-hati'} pada kehamilan`, `${r.why} (${pregnant})`); break; }
    if (egfr != null) for (const [list, bad, warn, why, maxMg] of RENAL) {
      if (!has(atc, list)) continue;
      if (bad != null && egfr < bad) A('danger', 'RENAL', x.idx, `${x.name}: eGFR ${egfr} (< ${bad})`, `${why} Sumber: ${egfr_src}.`);
      else if (warn != null && egfr < warn) {
        /* batas dosis pada fungsi ginjal sedang: melebihi → bahaya (wajib alasan klinis) */
        const mgDay = maxMg ? toMg(x.daily, x.daily_uom) : null;
        const over = mgDay != null && mgDay > maxMg;
        A(over ? 'danger' : 'warn', 'RENAL', x.idx, over ? `${x.name}: ${r1(mgDay)} mg/hari melebihi ${maxMg} mg pada eGFR ${egfr}` : `${x.name}: eGFR ${egfr} (< ${warn})`, `${why} Sumber: ${egfr_src}.`);
      }
      break;
    }
    if (age != null && age < 18) {
      for (const r of PEDIATRIC_AVOID) if (age <= r.maxAge && has(atc, r.atc)) { A('warn', 'PEDIATRIC_AVOID', x.idx, `${x.name}: hati-hati pada anak ${age} th`, r.why); break; }
      const p = Object.entries(PEDIATRIC).find(([k]) => atc.startsWith(k))?.[1];
      const mg = toMg(x.daily, x.daily_uom);
      if (p && mg != null) {
        if (!(weight > 0)) A('warn', 'PEDIATRIC_WEIGHT', x.idx, `${x.name}: berat badan anak belum tercatat`, 'Isi BB di TTV agar dosis per kgBB dapat dihitung.');
        else {
          const perKg = mg / weight, lim = Math.min(p.max * weight, p.cap);
          if (mg > lim) A('danger', 'PEDIATRIC_DOSE', x.idx, `${x.name}: ${r1(perKg)} mg/kgBB/hari melebihi batas ${p.label}`,
            `Dosis harian ${r1(mg)} mg untuk BB ${r1(weight)} kg; maksimum ${r1(p.max)} mg/kgBB/hari (${r1(lim)} mg/hari). Hitung ulang dosis per kgBB.`);
        }
      }
    }
    if (age != null && age >= 65) for (const r of GERIATRIC) {
      if (!has(atc, r.atc)) continue;
      const mg = toMg(x.daily, x.daily_uom);
      if (r.maxDaily && mg != null && mg > r.maxDaily) A('danger', 'GERIATRIC', x.idx, `${x.name}: ${r1(mg)} mg/hari melebihi batas lansia ${r.maxDaily} mg/hari`, r.why);
      else A('warn', 'GERIATRIC', x.idx, `${x.name}: hati-hati pada pasien lansia (${age} th)`, r.why);
      break;
    }
  }
  return out;
}
