/* UVS-EWS — engine skor generik & eligibility (murni, dipakai server untuk skor resmi dan klien untuk pratinjau).
   Aturan klinis TIDAK di-hardcode: dibaca dari ews.rule_set.config (berversi, disahkan). Prinsip blueprint bab 4:
   - No data ≠ normal: parameter wajib kosong → INCOMPLETE, skor tidak ditampilkan sebagai normal.
   - Explainable: tiap kontribusi menyimpan nilai, rentang band yang terpakai, dan skornya.
   - Deterministic: input sama + versi rule sama = hasil sama.
   - Safe escalation: parameter merah tetap memicu level single-trigger walau data lain belum lengkap. */

/* Rentang teknis (bukan rentang normal) untuk validasi input — default bila master parameter belum dimuat */
export const VITAL_LIMITS = { sbp: [40, 300], dbp: [20, 200], hr: [20, 300], rr: [4, 120], temp: [30, 44], spo2: [50, 100], pain: [0, 10], weight: [0.3, 400], height: [20, 250] };

export const TONE = { ok: 'Normal', low: 'Rendah', warn: 'Waspada', med: 'Sedang', high: 'Tinggi' };
export const STATUS = {
  COMPLETE: 'Lengkap', INCOMPLETE: 'Belum lengkap', INVALID: 'Tidak valid', NOT_ELIGIBLE: 'Tidak eligible',
  NOT_CONFIGURED: 'Rule belum disahkan', VERIFY: 'Perlu verifikasi', OVERRIDE: 'Clinical concern',
};
export const PRIORITY = { SEDANG: 'Sedang', TINGGI: 'Tinggi', KRITIS: 'Kritis' };

/* Kompatibilitas data lama (v0.17–v0.53, NEWS2 hardcoded) */
export const NEWS2_LEVEL = {
  zero: { label: 'Skor 0', cls: 'ews-low', response: 'Pemantauan minimal tiap 12 jam.' },
  low: { label: 'Rendah', cls: 'ews-low', response: 'Pemantauan minimal tiap 4–6 jam; penilaian perawat.' },
  low_medium: { label: 'Rendah–Sedang', cls: 'ews-lm', response: 'Satu parameter bernilai 3: pemantauan minimal tiap jam; informasikan dokter jaga untuk menilai.' },
  medium: { label: 'Sedang', cls: 'ews-med', response: 'Pemantauan minimal tiap jam; dokter jaga menilai segera.' },
  high: { label: 'Tinggi', cls: 'ews-high', response: 'Pemantauan kontinu; respons darurat tim kompetensi kritis (RRT), pertimbangkan ICU.' },
};
const TONE_CLS = { ok: 'ews-low', low: 'ews-low', warn: 'ews-lm', med: 'ews-med', high: 'ews-high' };
export const toneClass = t => TONE_CLS[t] || '';

const isNum = v => v !== '' && v != null && !Number.isNaN(Number(v));

/* Label rentang band ke-i: band dibaca berurutan, skor band pertama dengan nilai ≤ hi */
export function bandLabel(bands, i, unit = '') {
  const b = bands[i]; const same = bands.slice(0, i).filter(x => x.o2 === b.o2 || x.o2 === undefined || b.o2 === undefined);
  const prev = same.length ? same[same.length - 1].hi : null;
  const o2 = b.o2 === true ? ' (dengan O₂)' : b.o2 === false ? ' (udara ruang)' : '';
  if (prev == null && b.hi != null) return `≤ ${b.hi}${unit}${o2}`;
  if (b.hi == null) return prev == null ? `semua nilai${o2}` : `> ${prev}${unit}${o2}`;
  return `> ${prev} s.d. ${b.hi}${unit}${o2}`;
}

/* Hitung satu instrumen. rs = { id, instrument, band_code, band_label, version, version_label, config }, master = { code: param } */
export function evaluate(rs, input = {}, { master = {}, spo2Scale = 1 } = {}) {
  const cfg = rs?.config || {};
  const out = { instrument: rs?.instrument, band: rs?.band_code, band_label: rs?.band_label, version: rs?.version_label || String(rs?.version || ''), rule_set_id: rs?.id ?? null,
    status: 'COMPLETE', score: null, partial: null, level: null, contributions: [], missing: [], invalid: [], singles: [], spo2_scale: null };
  if (!cfg.params?.length || !cfg.levels?.length) { out.status = 'NOT_CONFIGURED'; return out; }
  let total = 0;
  for (const p of cfg.params) {
    const m = master[p.code] || { label: p.code, unit: '', kind: p.options?.length ? 'cat' : 'num' };
    const kind = m.kind || (p.options?.length ? 'cat' : 'num');
    let raw = input[p.code];
    if (kind === 'bool') raw = raw === true || raw === 'true' || raw === 1;
    if (kind !== 'bool' && (raw === '' || raw == null)) { if (p.required) out.missing.push(p.code); continue; }
    let score = null, rule = '';
    if (kind === 'num') {
      if (!isNum(raw)) { out.invalid.push(p.code); continue; }
      const v = Number(raw);
      if ((m.lo != null && v < Number(m.lo)) || (m.hi != null && v > Number(m.hi))) { out.invalid.push(p.code); continue; }
      const useS2 = p.code === 'spo2' && cfg.spo2_scale && spo2Scale === 2 && p.bands_scale2?.length;
      const bands = useS2 ? p.bands_scale2 : p.bands || [];
      if (useS2) out.spo2_scale = 2; else if (p.code === 'spo2' && cfg.spo2_scale) out.spo2_scale = 1;
      const o2 = input.o2 === true || input.o2 === 'true';
      const i = bands.findIndex(b => (b.o2 === undefined || b.o2 === null || b.o2 === o2) && (b.hi == null || v <= Number(b.hi)));
      if (i < 0) { out.invalid.push(p.code); continue; }
      score = Number(bands[i].score); rule = bandLabel(bands, i, m.unit ? ` ${m.unit}` : '');
      raw = v;
    } else {
      const opt = (p.options || []).find(o => String(o.v) === String(raw));
      if (!opt) { if (p.required) out.missing.push(p.code); continue; }
      score = Number(opt.score);
      const lab = (m.options || []).find(o => String(o.v) === String(raw))?.label;
      rule = kind === 'bool' ? (raw ? 'Ya' : 'Tidak') : lab || String(raw);
    }
    total += score;
    const single = cfg.single_trigger != null && score >= Number(cfg.single_trigger);
    if (single) out.singles.push(p.code);
    out.contributions.push({ code: p.code, label: m.label, unit: m.unit || '', value: raw, score, rule, single });
  }
  const levels = cfg.levels;
  const rank = code => levels.findIndex(l => l.code === code);
  const base = [...levels].filter(l => l.min != null && !l.single).sort((a, b) => a.min - b.min).filter(l => total >= l.min).pop() || null;
  const singleLv = cfg.single_level && out.singles.length ? levels.find(l => l.code === cfg.single_level) : null;
  const worse = (a, b) => (a && (!b || rank(a.code) > rank(b.code)) ? a : b);
  /* v0.81.3: data kosong/tidak valid tidak boleh MENURUNKAN level. Skor parsial adalah batas bawah (parameter yang belum
     diisi hanya bisa menambah skor), jadi level skor parsial yang sudah memicu alert (mis. Sedang/Tinggi) tetap berlaku,
     bersama level single-trigger. Level tanpa alert (Skor 0/Rendah) tidak ditampilkan agar data kosong tidak terbaca normal. */
  const partialLv = base?.alert ? base : null;
  if (out.invalid.length) { out.status = 'INVALID'; out.partial = total; out.level = worse(singleLv, partialLv)?.code || null; return out; }
  if (out.missing.length) {
    out.status = 'INCOMPLETE'; out.partial = total;
    out.level = (cfg.incomplete === 'PARTIAL' ? worse(singleLv, base) : worse(singleLv, partialLv))?.code || null;
    return out;
  }
  out.score = total;
  out.level = worse(singleLv, base)?.code || null;
  return out;
}
export const levelOf = (rs, code) => rs?.config?.levels?.find(l => l.code === code) || null;

/* Validasi konfigurasi sebelum aktivasi (bab 4.1 & 8.6) */
export function validateConfig(cfg = {}, master = {}) {
  const errs = [];
  if (!cfg.params?.length) errs.push('Belum ada parameter.');
  for (const p of cfg.params || []) {
    const m = master[p.code]; const kind = m?.kind || 'num';
    if (!m) errs.push(`Parameter ${p.code} tidak ada di master.`);
    if (kind === 'num') {
      if (!p.bands?.length) errs.push(`${m?.label || p.code}: rentang skor belum diisi.`);
      else {
        if (p.bands[p.bands.length - 1].hi != null && !p.bands.some(b => b.hi == null)) errs.push(`${m?.label || p.code}: band terakhir harus terbuka (tanpa batas atas).`);
        const his = p.bands.filter(b => b.hi != null && b.o2 == null).map(b => Number(b.hi));
        if (his.some((h, i) => i && h <= his[i - 1])) errs.push(`${m?.label || p.code}: batas atas harus naik berurutan.`);
        if (p.bands.some(b => !isNum(b.score))) errs.push(`${m?.label || p.code}: skor band harus angka.`);
      }
    } else if (!p.options?.length) errs.push(`${m?.label || p.code}: skor pilihan belum diisi.`);
  }
  if (!cfg.levels?.length) errs.push('Belum ada level risiko / respons.');
  else {
    if (!cfg.levels.some(l => l.min === 0 && !l.single)) errs.push('Harus ada level dengan skor minimum 0.');
    for (const l of cfg.levels) { if (!l.code || !l.label) errs.push('Setiap level wajib punya kode & label.'); if (!l.response) errs.push(`Level ${l.label || l.code}: teks respons klinis wajib diisi.`); }
    if (cfg.single_level && !cfg.levels.some(l => l.code === cfg.single_level)) errs.push('Level single-trigger tidak ditemukan.');
  }
  return errs;
}

/* Umur pada waktu observasi (bab 2.2): hari & tahun penuh */
export function ageAt(birthDate, at = new Date()) {
  if (!birthDate) return { days: null, years: null };
  const b = new Date(typeof birthDate === 'string' && birthDate.length === 10 ? `${birthDate}T00:00:00+07:00` : birthDate), t = new Date(at);
  const days = Math.floor((t - b) / 86400000);
  const j = d => new Date(d.toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
  const bj = j(b), tj = j(t);
  let years = tj.getFullYear() - bj.getFullYear();
  if (tj.getMonth() < bj.getMonth() || (tj.getMonth() === bj.getMonth() && tj.getDate() < bj.getDate())) years--;
  return { days, years };
}

/* Eligibility engine (bab 5): pilih instrumen + band dengan alasan; konflik → VERIFY, bukan memilih diam-diam */
export function eligibility(ctx, rulesets, policy = {}) {
  const P = { pews_max_age_years: 18, pews_upper_inclusive: false, newborn_max_days: 28, newtt2_in_nicu: false, icu_mode: 'COMPLEMENT', maternal_minor: 'VERIFY', ...policy };
  const { ageDays, ageYears, maternalPhase, careType, confirmed, lastInstrument } = ctx;
  const res = (instrument, band, status, reason, note = '') => {
    let rs = null;
    if (instrument && status !== 'VERIFY' && status !== 'NOT_ELIGIBLE') {
      const pool = rulesets.filter(r => r.instrument === instrument && r.status === 'ACTIVE');
      rs = band ? pool.find(r => r.band_code === band) : pool[0];
      if (!rs) status = 'NOT_CONFIGURED', note = `Rule ${instrument}${band ? ` (${bandName(rulesets, instrument, band)})` : ''} belum disahkan/aktif — skor tidak dihitung. ${note}`.trim();
    }
    return { instrument, band, status, reason, note, ruleset: rs };
  };
  if (ageDays == null) return res(null, null, 'VERIFY', 'Tanggal lahir pasien tidak tersedia — instrumen tidak dapat ditentukan.');
  const pewsAge = P.pews_upper_inclusive ? ageYears <= P.pews_max_age_years : ageYears < P.pews_max_age_years;
  const icu = ['icu', 'picu', 'nicu'].includes(careType);
  let pick;
  if (ageDays <= P.newborn_max_days) {
    if (careType === 'nicu' && !P.newtt2_in_nicu) return res(null, null, 'NOT_ELIGIBLE', `Bayi ${ageDays} hari di NICU: gunakan monitoring NICU; NEWTT2 tidak otomatis berlaku (kebijakan RS).`);
    pick = ['NEWTT2', 'NB', `Bayi baru lahir (${ageDays} hari ≤ ${P.newborn_max_days} hari).`];
  } else if (maternalPhase) {
    const phaseL = { ANTENATAL: 'antenatal', INTRAPARTUM: 'intrapartum', POSTPARTUM: 'postpartum' }[maternalPhase];
    if (pewsAge && P.maternal_minor === 'VERIFY' && !['MEOWS', 'PEWS'].includes(confirmed))
      return res(null, null, 'VERIFY', `Pasien maternal (${phaseL}) berusia ${ageYears} th masuk rentang PEWS — pilih instrumen (MEOWS atau PEWS) dan konfirmasi.`);
    if (confirmed === 'PEWS') pick = ['PEWS', pewsBand(rulesets, ageDays), `Maternal ${ageYears} th — PEWS dikonfirmasi PPA.`];
    else pick = ['MEOWS', maternalPhase, `Status maternal eksplisit: fase ${phaseL}.`];
  } else if (pewsAge) pick = ['PEWS', pewsBand(rulesets, ageDays), `Anak ${ageYears} th (${P.pews_upper_inclusive ? '≤' : '<'} ${P.pews_max_age_years} th, kebijakan lokal).`];
  else pick = ['NEWS2', 'ALL', `Dewasa ${ageYears} th, tidak berstatus maternal.`];
  let note = '';
  if (icu && pick[0] !== 'NEWTT2') {
    if (P.icu_mode === 'NONE') return res(null, null, 'NOT_ELIGIBLE', 'Pasien di ICU: gunakan monitoring khusus ICU & alarm perangkat (kebijakan: EWS tidak dihitung di ICU).');
    note = 'Pelengkap — tidak menggantikan monitoring ICU, alarm monitor, atau penilaian klinis.';
  }
  if (lastInstrument && lastInstrument !== pick[0] && confirmed !== pick[0])
    return { ...res(pick[0], pick[1], 'VERIFY', `Transisi instrumen ${lastInstrument} → ${pick[0]} dalam episode ini perlu konfirmasi PPA (bab 5.2). ${pick[2]}`), suggested: pick[0] };
  return res(pick[0], pick[1], 'OK', pick[2], note);
}
function pewsBand(rulesets, ageDays) {
  const bands = rulesets.filter(r => r.instrument === 'PEWS' && r.age_min_days != null);
  const uniq = [...new Map(bands.map(b => [b.band_code, b])).values()];
  return uniq.find(b => ageDays >= b.age_min_days && (b.age_max_days == null || ageDays < b.age_max_days))?.band_code || 'P3';
}
const bandName = (rulesets, ins, band) => rulesets.find(r => r.instrument === ins && r.band_code === band)?.band_label || band;

/* Nilai input observasi dari baris cws.vital_sign (kolom inti + obs jsonb) */
export function inputFromRow(v, master) {
  const o = { ...(v.obs || {}) };
  for (const m of Object.values(master)) if (m.col && v[m.col] !== undefined) o[m.code] = v[m.col];
  return o;
}
