'use client';
import { useEffect, useState } from 'react';
import { ChevronRight, Heart, Search, Star, Tag } from 'lucide-react';
import Link from 'next/link';
import { api, fmtDate } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan } from '../Shell';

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
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setD(null); setError('');
    api(`/api/cts/concepts/${cur.system}/${encodeURIComponent(cur.code)}`).then(setD).catch(e => setError(e.message));
  }, [cur.system, cur.code, tick]);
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
        {c.system_code === 'ICD10' && <IcdCategories d={d} onChange={() => setTick(t => t + 1)} />}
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

const FLAG_ICON = { KRONIS: Heart, KHUSUS: Star };
export const flagShort = label => String(label).replace(/^Diagnosa\s+/i, '');
/* Chip kategori. short: label ringkas ("Kronis"); auto/inherited ditandai keterangan asal. */
export const FlagChips = ({ flags = [], short = false }) => flags.map(f => {
  const I = FLAG_ICON[f.flag] || Tag;
  const from = f.inherited || f.auto ? f.source : null;
  return (
    <span key={f.flag} className={`flag-chip f-${f.flag.toLowerCase()} c-${f.color}`} title={from ? `${f.label} — otomatis dari ICD-10 ${from}` : f.label}>
      <I size={13} aria-hidden="true" fill={f.flag === 'KHUSUS' ? 'currentColor' : 'none'} />{short ? flagShort(f.label) : f.label}{f.inherited ? ` · dari ${f.source}` : ''}
    </span>);
});

export function useFlagTypes() {
  const [t, setT] = useState([]);
  useEffect(() => { api('/api/cts/flags').then(setT).catch(() => {}); }, []);
  return t;
}

/* Kategori (flag) ICD-10 + diagnosa klinis yang memuat kode ini */
function IcdCategories({ d, onChange }) {
  const toast = useToast();
  const types = useFlagTypes();
  const { write: canFlag } = useCan('master.cts.icd10');
  const { read: canDx, write: canDxWrite } = useCan('master.cts.icd10.clinical_dx');
  const [init, setInit] = useState(false);
  const c = d.concept;
  const direct = f => d.flags.find(x => x.flag === f && !x.inherited);
  async function toggle(t) {
    try {
      if (direct(t.code)) await api(`/api/cts/flags?system=ICD10&code=${encodeURIComponent(c.code)}&flag=${t.code}`, 'DELETE');
      else {
        const desc = d.children.length ? confirm(`Berlakukan "${t.label}" juga untuk ${d.children.length} turunan ${c.code}?\n(OK = termasuk turunan, Batal = hanya kode ini)`) : false;
        await api('/api/cts/flags', 'POST', { system: 'ICD10', code: c.code, flag: t.code, include_descendants: desc });
      }
      onChange();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <>
      <h4>Kategori diagnosa</h4>
      <div className="row" style={{ gap: 6 }}>
        {types.map(t => {
          const eff = d.flags.find(x => x.flag === t.code);
          return canFlag && !eff?.inherited
            ? <button key={t.code} type="button" className={`btn sm ${eff ? 'primary' : ''}`} aria-pressed={!!eff} onClick={() => toggle(t)}>{eff ? '✓ ' : '+ '}{t.label}</button>
            : eff ? <Badge key={t.code} kind={t.color}>{t.label}{eff.inherited ? ` · diwariskan dari ${eff.source}` : ''}</Badge> : null;
        })}
        {!d.flags.length && !canFlag && <span className="muted small">Tidak termasuk kategori khusus.</span>}
      </div>
      {d.flags.some(f => f.inherited) && <p className="muted small" style={{ margin: '4px 0 0' }}>Flag diwariskan diubah dari kode induknya.</p>}
      {canDx && <>
        <h4>Diagnosa klinis ({d.clinical.length})</h4>
        {d.clinical.length ? <ul className="concept-list">{d.clinical.map(x => (
          <li key={x.id}><Link href={`/cts/icd?tab=diagnosa&id=${x.id}`}><code>{x.kode}</code> {x.nama}</Link>{x.inherited && <span className="muted small"> · lewat {x.via}</span>}{x.status !== 'ACTIVE' && <> <Badge kind="gray">nonaktif</Badge></>}</li>))}</ul>
          : <p className="muted small">Belum dikelompokkan ke diagnosa klinis.</p>}
        {canDxWrite && <button className="btn sm primary" style={{ marginTop: 8 }} onClick={() => setInit(true)}>+ Inisialisasi sebagai diagnosa klinis</button>}
      </>}
      {init && <InitClinical c={c} hasChildren={d.children.length > 0} onClose={() => setInit(false)} onDone={() => { setInit(false); onChange(); }} />}
    </>
  );
}

function InitClinical({ c, hasChildren, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ nama: '', sinonim: '', include_descendants: hasChildren });
  async function save() {
    try { const r = await api('/api/cts/clinical-dx', 'POST', { from_icd: c.code, ...f }); toast('Diagnosa klinis dibuat', `${r.kode} — ${f.nama}`); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={`Inisialisasi diagnosa klinis dari ${c.code}`} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={f.nama.trim().length < 3} onClick={save}>Buat</button></>}>
      <p className="small muted">ICD-10: <code>{c.code}</code> {c.display}</p>
      <label htmlFor="cn">Nama diagnosa klinis (bahasa yang dipakai dokter)</label>
      <input id="cn" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} placeholder="mis. Diabetes Melitus Tipe 2" autoFocus />
      <label htmlFor="cs">Sinonim / singkatan (opsional)</label>
      <input id="cs" value={f.sinonim} onChange={e => setF({ ...f, sinonim: e.target.value })} placeholder="mis. DM tipe 2, T2DM" />
      {hasChildren && <label className="row" style={{ fontWeight: 400, marginTop: 10 }}><input type="checkbox" checked={f.include_descendants} onChange={e => setF({ ...f, include_descendants: e.target.checked })} /> Kelompokkan juga seluruh turunan {c.code}</label>}
      <p className="muted small">Kode ICD-10 lain dapat ditambahkan ke kelompok ini di menu Diagnosa Klinis.</p>
    </Modal>
  );
}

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
