'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { GitCompareArrows, Info, Plus, Search, Stethoscope } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { ReadOnlyBadge } from '../Shell';
import { Code, EXPECT_LABEL, KIND, PRIORITY, Panel, StatusBadge, Stepper, Timeline, TYPE_LABEL, WorkflowActions, useNcMeta } from './common';

/* Clinical Mapping Engine (Blueprint NCM tahap 2): relasi SDKI–SLKI & SDKI–SIKI dengan alasan klinis, referensi, dan validasi */
export default function MappingView() {
  const router = useRouter();
  const params = useSearchParams();
  const [meta] = useNcMeta();
  const [q, setQ] = useState('');
  const [list, setList] = useState(null);
  const sel = Number(params.get('sdki')) || null;
  const [dx, setDx] = useState(null);
  const [maps, setMaps] = useState(null);
  const [add, setAdd] = useState(null);
  const [open, setOpen] = useState(null);

  useEffect(() => { const t = setTimeout(() => api(`/api/nursing/terms?kind=SDKI&size=100&q=${encodeURIComponent(q)}`).then(d => setList(d.rows)).catch(() => setList([])), 200); return () => clearTimeout(t); }, [q]);
  const load = useCallback(() => {
    if (!sel) { setDx(null); setMaps(null); return; }
    api(`/api/nursing/terms/SDKI/${sel}`).then(setDx).catch(() => setDx(null));
    api(`/api/nursing/mappings?sdki_id=${sel}`).then(setMaps).catch(() => setMaps([]));
  }, [sel]);
  useEffect(() => { load(); }, [load]);
  const pick = id => router.replace(`/nursing/mapping?sdki=${id}`, { scroll: false });

  if (!meta) return <p className="muted">Memuat…</p>;
  const can = meta.can;
  return (
    <div className="nc">
      <header className="nc-hero">
        <div className="nc-hero-ico" aria-hidden="true"><GitCompareArrows size={28} /></div>
        <div style={{ flex: 1 }}><h2>Clinical Mapping Engine</h2><p>Pemetaan tervalidasi antara diagnosis SDKI, luaran SLKI, dan intervensi SIKI.</p></div>
        <ReadOnlyBadge code="master.nursing.mapping" />
      </header>
      <div className="nc-callout"><Info size={16} aria-hidden="true" /> <span>Mapping adalah <b>rekomendasi terstruktur</b>, bukan instruksi wajib. Perawat tetap memilih diagnosis, luaran, dan intervensi berdasarkan pengkajian. Hanya mapping <b>Terbit</b> yang dapat dipakai template asuhan.</span></div>

      <div className="nc-map">
        <aside className="nc-map-left">
          <div className="nc-search sm"><Search size={17} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari diagnosis SDKI…" aria-label="Cari diagnosis" /></div>
          <ul className="nc-dxlist">
            {list && !list.length && <li className="muted small" style={{ padding: 12 }}>Tidak ada diagnosis.{' '}{can.author && <a href="/nursing?tab=SDKI">Tambah di Master Keperawatan</a>}</li>}
            {list?.map(t => (
              <li key={t.id}><button className={sel === Number(t.id) ? 'on' : ''} onClick={() => pick(t.id)}>
                <span><Code kind="SDKI">{t.code}</Code> {t.name}</span>
                <span className="nc-dx-meta"><span className="k-slki">{t.n_map_slki} L</span><span className="k-siki">{t.n_map_siki} I</span><StatusBadge status={t.status} small /></span>
              </button></li>))}
          </ul>
        </aside>

        <section className="nc-map-right">
          {!sel && <div className="nc-empty big"><Stethoscope size={36} aria-hidden="true" /><p>Pilih diagnosis SDKI di sebelah kiri untuk melihat dan menyusun luaran serta intervensi terkait.</p></div>}
          {sel && dx && <>
            <article className="nc-dxcard">
              <div><div className="nc-eyebrow">Diagnosis SDKI terpilih</div>
                <h3><Code kind="SDKI">{dx.code}</Code> {dx.name}</h3>
                <div className="muted small">{TYPE_LABEL[dx.diagnosis_type]}{dx.category_name ? ` · ${dx.category_name}` : ''}{dx.subcategory_name ? ` › ${dx.subcategory_name}` : ''} · {dx.version_label}</div></div>
              <StatusBadge status={dx.status} />
            </article>
            <div className="nc-two cols-map">
              {['SLKI', 'SIKI'].map(k => (
                <article key={k} className={`nc-mapcol ${KIND[k].cls}`}>
                  <header><h4>{k === 'SLKI' ? 'Luaran SLKI terkait' : 'Intervensi SIKI terkait'}</h4>
                    {can.map && <button className="btn sm" onClick={() => setAdd(k)}><Plus size={14} /> Tambah</button>}</header>
                  {maps?.filter(m => m.target_kind === k).length === 0 && <p className="muted small">Belum ada {k === 'SLKI' ? 'luaran' : 'intervensi'} terkait.</p>}
                  <ul>{maps?.filter(m => m.target_kind === k).map(m => (
                    <li key={m.id}><button className={`nc-mapitem${m.status === 'deprecated' ? ' off' : ''}`} onClick={() => setOpen(m.id)}>
                      <div><Code kind={k}>{m.target_code}</Code> <b>{m.slki_name || m.siki_name}</b>
                        <div className="muted small">{PRIORITY[m.priority]}{m.expectation ? ` · ekspektasi ${EXPECT_LABEL[m.expectation].toLowerCase()}` : ''}{!m.target_published && ' · istilah belum terbit'}</div>
                        {m.clinical_rationale && <div className="nc-rationale">{m.clinical_rationale}</div>}</div>
                      <StatusBadge status={m.status} small /></button></li>))}</ul>
                </article>))}
            </div>
          </>}
        </section>
      </div>

      {add && dx && <AddMapping kind={add} dx={dx} meta={meta} existing={(maps || []).filter(m => m.target_kind === add && m.status !== 'deprecated').map(m => m.target_code)}
        onClose={() => setAdd(null)} onSaved={id => { setAdd(null); load(); setOpen(id); }} />}
      {open && <MappingPanel id={open} meta={meta} onClose={() => setOpen(null)} onChanged={id => { load(); if (id) setOpen(id); }} />}
    </div>
  );
}

function AddMapping({ kind, dx, meta, existing, onClose, onSaved }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [pick, setPick] = useState(null);
  const [f, setF] = useState({ priority: 2, clinical_rationale: '', source_id: '', reference_note: '' });
  useEffect(() => { const t = setTimeout(() => api(`/api/nursing/terms?kind=${kind}&size=30&q=${encodeURIComponent(q)}`).then(d => setRes(d.rows)).catch(() => setRes([])), 200); return () => clearTimeout(t); }, [q, kind]);
  async function save() {
    try { const r = await api('/api/nursing/mappings', 'POST', { sdki_id: dx.id, target_kind: kind, target_id: pick.id, ...f }); toast('Mapping draft dibuat'); onSaved(r.id); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={`Tambah ${kind === 'SLKI' ? 'luaran' : 'intervensi'} untuk ${dx.code}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={!pick} onClick={save}>Simpan sebagai Draft</button></>}>
      {!pick ? <>
        <div className="nc-search sm"><Search size={17} aria-hidden="true" /><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari ${kind}…`} aria-label={`Cari ${kind}`} /></div>
        <ul className="nc-pick">{res.map(t => {
          const used = existing.includes(t.code);
          return <li key={t.id}><button disabled={used} onClick={() => setPick(t)}><Code kind={kind}>{t.code}</Code> {t.name} <StatusBadge status={t.status} small />{used && <span className="muted small"> · sudah terkait</span>}</button></li>;
        })}{!res.length && <li className="muted small">Tidak ditemukan.</li>}</ul>
      </> : <>
        <div className="nc-picked"><Code kind={kind}>{pick.code}</Code> <b>{pick.name}</b> <button className="btn sm" onClick={() => setPick(null)}>Ganti</button></div>
        <MappingFields f={f} setF={setF} meta={meta} />
      </>}
    </Modal>
  );
}

function MappingFields({ f, setF, meta, disabled }) {
  return (
    <div className="rg-form">
      <div className="rg-field wide"><label>Prioritas</label><div className="rg-seg">{Object.entries(PRIORITY).map(([k, l]) => (
        <button key={k} type="button" disabled={disabled} className={Number(f.priority) === Number(k) ? 'on' : ''} aria-pressed={Number(f.priority) === Number(k)} onClick={() => setF({ ...f, priority: Number(k) })}>{l}</button>))}</div></div>
      <div className="rg-field wide"><label htmlFor="mp-r">Alasan klinis (dasar hubungan) <i className="req">*</i></label>
        <textarea id="mp-r" rows={3} disabled={disabled} value={f.clinical_rationale} onChange={e => setF({ ...f, clinical_rationale: e.target.value })} placeholder="Mengapa luaran/intervensi ini relevan untuk diagnosis tersebut" /></div>
      <div className="rg-field"><label htmlFor="mp-s">Sumber referensi</label>
        <select id="mp-s" disabled={disabled} value={f.source_id || ''} onChange={e => setF({ ...f, source_id: e.target.value })}><option value="">— Pilih —</option>{meta.sources.filter(s => s.is_active).map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></div>
      <div className="rg-field"><label htmlFor="mp-n">Rujukan (halaman/bab)</label><input id="mp-n" disabled={disabled} value={f.reference_note || ''} onChange={e => setF({ ...f, reference_note: e.target.value })} /></div>
    </div>
  );
}

/* Detail & validasi klinis satu mapping */
function MappingPanel({ id, meta, onClose, onChanged }) {
  const toast = useToast();
  const [m, setM] = useState(null);
  const [f, setF] = useState(null);
  const load = useCallback(() => api(`/api/nursing/mappings/${id}`).then(x => { setM(x); setF({ priority: x.priority, clinical_rationale: x.clinical_rationale, source_id: x.source_id || '', reference_note: x.reference_note }); }), [id]);
  useEffect(() => { load(); }, [load]);
  async function saveDraft() {
    try { await api(`/api/nursing/mappings/${id}`, 'PUT', f); toast('Draft tersimpan'); load(); onChanged(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  if (!m || !f) return <Panel title="Memuat…" onClose={onClose}><p className="muted">Memuat…</p></Panel>;
  const editable = m.status === 'draft' && meta.can.map;
  return (
    <Panel wide onClose={onClose} title={<span className="nc-detail-title"><Code kind="SDKI">{m.sdki_code}</Code> → <Code kind={m.target_kind}>{m.target_code}</Code></span>}
      sub={<><StatusBadge status={m.status} /> <span>revisi {m.revision_no}</span></>}
      footer={<>{editable && <button className="btn" onClick={saveDraft}>Simpan draft</button>}
        <WorkflowActions item={m} endpoint={`/api/nursing/mappings/${m.id}`} can={meta.can} userId={meta.user_id} authorCan={meta.can.map}
          onDone={(a, r) => { if (a === 'delete') { onChanged(); onClose(); } else if (a === 'revise') onChanged(r.id); else { load(); onChanged(); } }} /></>}>
      <Stepper status={m.status} />
      {m.status === 'draft' && m.review_note && <div className="nc-callout warn"><b>Catatan reviewer:</b> {m.review_note}</div>}
      <div className="nc-two">
        <div className="nc-mini k-sdki"><div className="nc-eyebrow">Diagnosis</div><b>{m.sdki?.name}</b><div className="muted small">{m.sdki_version_label}</div><StatusBadge status={m.sdki?.status} small /></div>
        <div className={`nc-mini ${KIND[m.target_kind].cls}`}><div className="nc-eyebrow">{m.target_kind === 'SLKI' ? 'Luaran' : 'Intervensi'}</div><b>{m.target?.name}</b><div className="muted small">{m.target_version_label}</div><StatusBadge status={m.target?.status} small /></div>
      </div>
      <section className="nc-sec"><h4>Validasi klinis</h4><MappingFields f={f} setF={setF} meta={meta} disabled={!editable} />
        {!editable && m.status === 'draft' && <p className="muted small">Hanya penyusun mapping yang dapat mengubah draft.</p>}</section>
      {m.previous && <section className="nc-diff"><h4>Perubahan dari revisi {m.previous.revision_no}</h4>
        {[['priority', 'Prioritas', v => PRIORITY[v]], ['clinical_rationale', 'Alasan klinis', v => v], ['reference_note', 'Rujukan', v => v]].filter(([k]) => String(m.previous[k] ?? '') !== String(m[k] ?? '')).map(([k, l, fm]) => (
          <div key={k} className="nc-diff-row"><b>{l}</b><del>{fm(m.previous[k]) || '—'}</del><ins>{fm(m[k]) || '—'}</ins></div>))}</section>}
      <section className="nc-sec"><h4>Tata kelola</h4>
        <dl className="nc-facts small"><dt>Penyusun</dt><dd>{m.created_by_nama || '—'}</dd><dt>Reviewer</dt><dd>{m.reviewed_by_nama || '—'}</dd><dt>Approver</dt><dd>{m.approved_by_nama || '—'}</dd>
          <dt>Penerbit</dt><dd>{m.published_by_nama || '—'}</dd><dt>Berlaku</dt><dd>{m.effective_date ? fmtDate(m.effective_date) : '—'}</dd></dl>
        <Timeline events={m.events} /></section>
    </Panel>
  );
}
export { MappingPanel };
