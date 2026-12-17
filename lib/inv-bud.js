/* SIM-Farmasi — lembar kerja sitostatika: hitung-ulang independen BSA/dosis dan usulan BUD (beyond-use date) racikan (v0.107.0). Logika murni (tanpa DB) agar dapat diuji.
   Hitung-ulang = pemeriksaan kedua apoteker terhadap angka yang sudah disimpan modul Onkologi (tidak menggantikannya).
   BUD = yang paling awal dari: (a) batas kategori USP <797>/<800> menurut fasilitas peracikan, (b) stabilitas fisikokimia tiap komponen pada suhu simpan yang dipilih.
   TABEL STABILITAS DI BAWAH ADALAH CONTOH AWAL YANG SENGAJA KONSERVATIF dan WAJIB diverifikasi apoteker onkologi/KFT terhadap label produk & literatur terkini
   (konsentrasi, pelarut, kantong/wadah, perlindungan cahaya memengaruhi stabilitas). Obat yang tidak ada di tabel → usulan memakai batas USP terendah + peringatan. */

/* Batas BUD menurut USP <797> (2023): Kategori 1 (BSC di area tidak terpisah) 12 jam suhu kamar / 24 jam lemari es;
   Kategori 2 (ruang bersih, proses aseptik, tanpa uji sterilitas) 4 hari suhu kamar / 10 hari lemari es. Pengaturan fasilitas: inv.setting.bud_facility */
export const USP_CAPS = { cat1: { RT: 12, FRIDGE: 24, label: 'Kategori 1 (BSC di area tidak terpisah)' }, cat2: { RT: 96, FRIDGE: 240, label: 'Kategori 2 (ruang bersih, aseptik)' } };

/* rt / fridge = jam stabil pada suhu kamar (≤25 °C) / lemari es (2–8 °C); null = TIDAK boleh disimpan pada suhu itu; light = wajib terlindung cahaya */
export const STABILITY = [
  { key: 'cisplatin', re: /cisplatin/i, rt: 24, fridge: null, light: true, note: 'Jangan disimpan di lemari es (mengendap); pelarut harus mengandung klorida.' },
  { key: 'carboplatin', re: /carboplatin|karboplatin/i, rt: 8, fridge: 24, light: false, note: 'Hindari alat/jarum beraluminium.' },
  { key: 'oxaliplatin', re: /oxaliplatin|oksaliplatin/i, rt: 6, fridge: 24, light: false, note: 'Hanya dilarutkan dalam dekstrosa 5 % (bukan NaCl).' },
  { key: 'paclitaxel', re: /paclitaxel|paklitaksel/i, rt: 24, fridge: 24, light: false, note: 'Wadah non-PVC dan filter in-line 0,22 µm.' },
  { key: 'docetaxel', re: /docetaxel|dosetaksel/i, rt: 4, fridge: 24, light: true, note: 'Wadah non-PVC; konsentrasi akhir 0,3–0,74 mg/mL.' },
  { key: 'doxorubicin', re: /doxorubicin|doksorubisin|adriamycin/i, rt: 24, fridge: 48, light: true, note: '' },
  { key: 'epirubicin', re: /epirubicin|epirubisin/i, rt: 24, fridge: 48, light: true, note: '' },
  { key: 'cyclophosphamide', re: /cyclophosphamide|siklofosfamid/i, rt: 24, fridge: 72, light: false, note: '' },
  { key: 'fluorouracil', re: /fluorouracil|5-?fu\b|5 fu\b/i, rt: 48, fridge: 168, light: true, note: 'Jangan didinginkan pada konsentrasi pekat (mengkristal).' },
  { key: 'gemcitabine', re: /gemcitabine|gemsitabin/i, rt: 24, fridge: null, light: false, note: 'Jangan didinginkan (mengkristal).' },
  { key: 'vincristine', re: /vincristine|vinkristin/i, rt: 8, fridge: 24, light: true, note: 'HANYA intravena — siapkan dalam kantong minibag, bukan semprit (risiko fatal bila intratekal).' },
];
const matchStab = name => STABILITY.find(s => s.re.test(String(name || ''))) || null;

/* components: [{ name, kind }] (kind 'sitostatika' | 'pelarut' | 'infus' — pelarut/infus tidak membatasi). storage: 'RT' | 'FRIDGE'.
   → { ok, hours, bud, limiting, usp, known: [...], unknown: [...], blocked: [...], light, notes } */
export function budCalc({ components = [], storage = 'RT', facility = 'cat1', prepared_at = new Date() }) {
  const caps = USP_CAPS[facility] || USP_CAPS.cat1;
  const st = storage === 'FRIDGE' ? 'FRIDGE' : 'RT';
  let hours = caps[st], limiting = `USP ${caps.label}`;
  const known = [], unknown = [], blocked = [], notes = [];
  let light = false;
  for (const c of components.filter(x => x.kind === 'sitostatika' || x.kind === undefined)) {
    const s = matchStab(c.name);
    if (!s) { unknown.push(c.name); continue; }
    const lim = st === 'RT' ? s.rt : s.fridge;
    if (s.light) light = true;
    if (s.note) notes.push(`${c.name}: ${s.note}`);
    if (lim == null) { blocked.push(c.name); continue; }
    known.push({ name: c.name, hours: lim });
    if (lim < hours) { hours = lim; limiting = c.name; }
  }
  const t0 = prepared_at instanceof Date ? prepared_at : new Date(prepared_at);
  const bud = new Date(t0.getTime() + hours * 3600000);
  return { ok: blocked.length === 0, hours, bud, limiting, usp: caps[st], known, unknown, blocked, light, notes,
    warning: blocked.length ? `${blocked.join(', ')} tidak boleh disimpan pada ${st === 'RT' ? 'suhu kamar' : 'lemari es'} — pilih suhu simpan lain.` : unknown.length ? `Tidak ada data stabilitas untuk ${unknown.join(', ')} — usulan hanya memakai batas USP; isi BUD sesuai literatur/label produk.` : '' };
}

/* ---------- Hitung-ulang BSA & dosis ---------- */
const r2 = n => Math.round(n * 100) / 100, r3 = n => Math.round(n * 1000) / 1000;
export const bsaMosteller = (w, h) => (w > 0 && h > 0 ? Math.sqrt((w * h) / 3600) : null);
export const bsaDubois = (w, h) => (w > 0 && h > 0 ? 0.007184 * w ** 0.425 * h ** 0.725 : null);

/* s = sesi onko (weight, height, bsa, crcl) + bsa_formula protokol; doses = onko.session_dose; cfg = { bsa_cap, dose_tolerance_pct } */
export function buildWorksheet({ s, doses = [], cfg = {} }) {
  const w = Number(s.weight), h = Number(s.height), used = s.bsa != null ? Number(s.bsa) : null;
  const mos = bsaMosteller(w, h), dub = bsaDubois(w, h), cap = Number(cfg.bsa_cap) > 0 ? Number(cfg.bsa_cap) : null;
  const formula = s.bsa_formula === 'dubois' ? 'dubois' : 'mosteller';
  const raw = formula === 'dubois' ? dub : mos;
  const expected = raw == null ? null : r3(cap && raw > cap ? cap : raw);
  const diff = used != null && expected ? Math.abs(used - expected) / expected * 100 : null;
  const tol = Number(cfg.dose_tolerance_pct) > 0 ? Number(cfg.dose_tolerance_pct) : 5;
  const rows = doses.map(d => {
    const dose = Number(d.dose), pct = Number(d.pct ?? 100);
    let calc = null;
    if (d.basis === 'm2') calc = used ? dose * used : null;
    else if (d.basis === 'kg') calc = w ? dose * w : null;
    else if (d.basis === 'auc') calc = s.crcl ? dose * (Number(s.crcl) + 25) : null;
    else calc = dose;
    const stored = Number(d.calc_dose), final = Number(d.final_dose);
    const calcDiff = calc != null && stored ? Math.abs(calc - stored) / stored * 100 : null;
    const expFinal = stored ? stored * pct / 100 : null;
    const finDiff = expFinal ? Math.abs(final - expFinal) / expFinal * 100 : null;
    const issues = [];
    if (calc == null) issues.push('data untuk hitung-ulang tidak lengkap');
    // 1 % toleransi pembulatan; selisih lebih besar berarti angka tersimpan tidak sama dengan rumusnya (atau dibatasi dosis maksimum protokol)
    else if (calcDiff > 1) issues.push(`hitung-ulang ${r2(calc)} ${d.unit} ≠ tersimpan ${r2(stored)} (selisih ${r2(calcDiff)} %; mungkin dibatasi dosis maksimum)`);
    if (finDiff != null && finDiff > tol) issues.push(`dosis final menyimpang ${r2(finDiff)} % dari dosis terhitung × ${pct} % (batas ${tol} %)`);
    return { id: d.id, name: d.name, phase: d.phase, basis: d.basis, dose, unit: d.unit, pct, calc: calc == null ? null : r2(calc), stored: r2(stored), final: r2(final), calc_diff_pct: calcDiff == null ? null : r2(calcDiff), final_diff_pct: finDiff == null ? null : r2(finDiff), ok: issues.length === 0, issues };
  });
  const bsaOk = diff == null ? null : diff <= 1;
  return { bsa: { weight: w || null, height: h || null, mosteller: mos == null ? null : r3(mos), dubois: dub == null ? null : r3(dub), formula, cap, expected, used, diff_pct: diff == null ? null : r2(diff), ok: bsaOk,
    formula_gap_pct: mos && dub ? r2(Math.abs(mos - dub) / mos * 100) : null }, doses: rows, tolerance: tol, ok: bsaOk !== false && rows.every(x => x.ok) };
}
