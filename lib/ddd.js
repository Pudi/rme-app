import 'server-only';
import { q, one } from './db';
import { allergyAlerts } from './allergy-match';
import { patientAlerts, egfrCkdEpi2021 } from './rx-safety';
import { applyRacikDose, racikAlerts, isLiquidForm, strengthPerMl } from './rx-racik';

/* Mesin ATC/DDD (WHO) untuk alert peresepan & evaluasi penggunaan obat (EPO).
   DDD = dosis pemeliharaan rata-rata per hari untuk indikasi utama pada dewasa (WHOCC). DDD BUKAN dosis maksimum:
   rasio terhadap DDD dipakai sebagai sinyal "perlu dicek", sedangkan batas keras memakai dosis maksimum harian (max_daily)
   yang ditetapkan Komite Farmasi & Terapi. Rumus nilai DDD = jumlah × kekuatan ÷ DDD. */
import { ROUTES, UOMS, whoRoute, convert, parseStrength, parseSigna, normU, num } from './signa';
export { ROUTES, UOMS, whoRoute, convert, parseStrength, parseSigna };

export async function settings() {
  return (await one(`SELECT warn_ratio::float, low_ratio::float, adult_age, dup_class, dup_exclude FROM cts_ddd_setting WHERE id = 1`))
    || { warn_ratio: 2, low_ratio: 0, adult_age: 18, dup_class: true, dup_exclude: 'B05,V' };
}

/* Aturan DDD: tabel lokal (KFT) diutamakan, lalu DDD dari indeks WHO hasil impor CTS */
export async function rulesFor(codes) {
  const list = [...new Set(codes.filter(Boolean))];
  if (!list.length) return {};
  const [local, who, names] = await Promise.all([
    q(`SELECT atc_code, route, ddd::float, uom, max_daily::float, note, source FROM cts_atc_ddd WHERE is_active AND atc_code = ANY($1)`, [list]),
    q(`SELECT code AS atc_code, properties->'ddd' AS ddd FROM cts_concepts WHERE system_code = 'ATC' AND code = ANY($1) AND jsonb_typeof(properties->'ddd') = 'array'`, [list]),
    q(`SELECT code, display FROM cts_concepts WHERE system_code = 'ATC' AND code = ANY($1)`, [[...list, ...list.map(c => c.slice(0, 5))]]),
  ]);
  const out = {};
  for (const w of who) for (const x of w.ddd || []) {
    const r = x.route || x.adm_r; if (!r || !(num(x.ddd) > 0)) continue;
    (out[w.atc_code] ||= { routes: {} }).routes[r] = { ddd: num(x.ddd), uom: x.uom, max_daily: null, note: x.note || '', source: 'WHO-impor' };
  }
  for (const r of local) (out[r.atc_code] ||= { routes: {} }).routes[r.route] = { ddd: r.ddd, uom: r.uom, max_daily: r.max_daily, note: r.note, source: r.source };
  const nm = Object.fromEntries(names.map(n => [n.code, n.display]));
  for (const c of list) { (out[c] ||= { routes: {} }).name = nm[c] || null; out[c].className = nm[c.slice(0, 5)] || null; }
  return out;
}

const fmt = v => (v == null ? '—' : Number(v) >= 100 ? String(Math.round(Number(v))) : String(Math.round(Number(v) * 100) / 100).replace('.', ','));
const showAmt = (v, u) => { if (v == null) return '—'; if (u === 'mg' && v >= 1000) return `${fmt(v / 1000)} g`; if (u === 'mcg' && v >= 1000) return `${fmt(v / 1000)} mg`; return `${fmt(v)} ${u}`; };

/* Cek resep. items: [{ drug_id, name, qty, signa, route }] (obat dari formularium dilengkapi dari cws.drug).
   ctx: { age, encounterId, excludeRx, patientId } → { items: [{ idx, atc_code, daily, daily_uom, ddd, ratio, ddd_value, days, perDay }], alerts: [...] }
   Level: danger (wajib alasan) · warn (wajib konfirmasi) · info. */
export async function checkPrescription(rawItems, ctx = {}) {
  const cfg = await settings();
  const ids = rawItems.map(i => i.drug_id).filter(Boolean);
  const drugs = ids.length ? await q(`SELECT id, name, form, strength, unit, route, atc_code, dose_per_unit::float, dose_uom, max_qty::float, high_alert, narcotic FROM cws.drug WHERE id = ANY($1::uuid[])`, [ids]) : [];
  const active = ctx.encounterId ? await q(`SELECT pi.drug_id, pi.name, pi.qty::float, pi.signa, pi.route, pi.racik_form, pi.racik_dose::float, COALESCE(pi.atc_code, d.atc_code) AS atc_code, d.form, d.strength, d.dose_per_unit::float, d.dose_uom, p.number
      FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id LEFT JOIN cws.drug d ON d.id = pi.drug_id
      WHERE p.encounter_id = $1 AND p.status IN ('ordered','verified') AND p.kind <> 'plan' AND ($2::uuid IS NULL OR p.id <> $2::uuid)`, [ctx.encounterId, ctx.excludeRx || null]) : [];
  const enrich = (i, d) => {
    const atc = (d?.atc_code || i.atc_code || '').toUpperCase() || null;
    // v0.99: komponen cair sirup racik dihitung per mL (qty & takaran dalam mL), bukan per sendok/botol
    const liquidRacik = i.racik_form === 'sirup' && isLiquidForm(d?.form ?? i.form);
    const st = liquidRacik ? strengthPerMl(d?.strength || i.strength) : d?.dose_per_unit ? { value: d.dose_per_unit, uom: d.dose_uom || 'mg' } : parseStrength(d?.strength || i.strength);
    const sig = applyRacikDose(parseSigna(i.signa), i, d || i); // v0.98: komponen racikan → dosis harian = sediaan/hari × takaran (v0.99: sirup racik per sendok takar)
    return { ...i, name: d?.name || i.name, atc, st, dUom: sig.doseUom || st?.uom || null, route: whoRoute(d?.route || i.route), sig, max_qty: d?.max_qty || null, drug: d };
  };
  const items = rawItems.map((i, idx) => ({ idx, ...enrich(i, drugs.find(x => x.id === i.drug_id)) }));
  const others = active.map(a => ({ idx: null, ...enrich(a, a.dose_per_unit || a.strength ? a : null), from: a.number }));
  const rules = await rulesFor([...items, ...others].map(x => x.atc));
  const adult = ctx.age == null || ctx.age >= cfg.adult_age;
  const alerts = []; const res = [];
  const A = (level, code, idx, title, detail, extra = {}) => alerts.push({ key: `${code}:${idx ?? 'x'}:${extra.atc || ''}`, level, code, idx, title, detail, ...extra });
  const calc = x => {
    const rule = x.atc && x.route ? rules[x.atc]?.routes?.[x.route] : null;
    const daily = x.sig.perDay == null ? null : x.sig.doseUom ? x.sig.perDay : x.st ? x.sig.perDay * x.st.value : null;
    const dailyR = rule && daily != null ? convert(daily, x.dUom, rule.uom) : null;
    const total = rule && x.st && Number(x.qty) > 0 ? convert(Number(x.qty) * x.st.value, x.st.uom, rule.uom) : null;
    return { rule, daily, dailyR, ratio: dailyR != null ? dailyR / rule.ddd : null, ddd_value: total != null ? total / rule.ddd : null };
  };
  for (const x of items) {
    const c = calc(x); x.c = c;
    res.push({ idx: x.idx, atc_code: x.atc, atc_name: rules[x.atc]?.name || null, route: x.route, perDay: x.sig.perDay, prn: x.sig.prn,
      daily: c.daily, daily_uom: x.dUom, daily_text: c.daily != null ? showAmt(c.daily, x.dUom) : null,
      ddd: c.rule ? c.rule.ddd : null, ddd_uom: c.rule?.uom || null, ddd_text: c.rule ? `${fmt(c.rule.ddd)} ${c.rule.uom}` : null, ddd_source: c.rule?.source || null,
      max_daily: c.rule?.max_daily ?? null, ratio: c.ratio, ddd_value: c.ddd_value, days: x.sig.perDay && !x.sig.doseUom ? Number(x.qty) / x.sig.perDay : null });
    if (!x.drug && !x.atc) continue; // obat racikan/luar formularium tanpa ATC: tidak dinilai
    if (!x.atc) { A('info', 'NO_ATC', x.idx, `${x.name}: belum dipetakan ke kode ATC`, 'Alert DDD tidak dapat dihitung. Lengkapi ATC di Katalog Obat.'); continue; }
    if (x.sig.perDay == null && !x.sig.prn && !x.sig.topical && String(x.signa || '').trim()) A('info', 'SIGNA', x.idx, `${x.name}: frekuensi pada signa tidak terbaca`, 'Tulis seperti "3 x 1", "tiap 8 jam", atau "1-0-1" agar dosis harian dapat dihitung.');
    if (!c.rule && x.route) A('info', 'NO_DDD', x.idx, `${x.name}: DDD ${x.atc} rute ${ROUTES[x.route] || x.route} belum tersedia`, 'Tambahkan di Master ATC › DDD & Alert.');
    if (x.max_qty && Number(x.qty) > x.max_qty && !(x.racik_form === 'sirup' && isLiquidForm(x.drug?.form))) A('warn', 'MAX_QTY', x.idx, `${x.name}: jumlah ${fmt(x.qty)} melebihi batas formularium (${fmt(x.max_qty)} ${x.drug?.unit || ''} per resep)`, 'Sesuaikan jumlah atau beri alasan klinis.');
    if (c.ratio == null) continue;
    if (!adult) { A('info', 'PEDIATRIC', x.idx, `${x.name}: pasien anak (${ctx.age} th)`, `DDD WHO (${fmt(c.rule.ddd)} ${c.rule.uom}/hari) berlaku untuk dewasa. Gunakan dosis per kgBB.`); continue; }
    if (c.rule.max_daily && c.dailyR > c.rule.max_daily) A('danger', 'MAX_DAILY', x.idx, `${x.name}: dosis harian ${showAmt(c.dailyR, c.rule.uom)} melebihi dosis maksimum ${showAmt(c.rule.max_daily, c.rule.uom)}`,
      `Signa "${x.signa}" = ${x.sig.doseUom ? showAmt(x.sig.perDay, x.dUom) : `${fmt(x.sig.perDay)} ${x.drug?.unit || 'satuan'}`}/hari${x.sig.doseUom ? '' : ` × ${showAmt(x.st.value, x.st.uom)}`}. Periksa kembali kekuatan, frekuensi, dan jumlah.`, { atc: x.atc });
    else if (x.sig.once) A('info', 'ONCE', x.idx, `${x.name}: dosis tunggal/loading`, `${showAmt(c.dailyR, c.rule.uom)} satu kali pemberian — tidak dinilai sebagai dosis harian (DDD). Pastikan dosis rumatan ditulis terpisah.`, { atc: x.atc });
    else if (c.ratio >= cfg.warn_ratio) A('warn', 'HIGH_DDD', x.idx, `${x.name}: dosis harian ${fmt(c.ratio)}× DDD WHO`,
      `${showAmt(c.dailyR, c.rule.uom)}/hari, DDD ${fmt(c.rule.ddd)} ${c.rule.uom} (${ROUTES[x.route] || x.route}). Pastikan sesuai indikasi.`, { atc: x.atc });
    else if (cfg.low_ratio > 0 && c.ratio < cfg.low_ratio) A('info', 'LOW_DDD', x.idx, `${x.name}: dosis harian hanya ${fmt(c.ratio)}× DDD`, 'Mungkin subterapeutik untuk indikasi utama dewasa.');
  }
  /* Zat aktif sama (ATC level 5) di beberapa produk/rute → jumlahkan dosis harian; kelas terapi sama (ATC level 4) → duplikasi terapi */
  const excl = String(cfg.dup_exclude || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  const pool = [...items, ...others.map(o => ({ ...o, c: calc(o) }))].filter(x => x.atc && !excl.some(e => x.atc.startsWith(e)));
  const by5 = {}; pool.forEach(x => (by5[x.atc] ||= []).push(x));
  for (const [atc, g] of Object.entries(by5)) {
    if (g.length < 2 || !g.some(x => x.idx != null)) continue;
    const names = [...new Set(g.map(x => (x.from ? `${x.name} (${x.from})` : x.name)))].join(' + ');
    const rs = rules[atc]?.routes || {}; const maxes = Object.values(rs).filter(r => r.max_daily);
    const lim = maxes.length ? maxes.reduce((a, r) => (convert(r.max_daily, r.uom, 'mg') ?? Infinity) < (convert(a.max_daily, a.uom, 'mg') ?? Infinity) ? r : a) : null;
    const sum = g.reduce((s, x) => (x.c?.daily != null && x.dUom ? s + (convert(x.c.daily, x.dUom, lim?.uom || x.dUom) ?? 0) : s), 0);
    if (adult && lim && sum > lim.max_daily) A('danger', 'SUM_MAX', g.find(x => x.idx != null).idx, `Total ${rules[atc]?.name || atc} ${showAmt(sum, lim.uom)}/hari melebihi maksimum ${showAmt(lim.max_daily, lim.uom)}`,
      `Zat aktif sama dari: ${names}. Hentikan salah satu atau sesuaikan dosis.`, { atc });
    else if (new Set(g.map(x => x.drug_id || x.name)).size > 1) A('warn', 'DUP_SUBSTANCE', g.find(x => x.idx != null).idx, `Zat aktif sama: ${rules[atc]?.name || atc}`, `${names}${sum ? ` · total ±${showAmt(sum, lim?.uom || g[0].dUom)}/hari` : ''}.`, { atc });
  }
  if (cfg.dup_class) {
    const by4 = {}; pool.forEach(x => (by4[x.atc.slice(0, 5)] ||= new Map()).set(x.atc, x));
    for (const [cls, m] of Object.entries(by4)) {
      const g = [...m.values()]; if (g.length < 2 || !g.some(x => x.idx != null) || cls.length < 5) continue;
      A('warn', 'DUP_CLASS', g.find(x => x.idx != null).idx, `Duplikasi terapi: ${rules[g[0].atc]?.className || `kelas ${cls}`}`,
        `${g.map(x => `${rules[x.atc]?.name || x.name}${x.from ? ` (resep aktif ${x.from})` : ''}`).join(' + ')} berada pada subkelompok kimia ATC yang sama (${cls}).`, { atc: cls });
    }
  }
  /* v0.98: peringatan khusus racikan (tidak boleh digerus, narkotika, terlalu banyak komponen) */
  alerts.push(...racikAlerts(items.map(x => ({ idx: x.idx, name: x.name, form: x.drug?.form, racik_no: x.racik_no, racik_form: x.racik_form, narcotic: !!x.drug?.narcotic }))));
  /* v0.81.3: obat vs alergi aktif pasien (zat, kelas, reaksi silang) — dinilai juga untuk obat racikan/tanpa ATC */
  if (ctx.patientId) {
    const allergies = await q(`SELECT substance, severity, category, reaction FROM cws.allergy WHERE patient_id = $1 AND status = 'active' AND category <> 'nka'`, [ctx.patientId]);
    alerts.push(...allergyAlerts(items.map(x => ({ idx: x.idx, name: x.name, atc: x.atc, atc_name: rules[x.atc]?.name || null })), allergies));
    /* v0.82.0: kondisi pasien — kehamilan, eGFR, dosis anak per kgBB, lansia, high alert */
    const pc = await patientRxContext(ctx.patientId, ctx.encounterId);
    alerts.push(...patientAlerts(items.map(x => ({ idx: x.idx, name: x.name, atc: x.atc, daily: x.c?.daily ?? null, daily_uom: x.dUom, high_alert: !!x.drug?.high_alert, sig: x.sig })), { ...pc, age: ctx.age ?? pc.age }));
    if (!adult && pc.weight) alerts.forEach(a => { if (a.code === 'PEDIATRIC') a.detail += ` BB terakhir ${pc.weight} kg.`; });
  }
  const rank = { danger: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => rank[a.level] - rank[b.level]);
  return { items: res, alerts, adult, settings: cfg };
}

/* Konteks pasien untuk keselamatan resep (v0.82.0): umur, jenis kelamin, BB terakhir (≤ 30 hari), kreatinin terakhir (≤ 90 hari) → eGFR,
   diagnosa CKD stadium 4/5 sebagai cadangan bila belum ada kreatinin, dan status hamil (diagnosa kode O aktif atau konteks maternal EWS). */
export async function patientRxContext(patientId, encounterId) {
  const [p, w, cr, dx, mat] = await Promise.all([
    one(`SELECT birth_date, gender_code FROM reg.patient WHERE patient_id = $1`, [patientId]),
    one(`SELECT weight::float FROM cws.vital_sign WHERE patient_id = $1 AND status = 'final' AND weight IS NOT NULL AND measured_at > now() - interval '30 days' ORDER BY measured_at DESC LIMIT 1`, [patientId]).catch(() => null),
    one(`SELECT r.value_num::float AS v, COALESCE(r.validated_at, r.created_at) AS at FROM cws.result r JOIN cws.service_order_item i ON i.id = r.item_id JOIN cws.service_order o ON o.id = r.order_id
      WHERE o.patient_id = $1 AND i.service_code = 'PK-CREA' AND r.status IN ('final','amended') AND r.value_num IS NOT NULL AND COALESCE(r.validated_at, r.created_at) > now() - interval '90 days'
      ORDER BY COALESCE(r.validated_at, r.created_at) DESC LIMIT 1`, [patientId]).catch(() => null),
    q(`SELECT code FROM cws.diagnosis WHERE patient_id = $1 AND status = 'active' AND (code LIKE 'N18.%' OR (encounter_id = $2 AND code LIKE 'O%'))`, [patientId, encounterId || null]).catch(() => []),
    encounterId ? one(`SELECT maternal_phase FROM ews.patient_context WHERE encounter_id = $1`, [encounterId]).catch(() => null) : null,
  ]);
  const birth = p?.birth_date ? new Date(p.birth_date) : null;
  const age = birth ? Math.floor((Date.now() - birth.getTime()) / (365.25 * 864e5)) : null;
  let egfr = null, egfr_src = null;
  if (cr?.v) { egfr = egfrCkdEpi2021(cr.v, age, p?.gender_code); if (egfr != null) egfr_src = `kreatinin ${String(cr.v).replace('.', ',')} mg/dL (CKD-EPI 2021)`; }
  if (egfr == null) {
    const ckd = dx.map(d => d.code).find(c => /^N18\.[45]/.test(c));
    if (ckd) { egfr = ckd.startsWith('N18.5') ? 14 : 29; egfr_src = `diagnosa ${ckd} (perkiraan, belum ada kreatinin)`; }
  }
  const odx = dx.find(d => d.code.startsWith('O'));
  const pregnant = p?.gender_code === 'female' && (mat?.maternal_phase === 'ANTENATAL' || mat?.maternal_phase === 'INTRAPARTUM' || (odx && !/^O(8[5-9]|9[0-2])/.test(odx.code)))
    ? (mat?.maternal_phase ? `status maternal ${mat.maternal_phase.toLowerCase()}` : `diagnosa ${odx.code}`) : null;
  return { age, sex: p?.gender_code || null, weight: w?.weight || null, egfr, egfr_src, pregnant };
}

/* ---------- Master DDD (Klasifikasi ATC › DDD & Alert) ---------- */
export class DddError extends Error { constructor(m, status = 400, extra = {}) { super(m); this.status = status; this.extra = extra; } }
export async function listRules({ q: s = '' } = {}) {
  const t = String(s || '').trim().toLowerCase();
  const [rules, who] = await Promise.all([
    q(`SELECT r.atc_code, r.route, r.ddd::float, r.uom, r.max_daily::float, r.note, r.source, r.is_active, r.updated_at, u.nama AS updated_by_name, c.display AS name,
        (SELECT display FROM cts_concepts k WHERE k.system_code = 'ATC' AND k.code = left(r.atc_code, 3)) AS group2,
        (SELECT COUNT(*)::int FROM cws.drug d WHERE d.atc_code = r.atc_code AND d.is_active) AS drugs
      FROM cts_atc_ddd r LEFT JOIN cts_concepts c ON c.system_code = 'ATC' AND c.code = r.atc_code LEFT JOIN users u ON u.id = r.updated_by
      WHERE ($1 = '' OR lower(r.atc_code) LIKE $1 || '%' OR lower(COALESCE(c.display, '')) LIKE '%' || $1 || '%') ORDER BY r.atc_code, r.route LIMIT 400`, [t]),
    q(`SELECT c.code AS atc_code, c.display AS name, x->>'route' AS route, x->>'ddd' AS ddd, x->>'uom' AS uom, COALESCE(x->>'note', '') AS note
      FROM cts_concepts c, jsonb_array_elements(CASE WHEN jsonb_typeof(c.properties->'ddd') = 'array' THEN c.properties->'ddd' ELSE '[]' END) x
      WHERE c.system_code = 'ATC' AND ($1 = '' OR lower(c.code) LIKE $1 || '%' OR lower(c.display) LIKE '%' || $1 || '%')
        AND NOT EXISTS (SELECT 1 FROM cts_atc_ddd r WHERE r.atc_code = c.code AND r.route = x->>'route') ORDER BY 1 LIMIT 200`, [t]),
  ]);
  const unmapped = await one(`SELECT COUNT(*) FILTER (WHERE atc_code IS NULL)::int AS no_atc, COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE atc_code IS NOT NULL AND NOT EXISTS (SELECT 1 FROM cts_atc_ddd r WHERE r.atc_code = d.atc_code))::int AS no_ddd FROM cws.drug d WHERE is_active`);
  return { rules, who: who.map(w => ({ ...w, ddd: num(w.ddd), source: 'WHO-impor' })), settings: await settings(), drugs: unmapped, routes: ROUTES, uoms: UOMS };
}
export async function saveRule(user, b) {
  const atc = String(b.atc_code || '').toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]\d\d[A-Z][A-Z]\d\d$/.test(atc)) throw new DddError('Kode ATC harus level 5 (7 karakter), mis. N02BE01.', 400, { field: 'atc_code' });
  if (!ROUTES[b.route]) throw new DddError('Pilih rute pemberian.', 400, { field: 'route' });
  const ddd = num(b.ddd), max = b.max_daily === '' || b.max_daily == null ? null : num(b.max_daily);
  if (!(ddd > 0)) throw new DddError('Nilai DDD harus angka positif.', 400, { field: 'ddd' });
  if (!UOMS.includes(b.uom)) throw new DddError('Pilih satuan DDD.', 400, { field: 'uom' });
  if (max != null && !(max > 0)) throw new DddError('Dosis maksimum harus angka positif.', 400, { field: 'max_daily' });
  if (max != null && max < ddd) throw new DddError('Dosis maksimum harian tidak boleh lebih kecil dari DDD.', 400, { field: 'max_daily' });
  const src = ['WHO', 'KFT', 'RS'].includes(b.source) ? b.source : 'KFT';
  if (b.orig_route && b.orig_route !== b.route) await q(`DELETE FROM cts_atc_ddd WHERE atc_code = $1 AND route = $2`, [atc, b.orig_route]);
  await q(`INSERT INTO cts_atc_ddd (atc_code, route, ddd, uom, max_daily, note, source, is_active, updated_by, updated_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9, now())
    ON CONFLICT (atc_code, route) DO UPDATE SET ddd = EXCLUDED.ddd, uom = EXCLUDED.uom, max_daily = EXCLUDED.max_daily, note = EXCLUDED.note, source = EXCLUDED.source,
      is_active = EXCLUDED.is_active, updated_by = EXCLUDED.updated_by, updated_at = now()`,
  [atc, b.route, ddd, b.uom, max, String(b.note || '').slice(0, 300), src, b.is_active !== false, user.id]);
  return { ok: true };
}
export async function deleteRule(atc, route) { await q(`DELETE FROM cts_atc_ddd WHERE atc_code = $1 AND route = $2`, [atc, route]); return { ok: true }; }
export async function saveSettings(user, b) {
  const w = num(b.warn_ratio), l = num(b.low_ratio ?? 0), age = Math.round(num(b.adult_age));
  if (!(w >= 1 && w <= 10)) throw new DddError('Ambang peringatan harus 1–10 × DDD.', 400, { field: 'warn_ratio' });
  if (!(l >= 0 && l < 1)) throw new DddError('Ambang dosis rendah harus 0–0,99 × DDD (0 = nonaktif).', 400, { field: 'low_ratio' });
  if (!(age >= 12 && age <= 21)) throw new DddError('Usia dewasa 12–21 tahun.', 400, { field: 'adult_age' });
  await q(`UPDATE cts_ddd_setting SET warn_ratio = $1, low_ratio = $2, adult_age = $3, dup_class = $4, dup_exclude = $5, updated_by = $6, updated_at = now() WHERE id = 1`,
    [w, l, age, b.dup_class !== false, String(b.dup_exclude || '').toUpperCase().replace(/[^A-Z0-9,]/g, '').slice(0, 200), user.id]);
  return { ok: true };
}
/* Evaluasi penggunaan obat (EPO) metode ATC/DDD: total DDD per zat, DU90%, DDD/1000 kunjungan & DDD/100 hari-rawat (perkiraan) */
export async function usage({ from, to } = {}) {
  const f = /^\d{4}-\d{2}-\d{2}$/.test(from || '') ? from : new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
  const t = /^\d{4}-\d{2}-\d{2}$/.test(to || '') ? to : new Date().toISOString().slice(0, 10);
  const rows = await q(`SELECT pi.atc_code, c.display AS name, left(pi.atc_code, 3) AS l2, c2.display AS l2_name, SUM(pi.ddd_value)::float AS ddd, COUNT(*)::int AS items,
      COUNT(DISTINCT p.patient_id)::int AS patients, COUNT(*) FILTER (WHERE pi.ddd_alerts IS NOT NULL)::int AS alerts
    FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id
      LEFT JOIN cts_concepts c ON c.system_code = 'ATC' AND c.code = pi.atc_code LEFT JOIN cts_concepts c2 ON c2.system_code = 'ATC' AND c2.code = left(pi.atc_code, 3)
    WHERE p.status <> 'cancelled' AND p.kind <> 'plan' AND pi.atc_code IS NOT NULL AND p.created_at >= $1::date AND p.created_at < $2::date + 1
    GROUP BY 1, 2, 3, 4 ORDER BY ddd DESC NULLS LAST`, [f, t]);
  const tot = await one(`SELECT COUNT(DISTINCT p.encounter_id)::int AS enc, COUNT(*)::int AS items, COUNT(*) FILTER (WHERE pi.atc_code IS NULL)::int AS no_atc,
      COUNT(*) FILTER (WHERE pi.ddd_alerts IS NOT NULL)::int AS alerts, COUNT(DISTINCT p.id) FILTER (WHERE p.ddd_override_reason IS NOT NULL)::int AS overrides
    FROM cws.prescription_item pi JOIN cws.prescription p ON p.id = pi.prescription_id WHERE p.status <> 'cancelled' AND p.kind <> 'plan' AND p.created_at >= $1::date AND p.created_at < $2::date + 1`, [f, t]);
  const bd = await one(`SELECT COALESCE(SUM(EXTRACT(EPOCH FROM (LEAST(COALESCE(a.ended_at, now()), $2::date + 1) - GREATEST(a.started_at, $1::date))) / 86400), 0)::float AS days
    FROM rwm.assignment a WHERE a.started_at < $2::date + 1 AND COALESCE(a.ended_at, now()) > $1::date`, [f, t]).catch(() => ({ days: 0 }));
  const total = rows.reduce((s, r) => s + (r.ddd || 0), 0); let cum = 0;
  const out = rows.map(r => { const share = total ? (r.ddd || 0) / total : 0; const du90 = cum < 0.9; cum += share; return { ...r, share, cum, du90 }; });
  const l2 = {}; out.forEach(r => { const k = r.l2 || '?'; (l2[k] ||= { code: k, name: r.l2_name, ddd: 0 }).ddd += r.ddd || 0; });
  return { from: f, to: t, rows: out, totalDdd: total, encounters: tot.enc, items: tot.items, noAtc: tot.no_atc, alerts: tot.alerts, overrides: tot.overrides,
    bedDays: Math.round(bd?.days || 0), du90Count: out.filter(r => r.du90).length, byL2: Object.values(l2).sort((a, b) => b.ddd - a.ddd) };
}
