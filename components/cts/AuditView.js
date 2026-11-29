'use client';
import { useEffect, useState } from 'react';
import { api, fmtTime } from '@/lib/client';
import { Badge } from '../ui';

const ACTIONS = [['', 'Semua aktivitas'], ['IMPORT', 'Import & rilis'], ['RELEASE', 'Aktivasi rilis'], ['MAPPING', 'Mapping'], ['VALUESET', 'ValueSet'], ['SYSTEM', 'Metadata sistem']];

// Audit & Monitoring CTS (FR-011/013)
export default function AuditView() {
  const [action, setAction] = useState('');
  const [d, setD] = useState(null);
  useEffect(() => { api(`/api/cts/audit?action=${action}`).then(setD).catch(() => setD({ events: [], jobs: [] })); }, [action]);
  const job = s => d?.jobs.find(j => j.status === s)?.n || 0;
  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>Audit & Monitoring CTS</h2><div className="muted small">Siapa mengubah apa, kapan, dan hasilnya — import, aktivasi versi, mapping, ValueSet.</div></div></div>
      <div className="grid stats" style={{ marginBottom: 14 }}>
        {[['Import selesai', job('DONE')], ['Import berjalan', job('RUNNING')], ['Import gagal', job('FAILED')]].map(([l, v]) => <div key={l} className="card stat-box"><span className="muted small">{l}</span><b>{v}</b></div>)}
      </div>
      <div className="toolbar"><select value={action} onChange={e => setAction(e.target.value)} aria-label="Filter aktivitas">{ACTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Aktivitas</th><th>Waktu</th><th>Entitas</th><th>Detail</th><th>Oleh</th></tr></thead>
          <tbody>
            {d?.events.length === 0 && <tr><td colSpan={5} className="muted">Belum ada aktivitas.</td></tr>}
            {d?.events.map(e => (
              <tr key={e.id}>
                <td className="main-cell"><Badge kind={/FAIL|REJECT/.test(e.action) ? 'bad' : /DONE|APPROVE/.test(e.action) ? 'ok' : ''}>{e.action}</Badge></td>
                <td data-label="Waktu" className="small">{fmtTime(e.created_at)}</td>
                <td data-label="Entitas" className="small">{e.entity} #{e.entity_id}</td>
                <td data-label="Detail" className="small wrap"><span>{e.detail}</span></td>
                <td data-label="Oleh" className="small">{e.oleh || '-'}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}
