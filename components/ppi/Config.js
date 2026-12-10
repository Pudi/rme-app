'use client';
import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Pencil, CheckCircle2 } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { PpiHero, TypeChip, Pill, PHASE_LABEL, DynForm, fmtDT, fmtD } from './common';

const TABS = [['types', 'Jenis surveilans'], ['forms', 'Form & bundle'], ['rules', 'Aturan kandidat'], ['ind', 'Indikator'], ['param', 'Parameter'], ['log', 'Jejak']];
const PARAMS = [['fever', 'Demam bila suhu >', '°C'], ['hypothermia', 'Hipotermia bila suhu <', '°C'], ['hypothermia_hap', 'Hipotermia HAP <', '°C'], ['wbc_high', 'Leukositosis ≥', '10³/µL'], ['wbc_low', 'Leukopenia ≤', '10³/µL'],
  ['spo2_low', 'SpO₂ rendah <', '%'], ['sbp_low', 'Hipotensi sistolik <', 'mmHg'], ['hr_low', 'Bradikardi <', 'x/menit'], ['gds_high', 'Gula darah tinggi >', 'mg/dL'], ['ido_followup_days', 'Follow-up IDO', 'hari'], ['ido_implant_days', 'Follow-up IDO dengan implan', 'hari']];
const LAB = [['wbc', 'Leukosit'], ['alb', 'Albumin'], ['gds', 'Gula darah'], ['cult_blood', 'Kultur darah'], ['cult_urine', 'Kultur urine'], ['cult_sputum', 'Kultur sputum'], ['thorax', 'Foto thorax']];

/* Konfigurasi Komite PPI (FR-013, BR-015): semua perubahan berversi, butuh referensi pengesahan, tercatat di jejak */
export default function Config() {
  const toast = useToast();
  const W = useCan('svc.ppi.config').write;
  const [tab, setTab] = useState('types');
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/ppi/config', 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  async function post(body, msg) {
    try { await api('/api/ppi/config', 'POST', body); toast(msg || 'Tersimpan', '', 'ok'); setEdit(null); load(); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return false; }
  }
  return (
    <div className="ppi-page">
      <PpiHero title="Konfigurasi PPI" active="svc.ppi.config" sub="Definisi, form, aturan & indikator disahkan Komite PPI — perubahan berversi dan tidak mengubah data lama"
        right={<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button>}>
        <div className="ppi-filters"><div className="seg ppi-seg">{TABS.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div></div>
      </PpiHero>
      {d && tab === 'types' && <div className="card ppi-list">{d.types.map(t => (
        <div key={t.code} className="ppi-row static">
          <TypeChip code={t.code} label={t.short} color={t.color} />
          <span className="ppi-row-m"><b>{t.name}</b><small>{t.description}</small></span>
          <span className="ppi-row-s"><small>{t.kind === 'PROGRAM' ? 'Audit' : `Denominator: ${t.denominator === 'PROCEDURES' ? 'operasi' : 'hari paparan'}`}{t.max_days ? ` · maks ${t.max_days} hari` : ''}</small>
            <Pill tone={t.active ? 'ok' : 'muted'}>{t.active ? 'Aktif' : 'Nonaktif'}</Pill>{W && <button className="btn ghost sm" aria-label={`Ubah ${t.short}`} onClick={() => setEdit({ k: 'type', t: { ...t, max_days: t.max_days ?? '' } })}><Pencil size={14} /></button>}</span>
        </div>))}</div>}
      {d && tab === 'forms' && <div className="card ppi-list">{d.forms.map(f => (
        <div key={f.id} className="ppi-row static">
          <TypeChip code={f.type_code} label={f.type_code} />
          <span className="ppi-row-m"><b>{f.title}</b><small>{PHASE_LABEL[f.phase]} · v{f.version} · {f.items.length} item · {f.items.filter(i => i.b).length} elemen bundle · dipakai {f.used}×{f.approval_ref ? ` · ${f.approval_ref}` : ''}</small></span>
          <span className="ppi-row-s"><Pill tone={f.status === 'ACTIVE' ? 'ok' : f.status === 'DRAFT' ? 'warn' : 'muted'}>{f.status === 'ACTIVE' ? `Aktif sejak ${fmtD(f.effective_from)}` : f.status === 'DRAFT' ? 'Draf' : 'Pensiun'}</Pill>
            {f.status !== 'RETIRED' && <button className="btn ghost sm" onClick={() => setEdit({ k: 'form', f, json: JSON.stringify(f.items, null, 1) })}>{W ? (f.status === 'DRAFT' ? 'Ubah draf' : 'Versi baru') : 'Pratinjau'}</button>}</span>
        </div>))}</div>}
      {d && tab === 'rules' && <div className="card ppi-list">{d.rules.map(r => (
        <div key={r.id} className={`ppi-row static ${r.status !== 'ACTIVE' ? 'dim' : ''}`}>
          <TypeChip code={r.type_code} label={r.code} />
          <span className="ppi-row-m"><b>{r.name}</b><small><code>{JSON.stringify(r.logic)}</code></small><small>v{r.version} · {r.approval_ref || '—'}</small></span>
          <span className="ppi-row-s"><Pill tone={{ TINGGI: 'danger', SEDANG: 'warn', RENDAH: 'info' }[r.severity]}>{r.severity}</Pill><Pill tone={r.status === 'ACTIVE' ? 'ok' : 'muted'}>{r.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}</Pill>
            {W && r.status === 'ACTIVE' && <button className="btn ghost sm" aria-label="Ubah aturan" onClick={() => setEdit({ k: 'rule', r: { ...r, logic: JSON.stringify(r.logic), approval_ref: '' } })}><Pencil size={14} /></button>}</span>
        </div>))}
        {W && <button className="btn sm" onClick={() => setEdit({ k: 'rule', r: { type_code: 'IDO', code: '', name: '', logic: '{"any":[]}', severity: 'SEDANG', approval_ref: '', active: true } })}>Aturan baru</button>}</div>}
      {d && tab === 'ind' && <div className="card ppi-list">{d.indicators.map(i => (
        <div key={i.code} className="ppi-row static">
          <span className="ppi-no">{i.code}</span>
          <span className="ppi-row-m"><b>{i.name}</b><small>{i.numerator} ÷ {i.denominator}{i.multiplier > 1 ? ` × ${i.multiplier}` : ''} · v{i.version} · {i.approval_ref}</small></span>
          <span className="ppi-row-s"><small>Target {i.target == null ? '—' : `${i.direction === 'lower' ? '≤' : '≥'} ${i.target} ${i.unit}`}</small>{!i.active && <Pill>Nonaktif</Pill>}
            {W && <button className="btn ghost sm" aria-label={`Ubah ${i.name}`} onClick={() => setEdit({ k: 'indicator', i: { ...i, target: i.target ?? '', approval_ref: i.approval_ref } })}><Pencil size={14} /></button>}</span>
        </div>))}</div>}
      {d && tab === 'param' && <Params d={d} W={W} post={post} />}
      {d && tab === 'log' && <div className="card ppi-list">{d.log.map((l, n) => <div key={n} className="ppi-row static"><span className="ppi-row-m"><b>{l.action} · {l.entity} {l.entity_id}</b><small>{fmtDT(l.at)} · {l.actor || 'Sistem'}{l.reason ? ` — ${l.reason}` : ''}</small></span></div>)}{!d.log.length && <p className="ppi-empty">Belum ada perubahan.</p>}</div>}
      {edit && <EditModal edit={edit} setEdit={setEdit} W={W} post={post} types={d?.types || []} />}
    </div>
  );
}
function Params({ d, W, post }) {
  const [v, setV] = useState(d.setting);
  return (
    <section className="card">
      <div className="ppi-grid2">
        {PARAMS.map(([k, l, u]) => <label key={k}>{l} <small>({u})</small><input className="field" inputMode="decimal" disabled={!W} value={v[k] ?? ''} onChange={e => setV({ ...v, [k]: e.target.value })} /></label>)}
      </div>
      <h3 className="ppi-h3">Pemetaan kode layanan penunjang (sumber data otomatis)</h3>
      <div className="ppi-grid2">{LAB.map(([k, l]) => <label key={k}>{l}<input className="field" disabled={!W} value={v.lab?.[k] ?? ''} onChange={e => setV({ ...v, lab: { ...v.lab, [k]: e.target.value } })} /></label>)}</div>
      <div className="ppi-grid2">
        <label>Pola teks kultur positif<input className="field" disabled={!W} value={v.culture_positive} onChange={e => setV({ ...v, culture_positive: e.target.value })} /></label>
        <label>Pola teks kultur negatif<input className="field" disabled={!W} value={v.culture_negative} onChange={e => setV({ ...v, culture_negative: e.target.value })} /></label>
      </div>
      {W && <button className="btn primary" onClick={() => post({ kind: 'setting', value: v }, 'Parameter tersimpan')}>Simpan parameter</button>}
    </section>
  );
}
function EditModal({ edit, setEdit, W, post, types }) {
  const [x, setX] = useState(edit.t || edit.r || edit.i || { json: edit.json, title: edit.f?.title, note: '' });
  const [ref, setRef] = useState('');
  const [prev, setPrev] = useState({});
  const set = k => e => setX({ ...x, [k]: e.target.value });
  if (edit.k === 'type') return (
    <Modal title={`Jenis ${x.short}`} onClose={() => setEdit(null)} footer={<button className="btn primary" onClick={() => post({ kind: 'type', ...x })}>Simpan</button>}>
      <div className="ppi-editor"><label>Nama<input className="field" value={x.name} onChange={set('name')} /></label>
        {x.kind !== 'PROGRAM' && <label>Batas hari pemakaian (peringatan evaluasi indikasi)<input className="field" inputMode="numeric" value={x.max_days} onChange={set('max_days')} placeholder="kosong = tanpa batas" /></label>}
        <label className="ppi-check"><input type="checkbox" checked={x.active} onChange={e => setX({ ...x, active: e.target.checked })} /> Aktif</label>
        <label>Alasan perubahan<input className="field" value={x.reason || ''} onChange={set('reason')} /></label></div>
    </Modal>);
  if (edit.k === 'indicator') return (
    <Modal title={x.name} onClose={() => setEdit(null)} footer={<button className="btn primary" onClick={() => post({ kind: 'indicator', ...x })}>Simpan</button>}>
      <div className="ppi-editor"><p className="ppi-hint">{x.numerator} ÷ {x.denominator} × {x.multiplier} ({x.unit})</p>
        <label>Target ({x.direction === 'lower' ? 'maksimum' : 'minimum'})<input className="field" inputMode="decimal" value={x.target} onChange={set('target')} /></label>
        <label>Referensi pengesahan<input className="field" value={x.approval_ref} onChange={set('approval_ref')} /></label>
        <label className="ppi-check"><input type="checkbox" checked={x.active} onChange={e => setX({ ...x, active: e.target.checked })} /> Aktif</label></div>
    </Modal>);
  if (edit.k === 'rule') return (
    <Modal wide title={x.id ? `Aturan ${x.code} (versi baru)` : 'Aturan baru'} onClose={() => setEdit(null)} footer={<button className="btn primary" onClick={() => post({ kind: 'rule', ...x })}>Simpan versi</button>}>
      <div className="ppi-editor ppi-grid2">
        <label>Jenis<select className="field" value={x.type_code} disabled={!!x.id} onChange={set('type_code')}>{types.filter(t => t.kind !== 'PROGRAM').map(t => <option key={t.code} value={t.code}>{t.short}</option>)}</select></label>
        <label>Kode<input className="field" value={x.code} disabled={!!x.id} onChange={set('code')} placeholder="mis. CAUTI-X" /></label>
        <label className="full">Nama / kriteria<input className="field" value={x.name} onChange={set('name')} /></label>
        <label className="full">Logika (JSON) <small>any/all: kunci bernilai “ya”; min {'{n, of}'}; eq/in/gte {'{k, v}'}; and/or [..]</small><textarea className="field ppi-code" rows={5} value={x.logic} onChange={set('logic')} /></label>
        <label>Tingkat<select className="field" value={x.severity} onChange={set('severity')}>{['RENDAH', 'SEDANG', 'TINGGI'].map(s => <option key={s}>{s}</option>)}</select></label>
        <label className="ppi-check"><input type="checkbox" checked={x.active !== false} onChange={e => setX({ ...x, active: e.target.checked })} /> Aktif</label>
        <label className="full">Referensi pengesahan Komite PPI (wajib)<input className="field" value={x.approval_ref} onChange={set('approval_ref')} placeholder="No. SK / notulen rapat" /></label>
      </div>
    </Modal>);
  // Form: sunting draf JSON + pratinjau langsung + aktivasi dengan pengesahan
  let items = null, perr = null;
  try { items = JSON.parse(x.json); if (!Array.isArray(items)) throw new Error('harus array'); } catch (e) { perr = e.message; }
  const f = edit.f;
  return (
    <Modal wide title={`${f.title} · ${PHASE_LABEL[f.phase]} v${f.version}${f.status === 'DRAFT' ? ' (draf)' : ''}`} onClose={() => setEdit(null)}
      footer={W ? <>{f.status === 'DRAFT' && <><input className="field" placeholder="Ref. pengesahan Komite PPI" value={ref} onChange={e => setRef(e.target.value)} /><button className="btn" onClick={() => post({ kind: 'form', activate: true, id: f.id, approval_ref: ref }, 'Versi form diaktifkan')}><CheckCircle2 size={14} aria-hidden="true" /> Aktifkan</button></>}
        <button className="btn primary" disabled={!!perr} onClick={() => post({ kind: 'form', type_code: f.type_code, phase: f.phase, items, title: x.title, note: x.note }, f.status === 'DRAFT' ? 'Draf diperbarui' : 'Versi draf dibuat')}>{f.status === 'DRAFT' ? 'Simpan draf' : 'Simpan sebagai versi baru'}</button></> : undefined}>
      <div className="ppi-cfgform">
        <div className="ppi-editor">
          <label>Judul<input className="field" value={x.title} disabled={!W} onChange={set('title')} /></label>
          <label>Item (JSON) <small>k kunci · l label · g grup · t yn/choice/multi/num/text/datetime/time · o opsi · b bundle {'{good, na}'} · src sumber otomatis · when {'{k, v}'}</small>
            <textarea className="field ppi-code" rows={18} value={x.json} disabled={!W} onChange={set('json')} /></label>
          {perr && <p className="ppi-bad">JSON tidak valid: {perr}</p>}
        </div>
        <div><p className="ppi-lbl">Pratinjau</p>{items && <DynForm items={items} ans={prev} setAns={setPrev} />}</div>
      </div>
    </Modal>
  );
}
