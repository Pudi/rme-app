'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, Archive, ArrowDown, ArrowUp, BarChart3, CheckCircle2, ChevronRight, Clock, CopyPlus, FileCheck2, MessageSquareReply, PencilLine, Gauge, Layers, ListChecks, Plus, RefreshCw, Route, Search, Send, Sparkles, Trash2, Undo2, X, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { RankBars } from '../cws/Charts';
import { ASSESSMENT_FORMS } from '@/lib/assessment-forms';
import { PROFS, KINDS, ANCHORS, EVIDENCE, SETTINGS, REVIEW, PSTATUS, VAR_CAT, VAR_KIND, relText, durText, validateTemplate } from '@/lib/cp-const';

/* Clinical Pathway — Master Builder (Komite Medik/PMKP) + Dashboard indikator mutu.
   Satu halaman menggantikan master lama: susun → validasi → ajukan → disahkan pengguna lain → berlaku (berversi). */
const CATEGORY = { LAB_PK: 'Lab Patologi Klinik', LAB_PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', RAD: 'Radiologi', ECHO: 'Ekokardiografi', EKG: 'EKG', ENDO: 'Endoskopi', HD: 'Hemodialisis' };
const ACT_CAT = ['Asesmen', 'Pemeriksaan', 'Monitoring', 'Terapi', 'Nutrisi', 'Edukasi', 'Konsultasi', 'Pulang'];
const REPEAT = [['', 'Sekali'], [240, 'Tiap 4 jam'], [360, 'Tiap 6 jam'], [480, 'Tiap 8 jam'], [720, 'Tiap 12 jam'], [1440, 'Tiap hari']];
const fmtD = t => (t ? new Date(t).toLocaleDateString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const Chip = ({ map, v }) => { const [l, t] = map[v] || [v, 'mute']; return <span className={`cpx-chip ${t}`}>{l}</span>; };
const pct = v => (v == null ? '—' : `${v}%`);
const blankAct = () => ({ key: Math.random().toString(36).slice(2), activity: '', profession: 'dokter', category: 'Asesmen', kind: 'required', anchor: 'admission', offset_min: 0, early_min: 0, late_min: 1440, repeat_min: '', repeat_max: '', evidence: 'manual', evidence_code: '', description: '' });

export default function CpBuilder({ canWrite }) {
  const [tab, setTab] = useState('dash');
  const [rows, setRows] = useState(null);
  const toast = useToast();
  const load = useCallback(() => api('/api/cws/pathways', 'GET', undefined, { background: true }).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const review = (rows || []).filter(r => r.review_state === 'submitted').length;
  return <div className="wl cpx-page">
    <div className="rg-head"><div><h2><Route size={22} /> Clinical Pathway</h2>
      <p className="muted">Penyusunan, pengesahan, dan pemantauan kepatuhan pathway berbasis jadwal relatif. Aktivitas tercatat otomatis dari modul RME — PPA tidak mengisi ulang.</p></div></div>
    <div className="seg cpx-tabs" role="tablist">{[['dash', 'Dashboard mutu', Gauge], ['master', 'Master pathway', Layers]].map(([k, l, I]) =>
      <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><I size={15} /> {l}{k === 'master' && review > 0 && <em>{review}</em>}</button>)}</div>
    {tab === 'dash' ? <Dashboard /> : <Master rows={rows} load={load} canWrite={canWrite} toast={toast} />}
  </div>;
}

/* ================= Master ================= */
const FILTER = [['', 'Semua'], ['active', 'Berlaku'], ['draft', 'Draf'], ['submitted', 'Perlu pengesahan'], ['retired', 'Arsip']];
function Master({ rows, load, canWrite, toast }) {
  const [f, setF] = useState(''); const [term, setTerm] = useState('');
  const [view, setView] = useState(null); const [ed, setEd] = useState(null);
  const list = (rows || []).filter(r => (!f || (f === 'submitted' ? r.review_state === 'submitted' : r.status === f))
    && (!term || `${r.code} ${r.name} ${r.icd10_codes.join(' ')}`.toLowerCase().includes(term.toLowerCase())));
  const open = async id => { try { setView(await api(`/api/cws/pathways/${id}`)); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const edit = p => setEd({ ...p, activities: p.activities.map(a => ({ ...a, key: a.id, repeat_min: a.repeat_min ?? '', repeat_max: a.repeat_max ?? '', evidence_code: a.evidence_code || '', description: a.description || '' })) });
  return <>
    <div className="cpx-tools">
      <label className="field kp-search"><Search size={16} /><input placeholder="Cari kode, nama, ICD-10…" value={term} onChange={e => setTerm(e.target.value)} /></label>
      <div className="seg cpx-filter">{FILTER.map(([k, l]) => <button key={k} className={f === k ? 'on' : ''} onClick={() => setF(k)}>{l}</button>)}</div>
      {canWrite && <button className="btn primary" onClick={() => setEd({ code: '', name: '', icd10_codes: [], target_los: 3, setting: 'RI', description: '', source_ref: '', inclusion: [], exclusion: [], activities: [blankAct()] })}><Plus size={15} /> Pathway baru</button>}
    </div>
    {!rows ? <div className="cpx-cards">{[1, 2, 3].map(i => <div key={i} className="cpx-skel" />)}</div>
      : !list.length ? <div className="cpx-clear"><Route size={22} /><b>Tidak ada pathway</b><small>Ubah filter atau buat pathway baru.</small></div>
        : <div className="cpx-cards">{list.map(r => <button key={r.id} className={`cpx-pcard ${r.status}`} onClick={() => open(r.id)}>
          <div className="top"><span className="code">{r.code} <small>v{r.version}</small></span><Chip map={PSTATUS} v={r.status} />{r.status === 'draft' && r.review_state !== 'none' && <Chip map={REVIEW} v={r.review_state} />}</div>
          <b className="nm">{r.name}</b>
          <div className="icd">{r.icd10_codes.map(c => <span key={c}>{c}</span>)}<small>{SETTINGS[r.setting] || 'Rawat inap'} · LOS {r.target_los} hari</small></div>
          <div className="ft"><span><ListChecks size={13} /> {r.activities} aktivitas</span><span title="Bukti otomatis dari RME"><Sparkles size={13} /> {r.auto_activities} otomatis</span>
            <span><Activity size={13} /> {r.running} berjalan</span><ChevronRight size={15} /></div>
        </button>)}</div>}
    {view && <Viewer p={view} canWrite={canWrite} toast={toast} onClose={() => setView(null)} onChanged={async id => { await load(); if (id) open(id); else setView(null); }} onEdit={() => { edit(view); setView(null); }} />}
    {ed && <Editor init={ed} toast={toast} onClose={() => setEd(null)} onSaved={async id => { setEd(null); await load(); open(id); }} />}
  </>;
}

function Checks({ checks }) {
  return <ul className="cpx-checks">{checks.map(c => <li key={c.key} className={c.level}>
    {c.level === 'ok' ? <CheckCircle2 size={15} /> : c.level === 'warn' ? <AlertTriangle size={15} /> : <XCircle size={15} />}<b>{c.label}</b>{c.msg && <small>{c.msg}</small>}</li>)}</ul>;
}

/* Pratinjau jadwal per hari (anchor waktu masuk; aktivasi diasumsikan hari 1) */
function Preview({ acts, los }) {
  const days = useMemo(() => {
    const g = new Map();
    for (const a of acts) {
      if (!a.activity) continue;
      if (a.anchor === 'manual') { (g.get(0) || g.set(0, []).get(0)).push([a, null]); continue; }
      const base = a.anchor === 'discharge' ? los * 1440 : 0;
      const first = base + Number(a.offset_min || 0);
      const n = a.repeat_min ? Math.min(Number(a.repeat_max) || Math.max(1, Math.ceil((los * 1440 - first) / Number(a.repeat_min))), 60) : 1;
      for (let k = 0; k < n; k++) { const m = first + k * Number(a.repeat_min || 0); const day = Math.max(1, Math.floor(m / 1440) + 1); if (!g.has(day)) g.set(day, []); g.get(day).push([a, m]); }
    }
    return [...g].sort((x, y) => (x[0] || 999) - (y[0] || 999));
  }, [acts, los]);
  if (!days.length) return <p className="muted small">Belum ada aktivitas.</p>;
  return <div className="cpx-prev">{days.map(([day, items]) => <section key={day}><h5>{day ? `Hari ${day}` : 'Sesuai kondisi'}<small>{items.length}</small></h5>
    {items.sort((x, y) => (x[1] ?? 0) - (y[1] ?? 0)).map(([a, m], i) => <div key={i} className={`k-${a.kind}`}><span>{m == null ? '—' : `${String(Math.floor((((m % 1440) + 1440) % 1440) / 60)).padStart(2, '0')}:${String(((m % 60) + 60) % 60).padStart(2, '0')}`}</span>
      <b>{a.activity}</b><small>{PROFS[a.profession]}{a.evidence !== 'manual' ? ' · otomatis' : ''}</small></div>)}</section>)}</div>;
}

function Viewer({ p, canWrite, toast, onClose, onChanged, onEdit }) {
  const [busy, setBusy] = useState(false); const [note, setNote] = useState(''); const [ask, setAsk] = useState(null);
  async function act(action) {
    if (action === 'return' && !note.trim()) return setAsk('return');
    setBusy(true);
    try { const r = await api(`/api/cws/pathways/${p.id}`, 'POST', { action, note });
      toast({ submit: 'Diajukan untuk pengesahan', withdraw: 'Pengajuan ditarik', return: 'Dikembalikan ke penyusun', approve: 'Pathway disahkan & berlaku', retire: 'Pathway diarsipkan', revise: 'Versi baru (draf) dibuat — tekan Ubah untuk menyesuaikan' }[action]);
      setAsk(null); setNote(''); onChanged(action === 'revise' ? r.id : p.id); }
    catch (e) { toast('Tidak dapat diproses', e.message, 'danger'); } finally { setBusy(false); }
  }
  const draft = p.status === 'draft', sub = p.review_state === 'submitted';
  const errs = p.checks.filter(c => c.level === 'error').length;
  const nextDraft = p.versions.find(v => v.status === 'draft' && v.id !== p.id); // hindari versi draf ganda
  const B = (cls, icon, label, on, dis) => <button className={`btn ${cls}`} disabled={busy || dis} onClick={on}>{icon}<span>{label}</span></button>;
  const acts = !canWrite ? [] : [
    draft && !sub && B('primary', <Send size={15} />, 'Ajukan pengesahan', () => act('submit'), errs > 0),
    draft && sub && B('primary', <FileCheck2 size={15} />, 'Sahkan & berlakukan', () => act('approve'), errs > 0),
    p.status !== 'draft' && (nextDraft ? B('primary', <PencilLine size={15} />, `Buka draf v${nextDraft.version}`, () => onChanged(nextDraft.id))
      : B('primary', <CopyPlus size={15} />, busy ? 'Membuat versi…' : 'Buat versi baru', () => act('revise'))),
    draft && !sub && B('ghost', <PencilLine size={15} />, 'Ubah', onEdit),
    draft && sub && B('ghost', <MessageSquareReply size={15} />, 'Kembalikan', () => setAsk('return')),
    draft && sub && B('ghost', <Undo2 size={15} />, 'Tarik', () => act('withdraw')),
    p.status === 'active' && B('ghost warn', <Archive size={15} />, 'Arsipkan', () => window.confirm(`Arsipkan ${p.code} v${p.version}? Pathway tidak dapat diaktifkan untuk pasien baru; pasien yang sedang berjalan tetap memakai versi ini.`) && act('retire')),
  ].filter(Boolean);
  const foot = <div className={`cpx-foot n${acts.length}`}>{acts}<button className="btn ghost close" onClick={onClose}><X size={15} /><span>Tutup</span></button></div>;
  return <Modal wide title={<><Route size={17} /> {p.name}</>} onClose={onClose} footer={foot}>
    <div className="cpx-vhead"><span className="cpx-chip brand">{p.code} v{p.version}</span><Chip map={PSTATUS} v={p.status} />{draft && p.review_state !== 'none' && <Chip map={REVIEW} v={p.review_state} />}
      <span className="cpx-chip mute">{SETTINGS[p.setting] || 'Rawat inap'}</span><span className="cpx-chip mute">LOS {p.target_los} hari</span>{p.icd10_codes.map(c => <span key={c} className="cpx-chip info">{c}</span>)}</div>
    {p.description && <p>{p.description}</p>}
    <p className="small muted">Disusun {p.created_by_name || '—'}{p.submitted_at ? ` · diajukan ${p.submitted_by_name || ''} ${fmtD(p.submitted_at)}` : ''}{p.approved_at ? ` · disahkan ${p.approved_by_name || ''} ${fmtD(p.approved_at)}` : ''}{p.source_ref ? ` · Ref: ${p.source_ref}` : ''}</p>
    {p.review_note && <p className={`nc-callout ${p.review_state === 'returned' ? 'warn' : 'small'}`}><b>Catatan reviu:</b> {p.review_note}</p>}
    {sub && <p className="cpx-note">Pengesahan dilakukan pengguna selain penyusun/pengaju (Komite Medik/PMKP). Versi berlaku sebelumnya otomatis diarsipkan; pasien yang sedang berjalan tetap memakai versinya.</p>}
    {ask === 'return' && <label className="cpx-f">Catatan perbaikan untuk penyusun<textarea rows={2} value={note} onChange={e => setNote(e.target.value)} />
      <span className="row end"><button className="btn sm" onClick={() => setAsk(null)}>Batal</button><button className="btn sm primary" disabled={!note.trim() || busy} onClick={() => act('return')}>Kirim</button></span></label>}
    <div className="cpx-vgrid">
      <section><h4>Kesiapan</h4><Checks checks={p.checks} /></section>
      <section><h4>Kelayakan</h4>
        <p className="small"><b>Inklusi</b></p>{p.inclusion?.length ? <ul className="cpx-crl ok">{p.inclusion.map((x, i) => <li key={i}>{x.text}</li>)}</ul> : <p className="muted small">—</p>}
        <p className="small"><b>Eksklusi</b></p>{p.exclusion?.length ? <ul className="cpx-crl bad">{p.exclusion.map((x, i) => <li key={i}>{x.text}</li>)}</ul> : <p className="muted small">—</p>}</section>
    </div>
    <h4>Jadwal aktivitas</h4><Preview acts={p.activities} los={p.target_los} />
    <details className="cpx-det"><summary>Rincian {p.activities.length} aktivitas</summary>
      <div className="cpx-alist">{p.activities.map(a => <div key={a.id}><b>{a.activity}</b>
        <small><Chip map={KINDS} v={a.kind} /> {PROFS[a.profession]} · {a.anchor === 'manual' ? 'sesuai kondisi' : `${ANCHORS[a.anchor][0]} ${relText(a.offset_min)}`}{a.repeat_min ? ` · ulang ${durText(a.repeat_min)}${a.repeat_max ? ` ×${a.repeat_max}` : ''}` : ''}{a.late_min != null && a.anchor !== 'manual' ? ` · batas ${durText(a.late_min)}` : ''} · bukti: {EVIDENCE[a.evidence]?.label}{a.evidence_code ? ` (${a.evidence_code})` : ''}</small></div>)}</div></details>
    {p.versions.length > 1 && <><h4>Riwayat versi</h4><div className="cpx-vers">{p.versions.map(v => <span key={v.id} className={v.id === p.id ? 'on' : ''}>v{v.version} <Chip map={PSTATUS} v={v.status} /> <small>{fmtD(v.approved_at || v.updated_at)}</small></span>)}</div></>}
  </Modal>;
}

/* ---------- Editor ---------- */
function IcdPicker({ value, onChange }) {
  const [t, setT] = useState(''); const [res, setRes] = useState([]);
  useEffect(() => { if (t.trim().length < 2) { setRes([]); return; } const h = setTimeout(() => api(`/api/cws/icd?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(r => setRes((r.rows || r || []).slice(0, 8))).catch(() => setRes([])), 250); return () => clearTimeout(h); }, [t]);
  const add = c => { c = String(c).trim().toUpperCase(); if (c && !value.includes(c)) onChange([...value, c]); setT(''); setRes([]); };
  return <div className="cpx-icd">
    <div className="cpx-tags">{value.map(c => <span key={c}>{c}<button aria-label={`Hapus ${c}`} onClick={() => onChange(value.filter(x => x !== c))}><X size={12} /></button></span>)}
      <input value={t} onChange={e => setT(e.target.value)} onKeyDown={e => { if (e.key === 'Escape' && (t || res.length)) { e.stopPropagation(); setT(''); setRes([]); } if (e.key === 'Enter') { e.preventDefault(); if (/^[A-Z]\d{2}/i.test(t.trim())) add(t); } }} placeholder="Cari / ketik kode, mis. E11" aria-label="ICD-10 pemicu" /></div>
    {res.length > 0 && <ul className="cpx-drop">{res.map(r => <li key={r.code}><button onClick={() => add(r.code)}><b>{r.code}</b> {r.display}</button></li>)}
      {/^[A-Z]\d{2}/i.test(t.trim()) && <li><button onClick={() => add(t.trim().slice(0, 3))}><b>{t.trim().slice(0, 3).toUpperCase()}</b> seluruh kategori (awalan)</button></li>}</ul>}
    <small className="muted">Kode kategori (mis. E11) mencakup semua subkodenya. Gunakan kode dari CTS/ICD-10 resmi — jangan mengarang kode.</small>
  </div>;
}

function CritList({ items, onChange, ph }) {
  return <div className="cpx-crit-ed">{items.map((x, i) => <div key={i}><input value={x.text} onChange={e => onChange(items.map((y, j) => (j === i ? { text: e.target.value } : y)))} placeholder={ph} />
    <button className="icon-btn" aria-label="Hapus kriteria" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 size={15} /></button></div>)}
    <button className="btn sm" onClick={() => onChange([...items, { text: '' }])}><Plus size={14} /> Tambah kriteria</button></div>;
}

function ActEditor({ a, i, n, set, move, del, los }) {
  const ev = EVIDENCE[a.evidence];
  const off = Number(a.offset_min || 0), day = Math.trunc(off / 1440), hour = Math.round((off - day * 1440) / 60);
  const setOff = (d, h) => set('offset_min', Number(d || 0) * 1440 + Number(h || 0) * 60);
  return <article className={`cpx-aed k-${a.kind}`}>
    <div className="cpx-ar1"><span className="no">{i + 1}</span>
      <input className="nm" value={a.activity} onChange={e => set('activity', e.target.value)} placeholder="Nama aktivitas, mis. Pemeriksaan HbA1c" aria-label="Nama aktivitas" />
      <span className="cpx-mv"><button className="icon-btn" aria-label="Naik" disabled={!i} onClick={() => move(-1)}><ArrowUp size={14} /></button>
        <button className="icon-btn" aria-label="Turun" disabled={i === n - 1} onClick={() => move(1)}><ArrowDown size={14} /></button>
        <button className="icon-btn" aria-label="Hapus aktivitas" onClick={del}><Trash2 size={14} /></button></span></div>
    <div className="cpx-ar2">
      <label>Profesi<select value={a.profession} onChange={e => set('profession', e.target.value)}>{Object.entries(PROFS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Kategori<input list="cpx-cat" value={a.category || ''} onChange={e => set('category', e.target.value)} /></label>
      <label>Sifat<select value={a.kind} onChange={e => set('kind', e.target.value)}>{Object.entries(KINDS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Patokan waktu<select value={a.anchor} onChange={e => set('anchor', e.target.value)}>{Object.entries(ANCHORS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {a.anchor !== 'manual' && <>
        <label>{a.anchor === 'discharge' ? 'Hari (−/+)' : 'Hari ke +'}<input type="number" value={day} min={a.anchor === 'discharge' ? -30 : 0} max={90} onChange={e => setOff(e.target.value, hour)} /></label>
        <label>Jam ke +<input type="number" value={hour} min={0} max={23} onChange={e => setOff(day, e.target.value)} /></label>
        <label>Batas toleransi<select value={a.late_min ?? 1440} onChange={e => set('late_min', Number(e.target.value))}>{[[60, '1 jam'], [120, '2 jam'], [240, '4 jam'], [480, '8 jam'], [720, '12 jam'], [1440, '24 jam'], [2880, '48 jam']].map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label>Pengulangan<select value={a.repeat_min ?? ''} onChange={e => set('repeat_min', e.target.value ? Number(e.target.value) : '')}>{REPEAT.map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select></label>
        {a.repeat_min ? <label>Maks. kali<input type="number" min={1} max={60} value={a.repeat_max ?? ''} placeholder={`s.d. hari ${los}`} onChange={e => set('repeat_max', e.target.value)} /></label> : null}
      </>}
    </div>
    <div className="cpx-ar3">
      <label>Bukti terlaksana<select value={a.evidence} onChange={e => { set('evidence', e.target.value); set('evidence_code', ''); }}>{Object.entries(EVIDENCE).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
      {a.evidence === 'assessment' && <label>Formulir<select value={a.evidence_code} onChange={e => set('evidence_code', e.target.value)}><option value="">— pilih —</option>{ASSESSMENT_FORMS.map(f => <option key={f.code} value={f.code}>{f.title}</option>)}</select></label>}
      {(a.evidence === 'order' || a.evidence === 'result') && <label>Layanan (opsional)<input list="cpx-svc" value={a.evidence_code} onChange={e => set('evidence_code', e.target.value.toUpperCase())} placeholder="Kategori / kode layanan" /></label>}
      {(a.evidence === 'consent' || a.evidence === 'diagnosis') && <label>{a.evidence === 'consent' ? 'Kode template persetujuan' : 'Awalan ICD (opsional)'}<input value={a.evidence_code} onChange={e => set('evidence_code', e.target.value.toUpperCase())} /></label>}
      <small className={ev?.tab ? 'auto' : ''}>{ev?.tab ? <><Sparkles size={12} /> Tercatat otomatis — PPA cukup mengerjakan di modulnya.</> : 'Petugas mengonfirmasi manual. Pilih sumber bukti RME bila ada agar tidak dicatat ganda.'}</small>
    </div>
  </article>;
}

const STEPS = [['id', 'Identitas'], ['elig', 'Kelayakan'], ['act', 'Aktivitas & jadwal'], ['val', 'Validasi']];
function Editor({ init, toast, onClose, onSaved }) {
  const [p, setP] = useState(init); const [step, setStep] = useState('id'); const [busy, setBusy] = useState(false);
  const set = (k, v) => setP(x => ({ ...x, [k]: v }));
  const setAct = (i, k, v) => setP(x => ({ ...x, activities: x.activities.map((a, j) => (j === i ? { ...a, [k]: v } : a)) }));
  const move = (i, d) => setP(x => { const l = [...x.activities]; [l[i], l[i + d]] = [l[i + d], l[i]]; return { ...x, activities: l }; });
  const checks = useMemo(() => validateTemplate({ ...p, activities: p.activities.filter(a => a.activity.trim()) }), [p]);
  const errs = checks.filter(c => c.level === 'error').length;
  async function save() {
    setBusy(true);
    try { const r = await api('/api/cws/pathways', 'POST', { ...p, inclusion: p.inclusion.filter(x => x.text.trim()), exclusion: p.exclusion.filter(x => x.text.trim()), activities: p.activities.filter(a => a.activity.trim()) });
      toast('Draf tersimpan', errs ? 'Lengkapi item validasi sebelum diajukan.' : 'Siap diajukan untuk pengesahan.'); onSaved(r.id); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); } finally { setBusy(false); }
  }
  const idx = STEPS.findIndex(s => s[0] === step);
  const close = () => { if (p !== init && !window.confirm('Buang perubahan yang belum disimpan?')) return; onClose(); };
  return <Modal wide title={<><Route size={17} /> {p.id ? `Ubah ${p.code} v${p.version}` : 'Pathway baru'}</>} onClose={close} footer={<>
    <span className={`cpx-vsum ${errs ? 'bad' : 'ok'}`}>{errs ? `${errs} item belum lengkap` : 'Siap diajukan'}</span>
    {idx > 0 && <button className="btn" onClick={() => setStep(STEPS[idx - 1][0])}>Kembali</button>}
    {idx < STEPS.length - 1 && <button className="btn" onClick={() => setStep(STEPS[idx + 1][0])}>Lanjut</button>}
    <button className="btn primary" disabled={busy || !p.code || !p.name} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan draf'}</button></>}>
    <nav className="cpx-steps nav">{STEPS.map(([k, l], i) => <button key={k} className={step === k ? 'on' : i < idx ? 'ok' : ''} onClick={() => setStep(k)}><span>{i + 1}</span>{l}</button>)}</nav>
    <datalist id="cpx-cat">{ACT_CAT.map(c => <option key={c} value={c} />)}</datalist>
    <datalist id="cpx-svc">{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</datalist>
    {step === 'id' && <div className="cpx-form">
      <label>Kode<input value={p.code} onChange={e => set('code', e.target.value.toUpperCase())} placeholder="CP-DM2" disabled={!!p.id} /></label>
      <label className="w2">Nama pathway<input value={p.name} onChange={e => set('name', e.target.value)} placeholder="Diabetes Melitus Tipe 2 — Rawat Inap" /></label>
      <label>Setting<select value={p.setting || 'RI'} onChange={e => set('setting', e.target.value)}>{Object.entries(SETTINGS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label>Target lama rawat (hari)<input type="number" min={1} max={90} value={p.target_los} onChange={e => set('target_los', Number(e.target.value))} /></label>
      <label className="w2">Referensi PPK/PNPK<input value={p.source_ref || ''} onChange={e => set('source_ref', e.target.value)} placeholder="mis. PNPK DM Tipe 2 (Kemenkes) & PPK RS" /></label>
      <div className="w3"><span className="lbl">ICD-10 pemicu</span><IcdPicker value={p.icd10_codes} onChange={v => set('icd10_codes', v)} /></div>
      <label className="w3">Deskripsi / tujuan klinis<textarea rows={3} value={p.description || ''} onChange={e => set('description', e.target.value)} /></label>
    </div>}
    {step === 'elig' && <div className="cpx-vgrid">
      <section><h4>Kriteria inklusi</h4><p className="small muted">Semua harus terpenuhi saat DPJP mengaktifkan pathway.</p><CritList items={p.inclusion} onChange={v => set('inclusion', v)} ph="mis. Usia ≥ 18 tahun" /></section>
      <section><h4>Kriteria eksklusi</h4><p className="small muted">Bila salah satu ada, aktivasi memerlukan alasan klinis (tercatat sebagai variance).</p><CritList items={p.exclusion} onChange={v => set('exclusion', v)} ph="mis. Ketoasidosis diabetik" /></section>
    </div>}
    {step === 'act' && <div className="cpx-acts">
      <p className="cpx-note"><Clock size={14} /> Jadwal relatif: waktu target = patokan + hari/jam. Contoh: <i>Waktu masuk + 0 hari 6 jam</i> ⇒ 6 jam setelah pasien datang. Batas toleransi menentukan kapan aktivitas dianggap terlambat.</p>
      {p.activities.map((a, i) => <ActEditor key={a.key || a.id || i} a={a} i={i} n={p.activities.length} los={p.target_los} set={(k, v) => setAct(i, k, v)} move={d => move(i, d)} del={() => set('activities', p.activities.filter((_, j) => j !== i))} />)}
      <button className="btn" onClick={() => set('activities', [...p.activities, blankAct()])}><Plus size={15} /> Tambah aktivitas</button>
    </div>}
    {step === 'val' && <div className="cpx-vgrid"><section><h4>Validasi</h4><Checks checks={checks} /></section><section><h4>Pratinjau jadwal</h4><Preview acts={p.activities} los={p.target_los} /></section></div>}
  </Modal>;
}

/* ================= Dashboard mutu ================= */
function Dashboard() {
  const [f, setF] = useState({ from: '', to: '', pathway: '' }); const [d, setD] = useState(null);
  const load = useCallback(() => api(`/api/cws/pathways/dashboard?from=${f.from}&to=${f.to}&pathway=${encodeURIComponent(f.pathway)}`, 'GET', undefined, { background: true }).then(x => { setD(x); setF(o => (o.from ? o : { ...o, from: x.from, to: x.to })); }).catch(e => setD({ error: e.message })), [f.from, f.to, f.pathway]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <div className="cpx-kgrid">{[1, 2, 3, 4].map(i => <div key={i} className="cpx-skel s" />)}</div>;
  if (d.error) return <p className="nc-callout warn"><AlertTriangle size={16} /> {d.error}</p>;
  const s = d.summary;
  const K = [['Kepatuhan', pct(s.compliance), `${s.done || 0} dari ${s.assessed || 0} aktivitas dinilai`, CheckCircle2, s.compliance == null ? '' : s.compliance >= 85 ? 'ok' : s.compliance >= 70 ? 'warn' : 'bad'],
    ['Ketepatan waktu', pct(s.timeliness), `${s.on_time || 0} tepat waktu`, Clock, s.timeliness == null ? '' : s.timeliness >= 80 ? 'ok' : 'warn'],
    ['Variance', pct(s.variance_rate), `${s.variances || 0} kejadian`, AlertTriangle, s.variances ? 'warn' : ''],
    ['Bukti otomatis', pct(s.auto_rate), 'tanpa input ulang', Sparkles, 'brand'],
    ['Pasien', s.instances || 0, `${s.active || 0} berjalan · ${s.completed || 0} tuntas · ${s.stopped || 0} keluar`, Activity, '']];
  return <div className="cpx-dash">
    <div className="cpx-dfil">
      <label>Dari<input type="date" value={f.from} onChange={e => setF(o => ({ ...o, from: e.target.value }))} /></label>
      <label>Sampai<input type="date" value={f.to} onChange={e => setF(o => ({ ...o, to: e.target.value }))} /></label>
      <label>Pathway<select value={f.pathway} onChange={e => setF(o => ({ ...o, pathway: e.target.value }))}><option value="">Semua</option>{d.codes.map(c => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}</select></label>
      <button className="icon-btn" aria-label="Muat ulang" onClick={load}><RefreshCw size={16} /></button>
    </div>
    <div className="cpx-kgrid">{K.map(([l, v, sub, I, t]) => <div key={l} className={`cpx-kpi ${t}`}><span><I size={16} /></span><small>{l}</small><b>{v}</b><em>{sub}</em></div>)}</div>
    <div className="cpx-dgrid">
      <section className="cpx-dcard w2"><h4><BarChart3 size={15} /> Per pathway</h4>
        {!d.pathways.length ? <p className="muted small">Belum ada pasien pada periode ini.</p> : <div className="cpx-ptab">{d.pathways.map(r => <div key={r.code}>
          <div className="h"><b>{r.code}</b><span>{r.name}</span><small>{r.instances} pasien · rerata LOS {r.avg_los ?? '—'} / {r.target_los} hari</small></div>
          <div className="bars"><span>Kepatuhan<i><u style={{ width: `${r.compliance || 0}%` }} /></i><b>{pct(r.compliance)}</b></span>
            <span>Tepat waktu<i><u className="t" style={{ width: `${r.timeliness || 0}%` }} /></i><b>{pct(r.timeliness)}</b></span></div></div>)}</div>}</section>
      <section className="cpx-dcard"><h4><AlertTriangle size={15} /> Variance per kategori</h4>
        <RankBars rows={Object.entries(VAR_CAT).map(([k, l]) => ({ name: l, n: d.variance.filter(v => v.category === k).reduce((a, v) => a + v.n, 0) })).filter(r => r.n)} empty="Belum ada variance." />
        {d.variance.length > 0 && <div className="cpx-vk">{Object.entries(d.variance.reduce((o, v) => ({ ...o, [v.kind]: (o[v.kind] || 0) + v.n }), {})).map(([k, n]) => <span key={k}>{VAR_KIND[k] || k} <b>{n}</b></span>)}</div>}</section>
      <section className="cpx-dcard"><h4><Clock size={15} /> Aktivitas sering terlambat</h4>
        <RankBars rows={d.late.map(r => ({ name: `${r.activity} (${PROFS[r.profession] || r.profession})`, n: r.n }))} empty="Tidak ada keterlambatan." /></section>
      <section className="cpx-dcard w2"><h4><Activity size={15} /> Pasien berjalan</h4>
        {!d.active.length ? <p className="muted small">Tidak ada pasien dengan pathway aktif.</p> : <div className="cpx-pts">{d.active.map(r => { const day = Math.max(1, Math.floor((Date.now() - new Date(r.anchor_at || r.started_at)) / 864e5) + 1); return <Link key={r.id} href={`/rme/ehr/${r.encounter_id}#cp`}>
          <div><b>{r.full_name}</b><small>{r.mrn} · {r.code} · hari {day}/{r.target_los}</small></div>
          <span className="pg"><i style={{ width: `${r.total ? (r.done / r.total) * 100 : 0}%` }} /></span>
          {!r.total ? <span className="cpx-chip mute" title="Jadwal disusun saat tab Clinical Pathway pasien dibuka">belum terjadwal</span> : r.overdue ? <span className="cpx-chip bad">{r.overdue} terlambat</span> : <span className="cpx-chip ok">sesuai</span>}<ChevronRight size={15} /></Link>; })}</div>}</section>
    </div>
  </div>;
}
