'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, MapPin, ShieldAlert, ShieldPlus, Clock, AlertTriangle, CheckCircle2, CircleStop, Ban, History, Info, Scissors } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { DynForm, BundleMeter, TypeChip, Pill, TYPE_ICON, PHASE_LABEL, CAND, SEV, fmtD, fmtDT, nowLocal, pct, answerHighlights } from './common';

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
  const startable = d.types.filter(t => t.kind !== 'PROCEDURE' && forms[t.code]?.insert && (t.code === 'PHLEB' || !active.some(e => e.type_code === t.code)));

  return (
    <div className="ppi-ehr">
      <div className="ppi-ctx card">
        <span><MapPin size={15} aria-hidden="true" /> {loc ? `${loc.ward} · ${loc.room || ''} · Bed ${loc.bed}` : 'Belum ditempatkan di bed'}</span>
        {loc?.isolation && <Pill tone="danger"><ShieldAlert size={13} aria-hidden="true" /> Isolasi {String(loc.isolation).toLowerCase()}{loc.negative_pressure ? ' · tekanan negatif' : ''}</Pill>}
        <span className="ppi-ctx-r">{active.length} surveilans aktif · {d.candidates.filter(c => ['OPEN', 'PENDING_EVIDENCE'].includes(c.status)).length} kandidat menunggu validasi</span>
      </div>

      {active.length === 0 && <div className="card ppi-empty"><ShieldPlus size={18} aria-hidden="true" /> Belum ada alat/kondisi dalam surveilans. Catat saat alat <b>benar-benar dipasang</b> (bukan saat order).</div>}
      <div className="ppi-eps">
        {active.map(ep => <EpisodeCard key={ep.id} ep={ep} forms={forms[ep.type_code] || {}} mons={monsOf(ep.id)} cands={candsOf(ep.id)} W={W}
          onPhase={(ph, date) => setEdit({ mode: 'monitor', ep, phase: ph, date: date || d.today })} onView={m => setEdit({ mode: 'view', ep, m })} onClose={() => setCloseEp(ep)} today={d.today} />)}
      </div>

      {W && (
        <section className="card ppi-start">
          <h3><Plus size={16} aria-hidden="true" /> Mulai surveilans</h3>
          <div className="ppi-start-grid">
            {startable.map(t => { const I = TYPE_ICON[t.code] || ShieldPlus; return (
              <button key={t.code} type="button" className="ppi-start-btn" style={{ '--c': t.color }} onClick={() => setEdit({ mode: 'start', type: t })}>
                <I size={20} aria-hidden="true" /><b>{t.start_label}</b><small>{t.short}</small>
              </button>); })}
            <div className="ppi-start-btn info" style={{ '--c': '#2563eb' }}><Scissors size={20} aria-hidden="true" /><b>IDO otomatis</b><small>Episode dibuat dari kamar operasi (IBS) setelah Sign Out</small></div>
          </div>
        </section>
      )}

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
    <article className={`ppi-ep ${ep.status !== 'ACTIVE' ? 'closed' : ''}`} style={{ '--c': ep.color }}>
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
  return (
    <Modal title={title} onClose={onClose} wide footer={view ? (d.canWrite && edit.ep.status !== 'CANCELLED' ? (retract == null
      ? <><button className="btn ghost" onClick={() => setRetract('')}><Ban size={14} aria-hidden="true" /> Tandai salah input</button><button className="btn" onClick={onClose}>Tutup</button></>
      : <><input className="field" placeholder="Alasan koreksi (wajib)" value={retract} onChange={e => setRetract(e.target.value)} /><button className="btn danger" disabled={busy || retract.trim().length < 5} onClick={doRetract}>Simpan koreksi</button></>) : undefined)
      : <><BundleMeter items={form.items} ans={ans} compact /><button className="btn ghost" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
      <div className="ppi-editor">
        <p className="ppi-formtitle">{form.title}{view && <small> · dicatat {edit.m.author_name || '—'} {fmtDT(edit.m.updated_at || edit.m.created_at)} · form v{edit.m.version}</small>}</p>
        {!view && edit.mode === 'start' && (
          <label className="ppi-when">Waktu pelaksanaan<input type="datetime-local" className="field" value={start} max={nowLocal()} onChange={e => setStart(e.target.value)} /></label>)}
        {!view && edit.mode === 'monitor' && phase === 'daily' && (
          <label className="ppi-when">Tanggal observasi<input type="date" className="field" value={date} max={d.today} onChange={e => setDate(e.target.value)} />
            {existing && <small>Mengubah catatan tanggal ini (jejak perubahan tersimpan).</small>}</label>)}
        {!view && Object.keys(auto || {}).length > 0 && <p className="ppi-hint"><Info size={14} aria-hidden="true" /> Item bertanda <em className="ppi-auto">Otomatis</em> diambil dari TTV, lab/kultur, resep, diagnosa atau IBS. Periksa & koreksi bila perlu.</p>}
        {hl.length > 0 && <div className="ppi-hl">{hl.map(([t, l]) => <Pill key={l} tone={t === 'bad' ? 'warn' : 'danger'}>{t === 'bad' ? 'Tidak patuh: ' : ''}{l}</Pill>)}</div>}
        <DynForm items={form.items} ans={ans} setAns={setAns} auto={auto} readOnly={view} />
        {!view && <label className="ppi-note">Catatan<textarea className="field" rows={2} maxLength={1000} value={note} onChange={e => setNote(e.target.value)} /></label>}
        {view && edit.m.note && <p className="ppi-hint">Catatan: {edit.m.note}</p>}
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
