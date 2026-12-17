/* Mesin biaya berjalan (murni — tanpa DB/browser; aman diimpor server, klien, dan uji).
   Masukan: data episode yang SUDAH ADA di modul lain (bed, EHR, order penunjang, ICU, resep) + buku harga (Master Tarif + harga barang).
   Keluaran: baris biaya (turunan + manual), total, dan daftar yang belum bertarif.
   Semua angka rupiah dihitung deterministik di sini (tidak ada perhitungan oleh AI/LLM). */

export const CATS = {
  AKOMODASI: ['Akomodasi', 'ak'], DOKTER: ['Visite & pemeriksaan', 'dr'], TINDAKAN: ['Tindakan', 'td'],
  PENUNJANG: ['Penunjang (lab/radiologi)', 'pj'], OBAT: ['Obat & BMHP', 'ob'], LAIN: ['Lain-lain', 'ln'],
};
export const CAT_KEYS = Object.keys(CATS);
export const KINDS = { TINDAKAN: 'Tindakan (Master Tarif)', LAYANAN: 'Layanan (Master Tarif)', OBAT: 'Obat', ALKES: 'Alkes / BMHP', LAINNYA: 'Lain-lain (manual)' };
export const GOODS_KINDS = { OBAT: 'Obat', ALKES: 'Alkes', BHP: 'BHP / BMHP' };
export const SRC = {
  AKOMODASI: 'Bed Management', VISITE: 'Jadwal visite DPJP', KUNJUNGAN: 'Pendaftaran', TINDAKAN: 'EHR › Diagnosa & Tindakan', PENUNJANG: 'EHR › Order penunjang',
  VENTILASI: 'Observasi Intensif', RESEP: 'Farmasi (resep diserahkan)', MANUAL: 'Entri petugas',
};

export const jkDate = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d ? new Date(d) : new Date());
export const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
export const rupiah = v => `Rp${Math.round(Number(v) || 0).toLocaleString('id-ID')}`;
export const rupiahShort = v => {
  const n = Math.abs(Number(v) || 0), s = Number(v) < 0 ? '-' : '';
  if (n >= 1e9) return `${s}Rp${(n / 1e9).toLocaleString('id-ID', { maximumFractionDigits: 2 })} M`;
  if (n >= 1e6) return `${s}Rp${(n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 })} jt`;
  if (n >= 1e3) return `${s}Rp${(n / 1e3).toLocaleString('id-ID', { maximumFractionDigits: 0 })} rb`;
  return `${s}Rp${Math.round(n)}`;
};
const r2 = n => Math.round((Number(n) || 0) * 100) / 100;

/* Cakupan tarif menurut penjamin: kode payer registrasi → payer_scope di daftar tarif (UMUM sebagai cadangan) */
export const payerScope = code => ({ UMUM: 'UMUM', BPJS: 'BPJS', ASURANSI: 'ASURANSI', PERUSAHAAN: 'PERUSAHAAN', KSO: 'PERUSAHAAN' }[String(code || '').toUpperCase()] || 'UMUM');

/* Hari akomodasi per penempatan bed: hitungan tengah malam (sama dengan LOS di MPP).
   Total semua segmen = LOS episode; bila nol (masuk-pulang hari yang sama) segmen terakhir dihitung 1 hari. */
export function accommodationDays(assignments, today = jkDate()) {
  const segs = assignments.filter(a => a.care_type !== 'igd' && a.end_reason !== 'cancel')
    .sort((a, b) => new Date(a.started_at) - new Date(b.started_at))
    .map(a => ({ ...a, days: Math.max(0, dayDiff(jkDate(a.started_at), a.ended_at ? jkDate(a.ended_at) : today)) }));
  if (segs.length && segs.every(s => s.days === 0)) segs[segs.length - 1].days = 1;
  return segs;
}

/* Penempatan bed non-IGD yang sudah dimulai pada waktu ts → kelas ruang & pengaturan layanan saat itu */
function contextAt(enc, assignments, ts) {
  const t = ts ? new Date(ts).getTime() : Date.now();
  const ri = assignments.filter(a => a.care_type !== 'igd' && a.end_reason !== 'cancel').sort((a, b) => new Date(a.started_at) - new Date(b.started_at));
  const at = ri.filter(a => new Date(a.started_at).getTime() <= t).pop() || null;
  if (at) return { setting: 'RI', klass: at.class_code || 'NONE' };
  return { setting: enc.encounter_class === 'EMER' ? 'IGD' : 'RJ', klass: 'NONE' };
}

/* Harga satu item tarif untuk tanggal & kelas tertentu → { unit_price, class_used, schedule, estimate } | null */
function priced(book, type, code, date, scope, classes, cito) {
  const t = book.tariff(type, code, date, scope, classes);
  if (!t) return null;
  const meta = book.meta(type, code);
  const bump = cito && type === 'TINDAKAN' && meta?.cito_allowed !== false ? 1 + (book.cito_pct || 0) / 100 : 1;
  return { unit_price: r2(t.total * bump), class_used: t.class_used, schedule: t.schedule_code, estimate: t.estimate, meta };
}

/* Susun baris biaya satu episode.
   ctx: { enc, today, assignments, procs, orders, resp, rx, manual, exclusions(Set), settings, book } → { lines } */
export function buildLines(ctx) {
  const { enc, assignments = [], procs = [], orders = [], resp = [], rx = [], manual = [], settings: s, book } = ctx;
  const today = ctx.today || jkDate();
  const excl = ctx.exclusions instanceof Map ? ctx.exclusions : new Map([...(ctx.exclusions || [])].map(k => [k, '']));
  const scope = payerScope(enc.payer_code);
  const classes = (k) => [...new Set([k || 'NONE', 'NONE', s.base_class])];
  const lines = [];
  const add = l => { const ex = excl.get(l.key); lines.push({ qty: 1, unit: '', manual: false, excluded: excl.has(l.key), excluded_reason: ex || null, ...l, amount: l.unit_price == null ? null : r2(l.qty * l.unit_price) }); };
  const tarifLine = ({ key, src, cat, type, code, date, qty, klass, name, note, cito = false }) => {
    const p = priced(book, type, code, date, scope, classes(klass), cito);
    const meta = p?.meta || book.meta(type, code);
    add({ key, src, cat, date, name: name || meta?.name || code, item_code: code, qty, unit: meta ? unitLabel(meta.charge_unit) : '', unit_price: p?.unit_price ?? null,
      class_used: p?.class_used || null, estimate: !!p?.estimate, schedule: p?.schedule || null, note: p ? note || '' : [note, 'Belum ada tarif untuk item ini di Master Tarif'].filter(Boolean).join(' · '), cito: !!(cito && p) });
  };

  // 1) Akomodasi per penempatan bed (Bed Management)
  if (s.auto.akomodasi) {
    for (const a of accommodationDays(assignments, today)) {
      if (!a.days) continue;
      const code = s.accommodation[a.care_type] || s.accommodation.inpatient;
      tarifLine({ key: `AKM:${a.assignment_id}`, src: 'AKOMODASI', cat: 'AKOMODASI', type: 'LAYANAN', code, date: jkDate(a.started_at), qty: a.days, klass: a.class_code,
        name: `Akomodasi ${a.ward_name || ''}${a.bed_label ? ` · ${a.bed_label}` : ''}`.trim(), note: a.class_code && a.class_code !== 'NONE' ? `Kelas ${a.class_code}` : '' });
    }
  }
  const stay = accommodationDays(assignments, today);
  const los = stay.reduce((n, x) => n + x.days, 0);
  const lastKlass = stay.length ? stay[stay.length - 1].class_code : 'NONE';

  // 2) Visite DPJP per hari rawat inap
  if (s.auto.visite && los > 0 && s.visite_item) {
    tarifLine({ key: `VIS:${enc.encounter_id}`, src: 'VISITE', cat: 'DOKTER', type: 'TINDAKAN', code: s.visite_item, date: jkDate(stay[0].started_at), qty: los, klass: lastKlass, name: 'Visite dokter DPJP', note: `${los} hari rawat` });
  }

  // 3) Pemeriksaan dokter per kunjungan (rawat jalan / IGD)
  if (s.auto.kunjungan) {
    const date = jkDate(enc.period_start || enc.arrival_at || enc.registered_at || enc.created_at);
    if (enc.encounter_class === 'EMER' && s.igd_item) {
      const svc = book.clinicService(enc.service_type_code);
      if (svc && book.tariff('LAYANAN', svc.code, date, scope, ['NONE'])) tarifLine({ key: `KUN:${enc.encounter_id}`, src: 'KUNJUNGAN', cat: 'DOKTER', type: 'LAYANAN', code: svc.code, date, qty: 1, klass: 'NONE', name: svc.name });
      else tarifLine({ key: `KUN:${enc.encounter_id}`, src: 'KUNJUNGAN', cat: 'DOKTER', type: 'TINDAKAN', code: s.igd_item, date, qty: 1, klass: 'NONE' });
    } else if (enc.encounter_class === 'AMB' && s.rj_item) {
      const svc = book.clinicService(enc.service_type_code);
      if (svc && book.tariff('LAYANAN', svc.code, date, scope, ['NONE'])) tarifLine({ key: `KUN:${enc.encounter_id}`, src: 'KUNJUNGAN', cat: 'DOKTER', type: 'LAYANAN', code: svc.code, date, qty: 1, klass: 'NONE', name: svc.name });
      else tarifLine({ key: `KUN:${enc.encounter_id}`, src: 'KUNJUNGAN', cat: 'DOKTER', type: 'TINDAKAN', code: s.rj_item, date, qty: 1, klass: 'NONE' });
    }
  }

  // 4) Tindakan di EHR (ICD-9-CM) → tindakan di Master Tarif. Kode ventilator/NIV/HFNC dihitung dari durasi di Observasi Intensif (tanpa ganda).
  const ventCodes = new Set(Object.values(s.vent_items || {}));
  if (s.auto.tindakan) {
    for (const d of procs) {
      const ctx2 = contextAt(enc, assignments, d.created_at);
      const m = book.procByIcd9(d.code, ctx2.setting);
      const key = `TDK:${d.id}`;
      if (!m) { add({ key, src: 'TINDAKAN', cat: 'TINDAKAN', date: jkDate(d.created_at), name: d.display || d.code, item_code: d.code, qty: 1, unit: 'tindakan', unit_price: null, note: `ICD-9-CM ${d.code} belum dipetakan ke tindakan di Master Tarif`, unmapped: true }); continue; }
      if (s.auto.ventilasi && ventCodes.has(m.proc.code)) continue;
      const note = [`ICD-9-CM ${d.code}`, m.ambiguous > 1 ? `cocok ${m.ambiguous} tindakan — periksa` : '', m.settingMismatch ? 'setting layanan tidak sesuai master' : ''].filter(Boolean).join(' · ');
      tarifLine({ key, src: 'TINDAKAN', cat: 'TINDAKAN', type: 'TINDAKAN', code: m.proc.code, date: jkDate(d.created_at), qty: 1, klass: ctx2.klass, note });
      if (m.ambiguous > 1 || m.settingMismatch) lines[lines.length - 1].check = true;
    }
  }

  // 5) Ventilator / NIV / HFNC per hari (Observasi Intensif)
  if (s.auto.ventilasi) {
    for (const r of resp) {
      const code = s.vent_items?.[r.kind];
      if (!code) continue;
      const hours = Math.max(0, (new Date(r.end_at || Date.now()) - new Date(r.start_at)) / 3600000);
      const days = Math.max(1, Math.ceil(hours / 24));
      const ctx2 = contextAt(enc, assignments, r.start_at);
      tarifLine({ key: `VEN:${r.id}`, src: 'VENTILASI', cat: 'TINDAKAN', type: 'TINDAKAN', code, date: jkDate(r.start_at), qty: days, klass: ctx2.klass, note: `${Math.round(hours)} jam${r.end_at ? '' : ' (masih terpasang)'}` });
    }
  }

  // 6) Pemeriksaan penunjang (lab/radiologi) yang sudah diterima/diproses unit
  if (s.auto.penunjang) {
    for (const o of orders) {
      const map = book.serviceMap(o.service_code);
      const date = jkDate(o.ordered_at), ctx2 = contextAt(enc, assignments, o.ordered_at);
      const key = `PNJ:${o.item_id}`;
      if (!map) { add({ key, src: 'PENUNJANG', cat: 'PENUNJANG', date, name: o.name, item_code: o.service_code, qty: 1, unit: 'pemeriksaan', unit_price: null, note: 'Belum dipetakan ke Master Tarif', unmapped: true, map_key: o.service_code }); continue; }
      tarifLine({ key, src: 'PENUNJANG', cat: 'PENUNJANG', type: map.item_type, code: map.item_code, date, qty: 1, klass: ctx2.klass, name: o.name, note: o.priority !== 'routine' ? `Prioritas ${o.priority}` : '' });
    }
  }

  // 7) Obat & BMHP dari resep yang sudah diserahkan Farmasi — harga dari tab "Harga Obat & BHP"
  if (s.auto.resep) {
    for (const r of rx) {
      const date = jkDate(r.dispensed_at || r.created_at), key = `RSP:${r.item_id}`;
      const g = r.drug_code ? book.goods('OBAT', r.drug_code, date) : null;
      add({ key, src: 'RESEP', cat: 'OBAT', date, name: r.name, item_code: r.drug_code || null, qty: Number(r.qty), unit: r.unit || '', unit_price: g ? g.price : null,
        note: g ? `Resep ${r.number}` : `Resep ${r.number} · harga obat belum diisi`, unmapped: !g, goods_code: r.drug_code || null });
    }
  }

  // 8) Entri manual petugas
  for (const c of manual) {
    if (c.status !== 'ACTIVE') continue;
    const cat = c.kind === 'LAYANAN' ? 'DOKTER' : c.kind === 'TINDAKAN' ? 'TINDAKAN' : c.kind === 'OBAT' || c.kind === 'ALKES' ? 'OBAT' : 'LAIN';
    lines.push({ key: `MAN:${c.id}`, id: c.id, src: 'MANUAL', cat, manual: true, date: typeof c.service_date === 'string' ? c.service_date.slice(0, 10) : jkDate(c.service_date), name: c.name, item_code: c.item_code, qty: Number(c.qty),
      unit: c.unit || '', unit_price: Number(c.unit_price), amount: r2(c.amount ?? c.qty * c.unit_price), class_used: c.class_code, estimate: !!c.estimate, schedule: c.schedule_code, cito: !!c.cito,
      note: c.note || '', price_source: c.price_source, by: c.by_name || null, at: c.created_at, excluded: false });
  }
  lines.sort((a, b) => String(a.date).localeCompare(String(b.date)) || CAT_KEYS.indexOf(a.cat) - CAT_KEYS.indexOf(b.cat) || String(a.name).localeCompare(String(b.name), 'id'));
  return { lines, los };
}

const unitLabel = u => ({ TINDAKAN: 'tindakan', KUNJUNGAN: 'kunjungan', HARI: 'hari', JAM: 'jam', SESI: 'sesi', PAKET: 'paket' }[u] || '');

/* Ringkasan total dari baris. Hanya baris bertarif yang tidak dikecualikan yang dijumlahkan. */
export function totalsOf(lines) {
  const act = lines.filter(l => !l.excluded);
  const by = Object.fromEntries(CAT_KEYS.map(k => [k, 0]));
  let total = 0, estimate = 0;
  for (const l of act) {
    if (l.amount == null) continue;
    total += l.amount; by[l.cat] += l.amount;
    if (l.estimate) estimate += l.amount;
  }
  const unpriced = act.filter(l => l.amount == null);
  return { total: r2(total), by_cat: Object.fromEntries(Object.entries(by).map(([k, v]) => [k, r2(v)])), estimate_total: r2(estimate), is_estimate: estimate > 0,
    unpriced: unpriced.length, unpriced_items: unpriced.slice(0, 20).map(l => ({ key: l.key, name: l.name, src: l.src, map_key: l.map_key || null, goods_code: l.goods_code || null })),
    check: act.filter(l => l.check).length, excluded: lines.filter(l => l.excluded).length, lines: act.length };
}

/* Plafon vs biaya riil: rasio, sisa ruang (headroom), status peringatan */
export function capState(total, cap, warnPct = 85) {
  const t = Number(cap?.cbg_tariff) || 0;
  if (!cap || t <= 0) return null;
  const ratio = (total / t) * 100;
  return { ratio: Math.round(ratio * 10) / 10, headroom: r2(t - total), state: ratio > 100 ? 'OVER' : ratio >= warnPct ? 'WARN' : 'OK', cbg_code: cap.cbg_code, cbg_tariff: t };
}
