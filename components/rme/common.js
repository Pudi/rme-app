'use client';
import { Ambulance, BedDouble, Stethoscope } from 'lucide-react';

export const TYPE = {
  IGD: { label: 'Instalasi Gawat Darurat', short: 'IGD', icon: Ambulance, cls: 't-igd' },
  RJ: { label: 'Rawat Jalan', short: 'Rawat Jalan', icon: Stethoscope, cls: 't-rj' },
  RI: { label: 'Rawat Inap', short: 'Rawat Inap', icon: BedDouble, cls: 't-ri' },
};
/* Warna status selalu disertai label teks (NFR usability) */
export const ST_CLS = {
  waiting: 'st-wait', called: 'st-call', examining: 'st-serve', in_service: 'st-serve', monitoring: 'st-mon', done: 'st-done', finished: 'st-done',
  referred: 'st-ref', cancelled: 'st-cancel', active: 'st-done', transfer_plan: 'st-mon', discharge_plan: 'st-ref',
};
export const StatusPill = ({ s, label }) => <span className={`wl-st ${ST_CLS[s] || ''}`}>{label}</span>;
export const ESI_NAME = { 1: 'Resusitasi', 2: 'Emergensi', 3: 'Urgen', 4: 'Kurang urgen', 5: 'Tidak urgen' };
export const EsiBox = ({ l }) => l ? <span className={`wl-esi esi-${l}`} title={`ESI ${l} • ${ESI_NAME[l]}`}>{l}</span> : <span className="wl-esi esi-0" title="Belum triase">–</span>;
export const PayerPill = ({ code, label }) => <span className={`wl-pay ${code === 'BPJS' ? 'p-bpjs' : code === 'UMUM' ? 'p-umum' : 'p-other'}`}>{code === 'BPJS' ? 'BPJS Kes.' : code === 'UMUM' ? 'UMUM' : (label || code || '-')}</span>;
export const DISPOSITION = { admit: 'Rawat inap', discharge: 'Pulang', refer: 'Rujuk keluar', transfer: 'Pindah unit', deceased: 'Meninggal', aps: 'Pulang APS' };
export const ROLE = { PRIMARY_DPJP: 'DPJP Utama', CONSULTANT: 'Dokter Konsulen', ATTENDING: 'Dokter Pendamping', PPA: 'PPA / Care Team' };
export const BG_REASON = {
  LIFE_THREAT: 'Kondisi mengancam nyawa', EMERGENCY_CARE: 'Penanganan gawat darurat', CONSULT_URGENT: 'Konsultasi/cito di luar penugasan',
  DPJP_UNAVAILABLE: 'DPJP/tim tidak dapat dihubungi', OTHER: 'Lainnya (jelaskan)',
};
export const hm = s => (s ? new Date(s).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '-');
export const dmy = s => (s ? new Date(s).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '-');
export const dur = m => (m == null ? '' : m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`);
export const LAST_UNIT = 'rme.lastUnit';
export const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* abaikan */ } } };
