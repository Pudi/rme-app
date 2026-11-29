'use client';
import { useEffect, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge, Modal } from '../ui';

export const STATUS_KIND = { active: 'ok', inactive: 'gray' };
const PROP_LABEL = {
  COMPONENT: 'Component', PROPERTY: 'Property', TIME_ASPCT: 'Time', SYSTEM: 'System', SCALE_TYP: 'Scale', METHOD_TYP: 'Method',
  CLASS: 'Class', STATUS: 'Status LOINC', EXAMPLE_UCUM_UNITS: 'Contoh satuan UCUM', printSymbol: 'Simbol', property: 'Properti',
  class: 'Kelas', isMetric: 'Metrik', ciCode: 'Kode case-insensitive', category: 'Kategori', guidance: 'Panduan',
  loincProperty: 'Properti LOINC', baseUnit: 'Satuan dasar', edition: 'Edisi', semanticTag: 'Semantic tag', moduleId: 'Module ID',
  effectiveTime: 'Effective time', parents: 'Induk (IS-A)', source: 'Sumber',
};
const LOINC_AXES = ['COMPONENT', 'PROPERTY', 'TIME_ASPCT', 'SYSTEM', 'SCALE_TYP', 'METHOD_TYP'];

/* Detail konsep (FR-005/006) — layar "Concept Detail" / "LOINC Detail" pada dokumen CTS */
export function ConceptDetail({ system, code, onClose }) {
  const [stack, setStack] = useState([{ system, code }]);
  const cur = stack[stack.length - 1];
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    setD(null); setError('');
    api(`/api/cts/concepts/${cur.system}/${encodeURIComponent(cur.code)}`).then(setD).catch(e => setError(e.message));
  }, [cur.system, cur.code]);
  const go = (sys, c) => setStack(s => [...s, { system: sys, code: c }]);
  const c = d?.concept;
  const props = c ? Object.entries(c.properties || {}).filter(([, v]) => v !== '' && v !== false && v != null) : [];
  const isLoinc = c?.system_code === 'LOINC';

  return (
    <Modal title={c ? `${c.code} — ${c.display}` : cur.code} onClose={onClose}
      footer={<>{stack.length > 1 && <button className="btn" onClick={() => setStack(s => s.slice(0, -1))}>Kembali</button>}<button className="btn primary" onClick={onClose}>Tutup</button></>}>
      {error && <div className="alert">{error}</div>}
      {!d && !error && <p className="muted">Memuat…</p>}
      {c && <>
        {d.ancestors.length > 0 && (
          <nav className="crumbs small" aria-label="Hierarki">
            {d.ancestors.map(a => <span key={a.code}><button className="btn-ghost" onClick={() => go(c.system_code, a.code)}>{a.code}</button><ChevronRight size={12} /></span>)}
            <b>{c.code}</b>
          </nav>
        )}
        <dl className="kv" style={{ marginTop: 10 }}>
          <dt>Sistem</dt><dd>{c.system_name} <code className="small">{c.canonical_uri}</code></dd>
          <dt>Kode</dt><dd><code>{c.code}</code></dd>
          <dt>Display</dt><dd>{c.display}</dd>
          <dt>Status</dt><dd><Badge kind={STATUS_KIND[c.status]}>{c.status}</Badge>{c.kind && <> <Badge kind="gray">{c.kind}</Badge></>}</dd>
          <dt>Versi rilis</dt><dd>{c.release_version || '-'}{c.effective_date ? ` (efektif ${fmtDate(c.effective_date)})` : ''}</dd>
        </dl>
        {isLoinc && (
          <div className="loinc-axes">{LOINC_AXES.map(k => <div key={k}><small>{PROP_LABEL[k]}</small><b>{c.properties?.[k] || '—'}</b></div>)}</div>
        )}
        {props.filter(([k]) => !(isLoinc && LOINC_AXES.includes(k))).length > 0 && (
          <><h4>Atribut</h4><dl className="kv small">{props.filter(([k]) => !(isLoinc && LOINC_AXES.includes(k))).map(([k, v]) => <FragmentKV key={k} k={PROP_LABEL[k] || k} v={Array.isArray(v) ? v.join(', ') : String(v)} />)}</dl></>
        )}
        {d.designations.length > 0 && <><h4>Sinonim / deskripsi ({d.designations.length})</h4>
          <div className="row" style={{ gap: 4 }}>{d.designations.map((x, i) => <Badge key={i} kind="gray">{x.term}</Badge>)}</div></>}
        {d.children.length > 0 && <><h4>Turunan ({d.children.length})</h4>
          <ul className="concept-list">{d.children.map(ch => <li key={ch.code}><button className="btn-ghost" onClick={() => go(c.system_code, ch.code)}><code>{ch.code}</code> {ch.display}</button></li>)}</ul></>}
        <h4>Mapping ({d.mappings.length})</h4>
        {d.mappings.length ? <ul className="concept-list">{d.mappings.map(m => (
          <li key={m.id}>
            {m.direction === 'out'
              ? <button className="btn-ghost" onClick={() => go(m.target_system, m.target_code)}>→ {m.target_system} <code>{m.target_code}</code> {m.target_display}</button>
              : <button className="btn-ghost" onClick={() => go(m.source_system, m.source_code)}>← {m.source_system} <code>{m.source_code}</code> {m.source_display}</button>}
            {' '}<Badge kind={m.status === 'APPROVED' ? 'ok' : m.status === 'REJECTED' ? 'bad' : 'warn'}>{m.status}</Badge> <span className="muted small">{m.relationship}</span>
          </li>))}</ul> : <p className="muted small">Belum ada mapping.</p>}
      </>}
    </Modal>
  );
}
const FragmentKV = ({ k, v }) => <><dt>{k}</dt><dd>{v}</dd></>;

/* Pemilih konsep: pilih sistem + cari kode/istilah */
export function ConceptPicker({ systems, value, onChange, label }) {
  const [sys, setSys] = useState(value?.system || systems[0]?.code || '');
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  useEffect(() => {
    if (!q.trim()) return setRes([]);
    const t = setTimeout(() => api(`/api/cts/concepts?system=${sys}&q=${encodeURIComponent(q)}&limit=15`).then(setRes).catch(() => setRes([])), 250);
    return () => clearTimeout(t);
  }, [q, sys]);
  return (
    <div>
      <label>{label}</label>
      <div className="row" style={{ flexWrap: 'nowrap' }}>
        <select value={sys} onChange={e => { setSys(e.target.value); onChange(null); }} style={{ width: 130, flex: 'none' }} aria-label={`${label} — sistem`}>
          {systems.map(s => <option key={s.code} value={s.code}>{s.code}</option>)}
        </select>
        <div className="field" style={{ flex: 1 }}><Search size={16} aria-hidden="true" />
          <input value={value ? `${value.code} — ${value.display}` : q} onChange={e => { onChange(null); setQ(e.target.value); }} placeholder="Cari kode / istilah" aria-label={`${label} — cari`} />
        </div>
      </div>
      {!value && res.length > 0 && (
        <ul className="picker-list">{res.map(r => (
          <li key={r.code}><button type="button" onClick={() => { onChange({ system: sys, code: r.code, display: r.display }); setRes([]); setQ(''); }}>
            <code>{r.code}</code> {r.display}</button></li>))}</ul>
      )}
    </div>
  );
}

export function useSystems() {
  const [systems, setSystems] = useState([]);
  useEffect(() => { api('/api/cts/systems/options').then(setSystems).catch(() => {}); }, []);
  return systems;
}
