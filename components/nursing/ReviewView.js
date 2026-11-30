'use client';
import { useCallback, useEffect, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { ReadOnlyBadge } from '../Shell';
import { Code, KIND, StatusBadge, useNcMeta } from './common';
import TermDetail from './TermDetail';
import { MappingPanel } from './MappingView';

const ENT = { SDKI: 'Diagnosis', SLKI: 'Luaran', SIKI: 'Intervensi', MAPPING: 'Mapping' };

/* Antrean review klinis & persetujuan: reviewer → approver (Komite) → penerbit */
export default function ReviewView() {
  const [meta, reloadMeta] = useNcMeta();
  const [rows, setRows] = useState(null);
  const [filter, setFilter] = useState('');
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api('/api/nursing/review').then(setRows).catch(() => setRows([])), []);
  useEffect(() => { load(); }, [load]);
  if (!meta) return <p className="muted">Memuat…</p>;
  const shown = (rows || []).filter(r => !filter || r.entity === filter);
  const group = (st, title, hint) => {
    const list = shown.filter(r => r.status === st);
    return (
      <section className="nc-queue">
        <header><h3>{title} <span className="muted small">({list.length})</span></h3><span className="muted small">{hint}</span></header>
        {!list.length ? <p className="muted small">Tidak ada.</p> : <ul>{list.map(r => {
          const mine = [r.created_by, r.updated_by].map(Number).includes(Number(meta.user_id));
          return (
            <li key={r.entity + r.id}><button onClick={() => setOpen(r)}>
              <span className={`nc-kind ${KIND[r.entity]?.cls || 'k-map'}`}>{ENT[r.entity]}</span>
              <span className="nc-q-main"><span><Code kind={r.entity === 'MAPPING' ? 'SDKI' : r.entity}>{r.code}</Code> {r.title}</span>
                {r.target && <span className="muted small">→ {r.target}</span>}
                <span className="muted small">{r.version_label ? `${r.version_label} · ` : ''}rev. {r.revision_no}{r.supersedes_id ? ' (perubahan)' : ' (baru)'} · {r.author_nama || '—'} · {fmtTime(r.updated_at)}</span></span>
              <span className="nc-q-side"><StatusBadge status={r.status} small />{r.reviewer_nama && <span className="muted small">direviu {r.reviewer_nama}</span>}{mine && <span className="muted small">karya Anda</span>}</span>
            </button></li>);
        })}</ul>}
      </section>);
  };
  return (
    <div className="nc">
      <header className="nc-hero">
        <div className="nc-hero-ico" aria-hidden="true"><ListChecks size={28} /></div>
        <div style={{ flex: 1 }}><h2>Review & Persetujuan</h2><p>Reviewer klinis menilai akurasi dan relevansi; Komite Keperawatan menyetujui; penerbit mempublikasikan. Satu akun tidak menyetujui konten yang disusunnya sendiri.</p></div>
        <ReadOnlyBadge code="master.nursing.review" />
      </header>
      <div className="nc-chipset" role="group" aria-label="Jenis" style={{ marginBottom: 14 }}>
        {[['', 'Semua'], ...Object.entries(ENT)].map(([k, l]) => <button key={k} className={filter === k ? 'on' : ''} aria-pressed={filter === k} onClick={() => setFilter(k)}>{l} {rows && <span className="muted">({(rows || []).filter(r => !k || r.entity === k).length})</span>}</button>)}
      </div>
      {!rows ? <p className="muted">Memuat…</p> : <div className="nc-two">
        {group('review', 'Menunggu review & persetujuan', meta.can.approve ? 'Anda dapat menyetujui' : meta.can.review ? 'Anda dapat memberi catatan / mengembalikan' : '')}
        {group('approved', 'Disetujui — menunggu terbit', meta.can.publish ? 'Anda dapat menerbitkan' : '')}
      </div>}
      {open && open.entity !== 'MAPPING' && <TermDetail kind={open.entity} id={open.id} meta={meta} onClose={() => setOpen(null)} onEdit={() => {}} onChanged={() => { load(); reloadMeta(); }} />}
      {open && open.entity === 'MAPPING' && <MappingPanel id={open.id} meta={meta} onClose={() => setOpen(null)} onChanged={() => { load(); reloadMeta(); }} />}
    </div>
  );
}
