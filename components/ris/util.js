import { MOD_TYPES, hm, wibMinutes } from '@/lib/ris-logic';

/* Pembantu tampilan RIS (semua waktu dalam WIB) */
export const T = d => (d ? hm(wibMinutes(d)) : '–');
export const DAYFMT = d => new Date(d).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', weekday: 'short', day: 'numeric', month: 'short' });
export const DAYLONG = d => new Date(`${d}T12:00:00Z`).toLocaleDateString('id-ID', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const ageOf = b => (b ? Math.floor((Date.now() - new Date(b)) / 31557600000) : null);
export const sexAge = o => `${o.gender_code === 'female' ? 'P' : o.gender_code === 'male' ? 'L' : '-'} · ${ageOf(o.birth_date) ?? '?'} th`;
export const ENC = { EMER: 'IGD', AMB: 'RJ', IMP: 'RI' };
export const encOf = c => ENC[c] || 'RI';
export const mins = (from, now) => Math.max(0, Math.round((new Date(now) - new Date(from)) / 60000));
export const dur = m => (m >= 1440 ? `${Math.floor(m / 1440)} hr` : m >= 60 ? `${Math.floor(m / 60)} j${m % 60 ? ` ${m % 60} m` : ''}` : `${m} m`);
export const ST_CLASS = { booked: 'st-wait', arrived: 'st-mon', in_progress: 'st-serve', completed: 'st-done', noshow: 'st-cancel', cancelled: 'st-cancel', discontinued: 'st-cancel' };
export const SCR = { clear: ['Aman', 'ok'], caution: ['Perlu perhatian', 'warn'], blocked: ['Terhambat', 'bad'], incomplete: ['Belum lengkap', 'muted'] };
export const typeLabel = t => MOD_TYPES[t]?.label || t;
export const todayWib = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
