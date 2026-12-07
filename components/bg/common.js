'use client';
import { useState } from 'react';

/* Elemen bersama Pelayanan Darah & Gizi. Prefix CSS: bg- */
export const fmt = t => (t ? new Date(t).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '-');
export const fmtD = t => (t ? new Date(`${String(t).slice(0, 10)}T12:00:00+07:00`).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' }) : '-');
export const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hr lalu`; };
export const ageSex = r => `${r.gender_code === 'female' ? 'P' : r.gender_code === 'male' ? 'L' : '-'} · ${r.birth_date ? Math.floor((Date.now() - new Date(r.birth_date)) / 31557600000) : '?'} th`;
export const bloodType = (abo, rh) => (abo ? `${abo}${rh === 'POS' ? '+' : rh === 'NEG' ? '−' : ''}` : '—');
export const loc = r => (r.ward ? `${r.ward}${r.room ? ` · ${r.room}` : ''}${r.bed ? `/${r.bed}` : ''}` : r.encounter_class === 'EMER' ? 'IGD' : r.encounter_class === 'AMB' ? 'Rawat jalan' : 'Belum ada bed');
export const Pill = ({ map, v, children }) => { const [t, k] = map[v] || [v || '—', 'mute']; return <span className={`bg-pill ${k}`}>{children}{t}</span>; };

/* Stepper alur status */
export function Steps({ steps, at, bad }) {
  return (
    <ol className={`bg-steps${bad ? ' bad' : ''}`} style={{ '--n': steps.length, '--p': Math.max(0, at) / Math.max(1, steps.length - 1) }}>
      <span className="bg-steps-bar" aria-hidden="true" />
      {steps.map((s, i) => <li key={s} className={i < at ? 'done' : i === at ? 'on' : ''}><i aria-hidden="true" /><span>{s}</span></li>)}
    </ol>
  );
}

/* Input TTV ringkas untuk monitoring transfusi — tersimpan sebagai TTV/EWS episode (tanpa input ganda) */
export const VITALS = [['sbp', 'Sistolik', 'mmHg'], ['dbp', 'Diastolik', 'mmHg'], ['hr', 'Nadi', 'x/mnt'], ['rr', 'Napas', 'x/mnt'], ['temp', 'Suhu', '°C'], ['spo2', 'SpO₂', '%']];
export function VitalsInput({ value, onChange }) {
  return (
    <div className="bg-vitals">{VITALS.map(([k, l, u]) => <label key={k}><span>{l}</span>
      <input inputMode="decimal" value={value[k] ?? ''} onChange={e => onChange({ ...value, [k]: e.target.value.replace(',', '.') })} aria-label={`${l} (${u})`} /><small>{u}</small></label>)}</div>
  );
}
export const vitalsText = o => [o.sbp && `TD ${o.sbp}/${o.dbp ?? '-'}`, o.hr && `N ${o.hr}`, o.rr && `RR ${o.rr}`, o.temp && `S ${o.temp}°`, o.spo2 && `SpO₂ ${o.spo2}%`].filter(Boolean).join(' · ');

export function Field({ label, req, hint, children, span }) {
  return <label className={`bg-f${span ? ' span' : ''}`}><span>{label}{req && <em> *</em>}</span>{children}{hint && <small>{hint}</small>}</label>;
}
export function useBusy() { const [b, setB] = useState(false); return [b, async fn => { setB(true); try { return await fn(); } finally { setB(false); } }]; }
export const Empty = ({ icon: I, title, children }) => <div className="bg-empty"><span aria-hidden="true">{I && <I size={24} />}</span><b>{title}</b>{children && <p>{children}</p>}</div>;
