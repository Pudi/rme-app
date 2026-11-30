'use client';
import { useEffect, useState } from 'react';
import { ScrollText } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { ACTION_LABEL, StatusBadge } from './common';

const ENT = ['SDKI', 'SLKI', 'SIKI', 'MAPPING', 'CATEGORY', 'SUBCATEGORY', 'VERSION', 'SOURCE'];

/* Audit master keperawatan (AC-12) */
export default function AuditView() {
  const [ent, setEnt] = useState('');
  const [act, setAct] = useState('');
  const [rows, setRows] = useState(null);
  useEffect(() => { api(`/api/nursing/audit?entity=${ent}&action=${act}`).then(setRows).catch(() => setRows([])); }, [ent, act]);
  return (
    <div className="nc">
      <header className="nc-hero"><div className="nc-hero-ico" aria-hidden="true"><ScrollText size={28} /></div>
        <div style={{ flex: 1 }}><h2>Audit Master Keperawatan</h2><p>Jejak pembuatan, perubahan, review, persetujuan, penerbitan, penonaktifan, revisi, dan impor.</p></div></header>
      <div className="toolbar">
        <select value={ent} onChange={e => setEnt(e.target.value)} aria-label="Entitas" style={{ maxWidth: 220 }}><option value="">Semua entitas</option>{ENT.map(e => <option key={e}>{e}</option>)}</select>
        <select value={act} onChange={e => setAct(e.target.value)} aria-label="Aksi" style={{ maxWidth: 220 }}><option value="">Semua aksi</option>{Object.entries(ACTION_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Waktu</th><th>Aktor</th><th>Aksi</th><th>Entitas</th><th>Status</th><th>Catatan</th></tr></thead>
          <tbody>
            {rows && !rows.length && <tr><td colSpan={6} className="muted">Belum ada catatan.</td></tr>}
            {rows?.map(r => (
              <tr key={r.id}>
                <td data-label="Waktu" className="small">{fmtTime(r.created_at)}</td>
                <td className="main-cell">{r.actor_nama || 'sistem'}</td>
                <td data-label="Aksi"><b>{ACTION_LABEL[r.action] || r.action}</b></td>
                <td data-label="Entitas">{r.entity_type} {r.ref && <code>{r.ref}</code>}{r.detail?.target && <span className="muted small"> → {r.detail.target}</span>}{r.detail?.rows && <span className="muted small"> · {r.detail.rows} baris</span>}</td>
                <td data-label="Status">{r.from_status && <StatusBadge status={r.from_status} small />}{r.to_status && r.to_status !== r.from_status && <> → <StatusBadge status={r.to_status} small /></>}</td>
                <td data-label="Catatan" className="small wrap"><span>{r.reason || ''}</span></td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
