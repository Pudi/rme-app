'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, BedDouble, BriefcaseMedical, CalendarDays, ChartLine, Crown, Gauge, HeartPulse, LayoutGrid, Lightbulb, Lock, MonitorSmartphone, Pill, RefreshCw, ShieldCheck, Siren, Stethoscope, TrendingDown, TrendingUp, UserCheck, Users } from 'lucide-react';
import { api } from '@/lib/client';

/* Beranda — Dashboard Eksekutif (v0.77.0): ringkasan kunjungan, BOR, diagnosa, penjamin, mutu & penggunaan sistem.
   Grafik SVG buatan sendiri (tanpa dependensi), animasi menghormati prefers-reduced-motion. */
const TABS = [['ringkasan', 'Ringkasan', LayoutGrid], ['klinis', 'Layanan Klinis', Stethoscope], ['operasional', 'Operasional', BedDouble], ['mutu', 'Mutu & Kinerja', Gauge], ['sistem', 'Penggunaan Sistem', MonitorSmartphone]];
const RANGES = [['7d', '7 Hari'], ['30d', '30 Hari'], ['90d', '3 Bulan'], ['12m', '12 Bulan']];
const SERIES = [['igd', 'IGD', 'var(--hx-igd)'], ['rwj', 'RWJ Spesialis', 'var(--hx-rwj)'], ['eks', 'RWJ Eksekutif', 'var(--hx-eks)'], ['rwi', 'RWI (masuk)', 'var(--hx-rwi)']];
const PAL = ['var(--hx-rwj)', 'var(--hx-rwi)', '#f59e0b', 'var(--hx-eks)', '#94a3b8', 'var(--hx-igd)', '#0ea5e9', '#14b8a6'];
const fmt = n => (n == null ? '–' : Number(n).toLocaleString('id-ID'));
const fmt1 = n => (n == null ? '–' : (Math.round(Number(n) * 10) / 10).toLocaleString('id-ID'));
const reduce = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* angka bergulir */
function Count({ v, d = 0, suffix = '' }) {
  const [x, setX] = useState(0);
  const prev = useRef(0);
  useEffect(() => {
    const to = Number(v) || 0, from = prev.current; prev.current = to;
    if (reduce() || from === to) { setX(to); return; }
    let raf, t0;
    const step = t => { t0 ??= t; const p = Math.min(1, (t - t0) / 900); const e = 1 - (1 - p) ** 3; setX(from + (to - from) * e); if (p < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [v]);
  if (v == null) return <>–</>;
  return <>{(d ? Math.round(x * 10 ** d) / 10 ** d : Math.round(x)).toLocaleString('id-ID')}{suffix}</>;
}
function useWidth() {
  const ref = useRef(null); const [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width))); ro.observe(el); return () => ro.disconnect(); }, []);
  return [ref, w];
}
const Delta = ({ v, inverse, label }) => v == null ? <span className="hx-dl flat">{label || 'belum ada pembanding'}</span>
  : <span className={`hx-dl ${(v >= 0) !== !!inverse ? 'up' : 'down'}`}>{v >= 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}{v >= 0 ? '+' : ''}{fmt1(v)}%{label ? <small> {label}</small> : null}</span>;

/* grafik garis multi-seri + tooltip */
function LineChart({ points, series, labels, height = 230, fmtX }) {
  const [ref, w] = useWidth();
  const [hi, setHi] = useState(null);
  const P = { l: 40, r: 12, t: 12, b: 26 };
  const max = Math.max(4, ...points.flatMap(p => series.map(s => p[s[0]] || 0)));
  const nice = (() => { const m = 10 ** Math.floor(Math.log10(max)); const s = [1, 2, 2.5, 5, 10].map(k => k * m).find(k => k * 4 >= max) || m * 10; return s; })();
  const top = nice * 4, iw = Math.max(1, w - P.l - P.r), ih = height - P.t - P.b;
  const x = i => P.l + (points.length > 1 ? (i / (points.length - 1)) * iw : iw / 2), y = v => P.t + ih - (v / top) * ih;
  const path = k => points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k] || 0).toFixed(1)}`).join('');
  const step = Math.ceil(points.length / Math.max(2, Math.floor(iw / 64)));
  const move = e => { const r = e.currentTarget.getBoundingClientRect(); const i = Math.round(((e.clientX - r.left - P.l) / iw) * (points.length - 1)); setHi(i >= 0 && i < points.length ? i : null); };
  return <div ref={ref} className="hx-chart" style={{ height }}>
    {w > 0 && <svg width={w} height={height} onMouseMove={move} onMouseLeave={() => setHi(null)} onTouchStart={e => move(e.touches[0] ? { currentTarget: e.currentTarget, clientX: e.touches[0].clientX } : e)} role="img" aria-label="Grafik tren">
      <defs>{series.map(([k, , c]) => <linearGradient key={k} id={`hxg-${k}`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={c} stopOpacity=".22" /><stop offset="1" stopColor={c} stopOpacity="0" /></linearGradient>)}</defs>
      {[0, 1, 2, 3, 4].map(i => <g key={i}><line x1={P.l} x2={w - P.r} y1={y(nice * i)} y2={y(nice * i)} className="hx-grid" /><text x={P.l - 8} y={y(nice * i) + 4} textAnchor="end" className="hx-ax">{fmt(nice * i)}</text></g>)}
      {points.map((p, i) => (i % step === 0 || i === points.length - 1) && <text key={i} x={x(i)} y={height - 6} textAnchor="middle" className="hx-ax">{fmtX(p, i)}</text>)}
      {series.map(([k, , c], si) => <g key={k}>
        <path d={`${path(k)}L${x(points.length - 1)},${P.t + ih}L${x(0)},${P.t + ih}Z`} fill={`url(#hxg-${k})`} className="hx-area" style={{ animationDelay: `${0.5 + si * 0.12}s` }} />
        <path d={path(k)} fill="none" stroke={c} strokeWidth="2.4" strokeLinejoin="round" strokeLinecap="round" pathLength="1" className="hx-draw" style={{ animationDelay: `${si * 0.12}s` }} />
        {points.length <= 31 && points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p[k] || 0)} r={hi === i ? 4.5 : 2.6} fill="var(--card)" stroke={c} strokeWidth="2" className="hx-dot" style={{ animationDelay: `${0.6 + i * 0.02}s` }} />)}
      </g>)}
      {hi != null && <line x1={x(hi)} x2={x(hi)} y1={P.t} y2={P.t + ih} className="hx-guide" />}
    </svg>}
    {hi != null && w > 0 && <div className="hx-tip" style={{ left: Math.min(Math.max(x(hi), 80), w - 80) }}>
      <b>{labels ? labels(points[hi]) : fmtX(points[hi], hi)}</b>{series.map(([k, l, c]) => <span key={k}><i style={{ background: c }} />{l}<b>{fmt(points[hi][k])}</b></span>)}</div>}
  </div>;
}
function Donut({ items, center, sub, size = 168 }) {
  const tot = items.reduce((a, i) => a + i.n, 0);
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, [items]);
  let acc = 0;
  return <div className="hx-donut" style={{ width: size, height: size }}>
    <svg viewBox="0 0 42 42" width={size} height={size} role="img" aria-label="Diagram proporsi">
      <circle cx="21" cy="21" r="15.9155" fill="none" stroke="var(--band)" strokeWidth="6" />
      {tot > 0 && items.map((it, i) => { const p = (it.n / tot) * 100; const off = 25 - acc; acc += p;
        return <circle key={i} cx="21" cy="21" r="15.9155" fill="none" stroke={it.color} strokeWidth="6" strokeDasharray={on ? `${Math.max(0, p - 0.4)} ${100 - p + 0.4}` : `0 100`} strokeDashoffset={off} className="hx-arc" style={{ transitionDelay: `${i * 0.08}s` }}><title>{`${it.label}: ${fmt(it.n)}`}</title></circle>; })}
    </svg>
    <div className="hx-donut-c"><b><Count v={center ?? tot} /></b><small>{sub}</small></div>
  </div>;
}
const Bars = ({ rows, color = 'var(--hx-rwj)', max, unit = '', fmtV = fmt, label = r => r.name }) => {
  const m = max ?? Math.max(1, ...rows.map(r => r.n));
  return <ul className="hx-bars">{rows.map((r, i) => <li key={i} style={{ '--i': i }}><span className="hx-bl" title={label(r)}>{label(r)}</span>
    <span className="hx-bt"><i style={{ width: `${Math.max(2, (r.n / m) * 100)}%`, background: r.color || color }} /></span><b>{fmtV(r.n)}{unit}</b></li>)}</ul>;
};
const Card = ({ title, icon: I, sub, right, children, cls = '', i = 0 }) => <section className={`hx-card ${cls}`} style={{ '--i': i }}>
  {(title || right) && <header><h3>{I && <span className="hx-ci"><I size={16} /></span>}<span>{title}{sub && <small>{sub}</small>}</span></h3>{right}</header>}{children}</section>;
const Empty = ({ t = 'Belum ada data pada periode ini.' }) => <p className="hx-empty">{t}</p>;

export default function ExecDashboard() {
  const [tab, setTab] = useState('ringkasan');
  const [period, setPeriod] = useState('today');
  const [range, setRange] = useState('7d');
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [spin, setSpin] = useState(false);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem('hx.pref') || '{}'); if (s.tab) setTab(s.tab); if (s.period) setPeriod(s.period); if (s.range) setRange(s.range); } catch { /* abaikan */ } }, []);
  useEffect(() => { try { localStorage.setItem('hx.pref', JSON.stringify({ tab, period, range })); } catch { /* abaikan */ } }, [tab, period, range]);
  const load = useCallback(bg => { setSpin(true); return api(`/api/dashboard?tab=${tab}&period=${period}&range=${range}`, 'GET', undefined, { background: !!bg }).then(x => { setD({ ...x, tab }); setErr(null); }).catch(setErr).finally(() => setSpin(false)); }, [tab, period, range]);
  useEffect(() => { load(); const t = setInterval(() => { if (!document.hidden) load(true); }, 120000); return () => clearInterval(t); }, [load]);
  const ready = d && d.tab === tab;
  return <div className="hx">
    <div className="hx-bar">
      <div className="hx-tabs" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={15} /> {l}</button>)}</div>
      <div className="hx-tools">
        <label className="hx-period"><CalendarDays size={15} /><span className="sr-only">Periode</span>
          <select value={period} onChange={e => setPeriod(e.target.value)} aria-label="Periode">{Object.entries(d?.periods || { today: 'Hari ini', yesterday: 'Kemarin', '7d': '7 hari terakhir', '30d': '30 hari terakhir', month: 'Bulan ini' }).map(([k, l]) => <option key={k} value={k}>Periode: {l}</option>)}</select></label>
        <button className={`hx-ref ${spin ? 'spin' : ''}`} onClick={() => load()} aria-label="Muat ulang" title="Muat ulang"><RefreshCw size={16} /></button>
      </div>
    </div>
    {err && <p className="nc-callout warn"><AlertTriangle size={15} /> {err.message}</p>}
    {!ready && !err && <div className="hx-skl"><i /><i /><i /><i /><i /><i className="w" /><i className="w" /></div>}
    {ready && <div className="hx-body" key={`${tab}-${period}`}>
      {tab === 'ringkasan' && <Summary d={d} range={range} setRange={setRange} />}
      {tab === 'klinis' && <Clinical d={d} />}
      {tab === 'operasional' && <Ops d={d} />}
      {tab === 'mutu' && <Quality d={d} />}
      {tab === 'sistem' && <Usage u={d.usage} />}
      <p className="hx-foot">Diperbarui {new Date(d.at).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' })} WIB · {d.period.label}{d.period.from !== d.period.to ? ` (${new Date(`${d.period.from}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })} – ${new Date(`${d.period.to}T00:00:00Z`).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: 'UTC' })})` : ''} · otomatis tiap 2 menit</p>
    </div>}
  </div>;
}

const dShort = p => new Date(`${p.b.length === 7 ? `${p.b}-01` : p.b}T00:00:00Z`).toLocaleDateString('id-ID', p.b.length === 7 ? { month: 'short', timeZone: 'UTC' } : { day: 'numeric', month: 'short', timeZone: 'UTC' });
const dLong = p => new Date(`${p.b.length === 7 ? `${p.b}-01` : p.b}T00:00:00Z`).toLocaleDateString('id-ID', p.b.length === 7 ? { month: 'long', year: 'numeric', timeZone: 'UTC' } : { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });

function Summary({ d, range, setRange }) {
  const v = d.visits, ip = d.inpatient, u = d.usage;
  const spark = d.trend.points.slice(-7).map(p => p.igd + p.rwj + p.eks + p.rwi);
  const smax = Math.max(1, ...spark);
  const payTot = d.payers.reduce((a, p) => a + p.n, 0);
  const pay = d.payers.slice(0, 5).map((p, i) => ({ label: p.name, n: p.n, color: PAL[i] }));
  if (d.payers.length > 5) pay.push({ label: 'Lainnya', n: d.payers.slice(5).reduce((a, p) => a + p.n, 0), color: PAL[4] });
  const kpi = [
    { k: 'igd', l: 'IGD', s: 'Kunjungan', I: Siren, v: v.igd.n, dl: v.igd.prev ? ((v.igd.n - v.igd.prev) / v.igd.prev) * 100 : null },
    { k: 'rwj', l: 'RWJ Spesialis', s: 'Kunjungan', I: Stethoscope, v: v.rwj.n, dl: v.rwj.prev ? ((v.rwj.n - v.rwj.prev) / v.rwj.prev) * 100 : null },
    { k: 'eks', l: 'RWJ Eksekutif', s: 'Kunjungan', I: Crown, v: v.eks.n, dl: v.eks.prev ? ((v.eks.n - v.eks.prev) / v.eks.prev) * 100 : null },
  ];
  return <>
    <div className="hx-kpis">
      <div className="hx-kpi hx-total" style={{ '--i': 0 }}>
        <span className="hx-ki"><Users size={22} /></span>
        <div><small>Total Kunjungan</small><small className="s">semua layanan</small><b><Count v={v.total} /></b>
          <Delta v={v.delta} label={v.prevTotal ? `vs ${fmt(v.prevTotal)}` : 'belum ada pembanding'} /></div>
        <div className="hx-spark" aria-hidden="true">{spark.map((n, i) => <i key={i} style={{ height: `${12 + (n / smax) * 88}%`, '--i': i }} />)}</div>
      </div>
      {kpi.map((x, i) => <div key={x.k} className={`hx-kpi k-${x.k}`} style={{ '--i': i + 1 }}>
        <span className="hx-ki"><x.I size={20} /></span><div><small>{x.l}</small><small className="s">{x.s}</small><b><Count v={x.v} /></b><Delta v={x.dl == null ? null : Math.round(x.dl * 10) / 10} /></div></div>)}
      <div className="hx-kpi k-rwi" style={{ '--i': 4 }}>
        <span className="hx-ki"><BedDouble size={20} /></span><div><small>RWI</small><small className="s">Pasien aktif</small><b><Count v={ip.active} /></b>
          <span className={`hx-pill ${ip.bor > 85 ? 'warn' : ''}`}>BOR <Count v={ip.bor} d={1} suffix="%" /></span></div></div>
    </div>
    <div className="hx-g2">
      <Card i={1} title="Tren Kunjungan Pasien" icon={ChartLine} right={<div className="hx-seg">{RANGES.map(([k, l]) => <button key={k} className={range === k ? 'on' : ''} onClick={() => setRange(k)}>{l}</button>)}</div>}>
        <LineChart points={d.trend.points} series={SERIES} fmtX={dShort} labels={dLong} />
        <div className="hx-legend">{SERIES.map(([k, l, c]) => <span key={k}><i style={{ background: c }} />{l}</span>)}</div>
      </Card>
      <Card i={2} title="10 Diagnosa Terbanyak" sub="berdasarkan kunjungan" icon={HeartPulse}>
        {!d.diagnoses.rows.length ? <Empty /> : <ol className="hx-dx">{d.diagnoses.rows.map((r, i) => <li key={r.code} style={{ '--i': i }}>
          <span className="hx-rank">{i + 1}</span><span className="hx-dxn"><b>{r.code}</b> – {r.display}</span>
          <span className="hx-bt"><i style={{ width: `${(r.n / d.diagnoses.rows[0].n) * 100}%` }} /></span>
          <span className="hx-dxv"><b>{fmt(r.n)}</b> <small>({fmt1(d.diagnoses.total ? (r.n / d.diagnoses.total) * 100 : 0)}%)</small></span></li>)}</ol>}
      </Card>
    </div>
    <div className="hx-g2">
      <Card i={3} title="Kunjungan Berdasarkan Jenis Penjamin" icon={ShieldCheck}>
        {!payTot ? <Empty /> : <div className="hx-pay"><Donut items={pay} sub="Kunjungan" />
          <table className="hx-tbl"><thead><tr><th>Jenis penjamin</th><th>Jumlah</th><th>%</th></tr></thead>
            <tbody>{pay.map((p, i) => <tr key={i} style={{ '--i': i }}><td><i style={{ background: p.color }} />{p.label}</td><td>{fmt(p.n)}</td><td>{fmt1((p.n / payTot) * 100)}%</td></tr>)}</tbody></table></div>}
      </Card>
      <Card i={4} title="Aktivitas Pengguna Sistem" icon={MonitorSmartphone}>
        <div className="hx-ua">
          <div className="hx-uat"><div className="hx-mini ok"><UserCheck size={20} /><div><small>User aktif (24 jam)</small><b><Count v={u.active24} /></b><Delta v={u.activeDelta} /></div></div>
            <div className="hx-mini bad"><Lock size={20} /><div><small>Login gagal (24 jam)</small><b><Count v={u.failed} /></b><Delta v={u.failDelta} inverse /></div></div></div>
          <div className="hx-ua-c"><div className="hx-ua-h"><b>Tren login (24 jam)</b><span><i style={{ background: 'var(--hx-rwj)' }} />Berhasil <i style={{ background: 'var(--hx-igd)' }} />Gagal</span></div>
            <LineChart height={170} points={u.hours.map(h => ({ ...h, b: String(h.h) }))} series={[['ok', 'Berhasil', 'var(--hx-rwj)'], ['bad', 'Gagal', 'var(--hx-igd)']]} fmtX={p => String(p.h).padStart(2, '0')} labels={p => `Pukul ${String(p.h).padStart(2, '0')}.00`} /></div>
        </div>
        <small className="hx-online"><span className="hx-live" /> {fmt(u.online)} pengguna sedang online (15 menit terakhir)</small>
      </Card>
    </div>
    <div className="hx-insight" style={{ '--i': 5 }}><b><Lightbulb size={17} /> Insight</b>
      {d.insights.map((x, i) => <div key={x.k} className={`t-${x.tone}`} style={{ '--i': i }}><span>{x.k === 'visit' ? (x.tone === 'down' ? <TrendingDown size={18} /> : <TrendingUp size={18} />) : x.k === 'bor' ? <BedDouble size={18} /> : x.k === 'dx' ? <HeartPulse size={18} /> : <Users size={18} />}</span><p><b>{x.text}</b><small>{x.sub}</small></p></div>)}</div>
  </>;
}

function Clinical({ d }) {
  const c = d.clinical;
  const esiC = { 1: '#be123c', 2: '#ea580c', 3: '#eab308', 4: '#16a34a', 5: '#2563eb', 0: '#94a3b8' };
  return <div className="hx-g2">
    <Card i={0} title="Kunjungan per Poliklinik" sub="rawat jalan & eksekutif" icon={Stethoscope}>
      {!c.poli.length ? <Empty /> : <Bars rows={c.poli.map(p => ({ ...p, color: p.line === 'eksekutif' ? 'var(--hx-eks)' : 'var(--hx-rwj)' }))} />}
      <div className="hx-legend"><span><i style={{ background: 'var(--hx-rwj)' }} />Spesialis</span><span><i style={{ background: 'var(--hx-eks)' }} />Eksekutif</span></div>
    </Card>
    <Card i={1} title="Triase IGD (ESI)" icon={Siren}>
      {!c.esi.length ? <Empty /> : <div className="hx-pay"><Donut items={c.esi.map(e => ({ label: e.l ? `ESI ${e.l}` : 'Belum triase', n: e.n, color: esiC[e.l] }))} sub="Pasien IGD" />
        <Bars rows={c.esi.map(e => ({ name: e.l ? `ESI ${e.l}` : 'Belum triase', n: e.n, color: esiC[e.l] }))} /></div>}
    </Card>
    <Card i={2} cls="span2" title="Diagnosa Terbanyak" sub={`${fmt(c.diagnoses.total)} kunjungan berdiagnosa`} icon={HeartPulse}>
      {!c.diagnoses.rows.length ? <Empty /> : <Bars rows={c.diagnoses.rows.map(r => ({ name: `${r.code} – ${r.display}`, n: r.n }))} color="var(--hx-eks)" />}
    </Card>
  </div>;
}

function BorGauge({ value, max = 100, label, color }) {
  const [on, setOn] = useState(false);
  useEffect(() => { const t = requestAnimationFrame(() => setOn(true)); return () => cancelAnimationFrame(t); }, []);
  const p = value == null ? 0 : Math.min(1, value / max);
  return <div className="hx-gauge"><svg viewBox="0 0 120 70" role="img" aria-label={label}>
    <path d="M10 62 A50 50 0 0 1 110 62" fill="none" stroke="var(--band)" strokeWidth="11" strokeLinecap="round" />
    <path d="M10 62 A50 50 0 0 1 110 62" fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" pathLength="100" strokeDasharray={`${on ? p * 100 : 0} 100`} className="hx-arc" />
  </svg><div><b><Count v={value} d={1} suffix="%" /></b><small>{label}</small></div></div>;
}
function Ops({ d }) {
  const o = d.ops, ip = d.inpatient;
  const BS = { occupied: ['Terisi', 'var(--hx-rwj)'], available: ['Kosong', 'var(--hx-rwi)'], cleaning: ['Dibersihkan', '#f59e0b'], maintenance: ['Perbaikan', 'var(--hx-igd)'], reserved: ['Dipesan', 'var(--hx-eks)'] };
  const QS = { waiting: 'Menunggu', called: 'Dipanggil', serving: 'Dilayani', done: 'Selesai', skipped: 'Dilewati', cancelled: 'Batal' };
  const RS = { ordered: 'Menunggu telaah', verified: 'Ditelaah', dispensed: 'Diserahkan', cancelled: 'Batal/ditolak' };
  return <div className="hx-g3">
    <Card i={0} title="Bed Occupancy Rate" sub="rawat inap, bed operasional" icon={BedDouble}>
      <BorGauge value={ip.bor} label={`${fmt(ip.occupied)} dari ${fmt(ip.beds)} bed terisi`} color={ip.bor > 85 ? 'var(--hx-igd)' : 'var(--hx-rwi)'} />
      <p className="hx-note">Ideal 60–85% (Depkes). {ip.admissions ? `${fmt(ip.admissions)} pasien masuk rawat inap pada periode ini.` : ''}</p>
    </Card>
    <Card i={1} title="Status Bed" icon={Activity}>
      {!o.beds.length ? <Empty t="Belum ada data bed." /> : <div className="hx-pay col"><Donut size={150} items={o.beds.map(b => ({ label: BS[b.status]?.[0] || b.status, n: b.n, color: BS[b.status]?.[1] || '#94a3b8' }))} sub="Bed" />
        <div className="hx-legend">{o.beds.map(b => <span key={b.status}><i style={{ background: BS[b.status]?.[1] || '#94a3b8' }} />{BS[b.status]?.[0] || b.status} <b>{fmt(b.n)}</b></span>)}</div></div>}
    </Card>
    <Card i={2} title="Antrean & Resep" icon={Pill}>
      <h4 className="hx-h4">Antrean hari ini</h4>{!o.queue.length ? <Empty t="Belum ada antrean hari ini." /> : <Bars rows={o.queue.map(x => ({ name: QS[x.status] || x.status, n: x.n }))} color="#0ea5e9" />}
      <h4 className="hx-h4">E-resep ({d.period.label.toLowerCase()})</h4>{!o.rx.length ? <Empty /> : <Bars rows={o.rx.map(x => ({ name: RS[x.status] || x.status, n: x.n }))} color="var(--hx-rwi)" />}
    </Card>
    <Card i={3} cls="span3" title="Keterisian per Ruang Rawat" icon={BriefcaseMedical}>
      {!o.wards.length ? <Empty t="Belum ada data ruang rawat." /> : <Bars rows={o.wards.map(w => ({ name: w.name, n: w.tot ? Math.round((w.occ / w.tot) * 1000) / 10 : 0, color: w.tot && w.occ / w.tot > 0.85 ? 'var(--hx-igd)' : 'var(--hx-rwj)', occ: w.occ, tot: w.tot }))} max={100} unit="%" fmtV={fmt1} label={r => `${r.name} · ${r.occ}/${r.tot}`} />}
    </Card>
  </div>;
}

function Quality({ d }) {
  return <div className="hx-q">{d.quality.map((x, i) => { const has = x.value != null; const good = has && (x.dir === 'lower' ? x.value <= x.target : x.value >= x.target);
    const ratio = has ? (x.dir === 'lower' ? Math.min(1, x.target / Math.max(x.value, 0.01)) : Math.min(1, x.value / x.target)) : 0;
    return <section key={x.k} className={`hx-card hx-qk ${has ? (good ? 'good' : 'bad') : ''}`} style={{ '--i': i }}>
      <small>{x.label}</small><b>{has ? <Count v={x.value} d={1} /> : '–'} <span>{x.unit}</span></b>
      <div className="hx-qbar"><i style={{ width: `${ratio * 100}%` }} /></div>
      <p><span className={`hx-pill ${has ? (good ? 'ok' : 'warn') : ''}`}>{has ? (good ? 'Memenuhi target' : 'Belum memenuhi') : 'Belum ada data'}</span> target {x.dir === 'lower' ? '≤' : '≥'} {fmt(x.target)} {x.unit}</p>
      <small className="muted">{x.note} · n = {fmt(x.n)}</small></section>; })}
    <p className="hx-note span-all">Target dapat disesuaikan dengan indikator mutu nasional/RS. Indikator dihitung dari data RME pada periode terpilih.</p>
  </div>;
}

function Usage({ u }) {
  const M = { PASSWORD: 'Password', PASSKEY: 'Passkey / biometrik', WEBAUTHN: 'Passkey / biometrik', TOKEN: 'Token API', JWT: 'Token API' };
  return <div className="hx-g2">
    <div className="hx-kpis k4 span2">
      {[[Users, 'Online sekarang', u.online, 'ok'], [UserCheck, 'User aktif 24 jam', u.active24, ''], [Lock, 'Login gagal 24 jam', u.failed, 'bad'], [ShieldCheck, 'Login berhasil 24 jam', u.hours.reduce((a, h) => a + h.ok, 0), '']].map(([I, l, n, t], i) =>
        <div key={l} className={`hx-kpi ${t === 'bad' ? 'k-igd' : t === 'ok' ? 'k-rwi' : 'k-rwj'}`} style={{ '--i': i }}><span className="hx-ki"><I size={20} /></span><div><small>{l}</small><b><Count v={n} /></b></div></div>)}
    </div>
    <Card i={1} cls="span2" title="Tren Login 24 Jam" icon={ChartLine}>
      <LineChart height={220} points={u.hours.map(h => ({ ...h, b: String(h.h) }))} series={[['ok', 'Berhasil', 'var(--hx-rwj)'], ['bad', 'Gagal', 'var(--hx-igd)']]} fmtX={p => String(p.h).padStart(2, '0')} labels={p => `Pukul ${String(p.h).padStart(2, '0')}.00`} />
    </Card>
    <Card i={2} title="Metode Login (30 hari)" icon={ShieldCheck}>{!u.methods.length ? <Empty /> : <Bars rows={u.methods.map(m => ({ name: M[m.method] || m.method, n: m.n }))} />}</Card>
    <Card i={3} title="Pengguna Aktif per Golongan" sub="24 jam" icon={Users}>{!u.byGroup.length ? <Empty /> : <Bars rows={u.byGroup} color="var(--hx-eks)" />}</Card>
  </div>;
}
