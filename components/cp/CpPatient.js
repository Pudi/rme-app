'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowUpRight, CalendarClock, Check, CheckCircle2, ChevronDown, CircleDashed, CircleSlash, Clock, Flag, ListChecks, LogOut, Route, ShieldCheck, Sparkles, TriangleAlert, Undo2, Zap } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { PROFS, KINDS, EVIDENCE, VAR_CAT, VAR_KIND, ANCHORS } from '@/lib/cp-const';

/* Clinical Pathway pada EHR pasien (Blueprint CP v1.0 — Patient Execution).
   Fokus pada "apa yang harus dikerjakan sekarang": tugas dijadwalkan relatif terhadap waktu masuk/aktivasi,
   bukti diambil otomatis dari modul RME (tanpa input ulang) — tombol "Buka" membawa PPA ke modul sumbernya. */
const TAB_LABEL = { soap: 'SOAP', asm: 'Pengkajian', ttv: 'TTV', pen: 'Penunjang', rx: 'Resep', bg: 'Darah & Gizi', dx: 'Diagnosa', consent: 'Persetujuan', status: 'Status pasien' };
const TZ = { timeZone: 'Asia/Jakarta' };
const tm = t => new Date(t).toLocaleTimeString('id-ID', { ...TZ, hour: '2-digit', minute: '2-digit' });
const dt = t => new Date(t).toLocaleDateString('id-ID', { ...TZ, day: '2-digit', month: 'short' });
const when = t => { if (!t) return ''; const a = new Date(t), n = new Date(); const same = a.toLocaleDateString('id-ID', TZ) === n.toLocaleDateString('id-ID', TZ); return same ? `hari ini ${tm(t)}` : `${dt(t)} ${tm(t)}`; };
const rel = t => { const m = Math.round((new Date(t) - Date.now()) / 60000), a = Math.abs(m); const s = a < 60 ? `${a} mnt` : a < 1440 ? `${Math.round(a / 60)} jam` : `${Math.round(a / 1440)} hari`; return m < 0 ? `${s} lalu` : `${s} lagi`; };
const pct = v => (v == null ? '—' : `${v}%`);

function state(t, now) {
  if (t.status !== 'pending') return t.status;
  if (!t.planned_at) return 'manual';
  if (t.due_at && new Date(t.due_at) < now) return 'late';
  if (t.earliest_at && new Date(t.earliest_at) <= now) return 'now';
  return 'soon';
}
const ST = { late: ['Terlambat', 'bad', TriangleAlert], now: ['Jatuh tempo', 'warn', Clock], soon: ['Terjadwal', 'mute', CalendarClock], manual: ['Sesuai kondisi', 'info', CircleDashed],
  done: ['Selesai', 'ok', CheckCircle2], na: ['Tidak berlaku', 'mute', CircleSlash], variance: ['Variance', 'warn', Flag], cancelled: ['Dibatalkan', 'mute', CircleSlash] };

function Ring({ v, size = 76 }) {
  const r = (size - 10) / 2, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, v || 0));
  return <svg className="cpx-ring" width={size} height={size} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`Progres ${p}%`}>
    <circle cx={size / 2} cy={size / 2} r={r} className="trk" /><circle cx={size / 2} cy={size / 2} r={r} className="val" strokeDasharray={`${(p / 100) * c} ${c}`} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
    <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle">{p}%</text></svg>;
}

export default function CpPatient({ d, id, toast, go, can, reload }) {
  const [data, setData] = useState(null);
  const [cand, setCand] = useState(null);
  const [sel, setSel] = useState(0);
  const [view, setView] = useState('fokus');
  const [prof, setProf] = useState('');
  const [act, setAct] = useState(null); // { type, ep, task }
  const [wiz, setWiz] = useState(null);
  const [showDone, setShowDone] = useState(false);
  const load = useCallback(() => Promise.all([
    api(`/api/cws/encounters/${id}/pathways`, 'GET', undefined, { background: true }),
    api(`/api/cws/encounters/${id}/pathways?candidates=1`, 'GET', undefined, { background: true })])
    .then(([a, b]) => { setData(a); setCand(b); setProf(p => (p === '' && a.me.kind && !a.me.doctor ? a.me.kind : p)); })
    .catch(e => setData({ error: e.message, instances: [], me: {} })), [id]);
  useEffect(() => { load(); }, [load, d]);
  const done = () => { setAct(null); setWiz(null); if (reload) reload(true); else load(); };
  if (!data) return <div className="cpx"><div className="cpx-skel" /><div className="cpx-skel s" /></div>;
  if (data.error) return <p className="nc-callout warn"><AlertTriangle size={16} /> {data.error}</p>;
  const eps = data.instances, ep = eps[Math.min(sel, eps.length - 1)];
  const active = eps.filter(x => x.status === 'active');
  const sugg = (cand?.rows || []);
  const doctor = data.me.doctor;
  return (
    <div className="cpx">
      {eps.length > 1 && <div className="seg cpx-eps" role="tablist">{eps.map((x, i) => <button key={x.id} role="tab" aria-selected={i === sel} className={i === sel ? 'on' : ''} onClick={() => setSel(i)}>
        {x.code} <small>v{x.version}</small>{x.status !== 'active' && <small> · {x.status === 'completed' ? 'tuntas' : 'berhenti'}</small>}</button>)}</div>}
      {ep ? <Instance ep={ep} me={data.me} can={can} go={go} view={view} setView={setView} prof={prof} setProf={setProf} showDone={showDone} setShowDone={setShowDone} onAct={(type, task) => setAct({ type, ep, task })} />
        : <section className="cpx-empty"><span><Route size={26} /></span><div><b>Belum ada Clinical Pathway berjalan</b>
          <p>Pathway diaktifkan DPJP setelah menilai kelayakan pasien. Setelah aktif, jadwal aktivitas tiap profesi tersusun otomatis dan bukti diambil dari CPPT, pengkajian, order, resep, dan modul lain — tanpa input ulang.</p></div></section>}
      {(!active.length || sugg.some(r => r.match)) && sugg.length > 0 && <section className="cpx-sugg">
        <header><h3><Sparkles size={16} /> {sugg.some(r => r.match) ? 'Pathway yang sesuai diagnosa' : 'Pathway tersedia'}</h3>
          {!cand.diagnoses.length && <small className="muted">Belum ada diagnosa — tambahkan di menu <button className="link" onClick={() => go('dx')}>Diagnosa & Tindakan</button> agar pathway yang sesuai disarankan.</small>}</header>
        <div className="cpx-sgrid">{sugg.slice(0, active.length ? 3 : 6).map(r => <article key={r.id} className={`cpx-scard ${r.match ? 'hit' : ''}`}>
          <div><b>{r.name}</b><small>{r.code} v{r.version} · target {r.target_los} hari · {r.activities} aktivitas</small>
            {r.match ? <span className="cpx-chip ok"><Check size={12} /> {r.match.code} {r.match.primary ? 'diagnosa utama' : 'diagnosa sekunder'}</span> : <span className="cpx-chip mute">ICD {r.icd10_codes.join(', ')}</span>}</div>
          {can.cppt && cand.can_activate ? <button className={`btn sm ${r.match ? 'primary' : ''}`} onClick={() => setWiz({ p: r, step: 0, inclusion: r.inclusion.map(() => null), exclusion: r.exclusion.map(() => null), reason: '', override_reason: '' })}>Nilai kelayakan</button>
            : <small className="muted">Diaktifkan DPJP</small>}
        </article>)}</div>
      </section>}
      {cand?.pending?.length > 0 && <p className="nc-callout warn small"><span>Ada Clinical Pathway yang sesuai diagnosa tetapi <b>belum disahkan Komite Medik</b> sehingga belum bisa diaktifkan: {cand.pending.map(p => `${p.name} (${p.code}, diagnosa ${p.match}${p.review_state === 'submitted' ? ', sedang ditinjau' : ', draf'})`).join('; ')}. Hubungi Komite Medik/Tim CP untuk pengesahan.</span></p>}
      {wiz && <Wizard wiz={wiz} setWiz={setWiz} dx={cand.diagnoses} id={id} toast={toast} onDone={done} />}
      {act && <ActModal act={act} doctor={doctor} toast={toast} onClose={() => setAct(null)} onDone={done} />}
    </div>
  );
}

function Instance({ ep, me, can, go, view, setView, prof, setProf, showDone, setShowDone, onAct }) {
  const now = new Date();
  const m = ep.metrics, live = ep.status === 'active';
  const tasks = ep.tasks.filter(t => !prof || t.profession === prof).map(t => ({ ...t, st: state(t, now) }));
  const profs = [...new Set(ep.tasks.map(t => t.profession))];
  const openVar = ep.variances.filter(v => v.status === 'open').length;
  const over = ep.los_day > ep.target_los;
  const h24 = new Date(now.getTime() + 864e5);
  const groups = [
    ['late', 'Terlambat — segera dokumentasikan', tasks.filter(t => t.st === 'late' && t.kind !== 'optional')],
    ['now', 'Dikerjakan sekarang', tasks.filter(t => t.st === 'now' || (t.st === 'late' && t.kind === 'optional'))],
    ['soon', '24 jam ke depan', tasks.filter(t => t.st === 'soon' && new Date(t.earliest_at || t.planned_at) <= h24)],
    ['manual', 'Sesuai kondisi klinis', tasks.filter(t => t.st === 'manual')]];
  const finished = tasks.filter(t => ['done', 'na', 'variance'].includes(t.st)).sort((a, b) => new Date(b.done_at || 0) - new Date(a.done_at || 0));
  const card = t => <Task key={t.id} t={t} live={live && can.cppt} go={go} onAct={onAct} doctor={me.doctor} />;
  return <>
    <section className={`cpx-hero ${live ? '' : 'off'}`}>
      <Ring v={m.progress} />
      <div className="cpx-ht">
        <h3>{ep.name}</h3>
        <p><span className="cpx-chip brand">{ep.code} v{ep.version}</span>
          <span className={`cpx-chip ${live ? 'ok' : 'mute'}`}>{{ active: 'Berjalan', completed: 'Tuntas', stopped: 'Keluar pathway' }[ep.status]}</span>
          <span className={`cpx-chip ${over && live ? 'bad' : 'mute'}`}>Hari rawat {live ? ep.los_day : '—'} / target {ep.target_los}</span></p>
        <small className="muted">Diaktifkan {ep.started_by_name || '—'} · {when(ep.started_at)}{ep.diagnosis_code ? ` · ${ep.diagnosis_code}` : ''}{ep.stop_reason ? ` · ${ep.stop_reason}` : ''}</small>
      </div>
      <dl className="cpx-kpis">
        <div className={m.overdue ? 'bad' : ''}><dt>Terlambat</dt><dd>{m.overdue}</dd></div>
        <div><dt>Kepatuhan</dt><dd>{pct(m.compliance)}</dd></div>
        <div><dt>Tepat waktu</dt><dd>{pct(m.timeliness)}</dd></div>
        <div className={openVar ? 'warn' : ''}><dt>Variance</dt><dd>{ep.variances.length}</dd></div>
        <div><dt>Bukti otomatis</dt><dd>{m.auto}/{m.done}</dd></div>
      </dl>
      {live && me.doctor && can.cppt && <div className="cpx-hact">
        <button className="btn sm" onClick={() => onAct('stop')}><LogOut size={14} /> Keluar pathway</button>
        <button className="btn sm primary" onClick={() => onAct('complete')}><ShieldCheck size={14} /> Tuntaskan</button></div>}
    </section>

    <div className="cpx-bar">
      <div className="seg" role="tablist" aria-label="Tampilan">{[['fokus', 'Fokus', Zap], ['timeline', 'Linimasa', CalendarClock], ['variance', `Variance${ep.variances.length ? ` (${ep.variances.length})` : ''}`, Flag]].map(([k, l, I]) =>
        <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}><I size={14} /> {l}</button>)}</div>
      {view !== 'variance' && <div className="cpx-prof" role="group" aria-label="Profesi">
        <button className={!prof ? 'on' : ''} onClick={() => setProf('')}>Semua</button>
        {profs.map(p => <button key={p} className={prof === p ? 'on' : ''} onClick={() => setProf(p)}>{PROFS[p] || p}{me.kind === p ? ' (saya)' : ''}</button>)}</div>}
    </div>

    {view === 'fokus' && <div className="cpx-focus">
      {groups.map(([k, l, rows]) => rows.length > 0 && <section key={k} className={`cpx-grp ${k}`}><h4>{l} <em>{rows.length}</em></h4>{rows.map(card)}</section>)}
      {groups.every(g => !g[2].length) && <div className="cpx-clear"><CheckCircle2 size={22} /><b>{live ? 'Tidak ada aktivitas yang menunggu dalam 24 jam ke depan' : 'Pathway sudah tidak aktif'}</b>
        <small>{live ? 'Aktivitas berikutnya tampil di Linimasa.' : 'Riwayat lengkap ada di Linimasa.'}</small></div>}
      {finished.length > 0 && <section className="cpx-grp fin"><button className="cpx-more" aria-expanded={showDone} onClick={() => setShowDone(!showDone)}>
        <ListChecks size={15} /> Sudah dicatat <em>{finished.length}</em><ChevronDown size={15} className={showDone ? 'up' : ''} /></button>
        {showDone && finished.map(card)}</section>}
    </div>}

    {view === 'timeline' && <Timeline ep={ep} tasks={tasks} card={card} />}
    {view === 'variance' && <Variances ep={ep} me={me} live={live && can.cppt} onAct={onAct} />}
  </>;
}

function Task({ t, live, go, onAct, doctor }) {
  const [label, tone, Icon] = ST[t.st];
  const evd = EVIDENCE[t.evidence] || EVIDENCE.manual;
  const pending = t.status === 'pending';
  const kind = KINDS[t.kind] || KINDS.required;
  return <article className={`cpx-task ${t.st}`}>
    <span className={`cpx-ico ${tone}`} title={label}><Icon size={16} /></span>
    <div className="cpx-tb">
      <b>{t.activity}{t.repeat_min ? <small> · ke-{t.occurrence}</small> : null}</b>
      <div className="cpx-meta">
        <span className="cpx-chip mute">{PROFS[t.profession] || t.profession}</span>
        {t.kind !== 'required' && <span className={`cpx-chip ${kind[1]}`}>{kind[0]}</span>}
        {pending && t.planned_at && <span className={`cpx-when ${t.st}`}><Clock size={12} /> {t.st === 'late' ? `batas ${when(t.due_at)} · ${rel(t.due_at)}` : t.st === 'now' ? `sampai ${when(t.due_at)}` : `mulai ${when(t.earliest_at || t.planned_at)}`}</span>}
        {pending && !t.planned_at && <span className="cpx-when">{ANCHORS.manual[1]}</span>}
        {!pending && t.done_at && <span className="cpx-when">{when(t.done_at)}{t.done_by_name ? ` · ${t.done_by_name}` : ''}</span>}
      </div>
      {t.status === 'done' && <small className={`cpx-ev ${t.auto ? 'auto' : ''}`}>{t.auto ? <><Sparkles size={12} /> Otomatis: {t.evidence_label}</> : <><Check size={12} /> {t.evidence_label || 'Dikonfirmasi petugas'}{t.note ? ` — ${t.note}` : ''}</>}</small>}
      {['na', 'variance'].includes(t.status) && t.note && <small className="cpx-ev warn">{t.note}</small>}
      {pending && t.evidence !== 'manual' && <small className="cpx-ev hint">Tercatat otomatis bila: {evd.label}{t.evidence_code ? ` (${t.evidence_code})` : ''}</small>}
    </div>
    {live && <div className="cpx-tact">
      {pending && evd.tab && <button className="btn sm primary" onClick={() => go(evd.tab)}>Buka {TAB_LABEL[evd.tab] || 'modul'} <ArrowUpRight size={13} /></button>}
      {pending && !evd.tab && <button className="btn sm primary" onClick={() => onAct('done', t)}><Check size={14} /> Selesai</button>}
      {pending && <span className="cpx-mini">
        {evd.tab && <button className="icon-btn" title="Konfirmasi manual" aria-label="Konfirmasi manual" onClick={() => onAct('done', t)}><Check size={15} /></button>}
        {(t.kind !== 'required' || doctor) && <button className="icon-btn" title="Tidak berlaku" aria-label="Tidak berlaku" onClick={() => onAct('na', t)}><CircleSlash size={15} /></button>}
        <button className="icon-btn" title="Catat variance" aria-label="Catat variance" onClick={() => onAct('variance', t)}><Flag size={15} /></button></span>}
      {!pending && !t.auto && t.status !== 'cancelled' && <button className="icon-btn" title="Buka kembali" aria-label="Buka kembali" onClick={() => onAct('reopen', t)}><Undo2 size={15} /></button>}
    </div>}
  </article>;
}

function Timeline({ ep, tasks, card }) {
  const days = useMemo(() => { const g = new Map(); for (const t of tasks) { const k = t.day || 0; if (!g.has(k)) g.set(k, []); g.get(k).push(t); } return [...g].sort((a, b) => (a[0] || 999) - (b[0] || 999)); }, [tasks]);
  const today = ep.status === 'active' ? ep.los_day : null;
  const anchor = new Date(ep.anchor_at);
  return <ol className="cpx-tl">{days.map(([day, rows]) => {
    const fin = rows.filter(t => ['done', 'na', 'variance', 'cancelled'].includes(t.st)).length, late = rows.filter(t => t.st === 'late').length;
    return <li key={day} className={`${day === today ? 'today' : ''} ${day && today && day < today ? 'past' : ''}`}>
      <div className="cpx-tlh"><span className="dot" /><b>{day ? `Hari ${day}` : 'Sesuai kondisi'}</b>{day > 0 && <small>{dt(new Date(anchor.getTime() + (day - 1) * 864e5))}</small>}
        {day === today && <span className="cpx-chip brand">hari ini</span>}<small className="muted">{fin}/{rows.length}</small>{late > 0 && <span className="cpx-chip bad">{late} terlambat</span>}</div>
      <div className="cpx-tlb">{rows.map(card)}</div></li>;
  })}</ol>;
}

function Variances({ ep, me, live, onAct }) {
  const cats = Object.keys(VAR_CAT).map(k => [k, ep.variances.filter(v => v.category === k).length]);
  return <section className="cpx-var">
    <div className="cpx-vh"><div className="cpx-vcats">{cats.map(([k, n]) => <span key={k} className={n ? 'on' : ''}><b>{n}</b>{VAR_CAT[k]}</span>)}</div>
      {live && <button className="btn sm" onClick={() => onAct('variance')}><Flag size={14} /> Variance di luar jadwal</button>}</div>
    <p className="small muted">Variance adalah penyimpangan dari rencana — bukan otomatis kesalahan petugas. Kategori membantu Komite Medik/PMKP menelusuri penyebab (pasien, klinisi, sistem/sarana, kebijakan RS).</p>
    {!ep.variances.length && <div className="cpx-clear"><ShieldCheck size={22} /><b>Belum ada variance</b></div>}
    {ep.variances.map(v => <article key={v.id} className={`cpx-vrow ${v.status}`}>
      <span className={`cpx-ico ${v.status === 'open' ? 'warn' : 'ok'}`}><Flag size={15} /></span>
      <div><b>{VAR_KIND[v.kind] || v.kind}{v.activity ? ` — ${v.activity}` : ''}</b>
        <small><span className="cpx-chip mute">{VAR_CAT[v.category]}</span> {v.created_by_name} · {when(v.created_at)}</small>
        <p>{v.reason}</p>{v.action && <p className="muted">Tindak lanjut: {v.action}</p>}
        {v.status === 'reviewed' && <small className="cpx-ev auto"><Check size={12} /> Ditinjau {v.reviewed_by_name}{v.review_note ? ` — ${v.review_note}` : ''}</small>}</div>
      {v.status === 'open' && me.doctor && live && <button className="btn sm" onClick={() => onAct('review', v)}>Tinjau</button>}
    </article>)}
  </section>;
}

/* ---------- Aktivasi: kelayakan bertahap ---------- */
function Wizard({ wiz, setWiz, dx, id, toast, onDone }) {
  const [busy, setBusy] = useState(false);
  const p = wiz.p, set = o => setWiz(w => ({ ...w, ...o }));
  const steps = ['Diagnosa', 'Inklusi', 'Eksklusi', 'Konfirmasi'];
  const fail = [...(!p.match ? ['Diagnosa episode tidak sesuai ICD pemicu'] : []), ...p.inclusion.map((x, i) => wiz.inclusion[i] !== true && `Inklusi belum terpenuhi: ${x.text}`), ...p.exclusion.map((x, i) => wiz.exclusion[i] === true && `Eksklusi ada: ${x.text}`)].filter(Boolean);
  const answered = wiz.step === 1 ? wiz.inclusion.every(v => v !== null) : wiz.step === 2 ? wiz.exclusion.every(v => v !== null) : true;
  async function submit() {
    setBusy(true);
    try { const r = await api(`/api/cws/encounters/${id}/pathways`, 'POST', { pathway_id: p.id, inclusion: wiz.inclusion, exclusion: wiz.exclusion, reason: wiz.reason, override_reason: fail.length ? wiz.override_reason : '' });
      toast('Clinical pathway aktif', `${p.name}: ${r.tasks} jadwal aktivitas disusun.`); onDone(); }
    catch (e) { toast('Gagal mengaktifkan', e.message, 'danger'); } finally { setBusy(false); }
  }
  const yn = (arr, key, i, yes, no) => <div className="cpx-yn" role="radiogroup">{[[true, yes], [false, no]].map(([v, l]) =>
    <button key={l} role="radio" aria-checked={arr[i] === v} className={arr[i] === v ? `on ${v === (key === 'inclusion') ? 'ok' : 'bad'}` : ''} onClick={() => set({ [key]: arr.map((x, j) => (j === i ? v : x)) })}>{l}</button>)}</div>;
  return <Modal title={<><Route size={17} /> Aktivasi {p.name}</>} onClose={() => setWiz(null)} wide footer={<>
    {wiz.step > 0 && <button className="btn" onClick={() => set({ step: wiz.step - 1 })}>Kembali</button>}
    {wiz.step < 3 ? <button className="btn primary" disabled={!answered} onClick={() => set({ step: wiz.step + 1 })}>Lanjut</button>
      : <button className="btn primary" disabled={busy || (fail.length > 0 && wiz.override_reason.trim().length < 10)} onClick={submit}>{busy ? 'Mengaktifkan…' : fail.length ? 'Aktifkan dengan pengecualian' : 'Aktifkan pathway'}</button>}</>}>
    <ol className="cpx-steps">{steps.map((s, i) => <li key={s} className={i === wiz.step ? 'on' : i < wiz.step ? 'ok' : ''}><span>{i < wiz.step ? <Check size={12} /> : i + 1}</span>{s}</li>)}</ol>
    {wiz.step === 0 && <div className="cpx-wz">
      <p>ICD-10 pemicu: <b>{p.icd10_codes.join(', ')}</b> · {p.code} v{p.version} · target LOS {p.target_los} hari{p.source_ref ? ` · ${p.source_ref}` : ''}</p>
      {dx.length ? <ul className="cpx-dx">{dx.map(x => { const hit = p.icd10_codes.some(c => String(x.code).toUpperCase().startsWith(c)); return <li key={x.code + x.rank} className={hit ? 'hit' : ''}>
        {hit ? <CheckCircle2 size={15} /> : <CircleDashed size={15} />}<b>{x.code}</b> {x.display}<small>{x.rank === 'primary' ? 'utama' : 'sekunder'}</small></li>; })}</ul>
        : <p className="nc-callout warn"><AlertTriangle size={15} /> Episode belum memiliki diagnosa.</p>}
      {!p.match && <p className="nc-callout warn"><AlertTriangle size={15} /> Diagnosa episode tidak cocok dengan ICD pemicu. Aktivasi tetap bisa dilakukan dengan alasan klinis (tercatat sebagai variance).</p>}
    </div>}
    {wiz.step === 1 && <div className="cpx-wz">{p.inclusion.length ? p.inclusion.map((x, i) => <div key={i} className="cpx-crit"><span>{x.text}</span>{yn(wiz.inclusion, 'inclusion', i, 'Terpenuhi', 'Tidak')}</div>)
      : <p className="muted">Pathway ini tidak memiliki kriteria inklusi tambahan.</p>}</div>}
    {wiz.step === 2 && <div className="cpx-wz">{p.exclusion.length ? p.exclusion.map((x, i) => <div key={i} className="cpx-crit"><span>{x.text}</span>{yn(wiz.exclusion, 'exclusion', i, 'Ada', 'Tidak ada')}</div>)
      : <p className="muted">Pathway ini tidak memiliki kriteria eksklusi.</p>}</div>}
    {wiz.step === 3 && <div className="cpx-wz">
      {fail.length ? <div className="nc-callout warn"><b>Pasien belum memenuhi kriteria:</b><ul>{fail.map(f => <li key={f}>{f}</li>)}</ul></div>
        : <p className="nc-callout good"><CheckCircle2 size={15} /> Pasien memenuhi seluruh kriteria kelayakan.</p>}
      {fail.length > 0 && <label className="cpx-f">Alasan klinis aktivasi dengan pengecualian (min. 10 karakter)<textarea rows={3} value={wiz.override_reason} onChange={e => set({ override_reason: e.target.value })} /></label>}
      <label className="cpx-f">Catatan aktivasi (opsional)<input value={wiz.reason} onChange={e => set({ reason: e.target.value })} placeholder="mis. hasil diskusi DPJP & tim" /></label>
      <p className="small muted">Jadwal aktivitas dihitung dari waktu masuk pasien dan saat aktivasi. Aktivitas yang sudah ada buktinya di RME langsung tercatat selesai.</p>
    </div>}
  </Modal>;
}

/* ---------- Aksi tugas / pathway ---------- */
function ActModal({ act, doctor, toast, onClose, onDone }) {
  const { type, ep, task } = act;
  const late = task?.due_at && new Date(task.due_at) < new Date();
  const [f, setF] = useState({ note: '', reason: '', late_reason: '', category: '', kind: task ? 'tidak_dilakukan' : 'tambahan', followup: '' });
  const [busy, setBusy] = useState(false);
  const [force, setForce] = useState(null);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  async function send(extra = {}) {
    setBusy(true);
    const body = type === 'review' ? { action: 'review', variance_id: task.id, note: f.note } : { action: type, task_id: task?.id, ...f, ...extra };
    try { await api(`/api/cws/encounter-pathways/${ep.id}`, 'POST', body);
      toast({ done: 'Aktivitas dicatat selesai', na: 'Ditandai tidak berlaku', variance: 'Variance dicatat', reopen: 'Aktivitas dibuka kembali', review: 'Variance ditinjau', complete: 'Pathway dituntaskan', stop: 'Pasien keluar dari pathway' }[type]); onDone(); }
    catch (e) { if (e.data?.code === 'CP-OPEN') setForce(e.message); else toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const cats = <div className="cpx-f"><span>Kategori penyebab</span><div className="cpx-cats">{Object.entries(VAR_CAT).map(([k, l]) =>
    <button key={k} type="button" className={f.category === k ? 'on' : ''} onClick={() => set('category', k)}>{l}</button>)}</div></div>;
  const title = { done: 'Konfirmasi aktivitas selesai', na: 'Aktivitas tidak berlaku', variance: 'Catat variance', reopen: 'Buka kembali aktivitas', review: 'Tinjau variance', complete: 'Tuntaskan pathway', stop: 'Keluar dari pathway' }[type];
  const ok = { done: !late || !f.late_reason || f.category, na: f.reason.trim(), variance: f.category && f.reason.trim(), reopen: true, review: true, complete: true, stop: f.category && f.reason.trim() }[type];
  return <Modal title={title} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button>
    {force ? <button className="btn danger" disabled={busy} onClick={() => send({ force: true })}>Tetap tuntaskan</button>
      : <button className={`btn ${type === 'stop' ? 'danger' : 'primary'}`} disabled={busy || !ok} onClick={() => send()}>{busy ? 'Menyimpan…' : 'Simpan'}</button>}</>}>
    {task && type !== 'review' && <p className="cpx-mtask"><b>{task.activity}</b><small>{PROFS[task.profession]} · {KINDS[task.kind]?.[0]}{task.planned_at ? ` · target ${when(task.planned_at)}` : ''}</small></p>}
    {type === 'done' && <>
      {EVIDENCE[task.evidence]?.tab && <p className="cpx-note">Aktivitas ini biasanya tercatat otomatis dari <b>{EVIDENCE[task.evidence].label}</b>. Konfirmasi manual hanya bila dokumentasi ada di luar RME.</p>}
      <label className="cpx-f">Catatan (opsional)<input value={f.note} onChange={e => set('note', e.target.value)} /></label>
      {late && <><p className="small warn-txt">Aktivitas melewati batas waktu. Bila ada penyebab, catat agar tercatat sebagai variance keterlambatan.</p>
        <label className="cpx-f">Penyebab keterlambatan (opsional)<input value={f.late_reason} onChange={e => set('late_reason', e.target.value)} /></label>{f.late_reason && cats}</>}
    </>}
    {type === 'na' && <>{task.kind === 'required' && <p className="small muted">Aktivitas wajib — hanya DPJP/dokter yang dapat menyatakan tidak berlaku.</p>}
      <label className="cpx-f">Alasan klinis<textarea rows={3} value={f.reason} onChange={e => set('reason', e.target.value)} placeholder="mis. pasien sudah diperiksa HbA1c 1 bulan terakhir" /></label></>}
    {type === 'variance' && <>{cats}
      <label className="cpx-f">Jenis<select value={f.kind} onChange={e => set('kind', e.target.value)}>{(task ? ['tidak_dilakukan', 'terlambat', 'lainnya'] : ['tambahan', 'lainnya']).map(k => <option key={k} value={k}>{VAR_KIND[k]}</option>)}</select></label>
      <label className="cpx-f">Penyebab<textarea rows={3} value={f.reason} onChange={e => set('reason', e.target.value)} /></label>
      <label className="cpx-f">Tindak lanjut (opsional)<input value={f.followup} onChange={e => set('followup', e.target.value)} /></label></>}
    {type === 'reopen' && <p>Status aktivitas dikembalikan menjadi <b>menunggu</b>. Catatan sebelumnya dihapus dari tugas ini (jejak tetap di log audit).</p>}
    {type === 'review' && <><p className="cpx-mtask"><b>{VAR_KIND[task.kind]}</b><small>{task.reason}</small></p>
      <label className="cpx-f">Catatan tinjauan (opsional)<input value={f.note} onChange={e => set('note', e.target.value)} /></label></>}
    {type === 'complete' && <><p>Pathway <b>{ep.name}</b> ditandai tuntas. Aktivitas yang belum jatuh tempo akan dibatalkan.</p>
      <ul className="cpx-sum"><li>Progres <b>{ep.metrics.progress}%</b></li><li>Kepatuhan <b>{pct(ep.metrics.compliance)}</b></li><li>Terlambat <b>{ep.metrics.overdue}</b></li></ul>
      {force && <p className="nc-callout warn"><AlertTriangle size={15} /> {force}</p>}</>}
    {type === 'stop' && <><p className="small muted">Keluar pathway dicatat sebagai variance dan dilaporkan pada dashboard mutu.</p>{cats}
      <label className="cpx-f">Alasan klinis<textarea rows={3} value={f.reason} onChange={e => set('reason', e.target.value)} placeholder="mis. komplikasi KAD, pindah ICU" /></label></>}
    {!doctor && ['complete', 'stop'].includes(type) && <p className="small warn-txt">Keputusan ini oleh DPJP.</p>}
  </Modal>;
}
