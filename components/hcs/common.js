'use client';
import { useCallback, useEffect, useState } from 'react';
import { Search, X } from 'lucide-react';
import { api } from '@/lib/client';

/* Komponen bersama Master Healthcare Services (Layanan, Tindakan, Tarif) */
export function useHcsSummary() {
  const [s, setS] = useState(null);
  const load = useCallback(() => api('/api/hcs/summary', 'GET', undefined, { background: true }).then(setS).catch(() => {}), []);
  useEffect(() => { load(); }, [load]);
  return [s, load];
}

export function Kpis({ items }) {
  return <div className="wl-stats hcs-stats">{items.map(([label, value, tone, hint]) => <div key={label} className={`wl-stat ${tone}`} title={hint || ''}><span>{label}</span><b>{value ?? '–'}</b></div>)}</div>;
}

export function AssumptionNote({ children }) {
  return <div className="hcs-note" role="note"><b>Catatan asumsi.</b> {children || <>Data layanan & tindakan bertanda <i>Contoh</i> dan daftar tarif bertanda <i>ASUMSI</i> hanya untuk uji coba aplikasi. Tarif resmi RSUD (BLUD) ditetapkan dengan Peraturan Kepala Daerah / SK Direktur berdasarkan perhitungan unit cost, pola tarif nasional, dan pagu tarif maksimal gubernur (Permenkes 6/2026 ps. 71).</>}</div>;
}

/* Picker kode terminologi (ICD-9-CM / KPTL) dari Clinical Terminology. multi = daftar kode (chip). */
export function TermPicker({ system, label, values = [], onAdd, onRemove, single, display }) {
  const [t, setT] = useState(''); const [r, setR] = useState(null);
  useEffect(() => {
    if (t.trim().length < 2) { setR(null); return; }
    const h = setTimeout(() => api(`/api/hcs/terms?system=${system}&q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(setR).catch(() => setR(null)), 300);
    return () => clearTimeout(h);
  }, [t, system]);
  const manual = /^[\w.-]{2,40}$/.test(t.trim()) && !r?.rows?.some(x => x.code.toLowerCase() === t.trim().toLowerCase());
  return <div className="hcs-term">
    <span className="hcs-term-l">{label}</span>
    <div className="hcs-chips">{values.map(v => <span key={v} className="hcs-chip"><span className="code">{v}</span>{display?.[v] && <small>{display[v]}</small>}
      {onRemove && <button type="button" aria-label={`Hapus ${v}`} onClick={() => onRemove(v)}><X size={13} /></button>}</span>)}
      {!values.length && <small className="muted">Belum ada kode.</small>}</div>
    {(!single || !values.length) && onAdd && <div className="search-box"><Search size={14} /><input value={t} onChange={e => setT(e.target.value)} placeholder={`Cari kode/nama ${system === 'KPTL' ? 'KPTL' : 'ICD-9-CM'}…`} aria-label={`Cari ${label}`} /></div>}
    {r && !r.loaded && <small className="muted">Rilis {system === 'KPTL' ? 'KPTL' : 'ICD-9-CM'} belum diimpor di Clinical Terminology — kode dapat diketik manual lalu tekan “Tambah”.</small>}
    {(r?.rows?.length > 0 || manual) && <ul className="pick-list">
      {r?.rows?.map(x => <li key={x.code}><button type="button" onClick={() => { onAdd(x.code, x.display); setT(''); setR(null); }}><span className="code">{x.code}</span><span>{x.display}{x.status !== 'active' && <small className="muted"> (tidak aktif)</small>}</span></button></li>)}
      {manual && <li><button type="button" onClick={() => { onAdd(t.trim(), ''); setT(''); setR(null); }}><span className="code">{t.trim()}</span><span>Tambah kode manual</span></button></li>}
    </ul>}
  </div>;
}

export const csvDownload = (name, cols, rows) => {
  const cell = v => { let s = v == null ? '' : Array.isArray(v) ? v.join(';') : String(v);
    if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = `'${s}`; // cegah injeksi formula spreadsheet
    return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = [cols.map(c => c[0]).join(','), ...rows.map(r => cols.map(([, f]) => cell(r[f])).join(','))].join('\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
