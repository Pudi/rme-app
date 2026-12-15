'use client';
import { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, CircleDashed, MinusCircle } from 'lucide-react';

/* Helper UI Observasi Intensif (prefix CSS ic-) */
export const TZ = 'Asia/Jakarta';
export const fmtDT = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: TZ, day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—');
export const fmtD = t => (t ? new Date(`${String(t).slice(0, 10)}T12:00:00Z`).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) : '—');
export const fmtH = t => (t ? new Date(t).toLocaleTimeString('id-ID', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }) : '—');
/* datetime-local (WIB) <-> ISO */
export const toLocal = t => { if (!t) return ''; return new Date(t).toLocaleString('sv-SE', { timeZone: TZ }).slice(0, 16).replace(' ', 'T'); };
export const nowLocal = () => toLocal(new Date());
export const fromLocal = s => (s ? new Date(`${s}:00+07:00`) : null);
export const hoursBetween = (a, b) => (a && b ? (fromLocal(b) - fromLocal(a)) / 3600e3 : null);
export const ageOf = bd => { if (!bd) return ''; const d = new Date(bd); const n = new Date(); let y = n.getFullYear() - d.getFullYear(); if (n < new Date(n.getFullYear(), d.getMonth(), d.getDate())) y--; if (y >= 1) return `${y} th`; const m = Math.max(0, Math.round((n - d) / (30.44 * 864e5))); return m ? `${m} bln` : `${Math.max(0, Math.round((n - d) / 864e5))} hr`; };

/* Detak per menit agar durasi alat yang sedang berjalan ikut bertambah */
export function useMinuteTick() { const [, s] = useState(0); useEffect(() => { const t = setInterval(() => s(x => x + 1), 60000); return () => clearInterval(t); }, []); }

export const ST_ICON = { OK: CheckCircle2, MISSING: AlertTriangle, WARN: AlertTriangle, NA: MinusCircle };
export function StatusDot({ s }) { const I = ST_ICON[s] || CircleDashed; return <span className={`ic-st ic-st-${s}`} aria-label={s}><I size={16} aria-hidden="true" /></span>; }

export function Ring({ pct = 0, size = 52, label }) {
  const r = (size - 8) / 2, c = 2 * Math.PI * r, tone = pct >= 100 ? 'ok' : pct >= 70 ? 'warn' : 'bad';
  return (
    <svg className={`ic-ring ${tone}`} width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={label || `${pct}%`}>
      <circle cx={size / 2} cy={size / 2} r={r} className="bg" />
      <circle cx={size / 2} cy={size / 2} r={r} className="fg" strokeDasharray={`${(c * pct) / 100} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="52%" dominantBaseline="middle" textAnchor="middle">{pct}%</text>
    </svg>
  );
}

/* Ukuran pupil: slider + lingkaran visual skala mm */
export function Pupil({ label, value, onChange, reflex, onReflex }) {
  const v = value === '' || value == null ? null : Number(value);
  return (
    <div className="ic-pupil">
      <div className="ic-pupil-h"><b>{label}</b><span>{v != null ? `${v} mm` : '—'}</span></div>
      <div className="ic-pupil-b">
        <input type="range" min={1} max={9} step={0.5} value={v ?? 3} onChange={e => onChange(e.target.value)} aria-label={`Ukuran pupil ${label}`} />
        <span className="ic-pupil-eye" aria-hidden="true"><i style={{ width: `${(v ?? 3) * 4}px`, height: `${(v ?? 3) * 4}px`, opacity: v == null ? .25 : 1 }} /></span>
      </div>
      <div className="seg ic-seg-sm" role="group" aria-label={`Refleks cahaya ${label}`}>
        {[['+', 'Reaktif'], ['L', 'Lambat'], ['-', 'Tidak']].map(([k, l]) => <button key={k} type="button" className={reflex === k ? 'on' : ''} onClick={() => onReflex(reflex === k ? '' : k)}>{l}</button>)}
      </div>
      {v == null && <button type="button" className="ic-link" onClick={() => onChange(3)}>Isi ukuran</button>}
      {v != null && <button type="button" className="ic-link" onClick={() => onChange('')}>Kosongkan</button>}
    </div>
  );
}
