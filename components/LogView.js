'use client';
import { useEffect, useState } from 'react';
import { api, fmtTime } from '@/lib/client';
import { Badge } from './ui';

const EVENTS = [['', 'Semua peristiwa'], ['LOGIN', 'Login'], ['LOCKOUT', 'Pembatasan'], ['LOGOUT', 'Logout'], ['RECOVERY', 'Pemulihan mandiri'],
  ['PASSWORD', 'Ganti/reset password'], ['PASSKEY', 'Perangkat biometrik'], ['PPDS', 'PPDS'], ['ADMIN', 'Aksi admin'], ['USER', 'Data user']];
const STATUS = { SUCCESS: ['ok', 'Berhasil'], FAILED: ['bad', 'Gagal'], BLOCKED: ['warn', 'Diblokir'] };

export default function LogView() {
  const [failedOnly, setFailedOnly] = useState(false);
  const [event, setEvent] = useState('');
  const [rows, setRows] = useState(null);

  useEffect(() => {
    setRows(null);
    api(`/api/login-log?failed=${failedOnly ? 1 : 0}&event=${event}`).then(setRows).catch(() => setRows([]));
  }, [failedOnly, event]);

  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Audit Login</h2><div className="muted small">Jejak autentikasi & pemulihan. Password, OTP, dan data biometrik tidak pernah dicatat.</div></div>
      </div>
      <div className="toolbar">
        <select value={event} onChange={e => setEvent(e.target.value)} aria-label="Filter peristiwa">{EVENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" checked={failedOnly} onChange={e => setFailedOnly(e.target.checked)} /> Hanya gagal/diblokir</label>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Akun</th><th>Waktu</th><th>Peristiwa</th><th>Metode</th><th>Status</th><th>Kode</th><th>Keterangan</th><th>IP</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={8} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={8} className="muted">Belum ada log.</td></tr>}
            {rows?.map(r => {
              const [k, l] = STATUS[r.status] || ['gray', r.status];
              return (
                <tr key={r.id}>
                  <td className="main-cell"><b>{r.username || '-'}</b> <span className="muted small mob-only">{fmtTime(r.created_at)}</span></td>
                  <td data-label="Waktu" className="small desk-only">{fmtTime(r.created_at)}</td>
                  <td data-label="Peristiwa" className="small">{r.event_type}</td>
                  <td data-label="Metode" className="small">{r.method}</td>
                  <td data-label="Status"><Badge kind={k}>{l}</Badge></td>
                  <td data-label="Kode" className="small">{r.failure_code || '-'}</td>
                  <td data-label="Keterangan" className="small wrap"><span>{r.reason || '-'}</span></td>
                  <td data-label="IP" className="small">{r.ip || '-'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}
