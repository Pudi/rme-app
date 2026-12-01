'use client';
import { useState } from 'react';

/* Grafik SVG ringan: satu sumbu per grafik (small multiples), garis 2px, penanda ≥8px, tooltip hover.
   Warna dari token CSS --series-1/--series-2 (divalidasi CVD untuk mode terang & gelap). */
const fmtT = s => new Date(s).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' });

export function LineChart({ points, label, unit = '', band = null, height = 120, flagOf = null }) {
  const [hover, setHover] = useState(null);
  const pts = points.filter(p => p.v != null && !Number.isNaN(Number(p.v)));
  if (!pts.length) return <div className="ch-empty"><b>{label}</b><span>Belum ada data</span></div>;
  const W = 320, H = height, L = 34, R = 10, T = 12, B = 20;
  const vs = pts.map(p => Number(p.v));
  let lo = Math.min(...vs, band?.[0] ?? Infinity), hi = Math.max(...vs, band?.[1] ?? -Infinity);
  if (lo === hi) { lo -= 1; hi += 1; }
  const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
  const ts = pts.map(p => new Date(p.t).getTime());
  const t0 = Math.min(...ts), t1 = Math.max(...ts);
  const x = t => (t1 === t0 ? L + (W - L - R) / 2 : L + ((t - t0) / (t1 - t0)) * (W - L - R));
  const y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(ts[i]).toFixed(1)},${y(Number(p.v)).toFixed(1)}`).join('');
  const last = pts[pts.length - 1];
  const ticks = [lo + pad, (lo + hi) / 2, hi - pad].map(v => Math.round(v * 10) / 10);
  const h = hover != null ? pts[hover] : null;
  return (
    <figure className="ch">
      <figcaption><b>{label}</b><span className="ch-last">{last.v}{unit && <small> {unit}</small>}</span></figcaption>
      <div className="ch-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${label}: ${pts.length} pengukuran, terakhir ${last.v} ${unit}`}
          onMouseLeave={() => setHover(null)}
          onMouseMove={e => {
            const r = e.currentTarget.getBoundingClientRect(); const mx = ((e.clientX - r.left) / r.width) * W;
            let bi = 0, bd = Infinity; ts.forEach((t, i) => { const d = Math.abs(x(t) - mx); if (d < bd) { bd = d; bi = i; } }); setHover(bi);
          }}>
          {band && <rect x={L} width={W - L - R} y={y(band[1])} height={Math.max(0, y(band[0]) - y(band[1]))} className="ch-band" />}
          {ticks.map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ch-grid" /><text x={L - 5} y={y(v) + 3} className="ch-tick" textAnchor="end">{v}</text></g>)}
          <path d={path} className="ch-line" />
          {pts.map((p, i) => <circle key={i} cx={x(ts[i])} cy={y(Number(p.v))} r={hover === i ? 5 : 3.5} className={`ch-dot${flagOf?.(p) ? ' flag' : ''}`} />)}
          {h && <line x1={x(ts[hover])} x2={x(ts[hover])} y1={T} y2={H - B} className="ch-cross" />}
          <text x={L} y={H - 5} className="ch-tick">{fmtT(pts[0].t)}</text>
          {pts.length > 1 && <text x={W - R} y={H - 5} className="ch-tick" textAnchor="end">{fmtT(last.t)}</text>}
        </svg>
        {h && <div className="ch-tip" style={{ left: `${(x(ts[hover]) / W) * 100}%` }}><b>{h.v} {unit}</b><span>{fmtT(h.t)}</span>{h.note && <span>{h.note}</span>}</div>}
      </div>
    </figure>
  );
}

/* Batang berpasangan per hari (resep vs penunjang) dengan legenda + label langsung pada nilai tertinggi */
export function PairBars({ rows, a, b, height = 150 }) {
  const [hover, setHover] = useState(null);
  const W = 520, H = height, L = 26, R = 6, T = 14, B = 22;
  const max = Math.max(1, ...rows.flatMap(r => [r[a.key], r[b.key]]));
  const slot = (W - L - R) / rows.length, bw = Math.max(4, Math.min(14, slot / 2 - 3));
  const y = v => T + (1 - v / max) * (H - T - B);
  const bar = (cx, v, cls) => {
    const top = y(v), base = H - B, h = Math.max(0, base - top);
    if (!v) return null;
    const r = Math.min(4, h, bw / 2);
    return <path className={cls} d={`M${cx},${base}V${top + r}Q${cx},${top} ${cx + r},${top}H${cx + bw - r}Q${cx + bw},${top} ${cx + bw},${top + r}V${base}Z`} />;
  };
  return (
    <figure className="ch">
      <div className="ch-legend"><span><i className="sw s1" />{a.label}</span><span><i className="sw s2" />{b.label}</span></div>
      <div className="ch-plot">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${a.label} dan ${b.label} per hari, ${rows.length} hari`}>
          {[0, Math.round(max / 2), max].map(v => <g key={v}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} className="ch-grid" /><text x={L - 4} y={y(v) + 3} className="ch-tick" textAnchor="end">{v}</text></g>)}
          {rows.map((r, i) => {
            const cx = L + i * slot + slot / 2 - bw - 1;
            return <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)}>
              <rect x={L + i * slot} y={T} width={slot} height={H - T - B} fill="transparent" />
              {bar(cx, r[a.key], 'ch-bar s1')}{bar(cx + bw + 2, r[b.key], 'ch-bar s2')}
              {(i % Math.ceil(rows.length / 7) === 0 || i === rows.length - 1) && <text x={L + i * slot + slot / 2} y={H - 6} className="ch-tick" textAnchor="middle">{new Date(r.day).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' })}</text>}
            </g>;
          })}
        </svg>
        {hover != null && <div className="ch-tip" style={{ left: `${((L + hover * slot + slot / 2) / W) * 100}%` }}>
          <b>{new Date(rows[hover].day).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short' })}</b>
          <span>{a.label}: {rows[hover][a.key]}</span><span>{b.label}: {rows[hover][b.key]}</span></div>}
      </div>
    </figure>
  );
}

/* Batang horizontal (peringkat) — satu seri, label teks memakai tinta teks */
export function RankBars({ rows, empty = 'Belum ada data' }) {
  if (!rows.length) return <p className="muted small">{empty}</p>;
  const max = Math.max(...rows.map(r => r.n));
  return <ul className="ch-rank">{rows.map(r => <li key={r.name}><span className="nm">{r.name}</span><span className="tr"><i style={{ width: `${(r.n / max) * 100}%` }} /></span><b>{r.n}</b></li>)}</ul>;
}
