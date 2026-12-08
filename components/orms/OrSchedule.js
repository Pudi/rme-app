'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, BellRing, CalendarClock, ChartColumn, ChevronLeft, ChevronRight, ClipboardList, ExternalLink, Eye, EyeOff, Gauge, Plus, RefreshCw, Search, Settings, ShieldAlert, Timer } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime } from '@/lib/realtime-client';
import { EVENT, CASE_STATUS, STAGES } from '@/lib/orms-const';
import { CasePill, ReqPill, UrgPill, SrcPill, Lat, ScheduleModal, URGENCY, DESTINATION, SOURCE, ANESTHESIA, fmt, hm, dmy, today, mins } from './common';

/* Jadwal Operasi (Instalasi Bedah Sentral) — menu tersendiri: Command Center, Antrean terpusat, Planner kamar (Gantt), Kamar, Mutu. */
const TABS = [['center', 'Command Center', Gauge], ['queue', 'Antrean', ClipboardList], ['plan', 'Planner Kamar', CalendarClock], ['quality', 'Mutu', ChartColumn], ['rooms', 'Kamar', Settings]];
const ROOM_STATE = { IN_PROCEDURE: ['Operasi berlangsung', 'bad'], IN_OR: ['Pasien di kamar', 'warn'], SIGNED_IN: ['Anestesi / Sign In', 'warn'], SIGNED_OUT: ['Sign Out', 'warn'], TURNOVER: ['Turnover', 'info'], READY: ['Siap', 'ok'], IDLE: ['Kosong', 'mute'], MAINTENANCE: ['Maintenance', 'mute'] };
const STEP_IDX = { PLANNED: 2, CONFIRMED: 2, PREPARATION: 3, IN_OR: 4, SIGNED_IN: 5, IN_PROCEDURE: 6, SIGNED_OUT: 8, RECOVERY: 8, COMPLETED: 10, CANCELLED: -1, ABORTED: -1 };
const addDay = (d, n) => { const x = new Date(`${d}T12:00:00+07:00`); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }); };
const mask = (n, on) => (on ? String(n || '').split(/\s+/).filter(Boolean).map(w => `${w[0]}.`).join('') : n);

export default function OrSchedule({ initialTab = '', initialDay = '' }) {
  const toast = useToast();
  const roomRight = useCan('svc.ibs.jadwal.room');
  const [tab, setTab] = useState(TABS.some(t => t[0] === initialTab) ? initialTab : 'center');
  const [day, setDay] = useState(initialDay || today());
  const [b, setB] = useState(null);
  const [err, setErr] = useState(null);
  const [priv, setPriv] = useState(false);
  const [modal, setModal] = useState(null);
  const load = useCallback(bg => api(`/api/orms?view=board&day=${day}`, 'GET', undefined, { background: !!bg }).then(x => { setB(x); setErr(null); }).catch(setErr), [day]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['orms', 'ehr'], () => { if (!document.hidden) load(true); }, { wait: 900 });
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) load(true); }, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => { try { setPriv(localStorage.getItem('orms.privacy') === '1'); } catch { /* abaikan */ } }, []);
  const togglePriv = () => { setPriv(v => { try { localStorage.setItem('orms.privacy', v ? '0' : '1'); } catch { /* abaikan */ } return !v; }); };
  const go = t => { setTab(t); try { history.replaceState(null, '', `/operasi?tab=${t}`); } catch { /* abaikan */ } };
  const ctx = { b, day, setDay, priv, toast, reload: () => load(true), setModal, go };
  return (
    <div className="or-page">
      <header className="or-hero">
        <span className="or-orb a" aria-hidden="true" /><span className="or-orb b" aria-hidden="true" />
        <div className="or-hero-top">
          <span className="or-hero-ic" aria-hidden="true"><CalendarClock size={22} /></span>
          <div className="or-hero-t"><small>Instalasi Bedah Sentral</small><h2>Jadwal Operasi</h2><span>{dmy(`${day}T12:00:00+07:00`)}{b ? ` · ${b.kpi.total} case · ${b.kpi.waiting} antrean` : ''}</span></div>
          <div className="or-hero-a">
            <button className="or-hbtn" onClick={togglePriv} title={priv ? 'Tampilkan nama pasien' : 'Mode privasi (inisial)'} aria-pressed={priv}>{priv ? <EyeOff size={16} /> : <Eye size={16} />}<span>{priv ? 'Privasi' : 'Nama'}</span></button>
            <button className="or-hbtn" onClick={() => load()} aria-label="Muat ulang"><RefreshCw size={16} /></button>
          </div>
        </div>
        <nav className="or-nav" aria-label="Menu jadwal operasi">{TABS.filter(([k]) => k !== 'rooms' || roomRight.read).map(([k, l, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}><I size={15} aria-hidden="true" /><span className="or-nav-l">{l}</span>
          {k === 'queue' && b?.kpi.waiting > 0 && <em>{b.kpi.waiting}</em>}{k === 'center' && b?.alerts.length > 0 && <em className="warn">{b.alerts.length}</em>}</button>)}</nav>
      </header>
      {err && <p className="nc-callout warn"><AlertTriangle size={16} /> {err.message}</p>}
      {!b && !err && <div className="dc-skel"><span style={{ height: 90 }} /><span style={{ height: 200 }} /><span style={{ height: 260 }} /></div>}
      {b && tab === 'center' && <Center {...ctx} />}
      {b && tab === 'queue' && <Queue {...ctx} />}
      {b && tab === 'plan' && <Planner {...ctx} />}
      {b && tab === 'quality' && <Quality />}
      {b && tab === 'rooms' && <Rooms rooms={b.rooms} can={{ write: b.can.room }} reload={() => load(true)} toast={toast} />}
      {modal?.t === 'schedule' && <ScheduleModal request={modal.request} kase={modal.kase} preset={modal.preset} rooms={b.rooms} canOverride={b.can.override} onClose={() => setModal(null)} onDone={() => { setModal(null); load(true); }} />}
      {modal?.t === 'case' && <CaseModal k={modal.k} b={b} priv={priv} setModal={setModal} onClose={() => setModal(null)} />}
      {modal?.t === 'slot' && <SlotModal {...modal} b={b} priv={priv} setModal={setModal} onClose={() => setModal(null)} />}
      {modal?.t === 'triage' && <TriageModal {...modal} toast={toast} onClose={() => setModal(null)} onDone={() => { setModal(null); load(true); }} />}
    </div>
  );
}

/* ---------- Command Center ---------- */
function Center({ b, priv, setModal, go }) {
  const K = [['total', 'Case hari ini', CalendarClock], ['waiting', 'Antrean', ClipboardList, 'queue'], ['ready', 'Siap', null], ['in_or', 'Di kamar', null], ['pacu', 'PACU', null], ['done', 'Selesai', null], ['delay', 'Terlambat', Timer], ['emergency', 'Cito', ShieldAlert]];
  const live = b.cases.filter(k => !['CANCELLED'].includes(k.status));
  return <div className="or-cc">
    <div className="or-kpis">{K.map(([k, l, I, to]) => <button key={k} type="button" className={`or-kpi k-${k}${b.kpi[k] && ['delay', 'emergency'].includes(k) ? ' hot' : ''}`} onClick={to ? () => go(to) : undefined} disabled={!to}><b>{b.kpi[k]}</b><span>{l}</span></button>)}</div>
    <div className="or-cc-grid">
      <section className="or-box">
        <h3><Gauge size={16} aria-hidden="true" /> Status kamar</h3>
        <div className="or-rooms">{b.roomState.map(r => { const [lbl, tone] = ROOM_STATE[r.state] || [r.state, 'mute']; const k = b.cases.find(x => x.case_id === (r.current || r.next)?.case_id); return (
          <button key={r.code} type="button" className={`or-room s-${tone}`} onClick={() => k && setModal({ t: 'case', k })} disabled={!k}>
            <div className="or-room-h"><b>{r.code}</b><span className={`dc-pill ${tone}`}>{lbl}</span></div>
            <small>{r.name}</small>
            {k ? <div className="or-room-c"><span>{r.current ? 'Sekarang' : 'Berikutnya'} · {hm(k.scheduled_start)}</span><b>{mask(k.patient_name, priv)}</b><small>{k.procedures.map(p => p.name).join(' + ')}</small></div> : <div className="or-room-c muted">Tidak ada case berikutnya</div>}
            <div className="or-util" title="Utilisasi terjadwal"><i style={{ width: `${r.util}%` }} /><span>{r.cases} case · {r.util}%</span></div>
          </button>); })}
          <div className="or-room pacu"><div className="or-room-h"><b>PACU</b><span className="dc-pill info">{b.pacu.occupied} pasien</span></div><small>Ruang pemulihan</small></div>
        </div>
      </section>
      <section className="or-box or-alerts"><h3><BellRing size={16} aria-hidden="true" /> Peringatan</h3>
        {b.alerts.length ? <ul>{b.alerts.map((a, i) => <li key={i} className={a.level}><AlertTriangle size={14} aria-hidden="true" /><span>{a.text}</span>
          {a.case_id && <button className="btn sm" onClick={() => setModal({ t: 'case', k: b.cases.find(k => k.case_id === a.case_id) })}>Lihat</button>}
          {a.request_id && <button className="btn sm" onClick={() => go('queue')}>Antrean</button>}</li>)}</ul> : <p className="muted or-calm">✓ Tidak ada peringatan aktif.</p>}
        <h3 className="or-mt2"><Activity size={16} aria-hidden="true" /> Event langsung</h3>
        {b.events.length ? <ol className="or-live">{b.events.slice(0, 12).map((e, i) => <li key={i}><time>{hm(e.occurred_at)}</time><span><b>{e.room_code}</b> {EVENT[e.event_type] || e.event_type}<small> · {e.number}</small></span></li>)}</ol> : <p className="muted">Belum ada event hari ini.</p>}
      </section>
    </div>
    <section className="or-box"><h3><CalendarClock size={16} aria-hidden="true" /> Daftar operasi</h3>
      {live.length ? <div className="or-clist">{live.map(k => <CaseRow key={k.case_id} k={k} priv={priv} onClick={() => setModal({ t: 'case', k })} />)}</div>
        : <p className="muted">Belum ada operasi terjadwal pada tanggal ini. Jadwalkan dari tab Antrean atau Planner.</p>}
    </section>
  </div>;
}
function MiniRoad({ status }) {
  const idx = STEP_IDX[status] ?? 0;
  return <span className={`or-mini ${idx < 0 ? 'stop' : ''}`} aria-label={`Tahap ${Math.max(0, idx)} dari ${STAGES.length}`}>{STAGES.map(([k], i) => <i key={k} className={i < idx ? 'd' : i === idx ? 'c' : ''} />)}</span>;
}
function CaseRow({ k, priv, onClick }) {
  return <button type="button" className={`or-crow${k.late ? ' late' : ''}`} onClick={onClick}>
    <span className="or-crow-t"><b>{hm(k.scheduled_start)}</b><small>{k.room_code}</small></span>
    <span className="or-crow-m"><span className="or-crow-p"><b>{mask(k.patient_name, priv)}</b><small>{k.mrn}</small><UrgPill u={k.urgency} short /></span>
      <span className="or-crow-x">{k.procedures.map(p => p.name).join(' + ')} {k.procedures.filter(p => p.laterality !== 'NA').map(p => <Lat key={p.procedure_id} v={p.laterality} />)}</span>
      <MiniRoad status={k.status} /></span>
    <span className="or-crow-s"><CasePill s={k.status} />{['CONFIRMED', 'PREPARATION'].includes(k.status) && <span className={`or-rbar ${k.readiness.ready ? 'ok' : ''}`} title={k.readiness.missing.join(', ')}><i style={{ width: `${k.readiness.pct}%` }} />{k.readiness.done}/{k.readiness.total}</span>}
      {k.delay > 15 && <small className="or-late">+{k.delay} mnt</small>}</span>
  </button>;
}

/* ---------- Antrean terpusat ---------- */
function Queue({ b, priv, setModal, toast }) {
  const [f, setF] = useState({ status: 'open', source: '', urgency: '', q: '' });
  const [rows, setRows] = useState(null);
  const load = useCallback(() => { const p = new URLSearchParams({ view: 'queue', ...f }); api(`/api/orms?${p}`, 'GET', undefined, { background: true }).then(r => setRows(r.rows)).catch(e => toast('Gagal memuat', e.message, 'warn')); }, [f, toast]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load, b]);
  const set = (k, v) => setF(x => ({ ...x, [k]: x[k] === v && k !== 'q' && k !== 'status' ? '' : v }));
  return <div className="or-q">
    <div className="or-filters">
      <div className="field kp-search or-search"><Search size={16} aria-hidden="true" /><input value={f.q} onChange={e => setF({ ...f, q: e.target.value })} placeholder="Cari nama, RM, no. permintaan, tindakan…" aria-label="Cari antrean" /></div>
      <div className="or-chips" role="group" aria-label="Status">{[['open', 'Aktif'], ['clarify', 'Klarifikasi'], ['closed', 'Riwayat']].map(([k, l]) => <button key={k} className={f.status === k ? 'on' : ''} onClick={() => set('status', k)}>{l}</button>)}</div>
      <div className="or-chips" role="group" aria-label="Asal">{Object.keys(SOURCE).map(k => <button key={k} className={f.source === k ? 'on' : ''} onClick={() => set('source', k)}>{k}</button>)}</div>
      <div className="or-chips" role="group" aria-label="Urgensi">{Object.entries(URGENCY).map(([k, v]) => <button key={k} className={f.urgency === k ? `on ${k.toLowerCase()}` : ''} onClick={() => set('urgency', k)}>{v.short}</button>)}</div>
    </div>
    <p className="or-hint">Urutan berdasarkan prioritas klinis, target tanggal, lalu waktu permintaan — filter asal tidak mengubah prioritas.</p>
    {!rows ? <div className="dc-skel"><span style={{ height: 120 }} /><span style={{ height: 120 }} /></div> : !rows.length ? <div className="dc-empty"><span aria-hidden="true"><ClipboardList size={26} /></span><b>Antrean kosong</b><p>Permintaan operasi dibuat dokter dari tab Operasi di RME pasien.</p></div>
      : <div className="or-qlist">{rows.map(r => <article key={r.request_id} className={`or-qcard u-${r.urgency.toLowerCase()}`}>
        <header><UrgPill u={r.urgency} /><SrcPill s={r.source} /><ReqPill s={r.status} /><span className="or-code">{r.number}</span><small className="or-wait">{r.wait_h < 24 ? `${r.wait_h} jam` : `${Math.round(r.wait_h / 24)} hari`} menunggu</small></header>
        <div className="or-qcard-b">
          <div><b className="or-qname">{mask(r.patient_name, priv)}</b><small>RM {r.mrn} · {r.source_unit}</small></div>
          <div className="or-qproc">{r.procedures.map((p, i) => <span key={i}>{p.name} <Lat v={p.laterality} /></span>)}<small>{r.diagnosis} · {ANESTHESIA[r.anesthesia_plan]} · {r.est_minutes} mnt{r.operator_name ? ` · ${r.operator_name}` : ''}{r.target_date ? ` · target ${dmy(r.target_date)}` : ''}</small></div>
        </div>
        <div className="or-qready">{r.readiness.map(i => <span key={i.key} className={i.state} title={i.hint}>{i.label.replace(/ \(.*\)/, '')}</span>)}</div>
        {r.status_reason && <p className="or-note warn">{r.status_reason}</p>}
        <footer>
          <Link className="btn sm" href={`/rme/ehr/${r.encounter_id}#ops`}><ExternalLink size={14} aria-hidden="true" /> Detail klinis</Link>
          {b.can.manage && ['SUBMITTED', 'CLARIFICATION'].includes(r.status) && <>
            <button className="btn sm primary" onClick={() => setModal({ t: 'triage', r, decision: 'accept' })}>Terima</button>
            <button className="btn sm" onClick={() => setModal({ t: 'triage', r, decision: 'clarify' })}>Klarifikasi</button>
            <button className="btn sm danger" onClick={() => setModal({ t: 'triage', r, decision: 'reject' })}>Tolak</button></>}
          {b.can.manage && (r.status === 'ACCEPTED' || (r.status === 'SUBMITTED' && r.urgency === 'EMERGENCY')) && <button className="btn sm primary" onClick={() => setModal({ t: 'schedule', request: r })}><CalendarClock size={14} aria-hidden="true" /> Jadwalkan</button>}
        </footer>
      </article>)}</div>}
  </div>;
}
function TriageModal({ r, decision, toast, onClose, onDone }) {
  const [u, setU] = useState(r.urgency); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const T = { accept: 'Terima ke antrean', clarify: 'Minta klarifikasi', reject: 'Tolak permintaan' }[decision];
  const need = decision !== 'accept';
  return <Modal title={`${T} — ${r.number}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className={`btn ${decision === 'reject' ? 'danger' : 'primary'}`} disabled={busy || (need && reason.trim().length < 5)} onClick={async () => {
    setBusy(true); try { await api('/api/orms', 'POST', { action: 'request_triage', request_id: r.request_id, decision, urgency: u, reason }); toast(T, r.number, 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'warn'); } finally { setBusy(false); } }}>{T}</button></>}>
    <p className="or-hint">{r.patient_name} · {r.procedures.map(p => p.name).join(' + ')}</p>
    {decision === 'accept' && <label>Prioritas klinis<div className="or-seg">{Object.entries(URGENCY).map(([k, v]) => <button type="button" key={k} className={u === k ? `on ${k.toLowerCase()}` : ''} onClick={() => setU(k)}>{v.short}</button>)}</div></label>}
    <label>{need ? (decision === 'clarify' ? 'Data yang perlu dilengkapi' : 'Alasan penolakan') : 'Catatan (opsional)'}<textarea rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label>
  </Modal>;
}

/* ---------- Planner kamar (Gantt) ---------- */
function Planner({ b, day, setDay, priv, setModal }) {
  const ors = b.rooms.filter(r => r.kind === 'OR');
  const cases = b.cases.filter(k => k.status !== 'CANCELLED');
  const dayStart = +new Date(`${day}T00:00:00+07:00`);
  const hourOf = t => (+new Date(t) - dayStart) / 3600000;
  const lo = Math.max(0, Math.min(7, ...cases.map(k => Math.floor(hourOf(k.scheduled_start)))));
  const hi = Math.min(24, Math.max(21, ...cases.map(k => Math.ceil(hourOf(k.scheduled_end)))));
  const span = hi - lo;
  const pct = h => `${((h - lo) / span) * 100}%`;
  const nowH = hourOf(Date.now());
  const pending = b.queue.filter(r => r.status === 'ACCEPTED' || (r.status === 'SUBMITTED' && r.urgency === 'EMERGENCY'));
  const wrap = useRef(null);
  // Gantt lebih lebar dari layar ponsel: gulir otomatis ke jam sekarang / case pertama
  const focusH = day === today() ? Math.min(nowH, ...cases.filter(k => !['COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status)).map(k => hourOf(k.scheduled_start))) : cases.length ? Math.min(...cases.map(k => hourOf(k.scheduled_start))) : lo;
  const scrolled = useRef('');
  useEffect(() => { const el = wrap.current; if (!el || scrolled.current === day || el.scrollWidth <= el.clientWidth) return; scrolled.current = day; const g = el.firstElementChild; const lane = g.querySelector('.or-g-room')?.offsetWidth || 110; el.scrollLeft = Math.max(0, ((focusH - lo) / span) * (g.scrollWidth - lane) - (el.clientWidth - lane) / 4); }, [day, focusH, lo, span]);
  const onLane = (e, room) => {
    if (!b.can.manage || e.target.closest('.or-blk')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const h = lo + ((e.clientX - rect.left) / rect.width) * span;
    const q = Math.max(lo, Math.round(h * 4) / 4); const H = Math.floor(q), M = Math.round((q - H) * 60);
    setModal({ t: 'slot', room: room.code, start: `${day}T${String(H).padStart(2, '0')}:${String(M).padStart(2, '0')}`, pending });
  };
  return <div className="or-plan">
    <div className="or-plan-bar">
      <div className="or-day"><button className="icon-btn" aria-label="Hari sebelumnya" onClick={() => setDay(addDay(day, -1))}><ChevronLeft size={18} /></button>
        <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Tanggal" /><button className="icon-btn" aria-label="Hari berikutnya" onClick={() => setDay(addDay(day, 1))}><ChevronRight size={18} /></button>
        {day !== today() && <button className="btn sm" onClick={() => setDay(today())}>Hari ini</button>}</div>
      <div className="or-legend"><span className="l-plan">Terjadwal</span><span className="l-run">Berlangsung</span><span className="l-done">Selesai</span><span className="l-emer">Cito</span><span className="l-turn">Turnover</span></div>
    </div>
    <div className="or-plan-grid">
      <aside className="or-plan-q"><h4>Belum terjadwal <em>{pending.length}</em></h4>
        {pending.length ? pending.map(r => <button key={r.request_id} type="button" className={`or-pq u-${r.urgency.toLowerCase()}`} disabled={!b.can.manage} onClick={() => setModal({ t: 'schedule', request: r })}>
          <span><UrgPill u={r.urgency} short /><SrcPill s={r.source} /></span><b>{mask(r.patient_name, priv)}</b><small>{r.procedures.map(p => p.name).join(' + ')}</small><small>{r.est_minutes} mnt{r.target_date ? ` · ${dmy(r.target_date)}` : ''}</small></button>)
          : <p className="muted">Tidak ada permintaan yang menunggu penjadwalan.</p>}
        {b.can.manage && <p className="or-hint">Klik area kosong pada baris kamar untuk menjadwalkan di jam tersebut.</p>}
      </aside>
      <div className="or-gantt-wrap" ref={wrap}><div className="or-gantt" style={{ '--cols': span }}>
        <div className="or-g-head"><span className="or-g-room" />{Array.from({ length: span }, (_, i) => <span key={i} className="or-g-h">{String(lo + i).padStart(2, '0')}</span>)}</div>
        {ors.map(r => <div key={r.code} className={`or-g-row${r.status !== 'ACTIVE' ? ' off' : ''}`}>
          <span className="or-g-room"><b>{r.code}</b><small>{r.status !== 'ACTIVE' ? (r.status === 'MAINTENANCE' ? 'Maintenance' : 'Nonaktif') : r.specialty}</small></span>
          <div className="or-g-lane" onClick={e => onLane(e, r)} role={b.can.manage ? 'button' : undefined} aria-label={b.can.manage ? `Jadwalkan di ${r.code}` : undefined}>
            {cases.filter(k => k.room_code === r.code).map(k => {
              const s = hourOf(k.scheduled_start), e = hourOf(k.scheduled_end), t = (r.turnover_min || 0) / 60;
              const cls = ['COMPLETED'].includes(k.status) ? 'done' : ['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT'].includes(k.status) ? 'run' : k.status === 'RECOVERY' ? 'rec' : k.status === 'ABORTED' ? 'abort' : 'plan';
              return <span key={k.case_id} className="or-blk-wrap" style={{ left: pct(Math.max(lo, s)), width: `calc(${pct(Math.min(hi, e + t))} - ${pct(Math.max(lo, s))})` }}>
                <button type="button" className={`or-blk ${cls}${k.urgency === 'EMERGENCY' ? ' emer' : ''}${k.late ? ' late' : ''}`} style={{ width: `${((e - s) / (e - s + t)) * 100}%` }} onClick={() => setModal({ t: 'case', k })} title={`${k.number} · ${hm(k.scheduled_start)}–${hm(k.scheduled_end)}`}>
                  <b>{hm(k.scheduled_start)} {mask(k.patient_name, priv)}</b><small>{k.procedures.map(p => p.name).join(' + ')}</small>
                  {k.procedures.length > 1 && <span className="or-blk-sub">{k.procedures.map(p => <i key={p.procedure_id} className={p.status.toLowerCase()} title={p.name} />)}</span>}
                </button>{t > 0 && <i className="or-turn" aria-hidden="true" />}
              </span>;
            })}
            {day === today() && nowH > lo && nowH < hi && <i className="or-now" style={{ left: pct(nowH) }} aria-hidden="true" />}
          </div>
        </div>)}
      </div></div>
    </div>
  </div>;
}
function SlotModal({ room, start, pending, b, priv, setModal, onClose }) {
  return <Modal title={`Jadwalkan di ${room} · ${start.slice(11)}`} onClose={onClose}>
    {pending.length ? <div className="or-slot">{pending.map(r => <button key={r.request_id} type="button" className="or-pq" onClick={() => setModal({ t: 'schedule', request: r, preset: { room, start } })}>
      <span><UrgPill u={r.urgency} short /><SrcPill s={r.source} /></span><b>{mask(r.patient_name, priv)}</b><small>{r.procedures.map(p => p.name).join(' + ')} · {r.est_minutes} mnt</small></button>)}</div>
      : <p className="muted">Tidak ada permintaan yang siap dijadwalkan. Permintaan harus diterima (verifikasi) lebih dulu di tab Antrean.</p>}
  </Modal>;
}
function CaseModal({ k, b, priv, setModal, onClose }) {
  const editable = b.can.manage && ['PLANNED', 'CONFIRMED', 'PREPARATION'].includes(k.status);
  return <Modal wide title={<span className="or-mt">{k.number} <CasePill s={k.status} /></span>} onClose={onClose}
    footer={<><button className="btn" onClick={onClose}>Tutup</button>{editable && <button className="btn" onClick={() => setModal({ t: 'schedule', kase: k })}><CalendarClock size={15} aria-hidden="true" /> Ubah jadwal</button>}
      <Link className="btn primary" href={`/rme/ehr/${k.encounter_id}#ops`}><ExternalLink size={15} aria-hidden="true" /> Buka perjalanan operasi</Link></>}>
    <div className="or-cm-h"><UrgPill u={k.urgency} /><b>{mask(k.patient_name, priv)}</b><small>RM {k.mrn}</small><MiniRoad status={k.status} /></div>
    <div className="or-kvs">
      <div className="or-kv"><span>Kamar & waktu</span><b>{k.room_code} · {hm(k.scheduled_start)}–{hm(k.scheduled_end)} ({mins(k.scheduled_start, k.scheduled_end)} mnt)</b></div>
      <div className="or-kv"><span>Anestesi</span><b>{ANESTHESIA[k.anesthesia_type] || k.anesthesia_type}{k.anesthesiologist_name ? ` · ${k.anesthesiologist_name}` : ''}</b></div>
      <div className="or-kv"><span>Tujuan</span><b>{DESTINATION[k.destination]}</b></div>
      {k.times?.in_or && <div className="or-kv"><span>Aktual</span><b>Masuk {hm(k.times.in_or)}{k.times.first_incision ? ` · insisi ${hm(k.times.first_incision)}` : ''}{k.times.out_or ? ` · keluar ${hm(k.times.out_or)}` : ''}</b></div>}
    </div>
    <ul className="or-procs">{k.procedures.map(p => <li key={p.procedure_id}><span className="or-seq">{p.seq}</span><div><b>{p.name}</b><small>{[p.specialty, p.operator_name].filter(Boolean).join(' · ')}</small></div><Lat v={p.laterality} /></li>)}</ul>
    {['CONFIRMED', 'PREPARATION'].includes(k.status) && <div className={`or-note ${k.readiness.ready ? 'ok' : 'warn'}`}>{k.readiness.ready ? '✓ Semua item kritis persiapan lengkap.' : `Belum lengkap: ${k.readiness.missing.join(', ')}`}</div>}
    <div className="or-cm-cl">{['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'].map(p => { const c = k.checklists.find(x => x.phase === p); return <span key={p} className={c?.status === 'DONE' ? 'ok' : ''}>{c?.status === 'DONE' ? '✓' : '○'} {p.replace('_', ' ')}</span>; })}</div>
  </Modal>;
}

/* ---------- Mutu (agregat 30 hari) ---------- */
function Quality() {
  const [q, setQ] = useState(null);
  useEffect(() => { api('/api/orms?view=quality', 'GET', undefined, { background: true }).then(setQ).catch(() => setQ({})); }, []);
  if (!q) return <div className="dc-skel"><span style={{ height: 160 }} /></div>;
  const I = [['volume', 'Volume case', q.volume, ''], ['first_ontime_pct', 'First case on-time', q.first_ontime_pct, '%', `${q.first_ontime}/${q.first_n} case pertama`], ['cancel_pct', 'Pembatalan / penghentian', q.cancel_pct, '%', `${q.cancelled}/${q.scheduled} terjadwal`],
    ['who_pct', 'Kepatuhan WHO checklist', q.who_pct, '%', `${q.who_full}/${q.completed} case selesai`], ['report_pct', 'Laporan operasi ditandatangani', q.report_pct, '%', `${q.proc_signed}/${q.proc_done} prosedur`], ['req_to_sched_h', 'Request → jadwal', q.req_to_sched_h, ' jam', 'rata-rata']];
  return <div className="or-qual">
    <p className="or-hint">Periode 30 hari terakhir · agregat tanpa data individu. Definisi operasional & target ditetapkan komite mutu setelah baseline.</p>
    <div className="or-qgrid">{I.map(([k, l, v, u, sub]) => <div key={k} className="or-qi"><span>{l}</span><b>{v ?? '—'}{v != null ? u : ''}</b>{sub && <small>{sub}</small>}{u === '%' && v != null && <i style={{ '--w': `${v}%` }} />}</div>)}</div>
  </div>;
}

/* ---------- Master kamar ---------- */
function Rooms({ rooms, can, reload, toast }) {
  const [ed, setEd] = useState(null);
  return <div className="or-rlist">
    {can.write && <button className="btn primary sm" onClick={() => setEd({ code: '', name: '', kind: 'OR', specialty: '', open_time: '07:00', close_time: '21:00', turnover_min: 30, emergency_ready: false, status: 'ACTIVE', note: '', sort: 50, _new: true })}><Plus size={15} aria-hidden="true" /> Kamar</button>}
    {rooms.map(r => <article key={r.code} className={`or-rcard s-${r.status.toLowerCase()}`}><header><b>{r.code}</b><span>{r.name}</span><span className={`dc-pill ${r.status === 'ACTIVE' ? 'ok' : r.status === 'MAINTENANCE' ? 'warn' : 'mute'}`}>{r.status === 'ACTIVE' ? 'Aktif' : r.status === 'MAINTENANCE' ? 'Maintenance' : 'Nonaktif'}</span></header>
      <small>{r.kind === 'PACU' ? 'Ruang pemulihan' : r.specialty} · {String(r.open_time).slice(0, 5)}–{String(r.close_time).slice(0, 5)}{r.kind === 'OR' ? ` · turnover ${r.turnover_min} mnt` : ''}{r.emergency_ready ? ' · siap cito' : ''}</small>
      {r.note && <small className="muted">{r.note}</small>}
      {can.write && <button className="btn sm" onClick={() => setEd({ ...r, open_time: String(r.open_time).slice(0, 5), close_time: String(r.close_time).slice(0, 5) })}>Ubah</button>}</article>)}
    {ed && <Modal title={ed._new ? 'Kamar baru' : `Ubah ${ed.code}`} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={async () => { try { await api('/api/orms', 'POST', { action: 'room_save', ...ed }); toast('Kamar disimpan', ed.code, 'ok'); setEd(null); reload(); } catch (e) { toast('Gagal', e.message, 'warn'); } }}>Simpan</button></>}>
      <div className="or-grid"><label>Kode<input value={ed.code} disabled={!ed._new} onChange={e => setEd({ ...ed, code: e.target.value.toUpperCase() })} /></label><label>Nama<input value={ed.name} onChange={e => setEd({ ...ed, name: e.target.value })} /></label>
        <label>Jenis<select value={ed.kind} onChange={e => setEd({ ...ed, kind: e.target.value })}><option value="OR">Kamar operasi</option><option value="PACU">PACU</option></select></label>
        <label>Status<select value={ed.status} onChange={e => setEd({ ...ed, status: e.target.value })}><option value="ACTIVE">Aktif</option><option value="MAINTENANCE">Maintenance</option><option value="INACTIVE">Nonaktif</option></select></label>
        <label>Buka<input type="time" value={ed.open_time} onChange={e => setEd({ ...ed, open_time: e.target.value })} /></label><label>Tutup<input type="time" value={ed.close_time} onChange={e => setEd({ ...ed, close_time: e.target.value })} /></label>
        <label>Turnover (mnt)<input type="number" value={ed.turnover_min} onChange={e => setEd({ ...ed, turnover_min: e.target.value })} /></label><label>Urutan<input type="number" value={ed.sort} onChange={e => setEd({ ...ed, sort: e.target.value })} /></label></div>
      <label>Peruntukan / KSM<input value={ed.specialty} onChange={e => setEd({ ...ed, specialty: e.target.value })} /></label>
      <label className="or-tick"><input type="checkbox" checked={ed.emergency_ready} onChange={e => setEd({ ...ed, emergency_ready: e.target.checked })} /> Siap untuk case cito</label>
      <label>Catatan<input value={ed.note || ''} onChange={e => setEd({ ...ed, note: e.target.value })} /></label>
    </Modal>}
  </div>;
}
