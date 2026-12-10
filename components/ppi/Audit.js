'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, RefreshCw, Ban } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { PpiHero, DynForm, BundleMeter, TypeChip, Pill, fmtDT, nowLocal, pct } from './common';

/* Audit program PPI (kebersihan tangan 5 momen, APD) — form dinamis berversi, kepatuhan per unit & profesi */
export default function Audit() {
  const toast = useToast();
  const W = useCan('svc.ppi.program').write;
  const [type, setType] = useState('');
  const [d, setD] = useState(null);
  const [add, setAdd] = useState(null);
  const [del, setDel] = useState(null);
  const load = useCallback(() => api(`/api/ppi/audits?type=${type}`, 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [type, toast]);
  useEffect(() => { load(); }, [load]);
  const tot = useMemo(() => (d?.summary || []).reduce((a, s) => ({ e: a.e + s.eligible, m: a.m + s.met, n: a.n + s.n }), { e: 0, m: 0, n: 0 }), [d]);
  async function retract() {
    try { await api('/api/ppi/audits', 'POST', { action: 'retract', id: del.id, reason: del.reason }); toast('Observasi ditandai salah input', '', 'ok'); setDel(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <div className="ppi-page">
      <PpiHero title="Audit Program PPI" active="svc.ppi.program" sub={d ? `${d.from} s.d. ${d.to} · ${tot.n} observasi · kepatuhan ${pct(tot.m, tot.e) ?? '—'}%` : 'Memuat…'}
        right={<>{W && d && <button className="btn ppi-ghost" onClick={() => setAdd({ type: type || d.types[0]?.code })}><Plus size={15} /> <span className="hide-sm">Observasi</span></button>}<button className="btn ppi-ghost" onClick={load} aria-label="Muat ulang"><RefreshCw size={15} /></button></>}>
        <div className="ppi-filters"><div className="seg ppi-seg"><button className={!type ? 'on' : ''} onClick={() => setType('')}>Semua</button>{(d?.types || []).map(t => <button key={t.code} className={type === t.code ? 'on' : ''} onClick={() => setType(t.code)}>{t.short}</button>)}</div></div>
      </PpiHero>
      <section className="card">
        <h3 className="ppi-h3">Kepatuhan per unit (30 hari)</h3>
        {d && !d.summary.length && <p className="ppi-empty">Belum ada observasi.</p>}
        <div className="ppi-aud">
          {(d?.summary || []).map(s => { const p = pct(s.met, s.eligible); return (
            <div key={`${s.type_code}${s.unit_label}`} className="ppi-aud-c">
              <header><TypeChip code={s.type_code} label={s.short} /><b className={p >= 85 ? 'ppi-ok' : 'ppi-bad'}>{p ?? '—'}%</b></header>
              <span>{s.unit_label} · {s.n} observasi</span>
              <ul>{Object.entries(s.byKey).map(([k, v]) => <li key={k}><span>{k}</span><i><em style={{ width: `${pct(v.met, v.eligible) || 0}%` }} /></i><small>{pct(v.met, v.eligible) ?? '—'}%</small></li>)}</ul>
            </div>); })}
        </div>
      </section>
      <section className="card ppi-list">
        <h3 className="ppi-h3">Observasi terbaru</h3>
        {(d?.rows || []).slice(0, 50).map(r => (
          <div key={r.id} className="ppi-row static">
            <TypeChip code={r.type_code} label={r.short} />
            <span className="ppi-row-m"><b>{r.unit_label}</b><small>{fmtDT(r.observed_at)} · {r.answers.profesi || '—'}{r.answers.momen ? ` · ${r.answers.momen}` : ''}{r.answers.kegiatan ? ` · ${r.answers.kegiatan}` : ''} · {r.observer || '—'}</small></span>
            <span className="ppi-row-s"><Pill tone={r.bundle_met === r.bundle_eligible ? 'ok' : 'warn'}>{r.bundle_met}/{r.bundle_eligible} patuh</Pill>{W && <button className="btn ghost sm" aria-label="Tandai salah input" onClick={() => setDel({ id: r.id, reason: '' })}><Ban size={14} /></button>}</span>
          </div>))}
      </section>
      {add && d && <AddAudit d={d} init={add} toast={toast} onClose={() => setAdd(null)} onDone={() => { setAdd(null); load(); }} />}
      {del && <Modal title="Tandai observasi salah input" onClose={() => setDel(null)} footer={<><button className="btn ghost" onClick={() => setDel(null)}>Batal</button><button className="btn danger" disabled={del.reason.trim().length < 5} onClick={retract}>Simpan</button></>}>
        <label className="ppi-note">Alasan (wajib)<input className="field" value={del.reason} onChange={e => setDel({ ...del, reason: e.target.value })} /></label></Modal>}
    </div>
  );
}
function AddAudit({ d, init, toast, onClose, onDone }) {
  const [type, setType] = useState(init.type);
  const [unit, setUnit] = useState('');
  const [at, setAt] = useState(nowLocal());
  const [ans, setAns] = useState({});
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const form = d.forms.find(f => f.type_code === type);
  async function save(again) {
    setBusy(true);
    try {
      const r = await api('/api/ppi/audits', 'POST', { type, unit_label: unit, observed_at: at, answers: ans, note });
      toast('Observasi tersimpan', `Patuh ${r.bundle.met}/${r.bundle.eligible}`, 'ok');
      if (again) { setAns({}); setNote(''); setAt(nowLocal()); } else onDone();
    } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal wide title="Observasi audit" onClose={onDone}
      footer={<>{form && <BundleMeter items={form.items} ans={ans} compact />}<button className="btn ghost" disabled={busy} onClick={() => save(true)}>Simpan & observasi lagi</button><button className="btn primary" disabled={busy} onClick={() => save(false)}>Simpan</button></>}>
      <div className="ppi-editor">
        <div className="seg">{d.types.map(t => <button key={t.code} className={type === t.code ? 'on' : ''} onClick={() => { setType(t.code); setAns({}); }}>{t.short}</button>)}</div>
        <div className="ppi-grid2">
          <label>Unit / ruangan<input className="field" list="ppi-units" value={unit} onChange={e => setUnit(e.target.value)} placeholder="Pilih atau ketik ruangan" /><datalist id="ppi-units">{d.units.map(u => <option key={u} value={u} />)}</datalist></label>
          <label>Waktu observasi<input type="datetime-local" className="field" value={at} max={nowLocal()} onChange={e => setAt(e.target.value)} /></label>
        </div>
        {form ? <DynForm items={form.items} ans={ans} setAns={setAns} /> : <p className="muted">Form audit belum aktif.</p>}
        <label className="ppi-note">Catatan<input className="field" value={note} maxLength={1000} onChange={e => setNote(e.target.value)} /></label>
      </div>
    </Modal>
  );
}
