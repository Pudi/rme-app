'use client';
import { useEffect, useState } from 'react';
import { api, fmtTime } from '@/lib/client';
import { Badge } from './ui';

export default function LogView() {
  const [failedOnly, setFailedOnly] = useState(false);
  const [rows, setRows] = useState(null);

  useEffect(() => {
    api('/api/login-log' + (failedOnly ? '?failed=1' : '')).then(setRows).catch(() => setRows([]));
  }, [failedOnly]);

  return (
    <>
      <div className="top">
        <h2 style={{ margin: 0 }}>Log Login</h2>
        <label className="row" style={{ margin: 0 }}>
          <input type="checkbox" checked={failedOnly} onChange={e => setFailedOnly(e.target.checked)} /> Hanya yang gagal
        </label>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Username</th><th>Waktu</th><th>Metode</th><th>Hasil</th><th>Keterangan</th><th>IP</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={6} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={6} className="muted">Belum ada log.</td></tr>}
            {rows?.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><b>{r.username || '-'}</b> <span className="muted small mob-only">{fmtTime(r.created_at)}</span></td><td data-label="Waktu" className="small desk-only">{fmtTime(r.created_at)}</td><td data-label="Metode">{r.method}</td>
                <td data-label="Hasil">{r.success ? <Badge kind="ok">Berhasil</Badge> : <Badge kind="bad">Gagal</Badge>}</td>
                <td data-label="Keterangan" className="small">{r.reason || '-'}</td><td data-label="IP" className="small">{r.ip || '-'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
