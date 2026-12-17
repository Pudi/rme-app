/* Obat racik pada resep (v0.98.0) — fungsi murni (tanpa DB), dipakai server, klien, dan uji otomatis.
   Model data: satu racikan = beberapa baris item resep yang berbagi `racik_no`. Setiap baris = satu komponen obat formularium:
     racik_dose = takaran komponen per sediaan (dalam satuan obat, mis. 0,5 tab per bungkus)
     racik_qty  = jumlah sediaan (mis. 10 bungkus), sama untuk semua komponen
     qty        = racik_dose × racik_qty (jumlah yang harus disediakan farmasi; dihitung server)
   Tiap komponen tetap diperiksa sendiri (alergi, ATC/DDD, duplikasi, high alert) sehingga validasi lama tidak terlewat.
   Batas jumlah komponen & daftar sediaan yang tidak boleh digerus adalah DEFAULT keselamatan; wajib ditinjau & disahkan Komite Farmasi dan Terapi (KFT).

   Sirup racik (v0.104.0): racikan cair dalam satu botol. racik_qty = volume botol (mL); racik_dose = takaran komponen per SENDOK TAKAR (5 mL):
     komponen padat (tablet/kapsul digerus) → jumlah sediaan per sendok (mis. ½ tab); komponen cair (sirup/suspensi/tetes) → mL per sendok.
     qty = racik_dose × (volume ÷ 5): komponen padat dalam satuan obat, komponen cair dalam mL. Pelarut/pembawa (aqua, sirup simplex) dicatat di racik_note.
     Sendok takar 5 mL & batas volume botol adalah asumsi kerja; wajib disahkan KFT / Instalasi Farmasi. */

export const RACIK_FORMS = {
  puyer: { label: 'Puyer', short: 'Puyer', unit: 'bungkus', dose: true },
  kapsul: { label: 'Kapsul racik', short: 'Kapsul', unit: 'kapsul', dose: true },
  salep: { label: 'Salep / krim', short: 'Salep', unit: 'pot', dose: false },
  sirup: { label: 'Sirup racik', short: 'Sirup', unit: 'mL', dose: true, liquid: true },
};
export const RACIK_SPOON_ML = 5; // 1 sendok takar (sendok teh) = 5 mL
export const RACIK_VOL = { min: 10, max: 500, presets: [30, 60, 100, 120] }; // volume botol sirup racik (mL)
export const RACIK_NOTE_MAX = 80;
export const RACIK_VEHICLES = ['Aqua destilata', 'Sirup simplex', 'Sirup pembawa'];
/* Sediaan cair (komponen sirup racik yang diukur dalam mL) */
export const LIQUID_FORM = /(sirup|syrup|suspensi|suspension|eliksir|elixir|tetes|drop|larutan|solusio|solution|cair)/i;
export const isLiquidForm = f => LIQUID_FORM.test(String(f || ''));
export const RACIK_MAX_QTY = 200; // sediaan per racikan
export const RACIK_MAX_DOSE = 100; // takaran komponen per sediaan
export const RACIK_WARN_COMPONENTS = 5; // > 5 komponen → peringatan (asumsi, ditetapkan KFT)
export const RACIK_FRACTIONS = [[0.25, '¼'], [0.5, '½'], [1, '1'], [2, '2']];

const num = v => Number(String(v ?? '').replace(',', '.'));
const r2 = v => Math.round(v * 100) / 100;
export const isRacik = it => Number(it?.racik_no) > 0;

/* Sediaan yang rusak bila digerus/dibuka: salut enterik, lepas lambat/terkendali, dsb. */
export const NO_CRUSH = /(salut ?(?:enterik|enteric)|enteric|enterik|lepas (?:lambat|terkendali)|lepas lambat|retard|extended|sustained|modified[- ]release|delayed[- ]release|\b(?:sr|xr|cr|er|mr|cd)\b)/i;

/* Format takaran: 0,5 → "½", 0,25 → "¼", 1,5 → "1½"; selain itu angka dengan koma desimal */
export function fmtDose(v) {
  const n = num(v);
  if (!Number.isFinite(n)) return '-';
  const whole = Math.trunc(n), frac = Math.round((n - whole) * 100) / 100;
  const f = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[frac];
  if (f) return `${whole || ''}${f}`;
  return String(r2(n)).replace('.', ',');
}

/* Normalisasi & validasi racikan. Mengembalikan { rows, groups, error }.
   rows[i] sejajar dengan items[i]: { racik_no, racik_form, racik_qty, racik_dose, racik_note, qty, unit, signa } (null untuk bukan racik).
   unit hanya terisi untuk komponen cair sirup racik ('mL'); selain itu satuan obat dipakai apa adanya.
   Nomor racikan dirapikan menjadi 1..n sesuai urutan kemunculan. Nilai sediaan/bentuk/signa/catatan diambil dari baris pertama tiap racikan.
   items[i].form (bentuk sediaan obat formularium) dipakai untuk mengenali komponen cair pada sirup racik. */
export function normalizeRacik(items) {
  const order = []; const head = new Map();
  items.forEach((it, i) => { if (isRacik(it)) { const n = Number(it.racik_no); if (!head.has(n)) { head.set(n, i); order.push(n); } } });
  const no = new Map(order.map((n, k) => [n, k + 1]));
  const groups = order.map(n => ({ no: no.get(n), members: [] }));
  const rows = items.map((it, i) => {
    if (!isRacik(it)) return null;
    const n = Number(it.racik_no), h = items[head.get(n)], label = no.get(n);
    const form = RACIK_FORMS[h.racik_form] ? h.racik_form : null;
    const qty = num(h.racik_qty), dose = num(it.racik_dose);
    return { _i: i, racik_no: label, racik_form: form, racik_qty: qty, racik_dose: dose, racik_note: String(h.racik_note ?? '').trim().slice(0, RACIK_NOTE_MAX), signa: String(h.signa ?? '').trim(), name: it.name, liquid: isLiquidForm(it.form) };
  });
  const fail = error => ({ rows: [], groups: [], error });
  const spoon = {};
  for (const r of rows) {
    if (!r) continue;
    const F = RACIK_FORMS[r.racik_form];
    if (!F) return fail(`Bentuk racikan ${r.racik_no} belum dipilih (puyer, kapsul, sirup, atau salep).`);
    if (F.liquid) {
      if (!(r.racik_qty >= RACIK_VOL.min && r.racik_qty <= RACIK_VOL.max)) return fail(`Volume botol racikan ${r.racik_no} tidak valid (${RACIK_VOL.min}–${RACIK_VOL.max} mL).`);
    } else if (!(r.racik_qty > 0) || r.racik_qty > RACIK_MAX_QTY) return fail(`Jumlah ${F.unit} pada racikan ${r.racik_no} tidak valid (1–${RACIK_MAX_QTY}).`);
    if (!(r.racik_dose > 0) || r.racik_dose > RACIK_MAX_DOSE) return fail(`Takaran ${r.name || 'komponen'} pada racikan ${r.racik_no} tidak valid.`);
    if (F.liquid && r.liquid) {
      if (r.racik_dose > RACIK_SPOON_ML) return fail(`Takaran ${r.name || 'komponen cair'} pada racikan ${r.racik_no} melebihi satu sendok takar (${RACIK_SPOON_ML} mL).`);
      spoon[r.racik_no] = r2((spoon[r.racik_no] || 0) + r.racik_dose);
      if (spoon[r.racik_no] > RACIK_SPOON_ML) return fail(`Total komponen cair pada racikan ${r.racik_no} (${String(spoon[r.racik_no]).replace('.', ',')} mL per sendok) melebihi ${RACIK_SPOON_ML} mL. Kurangi takaran komponen cair.`);
    }
    if (!r.signa) return fail(`Aturan pakai racikan ${r.racik_no} wajib diisi.`);
    r.qty = r2(F.liquid ? r.racik_dose * (r.racik_qty / RACIK_SPOON_ML) : r.racik_dose * r.racik_qty);
    if (!(r.qty > 0) || r.qty > 1000) return fail(`Jumlah total ${r.name || 'komponen'} pada racikan ${r.racik_no} tidak valid.`);
    groups[r.racik_no - 1].members.push(r._i);
  }
  return { rows: rows.map(r => r && ({ racik_no: r.racik_no, racik_form: r.racik_form, racik_qty: r.racik_qty, racik_dose: r.racik_dose, racik_note: r.racik_note || null, qty: r.qty, unit: RACIK_FORMS[r.racik_form].liquid && r.liquid ? 'mL' : null, signa: r.signa })), groups, error: null };
}

/* Kekuatan per mL dari teks sediaan cair: "125 mg/5 mL" → 25 mg/mL; "100 mg/mL" → 100 mg/mL; null bila tidak terbaca */
export function strengthPerMl(s) {
  const m = String(s || '').trim().match(/^(\d+(?:[.,]\d+)?)\s*(g|mg|mcg|µg|ug|iu|ui|u|unit)\s*\/\s*(\d+(?:[.,]\d+)?)?\s*(?:ml)\b/i);
  if (!m) return null;
  const vol = m[3] ? num(m[3]) : 1; const u = m[2].toLowerCase();
  if (!(vol > 0)) return null;
  return { value: num(m[1]) / vol, uom: ['iu', 'ui', 'u', 'unit'].includes(u) ? 'U' : u === 'µg' || u === 'ug' ? 'mcg' : u };
}
const SPOON = { sdt: 5, 'sendok teh': 5, cth: 5, sdm: 15, 'sendok makan': 15, sdk: 5, ml: 1, cc: 1 };
/* Signa sirup racik → sendok takar (5 mL) per hari. "3 x 1 sdt" = 3; "3 x 5 ml" = 3; "3 x 1 sdm" = 9; tanpa satuan dianggap sendok takar */
export function takaranPerDay(signa, sig) {
  if (!sig || sig.perDay == null || sig.doseUom) return null;
  const t = String(signa || '').toLowerCase().replace(/½/g, '1/2');
  const m = t.match(/(\d+(?:[.,]\d+)?(?:\/\d+)?)\s*(sendok teh|sendok makan|sdt|sdm|sdk|cth|ml|cc)\b/);
  const per = sig.per != null ? sig.per : sig.freq ? sig.perDay / sig.freq : null;
  if (!m || !sig.freq || per == null) return sig.perDay;
  const v = m[1].includes('/') ? (([x, y]) => num(x) / num(y))(m[1].split('/')) : num(m[1]);
  return sig.freq * ((v * SPOON[m[2]]) / RACIK_SPOON_ML);
}

/* Signa racikan "3 x 1 bungkus" berarti 3 sediaan per hari; dosis harian komponen = sediaan/hari × takaran komponen.
   Sirup racik: sendok takar/hari (lihat takaranPerDay) × takaran komponen per sendok; komponen cair dihitung dari kekuatan per mL (mg) — tanpa kekuatan terbaca tidak dinilai.
   Salep/krim tidak dinilai dosis hariannya. Signa yang sudah bersatuan dosis ("3 x 500 mg") dibiarkan. drug = baris cws.drug (opsional, untuk bentuk & kekuatan). */
export function applyRacikDose(sig, item, drug) {
  const F = RACIK_FORMS[item?.racik_form];
  const dose = num(item?.racik_dose);
  if (!F || !(dose > 0)) return sig;
  if (!F.dose) return { perDay: null, prn: sig.prn, topical: true };
  if (F.liquid) {
    const tk = takaranPerDay(item.signa, sig);
    if (tk == null) return sig;
    const per = sig.per != null && tk === sig.perDay ? sig.per : null;
    if (isLiquidForm(drug?.form ?? item?.form)) {
      const sm = strengthPerMl(drug?.strength ?? item?.strength);
      if (!sm) return { perDay: null, prn: sig.prn, topical: true };
      return { ...sig, perDay: tk * dose * sm.value, per: per != null ? per * dose * sm.value : null, doseUom: sm.uom };
    }
    return { ...sig, perDay: tk * dose, per: per != null ? per * dose : null };
  }
  if (sig.perDay == null || sig.doseUom) return sig;
  return { ...sig, perDay: sig.perDay * dose, per: sig.per != null ? sig.per * dose : sig.per };
}

/* Peringatan khusus racikan. items: [{ idx, name, form, racik_no, racik_form, narcotic }] (idx = indeks di resep) */
export function racikAlerts(items) {
  const out = [];
  const A = (level, code, idx, title, detail) => out.push({ key: `${code}:${idx}`, level, code, idx, title, detail });
  const size = {};
  items.forEach(x => { if (isRacik(x)) size[x.racik_no] = (size[x.racik_no] || 0) + 1; });
  const flagged = new Set(); const sirup = new Set();
  for (const x of items) {
    if (!isRacik(x)) continue;
    const F = RACIK_FORMS[x.racik_form];
    if (F?.dose && !isLiquidForm(x.form) && NO_CRUSH.test(`${x.name} ${x.form || ''}`)) A('danger', 'RACIK_CRUSH', x.idx, `${x.name}: tidak boleh digerus/dibuka dalam racikan`,
      'Sediaan salut enterik atau lepas lambat rusak bila digerus (dosis berlebih sekaligus atau efek hilang). Ganti dengan sediaan biasa atau tulis alasan klinis.');
    if (x.narcotic) A('warn', 'RACIK_NARC', x.idx, `${x.name}: narkotika/psikotropika dalam racikan`, 'Penyiapan perlu penimbangan & pencatatan terpisah serta cek ganda apoteker.');
    if (size[x.racik_no] > RACIK_WARN_COMPONENTS && !flagged.has(x.racik_no)) {
      flagged.add(x.racik_no);
      A('warn', 'RACIK_MANY', x.idx, `Racikan ${x.racik_no}: ${size[x.racik_no]} komponen`, `Lebih dari ${RACIK_WARN_COMPONENTS} komponen menyulitkan homogenitas dan ketepatan dosis. Tinjau apakah tiap komponen perlu.`);
    }
    if (F?.liquid && !sirup.has(x.racik_no)) {
      sirup.add(x.racik_no);
      A('info', 'RACIK_SIRUP', x.idx, `Racikan ${x.racik_no}: sirup racik`, 'Stabilitas campuran dan batas pakai ditentukan apoteker. Pasien diminta mengocok sebelum diminum.');
    }
  }
  return out;
}

/* Kelompokkan item resep untuk tampilan: obat biasa & racikan berurutan sesuai kemunculan pertama */
export function groupItems(items) {
  const out = []; const seen = new Map();
  (items || []).forEach((it, idx) => {
    if (!isRacik(it)) { out.push({ type: 'single', item: it, idx }); return; }
    let g = seen.get(it.racik_no);
    if (!g) { g = { type: 'racik', no: it.racik_no, form: it.racik_form, qty: it.racik_qty, signa: it.signa, note: it.racik_note || '', items: [], idxs: [] }; seen.set(it.racik_no, g); out.push(g); }
    g.items.push(it); g.idxs.push(idx);
  });
  return out;
}
export const nextRacikNo = items => (items || []).reduce((m, it) => Math.max(m, Number(it.racik_no) || 0), 0) + 1;
/* Jenis template dari isinya: obat | racik | campuran | operasi */
export function templateType(items, prep) {
  if (prep?.items?.length) return 'operasi';
  const r = (items || []).filter(isRacik).length;
  return !r ? 'obat' : r === items.length ? 'racik' : 'campuran';
}
/* Ringkasan satu baris: "Racik 1 · puyer · 10 bungkus" */
export const racikLabel = it => `Racik ${it.racik_no} · ${(RACIK_FORMS[it.racik_form]?.label || it.racik_form || '').toLowerCase()} · ${r2(num(it.racik_qty))} ${RACIK_FORMS[it.racik_form]?.unit || ''}`.trim();

/* Bagian non-obat paket operasi: kategori & pembersihan */
export const PREP_CATS = { instrumen: 'Instrumen', alkes: 'Alkes / BMHP', persiapan: 'Persiapan pasien' };
export function cleanPrep(prep, { max = 80 } = {}) {
  if (!prep || typeof prep !== 'object') return null;
  const items = (Array.isArray(prep.items) ? prep.items : []).slice(0, max).map(x => ({
    cat: PREP_CATS[x?.cat] ? x.cat : 'alkes', name: String(x?.name ?? '').trim().slice(0, 200), qty: x?.qty === '' || x?.qty == null ? null : Math.min(9999, Math.max(0, num(x.qty)) || 0) || null,
    unit: String(x?.unit ?? '').trim().slice(0, 20), note: String(x?.note ?? '').trim().slice(0, 200), ...(x?.code ? { code: String(x.code).trim().slice(0, 40) } : {}),
  })).filter(x => x.name);
  if (!items.length) return null;
  return { name: String(prep.name ?? '').trim().slice(0, 120), items };
}
