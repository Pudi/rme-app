'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { FORMATS, parseFile, sha256File } from '@/lib/cts-parsers';
import { Badge, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import Notice from '../Notice';
import { useSystems } from './common';

const JOB = { DONE: 'ok', RUNNING: 'warn', FAILED: 'bad' };

/* Import & Versi Rilis (FR-002/003): sumber resmi bawaan + import berkas resmi bertahap */
export default function ImportsView({ embedded = false }) {
  const toast = useToast();
  const { write } = useCan('master.cts.search.imports');
  const systems = useSystems();
  const [d, setD] = useState(null);
  const [running, setRunning] = useState('');
  const load = useCallback(() => api('/api/cts/imports').then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  async function builtin(key) {
    setRunning(key);
    try { const r = await api('/api/cts/imports', 'POST', { builtin: key }); toast('Import selesai', `${r.concepts.toLocaleString('id-ID')} konsep dimuat.`); }
    catch (e) { toast('Import gagal', e.message, 'danger'); }
    setRunning(''); load();
  }

  return (
    <>
      {!embedded && <div className="top"><div><h2 style={{ margin: 0 }}>Import & Versi Rilis</h2><div className="muted small">Memuat rilis terminologi resmi dengan validasi struktur, checksum, versi, dan jejak audit.</div></div><ReadOnlyBadge code="master.cts.search.imports" /></div>}
      <section className="card" style={{ marginBottom: 14 }}>
        <h3 className="row"><Download size={18} /> Sumber resmi siap muat</h3>
        <p className="muted small">Diambil langsung oleh server dari sumber resmi/terbuka, diverifikasi checksum, lalu dicatat sebagai rilis baru.</p>
        {d?.builtin.map(b => (
          <div key={b.key} className="row between" style={{ padding: '8px 0', borderBottom: '1px solid var(--line)' }}>
            <div><b>{b.system}</b> — {b.label}</div>
            {write && <button className="btn primary sm" disabled={!!running} onClick={() => builtin(b.key)}>{running === b.key ? 'Memuat…' : 'Muat / perbarui'}</button>}
          </div>
        ))}
        <div style={{ marginTop: 10 }}><Notice type="warning" title="ICD-10 edisi WHO 2019" message="Edisi resmi nasional untuk koding klaim (Kemenkes/INA-CBG) perlu divalidasi tim Rekam Medis/casemix. Bila RS memiliki berkas edisi nasional, muat lewat import berkas (CSV) agar menjadi rilis aktif." /></div>
      </section>
      {write && <FileImport systems={systems} onDone={load} />}
      <h3 style={{ marginTop: 18 }}>Riwayat import</h3>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Sistem / versi</th><th>Format</th><th>Status</th><th>Baris</th><th>Sumber</th><th>Waktu</th></tr></thead>
          <tbody>
            {!d?.jobs.length && <tr><td colSpan={6} className="muted">Belum ada import.</td></tr>}
            {d?.jobs.map(j => (
              <tr key={j.id}>
                <td className="main-cell"><b>{j.system_code}</b> {j.version}</td>
                <td data-label="Format" className="small">{j.format}</td>
                <td data-label="Status"><Badge kind={JOB[j.status]}>{j.status}</Badge></td>
                <td data-label="Baris">{j.rows_processed.toLocaleString('id-ID')}</td>
                <td data-label="Sumber" className="small wrap"><span style={{ wordBreak: 'break-all' }}>{j.source}{j.error_summary && <div style={{ color: 'var(--danger)' }}>{j.error_summary}</div>}</span></td>
                <td data-label="Waktu" className="small">{fmtTime(j.started_at)}<div className="muted">{j.oleh}</div></td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function FileImport({ systems, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ system: 'SNOMED', format: 'snomed-description', version: '', effective_date: '' });
  const [file, setFile] = useState(null);
  const [prog, setProg] = useState(null); // { pass, sent, bytes }
  const cancel = useRef(false);
  const formats = Object.entries(FORMATS).filter(([, v]) => v.systems.includes(f.system));
  const setSystem = system => setF(x => ({ ...x, system, format: Object.entries(FORMATS).find(([, v]) => v.systems.includes(system))?.[0] || 'csv-generic' }));

  async function run() {
    if (!file) return;
    cancel.current = false;
    let job;
    try {
      setProg({ pass: 'Menghitung checksum…', sent: 0 });
      const checksum = await sha256File(file);
      job = await api('/api/cts/imports', 'POST', { ...f, filename: file.name });
      let sent = 0;
      await parseFile(f.format, file, async batch => {
        if (cancel.current) throw new Error('Dibatalkan pengguna');
        await api(`/api/cts/imports/${job.jobId}/rows`, 'POST', batch);
        sent += batch.concepts.length + batch.designations.length + batch.parents.length;
        setProg(p => ({ ...p, sent }));
      }, pass => setProg(p => ({ ...p, pass })));
      const r = await api(`/api/cts/imports/${job.jobId}/finish`, 'POST', { checksum });
      toast('Import selesai', `${r.concepts.toLocaleString('id-ID')} konsep pada rilis ini.`);
      setFile(null);
    } catch (e) {
      toast('Import gagal', e.message, 'danger');
      if (job) await api(`/api/cts/imports/${job.jobId}/fail`, 'POST', { message: e.message }).catch(() => {});
    }
    setProg(null); onDone();
  }

  return (
    <section className="card">
      <h3 className="row"><Upload size={18} /> Import berkas rilis resmi</h3>
      <p className="muted small">Berkas dibaca bertahap di browser lalu dikirim per batch (2.000 baris), sehingga rilis besar dapat dimuat. Pastikan RS memiliki lisensi sah untuk berkas tersebut.</p>
      <div className="form-grid">
        <div><label htmlFor="is">Sistem</label><select id="is" value={f.system} onChange={e => setSystem(e.target.value)}>{systems.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}</select></div>
        <div><label htmlFor="if">Format berkas</label><select id="if" value={f.format} onChange={e => setF({ ...f, format: e.target.value })}>{formats.map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></div>
        <div><label htmlFor="iv">Versi rilis</label><input id="iv" value={f.version} onChange={e => setF({ ...f, version: e.target.value })} placeholder="mis. 20250101 / 2.78 / KPTL 2024" /></div>
        <div><label htmlFor="ie">Tanggal efektif</label><input id="ie" type="date" value={f.effective_date} onChange={e => setF({ ...f, effective_date: e.target.value })} /></div>
      </div>
      <label htmlFor="ifl">Berkas</label>
      <input id="ifl" type="file" accept=".txt,.csv,.tsv" onChange={e => setFile(e.target.files[0] || null)} />
      {f.format === 'snomed-relationship' && <p className="muted small">Muat berkas Description terlebih dahulu, lalu Relationship untuk membangun hierarki IS-A.</p>}
      {prog ? (
        <div style={{ marginTop: 12 }}>
          <div className="small">{prog.pass} — {prog.sent.toLocaleString('id-ID')} baris terkirim</div>
          <div className="progress" style={{ marginTop: 6 }}><span style={{ width: '100%', opacity: .6 }} /></div>
          <button className="btn sm danger" style={{ marginTop: 8 }} onClick={() => { cancel.current = true; }}>Batalkan</button>
        </div>
      ) : <button className="btn primary" style={{ marginTop: 12 }} disabled={!file || !f.version.trim()} onClick={run}>Mulai import</button>}
    </section>
  );
}
