'use client';
import { useEffect, useRef, useState } from 'react';
import { Activity, Baby, Droplets, Gauge, Syringe, Wind } from 'lucide-react';

export const STATUS = {
  available: { label: 'Tersedia', cls: 'bs-available' },
  occupied: { label: 'Terisi', cls: 'bs-occupied' },
  reserved: { label: 'Reservasi', cls: 'bs-reserved' },
  cleaning: { label: 'Cleaning', cls: 'bs-cleaning' },
  maintenance: { label: 'Maintenance', cls: 'bs-maintenance' },
  closed: { label: 'Ditutup', cls: 'bs-closed' },
};
export const CARE = { inpatient: 'Rawat Inap', icu: 'ICU', hcu: 'HCU', nicu: 'NICU', picu: 'PICU', isolation: 'Isolasi', maternity: 'Kebidanan', perinatology: 'Perinatologi', igd: 'IGD', observation: 'Observasi' };
export const CAP = {
  ventilator: { label: 'Ventilator', icon: Wind }, monitor: { label: 'Monitor intensif', icon: Activity }, oxygen: { label: 'Oksigen', icon: Gauge },
  suction: { label: 'Suction', icon: Droplets }, infusion_pump: { label: 'Infusion pump', icon: Syringe }, incubator: { label: 'Inkubator', icon: Baby },
};
export const ISO = { none: 'Tanpa isolasi', contact: 'Isolasi kontak', droplet: 'Isolasi droplet', airborne: 'Isolasi airborne (tekanan negatif)' };
export const CLASSES = ['VVIP', 'VIP', 'I', 'II', 'III'];
export const PRIORITY = { 1: ['Emergensi', 'Resusitasi / mengancam nyawa'], 2: ['Urgen', 'Perlu segera, kondisi berisiko'], 3: ['Semi-urgen', 'Stabil, rawat inap hari ini'], 4: ['Elektif', 'Terjadwal / dapat menunggu'] };
export const REQ_STATUS = { submitted: 'Menunggu matching', reserved: 'Direservasi', confirmed: 'Ruangan siap', allocated: 'Teralokasi', cancelled: 'Dibatalkan' };
export const ESI_TAG = { 1: ['EMERGENCY', 'esi-1'], 2: ['URGENT', 'esi-2'], 3: ['PRIORITY', 'esi-3'], 4: ['STANDARD', 'esi-4'], 5: ['STANDARD', 'esi-5'] };

export const StatusText = ({ s }) => <span className={`bs-text ${STATUS[s]?.cls}`}>{STATUS[s]?.label || s}</span>;
export const Caps = ({ list = [], size = 14 }) => list.filter(c => CAP[c]).map(c => { const I = CAP[c].icon; return <I key={c} size={size} aria-label={CAP[c].label} title={CAP[c].label} />; });

export function useClock() {
  const [t, setT] = useState(null);
  useEffect(() => { setT(new Date()); const i = setInterval(() => setT(new Date()), 15000); return () => clearInterval(i); }, []);
  return t ? t.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '';
}
export const syncAgo = s => { if (!s) return ''; const sec = Math.round((Date.now() - new Date(s)) / 1000); return sec < 60 ? `${sec} dtk lalu` : `${Math.round(sec / 60)} mnt lalu`; };

/* Header gelap seperti mockup (Command Center / denah / bed request) */
export function DarkHero({ title, sub, right, children }) {
  return (
    <header className="bm-hero">
      <div style={{ minWidth: 0, flex: 1 }}><h2>{title}</h2>{sub && <p>{sub}</p>}{children}</div>
      {right && <div className="bm-hero-right">{right}</div>}
    </header>
  );
}

export function Legend() {
  return (
    <section className="bm-legend" aria-label="Legenda status">
      <b>Legenda status</b>
      {Object.entries(STATUS).map(([k, v]) => <span key={k}><i className={`dot ${v.cls}`} aria-hidden="true" />{v.label}</span>)}
    </section>
  );
}

export const AUDIT_LABEL = {
  REQUEST_SUBMIT: 'Permintaan diajukan', RESERVE: 'Bed direservasi', RESERVE_OVERRIDE: 'Bed direservasi (override rekomendasi)',
  RESERVATION_CONFIRM: 'Ruangan konfirmasi siap', RESERVATION_RELEASE: 'Reservasi dilepas', ALLOCATE: 'Pasien dialokasikan',
  PLACE_IGD: 'Ditempatkan di bed IGD', DISCHARGE: 'Pasien keluar • bed ke cleaning', CLEANING_DONE: 'Cleaning selesai',
  TRANSFER_REQUEST: 'Transfer diajukan', TRANSFER_ACCEPT: 'Transfer diterima', TRANSFER_REJECT: 'Transfer ditolak',
  MAINTENANCE_OPEN: 'Maintenance dibuka', MAINTENANCE_CLOSE: 'Maintenance selesai', BED_CLOSE: 'Bed ditutup',
};
export const auditLabel = a => AUDIT_LABEL[a] || a.replace(/_/g, ' ').toLowerCase();

/* Angka menghitung naik (dimatikan bila prefers-reduced-motion) */
export function CountUp({ n = 0, dur = 700 }) {
  const [v, setV] = useState(n);
  const prev = useRef(0);
  useEffect(() => {
    const from = prev.current; prev.current = n;
    if (typeof window === 'undefined' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || from === n) { setV(n); return undefined; }
    let raf; const t0 = performance.now();
    const step = t => { const k = Math.min(1, (t - t0) / dur); setV(Math.round(from + (n - from) * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [n, dur]);
  return <>{v.toLocaleString('id-ID')}</>;
}
/* Tandai nilai yang baru berubah (untuk kilatan animasi saat data realtime masuk) */
export function useChanged(value) {
  const prev = useRef(value); const [flash, setFlash] = useState(false);
  useEffect(() => { if (prev.current !== value) { prev.current = value; setFlash(true); const t = setTimeout(() => setFlash(false), 1200); return () => clearTimeout(t); } return undefined; }, [value]);
  return flash;
}
