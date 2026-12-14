'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, MapPin, ShieldAlert, ShieldPlus, Clock, AlertTriangle, CheckCircle2, CircleStop, Ban, History, Info, Scissors, ChevronLeft, ChevronRight, ArrowDownToLine, ClipboardCheck, ListChecks } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { DynForm, BundleMeter, TypeChip, Pill, TYPE_ICON, PHASE_LABEL, CAND, SEV, fmtD, fmtDT, nowLocal, pct, answerHighlights, isVisible } from './common';

/* Tab EHR "Pengkajian PPI" (Blueprint PPI Integrated bab 9.1–9.3): satu tempat bagi PPA ruangan untuk
   mencatat pemasangan/pelepasan alat, monitoring harian & bundle, serta melihat kandidat HAIs pasien ini.
   Nilai klinis (TTV, lab, kultur, antibiotik, data operasi) tidak diketik ulang — diambil dari modul sumber. */
export default function EhrPpi({ id, toast }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [edit, setEdit] = useState(null); // { mode:'start'|'monitor'|'view', ... }
  const [closeEp, setCloseEp] = useState(null);
  const load = useCallback(() => api(`/api/ppi/encounters/${id}`, 'GET', undefined, { background: true }).then(x => { setD(x); setErr(null); }).catch(setErr), [id]);
  useEffect(() => { load(); }, [load]);
  const forms = d?.forms || {};
  const active = useMemo(() => (d?.episodes || []).filter(e => e.status === 'ACTIVE'), [d]);
  const closed = useMemo(() => (d?.episodes || []).filter(e => e.status !== 'ACTIVE'), [d]);
  if (err) return <div className="card ppi-empty"><AlertTriangle size={18} /> {err.message}</div>;
  if (!d) return <div className="card ppi-empty">Memuat pengkajian PPI…</div>;
  const W = d.canWrite;
  const loc = d.location;
  const monsOf = epId => d.monitoring.filter(m => m.episode_id === epId);
  const candsOf = epId => d.candidates.filter(c => c.episode_id === epId);

  return (
    <div className="ppi-ehr">
      <div className="ppi-ctx card">
        <span><MapPin size={15} aria-hidden="true" /> {loc ? `${loc.ward} · ${loc.room || ''} · Bed ${loc.bed}` : 'Belum ditempatkan di bed'}</span>
        {loc?.isolation && <Pill tone="danger"><ShieldAlert size={13} aria-hidden="true" /> Isolasi {String(loc.isolation).toLowerCase()}{loc.negative_pressure ? ' · tekanan negatif' : ''}</Pill>}
        <span className="ppi-ctx-r">{active.length} surveilans aktif · {d.candidates.filter(c => ['OPEN', 'PENDING_EVIDENCE'].includes(c.status)).length} kandidat menunggu validasi</span>
      </div>

      <Catalog d={d} forms={forms} active={active} W={W} onStart={t => setEdit({ mode: 'start', type: t })}
        onMonitor={ep => setEdit({ mode: 'monitor', ep, phase: 'daily', date: d.today })} />

      {active.length > 0 && <h3 className="ppi-sec-h"><ListChecks size={16} aria-hidden="true" /> Surveilans aktif <small>{active.length}</small></h3>}
      <div className="ppi-eps">
        {active.map(ep => <EpisodeCard key={ep.id} ep={ep} forms={forms[ep.type_code] || {}} mons={monsOf(ep.id)} cands={candsOf(ep.id)} W={W}
          onPhase={(ph, date) => setEdit({ mode: 'monitor', ep, phase: ph, date: date || d.today })} onView={m => setEdit({ mode: 'view', ep, m })} onClose={() => setCloseEp(ep)} today={d.today} />)}
      </div>

      {closed.length > 0 && (
        <details className="card ppi-closed">
          <summary><History size={15} aria-hidden="true" /> Riwayat surveilans ({closed.length})</summary>
          <div className="ppi-eps">{closed.map(ep => <EpisodeCard key={ep.id} ep={ep} forms={forms[ep.type_code] || {}} mons={monsOf(ep.id)} cands={candsOf(ep.id)} onView={m => setEdit({ mode: 'view', ep, m })} today={d.today} />)}</div>
        </details>
      )}

      {edit && <Editor d={d} edit={edit} forms={forms} id={id} toast={toast} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
      {closeEp && <CloseModal ep={closeEp} id={id} toast={toast} onClose={() => setCloseEp(null)} onDone={() => { setCloseEp(null); load(); }} />}
    </div>
  );
}

/* Katalog 6 jenis surveilans HAIs (urutan tetap): status per jenis + aksi berikutnya, agar alur Pasang → Monitoring → Lepas sistematis */
function Catalog({ d, forms, active, W, onStart, onMonitor }) {
  const types = d.types.filter(t => t.active !== false && (t.code === 'IDO' || (t.phases || []).includes('insert'))).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0));
  const count = (code, ph) => (forms[code]?.[ph]?.items || []).filter(i => i.b).length;
  const jump = ep => document.getElementById(`ppi-ep-${ep.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  const running = types.filter(t => active.some(e => e.type_code === t.code)).length;
  return (
    <section className="card ppi-cat">
      <header className="ppi-cat-h">
        <div><h3><ShieldPlus size={17} aria-hidden="true" /> Surveilans HAIs pasien ini</h3>
          <small>{running} dari {types.length} jenis sedang dipantau · catat saat alat <b>benar-benar dipasang</b>, bukan saat order</small></div>
        <ol className="ppi-flow" aria-label="Alur surveilans">
          <li><b>1</b> Pasang / mulai</li><li><b>2</b> Monitoring harian & bundle</li><li><b>3</b> Lepas / selesai</li>
        </ol>
      </header>
      <div className="ppi-cat-grid">
        {types.map((t, i) => {
          const I = TYPE_ICON[t.code] || ShieldPlus;
          const eps = active.filter(e => e.type_code === t.code);
          const ep = eps[0];
          const ido = t.code === 'IDO';
          const can = W && forms[t.code]?.insert && (t.code === 'PHLEB' || !ep) && !ido;
          const nb = count(t.code, 'insert'), nd = count(t.code, ido ? 'daily' : 'daily');
          const pending = eps.filter(e => (e.phases || []).includes('daily') && !e.today_done);
          return (
            <article key={t.code} className={`ppi-cat-c ${ep ? 'on' : ''}`} style={{ '--c': t.color }}>
              <div className="ppi-cat-top">
                <span className="ppi-cat-ic"><I size={19} aria-hidden="true" /></span>
                <div className="ppi-cat-t"><small>{String(i + 1).padStart(2, '0')} · {t.short}</small><b>{t.name}</b></div>
              </div>
              <div className="ppi-cat-st">
                {ep ? <>
                  <Pill tone="info">{eps.length > 1 ? `${eps.length} aktif` : ido ? `Pasca operasi hari ke-${ep.days}` : `Aktif · hari ke-${ep.days}${t.max_days ? `/${t.max_days}` : ''}`}</Pill>
                  {pending.length > 0 ? <Pill tone="warn"><Clock size={12} aria-hidden="true" /> Monitoring hari ini belum</Pill> : (ep.phases || []).includes('daily') && <Pill tone="ok"><CheckCircle2 size={12} aria-hidden="true" /> Monitoring hari ini</Pill>}
                </> : ido ? <Pill>Otomatis dari IBS</Pill> : <Pill>Belum dipantau</Pill>}
              </div>
              <p className="ppi-cat-d">{ido ? 'Episode IDO dibuat otomatis dari kamar operasi setelah Sign Out; lanjutkan monitoring luka di sini.' : t.description}</p>
              <ul className="ppi-cat-m">
                {!ido && nb > 0 && <li><ClipboardCheck size={13} aria-hidden="true" /> Bundle pemasangan {nb} elemen</li>}
                {nd > 0 && <li><ListChecks size={13} aria-hidden="true" /> Monitoring harian {nd} elemen</li>}
                {t.max_days && <li><Clock size={13} aria-hidden="true" /> Evaluasi indikasi setelah {t.max_days} hari</li>}
              </ul>
              <div className="ppi-cat-a">
                {ep && pending[0] && W && <button type="button" className="btn sm primary" onClick={() => onMonitor(pending[0])}>Isi monitoring</button>}
                {ep && <button type="button" className="btn sm" onClick={() => jump(ep)}><ArrowDownToLine size={14} aria-hidden="true" /> Lihat episode</button>}
                {can && <button type="button" className={`btn sm ${ep ? '' : 'primary'}`} onClick={() => onStart(t)}><Plus size={14} aria-hidden="true" /> {ep ? `${t.start_label} lagi` : t.start_label}</button>}
                {!ep && ido && <span className="ppi-cat-note"><Scissors size={13} aria-hidden="true" /> Tidak perlu dimulai manual</span>}
              </div>
            </article>);
        })}
      </div>
    </section>
  );
}

function EpisodeCard({ ep, forms, mons, cands, W, onPhase, onView, onClose, today }) {
  const days = Number(ep.days);
  const over = ep.max_days && ep.status === 'ACTIVE' && days > ep.max_days;
  const p = pct(ep.bundle_met, ep.bundle_eligible);
  const daily = mons.filter(m => m.phase === 'daily');
  // Grid hari: dari mulai s.d. hari ini/selesai (maks 30 hari terakhir)
  const grid = useMemo(() => {
    const start = new Date(new Date(ep.start_at).toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }));
    const n = Math.min(30, Math.max(1, days));
    const first = new Date(start); first.setDate(first.getDate() + Math.max(0, days - n));
    return Array.from({ length: n }, (_, i) => { const x = new Date(first); x.setDate(x.getDate() + i); const k = x.toISOString().slice(0, 10); return { k, m: daily.find(m => m.obs_date === k), c: cands.some(c => c.event_date === k) }; });
  }, [ep.start_at, days, daily, cands]);
  const phases = (ep.phases || []).filter(ph => ph !== 'insert' && forms[ph]);
  const insert = mons.find(m => m.phase === 'insert');
  return (
    <article id={`ppi-ep-${ep.id}`} className={`ppi-ep ${ep.status !== 'ACTIVE' ? 'closed' : ''}`} style={{ '--c': ep.color }}>
      <header>
        <TypeChip code={ep.type_code} label={ep.short} color={ep.color} />
        <span className="ppi-ep-day">{ep.type_code === 'IDO' ? `Pasca operasi hari ke-${days}` : `Hari ke-${days}`}{ep.max_days ? ` / maks ${ep.max_days}` : ''}</span>
        {over && <Pill tone="danger"><AlertTriangle size={12} aria-hidden="true" /> Lewat batas — evaluasi indikasi</Pill>}
        {ep.status === 'ACTIVE' && phases.includes('daily') && (ep.today_done ? <Pill tone="ok"><CheckCircle2 size={12} aria-hidden="true" /> Monitoring hari ini</Pill> : <Pill tone="warn"><Clock size={12} aria-hidden="true" /> Belum dimonitor hari ini</Pill>)}
        {ep.status !== 'ACTIVE' && <Pill>{ep.status === 'CLOSED' ? 'Selesai' : 'Dibatalkan'}</Pill>}
      </header>
      <div className="ppi-ep-meta">
        <span>{ep.start_label}: <b>{fmtDT(ep.start_at)}</b></span>
        {ep.end_at && <span>{ep.end_label}: <b>{fmtDT(ep.end_at)}</b></span>}
        {ep.followup_until && <span>Follow-up s.d. <b>{fmtD(ep.followup_until)}</b></span>}
        {ep.detail?.lokasi && <span>Lokasi: <b>{ep.detail.lokasi}</b></span>}
        {ep.detail?.case_number && <span>Kasus IBS: <b>{ep.detail.case_number}</b></span>}
        <span>Bundle: <b className={p == null ? '' : p >= 85 ? 'ppi-ok' : 'ppi-bad'}>{p == null ? '—' : `${p}%`}</b> <small>({ep.bundle_met}/{ep.bundle_eligible})</small></span>
      </div>
      {phases.includes('daily') && (
        <div className="ppi-grid" aria-label="Riwayat monitoring harian">
          {grid.map(g => <button key={g.k} type="button" title={`${fmtD(g.k)}${g.m ? ' · tercatat' : ' · belum tercatat'}${g.c ? ' · kandidat' : ''}`}
            className={`${g.m ? 'done' : g.k === today ? 'today' : 'miss'} ${g.c ? 'cand' : ''}`} onClick={() => g.m ? onView(g.m) : W && ep.status === 'ACTIVE' && onPhase('daily', g.k)} aria-label={fmtD(g.k)}>{Number(g.k.slice(8))}</button>)}
        </div>)}
      {cands.length > 0 && (
        <ul className="ppi-cands">{cands.map(c => <li key={c.id}><Pill tone={SEV[c.severity]}>{c.rule_code}</Pill> <span>{c.rule_name || c.rule_code}</span> <Pill tone={CAND[c.status][1]}>{CAND[c.status][0]}</Pill>{c.classification && <small> · {c.classification}</small>}</li>)}</ul>)}
      <footer>
        {insert && <button type="button" className="btn ghost sm" onClick={() => onView(insert)}>Lihat pemasangan</button>}
        {mons.filter(m => m.phase !== 'daily' && m.phase !== 'insert').map(m => <button key={m.id} type="button" className="btn ghost sm" onClick={() => onView(m)}>{PHASE_LABEL[m.phase]}</button>)}
        {W && ep.status === 'ACTIVE' && phases.map(ph => <button key={ph} type="button" className={`btn sm ${ph === 'daily' && !ep.today_done ? 'primary' : ''}`} onClick={() => onPhase(ph)}>
          {ph === 'daily' ? (ep.today_done ? 'Ubah monitoring hari ini' : 'Isi monitoring hari ini') : `${mons.some(m => m.phase === ph) ? 'Ubah' : 'Isi'} ${PHASE_LABEL[ph].toLowerCase()}`}</button>)}
        {W && ep.status === 'ACTIVE' && ep.type_code !== 'IDO' && <button type="button" className="btn sm ghost" onClick={onClose}><CircleStop size={14} aria-hidden="true" /> {ep.end_label}</button>}
      </footer>
    </article>
  );
}

function Editor({ d, edit, forms, id, toast, onClose, onDone }) {
  const view = edit.mode === 'view';
  const phase = edit.mode === 'start' ? 'insert' : view ? edit.m.phase : edit.phase;
  const type = edit.mode === 'start' ? edit.type.code : edit.ep.type_code;
  const form = view ? { items: forms[type]?.[phase]?.version === edit.m.version ? forms[type][phase].items : forms[type]?.[phase]?.items, title: forms[type]?.[phase]?.title } : forms[type]?.[phase];
  const [date, setDate] = useState(edit.date || d.today);
  // Fase non-harian (pra/durante) = satu catatan per episode; harian = per tanggal
  const existing = !view && edit.mode === 'monitor' ? d.monitoring.find(m => m.episode_id === edit.ep.id && m.phase === phase && (phase !== 'daily' || m.obs_date === date)) : null;
  const pre = edit.mode === 'start' ? d.startPrefill[type] : edit.mode === 'monitor' && date === d.today ? d.prefill[edit.ep.id]?.[phase] : null;
  const [ans, setAns] = useState(() => view ? edit.m.answers : existing ? existing.answers : { ...(pre?.ans || {}) });
  const auto = view ? edit.m.auto : existing ? existing.auto : pre?.auto || {};
  useEffect(() => { if (edit.mode === 'monitor' && phase === 'daily') setAns(existing ? existing.answers : { ...(pre?.ans || {}) }); }, [date]); // eslint-disable-line react-hooks/exhaustive-deps
  const [start, setStart] = useState(nowLocal());
  const [note, setNote] = useState(existing?.note || '');
  const [busy, setBusy] = useState(false);
  const [retract, setRetract] = useState(null);
  async function save() {
    setBusy(true);
    try {
      const keep = Object.fromEntries(Object.entries(auto || {}).filter(([k]) => pre?.ans?.[k] !== undefined && JSON.stringify(pre.ans[k]) === JSON.stringify(ans[k])));
      const r = edit.mode === 'start'
        ? await api(`/api/ppi/encounters/${id}`, 'POST', { action: 'start', type, start_at: start, answers: ans, auto: keep, note })
        : await api(`/api/ppi/encounters/${id}`, 'POST', { action: 'monitor', episode_id: edit.ep.id, phase, obs_date: phase === 'daily' ? date : existing?.obs_date || d.today, answers: ans, auto: keep, note });
      toast(edit.mode === 'start' ? 'Surveilans dimulai' : 'Monitoring tersimpan', r.candidates?.length ? `Terdeteksi kandidat: ${r.candidates.join(', ')} — diteruskan ke IPCN untuk validasi.` : r.bundle?.eligible ? `Kepatuhan bundle ${r.bundle.met}/${r.bundle.eligible}` : '', r.candidates?.length ? 'warn' : 'ok');
      onDone();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); } finally { setBusy(false); }
  }
  async function doRetract() {
    setBusy(true);
    try { await api(`/api/ppi/encounters/${id}`, 'POST', { action: 'retract', monitoring_id: edit.m.id, reason: retract }); toast('Catatan ditandai salah input', '', 'ok'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const title = edit.mode === 'start' ? `${edit.type.start_label} — ${edit.type.short}` : `${PHASE_LABEL[phase]} — ${(edit.ep.short)}${view ? ` · ${fmtD(edit.m.obs_date)}` : ''}`;
  if (!form) return <Modal title={title} onClose={onClose}><p className="muted">Form belum aktif. Hubungi Komite PPI.</p></Modal>;
  const hl = view ? answerHighlights(form.items, ans) : [];
  if (!view) return <Wizard {...{ d, edit, form, phase, title, ans, setAns, auto, date, setDate, existing, start, setStart, note, setNote, busy, save, onClose }} />;
  return (
    <Modal title={title} onClose={onClose} wide footer={d.canWrite && edit.ep.status !== 'CANCELLED' ? (retract == null
      ? <><button className="btn ghost" onClick={() => setRetract('')}><Ban size={14} aria-hidden="true" /> Tandai salah input</button><button className="btn" onClick={onClose}>Tutup</button></>
      : <><input className="field" placeholder="Alasan koreksi (wajib)" value={retract} onChange={e => setRetract(e.target.value)} /><button className="btn danger" disabled={busy || retract.trim().length < 5} onClick={doRetract}>Simpan koreksi</button></>) : undefined}>
      <div className="ppi-editor">
        <p className="ppi-formtitle">{form.title}<small> · dicatat {edit.m.author_name || '—'} {fmtDT(edit.m.updated_at || edit.m.created_at)} · form v{edit.m.version}</small></p>
        {hl.length > 0 && <div className="ppi-hl">{hl.map(([t, l]) => <Pill key={l} tone={t === 'bad' ? 'warn' : 'danger'}>{t === 'bad' ? 'Tidak patuh: ' : ''}{l}</Pill>)}</div>}
        <DynForm items={form.items} ans={ans} setAns={setAns} auto={auto} readOnly />
        {edit.m.note && <p className="ppi-hint">Catatan: {edit.m.note}</p>}
      </div>
    </Modal>
  );
}

/* Form bertahap (v0.85.2): langkah dibentuk dinamis dari kelompok item form (Alat / Kondisi / Elemen bundle / Gejala …)
   + langkah Tinjau. Setiap langkah menampilkan progres; item bundle & gejala positif dirangkum sebelum disimpan. */
const filled = v => v != null && v !== '' && !(Array.isArray(v) && !v.length);
function Wizard({ d, edit, form, phase, title, ans, setAns, auto, date, setDate, existing, start, setStart, note, setNote, busy, save, onClose }) {
  const steps = useMemo(() => {
    const g = [];
    for (const it of form.items || []) { const k = it.g || 'Data'; let x = g.find(y => y.g === k); if (!x) g.push(x = { g: k, items: [] }); x.items.push(it); }
    return g.map(x => ({ ...x, bundle: x.items.some(i => i.b) }));
  }, [form]);
  const [i, setI] = useState(0);
  const last = steps.length; // indeks langkah Tinjau
  const stat = st => { const v = st.items.filter(it => isVisible(it, ans)); return { n: v.length, done: v.filter(it => filled(ans[it.k])).length, miss: v.filter(it => !filled(ans[it.k])) }; };
  const all = steps.map(stat);
  const missTotal = all.reduce((t, x) => t + x.miss.length, 0);
  const hl = answerHighlights(form.items, ans);
  const autoN = Object.keys(auto || {}).length;
  const go = n => { setI(n); setTimeout(() => document.querySelector('.ppi-wz-body')?.scrollTo?.({ top: 0 }), 0); };
  const T = edit.mode === 'start' ? edit.type : edit.ep;
  const I = TYPE_ICON[T.type_code || T.code] || ShieldPlus;
  return (
    <Modal title={<span className="ppi-wz-title" style={{ '--c': T.color }}><I size={18} aria-hidden="true" /> {title}</span>} onClose={onClose} wide
      footer={<><BundleMeter items={form.items} ans={ans} compact />
        {i > 0 ? <button className="btn ghost" onClick={() => go(i - 1)}><ChevronLeft size={15} aria-hidden="true" /> Sebelumnya</button> : <button className="btn ghost" onClick={onClose}>Batal</button>}
        {i < last ? <button className="btn primary" onClick={() => go(i + 1)}>Lanjut <ChevronRight size={15} aria-hidden="true" /></button>
          : <button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : edit.mode === 'start' ? 'Simpan & mulai surveilans' : 'Simpan monitoring'}</button>}</>}>
      <div className="ppi-wz">
        <ol className="ppi-wz-steps" aria-label="Langkah pengisian">
          {[...steps, { g: 'Tinjau & simpan', review: true }].map((st, k) => {
            const x = all[k]; const ok = x && x.n && x.done === x.n;
            return <li key={st.g} className={`${k === i ? 'on' : ''} ${ok ? 'ok' : ''} ${k < i ? 'past' : ''}`}>
              <button type="button" onClick={() => go(k)} aria-current={k === i ? 'step' : undefined}>
                <b>{ok ? <CheckCircle2 size={14} aria-hidden="true" /> : k + 1}</b><span>{st.g}{x && <small>{x.done}/{x.n}</small>}</span></button></li>;
          })}
        </ol>
        <div className="ppi-wz-mob"><span>Langkah {i + 1} dari {last + 1} · <b>{i < last ? steps[i].g : 'Tinjau & simpan'}</b></span><i><em style={{ width: `${((i + 1) / (last + 1)) * 100}%` }} /></i></div>
        <div className="ppi-wz-body">
          {i === 0 && <div className="ppi-wz-head">
            <p className="ppi-formtitle">{form.title}</p>
            {edit.mode === 'start' && <label className="ppi-when">Waktu pelaksanaan<input type="datetime-local" className="field" value={start} max={nowLocal()} onChange={e => setStart(e.target.value)} /></label>}
            {edit.mode === 'monitor' && phase === 'daily' && <label className="ppi-when">Tanggal observasi<input type="date" className="field" value={date} max={d.today} onChange={e => setDate(e.target.value)} />
              {existing && <small>Mengubah catatan tanggal ini (jejak perubahan tersimpan).</small>}</label>}
            {autoN > 0 && <p className="ppi-hint"><Info size={14} aria-hidden="true" /> {autoN} item bertanda <em className="ppi-auto">Otomatis</em> diambil dari TTV, lab/kultur, resep, diagnosa atau IBS. Periksa & koreksi bila perlu.</p>}
          </div>}
          {i < last && <section className={`ppi-wz-sec ${steps[i].bundle ? 'bundle' : ''}`}>
            <header><h4>{steps[i].g}</h4><small>{steps[i].bundle ? 'Pilih Ya bila dilakukan, Tidak bila tidak dilakukan, N/A bila tidak relevan' : `${all[i].done} dari ${all[i].n} terisi`}</small></header>
            <DynForm items={steps[i].items} ans={ans} setAns={setAns} auto={auto} hideLegend />
          </section>}
          {i === last && <section className="ppi-wz-rev">
            <BundleMeter items={form.items} ans={ans} />
            <ul className="ppi-wz-sum">{steps.map((st, k) => { const x = all[k]; return (
              <li key={st.g} className={x.miss.length ? 'warn' : 'ok'}>
                <button type="button" onClick={() => go(k)}><span>{x.miss.length ? <AlertTriangle size={15} aria-hidden="true" /> : <CheckCircle2 size={15} aria-hidden="true" />} <b>{st.g}</b></span><small>{x.done}/{x.n} terisi{x.miss.length ? ' · ubah' : ''}</small></button>
                {x.miss.length > 0 && <p>Belum diisi: {x.miss.map(m => m.l).join('; ')}</p>}
              </li>); })}</ul>
            {hl.length > 0 && <div className="ppi-hl"><small>Perlu perhatian:</small>{hl.map(([t, l]) => <Pill key={l} tone={t === 'bad' ? 'warn' : 'danger'}>{t === 'bad' ? 'Tidak patuh: ' : 'Positif: '}{l}</Pill>)}</div>}
            {missTotal > 0 && <p className="ppi-hint"><Info size={14} aria-hidden="true" /> {missTotal} item belum diisi tetap dapat disimpan, namun elemen bundle kosong tidak dihitung dalam kepatuhan.</p>}
            <label className="ppi-note">Catatan<textarea className="field" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} placeholder="Opsional — kondisi khusus, alasan tidak patuh" /></label>
          </section>}
        </div>
      </div>
    </Modal>
  );
}

function CloseModal({ ep, id, toast, onClose, onDone }) {
  const [mode, setMode] = useState('close');
  const [end, setEnd] = useState(nowLocal());
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function go() {
    setBusy(true);
    try { await api(`/api/ppi/encounters/${id}`, 'POST', { action: 'close', episode_id: ep.id, end_at: end, reason, cancel: mode === 'cancel' }); toast(mode === 'cancel' ? 'Episode dibatalkan' : `${ep.end_label} tercatat`, '', 'ok'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title={`${ep.end_label} — ${ep.short}`} onClose={onClose} footer={<><button className="btn ghost" onClick={onClose}>Batal</button><button className={`btn ${mode === 'cancel' ? 'danger' : 'primary'}`} disabled={busy} onClick={go}>Simpan</button></>}>
      <div className="ppi-editor">
        <div className="seg" role="tablist"><button className={mode === 'close' ? 'on' : ''} onClick={() => setMode('close')}>{ep.end_label}</button><button className={mode === 'cancel' ? 'on' : ''} onClick={() => setMode('cancel')}>Batalkan (salah input)</button></div>
        {mode === 'close' && <label className="ppi-when">Waktu<input type="datetime-local" className="field" value={end} max={nowLocal()} onChange={e => setEnd(e.target.value)} /></label>}
        <label className="ppi-note">{mode === 'cancel' ? 'Alasan pembatalan (wajib)' : 'Alasan / keterangan'}<input className="field" value={reason} maxLength={300} onChange={e => setReason(e.target.value)} placeholder={mode === 'cancel' ? 'mis. salah pasien' : 'mis. tidak ada indikasi lagi'} /></label>
        <p className="ppi-hint"><Info size={14} aria-hidden="true" /> Hari pemakaian alat dihitung sampai waktu ini dan menjadi denominator indikator.</p>
      </div>
    </Modal>
  );
}
