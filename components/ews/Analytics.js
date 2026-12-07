'use client';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Info } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { RankBars } from '@/components/cws/Charts';
import { EwHero } from './common';

const iso = d => new Date(d.getTime() + 7 * 36e5).toISOString().slice(0, 10);
const PRESET = [['7', '7 hari'], ['30', '30 hari'], ['90', '90 hari']];
/* KPI bab 16 — definisi agar dapat diaudit */
const DICT = [
  ['completeness', 'Kelengkapan skor', '%', 'Observasi berstatus COMPLETE ÷ seluruh observasi final.', 'up'],
  ['version_coverage', 'Cakupan versi rule', '%', 'Observasi yang menyimpan ID rule set (traceable) ÷ seluruh observasi.', 'up'],
  ['ack_median', 'Median waktu ack', 'mnt', 'Median selisih waktu alert dibuat → acknowledgment pertama.', 'down'],
  ['ack_p90', 'P90 waktu ack', 'mnt', 'Persentil-90 waktu acknowledgment (ekor lambat).', 'down'],
  ['review_median', 'Median waktu penilaian', 'mnt', 'Median alert dibuat → penilaian klinis dimulai.', 'down'],
  ['actioned_rate', 'Alert ditindaklanjuti', '%', 'Alert ditutup dengan respons klinis tercatat ÷ alert selesai (tidak termasuk dibatalkan).', 'up'],
  ['escalation_rate', 'Tingkat eskalasi', '%', 'Alert yang mengalami eskalasi (manual/otomatis) ÷ seluruh alert.', null],
  ['late_rate', 'Late entry', '%', 'Observasi diinput melewati batas waktu kebijakan ÷ seluruh observasi.', 'down'],
  ['override_rate', 'Clinical concern', '%', 'Alert clinical concern ÷ observasi — sinyal kekhawatiran di luar skor.', null],
  ['alert_burden', 'Beban alert', '/pasien/hari', 'Jumlah alert ÷ (pasien terobservasi × hari). Memantau alert fatigue.', 'down'],
];
const fmt = v => (v == null ? '–' : Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 }));

/* Kombinasi: area observasi (sumbu kiri) + batang alert/kritis (sumbu kanan) */
function DayCombo({ rows }) {
  const [h, setH] = useState(null);
  if (!rows.length) return <p className="muted small">Belum ada data.</p>;
  const W = 640, H = 200, L = 30, R = 30, T = 12, B = 24;
  const mo = Math.max(1, ...rows.map(r => r.obs)), ma = Math.max(1, ...rows.map(r => r.alerts));
  const slot = (W - L - R) / rows.length, x = i => L + i * slot + slot / 2;
  const yo = v => T + (1 - v / mo) * (H - T - B), ya = v => T + (1 - v / ma) * (H - T - B);
  const line = rows.map((r, i) => `${i ? 'L' : 'M'}${x(i)},${yo(r.obs)}`).join('');
  const bw = Math.max(3, Math.min(12, slot * 0.45));
  return (
    <figure className="ch ew-combo">
      <div className="ch-legend"><span><i className="sw s1" />Observasi</span><span><i className="sw ew-sw-al" />Alert</span><span><i className="sw ew-sw-kr" />Kritis</span></div>
      <div className="ch-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Observasi dan alert per hari, ${rows.length} hari`}>
          {[0, 0.5, 1].map(f => <g key={f}><line x1={L} x2={W - R} y1={T + (1 - f) * (H - T - B)} y2={T + (1 - f) * (H - T - B)} className="ch-grid" />
            <text x={L - 4} y={T + (1 - f) * (H - T - B) + 3} className="ch-tick" textAnchor="end">{Math.round(mo * f)}</text>
            <text x={W - R + 4} y={T + (1 - f) * (H - T - B) + 3} className="ch-tick">{Math.round(ma * f)}</text></g>)}
          <path className="ew-area" d={`${line}L${x(rows.length - 1)},${H - B}L${x(0)},${H - B}Z`} />
          <path className="ew-line" d={line} />
          {rows.map((r, i) => <g key={i} onMouseEnter={() => setH(i)} onMouseLeave={() => setH(null)}>
            <rect x={L + i * slot} y={T} width={slot} height={H - T - B} fill="transparent" />
            {r.alerts > 0 && <rect className="ew-bar-al" x={x(i) - bw / 2} y={ya(r.alerts)} width={bw} height={H - B - ya(r.alerts)} rx={2} />}
            {r.kritis > 0 && <rect className="ew-bar-kr" x={x(i) - bw / 2} y={ya(r.kritis)} width={bw} height={H - B - ya(r.kritis)} rx={2} />}
            {(i % Math.ceil(rows.length / 7) === 0 || i === rows.length - 1) && <text x={x(i)} y={H - 7} className="ch-tick" textAnchor="middle">{new Date(r.date).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</text>}
          </g>)}
          {h != null && <line x1={x(h)} x2={x(h)} y1={T} y2={H - B} className="ch-cross" />}
        </svg>
        {h != null && <div className="ch-tip" style={{ left: `${(x(h) / W) * 100}%` }}><b>{new Date(rows[h].date).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short' })}</b>
          <span>Observasi: {rows[h].obs}</span><span>Alert: {rows[h].alerts}</span><span>Kritis: {rows[h].kritis}</span></div>}
      </div>
    </figure>
  );
}

function Donut({ parts, total, label }) {
  const R = 52, C = 2 * Math.PI * R; let off = 0;
  return (
    <div className="ew-donut">
      <svg viewBox="0 0 140 140" role="img" aria-label={parts.map(p => `${p.label} ${p.n}`).join(', ')}>
        <circle cx="70" cy="70" r={R} className="ew-dn-bg" />
        {total > 0 && parts.map(p => { const len = (p.n / total) * C; const el = <circle key={p.label} cx="70" cy="70" r={R} className={`ew-dn t-${p.tone}`} strokeDasharray={`${Math.max(0, len - 2)} ${C}`} strokeDashoffset={-off} />; off += len; return el; })}
        <text x="70" y="68" textAnchor="middle" className="ew-dn-n">{fmt(total)}</text><text x="70" y="86" textAnchor="middle" className="ew-dn-l">{label}</text>
      </svg>
      <ul>{parts.map(p => <li key={p.label}><i className={`t-${p.tone}`} /><span>{p.label}</span><b>{p.n}</b><small>{total ? Math.round((p.n / total) * 100) : 0}%</small></li>)}</ul>
    </div>
  );
}

function Histo({ rows }) {
  const max = Math.max(1, ...rows.map(r => r.n));
  return <div className="ew-histo" role="img" aria-label={rows.map(r => `${r.label} menit: ${r.n}`).join(', ')}>{rows.map((r, i) => <div key={r.label} className={i === rows.length - 1 ? 'late' : i >= 3 ? 'slow' : ''}>
    <b>{r.n}</b><span style={{ '--h': `${(r.n / max) * 100}%` }} /><small>{r.label}</small></div>)}</div>;
}

export default function Analytics() {
  const toast = useToast();
  const [days, setDays] = useState('30');
  const [range, setRange] = useState(null);
  const [d, setD] = useState(null);
  useEffect(() => { const t = new Date(); setRange({ from: iso(new Date(t - (Number(days) - 1) * 864e5)), to: iso(t) }); }, [days]);
  const load = useCallback(() => { if (!range) return; setD(null); api(`/api/ews/analytics?from=${range.from}&to=${range.to}`, 'GET', null, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')); }, [range, toast]);
  useEffect(() => { load(); }, [load]);
  const k = d?.kpi || {};
  const tone = (v, dir) => (v == null || !dir ? '' : '');
  return (
    <div className="ew-page">
      <EwHero title="Analitik & Mutu EWS" active="svc.ews.analytics" sub="Indikator bab 16 blueprint · data dari repositori TTV tunggal"
        right={<button className="btn ew-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button>}>
        <div className="ew-period">
          <div className="seg">{PRESET.map(([v, l]) => <button key={v} className={days === v ? 'on' : ''} onClick={() => setDays(v)}>{l}</button>)}</div>
          {range && <><input type="date" className="field" value={range.from} max={range.to} onChange={e => setRange({ ...range, from: e.target.value })} aria-label="Dari" /><span>–</span>
            <input type="date" className="field" value={range.to} min={range.from} onChange={e => setRange({ ...range, to: e.target.value })} aria-label="Sampai" /></>}
        </div>
      </EwHero>

      <div className="ew-akpi">{DICT.map(([key, l, u, def]) => <div key={key} className={`ew-ak${tone(k[key])}`} title={def}><span>{l}</span><b>{d ? fmt(k[key]) : <i className="ew-skl" />}<small>{u}</small></b></div>)}</div>

      <div className="ew-agrid">
        <section className="ehr-card ew-span2"><header><h3>Observasi & alert harian</h3><small className="muted">{d ? `${fmt(d.obs.n)} observasi · ${fmt(d.alerts.n)} alert · ${fmt(d.obs.patients)} pasien` : ''}</small></header>
          {d ? <DayCombo rows={d.by_day} /> : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card"><header><h3>Sebaran level risiko</h3></header>
          {d ? <Donut total={d.obs.high + d.obs.med + d.obs.low + d.obs.incomplete + d.obs.unscored} label="observasi" parts={[{ label: 'Rendah', n: d.obs.low, tone: 'ok' }, { label: 'Sedang', n: d.obs.med, tone: 'med' }, { label: 'Tinggi', n: d.obs.high, tone: 'high' }, { label: 'Belum lengkap', n: d.obs.incomplete, tone: 'warn' }, { label: 'Tidak diskor', n: d.obs.unscored, tone: 'none' }]} /> : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card"><header><h3>Waktu acknowledgment</h3><small className="muted">menit sejak alert dibuat</small></header>
          {d ? <Histo rows={d.ack_dist} /> : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card"><header><h3>Kelengkapan per unit</h3></header>
          {d ? (d.by_unit.length ? <ul className="ew-unit">{d.by_unit.map(u => { const p = u.obs ? Math.round((u.complete / u.obs) * 100) : 0; return <li key={u.unit}><span>{u.unit}</span><span className="ew-ubar"><i style={{ '--w': `${p}%` }} className={p >= 90 ? 'ok' : p >= 70 ? 'warn' : 'bad'} /></span><b>{p}%</b><small>{u.obs} obs · {u.trig} trigger</small></li>; })}</ul> : <p className="muted small">Belum ada data.</p>) : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card"><header><h3>Per instrumen</h3></header>
          {d ? <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Instrumen</th><th>Obs</th><th>Lengkap</th><th>Rerata skor</th></tr></thead>
            <tbody>{d.by_instrument.map(r => <tr key={r.instrument}><td><b>{r.instrument}</b></td><td>{r.n}</td><td>{r.n ? Math.round((r.complete / r.n) * 100) : 0}%</td><td>{r.avg_score ?? '–'}</td></tr>)}
              {!d.by_instrument.length && <tr><td colSpan={4} className="muted">Belum ada data.</td></tr>}</tbody></table></div> : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card"><header><h3>Kategori clinical concern</h3></header>
          {d ? <RankBars rows={d.concerns.map(c => ({ name: c.label, n: c.n }))} empty="Belum ada clinical concern." /> : <div className="ew-skel ew-skh" />}</section>
        <section className="ehr-card ew-span2"><header><h3><Info size={16} /> Kamus indikator</h3><small className="muted">Definisi operasional agar angka dapat diaudit</small></header>
          <dl className="ew-dict">{DICT.map(([key, l, u, def, dir]) => <div key={key}><dt>{l} <small>({u}{dir ? `, makin ${dir === 'up' ? 'tinggi' : 'rendah'} makin baik` : ''})</small></dt><dd>{def}</dd></div>)}</dl></section>
      </div>
    </div>
  );
}
