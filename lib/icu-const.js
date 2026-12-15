/* Observasi Intensif & Alat Bantu Napas (ICU/ICCU/PICU/NICU/HCU) — konstanta bersama klien & server.
   Sumber form: "Form Pengkajian Penggunaan Alat Bantu Pernafasan", "Form Pengkajian Observasi Intensif (Full)" &
   "Form Pengkajian Balance Cairan" RSUD R.T. Notopuro (Des 2026). Prefix CSS: ic-.
   Aturan kode & klaim di bawah = ASUMSI kerja, wajib dicocokkan dengan Tim Casemix/Komite Medis sebelum dipakai klaim. */

export const UNIT_KIND = { ICU: 'ICU', ICCU: 'ICCU', PICU: 'PICU', NICU: 'NICU', HCU: 'HCU' };
export const UNIT_KIND_LABEL = { ICU: 'Intensive Care Unit', ICCU: 'Intensive Cardiac Care Unit', PICU: 'Pediatric ICU', NICU: 'Neonatal ICU', HCU: 'High Care Unit' };
/* care_type bed management → jenis unit intensif (ICCU dikenali dari nama/kode ruangan) */
export const CARE_TO_KIND = { icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU' };
export const INTENSIVE_CARE = ['icu', 'hcu', 'nicu', 'picu'];

/* Prioritas masuk ICU (Pedoman Penyelenggaraan Pelayanan ICU, KMK 1778/MENKES/SK/XII/2010) — teks ringkas, perlu disahkan Komite Medis */
export const ADMIT_PRIORITY = [
  ['1', 'Prioritas 1', 'Kritis, tidak stabil, butuh terapi intensif & tertitrasi (ventilasi, vasoaktif kontinu)'],
  ['2', 'Prioritas 2', 'Butuh pemantauan canggih; berisiko memerlukan terapi intensif segera'],
  ['3', 'Prioritas 3', 'Kritis tidak stabil dengan kemungkinan sembuh kecil (penyakit dasar/akut berat)'],
  ['P', 'Pengecualian', 'Atas pertimbangan luar biasa & persetujuan Kepala ICU (mis. calon donor, kasus khusus)'],
];
export const DISCHARGE_TO = [['RANAP', 'Ruang rawat inap'], ['HCU', 'HCU / step-down'], ['RUJUK', 'Dirujuk ke RS lain'], ['PULANG', 'Pulang'], ['APS', 'Pulang atas permintaan sendiri'], ['MENINGGAL', 'Meninggal']];

/* ---------- Alat bantu napas ---------- */
export const RESP_KIND = { INVASIVE: 'Ventilasi mekanik invasif', NIV: 'Non-invasive ventilation (NIV)', HFNC: 'High flow nasal cannula (HFNC)' };
export const RESP_SHORT = { INVASIVE: 'Ventilator', NIV: 'NIV', HFNC: 'HFNC' };
export const RESP_TONE = { INVASIVE: 'blue', NIV: 'green', HFNC: 'violet' };
export const INDICATIONS = [['GAGAL_NAPAS', 'Gagal napas'], ['PASCA_OPERASI', 'Pasca operasi'], ['GANGGUAN_KESADARAN', 'Gangguan kesadaran']];
export const AIRWAY = { ETT: 'Intubasi (ETT)', TRAKEOSTOMI: 'Trakeostomi' };
export const AIRWAY_FACILITY = { RSUD: 'RSUD R.T. Notopuro', RS_PERUJUK: 'RS perujuk' };
export const TECHNIQUE = { CONTINUOUS: 'Terus-menerus', REINSTALLED: 'Terpasang kembali' };
export const RESP_STATUS = { DRAFT: 'Menunggu validasi dokter', VALIDATED: 'Tervalidasi dokter', ENTERED_IN_ERROR: 'Salah input' };
export const PROLONG_HOURS = 72;

/* Parameter setting: [key, label, unit, min, max, step] — rentang teknis untuk menolak salah ketik, BUKAN target klinis */
export const PARAM = {
  ie: ['I:E', '', null, null, null], freq: ['Frekuensi', 'x/mnt', 0, 150, 1], fio2: ['FiO₂', '%', 21, 100, 1], peep: ['PEEP', 'cmH₂O', 0, 30, 1],
  pinsp: ['P. Insp', 'cmH₂O', 0, 60, 1], tv: ['Tidal volume', 'mL', 2, 2000, 1], ps: ['P. Support', 'cmH₂O', 0, 40, 1],
  trigger: ['Trigger', 'L/mnt · cmH₂O', -20, 20, 0.1], mv: ['Minute volume', 'L/mnt', 0, 50, 0.1], mvpct: ['%MinVol', '%', 25, 350, 5],
  flow: ['Flow', 'L/mnt', 1, 80, 1], temp: ['Suhu', '°C', 30, 40, 0.5],
};
/* Mode → submode → [parameter wajib, parameter opsional]. Sesuai form RS; opsional = tambahan klinis yang lazim (boleh kosong). */
export const MODES = {
  VENT: {
    IPPV: { label: 'IPPV', sub: { PC: ['PC (Pressure Control)', ['ie', 'freq', 'fio2', 'peep', 'pinsp', 'trigger'], []], VC: ['VC (Volume Control)', ['ie', 'freq', 'fio2', 'peep', 'tv', 'trigger'], []] } },
    SIMV: { label: 'SIMV', sub: { 'P-SIMV': ['P-SIMV', ['ie', 'freq', 'fio2', 'peep', 'ps', 'trigger'], ['pinsp']], 'V-SIMV': ['V-SIMV', ['ie', 'freq', 'fio2', 'peep', 'ps', 'trigger'], ['tv']] } },
    ASV: { label: 'ASV', params: [['mvpct', 'fio2', 'peep', 'trigger'], []] },
    AMV: { label: 'AMV', params: [['mv', 'fio2', 'peep', 'trigger'], []] },
    CPAP: { label: 'CPAP (spontan PS)', params: [['fio2', 'peep', 'ps', 'trigger'], []] },
  },
  NIV: {
    PAC: { label: 'PAC', params: [['ie', 'freq', 'fio2', 'peep', 'pinsp', 'trigger'], []] },
    CPAP_PSV: { label: 'CPAP (PSV)', params: [['fio2', 'peep', 'ps', 'trigger'], []] },
  },
  HFNC: { HFNC: { label: 'HFNC', params: [['flow', 'temp', 'fio2'], []] } },
};
export const DEVICE_OF = { INVASIVE: 'VENT', NIV: 'NIV', HFNC: 'HFNC' };
/* Parameter untuk mode/submode tertentu → { req, opt } atau null */
export function modeParams(device, mode, sub) {
  const m = MODES[device]?.[mode]; if (!m) return null;
  if (m.sub) { const s = m.sub[sub]; return s ? { req: s[1], opt: s[2] } : null; }
  return { req: m.params[0], opt: m.params[1] };
}
export const IE_RE = /^\d{1,2}(?:[.,]\d)?\s*:\s*\d{1,2}(?:[.,]\d)?$/;

/* ---------- Observasi intensif (parameter yang TIDAK ada di TTV & EWS) ---------- */
export const RAMSAY = [[1, 'Cemas / gelisah'], [2, 'Tenang / kooperatif'], [3, 'Mengikuti perintah'], [4, 'Respons cepat terhadap suara/ketukan'], [5, 'Respons lambat terhadap nyeri'], [6, 'Tidak ada respons']];
export const OBS_FIELDS = { gda: ['GDA', 'mg/dL', 10, 900, 1], vte: ['VTE', 'mL', 0, 3000, 1], mv: ['MV', 'L/mnt', 0, 50, 0.1], ppeak: ['P. Peak', 'cmH₂O', 0, 80, 1] };
export const PUPIL_MIN = 1, PUPIL_MAX = 9;
export const PUPIL_REFLEX = { '+': 'Reaktif', '-': 'Tidak reaktif', L: 'Lambat' };
export function ramsayAlert(s) {
  const n = Number(s); if (!n) return null;
  if (n === 1) return { tone: 'warn', text: 'Ramsay 1 (cemas/gelisah) — evaluasi nyeri, kenyamanan, lingkungan & sedasi.' };
  if (n >= 5) return { tone: 'bad', text: `Ramsay ${n} — sedasi dalam/oversedasi. Monitor ketat jalan napas, RR, hemodinamik & dosis sedasi.` };
  return null;
}

/* ---------- Transfusi & balance cairan ---------- */
export const BLOOD = { PRC: 'PRC', FFP: 'FFP', TC: 'Trombosit konsentrat', WB: 'Whole blood', CRYO: 'Kriopresipitat' };
export const FLUID_IN = [['makan', 'Makan'], ['minum', 'Minum'], ['sonde', 'Sonde'], ['infus', 'Cairan infus'], ['obat_iv', 'Obat IV'], ['transfusi', 'Transfusi']];
export const FLUID_OUT = [['urine', 'Urine'], ['ngt', 'NGT / aspirasi'], ['muntah', 'Muntah'], ['drain', 'Drain'], ['suction', 'Suction'], ['bab', 'BAB (cair)']];
export const FLUID_LABEL = Object.fromEntries([...FLUID_IN, ...FLUID_OUT]);
export const FLUID_DIR = Object.fromEntries([...FLUID_IN.map(([k]) => [k, 'IN']), ...FLUID_OUT.map(([k]) => [k, 'OUT'])]);

/* Rumus balance per 24 jam (form RS): AM = 5 × BB, IWL = 15 × BB, Netto = (Input + AM) − (Output + IWL).
   Koefisien per jenis unit dapat diubah di icu.setting; anak/neonatus WAJIB disesuaikan Komite (default = dewasa, belum terverifikasi). */
export function balance({ inputs = {}, outputs = {}, weight = null, am_per_kg = 5, iwl_per_kg = 15, hours = 24 }) {
  const sum = o => Object.values(o).reduce((a, v) => a + (Number(v) || 0), 0);
  const tin = sum(inputs), tout = sum(outputs);
  const f = Math.min(1, Math.max(0, hours / 24));
  const bb = Number(weight) > 0 ? Number(weight) : null;
  const am = bb != null ? Math.round(am_per_kg * bb * f) : null;
  const iwl = bb != null ? Math.round(iwl_per_kg * bb * f) : null;
  const basic = tin - tout;
  const net = bb != null ? tin + am - (tout + iwl) : null;
  const v = net ?? basic;
  const status = v > 0 ? 'EXC' : v < 0 ? 'DEF' : 'SEIMBANG';
  return { total_in: tin, total_out: tout, am, iwl, basic, net, status, partial: f < 1 };
}
export const BAL_STATUS = { EXC: ['Kelebihan (Exc)', 'warn'], DEF: ['Defisit (Def)', 'bad'], SEIMBANG: ['Seimbang', 'ok'] };

/* ---------- Kodifikasi & klaim (ASUMSI — verifikasi Tim Casemix) ----------
   ICD-9-CM vol. 3: 96.70 durasi tak spesifik, 96.71 < 96 jam berturut-turut, 96.72 ≥ 96 jam berturut-turut, 96.04 intubasi endotrakeal,
   93.90 ventilasi non-invasif; HFNC tidak punya kode khusus → 93.96 (oxygen enrichment) dipakai sebagai asumsi kerja.
   Cara hitung durasi ventilasi invasif (catatan tabular ICD-9-CM 96.7): mulai saat intubasi (bila diintubasi sebelum masuk RS → mulai saat admisi),
   selesai saat ekstubasi; pasien trakeostomi → selesai saat ventilator dihentikan (setelah penyapihan); pulang/rujuk/meninggal saat terintubasi → selesai saat itu. */
export const CODE = {
  INVASIVE_LT96: ['96.71', 'Continuous invasive mechanical ventilation for less than 96 consecutive hours'],
  INVASIVE_GE96: ['96.72', 'Continuous invasive mechanical ventilation for 96 consecutive hours or more'],
  INTUBATION: ['96.04', 'Insertion of endotracheal tube'],
  NIV: ['93.90', 'Non-invasive mechanical ventilation'],
  HFNC: ['93.96', 'Other oxygen enrichment'],
};
export const CODE_ASSUMED = ['93.96'];

/* Durasi tertagih satu episode (jam, desimal) — fungsi murni agar sama di klien, server & uji */
export function countWindow(r, { arrivalAt = null, closedAt = null, now = Date.now() } = {}) {
  const t = x => (x ? new Date(x).getTime() : null);
  let start = t(r.kind === 'INVASIVE' && r.airway === 'ETT' && r.airway_at ? r.airway_at : r.start_at) ?? t(r.start_at);
  if (r.kind === 'INVASIVE' && r.airway_facility === 'RS_PERUJUK' && arrivalAt && t(arrivalAt) > start) start = t(arrivalAt);
  let end = r.kind === 'INVASIVE' && r.airway === 'ETT' ? (t(r.extubation_at) ?? t(r.end_at)) : t(r.end_at);
  let running = false;
  if (end == null) { end = t(closedAt) ?? now; running = !closedAt; }
  if (start == null || end < start) return { start, end, hours: 0, running };
  return { start, end, hours: (end - start) / 3600e3, running };
}
export function codesFor(r, hours) {
  const out = [];
  if (r.kind === 'INVASIVE') {
    out.push(hours >= 96 ? CODE.INVASIVE_GE96 : CODE.INVASIVE_LT96);
    if (r.airway === 'ETT' && r.airway_facility === 'RSUD') out.push(CODE.INTUBATION);
  } else if (r.kind === 'NIV') out.push(CODE.NIV);
  else if (r.kind === 'HFNC') out.push(CODE.HFNC);
  return out;
}
export const fmtDur = h => { if (h == null || !Number.isFinite(h)) return '—'; const m = Math.round(h * 60); const d = Math.floor(m / 1440), hh = Math.floor((m % 1440) / 60), mm = m % 60;
  return d ? `${d} hr ${hh} j ${mm} m` : `${hh} j ${mm} m`; };
/* LOS ICU (hari) untuk isian E-Klaim — ASUMSI: pembulatan ke atas per 24 jam, minimal 1 hari */
export const losDays = hours => (hours > 0 ? Math.max(1, Math.ceil(hours / 24 - 1e-9)) : 0);
