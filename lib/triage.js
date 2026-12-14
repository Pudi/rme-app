/* Mesin triase ESI (v0.87.0) — murni, dipakai server (hasil resmi) dan klien (pratinjau saran level).
   Aturan dibaca dari triage.rule_set.config (berversi). Prinsip:
   - Sistem menyarankan, klinisi memutuskan: level akhir boleh berbeda; menurunkan dari saran wajib beralasan.
   - Tidak ada data bukan berarti normal: calon ESI 3 tanpa TTV inti ditandai belum lengkap, bukan dianggap aman.
   - Langkah berurutan A → B → C → D; langkah yang sudah memutuskan level menghentikan langkah berikutnya. */

export const ESI_LABEL = { 1: 'Resusitasi', 2: 'Emergensi', 3: 'Urgen', 4: 'Kurang urgen', 5: 'Tidak urgen' };
export const KIND_LABEL = { initial: 'Triase awal', retriage: 'Retriage', verify: 'Verifikasi dokter' };
export const PROF_LABEL = { dokter: 'Dokter', perawat: 'Perawat', bidan: 'Bidan', lain: 'Petugas' };

const isNum = v => v !== '' && v != null && Number.isFinite(Number(v));

/* Usia dalam bulan dari tanggal lahir (YYYY-MM-DD) pada waktu tertentu */
export function ageMonths(birthDate, at = new Date()) {
  if (!birthDate) return null;
  const b = new Date(`${String(birthDate).slice(0, 10)}T00:00:00`);
  if (Number.isNaN(b.getTime())) return null;
  const t = new Date(at);
  let m = (t.getFullYear() - b.getFullYear()) * 12 + (t.getMonth() - b.getMonth());
  if (t.getDate() < b.getDate()) m -= 1;
  return Math.max(0, m);
}

/* Usia dalam hari (untuk aturan suhu bayi < 28 / < 90 hari) */
export function ageDays(birthDate, at = new Date()) {
  if (!birthDate) return null;
  const b = Date.parse(`${String(birthDate).slice(0, 10)}T00:00:00`);
  return Number.isNaN(b) ? null : Math.max(0, Math.floor((new Date(at).getTime() - b) / 86400000));
}

/* Usia kehamilan (minggu, desimal 1) dari HPHT pada waktu tertentu */
export function gaFromLmp(lmp, at = new Date()) {
  const t = Date.parse(`${String(lmp || '').slice(0, 10)}T00:00:00`);
  if (Number.isNaN(t)) return null;
  const w = (new Date(at).getTime() - t) / (7 * 86400000);
  return w >= 0 && w < 45 ? Math.round(w * 10) / 10 : null;
}
/* Taksiran persalinan (Naegele: HPHT + 280 hari) */
export function eddFromLmp(lmp) {
  const t = Date.parse(`${String(lmp || '').slice(0, 10)}T00:00:00Z`);
  return Number.isNaN(t) ? null : new Date(t + 280 * 86400000).toISOString().slice(0, 10);
}

/* Temuan obstetri otomatis (safety catch ESI 2) dari data kehamilan/nifas + TTV.
   ob = { status: 'hamil'|'nifas', ga, fhr, fm: 'normal'|'berkurang'|'tidak', contraction: 'none'|'irregular'|'regular',
          bleeding: 'none'|'spotting'|'moderate'|'heavy', membranes: 'intact'|'ruptured', fluid: 'clear'|'green'|'bloody' } */
export function obstetricFlags(cfg, ob, vitals = {}) {
  const o = cfg?.obstetric; const out = [];
  if (!o || !ob || !['hamil', 'nifas'].includes(ob.status)) return out;
  const n = k => (isNum(vitals[k]) ? Number(vitals[k]) : null);
  const sbp = n('sbp'), dbp = n('dbp');
  if ((sbp != null && sbp >= o.sbp_severe) || (dbp != null && dbp >= o.dbp_severe)) out.push(`Hipertensi berat ${sbp ?? '–'}/${dbp ?? '–'} mmHg`);
  if (['moderate', 'heavy'].includes(ob.bleeding)) out.push(ob.bleeding === 'heavy' ? 'Perdarahan pervaginam banyak' : 'Perdarahan pervaginam aktif');
  if (ob.status === 'hamil') {
    const ga = isNum(ob.ga) ? Number(ob.ga) : null;
    const fetal = ga == null || ga >= o.fetal_weeks;
    if (isNum(ob.fhr) && fetal && (Number(ob.fhr) < o.fhr_low || Number(ob.fhr) > o.fhr_high)) out.push(`DJJ ${ob.fhr}/mnt di luar ${o.fhr_low}–${o.fhr_high}`);
    if (fetal && ['berkurang', 'tidak'].includes(ob.fm)) out.push(ob.fm === 'tidak' ? 'Gerak janin tidak dirasakan' : 'Gerak janin berkurang');
    if (ob.fluid === 'green' && ob.membranes === 'ruptured') out.push('Ketuban bercampur mekonium');
    if (ga != null && ga >= o.fetal_weeks && ga < o.preterm_weeks) {
      if (ob.contraction === 'regular') out.push(`Kontraksi teratur pada UK ${ga} minggu (prematur)`);
      if (ob.membranes === 'ruptured') out.push(`Ketuban pecah pada UK ${ga} minggu (prematur)`);
    }
  }
  return out;
}

/* Ambang zona bahaya untuk usia tertentu (pita pertama dengan max_months > usia; null = tanpa batas atas) */
export function dangerBand(cfg, months) {
  const zones = cfg?.danger_zone || [];
  if (months == null) return zones[zones.length - 1] || null; // usia tidak diketahui → ambang dewasa
  return zones.find(z => z.max_months == null || months < z.max_months) || zones[zones.length - 1] || null;
}

/* Hitung saran level.
   input = { a: [kode langkah A], b: [kode langkah B], avpu: 'A'|'C'|'V'|'P'|'U', pain: 0–10, gcs: 3–15,
             vitals: { hr, rr, spo2, temp }, resources: [kode] | null (null = belum dijawab) }
   ctx = { months, days } usia pasien
   hasil = { level, step, reasons: [teks], resource_count, danger: [teks], missing: [kode], complete } */
export function suggest(cfg, input = {}, { months = null, days = null } = {}) {
  const out = { level: null, step: null, reasons: [], resource_count: null, danger: [], missing: [], complete: true };
  const obOn = ['hamil', 'nifas'].includes(input.ob?.status);
  const listA = [...(cfg?.step_a || []), ...(obOn ? cfg?.obstetric?.step_a || [] : [])];
  const listB = [...(cfg?.step_b || []), ...(obOn ? cfg?.obstetric?.step_b || [] : [])];
  const lab = (list, code) => (list === 'step_a' ? listA : listB).find(x => x[0] === code)?.[1] || code;
  const a = (input.a || []).filter(c => listA.some(x => x[0] === c));
  const b = (input.b || []).filter(c => listB.some(x => x[0] === c));
  const avpu = input.avpu || '';
  // Langkah A (+ safety catch GCS ≤ ambang)
  const gcsCrit = isNum(input.gcs) && Number(input.gcs) <= Number(cfg?.gcs_critical ?? 8);
  if (a.length || ['P', 'U'].includes(avpu) || gcsCrit) {
    out.level = 1; out.step = 'A';
    out.reasons = [...a.map(c => lab('step_a', c)), ...(['P', 'U'].includes(avpu) ? [`Kesadaran AVPU ${avpu}`] : []), ...(gcsCrit ? [`GCS ${Number(input.gcs)} ≤ ${cfg?.gcs_critical ?? 8}`] : [])];
    return out;
  }
  // Langkah B (+ safety catch suhu bayi: risiko tinggi apa pun kebutuhan sumber dayanya)
  const painHigh = isNum(input.pain) && Number(input.pain) >= Number(cfg?.pain_high ?? 7);
  const t = input.vitals?.temp, it = cfg?.infant_temp;
  const infant = it && days != null && isNum(t) ? (days < it.fever_days && Number(t) >= it.fever_c ? `Bayi < ${it.fever_days} hari demam ${t} °C`
    : days < it.hypo_days && Number(t) < it.hypo_c ? `Bayi < ${it.hypo_days} hari hipotermia ${t} °C` : null) : null;
  const obf = obOn ? obstetricFlags(cfg, input.ob, input.vitals || {}) : [];
  if (b.length || ['C', 'V'].includes(avpu) || painHigh || infant || obf.length) {
    out.level = 2; out.step = 'B';
    out.reasons = [...b.map(c => lab('step_b', c)), ...(['C', 'V'].includes(avpu) ? [`Kesadaran AVPU ${avpu}`] : []),
      ...(painHigh && !b.includes('severe_pain') ? [`Nyeri ${Number(input.pain)}/10`] : []), ...(infant ? [infant] : []), ...obf.map(t => `Obstetri: ${t}`)];
    return out;
  }
  // Langkah C
  if (!Array.isArray(input.resources)) { out.complete = false; out.missing.push('resources'); return out; }
  const res = (cfg?.resources || []).filter(r => input.resources.includes(r[0]));
  const count = res.reduce((n, r) => n + Number(r[2] || 1), 0);
  out.resource_count = count;
  if (count === 0) { out.level = 5; out.step = 'C'; out.reasons = ['Tidak memerlukan sumber daya']; return out; }
  if (count === 1) { out.level = 4; out.step = 'C'; out.reasons = [`1 sumber daya: ${res.map(r => r[1]).join(', ')}`]; return out; }
  out.level = 3; out.step = 'C'; out.reasons = [`${count} sumber daya: ${res.map(r => r[1]).join(', ')}`];
  // Langkah D: zona bahaya TTV untuk calon ESI 3
  const v = input.vitals || {};
  const z = dangerBand(cfg, months);
  for (const k of ['hr', 'rr', 'spo2']) if (!isNum(v[k])) out.missing.push(k);
  if (z && isNum(v.hr) && Number(v.hr) > Number(z.hr)) out.danger.push(`Nadi ${v.hr}/mnt > ${z.hr}`);
  if (z && isNum(v.rr) && Number(v.rr) > Number(z.rr)) out.danger.push(`Napas ${v.rr}/mnt > ${z.rr}`);
  if (isNum(v.spo2) && Number(v.spo2) < Number(cfg?.spo2_min ?? 92)) out.danger.push(`SpO₂ ${v.spo2}% < ${cfg?.spo2_min ?? 92}%`);
  if (out.danger.length) { out.level = 2; out.step = 'D'; out.reasons = [...out.reasons, ...out.danger.map(t => `Zona bahaya: ${t}`)]; }
  else if (out.missing.length) out.complete = false; // calon ESI 3 tanpa TTV inti: tidak dianggap aman
  return out;
}

/* Jadwal retriage berikutnya (null = tidak dijadwalkan, mis. ESI 1 dipantau kontinu) */
export function nextDue(cfg, level, at = new Date()) {
  const m = cfg?.levels?.[level]?.retriage_min;
  if (!m) return null;
  return new Date(new Date(at).getTime() + Number(m) * 60000).toISOString();
}

/* Status verifikasi dokter: level saat ini sudah diverifikasi bila ada catatan dokter dengan level yang sama
   sesudah perubahan level terakhir. history urut naik (seq). */
export function verifyState(history = []) {
  if (!history.length) return { needed: false, verified: null };
  const cur = history[history.length - 1].level;
  let changeIdx = history.length - 1;
  while (changeIdx > 0 && history[changeIdx - 1].level === cur) changeIdx -= 1;
  const v = history.slice(changeIdx).reverse().find(h => h.profession === 'dokter' && h.level === cur);
  return { needed: !v, verified: v || null, since: history[changeIdx].assessed_at };
}
