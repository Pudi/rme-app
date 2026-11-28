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
      <div className="card tbl-wrap">
        <table>
          <thead><tr><th>Waktu</th><th>Username</th><th>Metode</th><th>Hasil</th><th>Keterangan</th><th>IP</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={6} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={6} className="muted">Belum ada log.</td></tr>}
            {rows?.map(r => (
              <tr key={r.id}>
                <td className="small">{fmtTime(r.created_at)}</td><td>{r.username}</td><td>{r.method}</td>
                <td>{r.success ? <Badge kind="ok">Berhasil</Badge> : <Badge kind="bad">Gagal</Badge>}</td>
                <td className="small">{r.reason}</td><td className="small">{r.ip}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
