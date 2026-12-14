'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, FlaskConical, GitBranch, Route, ShieldCheck, History, Play, Copy, Plus, Trash2, CheckCircle2, XCircle, Pencil, Save, Search, X, Lock, AlertTriangle } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import { validateConfig, evaluate, STATUS } from '@/lib/ews';
import { EwHero, ROLE, fmtT } from './common';

const RS_ST = { DRAFT: 'Draft', REVIEW: 'Review klinis', APPROVED: 'Disahkan', ACTIVE: 'Aktif', RETIRED: 'Pensiun' };
const PIPE = ['DRAFT', 'REVIEW', 'APPROVED', 'ACTIVE', 'RETIRED'];
const TONES = [['ok', 'Hijau'], ['low', 'Hijau muda'], ['warn', 'Kuning'], ['med', 'Oranye'], ['high', 'Merah']];
const PRI = ['SEDANG', 'TINGGI', 'KRITIS'];
const TABS = [['rules', 'Rulebook', BookOpen], ['esc', 'Eskalasi', GitBranch], ['policy', 'Kebijakan & routing', Route], ['audit', 'Audit', History]];

export default function Config() {
  const toast = useToast();
  const canW = useCan('svc.ews.config').write;
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('rules');
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/ews/config', 'GET', null, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const act = async (body, ok) => { try { const r = await api('/api/ews/config', 'POST', body); if (ok) toast(ok, '', 'ok'); await load(); return r; } catch (e) { toast('Gagal', e.message, 'danger'); throw e; } };

  return (
    <div className="ew-page">
      <EwHero title="Konfigurasi & Rulebook EWS" active="svc.ews.config" sub="Rule berversi: Draft → Review → Disahkan → Aktif → Pensiun · skor lama tetap memakai versi saat itu">
        <div className="seg ew-tabs ew-tabs-h" role="tablist">{TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={14} /> {l}</button>)}</div>
      </EwHero>
      {!canW && <p className="ew-ro"><Lock size={14} /> Mode baca — perubahan rule hanya oleh pemilik konfigurasi klinis.</p>}
      {!d ? <div className="ew-skel ew-skh" /> : tab === 'rules' ? <Rules d={d} canW={canW} act={act} onEdit={setEdit} />
        : tab === 'esc' ? <Escalation d={d} canW={canW} act={act} />
          : tab === 'policy' ? <Policy d={d} canW={canW} act={act} /> : <Audit d={d} />}
      {edit && <RuleEditor rs={d.rulesets.find(r => r.id === edit)} d={d} canW={canW} act={act} onClose={() => setEdit(null)} />}
    </div>
  );
}

/* ---------------- Rulebook ---------------- */
function Rules({ d, canW, act, onEdit }) {
  const [flow, setFlow] = useState(null);
  return (
    <div className="ew-rules">
      {d.instruments.map(ins => {
        const sets = d.rulesets.filter(r => r.instrument === ins.code);
        const bands = [...new Set(sets.map(r => r.band_code))];
        return (
          <section key={ins.code} className="ehr-card ew-ins">
            <header><h3>{ins.code} <small className="muted">{ins.name}</small></h3><small className="muted">{ins.population}{ins.description ? ` · ${ins.description}` : ""}</small></header>
            {bands.map(b => (
              <div key={b} className="ew-band">
                <h4>{sets.find(r => r.band_code === b).band_label}</h4>
                <ul>{sets.filter(r => r.band_code === b).map(r => (
                  <li key={r.id} className={`ew-rs st-${r.status}`}>
                    <div className="ew-rs-h"><b>{r.version_label}</b><span className={`ew-rst ew-rst-${r.status}`}>{RS_ST[r.status]}</span>
                      <span className={`ew-gold${r.golden_n && r.golden_pass === r.golden_n ? ' ok' : r.golden_n ? ' bad' : ''}`} title="Golden test lulus / total"><FlaskConical size={12} /> {r.golden_pass}/{r.golden_n}</span>
                      {r.used_n > 0 && <small className="muted">{r.used_n} obs</small>}</div>
                    <ol className="ew-pipe" aria-label="Status siklus rule">{PIPE.map(s => <li key={s} className={PIPE.indexOf(s) < PIPE.indexOf(r.status) ? 'done' : s === r.status ? 'cur' : ''}><i />{RS_ST[s]}</li>)}</ol>
                    <small className="muted ew-rs-m">{r.approval_ref ? `Rujukan: ${r.approval_ref}` : r.source}{r.effective_from ? ` · efektif ${fmtT(r.effective_from)}` : ''}{r.approved_by_name ? ` · disahkan ${r.approved_by_name}` : ''}</small>
                    <div className="ew-rs-a">
                      <button className="btn sm" onClick={() => onEdit(r.id)}>{canW && ['DRAFT', 'REVIEW'].includes(r.status) ? <><Pencil size={13} /> Edit rule</> : <><BookOpen size={13} /> Lihat</>}</button>
                      {canW && <button className="btn sm" onClick={() => act({ kind: 'ruleset_clone', id: r.id }, 'Versi draft baru dibuat')}><Copy size={13} /> Versi baru</button>}
                      {canW && r.status === 'DRAFT' && <button className="btn sm primary" onClick={() => act({ kind: 'ruleset_status', id: r.id, to: 'REVIEW' }, 'Dikirim ke review klinis')}>Ajukan review</button>}
                      {canW && r.status === 'REVIEW' && <button className="btn sm primary" onClick={() => setFlow({ r, to: 'APPROVED' })}><ShieldCheck size={13} /> Sahkan</button>}
                      {canW && r.status === 'APPROVED' && <button className="btn sm primary" onClick={() => setFlow({ r, to: 'ACTIVE' })}>Aktifkan</button>}
                      {canW && ['REVIEW', 'APPROVED'].includes(r.status) && <button className="btn sm" onClick={() => act({ kind: 'ruleset_status', id: r.id, to: 'DRAFT' }, 'Dikembalikan ke draft')}>Kembalikan</button>}
                      {canW && r.status === 'ACTIVE' && <button className="btn sm danger" onClick={() => setFlow({ r, to: 'RETIRED' })}>Pensiunkan</button>}
                    </div>
                  </li>))}</ul>
              </div>))}
          </section>
        );
      })}
      {flow && <FlowModal {...flow} act={act} onClose={() => setFlow(null)} />}
    </div>
  );
}

function FlowModal({ r, to, act, onClose }) {
  const [f, setF] = useState({ approval_ref: '', effective_from: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const T = { APPROVED: ['Sahkan rule', 'Golden test dijalankan ulang otomatis dan wajib lulus semua. Isi nomor SK/notulen Komite.'], ACTIVE: ['Aktifkan rule', 'Versi aktif sebelumnya untuk band yang sama otomatis dipensiunkan. Skor lama tetap tertaut ke versinya.'], RETIRED: ['Pensiunkan rule', 'Tanpa versi aktif, observasi untuk band ini tersimpan tanpa skor (status "belum dikonfigurasi").'] }[to];
  async function go() { setBusy(true); try { await act({ kind: 'ruleset_status', id: r.id, to, ...f, effective_from: f.effective_from ? new Date(f.effective_from).toISOString() : undefined }, `${r.instrument} ${r.version_label}: ${RS_ST[to]}`); onClose(); } catch { /* toast */ } finally { setBusy(false); } }
  return (
    <Modal title={`${T[0]} — ${r.instrument} ${r.band_label} ${r.version_label}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${to === 'RETIRED' ? 'danger' : 'primary'}`} disabled={busy} onClick={go}>{T[0]}</button></>}>
      <div className="ew-form"><p className="muted small">{T[1]}</p>
        {to === 'APPROVED' && <label>Nomor/rujukan pengesahan Komite<input className="field" value={f.approval_ref} onChange={e => setF({ ...f, approval_ref: e.target.value })} placeholder="mis. SK Direktur No. …/2026" /></label>}
        {to === 'ACTIVE' && <label>Berlaku mulai (kosong = sekarang)<input className="field" type="datetime-local" value={f.effective_from} onChange={e => setF({ ...f, effective_from: e.target.value })} /></label>}
        <label>Catatan<input className="field" value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} /></label></div>
    </Modal>
  );
}

/* ---------------- Editor rule + golden test ---------------- */
function RuleEditor({ rs, d, canW, act, onClose }) {
  const editable = canW && ['DRAFT', 'REVIEW'].includes(rs.status);
  const [cfg, setCfg] = useState(() => JSON.parse(JSON.stringify(rs.config || {})));
  const [meta, setMeta] = useState({ version_label: rs.version_label, source: rs.source || '', notes: rs.notes || '' });
  const [pane, setPane] = useState('params');
  const [busy, setBusy] = useState(false);
  const M = d.master;
  const errs = useMemo(() => validateConfig(cfg, M), [cfg, M]);
  const setP = (i, p) => setCfg(c => ({ ...c, params: c.params.map((x, j) => (j === i ? { ...x, ...p } : x)) }));
  const setL = (i, l) => setCfg(c => ({ ...c, levels: c.levels.map((x, j) => (j === i ? { ...x, ...l } : x)) }));
  async function save() { setBusy(true); try { await act({ kind: 'ruleset_save', id: rs.id, config: cfg, ...meta }, 'Rule draft disimpan'); } catch { /* toast */ } finally { setBusy(false); } }
  const unused = Object.values(M).filter(m => !(cfg.params || []).some(p => p.code === m.code));
  return (
    <Modal title={`${rs.instrument} · ${rs.band_label} · ${rs.version_label}`} onClose={onClose} footer={editable ? <><button className="btn" onClick={onClose}>Tutup</button><button className="btn primary" disabled={busy} onClick={save}><Save size={14} /> Simpan draft</button></> : undefined}>
      <div className="ew-ed">
        {!editable && <p className="ew-ro"><Lock size={14} /> Versi {RS_ST[rs.status].toLowerCase()} terkunci. Gunakan "Versi baru" untuk mengubah.</p>}
        {errs.length > 0 && <div className="ew-errs"><AlertTriangle size={14} /><div><b>{errs.length} hal belum lengkap</b> (wajib sebelum review){errs.slice(0, 4).map(e => <small key={e}>{e}</small>)}</div></div>}
        <div className="seg ew-seg">{[['params', 'Parameter'], ['levels', 'Level & respons'], ['golden', `Golden test (${d.golden.filter(g => g.rule_set_id === rs.id).length})`], ['meta', 'Sumber']].map(([k, l]) => <button key={k} className={pane === k ? 'on' : ''} onClick={() => setPane(k)}>{l}</button>)}</div>

        {pane === 'params' && <>
          {(cfg.params || []).map((p, i) => { const m = M[p.code] || { label: p.code, kind: 'num' }; return (
            <fieldset key={p.code} className="ew-pf" disabled={!editable}>
              <legend><b>{m.label}</b> <small>{m.unit}</small>{editable && <button type="button" className="icon-btn" onClick={() => setCfg(c => ({ ...c, params: c.params.filter((_, j) => j !== i) }))} aria-label="Hapus parameter"><Trash2 size={13} /></button>}</legend>
              {m.kind === 'num' ? <>
                <BandTable bands={p.bands || []} onChange={b => setP(i, { bands: b })} o2={p.code === 'spo2'} />
                {cfg.spo2_scale && p.code === 'spo2' && <><small className="muted">Skala 2 (target 88–92%)</small><BandTable bands={p.bands_scale2 || []} onChange={b => setP(i, { bands_scale2: b })} o2 /></>}
              </> : <div className="ew-opts">{(m.options || (m.kind === 'bool' ? [{ v: true, label: 'Ya' }, { v: false, label: 'Tidak' }] : [])).map(o => { const cur = (p.options || []).find(x => x.v === o.v);
                return <label key={String(o.v)}><span>{o.label}</span><input type="number" className="field" value={cur?.score ?? ''} placeholder="skor" onChange={e => { const opts = (p.options || []).filter(x => x.v !== o.v); if (e.target.value !== '') opts.push({ v: o.v, score: Number(e.target.value) }); setP(i, { options: opts }); }} /></label>; })}</div>}
              <label className="ew-chk sm"><input type="checkbox" checked={p.required !== false} onChange={e => setP(i, { required: e.target.checked })} /><span>Wajib untuk skor lengkap</span></label>
            </fieldset>); })}
          {editable && !!unused.length && <select className="field" value="" onChange={e => setCfg(c => ({ ...c, params: [...(c.params || []), { code: e.target.value, required: true, bands: [], options: [] }] }))}><option value="">+ Tambah parameter dari master…</option>{unused.map(m => <option key={m.code} value={m.code}>{m.label}{m.unit ? ` (${m.unit})` : ''}</option>)}</select>}
          <fieldset className="ew-pf" disabled={!editable}><legend><b>Aturan umum</b></legend>
            <div className="ew-frow">
              <label>Single-trigger (skor parameter ≥)<input className="field" type="number" value={cfg.single_trigger ?? ''} onChange={e => setCfg({ ...cfg, single_trigger: e.target.value === '' ? null : Number(e.target.value) })} /></label>
              <label>Level single-trigger<select className="field" value={cfg.single_level || ''} onChange={e => setCfg({ ...cfg, single_level: e.target.value || null })}><option value="">—</option>{(cfg.levels || []).map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
              <label>Data tidak lengkap<select className="field" value={cfg.incomplete || 'NO_SCORE'} onChange={e => setCfg({ ...cfg, incomplete: e.target.value })}><option value="NO_SCORE">Tanpa skor total (aman; level Sedang/Tinggi dari skor parsial tetap dipakai)</option><option value="PARTIAL">Skor parsial bertanda</option></select></label>
            </div>
            {rs.instrument === 'NEWS2' && <label className="ew-chk sm"><input type="checkbox" checked={!!cfg.spo2_scale} onChange={e => setCfg({ ...cfg, spo2_scale: e.target.checked })} /><span>Dukung SpO₂ Skala 2</span></label>}
          </fieldset>
        </>}

        {pane === 'levels' && <>
          {(cfg.levels || []).map((l, i) => (
            <fieldset key={i} className={`ew-pf ew-lvl t-${l.tone}`} disabled={!editable}>
              <legend><i className={`ew-dotc t-${l.tone}`} /><b>{l.label || 'Level baru'}</b>{editable && <button type="button" className="icon-btn" onClick={() => setCfg(c => ({ ...c, levels: c.levels.filter((_, j) => j !== i) }))} aria-label="Hapus level"><Trash2 size={13} /></button>}</legend>
              <div className="ew-frow">
                <label>Kode<input className="field" value={l.code} onChange={e => setL(i, { code: e.target.value.replace(/\W/g, '_').toLowerCase() })} /></label>
                <label>Label<input className="field" value={l.label} onChange={e => setL(i, { label: e.target.value })} /></label>
                <label>Skor min.<input className="field" type="number" value={l.single ? '' : l.min ?? ''} disabled={l.single} onChange={e => setL(i, { min: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Warna<select className="field" value={l.tone} onChange={e => setL(i, { tone: e.target.value })}>{TONES.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
                <label>Frek. observasi (mnt)<input className="field" type="number" value={l.freq_min ?? ''} onChange={e => setL(i, { freq_min: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                <label>Alert<select className="field" value={l.alert || ''} onChange={e => setL(i, { alert: e.target.value || null })}><option value="">Tanpa alert</option>{PRI.map(p => <option key={p}>{p}</option>)}</select></label>
              </div>
              <label className="ew-chk sm"><input type="checkbox" checked={!!l.single} onChange={e => setL(i, { single: e.target.checked, min: e.target.checked ? null : 0 })} /><span>Level khusus single-trigger (bukan berdasar total)</span></label>
              <label>Respons klinis<textarea className="field" rows={2} value={l.response} onChange={e => setL(i, { response: e.target.value })} /></label>
            </fieldset>))}
          {editable && <button type="button" className="btn sm" onClick={() => setCfg(c => ({ ...c, levels: [...(c.levels || []), { code: '', label: '', min: null, tone: 'low', freq_min: null, alert: null, response: '' }] }))}><Plus size={13} /> Tambah level</button>}
        </>}

        {pane === 'golden' && <Golden rs={rs} cfg={cfg} d={d} canW={canW} act={act} />}
        {pane === 'meta' && <div className="ew-form">
          <label>Label versi<input className="field" value={meta.version_label} disabled={!editable} onChange={e => setMeta({ ...meta, version_label: e.target.value })} /></label>
          <label>Sumber / chart resmi<input className="field" value={meta.source} disabled={!editable} onChange={e => setMeta({ ...meta, source: e.target.value })} /></label>
          <label>Catatan<textarea className="field" rows={3} value={meta.notes} disabled={!editable} onChange={e => setMeta({ ...meta, notes: e.target.value })} /></label>
          <p className="muted small">Dibuat {rs.created_by_name || 'sistem'} · review {rs.reviewed_by_name || '–'} · disahkan {rs.approved_by_name || '–'}{rs.approval_ref ? ` (${rs.approval_ref})` : ''}</p>
        </div>}
      </div>
    </Modal>
  );
}

function BandTable({ bands, onChange, o2 }) {
  const set = (i, k, v) => onChange(bands.map((b, j) => (j === i ? { ...b, [k]: v } : b)));
  return (
    <div className="ew-bands">
      <div className="ew-bt-h"><span>≤ batas atas</span><span>Skor</span>{o2 && <span>Syarat O₂</span>}<span /></div>
      {bands.map((b, i) => <div key={i} className={`ew-bt s${Math.min(3, b.score || 0)}`}>
        <input className="field" type="number" step="any" value={b.hi ?? ''} placeholder="∞ (terbuka)" onChange={e => set(i, 'hi', e.target.value === '' ? null : Number(e.target.value))} aria-label="Batas atas" />
        <input className="field" type="number" value={b.score ?? ''} onChange={e => set(i, 'score', e.target.value === '' ? null : Number(e.target.value))} aria-label="Skor" />
        {o2 && <select className="field" value={b.o2 === true ? '1' : b.o2 === false ? '0' : ''} onChange={e => set(i, 'o2', e.target.value === '' ? undefined : e.target.value === '1')} aria-label="Syarat O2"><option value="">—</option><option value="1">Dengan O₂</option><option value="0">Udara ruang</option></select>}
        <button type="button" className="icon-btn" onClick={() => onChange(bands.filter((_, j) => j !== i))} aria-label="Hapus band"><X size={13} /></button>
      </div>)}
      <button type="button" className="btn sm ew-addb" onClick={() => onChange([...bands, { hi: null, score: 0 }])}><Plus size={12} /> Band</button>
    </div>
  );
}

function Golden({ rs, cfg, d, canW, act }) {
  const list = d.golden.filter(g => g.rule_set_id === rs.id);
  const editable = canW && !['ACTIVE', 'RETIRED'].includes(rs.status);
  const codes = (cfg.params || []).map(p => p.code);
  const [f, setF] = useState(null);
  const [run, setRun] = useState(null);
  const preview = f ? evaluate({ ...rs, config: cfg }, f.input, { master: d.master, spo2Scale: f.input.__scale === 2 ? 2 : 1 }) : null;
  async function doRun() { try { setRun(await act({ kind: 'golden_run', rule_set_id: rs.id })); } catch { /* toast */ } }
  async function saveCase() { try { await act({ kind: f.id ? 'golden_update' : 'golden_add', rule_set_id: rs.id, ...f }, 'Kasus acuan disimpan'); setF(null); } catch { /* toast */ } }
  const inVal = (code, v) => { const m = d.master[code]; if (v === '') return undefined; return m?.kind === 'num' ? Number(v) : m?.kind === 'bool' ? v === 'true' : v; };
  return (
    <div className="ew-golden">
      <div className="ew-g-bar"><span className="muted small">Kasus acuan yang ditandatangani klinisi. Pengesahan rule mewajibkan semua lulus. Uji memakai rule tersimpan (simpan draft dulu).</span>
        <button className="btn sm primary" onClick={doRun} disabled={!list.length}><Play size={13} /> Jalankan</button>{editable && <button className="btn sm" onClick={() => setF({ name: '', input: {}, expect_score: '', expect_level: '', expect_status: '' })}><Plus size={13} /> Kasus</button>}</div>
      {run && <p className={`ew-g-sum ${run.pass === run.total ? 'ok' : 'bad'}`}>{run.pass === run.total ? <CheckCircle2 size={15} /> : <XCircle size={15} />} {run.pass}/{run.total} lulus</p>}
      <ul className="ew-g-list">{list.map(g => <li key={g.id} className={g.last_pass === true ? 'ok' : g.last_pass === false ? 'bad' : ''}>
        {g.last_pass === true ? <CheckCircle2 size={15} /> : g.last_pass === false ? <XCircle size={15} /> : <FlaskConical size={15} />}
        <span><b>{g.name}</b><small>Harapan: {g.expect_score ?? 'tanpa skor'}{g.expect_level ? ` · ${g.expect_level}` : ''}{g.expect_status ? ` · ${g.expect_status}` : ''}{g.last_result ? ` — hasil: ${g.last_result.score ?? '–'} ${g.last_result.level || ''} (${g.last_result.status})` : ''}</small>
          <small className="ew-g-in">{Object.entries(g.input).map(([k, v]) => `${d.master[k]?.label || k}=${v === true ? 'ya' : v === false ? 'tidak' : v}`).join(' · ')}</small></span>
        {editable && <><button className="icon-btn" onClick={() => setF({ ...g, expect_score: g.expect_score ?? '', expect_level: g.expect_level || '', expect_status: g.expect_status || '' })} aria-label="Edit"><Pencil size={13} /></button>
          <button className="icon-btn" onClick={() => act({ kind: 'golden_delete', id: g.id }, 'Kasus dihapus')} aria-label="Hapus"><Trash2 size={13} /></button></>}</li>)}
        {!list.length && <li className="muted">Belum ada kasus acuan.</li>}</ul>
      {f && <div className="ew-g-form">
        <label>Nama kasus<input className="field" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <div className="ew-grid">{codes.map(c => { const m = d.master[c] || {}; const v = f.input[c];
          return <label key={c} className="ew-in"><span>{m.label || c}</span>{m.kind === 'num' ? <input type="number" step="any" value={v ?? ''} onChange={e => setF({ ...f, input: { ...f.input, [c]: inVal(c, e.target.value) } })} />
            : <select value={v === undefined ? '' : String(v)} onChange={e => setF({ ...f, input: { ...f.input, [c]: inVal(c, e.target.value) } })}><option value="">— kosong —</option>{(m.options || [{ v: true, label: 'Ya' }, { v: false, label: 'Tidak' }]).map(o => <option key={String(o.v)} value={String(o.v)}>{o.label}</option>)}</select>}</label>; })}</div>
        <div className="ew-frow">
          <label>Skor harapan<input className="field" type="number" value={f.expect_score} onChange={e => setF({ ...f, expect_score: e.target.value })} placeholder="kosong = tanpa skor" /></label>
          <label>Level harapan<select className="field" value={f.expect_level} onChange={e => setF({ ...f, expect_level: e.target.value })}><option value="">—</option>{(cfg.levels || []).map(l => <option key={l.code} value={l.code}>{l.label}</option>)}</select></label>
          <label>Status harapan<select className="field" value={f.expect_status} onChange={e => setF({ ...f, expect_status: e.target.value })}><option value="">—</option>{['COMPLETE', 'INCOMPLETE', 'INVALID'].map(s => <option key={s} value={s}>{STATUS[s]}</option>)}</select></label>
        </div>
        {preview && <p className="muted small">Hasil rule saat ini: skor {preview.score ?? '–'} · {preview.level || '–'} · {STATUS[preview.status]}</p>}
        <div className="ew-acts"><button className="btn sm" onClick={() => setF(null)}>Batal</button><button className="btn sm primary" onClick={saveCase}>Simpan kasus</button></div>
      </div>}
    </div>
  );
}

/* ---------------- Matriks eskalasi ---------------- */
function Escalation({ d, canW, act }) {
  const [rows, setRows] = useState(() => d.escalation.map(r => ({ ...r, ack_min: r.ack_min ?? '', review_min: r.review_min ?? '' })));
  const [busy, setBusy] = useState(false);
  const set = (i, p) => setRows(rs => rs.map((r, j) => (j === i ? { ...r, ...p } : r)));
  async function save() { setBusy(true); try { await act({ kind: 'escalation', rows }, 'Matriks eskalasi disimpan'); } catch { /* toast */ } finally { setBusy(false); } }
  return (
    <section className="ehr-card">
      <header><h3>Matriks routing & eskalasi</h3><small className="muted">Tier 1 dikirim saat alert muncul; tier berikutnya bila ack melewati batas waktu (kosong = eskalasi otomatis nonaktif)</small></header>
      {PRI.map(p => <div key={p} className={`ew-esc pr-${p}`}><h4>{p}</h4>
        {rows.map((r, i) => r.priority === p && <div key={i} className="ew-esc-r">
          <span className="ew-tierb">Tier {r.tier}</span>
          <div className="ew-roles">{Object.entries(ROLE).filter(([k]) => k !== 'FALLBACK').map(([k, l]) => <button key={k} type="button" disabled={!canW} className={r.roles.includes(k) ? 'on' : ''} onClick={() => set(i, { roles: r.roles.includes(k) ? r.roles.filter(x => x !== k) : [...r.roles, k] })}>{l}</button>)}</div>
          <label>Ack ≤ (mnt)<input className="field" type="number" min={1} disabled={!canW} value={r.ack_min} onChange={e => set(i, { ack_min: e.target.value })} placeholder="—" /></label>
          <label>Review ≤ (mnt)<input className="field" type="number" min={1} disabled={!canW} value={r.review_min} onChange={e => set(i, { review_min: e.target.value })} placeholder="—" /></label>
        </div>)}
        {canW && <button type="button" className="btn sm" onClick={() => setRows(rs => [...rs, { instrument: '*', priority: p, tier: Math.max(0, ...rs.filter(x => x.priority === p).map(x => x.tier)) + 1, roles: [], ack_min: '', review_min: '', is_active: true }])}><Plus size={12} /> Tier</button>}
      </div>)}
      {canW && <div className="ax-save ew-savebar"><span className="muted small">Batas waktu default sengaja kosong sampai SLA disahkan Komite.</span><button className="btn primary" disabled={busy} onClick={save}><Save size={14} /> Simpan matriks</button></div>}
    </section>
  );
}

/* ---------------- Kebijakan & routing ---------------- */
function UserPick({ users, value, onChange, disabled }) {
  const [q, setQ] = useState('');
  const sel = value.map(id => users.find(u => u.id === id)).filter(Boolean);
  const hits = q.trim().length >= 2 ? users.filter(u => !value.includes(u.id) && `${u.nama} ${u.group_name || ''}`.toLowerCase().includes(q.toLowerCase())).slice(0, 8) : [];
  return (
    <div className="ew-up">
      <div className="ew-up-sel">{sel.map(u => <span key={u.id}>{u.nama}{!disabled && <button type="button" onClick={() => onChange(value.filter(x => x !== u.id))} aria-label={`Hapus ${u.nama}`}><X size={11} /></button>}</span>)}{!sel.length && <small className="muted">Belum ada.</small>}</div>
      {!disabled && <label className="field kp-search"><Search size={14} /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari pengguna (min. 2 huruf)" /></label>}
      {!!hits.length && <ul className="ew-up-hits">{hits.map(u => <li key={u.id}><button type="button" onClick={() => { onChange([...value, u.id]); setQ(''); }}>{u.nama}<small>{u.group_name}</small></button></li>)}</ul>}
    </div>
  );
}
function Policy({ d, canW, act }) {
  const [p, setP] = useState(d.settings.policy || {});
  const [r, setR] = useState({ rrt_users: [], supervisor_users: [], fallback_users: [], unit_staff_fallback: true, ...(d.settings.routing || {}) });
  const save = (key, value) => act({ kind: 'setting', key, value }, 'Pengaturan disimpan').catch(() => {});
  return (
    <div className="ew-agrid">
      <section className="ehr-card"><header><h3>Kebijakan eligibility</h3><small className="muted">Bab 2.3 — keputusan Komite</small></header>
        <fieldset className="ew-form" disabled={!canW}>
          <div className="ew-frow">
            <label>Batas usia PEWS (tahun)<input className="field" type="number" min={12} max={21} value={p.pews_max_age_years ?? 18} onChange={e => setP({ ...p, pews_max_age_years: e.target.value })} /></label>
            <label>Batas neonatus (hari)<input className="field" type="number" min={1} max={60} value={p.newborn_max_days ?? 28} onChange={e => setP({ ...p, newborn_max_days: e.target.value })} /></label>
            <label>Batas late entry (mnt)<input className="field" type="number" min={5} value={p.late_entry_min ?? 60} onChange={e => setP({ ...p, late_entry_min: e.target.value })} /></label>
          </div>
          <label className="ew-chk sm"><input type="checkbox" checked={!!p.pews_upper_inclusive} onChange={e => setP({ ...p, pews_upper_inclusive: e.target.checked })} /><span>Usia tepat {p.pews_max_age_years ?? 18} tahun masih PEWS</span></label>
          <label className="ew-chk sm"><input type="checkbox" checked={!!p.newtt2_in_nicu} onChange={e => setP({ ...p, newtt2_in_nicu: e.target.checked })} /><span>NEWTT2 juga dipakai di NICU</span></label>
          <label>ICU / HCU<select className="field" value={p.icu_mode || 'COMPLEMENT'} onChange={e => setP({ ...p, icu_mode: e.target.value })}><option value="COMPLEMENT">EWS sebagai pelengkap monitoring intensif</option><option value="NONE">Tanpa EWS di ICU</option></select></label>
          <label>Maternal di bawah batas usia PEWS<select className="field" value={p.maternal_minor || 'VERIFY'} onChange={e => setP({ ...p, maternal_minor: e.target.value })}><option value="VERIFY">Wajib konfirmasi klinisi</option><option value="MEOWS">Otomatis MEOWS</option></select></label>
          <label className="ew-chk sm"><input type="checkbox" checked={!!p.verified} onChange={e => setP({ ...p, verified: e.target.checked })} /><span>Kebijakan sudah disahkan Komite</span></label>
          {canW && <div className="ew-acts"><button type="button" className="btn primary" onClick={() => save('policy', p)}><Save size={14} /> Simpan kebijakan</button></div>}
        </fieldset></section>
      <section className="ehr-card"><header><h3>Penerima alert khusus</h3><small className="muted">Dipakai matriks eskalasi untuk peran RRT, supervisor & cadangan</small></header>
        <div className="ew-form">
          <label>Tim respons cepat (RRT)</label><UserPick users={d.users} value={r.rrt_users} onChange={v => setR({ ...r, rrt_users: v })} disabled={!canW} />
          <label>Kepala ruang / supervisor</label><UserPick users={d.users} value={r.supervisor_users} onChange={v => setR({ ...r, supervisor_users: v })} disabled={!canW} />
          <label>Penerima cadangan (tidak ada PPA aktif)</label><UserPick users={d.users} value={r.fallback_users} onChange={v => setR({ ...r, fallback_users: v })} disabled={!canW} />
          <label className="ew-chk sm"><input type="checkbox" disabled={!canW} checked={r.unit_staff_fallback !== false} onChange={e => setR({ ...r, unit_staff_fallback: e.target.checked })} /><span>Bila tak ada PPA aktif, kirim ke staf klinis unit (Worklist)</span></label>
          {canW && <div className="ew-acts"><button type="button" className="btn primary" onClick={() => save('routing', r)}><Save size={14} /> Simpan routing</button></div>}
        </div></section>
    </div>
  );
}

function Audit({ d }) {
  return (
    <section className="ehr-card"><header><h3>Jejak audit konfigurasi</h3><small className="muted">80 perubahan terakhir</small></header>
      <ul className="ew-audit">{d.audit.map(a => <li key={a.id}><time>{fmtT(a.at)}</time><b>{a.action.replace(/_/g, ' ').toLowerCase()}</b><span>{a.entity}{a.entity_id ? ` #${a.entity_id}` : ''} · {a.actor_name || 'sistem'}{a.reason ? ` — ${a.reason}` : ''}</span></li>)}
        {!d.audit.length && <li className="muted">Belum ada perubahan.</li>}</ul></section>
  );
}
