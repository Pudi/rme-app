'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { HeartHandshake, Gauge, Users, BellRing, ChartColumn, SlidersHorizontal, ClipboardCheck, Wallet } from 'lucide-react';
import { api } from '@/lib/client';
import { useCan } from '@/components/Shell';
export { CountUp } from '@/components/bed/common';

export const CASE = {
  SCREENING: ['Skrining', 'mp-c-scr'], PENDING_REVIEW: ['Menunggu validasi', 'mp-c-pend'], ACTIVE: ['Case aktif', 'mp-c-act'],
  MONITORING: ['Monitoring', 'mp-c-mon'], ON_HOLD: ['Ditunda', 'mp-c-hold'], REJECTED: ['Ditolak', 'mp-c-rej'], CLOSED: ['Ditutup', 'mp-c-cls'],
};
export const LOS = { NORMAL: ['Sesuai target', 'mp-l-ok'], WARNING: ['Mendekati target', 'mp-l-warn'], OVER: ['Melebihi target', 'mp-l-over'], ESCALATE: ['Perlu eskalasi', 'mp-l-esc'] };
export const RISK = { RENDAH: 'mp-r-low', SEDANG: 'mp-r-mid', TINGGI: 'mp-r-high', KRITIS: 'mp-r-crit' };
export const DISCHARGE = {
  NOT_STARTED: 'Belum direncanakan', PLANNING: 'Perencanaan', BARRIER_IDENTIFIED: 'Ada hambatan', READY_FOR_DPJP_REVIEW: 'Siap review DPJP',
  MEDICALLY_APPROVED: 'Disetujui DPJP', DISCHARGED: 'Sudah pulang',
};
export const CLAIM = {
  INCOMPLETE: 'Belum lengkap', IN_PROGRESS: 'Dalam proses', READY_FOR_CODING: 'Siap coding', READY_FOR_VERIFICATION: 'Siap verifikasi',
  COMPLETED: 'Selesai', RETURNED_FOR_CORRECTION: 'Dikembalikan untuk koreksi',
};
export const TASK = { OPEN: 'Terbuka', IN_PROGRESS: 'Dikerjakan', COMPLETED: 'Selesai', CANCELLED: 'Dibatalkan' };
export const CARE = { inpatient: 'Rawat Inap', icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'Isolasi', maternity: 'Kebidanan', perinatology: 'Perinatologi', observation: 'Observasi' };

export const CaseBadge = ({ s }) => (s ? <span className={`mp-pill ${CASE[s]?.[1] || ''}`}>{CASE[s]?.[0] || s}</span> : <span className="mp-pill mp-c-none">Belum ada case</span>);
export const LosBadge = ({ s }) => <span className={`mp-pill ${LOS[s]?.[1] || ''}`}>{LOS[s]?.[0] || s}</span>;
export const RiskBadge = ({ l, score }) => (l ? <span className={`mp-risk ${RISK[l] || ''}`}><i aria-hidden="true" />{l}{score != null && <small>{score}</small>}</span> : <span className="mp-risk"><i aria-hidden="true" />—</span>);

/* Bar LOS: actual vs expected, penanda target, warna menurut status */
export function LosBar({ actual = 0, expected = 1, state = 'NORMAL', compact = false }) {
  const max = Math.max(expected * 1.5, actual, 1);
  const pa = Math.min(100, (actual / max) * 100), pe = Math.min(100, (expected / max) * 100);
  return (
    <span className={`mp-losbar s-${state}${compact ? ' sm' : ''}`} role="img" aria-label={`LOS ${actual} dari target ${expected} hari`}>
      <span className="mp-losfill" style={{ '--w': `${pa}%` }} />
      <span className="mp-losmark" style={{ left: `${pe}%` }} title={`Target ${expected} hari`} />
    </span>
  );
}

/* Cincin progres SVG */
export function Ring({ pct = 0, size = 64, stroke = 7, tone = 'brand', label, children }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return (
    <span className={`mp-ring t-${tone}`} style={{ width: size, height: size }} role="img" aria-label={label || `${Math.round(p)}%`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={size / 2} cy={size / 2} r={r} className="bg" strokeWidth={stroke} fill="none" />
        <circle cx={size / 2} cy={size / 2} r={r} className="fg" strokeWidth={stroke} fill="none" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} strokeLinecap="round" transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      </svg>
      <span className="mp-ring-in">{children ?? `${Math.round(p)}%`}</span>
    </span>
  );
}

export const fmtD = s => (s ? new Date(s).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '—');
export const fmtDT = s => (s ? new Date(s).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '—');
export const ago = s => { if (!s) return ''; const m = Math.round((Date.now() - new Date(s)) / 60000); if (m < 1) return 'baru saja'; if (m < 60) return `${m} mnt lalu`; const h = Math.round(m / 60); if (h < 24) return `${h} jam lalu`; return `${Math.round(h / 24)} hari lalu`; };
export const dueTxt = s => { if (!s) return 'Tanpa tenggat'; const m = Math.round((new Date(s) - Date.now()) / 60000); if (m < 0) { const h = Math.round(-m / 60); return h < 24 ? `Terlambat ${Math.max(1, h)} jam` : `Terlambat ${Math.round(h / 24)} hari`; } const h = Math.round(m / 60); return h < 24 ? `${Math.max(1, h)} jam lagi` : `${Math.round(h / 24)} hari lagi`; };
export const initials = n => (n || '?').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
export const toLocalInput = d => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

/* Referensi form (PIC, unit, kategori) — dimuat sekali per halaman */
let optCache = null;
export function useOptions() {
  const [o, setO] = useState(optCache);
  useEffect(() => { if (!optCache) api('/api/mpp/options', 'GET', null, { background: true }).then(d => { optCache = d; setO(d); }).catch(() => {}); }, []);
  return o;
}

/* Navigasi modul MPP (tab atas) — hanya tampil menu yang boleh diakses */
const NAV = [
  ['svc.mpp.dashboard', '/mpp', 'Dashboard', Gauge], ['svc.mpp.census', '/mpp/sensus', 'Sensus & Kasus', Users],
  ['svc.mpp.tasks', '/mpp/tugas', 'Alert & Tugas', BellRing], ['svc.mpp.cost', '/mpp/biaya', 'Biaya Riil', Wallet], ['svc.mpp.sak', '/mpp/sak', 'Evaluasi SAK', ClipboardCheck], ['svc.mpp.report', '/mpp/laporan', 'Laporan', ChartColumn],
  ['svc.mpp.config', '/mpp/konfigurasi', 'Konfigurasi', SlidersHorizontal],
];
export function MppHero({ title, sub, active, right, children }) {
  const perms = NAV.map(([code]) => useCan(code).read); // eslint-disable-line react-hooks/rules-of-hooks
  return (
    <header className="mp-hero">
      <span className="mp-orb a" aria-hidden="true" /><span className="mp-orb b" aria-hidden="true" />
      <div className="mp-hero-top">
        <span className="mp-hero-ic" aria-hidden="true"><HeartHandshake size={22} /></span>
        <div className="mp-hero-t"><small>Manajemen Pelayanan Pasien</small><h2>{title}</h2>{sub && <span className="mp-hero-sub">{sub}</span>}</div>
        {right && <div className="mp-hero-right">{right}</div>}
      </div>
      <nav className="mp-nav" aria-label="Menu MPP">
        {NAV.map(([code, href, label, I], i) => perms[i] && (
          <Link key={code} href={href} className={active === code ? 'on' : ''} aria-current={active === code ? 'page' : undefined}><I size={15} aria-hidden="true" />{label}</Link>
        ))}
      </nav>
      {children}
    </header>
  );
}

export function Empty({ icon: I, title, children }) {
  return <div className="mp-empty">{I && <span aria-hidden="true"><I size={26} /></span>}<b>{title}</b>{children && <p>{children}</p>}</div>;
}
export const Skel = ({ n = 4, h = 64 }) => <div className="mp-skel">{Array.from({ length: n }, (_, i) => <span key={i} style={{ height: h, '--i': i }} />)}</div>;
