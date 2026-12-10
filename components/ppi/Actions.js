'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, RefreshCw } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { PpiHero, Pill, ACT, fmtD } from './common';

const NEXT = { OPEN: ['IN_PROGRESS', 'DONE', 'CANCELLED'], IN_PROGRESS: ['DONE', 'CANCELLED'], DONE: ['VERIFIED', 'IN_PROGRESS'] };
/* Investigasi & rencana tindak lanjut (CAPA) — dari kasus terkonfirmasi, temuan audit, atau temuan unit (FR-010) */
export default function Actions() {
  const toast = useToast();
  const W = useCan('svc.ppi.action').write;
  const [st, setSt] = useState('OPEN');
  const [rows, setRows] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api(`/api/ppi/actions?status=${st}`, 'GET', undefined, { background: true }).then(x => setRows(x.rows)).catch(e => toast('Gagal memuat', e.message, 'danger')), [st, toast]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="ppi-page">
      <PpiHero title="Investigasi & Tindak Lanjut" active="svc.ppi.action" sub={rows ? `${rows.length} rencana tindak lanjut` : 'Memuat…'}
        right={<>{W && <button className="btn ppi-ghost" onClick={() => setEdit({})}><Plus size={15} /> <span className="hide-sm">Tindak lanjut</span></button>}<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button></>}>
        <div className="ppi-filters"><div className="seg ppi-seg">{[['OPEN', 'Terbuka'], ['DONE', 'Selesai'], ['VERIFIED', 'Terverifikasi'], ['', 'Semua']].map(([k, l]) => <button key={k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div></div>
      </PpiHero>
      <div className="card ppi-list">
        {rows && !rows.length && <p className="ppi-empty">Belum ada tindak lanjut.</p>}
        {(rows || []).map(a => (
          <button key={a.id} type="button" className="ppi-row" onClick={() => setEdit(a)}>
            <span className="ppi-no">{a.number}</span>
            <span className="ppi-row-m"><b>{a.title}</b><small>{[a.short, a.unit_label, a.pic && `PIC ${a.pic}`].filter(Boolean).join(' · ') || '—'}</small></span>
            <span className="ppi-row-s"><small>Tenggat {fmtD(a.due_date)}</small>{a.overdue && <Pill tone="danger">Terlambat</Pill>}<Pill tone={ACT[a.status][1]}>{ACT[a.status][0]}</Pill>{a.effective && <Pill tone={a.effective === 'YA' ? 'ok' : 'warn'}>Efektif: {a.effective.toLowerCase()}</Pill>}</span>
          </button>))}
      </div>
      {edit && <ActionModal a={edit} W={W} toast={toast} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </div>
  );
}
function ActionModal({ a, W, toast, onClose, onDone }) {
  const canVerify = useCan('svc.ppi.validation.decide').write;
  const [f, setF] = useState({ title: a.title || '', unit_label: a.unit_label || '', analysis: a.analysis || '', recommendation: a.recommendation || '', pic: a.pic || '', due_date: a.due_date || '', result: a.result || '', status: a.status || 'OPEN', effective: a.effective || '' });
  const [busy, setBusy] = useState(false);
  const ro = !W || ['VERIFIED', 'CANCELLED'].includes(a.status);
  async function save() {
    setBusy(true);
    try { await api('/api/ppi/actions', 'POST', { ...f, id: a.id }); toast('Tersimpan', '', 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const set = k => e => setF({ ...f, [k]: e.target.value });
  return (
    <Modal wide title={a.id ? `${a.number} · ${a.title}` : 'Tindak lanjut baru'} onClose={onClose} footer={ro ? undefined : <><button className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      <div className="ppi-editor ppi-grid2">
        {a.rule_code && <p className="ppi-hint">Terkait kandidat {a.rule_code}{a.full_name ? ` · ${a.full_name}` : ''}{a.classification ? ` · ${a.classification}` : ''}</p>}
        <label>Judul / temuan<input className="field" value={f.title} disabled={ro} onChange={set('title')} /></label>
        <label>Unit / ruangan<input className="field" value={f.unit_label} disabled={ro} onChange={set('unit_label')} /></label>
        <label className="full">Analisis (akar masalah)<textarea className="field" rows={3} value={f.analysis} disabled={ro} onChange={set('analysis')} /></label>
        <label className="full">Rekomendasi / rencana tindak lanjut<textarea className="field" rows={3} value={f.recommendation} disabled={ro} onChange={set('recommendation')} /></label>
        <label>Penanggung jawab (PIC)<input className="field" value={f.pic} disabled={ro} onChange={set('pic')} /></label>
        <label>Tenggat<input type="date" className="field" value={f.due_date} disabled={ro} onChange={set('due_date')} /></label>
        {a.id && <>
          <label className="full">Hasil pelaksanaan<textarea className="field" rows={2} value={f.result} disabled={ro} onChange={set('result')} /></label>
          {!ro && <div className="full"><span className="ppi-lbl">Status</span><div className="ppi-opts wrap">{[a.status, ...(NEXT[a.status] || [])].filter(s => s !== 'VERIFIED' || canVerify).map(s => <button key={s} type="button" className={f.status === s ? 'on' : ''} onClick={() => setF({ ...f, status: s })}>{ACT[s][0]}</button>)}</div></div>}
          {f.status === 'VERIFIED' && <div className="full"><span className="ppi-lbl">Evaluasi efektivitas</span><div className="ppi-opts">{['YA', 'SEBAGIAN', 'TIDAK'].map(x => <button key={x} type="button" disabled={ro} className={f.effective === x ? 'on' : ''} onClick={() => setF({ ...f, effective: x })}>{x[0] + x.slice(1).toLowerCase()}</button>)}</div></div>}
          {a.verified_name && <p className="ppi-hint full">Diverifikasi {a.verified_name}</p>}
        </>}
      </div>
    </Modal>
  );
}
