'use client';
import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Search } from 'lucide-react';
import { api } from '@/lib/client';

/* Perangkat bersama halaman master bertab (KPTL, LOINC, SNOMED CT): data berhalaman, pencarian, pager */
export const nf = n => (n ?? 0).toLocaleString('id-ID');

export function usePaged(endpoint, view, params) {
  const [d, setD] = useState(null);
  const [page, setPage] = useState(1);
  const key = JSON.stringify(params);
  useEffect(() => { setPage(1); }, [key]);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => api(`${endpoint}?${new URLSearchParams({ view, page, ...params })}`).then(x => alive && setD(x))
      .catch(() => alive && setD({ rows: [], total: 0, page: 1, size: 25 })), 250);
    return () => { alive = false; clearTimeout(t); };
  }, [endpoint, view, page, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { d, page, setPage };
}

export function Pager({ d, setPage }) {
  if (!d?.total) return null;
  const pages = Math.ceil(d.total / d.size), from = (d.page - 1) * d.size + 1;
  return (
    <div className="kp-pager">
      <span className="muted small">{nf(from)}–{nf(Math.min(d.total, from + d.size - 1))} dari {nf(d.total)}</span>
      <div className="row" style={{ gap: 6 }}>
        <button className="icon-btn" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
        <b className="small">{d.page} / {nf(pages)}</b>
        <button className="icon-btn" disabled={d.page >= pages} onClick={() => setPage(d.page + 1)} aria-label="Berikutnya"><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

export const SearchBox = ({ value, onChange, placeholder }) => (
  <div className="field kp-search"><Search size={18} aria-hidden="true" />
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
);

export const Empty = ({ d, cols, text = 'Tidak ditemukan.' }) => (!d ? <tr><td colSpan={cols} className="muted">Memuat…</td></tr>
  : !d.rows.length ? <tr><td colSpan={cols} className="muted">{text}</td></tr> : null);

// Chip filter (segmented) dengan angka
export const Chips = ({ items, value, onChange }) => (
  <div className="seg" role="tablist">{items.map(([k, l, n]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}{n != null && <em> {nf(n)}</em>}</button>)}</div>
);
