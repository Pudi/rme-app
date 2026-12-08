'use client';
import { CheckCircle2, XCircle, HelpCircle, DatabaseZap, MinusCircle, AlertTriangle, Ambulance, Stethoscope, BedDouble } from 'lucide-react';

/* Evaluasi SAK — konstanta & komponen kecil bersama (prefix CSS sa-) */
export const TYPE = { IGD: { label: 'IGD', icon: Ambulance, cls: 't-igd' }, RJ: { label: 'Rawat Jalan', icon: Stethoscope, cls: 't-rj' }, RI: { label: 'Rawat Inap', icon: BedDouble, cls: 't-ri' } };
export const SESSION = {
  DRAFT: ['Populasi siap', 'sa-s-draft'], SAMPLED: ['Tersampel', 'sa-s-sampled'], IN_REVIEW: ['Validasi berjalan', 'sa-s-review'], FINAL: ['Final', 'sa-s-final'], CANCELLED: ['Dibatalkan', 'sa-s-cancel'],
};
export const MACHINE = {
  AUTO_YA: { label: 'Otomatis Ya', short: 'Auto Ya', icon: CheckCircle2, cls: 'm-ya' },
  AUTO_TIDAK: { label: 'Otomatis Tidak', short: 'Auto Tidak', icon: XCircle, cls: 'm-no' },
  NEEDS_REVIEW: { label: 'Perlu Review', short: 'Review', icon: HelpCircle, cls: 'm-rev' },
  NO_DATA: { label: 'Tidak Ada Data', short: 'No data', icon: DatabaseZap, cls: 'm-nodata' },
  NOT_APPLICABLE: { label: 'Tidak Berlaku', short: 'N/A', icon: MinusCircle, cls: 'm-na' },
  CONFLICT: { label: 'Konflik', short: 'Konflik', icon: AlertTriangle, cls: 'm-conf' },
};
export const SEVERITY = { HIGH: ['Tinggi', 'sa-sev-h'], MEDIUM: ['Sedang', 'sa-sev-m'], LOW: ['Rendah', 'sa-sev-l'] };
export const FSTATUS = {
  OPEN: ['Terbuka', 'f-open'], ASSIGNED: ['PIC ditetapkan', 'f-asg'], IN_PROGRESS: ['Dalam proses', 'f-prog'], SUBMITTED: ['Menunggu verifikasi', 'f-sub'],
  NEEDS_REVISION: ['Perlu revisi', 'f-rev'], VERIFIED_CLOSED: ['Selesai terverifikasi', 'f-done'], CANCELLED: ['Dibatalkan', 'f-cancel'],
};
export const MODE = { AUTO: 'Otomatis', HYBRID: 'Hybrid', MANUAL: 'Manual' };

export const SessionBadge = ({ s }) => <span className={`sa-pill ${SESSION[s]?.[1] || ''}`}>{SESSION[s]?.[0] || s}</span>;
export const SevBadge = ({ s }) => <span className={`sa-pill ${SEVERITY[s]?.[1] || ''}`}>{SEVERITY[s]?.[0] || s}</span>;
export const FBadge = ({ s }) => <span className={`sa-pill ${FSTATUS[s]?.[1] || ''}`}>{FSTATUS[s]?.[0] || s}</span>;
export function MachineTag({ s, short }) {
  const M = MACHINE[s] || MACHINE.NEEDS_REVIEW; const I = M.icon;
  return <span className={`sa-m ${M.cls}`}><I size={13} aria-hidden="true" />{short ? M.short : M.label}</span>;
}
export function TypeTag({ t }) {
  const T = TYPE[t]; if (!T) return null; const I = T.icon;
  return <span className={`sa-type ${T.cls}`}><I size={13} aria-hidden="true" />{T.label}</span>;
}
export const fmtPct = v => (v == null ? '—' : `${Number(v).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`);
export const pctOf = (a, b) => (b ? Math.round((a / b) * 1000) / 10 : null);

/* Label mutu hanya bila ambang disahkan (BR-015); selain itu tampil status proses */
export function band(pct, thr) {
  if (pct == null || !thr?.approved) return null;
  return (thr.bands || []).find(b => pct >= b.min) || null;
}
export function ScoreBar({ pct, thr, n = null, label }) {
  const b = band(pct, thr);
  const tone = b?.tone || 'brand';
  return (
    <span className={`sa-bar t-${tone}`} role="img" aria-label={`${label || 'Skor'} ${fmtPct(pct)}`}>
      <span className="sa-bar-track"><span className="sa-bar-fill" style={{ '--w': `${Math.max(0, Math.min(100, pct || 0))}%` }} /></span>
      <b>{fmtPct(pct)}</b>{n != null && <small>{n}</small>}
    </span>
  );
}
export function BandTag({ pct, thr, status }) {
  const b = band(pct, thr);
  if (b) return <span className={`sa-pill sa-b-${b.tone}`}>{b.tone === 'ok' ? <CheckCircle2 size={12} aria-hidden="true" /> : <AlertTriangle size={12} aria-hidden="true" />}{b.label}</span>;
  return status ? <SessionBadge s={status} /> : null;
}

/* Grafik garis tren (SVG murni, responsif) */
export function TrendChart({ data = [], height = 190 }) {
  const pts = data.filter(d => d.pct != null);
  if (!pts.length) return <p className="muted small sa-chart-empty">Belum ada data periode untuk tren.</p>;
  const W = 560, H = height, pl = 38, pr = 16, pt = 24, pb = 30;
  const vals = pts.map(d => d.pct);
  const lo = Math.max(0, Math.floor((Math.min(...vals) - 8) / 5) * 5), hi = Math.min(100, Math.ceil((Math.max(...vals) + 4) / 5) * 5);
  const span = Math.max(5, hi - lo);
  const x = i => pl + (data.length === 1 ? (W - pl - pr) / 2 : (i * (W - pl - pr)) / (data.length - 1));
  const y = v => pt + (1 - (v - lo) / span) * (H - pt - pb);
  const line = data.map((d, i) => (d.pct == null ? null : `${x(i)},${y(d.pct)}`)).filter(Boolean);
  const ticks = [0, 1, 2, 3, 4].map(k => lo + (span * k) / 4);
  return (
    <svg className="sa-trend" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Tren kepatuhan: ${pts.map(p => `${p.name} ${fmtPct(p.pct)}`).join(', ')}`}>
      <defs><linearGradient id="saArea" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="currentColor" stopOpacity=".22" /><stop offset="100%" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
      {ticks.map(t => <g key={t}><line x1={pl} x2={W - pr} y1={y(t)} y2={y(t)} className="sa-grid" /><text x={pl - 6} y={y(t) + 4} textAnchor="end" className="sa-ax">{Math.round(t)}%</text></g>)}
      {line.length > 1 && <polygon className="sa-area" points={`${line[0].split(',')[0]},${H - pb} ${line.join(' ')} ${line[line.length - 1].split(',')[0]},${H - pb}`} fill="url(#saArea)" />}
      {line.length > 1 && <polyline className="sa-line" points={line.join(' ')} fill="none" />}
      {data.map((d, i) => (
        <g key={d.id || i}>
          {d.pct != null && <><circle cx={x(i)} cy={y(d.pct)} r={i === data.length - 1 ? 6 : 4.5} className={`sa-dot${i === data.length - 1 ? ' last' : ''}`} />
            <text x={x(i)} y={y(d.pct) - 11} textAnchor="middle" className={`sa-val${i === data.length - 1 ? ' last' : ''}`}>{fmtPct(d.pct)}</text></>}
          <text x={x(i)} y={H - 9} textAnchor="middle" className="sa-ax">{String(d.name).slice(0, 14)}</text>
        </g>
      ))}
    </svg>
  );
}
