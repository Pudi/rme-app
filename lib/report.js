import 'server-only';
import { createHash } from 'node:crypto';
import { q, one, tx } from './db';
import { REPORT, AGE_GROUPS, ageGroup, icdIn, SKDR, STP, INM, serviceIndicators, IND_STD, epiWeek, initials, monthOf } from './report-const';
export { monthOf };

/* Laporan & Statistik (v0.92.0) — mesin laporan modular.
   Satu fungsi per laporan; semua angka dihitung langsung dari tabel modul (tanpa rekap manual / data mart tandingan):
   reg (pendaftaran & episode), rwm (bed), cws (diagnosis, CPPT, TTV, resep, hasil, status pulang), triage, icu, ews, orms, ppi, hcs, integ.
   Bentuk keluaran: { columns, rows, total, kpis, notes, bars } — dirender generik oleh klien & diekspor CSV. */

const DAY = 864e5;
const S = n => `(($${n}::date)::timestamp AT TIME ZONE 'Asia/Jakarta')`;
const E = n => `((($${n}::date) + 1)::timestamp AT TIME ZONE 'Asia/Jakarta')`;
const WIBD = c => `((${c}) AT TIME ZONE 'Asia/Jakarta')::date`;
const dd = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);
const addD = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const pct = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);
const n0 = v => Number(v) || 0;
const sum = (list, f) => list.reduce((a, x) => a + n0(typeof f === 'function' ? f(x) : x[f]), 0);
const median = arr => { const a = arr.filter(v => v != null && Number.isFinite(v)).sort((x, y) => x - y); if (!a.length) return null; const m = Math.floor(a.length / 2); return Math.round((a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2) * 10) / 10; };
const safe = (p, d) => p.catch(e => { console.error('[laporan]', e.message); return d; });
const sex = g => (g === 'male' ? 'm' : g === 'female' ? 'f' : 'u');
const col = (k, l, extra = {}) => ({ k, l, ...extra });
const num = (k, l, extra = {}) => ({ k, l, num: true, ...extra });
export const today = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);

/* ---------- Sumber bersama ---------- */
const DISCHARGE = `LEFT JOIN cws.discharge d ON d.encounter_id = e.encounter_id AND d.revoked_at IS NULL`;
const PRIMARY_DX = `LEFT JOIN LATERAL (SELECT x.code, x.display, x.created_at FROM cws.diagnosis x WHERE x.encounter_id = e.encounter_id AND x.status = 'active' AND x.rank = 'primary'
    ORDER BY (x.kind = 'final') DESC, x.created_at DESC LIMIT 1) dx ON true`;
const LAST_WARD = `LEFT JOIN LATERAL (SELECT w.ward_id, w.name, w.care_type FROM rwm.assignment a JOIN rwm.bed b ON b.bed_id = a.bed_id JOIN rwm.room ro ON ro.room_id = b.room_id
    JOIN rwm.ward w ON w.ward_id = ro.ward_id WHERE a.encounter_id = e.encounter_id AND COALESCE(a.end_reason, '') <> 'cancel' AND w.care_type NOT IN ('igd', 'observation')
    ORDER BY a.started_at DESC LIMIT 1) w ON true`;
const DEAD = `(COALESCE(d.disposition = 'meninggal', false) OR COALESCE(p.deceased_encounter_id = e.encounter_id, false))`;

/* Episode rawat inap yang beririsan dengan periode, lengkap dengan hari perawatan (HP) & status keluar */
async function inpatients(from, to) {
  const rows = await q(`SELECT e.encounter_id, e.patient_id, p.mrn, p.full_name, p.gender_code, p.birth_date::text AS birth,
      ${WIBD('e.period_start')}::text AS sd, ${WIBD('e.period_end')}::text AS ed, EXTRACT(EPOCH FROM (e.period_end - e.period_start)) / 3600 AS hours,
      ${DEAD} AS dead, d.disposition, w.ward_id, w.name AS ward, dx.code AS dx_code, dx.display AS dx_display,
      r.clinic_code, c.name AS clinic, r.payer_code, COALESCE(py.name, r.payer_code, 'Tanpa penjamin') AS payer,
      EXISTS (SELECT 1 FROM reg.encounter e2 WHERE e2.patient_id = e.patient_id AND e2.encounter_class = 'IMP' AND e2.status <> 'cancelled'
        AND e.period_end IS NOT NULL AND e2.period_start > e.period_end AND e2.period_start <= e.period_end + interval '30 days') AS readmit30
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id JOIN reg.registration r ON r.registration_id = e.registration_id
    LEFT JOIN reg.clinic c ON c.code = r.clinic_code LEFT JOIN reg.payer py ON py.code = r.payer_code
    ${DISCHARGE} ${LAST_WARD} ${PRIMARY_DX}
    WHERE e.encounter_class = 'IMP' AND e.status <> 'cancelled' AND r.cancelled_at IS NULL AND e.period_start IS NOT NULL
      AND e.period_start < ${E(2)} AND (e.period_end IS NULL OR e.period_end >= ${S(1)})`, [from, to]);
  const toX = addD(to, 1);
  return rows.map(x => {
    const start = x.sd > from ? x.sd : from;
    const endX = x.ed && x.ed < toX ? x.ed : toX;
    let hp = Math.max(0, dd(start, endX));
    if (x.ed && x.sd === x.ed && x.sd >= from && x.sd <= to) hp = 1; // masuk & keluar di hari yang sama = 1 hari perawatan
    const out = !!x.ed && x.ed >= from && x.ed <= to;
    return { ...x, hp, out, dead: out && x.dead, los: x.ed ? Math.max(1, dd(x.sd, x.ed)) : null, dead48: out && x.dead && n0(x.hours) >= 48,
      awal: x.sd < from && (!x.ed || x.ed >= from), masuk: x.sd >= from && x.sd <= to, sisa: x.sd <= to && (!x.ed || x.ed > to) };
  });
}
/* Tempat tidur operasional per ruang rawat inap (kelas STANDARD; bed extra/transit/sementara tidak dihitung) */
const beds = () => q(`SELECT w.ward_id, w.name, w.care_type,
    count(b.bed_id) FILTER (WHERE b.is_operational AND b.status <> 'closed' AND ro.is_active AND COALESCE(b.bed_class, 'STANDARD') = 'STANDARD')::int AS beds
  FROM rwm.ward w LEFT JOIN rwm.room ro ON ro.ward_id = w.ward_id LEFT JOIN rwm.bed b ON b.room_id = ro.room_id
  WHERE w.is_active AND w.care_type NOT IN ('igd', 'observation') GROUP BY 1, 2, 3 ORDER BY w.name`);

const aggIp = list => { const o = list.filter(x => x.out); return { hp: sum(list, 'hp'), out: o.length, los: sum(o, 'los'), deaths: o.filter(x => x.dead).length, deaths48: o.filter(x => x.dead48).length }; };
const IND_COLS = [num('bor', 'BOR (%)'), num('alos', 'ALOS (hr)'), num('toi', 'TOI (hr)'), num('bto', 'BTO (kali)'), num('ndr', 'NDR (‰)'), num('gdr', 'GDR (‰)')];

async function indicatorsFor(from, to) {
  const [eps, wards] = await Promise.all([inpatients(from, to), beds()]);
  const days = dd(from, to) + 1;
  const mk = (label, list, b) => { const a = aggIp(list); return { ward: label, beds: b, ...a, ...serviceIndicators({ beds: b, days, patientDays: a.hp, discharges: a.out, los: a.los, deaths: a.deaths, deaths48: a.deaths48 }) }; };
  const rows = wards.filter(w => w.beds || eps.some(e => e.ward_id === w.ward_id)).map(w => mk(w.name, eps.filter(e => e.ward_id === w.ward_id), w.beds));
  const none = eps.filter(e => !e.ward_id);
  if (none.length) rows.push(mk('Belum tercatat di Bed Management', none, 0));
  const total = mk('Total RS', eps, sum(wards, 'beds'));
  return { eps, rows, total, days };
}

/* ---------- RL 3.1 Indikator pelayanan ---------- */
async function rl31({ from, to }) {
  const { rows, total, days } = await indicatorsFor(from, to);
  const btoIdeal = `${Math.round((40 * days) / 365 * 10) / 10}–${Math.round((50 * days) / 365 * 10) / 10}`;
  const tone = (k, v) => { const [lo, hi] = IND_STD[k]; if (v == null) return ''; if (k === 'bto') return ''; return (lo != null && v < lo) || (hi != null && v > hi) ? 'warn' : 'ok'; };
  return {
    kpis: [
      { l: 'BOR', v: total.bor, u: '%', sub: 'Ideal 60–85%', tone: tone('bor', total.bor) },
      { l: 'ALOS', v: total.alos, u: 'hari', sub: 'Ideal 6–9 hari', tone: tone('alos', total.alos) },
      { l: 'TOI', v: total.toi, u: 'hari', sub: 'Ideal 1–3 hari', tone: tone('toi', total.toi) },
      { l: 'BTO', v: total.bto, u: 'kali', sub: `Ideal ${btoIdeal} kali per ${days} hari` },
      { l: 'NDR', v: total.ndr, u: '‰', sub: 'Ideal < 25‰', tone: tone('ndr', total.ndr) },
      { l: 'GDR', v: total.gdr, u: '‰', sub: 'Ideal < 45‰', tone: tone('gdr', total.gdr) },
    ],
    columns: [col('ward', 'Ruang'), num('beds', 'TT'), num('out', 'Pasien keluar (H+M)'), num('deaths', 'Mati'), num('deaths48', 'Mati ≥ 48 jam'), num('hp', 'Hari perawatan'), num('los', 'Lama dirawat'), ...IND_COLS],
    rows, total,
    notes: [`Periode ${days} hari. BOR = HP ÷ (TT × hari) × 100; ALOS = lama dirawat ÷ pasien keluar; TOI = (TT × hari − HP) ÷ pasien keluar; BTO = pasien keluar ÷ TT; NDR = mati ≥ 48 jam ÷ keluar × 1000; GDR = mati ÷ keluar × 1000.`,
      'Jumlah TT memakai kondisi bed saat laporan dibuat (riwayat penambahan/penutupan bed belum diperhitungkan per hari).'],
  };
}

/* ---------- RL 3.2 Rawat inap per ruang ---------- */
async function rl32({ from, to }) {
  const { eps } = await indicatorsFor(from, to);
  const by = new Map();
  for (const e of eps) { const k = e.ward || 'Belum tercatat di Bed Management'; if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  const mk = (ward, list) => ({ ward, awal: list.filter(x => x.awal).length, masuk: list.filter(x => x.masuk).length,
    hidup: list.filter(x => x.out && !x.dead).length, mati48less: list.filter(x => x.out && x.dead && !x.dead48).length, mati48: list.filter(x => x.dead48).length,
    los: sum(list.filter(x => x.out), 'los'), hp: sum(list, 'hp'), sisa: list.filter(x => x.sisa).length });
  const rows = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => mk(k, v));
  return {
    columns: [col('ward', 'Ruang'), num('awal', 'Pasien awal'), num('masuk', 'Pasien masuk'), num('hidup', 'Keluar hidup'), num('mati48less', 'Mati < 48 jam'), num('mati48', 'Mati ≥ 48 jam'),
      num('los', 'Lama dirawat'), num('hp', 'Hari perawatan'), num('sisa', 'Pasien akhir')],
    rows, total: mk('Total', eps),
    notes: ['Kontrol: pasien awal + masuk − keluar (hidup + mati) = pasien akhir.'],
  };
}

/* ---------- RL 3.3 Rawat darurat ---------- */
async function rl33({ from, to }) {
  const rows = await q(`SELECT e.triage_level AS esi, (r.referral_number IS NOT NULL OR COALESCE(r.arrival_source, '') ILIKE '%rujuk%') AS rujukan, d.disposition, ${DEAD} AS dead
    FROM reg.registration r JOIN reg.encounter e ON e.registration_id = r.registration_id JOIN reg.patient p ON p.patient_id = r.patient_id ${DISCHARGE}
    WHERE r.cancelled_at IS NULL AND r.visit_type = 'emergency' AND r.service_date BETWEEN $1 AND $2`, [from, to]);
  const LBL = { 1: 'ESI 1 — Resusitasi', 2: 'ESI 2 — Emergensi', 3: 'ESI 3 — Urgen', 4: 'ESI 4 — Kurang urgen', 5: 'ESI 5 — Tidak urgen', 0: 'Belum ditriase' };
  const mk = (label, list) => ({ esi: label, total: list.length, rujukan: list.filter(x => x.rujukan).length, non: list.filter(x => !x.rujukan).length,
    mrs: list.filter(x => x.disposition === 'mrs').length, dirujuk: list.filter(x => ['dirujuk', 'pindah_rs'].includes(x.disposition)).length,
    pulang: list.filter(x => x.disposition && !['mrs', 'dirujuk', 'pindah_rs', 'meninggal', 'konsul'].includes(x.disposition) && !x.dead).length,
    mati: list.filter(x => x.dead).length, proses: list.filter(x => !x.disposition || x.disposition === 'konsul').length });
  const out = [1, 2, 3, 4, 5, 0].map(l => mk(LBL[l], rows.filter(x => (x.esi || 0) === l))).filter(r => r.total);
  return {
    kpis: [{ l: 'Kunjungan IGD', v: rows.length }, { l: 'Dirawat (MRS)', v: pct(rows.filter(x => x.disposition === 'mrs').length, rows.length), u: '%' }, { l: 'Meninggal di IGD', v: rows.filter(x => x.dead).length }],
    columns: [col('esi', 'Kategori triase'), num('total', 'Total'), num('rujukan', 'Rujukan'), num('non', 'Non-rujukan'), num('mrs', 'Dirawat'), num('dirujuk', 'Dirujuk'),
      num('pulang', 'Pulang'), num('mati', 'Mati di IGD'), num('proses', 'Masih proses')],
    rows: out, total: mk('Total', rows), notes: ['DOA (death on arrival) belum dicatat terpisah — masuk kolom Mati di IGD.'],
  };
}

/* ---------- RL 3.4 Pengunjung ---------- */
async function rl34({ from, to }) {
  const rows = await q(`SELECT p.gender_code, (SELECT min(r2.service_date) FROM reg.registration r2 WHERE r2.patient_id = v.patient_id AND r2.cancelled_at IS NULL) >= $1::date AS baru, v.n
    FROM (SELECT patient_id, count(*)::int AS n FROM reg.registration WHERE cancelled_at IS NULL AND service_date BETWEEN $1 AND $2 GROUP BY 1) v JOIN reg.patient p ON p.patient_id = v.patient_id`, [from, to]);
  const mk = (label, list) => ({ jenis: label, m: list.filter(x => sex(x.gender_code) === 'm').length, f: list.filter(x => sex(x.gender_code) === 'f').length, total: list.length, kunjungan: sum(list, 'n') });
  const baru = rows.filter(x => x.baru), lama = rows.filter(x => !x.baru);
  return {
    kpis: [{ l: 'Pengunjung', v: rows.length, sub: 'orang' }, { l: 'Pengunjung baru', v: baru.length, sub: `${pct(baru.length, rows.length) ?? 0}%` }, { l: 'Kunjungan', v: sum(rows, 'n') }],
    columns: [col('jenis', 'Jenis pengunjung'), num('m', 'Laki-laki'), num('f', 'Perempuan'), num('total', 'Jumlah orang'), num('kunjungan', 'Jumlah kunjungan')],
    rows: [mk('Pengunjung baru', baru), mk('Pengunjung lama', lama)], total: mk('Total', rows),
  };
}

/* ---------- RL 3.5 Kunjungan rawat jalan per poli ---------- */
async function rl35({ from, to }) {
  const rows = await q(`SELECT COALESCE(c.name, r.clinic_code, 'Tanpa poli') AS clinic, p.gender_code,
      NOT EXISTS (SELECT 1 FROM reg.registration r2 WHERE r2.patient_id = r.patient_id AND r2.clinic_code IS NOT DISTINCT FROM r.clinic_code AND r2.cancelled_at IS NULL
        AND (r2.service_date < r.service_date OR (r2.service_date = r.service_date AND r2.created_at < r.created_at))) AS baru, count(*)::int AS n
    FROM reg.registration r JOIN reg.patient p ON p.patient_id = r.patient_id LEFT JOIN reg.clinic c ON c.code = r.clinic_code
    WHERE r.cancelled_at IS NULL AND r.visit_type IN ('outpatient', 'control') AND r.service_date BETWEEN $1 AND $2 GROUP BY 1, 2, 3`, [from, to]);
  const by = new Map();
  for (const x of rows) { const o = by.get(x.clinic) || { clinic: x.clinic, bm: 0, bf: 0, lm: 0, lf: 0, total: 0 }; const k = `${x.baru ? 'b' : 'l'}${sex(x.gender_code) === 'f' ? 'f' : 'm'}`; o[k] += x.n; o.total += x.n; by.set(x.clinic, o); }
  const list = [...by.values()].sort((a, b) => b.total - a.total);
  const total = list.reduce((a, o) => ({ ...a, bm: a.bm + o.bm, bf: a.bf + o.bf, lm: a.lm + o.lm, lf: a.lf + o.lf, total: a.total + o.total }), { clinic: 'Total', bm: 0, bf: 0, lm: 0, lf: 0, total: 0 });
  return {
    columns: [col('clinic', 'Poli / jenis kegiatan'), num('bm', 'Baru L'), num('bf', 'Baru P'), num('lm', 'Lama L'), num('lf', 'Lama P'), num('total', 'Total')],
    rows: list, total, bars: { k: 'total', l: 'clinic', title: 'Kunjungan per poli' },
    notes: ['Jenis kelamin lain/tidak diketahui dihitung pada kolom L.'],
  };
}

/* ---------- RL 3.10 Rujukan ---------- */
async function rl310({ from, to }) {
  const [masuk, keluar] = await Promise.all([
    q(`SELECT visit_type AS t, count(*)::int AS n FROM reg.registration WHERE cancelled_at IS NULL AND referral_number IS NOT NULL AND service_date BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
    q(`SELECT e.encounter_class AS c, d.disposition, count(*)::int AS n FROM cws.discharge d JOIN reg.encounter e ON e.encounter_id = d.encounter_id
       WHERE d.revoked_at IS NULL AND d.disposition IN ('dirujuk', 'pindah_rs', 'rujuk_balik') AND d.decided_at >= ${S(1)} AND d.decided_at < ${E(2)} GROUP BY 1, 2`, [from, to]),
  ]);
  const T = { RJ: ['outpatient', 'control', 'other'], IGD: ['emergency'], 'Rawat inap': ['inpatient'] }, C = { RJ: ['AMB'], IGD: ['EMER'], 'Rawat inap': ['IMP'] };
  const rows = Object.keys(T).map(k => ({ layanan: k, masuk: sum(masuk.filter(x => T[k].includes(x.t)), 'n'),
    balik: sum(keluar.filter(x => C[k].includes(x.c) && x.disposition === 'rujuk_balik'), 'n'), dirujuk: sum(keluar.filter(x => C[k].includes(x.c) && x.disposition !== 'rujuk_balik'), 'n') }));
  return { columns: [col('layanan', 'Layanan'), num('masuk', 'Rujukan masuk'), num('balik', 'Dikembalikan (rujuk balik/PRB)'), num('dirujuk', 'Dirujuk keluar')],
    rows, total: { layanan: 'Total', masuk: sum(rows, 'masuk'), balik: sum(rows, 'balik'), dirujuk: sum(rows, 'dirujuk') } };
}

/* ---------- RL 3.12 Pembedahan ---------- */
async function rl312({ from, to }) {
  const rows = await safe(q(`SELECT k.urgency, k.anesthesia_type AS an, k.destination, count(*)::int AS n FROM orms.surgical_case k
    WHERE k.status IN ('SIGNED_OUT', 'RECOVERY', 'COMPLETED') AND COALESCE((k.times->>'first_incision')::timestamptz, k.scheduled_start) >= ${S(1)}
      AND COALESCE((k.times->>'first_incision')::timestamptz, k.scheduled_start) < ${E(2)} GROUP BY 1, 2, 3`, [from, to]), []);
  const U = [['EMERGENCY', 'Emergensi'], ['URGENT', 'Urgen'], ['SEMI', 'Semi-elektif'], ['ELECTIVE', 'Elektif']];
  const mk = (label, list) => ({ urg: label, total: sum(list, 'n'), ga: sum(list.filter(x => x.an === 'GENERAL' || x.an === 'COMBINED'), 'n'), ra: sum(list.filter(x => x.an === 'REGIONAL'), 'n'),
    la: sum(list.filter(x => ['LOCAL', 'SEDATION'].includes(x.an)), 'n'), odc: sum(list.filter(x => x.destination === 'ODC'), 'n') });
  return { columns: [col('urg', 'Urgensi'), num('total', 'Jumlah operasi'), num('ga', 'Anestesi umum'), num('ra', 'Regional'), num('la', 'Lokal/sedasi'), num('odc', 'ODC')],
    rows: U.map(([k, l]) => mk(l, rows.filter(x => x.urgency === k))), total: mk('Total', rows), notes: ['Sumber: Jadwal & Dokumentasi Perioperatif (operasi yang sudah sign-out).'] };
}

/* ---------- RL 3.19 Cara bayar ---------- */
async function rl319({ from, to }) {
  const [reg, eps] = await Promise.all([
    q(`SELECT COALESCE(py.name, r.payer_code, 'Tanpa penjamin') AS payer, CASE WHEN r.visit_type = 'emergency' THEN 'igd' WHEN r.visit_type = 'inpatient' THEN 'ri' ELSE 'rj' END AS k, count(*)::int AS n
       FROM reg.registration r LEFT JOIN reg.payer py ON py.code = r.payer_code WHERE r.cancelled_at IS NULL AND r.service_date BETWEEN $1 AND $2 GROUP BY 1, 2`, [from, to]),
    inpatients(from, to)]);
  const payers = [...new Set([...reg.map(x => x.payer), ...eps.map(x => x.payer)])].sort();
  const mk = (p, rr, ee) => ({ payer: p, rj: sum(rr.filter(x => x.k === 'rj'), 'n'), igd: sum(rr.filter(x => x.k === 'igd'), 'n'), ri_out: ee.filter(x => x.out).length, hp: sum(ee, 'hp') });
  const rows = payers.map(p => mk(p, reg.filter(x => x.payer === p), eps.filter(x => x.payer === p))).sort((a, b) => b.rj + b.igd - a.rj - a.igd);
  return { columns: [col('payer', 'Cara bayar'), num('rj', 'Kunjungan RJ'), num('igd', 'Kunjungan IGD'), num('ri_out', 'Pasien keluar RI'), num('hp', 'Hari perawatan RI')],
    rows, total: mk('Total', reg, eps), bars: { k: 'rj', l: 'payer', title: 'Kunjungan rawat jalan per cara bayar' } };
}

/* ---------- Morbiditas dengan 25 kelompok umur ---------- */
function morbidity(list, { extra = [] } = {}) {
  const by = new Map();
  for (const x of list) {
    const k = x.code;
    const o = by.get(k) || { code: k, display: x.display, m: 0, f: 0, total: 0, ...Object.fromEntries(extra.map(e => [e.k, 0])), ...Object.fromEntries(AGE_GROUPS.flatMap((_, i) => [[`a${i}m`, 0], [`a${i}f`, 0]])) };
    const g = ageGroup(x.birth, x.at), s = sex(x.gender_code) === 'f' ? 'f' : 'm';
    if (x.count !== false) { if (g != null) o[`a${g}${s}`]++; o[s]++; o.total++; }
    for (const e of extra) if (e.f(x)) o[e.k]++;
    by.set(k, o);
  }
  return [...by.values()].sort((a, b) => b.total - a.total || a.code.localeCompare(b.code));
}
const AGE_COLS = AGE_GROUPS.flatMap((g, i) => [num(`a${i}m`, `${g} L`, { age: i, s: 'm' }), num(`a${i}f`, `${g} P`, { age: i, s: 'f' })]);
const totalOf = (rows, label, keys) => ({ code: '', display: label, ...Object.fromEntries(keys.map(k => [k, sum(rows, k)])) });

async function ipMorb(from, to) {
  const eps = (await inpatients(from, to)).filter(x => x.out);
  return { eps, coded: eps.filter(x => x.dx_code).map(x => ({ code: x.dx_code, display: x.dx_display, birth: x.birth, at: x.sd, gender_code: x.gender_code, dead: x.dead })) };
}
async function rl41({ from, to }) {
  const { eps, coded } = await ipMorb(from, to);
  const rows = morbidity(coded, { extra: [{ k: 'hidup', f: x => !x.dead }, { k: 'mati', f: x => x.dead }] });
  const keys = [...AGE_COLS.map(c => c.k), 'm', 'f', 'total', 'hidup', 'mati'];
  return { ages: true, kpis: [{ l: 'Pasien keluar', v: eps.length }, { l: 'Terkode ICD-10', v: pct(coded.length, eps.length), u: '%', tone: coded.length < eps.length ? 'warn' : 'ok', sub: `${eps.length - coded.length} belum terkode` }],
    columns: [col('code', 'Kode ICD-10'), col('display', 'Diagnosis'), ...AGE_COLS, num('m', 'Jumlah L'), num('f', 'Jumlah P'), num('total', 'Total keluar'), num('hidup', 'Keluar hidup'), num('mati', 'Keluar mati')],
    rows, total: totalOf(rows, 'Total', keys), notes: eps.length > coded.length ? [`${eps.length - coded.length} pasien keluar belum memiliki diagnosis utama — lengkapi lewat laporan Kelengkapan Koding sebelum dikirim.`] : [] };
}
const top10 = (rows, k) => rows.filter(r => r[k] > 0).sort((a, b) => b[k] - a[k] || a.code.localeCompare(b.code)).slice(0, 10).map((r, i) => ({ rank: i + 1, ...r }));
async function rl42({ from, to }) {
  const { coded } = await ipMorb(from, to);
  const rows = top10(morbidity(coded, { extra: [{ k: 'hidup', f: x => !x.dead }, { k: 'mati', f: x => x.dead }] }), 'total');
  return { columns: [num('rank', 'No'), col('code', 'Kode ICD-10'), col('display', 'Diagnosis'), num('m', 'L'), num('f', 'P'), num('hidup', 'Keluar hidup'), num('mati', 'Mati'), num('total', 'Total')],
    rows, bars: { k: 'total', l: 'display', title: '10 besar penyakit rawat inap' } };
}
async function rl43({ from, to }) {
  const { coded } = await ipMorb(from, to);
  const rows = top10(morbidity(coded.filter(x => x.dead)), 'total');
  return { columns: [num('rank', 'No'), col('code', 'Kode ICD-10'), col('display', 'Penyebab kematian (diagnosis utama)'), num('m', 'L'), num('f', 'P'), num('total', 'Total mati')],
    rows, bars: { k: 'total', l: 'display', title: '10 besar penyebab kematian rawat inap' } };
}

async function opDx(from, to) {
  return q(`SELECT r.service_date::text AS at, p.birth_date::text AS birth, p.gender_code, dx.code, dx.display,
      NOT EXISTS (SELECT 1 FROM cws.diagnosis d2 WHERE d2.patient_id = r.patient_id AND d2.code = dx.code AND d2.status = 'active' AND d2.created_at < dx.created_at) AS baru
    FROM reg.registration r JOIN reg.patient p ON p.patient_id = r.patient_id JOIN reg.encounter e ON e.registration_id = r.registration_id AND e.encounter_class IN ('AMB', 'EMER')
    ${DISCHARGE} ${PRIMARY_DX}
    WHERE r.cancelled_at IS NULL AND r.service_date BETWEEN $1 AND $2 AND dx.code IS NOT NULL AND COALESCE(d.disposition, '') <> 'mrs'`, [from, to]);
}
async function rl51({ from, to }) {
  const list = await opDx(from, to);
  const rows = morbidity(list.map(x => ({ ...x, count: x.baru })), { extra: [{ k: 'kunjungan', f: () => true }] });
  const keys = [...AGE_COLS.map(c => c.k), 'm', 'f', 'total', 'kunjungan'];
  return { ages: true, kpis: [{ l: 'Kunjungan berdiagnosis', v: list.length }, { l: 'Kasus baru', v: list.filter(x => x.baru).length }],
    columns: [col('code', 'Kode ICD-10'), col('display', 'Diagnosis'), ...AGE_COLS, num('m', 'Kasus baru L'), num('f', 'Kasus baru P'), num('total', 'Jumlah kasus baru'), num('kunjungan', 'Jumlah kunjungan')],
    rows, total: totalOf(rows, 'Total', keys), notes: ['Kelompok umur & jenis kelamin dihitung untuk kasus baru; kolom terakhir = seluruh kunjungan.'] };
}
async function rl52({ from, to }) {
  const rows = top10(morbidity((await opDx(from, to)).filter(x => x.baru)), 'total');
  return { columns: [num('rank', 'No'), col('code', 'Kode ICD-10'), col('display', 'Diagnosis'), num('m', 'L'), num('f', 'P'), num('total', 'Kasus baru')], rows, bars: { k: 'total', l: 'display', title: '10 besar kasus baru rawat jalan' } };
}
async function rl53({ from, to }) {
  const rows = top10(morbidity(await opDx(from, to)), 'total');
  return { columns: [num('rank', 'No'), col('code', 'Kode ICD-10'), col('display', 'Diagnosis'), num('m', 'L'), num('f', 'P'), num('total', 'Kunjungan')], rows, bars: { k: 'total', l: 'display', title: '10 besar kunjungan rawat jalan' } };
}

/* ---------- Kelengkapan koding (pre-flight) ---------- */
const CLS = { AMB: 'Rawat jalan', EMER: 'IGD', IMP: 'Rawat inap' };
async function coding({ from, to }) {
  const rows = await q(`SELECT e.encounter_class AS cls, p.mrn, p.full_name, ${WIBD('COALESCE(e.period_end, e.period_start, r.registered_at, r.created_at)')}::text AS tgl,
      COALESCE(w.name, c.name, r.clinic_code, '—') AS unit, (dx.code IS NOT NULL) AS coded,
      (SELECT count(*) FROM cws.diagnosis x WHERE x.encounter_id = e.encounter_id AND x.status = 'active')::int AS ndx
    FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id JOIN reg.patient p ON p.patient_id = e.patient_id
    LEFT JOIN reg.clinic c ON c.code = r.clinic_code ${LAST_WARD} ${PRIMARY_DX}
    WHERE r.cancelled_at IS NULL AND e.status = 'finished' AND e.period_end >= ${S(1)} AND e.period_end < ${E(2)}`, [from, to]);
  const miss = rows.filter(x => !x.coded);
  const by = k => { const l = rows.filter(x => x.cls === k); return pct(l.filter(x => x.coded).length, l.length); };
  return { pii: true,
    kpis: [{ l: 'Episode selesai', v: rows.length }, { l: 'Terkode ICD-10', v: pct(rows.length - miss.length, rows.length), u: '%', tone: miss.length ? 'warn' : 'ok', sub: `${miss.length} belum terkode` },
      { l: 'Rawat inap', v: by('IMP'), u: '%' }, { l: 'Rawat jalan', v: by('AMB'), u: '%' }, { l: 'IGD', v: by('EMER'), u: '%' }],
    columns: [col('tgl', 'Tanggal selesai'), col('layanan', 'Layanan'), col('mrn', 'No. RM'), col('pasien', 'Pasien'), col('unit', 'Ruang / poli'), col('ket', 'Keterangan')],
    rows: miss.sort((a, b) => a.tgl.localeCompare(b.tgl)).slice(0, 500).map(x => ({ tgl: x.tgl, layanan: CLS[x.cls] || x.cls, mrn: x.mrn || '—', pasien: initials(x.full_name), unit: x.unit,
      ket: x.ndx ? 'Ada diagnosis, belum ada diagnosis utama' : 'Belum ada diagnosis' })),
    notes: [miss.length > 500 ? `Menampilkan 500 dari ${miss.length} episode.` : '', 'Nama pasien ditampilkan sebagai inisial (UU PDP 27/2022). Buka episode dari worklist Rekam Medis untuk melengkapi koding.'].filter(Boolean) };
}

/* ---------- SKDR & STP (Dinkes) ---------- */
async function dxCounts(from, to) {
  return q(`SELECT d.code, p.gender_code, (date_part('year', age(${WIBD('d.created_at')}, p.birth_date)) < 5) AS u5,
      NOT EXISTS (SELECT 1 FROM cws.diagnosis d2 WHERE d2.patient_id = d.patient_id AND d2.code = d.code AND d2.status = 'active' AND d2.created_at < d.created_at) AS baru,
      COALESCE(dc.disposition = 'meninggal', false) AS dead, count(DISTINCT d.encounter_id)::int AS n
    FROM cws.diagnosis d JOIN reg.patient p ON p.patient_id = d.patient_id LEFT JOIN cws.discharge dc ON dc.encounter_id = d.encounter_id AND dc.revoked_at IS NULL
    WHERE d.status = 'active' AND d.created_at >= ${S(1)} AND d.created_at < ${E(2)} GROUP BY 1, 2, 3, 4, 5`, [from, to]);
}
async function skdr({ from, to }) {
  const list = await dxCounts(from, to);
  const w1 = epiWeek(from), w2 = epiWeek(to);
  const rows = SKDR.map(([k, name, pats]) => { const l = list.filter(x => icdIn(x.code, pats)); return { k, name, icd: pats.join(', '), m: sum(l.filter(x => sex(x.gender_code) !== 'f'), 'n'), f: sum(l.filter(x => sex(x.gender_code) === 'f'), 'n'), u5: sum(l.filter(x => x.u5), 'n'), total: sum(l, 'n'), mati: sum(l.filter(x => x.dead), 'n') }; });
  const alert = rows.filter(r => r.total > 0 && ['I', 'J', 'K', 'M', 'O', 'Q', 'T', 'Y'].includes(r.k));
  return {
    kpis: [{ l: 'Minggu epidemiologi', v: w1.week === w2.week ? `${w1.week}` : `${w1.week}–${w2.week}`, sub: `Tahun ${w2.year}` }, { l: 'Total kasus', v: sum(rows, 'total') },
      { l: 'Penyakit wajib lapor ≤ 24 jam', v: alert.length, tone: alert.length ? 'danger' : 'ok', sub: alert.length ? alert.map(r => r.name).join(', ') : 'Tidak ada' }],
    columns: [col('k', 'Kode'), col('name', 'Penyakit / sindrom'), col('icd', 'ICD-10 (asumsi)'), num('m', 'L'), num('f', 'P'), num('u5', '< 5 th'), num('total', 'Total'), num('mati', 'Mati')],
    rows, total: { k: '', name: 'Total', icd: '', m: sum(rows, 'm'), f: sum(rows, 'f'), u5: sum(rows, 'u5'), total: sum(rows, 'total'), mati: sum(rows, 'mati') },
    notes: ['Gunakan preset "Minggu lalu" untuk laporan W2 (Senin–Minggu).', 'Campak, difteri, AFP, flu burung, antraks, kolera, tetanus neonatorum & mpox wajib dilaporkan 1×24 jam (W1) tanpa menunggu laporan mingguan.'] };
}
async function stp({ from, to }) {
  const list = await dxCounts(from, to);
  const rows = STP.map(([g, name, pats]) => { const l = list.filter(x => icdIn(x.code, pats)); const b = l.filter(x => x.baru);
    return { grp: g === 'PM' ? 'Penyakit menular' : 'Penyakit tidak menular', name, icd: pats.join(', '), bm: sum(b.filter(x => sex(x.gender_code) !== 'f'), 'n'), bf: sum(b.filter(x => sex(x.gender_code) === 'f'), 'n'),
      lama: sum(l.filter(x => !x.baru), 'n'), total: sum(l, 'n'), mati: sum(l.filter(x => x.dead), 'n') }; });
  return { columns: [col('grp', 'Kelompok'), col('name', 'Penyakit'), col('icd', 'ICD-10 (asumsi)'), num('bm', 'Kasus baru L'), num('bf', 'Kasus baru P'), num('lama', 'Kasus lama'), num('total', 'Total kunjungan'), num('mati', 'Mati')],
    rows, total: { grp: '', name: 'Total', icd: '', ...Object.fromEntries(['bm', 'bf', 'lama', 'total', 'mati'].map(k => [k, sum(rows, k)])) },
    notes: ['Dihitung dari seluruh diagnosis (utama & sekunder) yang dicatat pada periode; satu episode dihitung sekali per penyakit.'] };
}

/* ---------- Kematian maternal & perinatal ---------- */
async function mpdn({ from, to }) {
  const rows = await q(`SELECT p.mrn, p.full_name, p.gender_code, p.birth_date::text AS birth, ${WIBD('COALESCE(p.deceased_at, d.decided_at)')}::text AS tgl, e.encounter_class AS cls,
      COALESCE(w.name, c.name, '—') AS unit, dx.code AS dx_code, dx.display AS dx_display,
      EXISTS (SELECT 1 FROM cws.diagnosis x WHERE x.encounter_id = e.encounter_id AND x.status = 'active' AND x.code LIKE 'O%') AS obstetric
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id JOIN reg.registration r ON r.registration_id = e.registration_id LEFT JOIN reg.clinic c ON c.code = r.clinic_code
    ${DISCHARGE} ${LAST_WARD} ${PRIMARY_DX}
    WHERE ${DEAD} AND COALESCE(p.deceased_at, d.decided_at) >= ${S(1)} AND COALESCE(p.deceased_at, d.decided_at) < ${E(2)}`, [from, to]);
  const out = [];
  for (const x of rows) {
    const g = ageGroup(x.birth, x.tgl); const days = x.birth ? dd(x.birth, x.tgl) : null; const yrs = g == null ? null : Math.floor(days / 365.25);
    let kat = null;
    if (sex(x.gender_code) === 'f' && yrs != null && yrs >= 10 && yrs <= 54 && x.obstetric) kat = 'Maternal';
    else if (days != null && days <= 7) kat = 'Perinatal (≤ 7 hari)';
    else if (days != null && days <= 28) kat = 'Neonatal (8–28 hari)';
    if (kat) out.push({ kat, tgl: x.tgl, mrn: x.mrn || '—', pasien: initials(x.full_name), umur: days == null ? '—' : days <= 28 ? `${days} hari` : `${yrs} th`,
      layanan: CLS[x.cls] || x.cls, unit: x.unit, dx: x.dx_code ? `${x.dx_code} ${x.dx_display}` : 'Belum terkode' });
  }
  const n = k => out.filter(x => x.kat.startsWith(k)).length;
  return { pii: true, kpis: [{ l: 'Kematian maternal', v: n('Maternal'), tone: n('Maternal') ? 'danger' : 'ok' }, { l: 'Kematian perinatal', v: n('Perinatal') }, { l: 'Kematian neonatal', v: n('Neonatal') }, { l: 'Seluruh kematian', v: rows.length }],
    columns: [col('kat', 'Kategori'), col('tgl', 'Tanggal'), col('mrn', 'No. RM'), col('pasien', 'Pasien'), col('umur', 'Umur'), col('layanan', 'Layanan'), col('unit', 'Ruang'), col('dx', 'Diagnosis utama')],
    rows: out.sort((a, b) => a.tgl.localeCompare(b.tgl)), notes: ['Lahir mati (P95) belum tercatat sebagai pasien — laporkan dari register kamar bersalin.'] };
}

/* ---------- SATUSEHAT ---------- */
async function satusehat({ from, to }) {
  const [log, enc] = await Promise.all([
    q(`SELECT resource_type AS rt, status, count(*)::int AS n FROM integ.satusehat_integration_log WHERE created_at >= ${S(1)} AND created_at < ${E(2)} GROUP BY 1, 2`, [from, to]),
    one(`SELECT count(*)::int AS n, count(*) FILTER (WHERE satusehat_encounter_id IS NOT NULL)::int AS sent FROM reg.encounter WHERE status <> 'cancelled' AND period_start >= ${S(1)} AND period_start < ${E(2)}`, [from, to]),
  ]);
  const types = [...new Set(log.map(x => x.rt))].sort();
  const mk = (rt, l) => { const g = s => sum(l.filter(x => s.includes(x.status)), 'n'); const t = sum(l, 'n');
    return { rt, total: t, ok: g(['succeeded']), wait: g(['queued', 'processing', 'retry']), fail: g(['failed', 'dead_letter']), rate: pct(g(['succeeded']), t) }; };
  const total = mk('Total', log);
  return { kpis: [{ l: 'Encounter ber-ID SATUSEHAT', v: pct(enc.sent, enc.n), u: '%', sub: `${enc.sent} dari ${enc.n} episode`, tone: enc.n && enc.sent < enc.n ? 'warn' : 'ok' },
    { l: 'Terkirim', v: total.rate, u: '%', sub: `${total.ok} dari ${total.total} pesan` }, { l: 'Gagal / dead letter', v: total.fail, tone: total.fail ? 'danger' : 'ok' }, { l: 'Menunggu', v: total.wait }],
    columns: [col('rt', 'Resource FHIR'), num('total', 'Antrean'), num('ok', 'Berhasil'), num('wait', 'Menunggu/ulang'), num('fail', 'Gagal'), num('rate', 'Berhasil (%)')],
    rows: types.map(t => mk(t, log.filter(x => x.rt === t))), total,
    notes: ['Pesan gagal dapat dikirim ulang dari Master Data → Integrasi SATUSEHAT. Kredensial SATUSEHAT hanya di environment server.'] };
}

/* ---------- PPA: kelengkapan asuhan pasien rawat inap aktif ---------- */
async function ppaDoc() {
  const rows = await q(`SELECT p.mrn, p.full_name, w.name AS ward, ${WIBD('e.period_start')}::text AS sd,
      (SELECT max(n.created_at) FROM cws.clinical_note n JOIN users u ON u.id = n.author_id JOIN user_groups g ON g.id = u.group_id
        WHERE n.encounter_id = e.encounter_id AND n.status IN ('signed', 'amended') AND g.kode ~ '^(DOKTER|PPDS)') AS last_doc,
      (SELECT max(n.created_at) FROM cws.clinical_note n WHERE n.encounter_id = e.encounter_id AND n.status IN ('signed', 'amended')) AS last_cppt,
      (SELECT max(v.measured_at) FROM cws.vital_sign v WHERE v.encounter_id = e.encounter_id AND v.status = 'final') AS last_vs,
      EXISTS (SELECT 1 FROM cws.diagnosis x WHERE x.encounter_id = e.encounter_id AND x.status = 'active') AS has_dx,
      EXISTS (SELECT 1 FROM cws.assessment a WHERE a.encounter_id = e.encounter_id AND a.status <> 'entered-in-error') AS has_asm,
      (SELECT max(al.score) FROM ews.alert al WHERE al.encounter_id = e.encounter_id AND al.status NOT IN ('CLOSED', 'CANCELLED')) AS ews_open
    FROM reg.encounter e JOIN reg.patient p ON p.patient_id = e.patient_id ${LAST_WARD}
    WHERE e.encounter_class = 'IMP' AND e.status IN ('arrived', 'in-progress', 'onleave')`);
  const now = Date.now(), H = 3600e3;
  const ck = rows.map(x => {
    const age = now - new Date(x.last_doc || 0).getTime(), vs = now - new Date(x.last_vs || 0).getTime();
    const miss = [];
    if (!x.last_doc || age > 24 * H) miss.push('CPPT DPJP > 24 jam');
    if (!x.last_vs || vs > 8 * H) miss.push('TTV > 8 jam');
    if (!x.has_dx) miss.push('Diagnosis kerja');
    if (!x.has_asm) miss.push('Asesmen awal');
    return { ...x, miss };
  });
  const ok = f => pct(ck.filter(f).length, ck.length);
  return { pii: true,
    kpis: [{ l: 'Pasien dirawat', v: ck.length }, { l: 'CPPT DPJP ≤ 24 jam', v: ok(x => !x.miss.includes('CPPT DPJP > 24 jam')), u: '%' }, { l: 'TTV ≤ 8 jam', v: ok(x => !x.miss.includes('TTV > 8 jam')), u: '%' },
      { l: 'Asesmen awal ada', v: ok(x => x.has_asm), u: '%' }, { l: 'Alert EWS terbuka', v: ck.filter(x => x.ews_open != null).length, tone: ck.some(x => x.ews_open != null) ? 'warn' : 'ok' }],
    columns: [col('ward', 'Ruang'), col('mrn', 'No. RM'), col('pasien', 'Pasien'), num('hari', 'Hari rawat'), col('ews', 'EWS'), col('miss', 'Belum lengkap')],
    rows: ck.filter(x => x.miss.length).sort((a, b) => (a.ward || '').localeCompare(b.ward || '') || b.miss.length - a.miss.length)
      .map(x => ({ ward: x.ward || 'Belum ada bed', mrn: x.mrn || '—', pasien: initials(x.full_name), hari: Math.max(1, dd(x.sd, today())), ews: x.ews_open != null ? `Skor ${x.ews_open}` : '—', miss: x.miss.join(' · ') })),
    notes: ['Kondisi saat ini (tidak bergantung periode). Hanya pasien dengan item belum lengkap yang ditampilkan.'] };
}

/* ---------- PPA: EWS ---------- */
async function ews({ from, to }) {
  const rows = await safe(q(`SELECT priority, status, tier, EXTRACT(EPOCH FROM (first_ack_at - created_at)) / 60 AS ack_min, (first_ack_at IS NOT NULL AND (ack_due_at IS NULL OR first_ack_at <= ack_due_at)) AS ontime
    FROM ews.alert WHERE created_at >= ${S(1)} AND created_at < ${E(2)} AND status <> 'CANCELLED'`, [from, to]), []);
  const mk = (p, l) => ({ p, total: l.length, ack: l.filter(x => x.ack_min != null).length, med: median(l.map(x => (x.ack_min == null ? null : n0(x.ack_min)))), ontime: pct(l.filter(x => x.ontime).length, l.length),
    esc: l.filter(x => x.status === 'ESCALATED' || x.tier > 1).length, open: l.filter(x => !['CLOSED', 'CANCELLED'].includes(x.status)).length });
  const total = mk('Total', rows);
  return { kpis: [{ l: 'Alert EWS', v: total.total }, { l: 'Direspons tepat waktu', v: total.ontime, u: '%', tone: total.ontime != null && total.ontime < 80 ? 'warn' : 'ok' }, { l: 'Median waktu respons', v: total.med, u: 'menit' }, { l: 'Masih terbuka', v: total.open }],
    columns: [col('p', 'Prioritas'), num('total', 'Alert'), num('ack', 'Direspons'), num('med', 'Median respons (mnt)'), num('ontime', 'Tepat waktu (%)'), num('esc', 'Eskalasi'), num('open', 'Terbuka')],
    rows: ['KRITIS', 'TINGGI', 'SEDANG'].map(p => mk(p, rows.filter(x => x.priority === p))), total };
}

/* ---------- PPA: Triase IGD ---------- */
async function triase({ from, to }) {
  const [rows, over] = await Promise.all([
    safe(q(`SELECT t.level, t.level_suggested, EXTRACT(EPOCH FROM (t.assessed_at - COALESCE(r.arrival_at, r.registered_at, r.created_at))) / 60 AS resp
      FROM triage.assessment t JOIN reg.encounter e ON e.encounter_id = t.encounter_id JOIN reg.registration r ON r.registration_id = e.registration_id
      WHERE t.kind = 'initial' AND t.assessed_at >= ${S(1)} AND t.assessed_at < ${E(2)}`, [from, to]), []),
    safe(one(`SELECT count(*)::int AS n FROM reg.encounter e JOIN LATERAL (SELECT next_due_at FROM triage.assessment t WHERE t.encounter_id = e.encounter_id ORDER BY seq DESC LIMIT 1) t ON true
      WHERE e.encounter_class = 'EMER' AND e.status IN ('arrived', 'in-progress') AND t.next_due_at < now()`), { n: 0 }),
  ]);
  const mk = (lvl, l) => ({ lvl, total: l.length, med: median(l.map(x => Math.max(0, n0(x.resp)))), le5: pct(l.filter(x => n0(x.resp) <= 5).length, l.length),
    over: l.filter(x => x.level_suggested != null && x.level_suggested !== x.level).length });
  const total = mk('Total', rows);
  return { kpis: [{ l: 'Triase awal', v: total.total }, { l: 'Waktu tanggap ≤ 5 menit', v: total.le5, u: '%', tone: total.le5 != null && total.le5 < 100 ? 'warn' : 'ok', sub: 'Standar KMK 47/2018' },
    { l: 'Median waktu tanggap', v: total.med, u: 'menit' }, { l: 'Retriase terlambat (saat ini)', v: over.n, tone: over.n ? 'danger' : 'ok' }],
    columns: [col('lvl', 'Level ESI'), num('total', 'Pasien'), num('med', 'Median tanggap (mnt)'), num('le5', '≤ 5 menit (%)'), num('over', 'Override saran sistem')],
    rows: [1, 2, 3, 4, 5].map(l => mk(`ESI ${l}`, rows.filter(x => x.level === l))), total, bars: { k: 'total', l: 'lvl', title: 'Distribusi level triase' } };
}

/* ---------- PPA: Intensif ---------- */
async function icu({ from, to }) {
  const [stays, resp] = await Promise.all([
    safe(q(`SELECT s.id, s.encounter_id, s.unit_kind, s.admit_at, s.discharge_at, s.discharge_to,
        EXTRACT(EPOCH FROM (LEAST(COALESCE(s.discharge_at, now()), ${E(2)}) - GREATEST(s.admit_at, ${S(1)}))) / 86400 AS days_in,
        EXISTS (SELECT 1 FROM icu.stay s0 WHERE s0.encounter_id = s.encounter_id AND s0.id <> s.id AND s0.status = 'CLOSED' AND s0.discharge_at <= s.admit_at AND s0.discharge_at > s.admit_at - interval '72 hours') AS readmit
      FROM icu.stay s WHERE s.status <> 'ENTERED_IN_ERROR' AND s.admit_at < ${E(2)} AND COALESCE(s.discharge_at, now()) > ${S(1)}`, [from, to]), []),
    safe(q(`SELECT s.unit_kind, r.kind, EXTRACT(EPOCH FROM (LEAST(COALESCE(r.end_at, now()), ${E(2)}) - GREATEST(r.start_at, ${S(1)}))) / 86400 AS days
      FROM icu.resp_support r LEFT JOIN icu.stay s ON s.id = r.stay_id WHERE r.status <> 'ENTERED_IN_ERROR' AND r.start_at < ${E(2)} AND COALESCE(r.end_at, now()) > ${S(1)}`, [from, to]), []),
  ]);
  const inP = d => d && new Date(d) >= new Date(`${from}T00:00:00+07:00`) && new Date(d) < new Date(`${addD(to, 1)}T00:00:00+07:00`);
  const r1 = v => Math.round(v * 10) / 10;
  const mk = (u, l, rs) => { const out = l.filter(x => inP(x.discharge_at)); const dead = out.filter(x => x.discharge_to === 'MENINGGAL').length;
    return { u, masuk: l.filter(x => inP(x.admit_at)).length, hari: r1(sum(l, x => Math.max(0, n0(x.days_in)))), keluar: out.length,
      alos: out.length ? r1(sum(out, x => (new Date(x.discharge_at) - new Date(x.admit_at)) / DAY) / out.length) : null, mati: dead, mort: pct(dead, out.length),
      readmit: l.filter(x => inP(x.admit_at) && x.readmit).length, vent: r1(sum(rs.filter(x => x.kind === 'INVASIVE'), x => Math.max(0, n0(x.days)))),
      niv: r1(sum(rs.filter(x => x.kind !== 'INVASIVE'), x => Math.max(0, n0(x.days)))) }; };
  const units = ['ICU', 'ICCU', 'PICU', 'NICU', 'HCU'];
  const total = mk('Total', stays, resp);
  return { kpis: [{ l: 'Pasien masuk', v: total.masuk }, { l: 'ALOS intensif', v: total.alos, u: 'hari' }, { l: 'Mortalitas', v: total.mort, u: '%' }, { l: 'Hari ventilator', v: total.vent },
    { l: 'Readmisi ≤ 72 jam', v: total.readmit, tone: total.readmit ? 'warn' : 'ok' }],
    columns: [col('u', 'Unit'), num('masuk', 'Masuk'), num('hari', 'Hari rawat'), num('keluar', 'Keluar'), num('alos', 'ALOS (hr)'), num('mati', 'Meninggal'), num('mort', 'Mortalitas (%)'),
      num('readmit', 'Readmisi ≤ 72 jam'), num('vent', 'Hari ventilator'), num('niv', 'Hari NIV/HFNC')],
    rows: [...units.map(u => mk(u, stays.filter(x => x.unit_kind === u), resp.filter(x => x.unit_kind === u))),
      mk('Alat napas tanpa episode intensif', [], resp.filter(x => !units.includes(x.unit_kind)))].filter(r => r.masuk || r.hari || r.keluar || r.vent || r.niv), total,
    notes: ['Angka VAP per 1.000 hari ventilator tersedia di Laporan PPI (denominator hari ventilator yang sama).'] };
}

/* ---------- PPA: Farmasi ---------- */
async function farmasi({ from, to }) {
  const rows = await q(`SELECT e.encounter_class AS cls, rx.status, rx.cito, EXTRACT(EPOCH FROM (rx.dispensed_at - rx.created_at)) / 60 AS svc_min,
      (SELECT count(*) FROM cws.prescription_item i WHERE i.prescription_id = rx.id)::int AS items,
      (SELECT count(*) FROM cws.prescription_item i JOIN cws.drug g ON g.id = i.drug_id WHERE i.prescription_id = rx.id AND g.fornas)::int AS fornas,
      (SELECT count(*) FROM cws.prescription_item i JOIN cws.drug g ON g.id = i.drug_id WHERE i.prescription_id = rx.id AND g.high_alert)::int AS ha
    FROM cws.prescription rx JOIN reg.encounter e ON e.encounter_id = rx.encounter_id WHERE rx.created_at >= ${S(1)} AND rx.created_at < ${E(2)}`, [from, to]);
  const mk = (c, l) => { const ok = l.filter(x => x.status !== 'cancelled'); return { c, total: ok.length, cito: ok.filter(x => x.cito).length, dispensed: ok.filter(x => x.status === 'dispensed').length,
    batal: l.length - ok.length, med: median(ok.filter(x => x.svc_min != null && !x.cito).map(x => n0(x.svc_min))), items: sum(ok, 'items'), fornas: pct(sum(ok, 'fornas'), sum(ok, 'items')), ha: sum(ok, 'ha') }; };
  const total = mk('Total', rows);
  return { kpis: [{ l: 'Resep', v: total.total }, { l: 'Item Fornas', v: total.fornas, u: '%', sub: 'Target INM ≥ 80%', tone: total.fornas != null && total.fornas < 80 ? 'warn' : 'ok' },
    { l: 'Median waktu layanan (non-cito)', v: total.med, u: 'menit' }, { l: 'Item high alert', v: total.ha }],
    columns: [col('c', 'Layanan'), num('total', 'Resep'), num('cito', 'Cito'), num('dispensed', 'Diserahkan'), num('batal', 'Dibatalkan'), num('med', 'Median layanan (mnt)'), num('items', 'Item obat'), num('fornas', 'Fornas (%)'), num('ha', 'High alert')],
    rows: ['AMB', 'EMER', 'IMP'].map(c => mk(CLS[c], rows.filter(x => x.cls === c))), total };
}

/* ---------- PPA: Hasil kritis ---------- */
async function labCrit({ from, to }) {
  const rows = await q(`SELECT o.category, EXTRACT(EPOCH FROM (r.critical_ack_at - r.created_at)) / 60 AS ack_min
    FROM cws.result r JOIN cws.service_order o ON o.id = r.order_id WHERE r.critical AND r.status <> 'superseded' AND r.created_at >= ${S(1)} AND r.created_at < ${E(2)}`, [from, to]);
  const mk = (c, l) => ({ c, total: l.length, ack: l.filter(x => x.ack_min != null).length, le30: l.filter(x => x.ack_min != null && n0(x.ack_min) <= 30).length,
    rate: pct(l.filter(x => x.ack_min != null && n0(x.ack_min) <= 30).length, l.length), med: median(l.map(x => (x.ack_min == null ? null : n0(x.ack_min)))) });
  const cats = [...new Set(rows.map(x => x.category))].sort();
  const total = mk('Total', rows);
  return { kpis: [{ l: 'Hasil kritis', v: total.total }, { l: 'Dilaporkan ≤ 30 menit', v: total.rate, u: '%', sub: 'Target INM 100%', tone: total.total && total.rate < 100 ? 'warn' : 'ok' }, { l: 'Median', v: total.med, u: 'menit' }],
    columns: [col('c', 'Instalasi'), num('total', 'Hasil kritis'), num('ack', 'Dikonfirmasi'), num('le30', '≤ 30 menit'), num('rate', 'Capaian (%)'), num('med', 'Median (mnt)')],
    rows: cats.map(c => mk(c, rows.filter(x => x.category === c))), total };
}

/* ---------- Manajemen: ringkasan & tren ---------- */
const monthRange = (ym, cap) => { const [y, m] = ym.split('-').map(Number); const f = `${ym}-01`; const l = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); return [f, cap && l > cap ? cap : l]; };
const prevMonth = (ym, k) => { let [y, m] = ym.split('-').map(Number); m -= k; while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };
async function mgmt({ from, to }) {
  const ym = to.slice(0, 7);
  const months = [5, 4, 3, 2, 1, 0].map(k => prevMonth(ym, k));
  const [visits, trend] = await Promise.all([
    q(`SELECT CASE WHEN visit_type = 'emergency' THEN 'IGD' WHEN visit_type = 'inpatient' THEN 'Admisi RI' ELSE 'Rawat jalan' END AS k, count(*)::int AS n
       FROM reg.registration WHERE cancelled_at IS NULL AND service_date BETWEEN $1 AND $2 GROUP BY 1`, [from, to]),
    Promise.all(months.map(async m => { const [f, t] = monthRange(m, today()); if (f > today()) return null; const i = await indicatorsFor(f, t);
      const v = await one(`SELECT count(*)::int AS n FROM reg.registration WHERE cancelled_at IS NULL AND visit_type IN ('outpatient','control') AND service_date BETWEEN $1 AND $2`, [f, t]);
      return { bulan: m, rj: v.n, out: i.total.out, bor: i.total.bor, alos: i.total.alos, toi: i.total.toi, bto: i.total.bto, ndr: i.total.ndr, gdr: i.total.gdr }; })),
  ]);
  const cur = await indicatorsFor(from, to);
  const g = k => visits.find(x => x.k === k)?.n || 0;
  return { kpis: [{ l: 'Kunjungan rawat jalan', v: g('Rawat jalan') }, { l: 'Kunjungan IGD', v: g('IGD') }, { l: 'Pasien keluar RI', v: cur.total.out }, { l: 'BOR', v: cur.total.bor, u: '%' },
    { l: 'ALOS', v: cur.total.alos, u: 'hari' }, { l: 'GDR', v: cur.total.gdr, u: '‰' }],
    columns: [col('bulan', 'Bulan'), num('rj', 'Kunjungan RJ'), num('out', 'Pasien keluar RI'), ...IND_COLS],
    rows: trend.filter(Boolean), bars: { k: 'bor', l: 'bulan', title: 'Tren BOR 6 bulan (%)', max: 100 },
    notes: ['Tabel = tren 6 bulan terakhir hingga bulan akhir periode. Indikator di kartu atas = periode terpilih.'] };
}

/* ---------- Manajemen: 13 INM ---------- */
async function inmAuto(from, to) {
  const P = [from, to];
  const r = await Promise.all([
    safe(one(`SELECT COALESCE(sum(bundle_met), 0)::int AS num, COALESCE(sum(bundle_eligible), 0)::int AS den FROM ppi.audit_obs WHERE type_code = 'HH' AND status = 'FINAL' AND observed_at >= ${S(1)} AND observed_at < ${E(2)}`, P), null),
    safe(one(`SELECT COALESCE(sum(bundle_met), 0)::int AS num, COALESCE(sum(bundle_eligible), 0)::int AS den FROM ppi.audit_obs WHERE type_code = 'APD' AND status = 'FINAL' AND observed_at >= ${S(1)} AND observed_at < ${E(2)}`, P), null),
    safe(one(`SELECT count(*) FILTER (WHERE (k.times->>'first_incision')::timestamptz - COALESCE(rq.submitted_at, rq.created_at) <= interval '30 minutes')::int AS num, count(*)::int AS den
      FROM orms.request rq JOIN orms.surgical_case k ON k.request_id = rq.request_id WHERE rq.urgency = 'EMERGENCY' AND k.times ? 'first_incision'
        AND (rq.procedures::text ~* '(sesar|caesar|sectio|\\m74\\.[0-9])' OR rq.diagnosis ~* '(sesar|caesar|sectio)')
        AND (k.times->>'first_incision')::timestamptz >= ${S(1)} AND (k.times->>'first_incision')::timestamptz < ${E(2)}`, P), null),
    safe(one(`SELECT count(*) FILTER (WHERE w <= 60)::int AS num, count(*)::int AS den FROM (
        SELECT EXTRACT(EPOCH FROM (f.t - COALESCE(r.arrival_at, r.registered_at, r.created_at))) / 60 AS w FROM reg.registration r JOIN reg.encounter e ON e.registration_id = r.registration_id
        JOIN LATERAL (SELECT min(n.created_at) AS t FROM cws.clinical_note n JOIN users u ON u.id = n.author_id JOIN user_groups g ON g.id = u.group_id
          WHERE n.encounter_id = e.encounter_id AND n.status <> 'entered-in-error' AND g.kode ~ '^(DOKTER|PPDS)') f ON f.t IS NOT NULL
        WHERE r.cancelled_at IS NULL AND r.visit_type IN ('outpatient', 'control') AND r.service_date BETWEEN $1 AND $2) x`, P), null),
    safe(one(`SELECT count(*) FILTER (WHERE (times->>'in_or')::timestamptz > scheduled_start + interval '60 minutes')::int AS num, count(*)::int AS den FROM orms.surgical_case
      WHERE urgency = 'ELECTIVE' AND times ? 'in_or' AND scheduled_start >= ${S(1)} AND scheduled_start < ${E(2)}`, P), null),
    safe(one(`WITH days AS (SELECT e.encounter_id, g::date AS d FROM reg.encounter e,
        generate_series(GREATEST(${WIBD('e.period_start')} + 1, $1::date), LEAST(COALESCE(${WIBD('e.period_end')}, $2::date), $2::date, ${WIBD('now()')}), interval '1 day') g
        WHERE e.encounter_class = 'IMP' AND e.status <> 'cancelled' AND e.period_start IS NOT NULL AND e.period_start < ${E(2)} AND (e.period_end IS NULL OR e.period_end >= ${S(1)}))
      SELECT count(*) FILTER (WHERE f.t BETWEEN time '08:00' AND time '14:00')::int AS num, count(*)::int AS den FROM days
      LEFT JOIN LATERAL (SELECT min((n.created_at AT TIME ZONE 'Asia/Jakarta')::time) AS t FROM cws.clinical_note n JOIN users u ON u.id = n.author_id JOIN user_groups g ON g.id = u.group_id
        WHERE n.encounter_id = days.encounter_id AND ${WIBD('n.created_at')} = days.d AND n.status <> 'entered-in-error' AND g.kode ~ '^(DOKTER|PPDS)') f ON true`, P), null),
    safe(one(`SELECT count(*) FILTER (WHERE r.critical_ack_at - r.created_at <= interval '30 minutes')::int AS num, count(*)::int AS den FROM cws.result r
      WHERE r.critical AND r.status <> 'superseded' AND r.created_at >= ${S(1)} AND r.created_at < ${E(2)}`, P), null),
    safe(one(`SELECT count(*) FILTER (WHERE x.items = x.fornas)::int AS num, count(*)::int AS den FROM (
        SELECT (SELECT count(*) FROM cws.prescription_item i WHERE i.prescription_id = rx.id) AS items,
          (SELECT count(*) FROM cws.prescription_item i JOIN cws.drug g ON g.id = i.drug_id WHERE i.prescription_id = rx.id AND g.fornas) AS fornas
        FROM cws.prescription rx JOIN reg.encounter e ON e.encounter_id = rx.encounter_id JOIN reg.registration r ON r.registration_id = e.registration_id
        LEFT JOIN reg.payer py ON py.code = r.payer_code
        WHERE rx.status <> 'cancelled' AND (py.payer_group = 'jkn' OR r.payer_code = 'BPJS') AND rx.created_at >= ${S(1)} AND rx.created_at < ${E(2)}) x WHERE x.items > 0`, P), null),
    safe(one(`SELECT count(c.id) FILTER (WHERE c.done)::int AS num, count(a.id)::int AS den FROM cws.encounter_pathway ep
      JOIN reg.encounter e ON e.encounter_id = ep.encounter_id
      JOIN cws.pathway_activity a ON a.pathway_id = ep.pathway_id AND a.required
        AND a.day_no <= GREATEST(1, (COALESCE(${WIBD('ep.ended_at')}, LEAST($2::date, ${WIBD('now()')})) - ${WIBD('ep.started_at')}) + 1)
      LEFT JOIN cws.pathway_check c ON c.encounter_pathway_id = ep.id AND c.activity_id = a.id
      WHERE ep.started_at >= ${S(1)} AND ep.started_at < ${E(2)}`, P), null),
  ]);
  const [hh, apd, sc, wt, delay, visite, crit, fornas, cp] = r;
  return { INM01: hh, INM02: apd, INM04: sc, INM05: wt, INM06: delay, INM07: visite, INM08: crit, INM09: fornas, INM10: cp };
}
async function inm({ from, to }) {
  // Input manual bulanan hanya dipakai bila periode = satu bulan penuh, agar semua indikator diukur pada periode yang sama
  const ym = monthOf(from, to);
  const [auto, manual] = await Promise.all([inmAuto(from, to), ym ? safe(q(`SELECT indicator_code AS code, numerator, denominator, note FROM rpt.manual_value WHERE period = $1`, [ym]), []) : []]);
  const rows = INM.map(i => {
    const m = manual.find(x => x.code === i.code);
    const a = i.src === 'auto' ? auto[i.code] : null;
    const numV = a ? n0(a.num) : m ? n0(m.numerator) : null, den = a ? n0(a.den) : m ? n0(m.denominator) : null;
    const v = den ? (i.no === 13 && m ? Math.round((numV / den) * 100) / 100 : pct(numV, den)) : null;
    const met = v == null ? null : i.dir === 'gte' ? v >= i.target : v <= i.target;
    return { no: i.no, code: i.code, name: i.name, target: i.target === 100 ? '100%' : `${i.dir === 'gte' ? '≥' : '≤'} ${i.target}${i.no === 13 ? '' : '%'}`, num: numV, den, value: v,
      status: v == null ? 'Belum ada data' : met ? 'Tercapai' : 'Belum tercapai', src: i.src === 'auto' ? 'Otomatis RME' : m ? 'Input manual' : 'Input manual (kosong)', def: i.def, manual: i.src === 'manual', note: m?.note || '' };
  });
  const withData = rows.filter(x => x.value != null);
  return { period: ym, kpis: [{ l: 'Indikator tercapai', v: rows.filter(x => x.status === 'Tercapai').length, sub: `dari ${withData.length} yang berdata`, tone: 'ok' },
    { l: 'Belum tercapai', v: rows.filter(x => x.status === 'Belum tercapai').length, tone: rows.some(x => x.status === 'Belum tercapai') ? 'danger' : 'ok' },
    { l: 'Belum ada data', v: rows.length - withData.length, tone: rows.length > withData.length ? 'warn' : 'ok' }],
    columns: [num('no', 'No'), col('name', 'Indikator Nasional Mutu', { wide: true }), col('target', 'Target'), num('num', 'Numerator'), num('den', 'Denominator'), num('value', 'Capaian'), col('status', 'Status', { status: true }), col('src', 'Sumber'), col('def', 'Definisi operasional (RME)', { wide: true })],
    rows, notes: ['INM 13 (kepuasan pasien) memakai skala IKM: numerator = nilai total, denominator = jumlah responden.',
      ym ? `Input manual berlaku untuk bulan ${ym}.` : 'Periode bukan satu bulan penuh: indikator input manual tidak ditampilkan. Pilih satu bulan kalender untuk laporan INM resmi.'] };
}

/* ---------- Manajemen: per KSM ---------- */
async function ksm({ from, to }) {
  const eps = (await inpatients(from, to)).filter(x => x.out);
  const by = new Map();
  for (const e of eps) { const k = e.clinic || 'Tanpa KSM'; if (!by.has(k)) by.set(k, []); by.get(k).push(e); }
  const mk = (k, l) => ({ ksm: k, out: l.length, alos: l.length ? Math.round((sum(l, 'los') / l.length) * 10) / 10 : null, mati: l.filter(x => x.dead).length,
    gdr: l.length ? Math.round((l.filter(x => x.dead).length / l.length) * 10000) / 10 : null, readmit: l.filter(x => x.readmit30).length, readmitPct: pct(l.filter(x => x.readmit30).length, l.length),
    coded: pct(l.filter(x => x.dx_code).length, l.length) });
  const rows = [...by.entries()].map(([k, v]) => mk(k, v)).sort((a, b) => b.out - a.out);
  return { columns: [col('ksm', 'KSM / poli asal'), num('out', 'Pasien keluar'), num('alos', 'ALOS (hr)'), num('mati', 'Mati'), num('gdr', 'GDR (‰)'), num('readmit', 'Readmisi ≤ 30 hr'), num('readmitPct', 'Readmisi (%)'), num('coded', 'Terkode (%)')],
    rows, total: mk('Total', eps), bars: { k: 'out', l: 'ksm', title: 'Pasien keluar per KSM' },
    notes: ['Analisis antar-KSM perlu mempertimbangkan case-mix (tingkat keparahan) — bukan untuk pemeringkatan individu dokter.'] };
}

/* ---------- Manajemen: estimasi nilai layanan ---------- */
async function tarif({ from, to }) {
  const rows = await safe(q(`WITH v AS (SELECT r.clinic_code, COALESCE(r.service_line, 'reguler') AS sl, count(*)::int AS n FROM reg.registration r
      WHERE r.cancelled_at IS NULL AND r.visit_type IN ('outpatient', 'control') AND r.service_date BETWEEN $1 AND $2 GROUP BY 1, 2)
    SELECT COALESCE(c.name, v.clinic_code, 'Tanpa poli') AS clinic, v.sl, v.n, s.code AS svc, t.total::float AS tarif FROM v LEFT JOIN reg.clinic c ON c.code = v.clinic_code
    LEFT JOIN LATERAL (SELECT s.code FROM hcs.service s WHERE s.clinic_code = v.clinic_code AND s.care_setting = 'RJ' AND s.is_active AND s.service_line = v.sl ORDER BY s.sort_order, s.code LIMIT 1) s ON true
    LEFT JOIN LATERAL (SELECT t.total FROM hcs.tariff t JOIN hcs.tariff_schedule ts ON ts.id = t.schedule_id WHERE ts.status = 'ACTIVE' AND ts.payer_scope = 'UMUM'
      AND ts.effective_from <= $2 AND (ts.effective_to IS NULL OR ts.effective_to >= $1) AND t.item_type = 'LAYANAN' AND t.item_code = s.code AND t.class_code = 'NONE'
      ORDER BY ts.effective_from DESC LIMIT 1) t ON true ORDER BY v.n DESC`, [from, to]), []);
  const list = rows.map(x => ({ clinic: x.clinic, sl: x.sl === 'eksekutif' ? 'Eksekutif' : 'Reguler', n: x.n, tarif: x.tarif, nilai: x.tarif != null ? Math.round(x.tarif * x.n) : null, ket: !x.svc ? 'Layanan belum dipetakan ke poli' : x.tarif == null ? 'Tarif aktif belum ada' : '' }));
  const tot = sum(list, x => x.nilai || 0);
  return { kpis: [{ l: 'Kunjungan RJ', v: sum(list, 'n') }, { l: 'Estimasi nilai layanan', v: tot, u: 'Rp', money: true }, { l: 'Poli tanpa tarif', v: list.filter(x => x.nilai == null).length, tone: list.some(x => x.nilai == null) ? 'warn' : 'ok' }],
    columns: [col('clinic', 'Poli'), col('sl', 'Lini'), num('n', 'Kunjungan'), num('tarif', 'Tarif per kunjungan (Rp)', { money: true }), num('nilai', 'Estimasi (Rp)', { money: true }), col('ket', 'Keterangan')],
    rows: list, total: { clinic: 'Total', sl: '', n: sum(list, 'n'), tarif: null, nilai: tot, ket: '' }, bars: { k: 'nilai', l: 'clinic', title: 'Estimasi nilai layanan per poli', money: true },
    notes: ['Hanya tarif layanan kunjungan (jasa sarana + jasa pelayanan). Tindakan, obat, dan penunjang belum termasuk.'] };
}

const RUN = { rl31, rl32, rl33, rl34, rl35, rl310, rl312, rl319, rl41, rl42, rl43, rl51, rl52, rl53, coding, skdr, stp, mpdn, satusehat,
  ppa_doc: ppaDoc, ews, triase, icu, farmasi, lab_crit: labCrit, mgmt, inm, ksm, tarif };

/* ---------- Kunci periode (snapshot + SHA-256) ---------- */
const hashOf = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
export const getLock = (code, period) => (period ? one(`SELECT report_code, period, status, sha256, revision, note, locked_at, reopened_at, reopen_reason,
    (SELECT nama FROM users WHERE id = l.locked_by) AS locked_by_name FROM rpt.period_lock l WHERE report_code = $1 AND period = $2`, [code, period]) : null);

export async function runReport(code, { from, to }) {
  const def = REPORT[code];
  if (!def || !RUN[code]) return null;
  const period = def.lockable ? monthOf(from, to) : null;
  if (period) {
    const lock = await safe(one(`SELECT l.snapshot, l.sha256, l.revision, l.locked_at, l.note, u.nama AS by FROM rpt.period_lock l LEFT JOIN users u ON u.id = l.locked_by
      WHERE l.report_code = $1 AND l.period = $2 AND l.status = 'LOCKED'`, [code, period]), null);
    if (lock) return { ...lock.snapshot, lock: { period, sha256: lock.sha256, revision: lock.revision, at: lock.locked_at, by: lock.by, note: lock.note } };
  }
  const data = await RUN[code]({ from, to });
  return { ...data, from, to, generated_at: new Date().toISOString(), lockPeriod: period };
}

export async function lockReport(user, code, { from, to, note }) {
  const period = monthOf(from, to);
  if (!REPORT[code]?.lockable || !period) return { error: 'Kunci periode hanya untuk laporan bulanan dengan periode satu bulan penuh.' };
  if (to >= today()) return { error: 'Bulan ini belum selesai. Periode hanya dapat dikunci setelah bulan berakhir.' };
  const cur = await one(`SELECT status, revision FROM rpt.period_lock WHERE report_code = $1 AND period = $2`, [code, period]);
  if (cur?.status === 'LOCKED') return { error: 'Periode ini sudah dikunci.' };
  const data = await RUN[code]({ from, to });
  const snap = { ...data, from, to, generated_at: new Date().toISOString(), lockPeriod: period };
  const sha = hashOf(snap);
  const [up] = await tx([
    [`INSERT INTO rpt.period_lock (report_code, period, status, snapshot, sha256, revision, note, locked_by) VALUES ($1,$2,'LOCKED',$3,$4,1,$5,$6)
      ON CONFLICT (report_code, period) DO UPDATE SET status = 'LOCKED', snapshot = EXCLUDED.snapshot, sha256 = EXCLUDED.sha256, revision = rpt.period_lock.revision + 1,
        note = EXCLUDED.note, locked_by = EXCLUDED.locked_by, locked_at = now() WHERE rpt.period_lock.status <> 'LOCKED' RETURNING revision`,
    [code, period, JSON.stringify(snap), sha, String(note || '').slice(0, 500), user.id]],
  ]);
  const rev = up?.[0]?.revision;
  if (!rev) return { error: 'Periode ini sudah dikunci.' };
  await q(`INSERT INTO rpt.log (actor_id, action, report_code, period, detail) VALUES ($1, 'LOCK', $2, $3, $4)`, [user.id, code, period, JSON.stringify({ sha256: sha, revision: rev })]);
  return { ok: true, period, sha256: sha };
}
export async function reopenReport(user, code, { period, reason }) {
  const why = String(reason || '').trim();
  if (why.length < 10) return { error: 'Tuliskan alasan buka kunci (minimal 10 karakter).', field: 'reason' };
  const cur = await one(`SELECT status, sha256 FROM rpt.period_lock WHERE report_code = $1 AND period = $2`, [code, period]);
  if (cur?.status !== 'LOCKED') return { error: 'Periode ini tidak dalam keadaan terkunci.' };
  await tx([
    [`UPDATE rpt.period_lock SET status = 'REOPENED', reopened_by = $3, reopened_at = now(), reopen_reason = $4 WHERE report_code = $1 AND period = $2`, [code, period, user.id, why.slice(0, 500)]],
    [`INSERT INTO rpt.log (actor_id, action, report_code, period, detail) VALUES ($1, 'REOPEN', $2, $3, $4)`, [user.id, code, period, JSON.stringify({ reason: why.slice(0, 500), prev_sha256: cur.sha256 })]],
  ]);
  return { ok: true };
}
export async function saveManual(user, { code, period, numerator, denominator, note }) {
  const def = INM.find(i => i.code === code && i.src === 'manual');
  if (!def) return { error: 'Indikator ini dihitung otomatis dari RME.' };
  if (!/^\d{4}-\d{2}$/.test(period || '')) return { error: 'Periode tidak valid.' };
  if ([numerator, denominator].some(v => v == null || String(v).trim() === '')) return { error: 'Numerator dan denominator wajib diisi.', field: numerator == null || String(numerator).trim() === '' ? 'numerator' : 'denominator' };
  const nu = Number(numerator), de = Number(denominator);
  if (!Number.isFinite(nu) || nu < 0) return { error: 'Numerator harus angka ≥ 0.', field: 'numerator' };
  if (!Number.isFinite(de) || de <= 0) return { error: 'Denominator harus angka > 0.', field: 'denominator' };
  if (def.no !== 13 && nu > de) return { error: 'Numerator tidak boleh melebihi denominator.', field: 'numerator' };
  const locked = await one(`SELECT 1 FROM rpt.period_lock WHERE report_code = 'inm' AND period = $1 AND status = 'LOCKED'`, [period]);
  if (locked) return { error: 'Laporan INM periode ini sudah dikunci. Buka kunci dulu untuk mengubah.' };
  await tx([
    [`INSERT INTO rpt.manual_value (indicator_code, period, numerator, denominator, note, updated_by) VALUES ($1,$2,$3,$4,$5,$6)
      ON CONFLICT (indicator_code, period) DO UPDATE SET numerator = EXCLUDED.numerator, denominator = EXCLUDED.denominator, note = EXCLUDED.note, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [code, period, nu, de, String(note || '').slice(0, 500), user.id]],
    [`INSERT INTO rpt.log (actor_id, action, report_code, period, detail) VALUES ($1, 'MANUAL', 'inm', $2, $3)`, [user.id, period, JSON.stringify({ code, numerator: nu, denominator: de })]],
  ]);
  return { ok: true };
}
/* Wajib berhasil sebelum CSV dikirim: kegagalan pencatatan menggagalkan ekspor (jejak audit tidak boleh hilang) */
export const logExport = (user, code, from, to, rows) => q(`INSERT INTO rpt.log (actor_id, action, report_code, period, detail) VALUES ($1, 'EXPORT', $2, $3, $4)`,
  [user.id, code, `${from}..${to}`, JSON.stringify({ rows })]);

/* CSV (pemisah koma, BOM UTF-8 agar terbaca Excel) */
export function toCsv(def, data) {
  const esc = v => { const s = v == null ? '' : String(v); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const cols = data.columns || [];
  const lines = [[def.title], [`Periode ${data.from} s.d. ${data.to}`], [`Status format: ${def.status === 'verified' ? 'mengikuti acuan resmi' : 'ASUMSI — belum diverifikasi dengan template resmi'}`], [],
    cols.map(c => c.l), ...(data.rows || []).map(r => cols.map(c => r[c.k])), ...(data.total ? [cols.map(c => data.total[c.k])] : [])];
  if (data.lock) lines.push([], [`Terkunci rev. ${data.lock.revision} — SHA-256 ${data.lock.sha256}`]);
  return '﻿' + lines.map(l => l.map(esc).join(',')).join('\n');
}
