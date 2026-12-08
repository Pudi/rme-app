'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, AlertTriangle, Box, CheckCircle2, ChevronLeft, ChevronRight, Clock, Cloud, CloudOff, Copy, Droplets, FileText, FlaskConical, HeartPulse, Hospital, ListChecks,
  Pause, Pill, Play, RefreshCw, RotateCcw, Salad, Search, ShieldAlert, Stethoscope, TestTube, User, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { SS_LABEL } from './common';
import { rm7 } from '@/lib/mrn';

const CODE = 'master.mdi.satusehat';
/* Monitor outbox SATUSEHAT (Blueprint 7.3, NFR observability) — redesain v0.69: status koneksi, KPI, tren 7 hari,
   per resource FHIR, pencarian & filter, halaman, panel detail (payload tersamarkan), antre ulang tunggal/massal. */
const ST = { queued: ['Menunggu', 'wait', Clock], processing: ['Diproses', 'run', RefreshCw], succeeded: ['Terkirim', 'ok', CheckCircle2],
  retry: ['Coba ulang', 'warn', RotateCcw], failed: ['Gagal', 'bad', AlertTriangle], dead_letter: ['Perlu rekonsiliasi', 'bad', ShieldAlert] };
const RES_IC = { Patient: User, Encounter: Hospital, Observation: HeartPulse, Condition: Stethoscope, ServiceRequest: FlaskConical, Specimen: TestTube, DiagnosticReport: FileText,
  MedicationRequest: Pill, MedicationDispense: Pill, AllergyIntolerance: AlertTriangle, NutritionOrder: Salad, Device: Box, Procedure: Activity, BloodRequest: Droplets };
const nf = n => Number(n || 0).toLocaleString('id-ID');
const ago = s => { if (!s) return '—'; const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`; };
const dur = s => { const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 60 ? `${m} mnt` : m < 1440 ? `${Math.floor(m / 60)} jam` : `${Math.floor(m / 1440)} hari`; };

function Pill2({ s }) { const [l, t, I] = ST[s] || [SS_LABEL[s] || s, '', Clock]; return <span className={`si-st ${t}`}><I size={12} aria-hidden="true" />{l}</span>; }

export default function IntegrationView() {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [f, setF] = useState({ status: '', resource: '', q: '', page: 1 });
  const [qIn, setQIn] = useState('');
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [det, setDet] = useState(null);
  const reqId = useRef(0);
  const load = useCallback(() => { const n = ++reqId.current; const sp = new URLSearchParams({ status: f.status, resource: f.resource, q: f.q, page: f.page });
    return api(`/api/reg/integration?${sp}`, 'GET', undefined, { background: true }).then(r => { if (n === reqId.current) setD(r); }).catch(e => toast('Gagal memuat', e.message, 'danger')); }, [f, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { const t = setTimeout(() => setF(x => (x.q === qIn.trim() ? x : { ...x, q: qIn.trim(), page: 1 })), 300); return () => clearTimeout(t); }, [qIn]);
  useEffect(() => { if (!auto) return undefined; const t = setInterval(load, 30000); return () => clearInterval(t); }, [auto, load]);
  const set = patch => setF(x => ({ ...x, ...patch, page: patch.page || 1 }));
  async function processNow() {
    setBusy(true);
    try { const r = await api('/api/reg/integration', 'POST', { action: 'process' }); toast('Antrean diproses', `${r.processed} job dikirim ke SATUSEHAT`); load(); }
    catch (e) { toast('Belum dapat diproses', e.message, 'danger'); }
    setBusy(false);
  }
  async function requeue(id) { try { await api('/api/reg/integration', 'POST', { action: 'requeue', id }); toast('Job diantre ulang'); setDet(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  async function requeueAll() {
    const n = (d.counts.failed || 0) + (d.counts.dead_letter || 0);
    if (!confirm(`Antre ulang ${n} job gagal/perlu rekonsiliasi${f.resource ? ` (${f.resource})` : ''}? Percobaan direset ke 0.`)) return;
    try { const r = await api('/api/reg/integration', 'POST', { action: 'requeue_all', resource: f.resource }); toast('Diantre ulang', `${r.count} job`); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const c = d?.counts || {};
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const waiting = (c.queued || 0) + (c.processing || 0);
  const act = (c.retry || 0) + (c.failed || 0) + (c.dead_letter || 0);
  const okPct = total ? Math.round(((c.succeeded || 0) / total) * 100) : 0;
  const maxT = Math.max(1, ...(d?.trend || []).map(t => Math.max(t.created, t.sent + t.failed)));
  const pages = d ? Math.max(1, Math.ceil(d.total / d.per)) : 1;
  const cfg = d?.config;

  return (
    <div className="si">
      <div className="um-head">
        <div><h2>Integrasi SATUSEHAT</h2><p className="muted">Outbox transaksional: layanan lokal tetap berjalan saat SATUSEHAT tidak tersedia; job dikirim ulang otomatis dengan backoff.</p></div>
        <div className="si-acts"><ReadOnlyBadge code={CODE} />
          <button className={`btn${auto ? ' on' : ''}`} onClick={() => setAuto(x => !x)} aria-pressed={auto} title="Muat ulang otomatis tiap 30 detik">{auto ? <Pause size={15} /> : <RefreshCw size={15} />}<span>{auto ? 'Auto 30 dtk' : 'Muat ulang'}</span></button>
          {!auto && <button className="icon-btn" onClick={load} aria-label="Muat ulang sekarang"><RefreshCw size={15} /></button>}
          {write && <button className="btn primary" disabled={busy || !cfg?.configured} onClick={processNow} title={cfg && !cfg.configured ? 'Kredensial belum dikonfigurasi' : undefined}><Play size={15} /><span>{busy ? 'Memproses…' : 'Proses sekarang'}</span></button>}</div>
      </div>

      {!d ? <div className="si-skl"><i /><i /><i /><i /></div> : <>
        <section className={`si-conn ${cfg.configured ? 'ok' : 'off'}`}>
          <span className="si-conn-ic">{cfg.configured ? <Cloud size={22} /> : <CloudOff size={22} />}</span>
          <div className="si-conn-t">
            <b>{cfg.configured ? <>Terhubung ke SATUSEHAT <em className={`si-env ${cfg.env}`}>{cfg.env === 'production' ? 'Produksi' : 'Sandbox'}</em></> : 'Kredensial SATUSEHAT belum dikonfigurasi'}</b>
            {cfg.configured
              ? <small>Terakhir terkirim {ago(d.meta?.last_ok)}{d.meta?.oldest_wait ? ` · antrean tertua menunggu ${dur(d.meta.oldest_wait)}` : ' · tidak ada antrean'}</small>
              : <ol className="si-steps"><li>Isi <code>SATUSEHAT_CLIENT_ID</code>, <code>SATUSEHAT_CLIENT_SECRET</code>, <code>SATUSEHAT_ORG_ID</code> dan <code>SATUSEHAT_ENV</code> di Environment Variables server (bukan di aplikasi).</li>
                <li>Deploy ulang aplikasi.</li><li>Klik <b>Proses sekarang</b> — {nf(waiting)} job yang tersimpan akan dikirim berurutan.</li></ol>}
          </div>
          {cfg.configured && <div className="si-meter" title={`${okPct}% job terkirim`}><svg viewBox="0 0 36 36" aria-hidden="true"><circle cx="18" cy="18" r="15.5" /><circle cx="18" cy="18" r="15.5" className="v" strokeDasharray={`${okPct * 0.974} 100`} /></svg><b>{okPct}%</b><small>terkirim</small></div>}
        </section>

        <div className="si-kpi">
          {[['', ListChecks, 'Total job', total, `${d.byRes.length} jenis resource`, ''], ['queued', Clock, 'Menunggu', waiting, d.meta?.oldest_wait ? `tertua ${dur(d.meta.oldest_wait)}` : 'antrean kosong', 'wait'],
            ['succeeded', CheckCircle2, 'Terkirim', c.succeeded || 0, `${okPct}% dari total`, 'ok'], ['action', AlertTriangle, 'Perlu tindakan', act, `${c.retry || 0} coba ulang · ${(c.failed || 0) + (c.dead_letter || 0)} gagal`, act ? 'bad' : 'ok']]
            .map(([k, I, l, n, s, t], i) => <button key={l} type="button" className={`si-k ${t}${f.status === k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => set({ status: f.status === k ? '' : k })} aria-pressed={f.status === k}>
              <span className="si-k-ic"><I size={18} /></span><b>{nf(n)}</b><span>{l}</span><small>{s}</small></button>)}
        </div>

        <div className="si-two">
          <section className="si-card">
            <header><h3><Activity size={16} /> Aktivitas 7 hari</h3><span className="si-lg"><i className="c" />Dibuat <i className="s" />Terkirim <i className="f" />Gagal</span></header>
            <div className="si-bars" role="img" aria-label="Grafik job 7 hari terakhir">{d.trend.map(t => <div key={t.day} className="si-bar" title={`${new Date(t.day).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' })}: dibuat ${t.created}, terkirim ${t.sent}, gagal ${t.failed}`}>
              <div className="si-bar-c"><i className="c" style={{ height: `${(t.created / maxT) * 100}%` }} /><i className="s" style={{ height: `${(t.sent / maxT) * 100}%` }} /><i className="f" style={{ height: `${(t.failed / maxT) * 100}%` }} /></div>
              <small>{new Date(t.day).toLocaleDateString('id-ID', { weekday: 'short' })}</small><em>{t.created || ''}</em></div>)}</div>
          </section>
          <section className="si-card">
            <header><h3><Box size={16} /> Per resource FHIR</h3>{f.resource && <button className="link small" onClick={() => set({ resource: '' })}>Semua</button>}</header>
            <ul className="si-res">{d.byRes.map(r => { const I = RES_IC[r.k] || Box; return <li key={r.k}><button type="button" className={f.resource === r.k ? 'on' : ''} onClick={() => set({ resource: f.resource === r.k ? '' : r.k })} aria-pressed={f.resource === r.k}>
              <span className="si-r-ic"><I size={14} /></span><span className="si-r-t"><b>{r.k}</b><span className="si-r-bar"><i className="ok" style={{ width: `${(r.ok / r.n) * 100}%` }} /><i className="bad" style={{ width: `${(r.bad / r.n) * 100}%` }} /></span></span>
              <em>{nf(r.n)}</em>{r.bad > 0 && <small className="si-r-bad">{r.bad} gagal</small>}</button></li>; })}
              {!d.byRes.length && <li className="muted small">Belum ada job.</li>}</ul>
          </section>
        </div>

        <section className="si-card si-list">
          <div className="si-tools">
            <div className="search-box field kp-search"><Search size={15} /><input value={qIn} onChange={e => setQIn(e.target.value)} placeholder="Cari pasien, No. RM, episode, resource, error, korelasi…" aria-label="Cari job" />{qIn && <button className="icon-btn" onClick={() => setQIn('')} aria-label="Hapus pencarian"><X size={14} /></button>}</div>
            <div className="seg si-seg" role="tablist" aria-label="Status">{[['', 'Semua', total], ...Object.keys(ST).map(k => [k, ST[k][0], c[k] || 0])].map(([k, l, n]) =>
              <button key={k || 'all'} role="tab" aria-selected={f.status === k} className={f.status === k ? 'on' : ''} onClick={() => set({ status: k })}>{l} <small>{nf(n)}</small></button>)}</div>
          </div>
          {(f.status || f.resource || f.q) && <div className="si-filt"><span>{nf(d.total)} job</span>
            {f.status && <button onClick={() => set({ status: '' })}>{f.status === 'action' ? 'Perlu tindakan' : ST[f.status]?.[0]} <X size={12} /></button>}
            {f.resource && <button onClick={() => set({ resource: '' })}>{f.resource} <X size={12} /></button>}
            {f.q && <button onClick={() => setQIn('')}>“{f.q}” <X size={12} /></button>}
            {write && ['failed', 'dead_letter', 'action'].includes(f.status) && (c.failed || c.dead_letter) ? <button className="si-bulk" onClick={requeueAll}><RotateCcw size={13} /> Antre ulang semua gagal</button> : null}</div>}
          <div className="si-rows">
            {d.rows.map((r, i) => { const I = RES_IC[r.resource_type] || Box; const bad = ['failed', 'dead_letter', 'retry'].includes(r.status);
              return <article key={r.integration_id} className={`si-row s-${ST[r.status]?.[1] || ''}`} style={{ '--i': i }}>
                <button type="button" className="si-row-m" onClick={() => setDet(r.integration_id)} aria-label={`Detail job ${r.resource_type} ${r.patient_name || ''}`}>
                  <span className="si-r-ic lg"><I size={16} /></span>
                  <span className="si-row-t"><b>{r.resource_type} <small>{r.operation}</small></b><small className="mono">{r.endpoint_code}</small></span>
                  <span className="si-row-p">{r.patient_name ? <><b>{r.patient_name}</b><small>{rm7(r.mrn)}{r.encounter_number ? ` · ${r.encounter_number}` : ''}</small></> : <small className="muted">{r.local_resource_type}</small>}</span>
                  <span className="si-row-s"><Pill2 s={r.status} /><small>{r.attempt_count ? `${r.attempt_count}× percobaan` : 'belum dicoba'}{r.next_retry_at ? ` · ulang ${fmtTime(r.next_retry_at)}` : ''}</small></span>
                  <span className="si-row-e">{r.last_error_message ? <small className={bad ? 'bad' : ''}>{r.last_error_code && <code>{r.last_error_code}</code>} {r.last_error_message}</small> : r.external_resource_id ? <small className="mono ok">{r.external_resource_id}</small> : null}
                    <small className="muted">{ago(r.created_at)}</small></span>
                  <ChevronRight size={16} className="si-chev" aria-hidden="true" /></button>
                {write && bad && <button className="btn sm si-rq" onClick={() => requeue(r.integration_id)} aria-label="Antre ulang"><RotateCcw size={13} /><span>Antre ulang</span></button>}
              </article>; })}
            {!d.rows.length && <div className="si-empty"><CheckCircle2 size={30} /><b>{f.status || f.resource || f.q ? 'Tidak ada job yang cocok' : 'Belum ada job integrasi'}</b><p>{f.status || f.resource || f.q ? 'Ubah atau hapus filter pencarian.' : 'Job dibuat otomatis saat ada pendaftaran, TTV, diagnosa, order, atau resep.'}</p></div>}
          </div>
          {pages > 1 && <nav className="kp-pager" aria-label="Halaman"><button className="btn sm" disabled={f.page <= 1} onClick={() => set({ page: f.page - 1 })} aria-label="Sebelumnya"><ChevronLeft size={15} /></button>
            <span className="muted small">Halaman {f.page} dari {pages} · {nf(d.total)} job</span>
            <button className="btn sm" disabled={f.page >= pages} onClick={() => set({ page: f.page + 1 })} aria-label="Berikutnya"><ChevronRight size={15} /></button></nav>}
        </section>
      </>}
      {det && <Detail id={det} write={write} onRequeue={requeue} onClose={() => setDet(null)} toast={toast} />}
    </div>
  );
}

function Detail({ id, write, onRequeue, onClose, toast }) {
  const [r, setR] = useState(null);
  const [tab, setTab] = useState('req');
  useEffect(() => { api(`/api/reg/integration?id=${id}`).then(setR).catch(e => { toast('Gagal', e.message, 'danger'); onClose(); }); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const copy = t => { try { navigator.clipboard.writeText(t); toast('Disalin', t.slice(0, 40)); } catch { /* clipboard tidak tersedia */ } };
  const I = RES_IC[r?.resource_type] || Box;
  const bad = r && ['failed', 'dead_letter', 'retry'].includes(r.status);
  const steps = r ? [['Dibuat', r.created_at, true], [r.attempt_count ? `${r.attempt_count}× percobaan kirim` : 'Belum dicoba', r.attempt_count ? r.processed_at : null, r.attempt_count > 0],
    r.next_retry_at && ['Dijadwalkan ulang', r.next_retry_at, false], [ST[r.status]?.[0] || r.status, r.status === 'succeeded' ? r.processed_at : null, r.status === 'succeeded']].filter(Boolean) : [];
  const pl = tab === 'req' ? r?.request_payload_redacted : r?.response_payload_redacted;
  return <Modal wide title={r ? <span className="si-mh"><span className="si-r-ic lg"><I size={16} /></span><span><b>{r.resource_type} · {r.operation}</b><small>{r.endpoint_code}</small></span></span> : 'Detail job'} onClose={onClose}
    footer={r && <>{write && bad && <button className="btn primary" onClick={() => onRequeue(r.integration_id)}><RotateCcw size={15} /> Antre ulang</button>}<button className="btn" onClick={onClose}>Tutup</button></>}>
    {!r ? <div className="si-skl"><i /><i /></div> : <div className="si-det">
      <div className="si-det-h"><Pill2 s={r.status} />{r.response_status && <span className="si-http">HTTP {r.response_status}</span>}</div>
      {r.last_error_message && <p className={`si-err ${bad ? 'bad' : ''}`}>{r.last_error_code && <code>{r.last_error_code}</code>} {r.last_error_message}</p>}
      <ol className="si-tl">{steps.map(([l, t, done], i) => <li key={i} className={done ? 'done' : ''}><i /><b>{l}</b>{t && <small>{fmtTime(t)}</small>}</li>)}</ol>
      <dl className="si-kv">
        <div><dt>Data lokal</dt><dd>{r.patient_name ? <>{r.patient_name} <small>{rm7(r.mrn)}{r.encounter_number ? ` · ${r.encounter_number}` : ''}</small></> : r.local_resource_type}</dd></div>
        <div><dt>ID SATUSEHAT</dt><dd className="mono">{r.external_resource_id || '—'}{r.external_resource_id && <button className="icon-btn" onClick={() => copy(r.external_resource_id)} aria-label="Salin ID"><Copy size={13} /></button>}</dd></div>
        <div><dt>Korelasi</dt><dd className="mono">{r.correlation_id}<button className="icon-btn" onClick={() => copy(r.correlation_id)} aria-label="Salin korelasi"><Copy size={13} /></button></dd></div>
        <div><dt>Diproses</dt><dd>{r.processed_at ? fmtTime(r.processed_at) : '—'}</dd></div>
      </dl>
      <div className="seg si-ptab" role="tablist"><button role="tab" aria-selected={tab === 'req'} className={tab === 'req' ? 'on' : ''} onClick={() => setTab('req')}>Permintaan</button><button role="tab" aria-selected={tab === 'res'} className={tab === 'res' ? 'on' : ''} onClick={() => setTab('res')}>Respons</button></div>
      {pl ? <pre className="si-json">{JSON.stringify(pl, null, 2)}</pre> : <p className="muted small">{tab === 'req' ? 'Payload tidak disimpan.' : 'Belum ada respons dari SATUSEHAT.'}</p>}
      <p className="muted small">Payload ditampilkan dalam bentuk tersamarkan (data identitas dienkripsi/disensor).</p>
    </div>}
  </Modal>;
}
