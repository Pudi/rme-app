'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlertTriangle, ClipboardList, Info, Layers, Plus, Search, Target } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { useToast } from '../ui';
import { ReadOnlyBadge } from '../Shell';
import { ACT_LABEL, Code, EXPECT_LABEL, PRIORITY, Panel, StatusBadge, Stepper, Timeline, WorkflowActions, useNcMeta } from './common';

export const CONTEXT = { umum: 'Umum', igd: 'IGD', rawat_inap: 'Rawat Inap', icu: 'ICU / HCU', maternitas: 'Maternitas', perinatologi: 'Perinatologi / NICU',
  anak: 'Anak', bedah: 'Bedah / Perioperatif', rawat_jalan: 'Rawat Jalan', jiwa: 'Jiwa' };
const ACT_ORDER = ['observasi', 'terapeutik', 'edukasi', 'kolaborasi'];

/* CTS Builder (Blueprint NCM Lapisan 3): template asuhan = diagnosis + luaran (indikator) + intervensi (aktivitas) bawaan per konteks unit.
   Hanya mapping terbit yang dapat dipakai; template adalah titik awal yang tetap disesuaikan perawat untuk tiap pasien. */
export default function CtsBuilderView() {
  const router = useRouter();
  const params = useSearchParams();
  const [meta] = useNcMeta();
  const [q, setQ] = useState('');
  const [ctx, setCtx] = useState('');
  const [list, setList] = useState(null);
  const [cur, setCur] = useState(null);
  const [edit, setEdit] = useState(null);
  const sel = Number(params.get('id')) || null;
  const loadList = useCallback(() => api(`/api/nursing/templates?q=${encodeURIComponent(q)}&context=${ctx}`).then(d => setList(d.items)).catch(() => setList([])), [q, ctx]);
  useEffect(() => { const t = setTimeout(loadList, 200); return () => clearTimeout(t); }, [loadList]);
  const loadCur = useCallback(() => { if (!sel) { setCur(null); return; } api(`/api/nursing/templates/${sel}`).then(setCur).catch(() => setCur(null)); }, [sel]);
  useEffect(() => { loadCur(); }, [loadCur]);
  const pick = id => router.replace(`/nursing/cts?id=${id}`, { scroll: false });
  if (!meta) return <p className="muted">Memuat…</p>;
  const can = meta.can;
  return (
    <div className="nc">
      <header className="nc-hero">
        <div className="nc-hero-ico" aria-hidden="true"><Layers size={28} /></div>
        <div style={{ flex: 1 }}><h2>CTS Builder — Template Asuhan</h2><p>Susun template asuhan keperawatan per diagnosis dan konteks unit dari mapping yang sudah terbit.</p></div>
        <ReadOnlyBadge code="master.nursing.cts" />
        {can.cts && <button className="btn primary" onClick={() => setEdit({})}><Plus size={16} /> Template baru</button>}
      </header>
      <div className="nc-callout"><Info size={16} aria-hidden="true" /> <span>Template adalah <b>titik awal</b>, bukan instruksi wajib: perawat tetap memilih dan menyesuaikan luaran, indikator, intervensi, dan aktivitas sesuai kondisi pasien. Hanya template <b>Terbit</b> yang dapat dipakai di pelayanan.</span></div>

      <div className="nc-map">
        <aside className="nc-map-left">
          <div className="nc-search sm"><Search size={17} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari template / diagnosis…" aria-label="Cari template" /></div>
          <select value={ctx} onChange={e => setCtx(e.target.value)} aria-label="Konteks unit" style={{ margin: '8px 0' }}><option value="">Semua konteks</option>{Object.entries(CONTEXT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <div className="muted small" style={{ padding: '0 4px 6px' }}>{list ? `${list.length} template` : 'Memuat…'}</div>
          <ul className="nc-dxlist">
            {list && !list.length && <li className="muted small" style={{ padding: 12 }}>Belum ada template.</li>}
            {list?.map(t => (
              <li key={t.id}><button className={sel === Number(t.id) ? 'on' : ''} onClick={() => pick(t.id)}>
                <span><Code kind="SDKI">{t.sdki_code}</Code> {t.sdki_name || t.name}</span>
                <span className="nc-dx-meta"><span className="cts-ctx">{CONTEXT[t.context]}</span><span className="k-slki">{t.slki_n} L</span><span className="k-siki">{t.siki_n} I</span><StatusBadge status={t.status} small /></span>
              </button></li>))}
          </ul>
        </aside>
        <section className="nc-map-right">
          {!sel && <div className="nc-empty big"><ClipboardList size={36} aria-hidden="true" /><p>Pilih template dari daftar, atau buat template baru dari diagnosis yang sudah memiliki mapping terbit.</p></div>}
          {sel && cur && <TemplateDetail t={cur} can={can} userId={meta.user_id} onEdit={() => setEdit(cur)} onDone={(a, r) => { if (r?.id && a === 'revise') pick(r.id); else if (a === 'delete') router.replace('/nursing/cts'); loadCur(); loadList(); }} />}
        </section>
      </div>
      {edit && <TemplateEditor t={edit} onClose={() => setEdit(null)} onSaved={id => { setEdit(null); loadList(); if (id) pick(id); else loadCur(); }} />}
    </div>
  );
}

function TemplateDetail({ t, can, userId, onEdit, onDone }) {
  const slki = t.items.filter(i => i.item_kind === 'SLKI'); const siki = t.items.filter(i => i.item_kind === 'SIKI');
  const stale = t.items.some(i => i.stale) || !t.sdki_published;
  return (
    <>
      <article className="nc-dxcard">
        <div style={{ flex: 1 }}>
          <div className="nc-eyebrow">Template asuhan · {CONTEXT[t.context]} · revisi {t.revision_no}</div>
          <h3 style={{ margin: '2px 0' }}>{t.name}</h3>
          <div className="row" style={{ gap: 6 }}><Code kind="SDKI">{t.sdki_code}</Code><span>{t.sdki_name}</span><code className="muted small">{t.code}</code></div>
          {t.description && <p className="muted small" style={{ marginBottom: 0 }}>{t.description}</p>}
        </div>
        <StatusBadge status={t.status} />
      </article>
      <Stepper status={t.status} />
      {t.review_note && <div className="nc-callout warn"><span><b>Catatan review:</b> {t.review_note}</span></div>}
      {stale && <div className="nc-callout warn"><AlertTriangle size={16} aria-hidden="true" /><span>Master berubah sejak template disusun (luaran/intervensi tidak lagi terbit atau indikator/aktivitas berubah). Buat revisi dan tinjau ulang.</span></div>}
      <div className="row" style={{ margin: '10px 0' }}>
        <WorkflowActions item={t} endpoint={`/api/nursing/templates/${t.id}`} can={can} userId={userId} authorCan={can.cts} onEdit={t.status === 'draft' ? onEdit : null} onDone={onDone} />
      </div>
      <h4 className="cts-sec"><Target size={16} /> Luaran (SLKI) · {slki.length}</h4>
      <div className="cts-items">{slki.map(i => (
        <details key={i.id} open={i.is_default} className={`cts-item k-slki${i.stale ? ' stale' : ''}`}>
          <summary><Code kind="SLKI">{i.target_code}</Code><b>{i.name || '(tidak lagi terbit)'}</b>{i.expectation && <span className="muted small">Ekspektasi: {EXPECT_LABEL[i.expectation]} · {i.indicators.length} indikator</span>}<span className={`cts-def${i.is_default ? ' on' : ''}`}>{i.is_default ? 'Terpilih bawaan' : 'Opsional'}</span></summary>
          <ul className="cts-list">{i.indicators.map(n => <li key={n}>{n}</li>)}</ul>
        </details>))}</div>
      <h4 className="cts-sec"><ClipboardList size={16} /> Intervensi (SIKI) · {siki.length}</h4>
      <div className="cts-items">{siki.map(i => (
        <details key={i.id} open={i.is_default} className={`cts-item k-siki${i.stale ? ' stale' : ''}`}>
          <summary><Code kind="SIKI">{i.target_code}</Code><b>{i.name || '(tidak lagi terbit)'}</b><span className="muted small">{i.activities.length} aktivitas</span><span className={`cts-def${i.is_default ? ' on' : ''}`}>{i.is_default ? 'Terpilih bawaan' : 'Opsional'}</span></summary>
          {ACT_ORDER.map(type => { const a = i.activities.filter(x => x.activity_type === type); return a.length ? <div key={type} className="cts-acts"><span className={`cts-at at-${type}`}>{ACT_LABEL[type]}</span><ul className="cts-list">{a.map(x => <li key={x.description}>{x.description}</li>)}</ul></div> : null; })}
        </details>))}</div>
      <p className="muted small">{t.source_title ? `Sumber: ${t.source_title} · ` : ''}{t.published_at ? `Terbit ${fmtDate(t.published_at)}` : `Diperbarui ${fmtDate(t.updated_at)}`}{t.updated_by_nama ? ` · ${t.updated_by_nama}` : ''}</p>
      <h4 className="cts-sec">Riwayat</h4>
      <Timeline events={t.events} />
    </>
  );
}

function TemplateEditor({ t, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !t.id;
  const [dxQ, setDxQ] = useState('');
  const [dxList, setDxList] = useState([]);
  const [sdki, setSdki] = useState(t.sdki_code || '');
  const [sug, setSug] = useState(null);
  const [f, setF] = useState({ name: t.name || '', context: t.context || 'umum', description: t.description || '' });
  const [pickd, setPickd] = useState({});   // key → { on, is_default, set: Set }
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!isNew) return; const h = setTimeout(() => api(`/api/nursing/terms?kind=SDKI&status=published&size=30&q=${encodeURIComponent(dxQ)}`).then(d => setDxList(d.rows || [])).catch(() => setDxList([])), 200); return () => clearTimeout(h); }, [dxQ, isNew]);
  useEffect(() => {
    if (!sdki) return;
    api(`/api/nursing/templates/suggest?sdki=${encodeURIComponent(sdki)}`).then(s => {
      setSug(s);
      const init = {};
      for (const x of s.targets) {
        const key = `${x.kind}:${x.code}`; const ex = t.items?.find(i => `${i.item_kind}:${i.target_code}` === key);
        const all = x.kind === 'SLKI' ? x.indicators.map(i => i.name) : x.activities.map(a => a.description);
        init[key] = ex ? { on: true, is_default: ex.is_default, set: new Set(x.kind === 'SLKI' ? ex.indicators : ex.activities.map(a => a.description)) }
          : { on: isNew && x.priority === 1, is_default: x.priority === 1, set: new Set(all) };
      }
      setPickd(init);
      if (isNew && !f.name) setF(v => ({ ...v, name: `Asuhan ${s.sdki.name}` }));
    }).catch(e => { toast('Tidak dapat memuat', e.message, 'danger'); setSug(null); });
  }, [sdki]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => { const on = Object.entries(pickd).filter(([, v]) => v.on); return { L: on.filter(([k]) => k.startsWith('SLKI')).length, I: on.filter(([k]) => k.startsWith('SIKI')).length }; }, [pickd]);
  const tog = (key, patch) => setPickd(p => ({ ...p, [key]: { ...p[key], ...patch } }));
  const togDetail = (key, val) => setPickd(p => { const s = new Set(p[key].set); s.has(val) ? s.delete(val) : s.add(val); return { ...p, [key]: { ...p[key], set: s } }; });
  async function save() {
    setBusy(true);
    const items = sug.targets.filter(x => pickd[`${x.kind}:${x.code}`]?.on).map(x => { const p = pickd[`${x.kind}:${x.code}`];
      return { item_kind: x.kind, target_code: x.code, is_default: p.is_default, indicators: x.kind === 'SLKI' ? [...p.set] : [], activities: x.kind === 'SIKI' ? [...p.set] : [] }; });
    try {
      if (isNew) { const r = await api('/api/nursing/templates', 'POST', { ...f, sdki_code: sdki, items }); toast('Template draft dibuat', r.code); onSaved(r.id); }
      else { await api(`/api/nursing/templates/${t.id}`, 'PUT', { ...f, items }); toast('Template tersimpan'); onSaved(null); }
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  const TargetRow = ({ x }) => {
    const key = `${x.kind}:${x.code}`; const p = pickd[key]; if (!p) return null;
    return (
      <section className={`cts-item k-${x.kind.toLowerCase()}${p.on ? '' : ' off'}`}>
        <header>
          <label className="cts-check"><input type="checkbox" checked={p.on} onChange={e => tog(key, { on: e.target.checked })} /><Code kind={x.kind}>{x.code}</Code><b>{x.name}</b></label>
          <span className="muted small">Mapping: {PRIORITY[x.priority]}</span>
          {p.on && <label className="cts-check small"><input type="checkbox" checked={p.is_default} onChange={e => tog(key, { is_default: e.target.checked })} /> Terpilih bawaan</label>}
        </header>
        {p.on && (x.kind === 'SLKI'
          ? <div className="cts-detail">{x.indicators.length ? x.indicators.map(i => <label key={i.name} className="cts-check small"><input type="checkbox" checked={p.set.has(i.name)} onChange={() => togDetail(key, i.name)} /> {i.name} <span className="muted">({EXPECT_LABEL[i.direction] || i.direction})</span></label>) : <span className="muted small">Luaran ini belum memiliki indikator di master.</span>}</div>
          : <div className="cts-detail">{x.activities.length ? ACT_ORDER.map(type => { const a = x.activities.filter(v => v.activity_type === type); return a.length ? <div key={type}><span className={`cts-at at-${type}`}>{ACT_LABEL[type]}</span>{a.map(v => <label key={v.description} className="cts-check small"><input type="checkbox" checked={p.set.has(v.description)} onChange={() => togDetail(key, v.description)} /> {v.description}</label>)}</div> : null; }) : <span className="muted small">Intervensi ini belum memiliki aktivitas di master.</span>}</div>)}
      </section>);
  };
  return (
    <Panel wide onClose={onClose} title={isNew ? 'Template asuhan baru' : `Ubah ${t.code}`} sub="Pilih diagnosis, lalu luaran/indikator dan intervensi/aktivitas bawaan dari mapping terbit"
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !sug || !counts.L || !counts.I} onClick={save}>Simpan draft ({counts.L} L · {counts.I} I)</button></>}>
      {isNew && !sdki && <>
        <div className="nc-search sm"><Search size={17} aria-hidden="true" /><input autoFocus value={dxQ} onChange={e => setDxQ(e.target.value)} placeholder="Cari diagnosis SDKI terbit…" aria-label="Cari diagnosis" /></div>
        <ul className="nc-dxlist" style={{ maxHeight: 420 }}>{dxList.map(d => <li key={d.id}><button onClick={() => setSdki(d.code)}><span><Code kind="SDKI">{d.code}</Code> {d.name}</span><span className="nc-dx-meta"><span className="k-slki">{d.n_map_slki} L</span><span className="k-siki">{d.n_map_siki} I</span></span></button></li>)}</ul>
      </>}
      {sdki && sug && <>
        <div className="nc-dxcard" style={{ marginBottom: 10 }}><div><div className="nc-eyebrow">Diagnosis</div><b><Code kind="SDKI">{sug.sdki.code}</Code> {sug.sdki.name}</b></div>{isNew && <button className="btn sm" onClick={() => { setSdki(''); setSug(null); }}>Ganti</button>}</div>
        <div className="form-grid">
          <div><label htmlFor="cts-n">Nama template</label><input id="cts-n" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></div>
          <div><label htmlFor="cts-c">Konteks unit</label><select id="cts-c" value={f.context} onChange={e => setF({ ...f, context: e.target.value })}>{Object.entries(CONTEXT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </div>
        <label htmlFor="cts-d">Keterangan</label><textarea id="cts-d" rows={2} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="Kapan template dipakai, catatan klinis singkat" />
        {!sug.targets.length && <p className="nc-callout warn">Diagnosis ini belum memiliki mapping terbit. Susun & terbitkan mapping di Clinical Mapping terlebih dahulu.</p>}
        <h4 className="cts-sec"><Target size={16} /> Luaran (SLKI)</h4>
        <div className="cts-items">{sug.targets.filter(x => x.kind === 'SLKI').map(x => <TargetRow key={x.code} x={x} />)}</div>
        <h4 className="cts-sec"><ClipboardList size={16} /> Intervensi (SIKI)</h4>
        <div className="cts-items">{sug.targets.filter(x => x.kind === 'SIKI').map(x => <TargetRow key={x.code} x={x} />)}</div>
      </>}
    </Panel>
  );
}
