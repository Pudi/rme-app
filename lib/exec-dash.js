import 'server-only';
import { q, one } from './db';

/* Beranda — Dashboard Eksekutif (v0.77.0). Hanya angka agregat (tanpa identitas pasien/pegawai).
   Sumber: reg.registration/encounter (kunjungan), reg.clinic (lini spesialis/eksekutif), reg.payer, cws.diagnosis,
   rwm.bed (BOR), reg.queue_ticket, cws.prescription, sessions & login_log (penggunaan sistem). */
const DAY = 864e5;
const wibToday = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const addDays = (d, n) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
export const PERIODS = { today: 'Hari ini', yesterday: 'Kemarin', '7d': '7 hari terakhir', '30d': '30 hari terakhir', month: 'Bulan ini' };

export function periodRange(p) {
  const t = wibToday();
  let from = t, to = t;
  if (p === 'yesterday') from = to = addDays(t, -1);
  else if (p === '7d') from = addDays(t, -6);
  else if (p === '30d') from = addDays(t, -29);
  else if (p === 'month') from = `${t.slice(0, 8)}01`;
  const len = Math.round((Date.parse(to) - Date.parse(from)) / DAY) + 1;
  return { key: PERIODS[p] ? p : 'today', from, to, prevFrom: addDays(from, -len), prevTo: addDays(from, -1), len, today: t };
}

const CAT = `CASE WHEN r.visit_type = 'emergency' THEN 'igd' WHEN r.visit_type = 'inpatient' THEN 'rwi' WHEN c.service_line = 'eksekutif' THEN 'eks' ELSE 'rwj' END`;
const REG_FROM = `reg.registration r LEFT JOIN reg.clinic c ON c.code = r.clinic_code WHERE r.cancelled_at IS NULL`;
const WIBD = col => `(${col} AT TIME ZONE 'Asia/Jakarta')::date`;
const safe = (p, d) => p.catch(e => { console.error('[exec-dash]', e.message); return d; });
const pct = (a, b) => (b ? Math.round(((a - b) / b) * 1000) / 10 : null);

async function visits(R) {
  const rows = await safe(q(`SELECT ${CAT} AS k, count(*) FILTER (WHERE r.service_date BETWEEN $1 AND $2)::int AS n,
      count(*) FILTER (WHERE r.service_date BETWEEN $3 AND $4)::int AS prev
    FROM ${REG_FROM} AND r.service_date BETWEEN $3 AND $2 GROUP BY 1`, [R.from, R.to, R.prevFrom, R.prevTo]), []);
  const g = k => rows.find(x => x.k === k) || { n: 0, prev: 0 };
  const total = rows.reduce((a, x) => a + x.n, 0), prevTotal = rows.reduce((a, x) => a + x.prev, 0);
  return { total, prevTotal, delta: pct(total, prevTotal), igd: g('igd'), rwj: g('rwj'), eks: g('eks'), rwiReg: g('rwi') };
}
async function inpatient(R) {
  const [act, adm, beds] = await Promise.all([
    safe(one(`SELECT count(*)::int AS n FROM reg.encounter WHERE encounter_class = 'IMP' AND status IN ('arrived','in-progress','onleave')`), { n: 0 }),
    safe(one(`SELECT count(*) FILTER (WHERE ${WIBD('period_start')} BETWEEN $1 AND $2)::int AS n, count(*) FILTER (WHERE ${WIBD('period_start')} BETWEEN $3 AND $4)::int AS prev
      FROM reg.encounter WHERE encounter_class = 'IMP' AND period_start IS NOT NULL`, [R.from, R.to, R.prevFrom, R.prevTo]), { n: 0, prev: 0 }),
    safe(one(`SELECT count(*) FILTER (WHERE b.status = 'occupied')::int AS occ, count(*)::int AS tot
      FROM rwm.bed b JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id
      WHERE b.is_operational AND w.is_active AND w.care_type = 'inpatient'`), { occ: 0, tot: 0 }),
  ]);
  return { active: act.n, admissions: adm.n, admPrev: adm.prev, occupied: beds.occ, beds: beds.tot, bor: beds.tot ? Math.round((beds.occ / beds.tot) * 1000) / 10 : null };
}

/* tren: per hari (7/30/90) atau per bulan (12) */
export async function trend(range) {
  const t = wibToday();
  const monthly = range === '12m';
  const n = monthly ? 12 : range === '30d' ? 30 : range === '90d' ? 90 : 7;
  const from = monthly ? `${addDays(`${t.slice(0, 8)}01`, -334).slice(0, 8)}01` : addDays(t, -(n - 1));
  const bucket = monthly ? `to_char(%s, 'YYYY-MM')` : `to_char(%s, 'YYYY-MM-DD')`;
  const [reg, adm] = await Promise.all([
    safe(q(`SELECT ${bucket.replace('%s', 'r.service_date')} AS b, ${CAT} AS k, count(*)::int AS n FROM ${REG_FROM} AND r.service_date BETWEEN $1 AND $2 GROUP BY 1, 2`, [from, t]), []),
    safe(q(`SELECT ${bucket.replace('%s', WIBD('period_start'))} AS b, count(*)::int AS n FROM reg.encounter WHERE encounter_class = 'IMP' AND ${WIBD('period_start')} BETWEEN $1 AND $2 GROUP BY 1`, [from, t]), []),
  ]);
  const keys = [];
  if (monthly) { let [y, m] = from.split('-').map(Number); for (let i = 0; i < 12; i++) { keys.push(`${y}-${String(m).padStart(2, '0')}`); m++; if (m > 12) { m = 1; y++; } } }
  else for (let i = 0; i < n; i++) keys.push(addDays(from, i));
  const get = (b, k) => reg.find(x => x.b === b && x.k === k)?.n || 0;
  return { monthly, points: keys.map(b => ({ b, igd: get(b, 'igd'), rwj: get(b, 'rwj'), eks: get(b, 'eks'), rwi: (adm.find(x => x.b === b)?.n || 0) + get(b, 'rwi') })) };
}

async function diagnoses(R, limit = 10) {
  const rows = await safe(q(`SELECT d.code, max(d.display) AS display, count(DISTINCT d.encounter_id)::int AS n
    FROM cws.diagnosis d WHERE d.status <> 'entered-in-error' AND ${WIBD('d.created_at')} BETWEEN $1 AND $2 GROUP BY d.code ORDER BY n DESC, d.code LIMIT $3`, [R.from, R.to, limit]), []);
  const tot = await safe(one(`SELECT count(DISTINCT encounter_id)::int AS n FROM cws.diagnosis WHERE status <> 'entered-in-error' AND ${WIBD('created_at')} BETWEEN $1 AND $2`, [R.from, R.to]), { n: 0 });
  return { rows, total: tot.n };
}
async function payers(R) {
  return safe(q(`SELECT COALESCE(p.payer_group, 'lainnya') AS g, COALESCE(max(p.name), 'Lainnya') AS name, r.payer_code AS code, count(*)::int AS n
    FROM ${REG_FROM.replace('WHERE', 'LEFT JOIN reg.payer p ON p.code = r.payer_code WHERE')} AND r.service_date BETWEEN $1 AND $2 GROUP BY 1, 3 ORDER BY n DESC`, [R.from, R.to]), []);
}
async function usage() {
  const [online, fail, hourly, methods, byGroup] = await Promise.all([
    safe(one(`SELECT count(DISTINCT user_id) FILTER (WHERE last_seen_at > now() - interval '15 minutes')::int AS now,
        count(DISTINCT user_id) FILTER (WHERE last_seen_at > now() - interval '24 hours')::int AS day,
        count(DISTINCT user_id) FILTER (WHERE last_seen_at BETWEEN now() - interval '48 hours' AND now() - interval '24 hours')::int AS prev_day
      FROM sessions WHERE revoked_at IS NULL`), { now: 0, day: 0, prev_day: 0 }),
    safe(one(`SELECT count(*) FILTER (WHERE created_at > now() - interval '24 hours')::int AS n, count(*) FILTER (WHERE created_at BETWEEN now() - interval '48 hours' AND now() - interval '24 hours')::int AS prev
      FROM login_log WHERE event_type = 'LOGIN' AND NOT success`), { n: 0, prev: 0 }),
    safe(q(`SELECT extract(hour FROM created_at AT TIME ZONE 'Asia/Jakarta')::int AS h, count(*) FILTER (WHERE success)::int AS ok, count(*) FILTER (WHERE NOT success)::int AS bad
      FROM login_log WHERE event_type = 'LOGIN' AND created_at > now() - interval '24 hours' GROUP BY 1`), []),
    safe(q(`SELECT method, count(*)::int AS n FROM login_log WHERE event_type = 'LOGIN' AND success AND created_at > now() - interval '30 days' GROUP BY 1 ORDER BY n DESC`), []),
    safe(q(`SELECT g.nama AS name, count(DISTINCT s.user_id)::int AS n FROM sessions s JOIN users u ON u.id = s.user_id JOIN user_groups g ON g.id = u.group_id
      WHERE s.revoked_at IS NULL AND s.last_seen_at > now() - interval '24 hours' GROUP BY 1 ORDER BY n DESC LIMIT 8`), []),
  ]);
  const nowH = new Date(Date.now() + 7 * 3600e3).getUTCHours();
  const hours = Array.from({ length: 24 }, (_, i) => (nowH + 1 + i) % 24).map(h => ({ h, ok: hourly.find(x => x.h === h)?.ok || 0, bad: hourly.find(x => x.h === h)?.bad || 0 }));
  return { online: online.now, active24: online.day, activePrev: online.prev_day, failed: fail.n, failedPrev: fail.prev, failDelta: pct(fail.n, fail.prev), activeDelta: pct(online.day, online.prev_day), hours, methods, byGroup };
}

async function clinical(R) {
  const [poli, esi, dx] = await Promise.all([
    safe(q(`SELECT COALESCE(c.name, 'Lainnya') AS name, c.service_line AS line, count(*)::int AS n FROM ${REG_FROM} AND r.visit_type <> 'emergency' AND r.service_date BETWEEN $1 AND $2
      GROUP BY 1, 2 ORDER BY n DESC LIMIT 12`, [R.from, R.to]), []),
    safe(q(`SELECT COALESCE(e.triage_level, 0) AS l, count(*)::int AS n FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id
      WHERE r.visit_type = 'emergency' AND r.cancelled_at IS NULL AND r.service_date BETWEEN $1 AND $2 GROUP BY 1 ORDER BY 1`, [R.from, R.to]), []),
    diagnoses(R, 15),
  ]);
  return { poli, esi, diagnoses: dx };
}
async function operational(R) {
  const [wards, beds, queue, rx] = await Promise.all([
    safe(q(`SELECT w.name, count(*) FILTER (WHERE b.status = 'occupied')::int AS occ, count(*)::int AS tot
      FROM rwm.bed b JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id
      WHERE b.is_operational AND w.is_active AND w.care_type = 'inpatient' GROUP BY w.name HAVING count(*) > 0 ORDER BY count(*) FILTER (WHERE b.status = 'occupied')::float / count(*) DESC, w.name LIMIT 14`), []),
    safe(q(`SELECT b.status, count(*)::int AS n FROM rwm.bed b JOIN rwm.room ro ON ro.room_id = b.room_id JOIN rwm.ward w ON w.ward_id = ro.ward_id
      WHERE w.is_active AND w.care_type = 'inpatient' GROUP BY 1`), []),
    safe(q(`SELECT status, count(*)::int AS n FROM reg.queue_ticket WHERE queue_date = $1 GROUP BY 1`, [R.today]), []),
    safe(q(`SELECT status, count(*)::int AS n FROM cws.prescription WHERE ${WIBD('created_at')} BETWEEN $1 AND $2 GROUP BY 1`, [R.from, R.to]), []),
  ]);
  return { wards, beds, queue, rx };
}
async function quality(R) {
  const [triage, rx, los, self, chemo] = await Promise.all([
    safe(one(`SELECT percentile_cont(.5) WITHIN GROUP (ORDER BY extract(epoch FROM e.triage_at - COALESCE(r.arrival_at, r.registered_at, r.created_at)) / 60) AS med, count(*)::int AS n
      FROM reg.encounter e JOIN reg.registration r ON r.registration_id = e.registration_id
      WHERE r.visit_type = 'emergency' AND e.triage_at IS NOT NULL AND r.service_date BETWEEN $1 AND $2 AND e.triage_at >= COALESCE(r.arrival_at, r.registered_at, r.created_at)`, [R.from, R.to]), {}),
    safe(one(`SELECT percentile_cont(.5) WITHIN GROUP (ORDER BY extract(epoch FROM verified_at - created_at) / 60) AS med, count(*)::int AS n
      FROM cws.prescription WHERE verified_at IS NOT NULL AND verified_at > created_at AND ${WIBD('created_at')} BETWEEN $1 AND $2`, [R.from, R.to]), {}),
    safe(one(`SELECT avg(extract(epoch FROM period_end - period_start) / 86400) AS avg, count(*)::int AS n FROM reg.encounter
      WHERE encounter_class = 'IMP' AND period_end IS NOT NULL AND ${WIBD('period_end')} BETWEEN $1 AND $2`, [R.from, R.to]), {}),
    safe(one(`SELECT count(*) FILTER (WHERE registration_channel IN ('kiosk','web','mobile'))::int AS self, count(*)::int AS n FROM reg.registration
      WHERE cancelled_at IS NULL AND visit_type <> 'emergency' AND service_date BETWEEN $1 AND $2`, [R.from, R.to]), {}),
    safe(one(`SELECT count(*) FILTER (WHERE status = 'given')::int AS given, count(*) FILTER (WHERE status IN ('given','postponed'))::int AS n
      FROM onko.session WHERE planned_date BETWEEN $1 AND $2`, [R.from, R.to]), {}),
  ]);
  const num = v => (v == null ? null : Math.round(Number(v) * 10) / 10);
  return [
    { k: 'triage', label: 'Waktu tunggu triase IGD', unit: 'menit', value: num(triage.med), n: triage.n || 0, target: 5, dir: 'lower', note: 'median kedatangan → triase' },
    { k: 'rx', label: 'Waktu telaah resep', unit: 'menit', value: num(rx.med), n: rx.n || 0, target: 30, dir: 'lower', note: 'median order → verifikasi farmasi' },
    { k: 'los', label: 'Rata-rata lama rawat (ALOS)', unit: 'hari', value: num(los.avg), n: los.n || 0, target: 6, dir: 'lower', note: 'pasien pulang rawat inap; ideal 6–9 hari' },
    { k: 'self', label: 'Pendaftaran mandiri', unit: '%', value: self.n ? num((self.self / self.n) * 100) : null, n: self.n || 0, target: 30, dir: 'higher', note: 'kiosk/web/mobile dari kunjungan non-IGD' },
    { k: 'chemo', label: 'Kemoterapi tepat jadwal', unit: '%', value: chemo.n ? num((chemo.given / chemo.n) * 100) : null, n: chemo.n || 0, target: 90, dir: 'higher', note: 'sesi diberikan vs ditunda' },
  ];
}

function insights(v, ip, dx) {
  const out = [];
  if (v.delta != null) out.push({ k: 'visit', tone: v.delta >= 0 ? 'up' : 'down', text: `Kunjungan total ${v.delta >= 0 ? 'naik' : 'turun'} ${Math.abs(v.delta).toLocaleString('id-ID')}%`, sub: 'dibandingkan periode sebelumnya' });
  else out.push({ k: 'visit', tone: 'flat', text: `${v.total.toLocaleString('id-ID')} kunjungan`, sub: 'belum ada pembanding periode sebelumnya' });
  if (ip.bor != null) out.push({ k: 'bor', tone: ip.bor > 85 ? 'warn' : ip.bor < 60 ? 'info' : 'ok', text: `BOR rawat inap ${ip.bor.toLocaleString('id-ID')}%`, sub: ip.bor > 85 ? 'di atas ideal (60–85%)' : ip.bor < 60 ? 'di bawah ideal (60–85%)' : 'dalam rentang ideal 60–85%' });
  if (dx.rows[0]) out.push({ k: 'dx', tone: 'info', text: `Diagnosa terbanyak: ${dx.rows[0].display}`, sub: `${dx.rows[0].code} · ${dx.total ? Math.round((dx.rows[0].n / dx.total) * 1000) / 10 : 0}% kunjungan berdiagnosa` });
  return out;
}

export async function execDashboard({ tab = 'ringkasan', period = 'today', range = '7d' } = {}) {
  const R = periodRange(period);
  const base = { period: { key: R.key, label: PERIODS[R.key], from: R.from, to: R.to }, periods: PERIODS, at: new Date().toISOString() };
  if (tab === 'klinis') return { ...base, clinical: await clinical(R) };
  if (tab === 'operasional') return { ...base, ops: await operational(R), inpatient: await inpatient(R) };
  if (tab === 'mutu') return { ...base, quality: await quality(R) };
  if (tab === 'sistem') return { ...base, usage: await usage() };
  const [v, ip, tr, dx, py, us] = await Promise.all([visits(R), inpatient(R), trend(range), diagnoses(R), payers(R), usage()]);
  return { ...base, visits: v, inpatient: ip, trend: tr, diagnoses: dx, payers: py, usage: us, insights: [...insights(v, ip, dx), { k: 'user', tone: 'info', text: `${us.active24.toLocaleString('id-ID')} pengguna aktif`, sub: `${us.failed} login gagal dalam 24 jam` }] };
}
