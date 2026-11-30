'use client';
import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { ACT_LABEL, Code, EXPECT_LABEL, KIND, Panel, TYPE_LABEL } from './common';

const blankScales = () => [1, 2, 3, 4, 5].map(score => ({ score, description: '' }));
const SYM = [['mayor', 'subjektif'], ['mayor', 'objektif'], ['minor', 'subjektif'], ['minor', 'objektif']];

/* Editor draft SDKI/SLKI/SIKI — komponen diagnostik, indikator & skala, aktivitas */
export default function TermEditor({ kind, term, meta, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !term;
  const versions = meta.versions.filter(v => v.terminology === kind && v.status !== 'retired');
  const [f, setF] = useState(() => term ? {
    ...term, aliases: (term.aliases || []).join(', '), category_id: term.category_id || '', subcategory_id: term.subcategory_id || '', source_id: term.source_id || '',
    effective_date: term.effective_date?.slice?.(0, 10) || '', indicators: (term.indicators || []).map(i => ({ ...i, scales: blankScales().map(b => i.scales.find(s => s.score === b.score) || b) })),
  } : {
    version_id: versions.find(v => v.status === 'active')?.id || versions[0]?.id || '', code: '', name: '', definition: '', notes: '', aliases: '', source_id: versions.find(v => v.status === 'active')?.source_id || '',
    diagnosis_type: kind === 'SDKI' ? 'aktual' : undefined, expectation: kind === 'SLKI' ? 'meningkat' : undefined, category_id: '', subcategory_id: '', effective_date: '',
    etiologies: [], symptoms: [], risk_factors: [], conditions: [], indicators: [], activities: [],
  });
  const [errs, setErrs] = useState({});
  const [busy, setBusy] = useState(false);
  const set = p => setF(x => ({ ...x, ...p }));

  async function save() {
    setBusy(true); setErrs({});
    try {
      const body = { ...f, kind, indicators: (f.indicators || []).map(i => ({ ...i, scales: i.scales.filter(s => s.description.trim()) })) };
      const r = isNew ? await api('/api/nursing/terms', 'POST', body) : await api(`/api/nursing/terms/${kind}/${term.id}`, 'PUT', body);
      toast('Draft tersimpan', `${f.code} ${f.name}`); onSaved(isNew ? r.id : term.id);
    } catch (e) { setErrs(e.data?.fields || (e.data?.field ? { [e.data.field]: e.message } : {})); toast('Belum tersimpan', e.message, 'danger'); }
    setBusy(false);
  }

  const subs = meta.subcategories.filter(s => String(s.category_id) === String(f.category_id) && s.status === 'active');
  const symList = (lv, dt) => f.symptoms.filter(s => s.level === lv && s.data_type === dt);
  const setSym = (lv, dt, list) => set({ symptoms: [...f.symptoms.filter(s => !(s.level === lv && s.data_type === dt)), ...list.map(x => ({ ...x, level: lv, data_type: dt }))] });
  const actList = t => f.activities.filter(a => a.activity_type === t);
  const setAct = (t, list) => set({ activities: [...f.activities.filter(a => a.activity_type !== t), ...list.map(x => ({ ...x, activity_type: t }))].sort((a, b) => Object.keys(ACT_LABEL).indexOf(a.activity_type) - Object.keys(ACT_LABEL).indexOf(b.activity_type)) });
  const E = k => errs[k] && <p className="field-err">{errs[k]}</p>;

  return (
    <Panel wide onClose={onClose} title={isNew ? `${KIND[kind].label} baru (${kind})` : <span className="nc-detail-title">Ubah draft <Code kind={kind}>{term.code}</Code></span>}
      sub={isNew ? 'Tersimpan sebagai Draft — belum dipakai sampai disetujui dan diterbitkan.' : `Revisi ${term.revision_no} · ${term.version_label}`}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan draft'}</button></>}>
      <section className="nc-form-sec">
        <h4>Identitas</h4>
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="te-v">Versi standar <i className="req">*</i></label>
            <select id="te-v" value={f.version_id} disabled={!isNew} onChange={e => set({ version_id: e.target.value })}>{versions.map(v => <option key={v.id} value={v.id}>{v.label}{v.status === 'active' ? ' (aktif)' : ''}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="te-code">Kode {kind} <i className="req">*</i></label>
            <input id="te-code" className="mono" value={f.code} disabled={!isNew && term.revision_no > 1} onChange={e => set({ code: e.target.value.toUpperCase() })} placeholder={{ SDKI: 'mis. D.0001', SLKI: 'mis. L.01001', SIKI: 'mis. I.01001' }[kind]} aria-invalid={!!errs.code} />{E('code')}</div>
          <div className="rg-field wide"><label htmlFor="te-name">Nama {KIND[kind].label.toLowerCase()} <i className="req">*</i></label>
            <input id="te-name" value={f.name} onChange={e => set({ name: e.target.value })} placeholder="Sesuai sumber standar" aria-invalid={!!errs.name} />{E('name')}</div>
          {kind === 'SDKI' && <div className="rg-field wide"><label>Jenis diagnosis <i className="req">*</i></label>
            <div className="rg-seg">{Object.entries(TYPE_LABEL).map(([k, l]) => <button key={k} type="button" aria-pressed={f.diagnosis_type === k} className={f.diagnosis_type === k ? 'on' : ''} onClick={() => set({ diagnosis_type: k })}>{l}</button>)}</div></div>}
          {kind === 'SDKI' && <div className="rg-field"><label htmlFor="te-cat">Kategori</label>
            <select id="te-cat" value={f.category_id} onChange={e => set({ category_id: e.target.value, subcategory_id: '' })}><option value="">— Pilih —</option>{meta.categories.filter(c => c.status === 'active').map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
          {kind === 'SDKI' && <div className="rg-field"><label htmlFor="te-sub">Subkategori</label>
            <select id="te-sub" value={f.subcategory_id} disabled={!f.category_id} onChange={e => set({ subcategory_id: e.target.value })} aria-invalid={!!errs.subcategory_id}><option value="">— Pilih —</option>{subs.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select>{E('subcategory_id')}</div>}
          {kind === 'SLKI' && <div className="rg-field wide"><label>Ekspektasi <i className="req">*</i></label>
            <div className="rg-seg">{Object.entries(EXPECT_LABEL).map(([k, l]) => <button key={k} type="button" aria-pressed={f.expectation === k} className={f.expectation === k ? 'on' : ''} onClick={() => set({ expectation: k })}>{l}</button>)}</div></div>}
        </div>
      </section>

      <section className="nc-form-sec">
        <h4>Definisi & sumber</h4>
        <label htmlFor="te-def">Definisi</label>
        <textarea id="te-def" rows={3} value={f.definition} onChange={e => set({ definition: e.target.value })} placeholder="Isi sesuai sumber standar resmi" />
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="te-src">Sumber referensi</label>
            <select id="te-src" value={f.source_id} onChange={e => set({ source_id: e.target.value })}><option value="">— Pilih —</option>{meta.sources.filter(s => s.is_active).map(s => <option key={s.id} value={s.id}>{s.title}{s.edition ? `, ed. ${s.edition}` : ''}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="te-eff">Tanggal berlaku</label><input id="te-eff" type="date" value={f.effective_date} onChange={e => set({ effective_date: e.target.value })} /></div>
          <div className="rg-field wide"><label htmlFor="te-al">Sinonim / kata kunci pencarian</label>
            <input id="te-al" value={f.aliases} onChange={e => set({ aliases: e.target.value })} placeholder="Pisahkan dengan koma" /></div>
        </div>
      </section>

      {kind === 'SDKI' && f.diagnosis_type !== 'risiko' && f.diagnosis_type !== 'promosi' && <section className="nc-form-sec"><h4>Penyebab</h4>
        <RowList items={f.etiologies} onChange={v => set({ etiologies: v })} placeholder="Faktor penyebab" groupField="etiology_group" groupHint="Kelompok (mis. fisiologis)" /></section>}
      {kind === 'SDKI' && f.diagnosis_type === 'risiko' && <section className="nc-form-sec"><h4>Faktor risiko</h4>
        <RowList items={f.risk_factors} onChange={v => set({ risk_factors: v })} placeholder="Faktor risiko" /></section>}
      {kind === 'SDKI' && f.diagnosis_type !== 'risiko' && <section className="nc-form-sec"><h4>Gejala & tanda</h4>
        <div className="nc-two">{SYM.map(([lv, dt]) => <div key={lv + dt}><h5>{lv === 'mayor' ? 'Mayor' : 'Minor'} · {dt}</h5>
          <RowList items={symList(lv, dt)} onChange={v => setSym(lv, dt, v)} placeholder={`Data ${dt}`} compact /></div>)}</div></section>}
      {kind === 'SDKI' && <section className="nc-form-sec"><h4>Kondisi klinis terkait</h4>
        <RowList items={f.conditions} onChange={v => set({ conditions: v })} placeholder="Kondisi klinis" /></section>}

      {kind === 'SLKI' && <section className="nc-form-sec"><h4>Indikator & skala</h4>
        <p className="muted small">Setiap indikator memerlukan deskripsi skala operasional (bukan angka saja), minimal dua skor.</p>
        {f.indicators.map((ind, i) => (
          <div key={i} className="nc-ind-edit">
            <div className="row" style={{ flexWrap: 'nowrap' }}><span className="nc-num">{i + 1}</span>
              <input value={ind.name} onChange={e => set({ indicators: f.indicators.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} placeholder="Nama indikator" aria-label={`Indikator ${i + 1}`} />
              <button type="button" className="icon-btn" aria-label="Hapus indikator" onClick={() => set({ indicators: f.indicators.filter((_, j) => j !== i) })}><Trash2 size={16} /></button></div>
            <div className="nc-scale-edit">{ind.scales.map((s, k) => (
              <label key={s.score}><b>{s.score}</b><input value={s.description} placeholder={`Deskripsi skor ${s.score}`}
                onChange={e => set({ indicators: f.indicators.map((x, j) => (j === i ? { ...x, scales: x.scales.map((y, m) => (m === k ? { ...y, description: e.target.value } : y)) } : x)) })} /></label>))}</div>
          </div>))}
        <button type="button" className="btn sm" onClick={() => set({ indicators: [...f.indicators, { name: '', scales: blankScales() }] })}><Plus size={14} /> Tambah indikator</button>
        {E('indicators')}</section>}

      {kind === 'SIKI' && <section className="nc-form-sec"><h4>Aktivitas</h4>
        <div className="nc-two">{Object.entries(ACT_LABEL).map(([k, l]) => <div key={k} className={`nc-act a-${k}`}><h5>{l}</h5>
          <RowList items={actList(k)} onChange={v => setAct(k, v)} placeholder={`Aktivitas ${l.toLowerCase()}`} compact /></div>)}</div></section>}

      <section className="nc-form-sec"><h4>Keterangan</h4><textarea rows={2} value={f.notes} onChange={e => set({ notes: e.target.value })} aria-label="Keterangan" /></section>
    </Panel>
  );
}

/* Daftar baris yang dapat ditambah/diurutkan; Enter menambah baris baru */
function RowList({ items, onChange, placeholder, groupField, groupHint, compact }) {
  const refs = useRef([]);
  const focusIdx = useRef(null);
  // fokus ke baris baru sekali setelah dirender (tanpa memindahkan kursor saat sedang mengetik)
  useEffect(() => { if (focusIdx.current != null && refs.current[focusIdx.current]) { refs.current[focusIdx.current].focus(); focusIdx.current = null; } }, [items.length]);
  const upd = (i, p) => onChange(items.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const add = () => { focusIdx.current = items.length; onChange([...items, { description: '', ...(groupField ? { [groupField]: items.at(-1)?.[groupField] || '' } : {}) }]); };
  const move = (i, d) => { const a = [...items]; [a[i], a[i + d]] = [a[i + d], a[i]]; onChange(a); };
  return (
    <div className={`nc-rows${compact ? ' compact' : ''}`}>
      {items.map((x, i) => (
        <div key={i} className="nc-row">
          {groupField && <input className="grp" value={x[groupField] || ''} onChange={e => upd(i, { [groupField]: e.target.value })} placeholder={groupHint} aria-label={groupHint} />}
          <input ref={el => { refs.current[i] = el; }} value={x.description} onChange={e => upd(i, { description: e.target.value })} placeholder={placeholder} aria-label={`${placeholder} ${i + 1}`}
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add(); } }} />
          {!compact && <><button type="button" className="icon-btn" disabled={!i} onClick={() => move(i, -1)} aria-label="Naikkan"><ArrowUp size={15} /></button>
            <button type="button" className="icon-btn" disabled={i === items.length - 1} onClick={() => move(i, 1)} aria-label="Turunkan"><ArrowDown size={15} /></button></>}
          <button type="button" className="icon-btn" onClick={() => onChange(items.filter((_, j) => j !== i))} aria-label="Hapus"><Trash2 size={15} /></button>
        </div>))}
      <button type="button" className="btn-ghost nc-add" onClick={add}><Plus size={14} /> Tambah</button>
    </div>
  );
}
