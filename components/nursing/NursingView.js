'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { BookMarked, ChevronLeft, Database, ChevronRight, FileUp, GitCompareArrows, HeartPulse, Layers, Plus, Search, Stethoscope, Target } from 'lucide-react';
import { api } from '@/lib/client';
import { ReadOnlyBadge } from '../Shell';
import { InfoTip } from '../ui';
import { Code, KIND, StatusBadge, TYPE_LABEL, EXPECT_LABEL, countOf, useNcMeta } from './common';
import TermDetail from './TermDetail';
import TermEditor from './TermEditor';
import { ClassificationTab, StandardsTab } from './SetupTabs';
import ImportDialog from './ImportDialog';
import SimrsImportDialog from './SimrsImportDialog';

const TABS = [['SDKI', 'SDKI', Stethoscope], ['SLKI', 'SLKI', Target], ['SIKI', 'SIKI', HeartPulse], ['class', 'Klasifikasi', Layers], ['std', 'Versi & Sumber', BookMarked]];
const SIZE = 20;

/* Master Keperawatan — Terminology Repository (Blueprint NCM tahap 1) */
export default function NursingView() {
  const router = useRouter();
  const params = useSearchParams();
  const [meta, reloadMeta] = useNcMeta();
  const tab = TABS.some(t => t[0] === params.get('tab')) ? params.get('tab') : 'SDKI';
  const setTab = t => router.replace(`/nursing?tab=${t}`, { scroll: false });
  const [open, setOpen] = useState(params.get('id') ? { kind: tab, id: Number(params.get('id')) } : null);
  const [edit, setEdit] = useState(null);
  const [imp, setImp] = useState(false);
  const [simrs, setSimrs] = useState(false);
  const [tick, setTick] = useState(0);
  const refresh = () => { setTick(t => t + 1); reloadMeta(); };

  if (!meta) return <p className="muted">Memuat…</p>;
  const can = meta.can;
  const isTerm = ['SDKI', 'SLKI', 'SIKI'].includes(tab);
  const activeV = k => meta.versions.find(v => v.terminology === k && v.status === 'active');
  const noVersions = !meta.versions.length;

  return (
    <div className="nc">
      <header className="nc-hero">
        <div className="nc-hero-ico" aria-hidden="true"><HeartPulse size={28} /></div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2>Master Keperawatan</h2>
          <p>Repository terminologi SDKI · SLKI · SIKI</p>
        </div>
        <div className="row nc-hero-act"><ReadOnlyBadge code="master.nursing.terms" />
          {can.author && <button className="btn" onClick={() => setImp(true)} disabled={noVersions}><FileUp size={16} /> Impor</button>}
          {can.author && <button className="btn" onClick={() => setSimrs(true)}><Database size={16} /> Impor paket SIMRS</button>}
          {can.author && isTerm && <button className="btn primary" onClick={() => setEdit({ kind: tab })} disabled={!meta.versions.some(v => v.terminology === tab && v.status !== 'retired')}><Plus size={16} /> Tambah {KIND[tab].label}</button>}
        </div>
      </header>

      <div className="nc-stats">
        {['SDKI', 'SLKI', 'SIKI'].map(k => (
          <button key={k} className={`nc-stat ${KIND[k].cls}${tab === k ? ' on' : ''}`} onClick={() => setTab(k)}>
            <span className="nc-stat-k">{k}</span><b>{countOf(meta, k, 'published')}</b><span className="muted small">terbit</span>
            {can.editor && <span className="nc-stat-sub">{countOf(meta, k, 'draft')} draft · {countOf(meta, k, 'review') + countOf(meta, k, 'approved')} proses</span>}
            <span className="nc-stat-v small">{activeV(k)?.label || 'Belum ada versi aktif'}</span>
          </button>))}
        <a className="nc-stat k-map" href="/nursing/mapping"><span className="nc-stat-k"><GitCompareArrows size={14} /> Mapping</span><b>{countOf(meta, 'MAPPING', 'published')}</b><span className="muted small">terbit</span>
          {can.editor && <span className="nc-stat-sub">{countOf(meta, 'MAPPING', 'draft')} draft · {countOf(meta, 'MAPPING', 'review') + countOf(meta, 'MAPPING', 'approved')} proses</span>}<span className="nc-stat-v small">Clinical Mapping Engine →</span></a>
      </div>

      <nav className="nc-tabs" role="tablist" aria-label="Jenis master">
        {TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={16} aria-hidden="true" /> {l}</button>)}
      </nav>

      {noVersions && isTerm && <Onboarding can={can} onGo={() => setTab('std')} onSimrs={() => setSimrs(true)} />}
      {isTerm && !noVersions && <TermList key={tab} kind={tab} meta={meta} tick={tick} onOpen={id => setOpen({ kind: tab, id })} />}
      {tab === 'class' && <ClassificationTab meta={meta} onChange={refresh} />}
      {tab === 'std' && <StandardsTab meta={meta} onChange={refresh} />}

      {open && <TermDetail kind={open.kind} id={open.id} meta={meta} onClose={() => setOpen(null)}
        onEdit={t => { setOpen(null); setEdit({ kind: open.kind, term: t }); }} onChanged={(id) => { refresh(); if (id) setOpen({ kind: open.kind, id }); }} />}
      {edit && <TermEditor kind={edit.kind} term={edit.term} meta={meta} onClose={() => setEdit(null)} onSaved={id => { setEdit(null); refresh(); setOpen({ kind: edit.kind, id }); }} />}
      {simrs && <SimrsImportDialog onClose={() => setSimrs(false)} onDone={refresh} />}
      {imp && <ImportDialog meta={meta} defaultKind={isTerm ? tab : 'SDKI'} onClose={() => setImp(false)} onDone={refresh} />}
    </div>
  );
}

function Onboarding({ can, onGo, onSimrs }) {
  return (
    <section className="nc-onboard">
      <h3>Mulai menyusun repository <InfoTip>Isi SDKI, SLKI, dan SIKI tidak disertakan aplikasi — impor dari sumber resmi yang sah dan berizin, lalu sahkan melalui Komite Keperawatan.</InfoTip></h3>
      <ol>
        <li><b>Daftarkan sumber referensi</b><span>Judul buku/pedoman, penerbit, edisi, dan catatan izin penggunaan.</span></li>
        <li><b>Tetapkan versi standar</b><span>Edisi SDKI, SLKI, SIKI yang menjadi acuan resmi RS, lalu aktifkan.</span></li>
        <li><b>Tambah atau impor entri</b><span>Entri masuk sebagai Draft → Review klinis → Disetujui → Terbit.</span></li>
        <li><b>Hubungkan di Clinical Mapping</b><span>Relasi diagnosis–luaran–intervensi dengan alasan klinis & referensi.</span></li>
      </ol>
      {can.author ? <div className="row" style={{ gap: 8 }}><button className="btn primary" onClick={onSimrs}><Database size={16} /> Impor paket SIMRS (5 berkas CSV)</button><button className="btn" onClick={onGo}>Buka Versi & Sumber</button></div> : <p className="muted small">Hubungi pengelola terminologi keperawatan untuk menyiapkan repository.</p>}
    </section>
  );
}

function TermList({ kind, meta, tick, onOpen }) {
  const [f, setF] = useState({ q: '', status: '', type: '', category_id: '', subcategory_id: '', expectation: '', version_id: '' });
  const [page, setPage] = useState(1);
  const [d, setD] = useState(null);
  const load = useCallback(() => {
    const p = new URLSearchParams({ kind, page, size: SIZE, ...Object.fromEntries(Object.entries(f).filter(([, v]) => v)) });
    api(`/api/nursing/terms?${p}`).then(setD).catch(() => setD({ rows: [], total: 0 }));
  }, [kind, f, page]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load, tick]);
  useEffect(() => { setPage(1); }, [f]);
  const set = patch => setF(x => ({ ...x, ...patch }));
  const subs = meta.subcategories.filter(s => !f.category_id || String(s.category_id) === f.category_id);
  const pages = d ? Math.max(1, Math.ceil(d.total / SIZE)) : 1;

  return (
    <section className="nc-list-wrap">
      <div className="nc-search"><Search size={20} aria-hidden="true" />
        <input value={f.q} onChange={e => set({ q: e.target.value })} placeholder={`Cari kode, nama, atau sinonim ${kind}…`} aria-label={`Cari ${kind}`} /></div>
      <div className="nc-filters">
        {kind === 'SDKI' && <div className="nc-chipset" role="group" aria-label="Jenis diagnosis">
          {[['', 'Semua jenis'], ...Object.entries(TYPE_LABEL)].map(([k, l]) => <button key={k} className={f.type === k ? 'on' : ''} aria-pressed={f.type === k} onClick={() => set({ type: k })}>{l}</button>)}</div>}
        {kind === 'SLKI' && <div className="nc-chipset" role="group" aria-label="Ekspektasi">
          {[['', 'Semua ekspektasi'], ...Object.entries(EXPECT_LABEL)].map(([k, l]) => <button key={k} className={f.expectation === k ? 'on' : ''} aria-pressed={f.expectation === k} onClick={() => set({ expectation: k })}>{l}</button>)}</div>}
        {kind === 'SDKI' && <select value={f.category_id} onChange={e => set({ category_id: e.target.value, subcategory_id: '' })} aria-label="Kategori"><option value="">Semua kategori</option>{meta.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>}
        {kind === 'SDKI' && <select value={f.subcategory_id} onChange={e => set({ subcategory_id: e.target.value })} aria-label="Subkategori"><option value="">Semua subkategori</option>{subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
        {meta.can.editor && <select value={f.status} onChange={e => set({ status: e.target.value })} aria-label="Status"><option value="">Status terkini</option><option value="draft">Draft</option><option value="review">Review klinis</option><option value="approved">Disetujui</option><option value="published">Terbit</option><option value="deprecated">Tidak berlaku</option></select>}
        <select value={f.version_id} onChange={e => set({ version_id: e.target.value })} aria-label="Versi standar"><option value="">Semua versi</option>{meta.versions.filter(v => v.terminology === kind).map(v => <option key={v.id} value={v.id}>{v.label}{v.status === 'active' ? ' (aktif)' : ''}</option>)}</select>
      </div>

      <div className="nc-count muted small">{d ? `${d.total} ${KIND[kind].long.toLowerCase()}` : 'Memuat…'}</div>
      <ul className="nc-list">
        {d && !d.rows.length && <li className="nc-empty">Tidak ada entri yang cocok.{meta.can.author ? ' Tambah entri baru atau impor dari berkas.' : ''}</li>}
        {d?.rows.map(t => (
          <li key={t.id}>
            <button className={`nc-item ${KIND[kind].cls}`} onClick={() => onOpen(t.id)}>
              <div className="nc-item-main">
                <div className="nc-item-title"><Code kind={kind}>{t.code}</Code><span>{t.name}</span></div>
                <div className="nc-item-meta">
                  {kind === 'SDKI' && <>{TYPE_LABEL[t.diagnosis_type]}{t.category_name && <> · {t.category_name}</>}{t.subcategory_name && <> · {t.subcategory_name}</>}</>}
                  {kind === 'SLKI' && <>Ekspektasi {EXPECT_LABEL[t.expectation]?.toLowerCase()} · {t.n_indicator} indikator</>}
                  {kind === 'SIKI' && <>{t.n_activity} aktivitas</>}
                  <span className="sep">·</span><span className="muted">{t.version_label}{t.revision_no > 1 ? ` · rev. ${t.revision_no}` : ''}</span>
                </div>
                {kind === 'SDKI' && <div className="nc-item-tags">
                  {t.diagnosis_type === 'risiko' ? <span>{t.n_risk} faktor risiko</span> : <><span>{t.n_etiology} penyebab</span><span>{t.n_symptom} gejala & tanda</span></>}
                  <span className="k-slki">{t.n_map_slki} luaran</span><span className="k-siki">{t.n_map_siki} intervensi</span></div>}
                {kind !== 'SDKI' && <div className="nc-item-tags"><span>dipakai {t.n_map} diagnosis</span></div>}
              </div>
              <div className="nc-item-side"><StatusBadge status={t.status} />{t.status !== 'published' && t.has_published_other && <span className="muted small">versi terbit tersedia</span>}</div>
            </button>
          </li>))}
      </ul>
      {d && d.total > SIZE && <nav className="pager" aria-label="Halaman" style={{ justifyContent: 'flex-end', marginTop: 12 }}>
        <button disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft size={18} /></button>
        <span className="muted small" style={{ padding: '0 8px' }}>{page} / {pages}</span>
        <button disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight size={18} /></button></nav>}
    </section>
  );
}
