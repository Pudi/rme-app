'use client';
import { useCallback, useEffect, useState } from 'react';
import { Archive, BadgeCheck, CheckCircle2, CircleDashed, Clock3, FilePen, Send, Stamp, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';

export const KIND = {
  SDKI: { label: 'Diagnosis', long: 'Diagnosis Keperawatan', cls: 'k-sdki' },
  SLKI: { label: 'Luaran', long: 'Luaran Keperawatan', cls: 'k-slki' },
  SIKI: { label: 'Intervensi', long: 'Intervensi Keperawatan', cls: 'k-siki' },
};
export const TYPE_LABEL = { aktual: 'Aktual', risiko: 'Risiko', promosi: 'Promosi Kesehatan' };
export const EXPECT_LABEL = { meningkat: 'Meningkat', menurun: 'Menurun', membaik: 'Membaik' };
export const ACT_LABEL = { observasi: 'Observasi', terapeutik: 'Terapeutik', edukasi: 'Edukasi', kolaborasi: 'Kolaborasi' };
export const PRIORITY = { 1: 'Utama', 2: 'Pendukung', 3: 'Opsional' };
const ST = {
  draft: [FilePen, 'Draft', 'st-draft'], review: [Clock3, 'Review klinis', 'st-review'], approved: [BadgeCheck, 'Disetujui', 'st-approved'],
  published: [CheckCircle2, 'Terbit', 'st-published'], deprecated: [Archive, 'Tidak berlaku', 'st-deprecated'],
};
export const ACTION_LABEL = { CREATE: 'Dibuat', UPDATE: 'Diubah', SUBMIT: 'Diajukan review', ENDORSE: 'Direviu', RETURN: 'Dikembalikan', APPROVE: 'Disetujui',
  PUBLISH: 'Diterbitkan', DEPRECATE: 'Dinonaktifkan', SUPERSEDE: 'Digantikan revisi', REVISE: 'Revisi dibuat', DELETE: 'Draft dihapus', IMPORT: 'Impor', STATUS: 'Status versi' };

export function StatusBadge({ status, small }) {
  const [I, l, c] = ST[status] || [CircleDashed, status, ''];
  return <span className={`nc-status ${c}${small ? ' sm' : ''}`}><I size={small ? 12 : 14} aria-hidden="true" />{l}</span>;
}
export const KindPill = ({ kind, children }) => <span className={`nc-kind ${KIND[kind]?.cls || ''}`}>{children || kind}</span>;
export const Code = ({ kind, children }) => <code className={`nc-code ${KIND[kind]?.cls || ''}`}>{children}</code>;

export function useNcMeta() {
  const [m, setM] = useState(null);
  const load = useCallback(() => api('/api/nursing/meta').then(setM).catch(() => setM({ versions: [], sources: [], categories: [], subcategories: [], counts: [], can: {} })), []);
  useEffect(() => { load(); }, [load]);
  return [m, load];
}
export const countOf = (meta, kind, status) => (meta?.counts || []).filter(c => c.kind === kind && (!status || c.status === status)).reduce((a, c) => a + c.n, 0);

/* Panel samping lebar untuk detail/editor */
export function Panel({ title, sub, onClose, children, footer, wide }) {
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);
  return (
    <div className="side-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <aside className={`side-panel nc-panel${wide ? ' wide' : ''}`} role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Detail'}>
        <header><div style={{ minWidth: 0 }}><h3>{title}</h3>{sub && <div className="nc-panel-sub">{sub}</div>}</div>
          <button className="icon-btn inv" onClick={onClose} aria-label="Tutup"><X size={22} /></button></header>
        <div className="side-body">{children}</div>
        {footer && <footer className="side-foot">{footer}</footer>}
      </aside>
    </div>
  );
}

/* Alur status — langkah tata kelola yang sudah dilalui */
export function Stepper({ status }) {
  const steps = ['draft', 'review', 'approved', 'published'];
  const idx = status === 'deprecated' ? 4 : steps.indexOf(status);
  return (
    <ol className="nc-stepper" aria-label="Alur tata kelola">
      {steps.map((s, i) => <li key={s} className={i < idx ? 'done' : i === idx ? 'on' : ''} aria-current={i === idx ? 'step' : undefined}><span>{i < idx ? '✓' : i + 1}</span>{ST[s][1]}</li>)}
      {status === 'deprecated' && <li className="on dep"><span>×</span>Tidak berlaku</li>}
    </ol>
  );
}

export function Timeline({ events }) {
  if (!events?.length) return <p className="muted small">Belum ada riwayat.</p>;
  return (
    <ol className="nc-timeline">
      {events.map(e => (
        <li key={e.id}><span className="dot" aria-hidden="true" />
          <div><b>{ACTION_LABEL[e.action] || e.action}</b>{e.to_status && e.from_status !== e.to_status && <> → <StatusBadge status={e.to_status} small /></>}
            <div className="muted small">{e.actor_nama || 'sistem'} · {fmtTime(e.created_at)}{e.detail?.revision ? ` · revisi ${e.detail.revision}` : ''}</div>
            {e.reason && <div className="nc-note">{e.reason}</div>}</div>
        </li>))}
    </ol>
  );
}

/* Tombol aksi tata kelola sesuai status & hak. endpoint: '/api/nursing/terms/SDKI/12' atau '/api/nursing/mappings/5' */
export function WorkflowActions({ item, endpoint, can, userId, onDone, onEdit, authorCan }) {
  const toast = useToast();
  const [ask, setAsk] = useState(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const mine = [item.created_by, item.updated_by].map(Number).includes(Number(userId));
  const run = async (action, n) => {
    setBusy(true);
    try {
      const r = await api(`${endpoint}/action`, 'POST', { action, note: n });
      toast({ submit: 'Diajukan untuk review klinis', endorse: 'Catatan review tersimpan', return: 'Dikembalikan ke penyusun', approve: 'Disetujui', publish: 'Diterbitkan', deprecate: 'Dinonaktifkan', revise: 'Revisi draft dibuat', delete: 'Draft dihapus' }[action]);
      setAsk(null); setNote(''); onDone(action, r);
    } catch (e) { toast('Tidak dapat diproses', e.message, 'danger'); }
    setBusy(false);
  };
  const NEED_NOTE = { return: 'Catatan revisi untuk penyusun', deprecate: 'Alasan menonaktifkan', endorse: 'Catatan review (opsional)' };
  const s = item.status;
  const btns = [];
  if (s === 'draft' && authorCan) {
    if (onEdit) btns.push(<button key="e" className="btn" onClick={onEdit}><FilePen size={16} /> Ubah</button>);
    if (item.revision_no === 1 && !item.published_at) btns.push(<button key="d" className="btn danger" onClick={() => confirm('Hapus draft ini?') && run('delete')}>Hapus draft</button>);
    btns.push(<button key="s" className="btn primary" disabled={busy} onClick={() => run('submit')}><Send size={16} /> Ajukan review</button>);
  }
  if (s === 'review' && can.review) {
    btns.push(<button key="r" className="btn" onClick={() => setAsk('return')}>Kembalikan</button>);
    if (!mine) btns.push(<button key="n" className="btn" onClick={() => setAsk('endorse')}>Catatan review</button>);
  }
  if (s === 'review' && can.approve) btns.push(<button key="a" className="btn primary" disabled={busy || mine} title={mine ? 'Tidak dapat menyetujui konten yang Anda susun sendiri' : ''} onClick={() => run('approve')}><BadgeCheck size={16} /> Setujui</button>);
  if (s === 'approved' && can.review) btns.push(<button key="r2" className="btn" onClick={() => setAsk('return')}>Kembalikan</button>);
  if (s === 'approved' && can.publish) btns.push(<button key="p" className="btn primary" disabled={busy} onClick={() => confirm('Terbitkan? Entri terbit dapat dipakai seluruh unit dan tidak dapat diubah langsung.') && run('publish')}><Stamp size={16} /> Terbitkan</button>);
  if (s === 'published' && authorCan) btns.push(<button key="v" className="btn" disabled={busy} onClick={() => run('revise')}><FilePen size={16} /> Buat revisi</button>);
  if (s === 'published' && can.publish) btns.push(<button key="x" className="btn danger" onClick={() => setAsk('deprecate')}><Archive size={16} /> Nonaktifkan</button>);
  return (
    <>
      {btns.length ? btns : <span className="muted small">Tidak ada aksi untuk Anda pada status ini.</span>}
      {ask && <Modal title={{ return: 'Kembalikan ke penyusun', deprecate: 'Nonaktifkan entri', endorse: 'Catatan review' }[ask]} onClose={() => setAsk(null)}
        footer={<><button className="btn" onClick={() => setAsk(null)}>Batal</button><button className={`btn ${ask === 'deprecate' ? 'danger' : 'primary'}`} disabled={busy || (ask !== 'endorse' && note.trim().length < 5)} onClick={() => run(ask, note)}>Simpan</button></>}>
        <label htmlFor="wf-note">{NEED_NOTE[ask]}</label>
        <textarea id="wf-note" rows={4} value={note} onChange={e => setNote(e.target.value)} autoFocus />
        {ask === 'deprecate' && <p className="muted small">Entri tidak dipakai untuk pemakaian baru, tetapi histori dan dokumentasi pasien yang sudah merujuknya tetap utuh.</p>}
      </Modal>}
    </>
  );
}

/* Ringkasan perubahan revisi terhadap versi yang digantikan (blueprint 9.5: tampilkan diff sebelum publish) */
export function RevisionDiff({ cur, prev, fields }) {
  if (!prev) return null;
  const val = v => (Array.isArray(v) ? v.map(x => (typeof x === 'string' ? x : x.description || x.name)).join(' · ') : v ?? '');
  const changed = fields.filter(([k]) => JSON.stringify(val(cur[k])) !== JSON.stringify(val(prev[k])));
  return (
    <section className="nc-diff">
      <h4>Perubahan dari revisi {prev.revision_no}</h4>
      {!changed.length ? <p className="muted small">Tidak ada perbedaan isi.</p> : changed.map(([k, l]) => (
        <div key={k} className="nc-diff-row"><b>{l}</b><del>{val(prev[k]) || '—'}</del><ins>{val(cur[k]) || '—'}</ins></div>))}
    </section>
  );
}
