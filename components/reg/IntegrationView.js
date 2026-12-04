'use client';
import { useCallback, useEffect, useState } from 'react';
import { Play, RefreshCw, RotateCcw } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, InfoTip, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import Notice from '../Notice';
import { SS_KIND, SS_LABEL } from './common';
import { rm7 } from '@/lib/mrn';

const CODE = 'master.mdi.satusehat';

/* Monitor outbox SATUSEHAT (Blueprint 7.3, NFR observability): status, retry, dead-letter, rekonsiliasi */
export default function IntegrationView() {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [status, setStatus] = useState('');
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/api/reg/integration?status=${status}`).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [status, toast]);
  useEffect(() => { load(); }, [load]);
  async function processNow() {
    setBusy(true);
    try { const r = await api('/api/reg/integration', 'POST', { action: 'process' }); toast('Antrean diproses', `${r.processed} job`); load(); }
    catch (e) { toast('Belum dapat diproses', e.message, 'danger'); }
    setBusy(false);
  }
  async function requeue(id) { try { await api('/api/reg/integration', 'POST', { action: 'requeue', id }); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } }

  return (
    <div className="rg">
      <div className="rg-head"><div><h2>Integrasi SATUSEHAT</h2><p className="muted">Outbox transaksional: pendaftaran lokal tetap berjalan saat SATUSEHAT tidak tersedia; job dikirim ulang otomatis dengan backoff.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} /><button className="btn" onClick={load}><RefreshCw size={16} /> Muat ulang</button>
          {write && <button className="btn primary" disabled={busy} onClick={processNow}><Play size={16} /> Proses sekarang</button>}</div></div>
      {d && <div className="integ-pill-row"><span className={`integ-pill ${d.config.configured ? 'ok' : 'warn'}`}>{d.config.configured ? <>SATUSEHAT terhubung · <b>{d.config.env}</b></> : <>Kredensial SATUSEHAT belum dikonfigurasi</>}
        <InfoTip>{d.config.configured ? <>Lingkungan <b>{d.config.env}</b>. Job dikirim berurutan dengan retry otomatis.</> : <>Job tetap tersimpan berstatus Menunggu. Setelah Client ID, Client Secret, dan Organization ID (env <code>SATUSEHAT_*</code>) diisi di server, klik <b>Proses sekarang</b>. Nomor IHS hanya diisi dari respons MPI SATUSEHAT.</>}</InfoTip></span></div>}
      {d && <div className="rg-stats">
        <button className={`rg-stat${!status ? ' on' : ''}`} onClick={() => setStatus('')}>Semua <b>{Object.values(d.counts).reduce((a, b) => a + b, 0)}</b></button>
        {Object.keys(SS_LABEL).map(k => <button key={k} className={`rg-stat${status === k ? ' on' : ''}`} onClick={() => setStatus(k)}><Badge kind={SS_KIND[k]}>{SS_LABEL[k]}</Badge> <b>{d.counts[k] || 0}</b></button>)}
      </div>}
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Resource</th><th>Data lokal</th><th>Status</th><th>Percobaan</th><th>Keterangan</th><th /></tr></thead>
          <tbody>
            {d && !d.rows.length && <tr><td colSpan={6} className="muted">Tidak ada job.</td></tr>}
            {d?.rows.map(r => (
              <tr key={r.integration_id}>
                <td className="main-cell"><b>{r.resource_type}</b> <span className="muted small">{r.operation}</span><div className="muted small mono">{r.endpoint_code}</div></td>
                <td data-label="Data lokal">{r.patient_name}<div className="muted small">{rm7(r.mrn)}{r.encounter_number ? ` · ${r.encounter_number}` : ''}</div></td>
                <td data-label="Status"><Badge kind={SS_KIND[r.status]}>{SS_LABEL[r.status] || r.status}</Badge>{r.external_resource_id && <div className="small mono">{r.external_resource_id}</div>}</td>
                <td data-label="Percobaan" className="small">{r.attempt_count}{r.next_retry_at && <div className="muted">ulang {fmtTime(r.next_retry_at)}</div>}</td>
                <td data-label="Keterangan" className="small wrap"><span>{r.last_error_code && <code>{r.last_error_code}</code>} {r.last_error_message || '-'}<div className="muted">dibuat {fmtTime(r.created_at)} · korelasi {r.correlation_id.slice(0, 8)}</div></span></td>
                <td>{write && ['failed', 'dead_letter', 'retry'].includes(r.status) && <button className="btn sm" onClick={() => requeue(r.integration_id)}><RotateCcw size={14} /> Antre ulang</button>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
