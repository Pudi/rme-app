'use client';
import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge } from '../ui';
import { ConceptDetail, STATUS_KIND, useSystems } from './common';

// Terminology Search (FR-004): kolom pencarian, filter sistem & status
export default function SearchView({ embedded = false }) {
  const systems = useSystems();
  const [q, setQ] = useState('');
  const [system, setSystem] = useState('');
  const [status, setStatus] = useState('active');
  const [rows, setRows] = useState(null);
  const [detail, setDetail] = useState(null);
  useEffect(() => {
    if (!q.trim()) return setRows(null);
    const t = setTimeout(() => api(`/api/cts/concepts?q=${encodeURIComponent(q)}&system=${system}&status=${status}&limit=100`).then(setRows).catch(() => setRows([])), 300);
    return () => clearTimeout(t);
  }, [q, system, status]);
  return (
    <>
      {!embedded && <div className="top"><div><h2 style={{ margin: 0 }}>Terminology Search</h2><div className="muted small">Cari kode, istilah, atau sinonim lintas sistem terminologi.</div></div></div>}
      <div className="field" style={{ marginBottom: 10 }}><Search size={18} aria-hidden="true" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="mis. hypertension, E11.9, mg/dL" aria-label="Cari terminologi" autoFocus /></div>
      <div className="toolbar">
        <select value={system} onChange={e => setSystem(e.target.value)} aria-label="Sistem"><option value="">Semua sistem</option>{systems.filter(s => s.concepts).map(s => <option key={s.code} value={s.code}>{s.name} ({s.concepts.toLocaleString('id-ID')})</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="active">Aktif</option><option value="inactive">Tidak aktif</option><option value="">Semua status</option></select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode</th><th>Display</th><th>Sistem</th><th>Jenis</th><th>Status</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={5} className="muted">Ketik minimal satu kata untuk mencari.</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={5} className="muted">Tidak ditemukan.</td></tr>}
            {rows?.map(r => (
              <tr key={r.system_code + r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r)}>
                <td className="main-cell"><code>{r.code}</code></td>
                <td data-label="Display" className="wrap"><span>{r.display}{r.matched_synonym && <div className="muted small">sinonim: {r.matched_synonym}</div>}</span></td>
                <td data-label="Sistem"><Badge>{r.system_code}</Badge></td>
                <td data-label="Jenis" className="small">{r.kind || '-'}</td>
                <td data-label="Status"><Badge kind={STATUS_KIND[r.status]}>{r.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {detail && <ConceptDetail system={detail.system_code} code={detail.code} onClose={() => setDetail(null)} />}
    </>
  );
}
