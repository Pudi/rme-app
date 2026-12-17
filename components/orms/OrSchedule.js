'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, ArrowRight, BedDouble, BellRing, Building2, CalendarClock, ChartColumn, Check, CheckCircle2, ChevronLeft, ChevronRight, CircleDashed, ClipboardList, Clock, DoorOpen, ExternalLink, Eye, EyeOff, Gauge, HeartPulse, Package, MoreHorizontal, MousePointerClick, Plus, RefreshCw, Search, Settings, ShieldAlert, ShieldCheck, Siren, Timer, Wrench, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime } from '@/lib/realtime-client';
import { EVENT, CASE_STATUS, STAGES } from '@/lib/orms-const';
import { CasePill, ReqPill, UrgPill, SrcPill, Lat, ScheduleModal, URGENCY, DESTINATION, SOURCE, ANESTHESIA, fmt, hm, dmy, today, mins } from './common';

/* Jadwal Operasi (Instalasi Bedah Sentral) — menu tersendiri.
   Pola setiap tab sama: [toolbar konteks] → [ringkasan] → [isi utama] (+ panel samping di desktop). Prefix CSS: ox- (v0.66.0) */
const TABS = [['center', 'Command Center', Gauge], ['queue', 'Antrean', ClipboardList], ['plan', 'Planner Kamar', CalendarClock], ['quality', 'Mutu', ChartColumn], ['rooms', 'Kamar', Settings]];
const ROOM_STATE = { IN_PROCEDURE: ['Operasi berlangsung', 'run'], IN_OR: ['Pasien di kamar', 'busy'], SIGNED_IN: ['Anestesi / Sign In', 'busy'], SIGNED_OUT: ['Sign Out — penutupan', 'busy'], TURNOVER: ['Pembersihan / turnover', 'turn'], READY: ['Siap — menunggu pasien', 'ready'], IDLE: ['Kosong', 'idle'], MAINTENANCE: ['Maintenance', 'off'] };
const STEP_IDX = { PLANNED: 2, CONFIRMED: 2, PREPARATION: 3, IN_OR: 4, SIGNED_IN: 5, IN_PROCEDURE: 6, SIGNED_OUT: 8, RECOVERY: 8, COMPLETED: 10, CANCELLED: -1, ABORTED: -1 };
const SCHED = ['PLANNED', 'CONFIRMED', 'PREPARATION'], INROOM = ['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE', 'SIGNED_OUT'];
const FLOW = [['queue', 'Antrean', ClipboardList], ['sched', 'Terjadwal', CalendarClock], ['inroom', 'Di kamar operasi', Activity], ['rec', 'Pemulihan', HeartPulse], ['done', 'Selesai', CheckCircle2]];
const flowOf = s => (SCHED.includes(s) ? 'sched' : INROOM.includes(s) ? 'inroom' : s === 'RECOVERY' ? 'rec' : s === 'COMPLETED' ? 'done' : 'other');
const SLA_H = { EMERGENCY: 1, URGENT: 24, SEMI: 72 };
const addDay = (d, n) => { const x = new Date(`${d}T12:00:00+07:00`); x.setDate(x.getDate() + n); return x.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' }); };
const mask = (n, on) => (on ? String(n || '').split(/\s+/).filter(Boolean).map(w => `${w[0]}.`).join('') : n);
const procText = k => (k.procedures || []).map(p => p.name).join(' + ');
const dur = m => (m == null ? '—' : m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${String(m % 60).padStart(2, '0')} m`);
const waitText = h => (h < 1 ? '< 1 jam' : h < 24 ? `${h} jam` : `${Math.round(h / 24)} hari`);
const t5 = v => String(v || '').slice(0, 5);

export default function OrSchedule({ initialTab = '', initialDay = '' }) {
  const toast = useToast();
  const roomRight = useCan('svc.ibs.jadwal.room');
  const [tab, setTab] = useState(TABS.some(t => t[0] === initialTab) ? initialTab : 'center');
  const [day, setDay] = useState(initialDay || today());
  const [b, setB] = useState(null);
  const [err, setErr] = useState(null);
  const [priv, setPriv] = useState(false);
  const [modal, setModal] = useState(null);
  const [stamp, setStamp] = useState(null);
  const [fac, setFac] = useState(null); // gedung (facility) — null = belum dibaca dari preferensi
  useEffect(() => { let v = ''; try { v = localStorage.getItem('orms.facility') || ''; } catch { /* abaikan */ } setFac(v); }, []);
  const pickFac = v => { setFac(v); try { localStorage.setItem('orms.facility', v); } catch { /* abaikan */ } };
  const load = useCallback(bg => fac === null ? Promise.resolve() : api(`/api/orms?view=board&day=${day}&facility=${encodeURIComponent(fac)}`, 'GET', undefined, { background: !!bg }).then(x => { setB(x); setErr(null); setStamp(new Date()); }).catch(setErr), [day, fac]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['orms', 'ehr'], () => { if (!document.hidden) load(true); }, { wait: 900 });
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) load(true); }, 60000); return () => clearInterval(t); }, [load]);
  useEffect(() => { try { setPriv(localStorage.getItem('orms.privacy') === '1'); } catch { /* abaikan */ } }, []);
  const togglePriv = () => { setPriv(v => { try { localStorage.setItem('orms.privacy', v ? '0' : '1'); } catch { /* abaikan */ } return !v; }); };
  const go = t => { setTab(t); try { history.replaceState(null, '', `/operasi?tab=${t}`); } catch { /* abaikan */ } };
  const ctx = { b, day, setDay, priv, toast, reload: () => load(true), setModal, go };
  const dated = tab === 'center' || tab === 'plan';
  const isToday = day === today();
  return (
    <div className="ox-page">
      <header className="ox-head">
        <div className="ox-head-t">
          <span className="ox-head-ic" aria-hidden="true"><CalendarClock size={22} /></span>
          <div><small>Instalasi Bedah Sentral</small><h2>Jadwal Operasi</h2>
            <span className="ox-live"><i className={err ? 'off' : ''} aria-hidden="true" />{err ? 'Koneksi terputus' : stamp ? `Langsung · diperbarui ${hm(stamp)}` : 'Memuat…'}</span></div>
        </div>
        <div className="ox-head-a">
          {dated && <div className="ox-day" role="group" aria-label="Tanggal jadwal">
            <button type="button" aria-label="Hari sebelumnya" onClick={() => setDay(addDay(day, -1))}><ChevronLeft size={17} /></button>
            <label className="ox-day-l"><span>{isToday ? 'Hari ini' : dmy(`${day}T12:00:00+07:00`).split(',')[0]}</span><b>{dmy(`${day}T12:00:00+07:00`).replace(/^[^,]*,\s*/, '')}</b>
              <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} aria-label="Pilih tanggal" /></label>
            <button type="button" aria-label="Hari berikutnya" onClick={() => setDay(addDay(day, 1))}><ChevronRight size={17} /></button>
            {!isToday && <button type="button" className="ox-day-now" onClick={() => setDay(today())}>Hari ini</button>}
          </div>}
          {b?.facilities?.length > 1 && tab !== 'queue' && <label className="ox-fac" title="Satu ORMS untuk semua gedung — filter tampilan kamar & case"><Building2 size={15} aria-hidden="true" />
            <select value={b.facility || ''} onChange={e => pickFac(e.target.value)} aria-label="Gedung">
              <option value="">Semua gedung</option>{b.facilities.filter(f => f.status === 'ACTIVE').map(f => <option key={f.code} value={f.code}>{f.name}</option>)}</select></label>}
          <button className={`ox-ibtn${priv ? ' on' : ''}`} onClick={togglePriv} title={priv ? 'Tampilkan nama pasien' : 'Mode privasi: tampilkan inisial'} aria-pressed={priv}>{priv ? <EyeOff size={16} /> : <Eye size={16} />}<span>{priv ? 'Inisial' : 'Nama'}</span></button>
          <button className="ox-ibtn" onClick={() => load()} aria-label="Muat ulang" title="Muat ulang"><RefreshCw size={16} /></button>
        </div>
        <nav className="ox-tabs" aria-label="Menu jadwal operasi">{TABS.filter(([k]) => k !== 'rooms' || roomRight.read).map(([k, l, I]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => go(k)} aria-current={tab === k ? 'page' : undefined}>
          <I size={16} aria-hidden="true" /><span className="ox-tab-l">{l}</span>
          {k === 'queue' && b?.kpi.waiting > 0 && <em>{b.kpi.waiting}</em>}{k === 'center' && b?.alerts.length > 0 && <em className="warn">{b.alerts.length}</em>}</button>)}</nav>
      </header>
      {err && <p className="nc-callout warn"><AlertTriangle size={16} /> {err.message}</p>}
      {!b && !err && <div className="dc-skel"><span style={{ height: 96 }} /><span style={{ height: 220 }} /><span style={{ height: 260 }} /></div>}
      {b && tab === 'center' && <Center {...ctx} />}
      {b && tab === 'queue' && <Queue {...ctx} />}
      {b && tab === 'plan' && <Planner {...ctx} />}
      {b && tab === 'quality' && <Quality />}
      {b && tab === 'rooms' && <Rooms rooms={b.rooms} facilities={b.facilities || []} roomState={b.roomState} can={{ write: b.can.room }} reload={() => load(true)} toast={toast} />}
      {modal?.t === 'schedule' && <ScheduleModal request={modal.request} kase={modal.kase} preset={modal.preset} rooms={b.allRooms || b.rooms} canOverride={b.can.override} onClose={() => setModal(null)} onDone={() => { setModal(null); load(true); }} />}
      {modal?.t === 'case' && <CaseModal k={modal.k} b={b} priv={priv} setModal={setModal} onClose={() => setModal(null)} />}
      {modal?.t === 'slot' && <SlotModal {...modal} b={b} priv={priv} setModal={setModal} onClose={() => setModal(null)} />}
      {modal?.t === 'triage' && <TriageModal {...modal} toast={toast} onClose={() => setModal(null)} onDone={() => { setModal(null); load(true); }} />}
    </div>
  );
}

/* Judul seksi seragam: ikon · judul · keterangan · aksi */
function Sec({ icon: I, title, sub, count, action, children, className = '' }) {
  return <section className={`ox-sec ${className}`}>
    <header className="ox-sec-h"><h3>{I && <I size={16} aria-hidden="true" />}{title}{count != null && <em>{count}</em>}</h3>{sub && <small>{sub}</small>}{action && <div className="ox-sec-a">{action}</div>}</header>
    {children}
  </section>;
}
function Empty({ icon: I, title, text, children }) {
  return <div className="ox-empty"><span aria-hidden="true"><I size={22} /></span><b>{title}</b>{text && <p>{text}</p>}{children}</div>;
}

/* ---------- Command Center ---------- */
function Center({ b, day, priv, setModal, go }) {
  const [stage, setStage] = useState('');
  const [allEv, setAllEv] = useState(false);
  const live = b.cases.filter(k => k.status !== 'CANCELLED');
  const count = { queue: b.kpi.waiting, sched: live.filter(k => SCHED.includes(k.status)).length, inroom: live.filter(k => INROOM.includes(k.status)).length, rec: live.filter(k => k.status === 'RECOVERY').length, done: live.filter(k => k.status === 'COMPLETED').length };
  const shown = stage ? live.filter(k => flowOf(k.status) === stage) : live;
  const caseOf = id => b.cases.find(k => k.case_id === id);
  const pacu = live.filter(k => k.status === 'RECOVERY');
  // event berurutan yang sama (jenis + case) digabung agar log tidak berulang
  const events = useMemo(() => b.events.reduce((a, e) => { const p = a[a.length - 1]; if (p && p.event_type === e.event_type && p.number === e.number) p.n += 1; else a.push({ ...e, n: 1 }); return a; }, []), [b.events]);
  const isToday = day === today();
  return <div className="ox-cc">
    <div className="ox-flow" role="group" aria-label="Alur pasien hari ini">
      {FLOW.map(([k, l, I], i) => <button key={k} type="button" className={`ox-flow-s f-${k}${stage === k ? ' on' : ''}${!count[k] ? ' zero' : ''}`} aria-pressed={stage === k}
        onClick={() => (k === 'queue' ? go('queue') : setStage(stage === k ? '' : k))}>
        <span className="ox-flow-ic" aria-hidden="true"><I size={16} /></span><b>{count[k]}</b><span>{l}</span>{k === 'queue' && <ArrowRight size={13} className="ox-flow-go" aria-hidden="true" />}
        {i < FLOW.length - 1 && <i className="ox-flow-arrow" aria-hidden="true" />}
      </button>)}
      <div className="ox-flags">
        <span className={`ox-flag${b.kpi.emergency ? ' bad' : ''}`}><Siren size={14} aria-hidden="true" />{b.kpi.emergency} cito</span>
        <span className={`ox-flag${b.kpi.delay ? ' warn' : ''}`}><Timer size={14} aria-hidden="true" />{b.kpi.delay} terlambat</span>
        <span className="ox-flag"><X size={14} aria-hidden="true" />{b.kpi.cancelled} batal</span>
      </div>
    </div>

    <div className="ox-cc-grid">
      <Sec icon={DoorOpen} title="Kamar operasi" sub={isToday ? 'Status saat ini · klik untuk detail case' : 'Rencana pada tanggal terpilih'}>
        <div className="ox-rooms">
          {b.roomState.map(r => { const [lbl, tone] = ROOM_STATE[r.state] || [r.state, 'idle']; const cur = r.current && caseOf(r.current.case_id); const nxt = r.next && caseOf(r.next.case_id); const k = cur || nxt;
            const el = cur?.times?.in_or ? Math.round((Date.now() - new Date(cur.times.in_or)) / 60000) : null; const plan = cur ? mins(cur.scheduled_start, cur.scheduled_end) : null; const over = el != null && plan && el > plan;
            return <button key={r.code} type="button" className={`ox-room t-${tone}`} onClick={() => k && setModal({ t: 'case', k })} disabled={!k}>
              <span className="ox-room-id"><b>{r.code}</b><small>{!b.facility && r.facility_name ? `${r.facility_name} · ` : ''}{r.specialty || r.name}</small></span>
              <span className="ox-room-st"><i aria-hidden="true" />{lbl}{r.emergency_ready && <em title="Siap untuk case cito">cito</em>}</span>
              <span className="ox-room-c">{cur ? <><b>{mask(cur.patient_name, priv)}</b><small>{procText(cur)}</small>
                {el != null && <span className={`ox-elapsed${over ? ' over' : ''}`}><span className="ox-track"><i style={{ width: `${Math.min(100, (el / (plan || 1)) * 100)}%` }} /></span><small>{dur(el)} / rencana {dur(plan)}</small></span>}</>
                : nxt ? <><small className="ox-next">Berikutnya {hm(nxt.scheduled_start)}</small><b>{mask(nxt.patient_name, priv)}</b><small>{procText(nxt)}</small></>
                  : <small className="muted">{r.cases ? 'Tidak ada case tersisa' : 'Belum ada jadwal'}</small>}</span>
              <span className="ox-room-u" title="Utilisasi jam operasional terjadwal"><span className="ox-ring" style={{ '--p': r.util }}><b>{r.util}%</b></span><small>{r.cases} case</small></span>
            </button>; })}
          <div className="ox-room t-pacu">
            <span className="ox-room-id"><b>PACU</b><small>Pemulihan</small></span>
            <span className="ox-room-st"><i aria-hidden="true" />{pacu.length ? `${pacu.length} pasien dipantau` : 'Kosong'}</span>
            <span className="ox-room-c ox-pacu">{pacu.length ? pacu.map(k => <button key={k.case_id} type="button" onClick={() => setModal({ t: 'case', k })}><b>{mask(k.patient_name, priv)}</b><small>{k.room_code} · {DESTINATION[k.destination] || k.destination}</small></button>) : <small className="muted">Tidak ada pasien pemulihan</small>}</span>
          </div>
        </div>
      </Sec>

      <div className="ox-side">
        <Sec icon={BellRing} title="Perlu tindakan" count={b.alerts.length || null} className="ox-todo">
          {b.alerts.length ? <ul className="ox-alerts">{b.alerts.map((a, i) => <li key={i} className={a.level}>
            <span className="ox-al-ic" aria-hidden="true">{a.level === 'bad' ? <ShieldAlert size={15} /> : <AlertTriangle size={15} />}</span><span>{a.text}</span>
            {a.case_id && <button className="ox-link" onClick={() => setModal({ t: 'case', k: caseOf(a.case_id) })}>Lihat</button>}
            {a.request_id && <button className="ox-link" onClick={() => go('queue')}>Antrean</button>}</li>)}</ul>
            : <div className="ox-calm"><ShieldCheck size={18} aria-hidden="true" /><span><b>Semua aman</b><small>Tidak ada keterlambatan, case belum siap, atau cito tertunda.</small></span></div>}
        </Sec>
        <Sec icon={Activity} title="Aktivitas" sub={events.length ? `${b.events.length} kejadian terbaru` : null}>
          {events.length ? <><ol className="ox-feed">{events.slice(0, allEv ? 25 : 6).map((e, i) => <li key={i}><time>{hm(e.occurred_at)}</time><span><b>{EVENT[e.event_type] || e.event_type}</b>{e.n > 1 && <em>×{e.n}</em>}<small>{e.room_code} · {e.number}{e.actor_name ? ` · ${e.actor_name}` : ''}</small></span></li>)}</ol>
            {events.length > 6 && <button className="ox-more" onClick={() => setAllEv(v => !v)}>{allEv ? 'Ringkas' : `Tampilkan semua (${events.length})`}</button>}</>
            : <p className="muted ox-pad">Belum ada aktivitas pada tanggal ini.</p>}
        </Sec>
      </div>
    </div>

    <Sec icon={CalendarClock} title="Daftar operasi" count={shown.length} sub={stage ? `Filter: ${FLOW.find(f => f[0] === stage)[1]}` : 'Urut jam mulai'}
      action={stage && <button className="ox-link" onClick={() => setStage('')}>Tampilkan semua</button>}>
      {shown.length ? <div className="ox-table" role="table" aria-label="Daftar operasi">
        <div className="ox-tr ox-th" role="row"><span role="columnheader">Jam</span><span role="columnheader">Pasien</span><span role="columnheader">Tindakan</span><span role="columnheader">Tahap</span><span role="columnheader">Status</span></div>
        {shown.map(k => <CaseRow key={k.case_id} k={k} priv={priv} onClick={() => setModal({ t: 'case', k })} />)}
      </div> : <Empty icon={CalendarClock} title={stage ? 'Tidak ada case pada tahap ini' : 'Belum ada operasi terjadwal'} text={stage ? null : 'Jadwalkan permintaan yang sudah diverifikasi dari tab Antrean atau Planner Kamar.'}>
        {!stage && <button className="btn sm" onClick={() => go('plan')}>Buka Planner Kamar</button>}</Empty>}
    </Sec>
  </div>;
}
function MiniRoad({ status }) {
  const idx = STEP_IDX[status] ?? 0;
  return <span className={`or-mini ${idx < 0 ? 'stop' : ''}`} aria-label={`Tahap ${Math.max(0, idx)} dari ${STAGES.length}`}>{STAGES.map(([k], i) => <i key={k} className={i < idx ? 'd' : i === idx ? 'c' : ''} />)}</span>;
}
function CaseRow({ k, priv, onClick }) {
  const idx = STEP_IDX[k.status] ?? 0; const stageLbl = STAGES[Math.min(Math.max(idx, 0), STAGES.length - 1)]?.[1];
  return <button type="button" role="row" className={`ox-tr ox-case u-${k.urgency.toLowerCase()}${k.late ? ' late' : ''}`} onClick={onClick}>
    <span className="ox-c-time" role="cell"><b>{hm(k.scheduled_start)}</b><small>{k.room_code} · {mins(k.scheduled_start, k.scheduled_end)}′</small></span>
    <span className="ox-c-pt" role="cell"><b>{mask(k.patient_name, priv)}</b><small>{k.mrn}</small>{k.urgency !== 'ELECTIVE' && <UrgPill u={k.urgency} short />}</span>
    <span className="ox-c-proc" role="cell"><span>{procText(k)}</span>{k.procedures.filter(p => p.laterality !== 'NA').map(p => <Lat key={p.procedure_id} v={p.laterality} />)}</span>
    <span className="ox-c-stage" role="cell"><MiniRoad status={k.status} /><small>{idx < 0 ? '—' : stageLbl}</small></span>
    <span className="ox-c-st" role="cell"><CasePill s={k.status} />
      {SCHED.includes(k.status) && <span className={`ox-ready${k.readiness.ready ? ' ok' : ''}`} title={k.readiness.ready ? 'Semua item kritis lengkap' : `Belum: ${k.readiness.missing.join(', ')}`}>{k.readiness.ready ? <Check size={12} aria-hidden="true" /> : <CircleDashed size={12} aria-hidden="true" />}{k.readiness.done}/{k.readiness.total} siap</span>}
      {k.kit?.rx > 0 && <span className={`ox-kit${k.kit.gear_total && k.kit.gear_done === k.kit.gear_total ? ' ok' : ''}`} title="Paket operasi dari dokter: instrumen/alat yang sudah disiapkan"><Package size={12} aria-hidden="true" />{k.kit.gear_total ? `${k.kit.gear_done}/${k.kit.gear_total}` : `${k.kit.rx}`}</span>}{k.delay > 15 && <small className="ox-late">+{k.delay} mnt</small>}</span>
  </button>;
}

/* ---------- Antrean terpusat ---------- */
function Queue({ b, priv, setModal, toast }) {
  const [f, setF] = useState({ status: 'open', source: '', urgency: '', q: '' });
  const [rows, setRows] = useState(null);
  const load = useCallback(() => { const p = new URLSearchParams({ view: 'queue', ...f }); api(`/api/orms?${p}`, 'GET', undefined, { background: true }).then(r => setRows(r.rows)).catch(e => toast('Gagal memuat', e.message, 'warn')); }, [f, toast]);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [load, b]);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const groups = useMemo(() => Object.keys(URGENCY).map(u => [u, (rows || []).filter(r => r.urgency === u)]).filter(([, l]) => l.length), [rows]);
  const tally = u => (rows || []).filter(r => r.urgency === u).length;
  const filtered = f.source || f.urgency || f.q;
  return <div className="ox-q">
    <div className="ox-bar">
      <div className="ox-seg" role="tablist" aria-label="Status permintaan">{[['open', 'Aktif'], ['clarify', 'Perlu klarifikasi'], ['closed', 'Riwayat']].map(([k, l]) => <button key={k} role="tab" aria-selected={f.status === k} className={f.status === k ? 'on' : ''} onClick={() => set('status', k)}>{l}</button>)}</div>
      <div className="ox-search"><Search size={16} aria-hidden="true" /><input value={f.q} onChange={e => set('q', e.target.value)} placeholder="Cari pasien, No. RM, nomor, tindakan…" aria-label="Cari antrean" />{f.q && <button aria-label="Hapus pencarian" onClick={() => set('q', '')}><X size={14} /></button>}</div>
      <label className="ox-sel"><span>Asal</span><select value={f.source} onChange={e => set('source', e.target.value)}><option value="">Semua</option>{Object.entries(SOURCE).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}</select></label>
      {filtered && <button className="ox-link" onClick={() => setF(x => ({ ...x, source: '', urgency: '', q: '' }))}>Reset filter</button>}
    </div>
    <div className="ox-urg" role="group" aria-label="Filter prioritas">
      {Object.entries(URGENCY).map(([k, v]) => <button key={k} type="button" className={`u-${k.toLowerCase()}${f.urgency === k ? ' on' : ''}`} aria-pressed={f.urgency === k} onClick={() => set('urgency', f.urgency === k ? '' : k)}>
        <span className="ox-urg-dot" aria-hidden="true" /><span><b>{rows ? (f.urgency && f.urgency !== k ? '–' : tally(k)) : '·'}</b><small>{v.short}</small></span><em>{v.target}</em></button>)}
    </div>
    {!rows ? <div className="dc-skel"><span style={{ height: 150 }} /><span style={{ height: 150 }} /></div>
      : !rows.length ? <Empty icon={ClipboardList} title={filtered ? 'Tidak ada yang cocok' : f.status === 'open' ? 'Antrean kosong' : 'Tidak ada data'} text={f.status === 'open' && !filtered ? 'Permintaan operasi dibuat dokter dari tab Operasi di RME pasien dan akan tampil di sini untuk diverifikasi.' : null} />
        : groups.map(([u, list]) => <Sec key={u} className={`ox-qgroup u-${u.toLowerCase()}`} title={URGENCY[u].label} count={list.length} sub={SLA_H[u] ? `Target dijadwalkan ${URGENCY[u].target}` : 'Dijadwalkan sesuai target tanggal'}>
          <div className="ox-qlist">{list.map(r => <QCard key={r.request_id} r={r} b={b} priv={priv} setModal={setModal} />)}</div>
        </Sec>)}
    <p className="ox-foot">Urutan: prioritas klinis → target tanggal → waktu permintaan. Filter asal tidak mengubah prioritas.</p>
  </div>;
}
function QCard({ r, b, priv, setModal }) {
  const [menu, setMenu] = useState(false);
  const sla = SLA_H[r.urgency]; const pct = sla ? Math.min(100, (r.wait_h / sla) * 100) : 0; const over = sla && r.wait_h >= sla;
  const crit = r.readiness.filter(i => i.state !== 'na'); const ok = crit.filter(i => i.state === 'ok').length; const miss = crit.filter(i => i.state !== 'ok');
  const triage = b.can.manage && ['SUBMITTED', 'CLARIFICATION'].includes(r.status);
  const sched = b.can.manage && (r.status === 'ACCEPTED' || (r.status === 'SUBMITTED' && r.urgency === 'EMERGENCY'));
  return <article className={`ox-qcard u-${r.urgency.toLowerCase()}`}>
    <header><span className="ox-code">{r.number}</span><SrcPill s={r.source} /><ReqPill s={r.status} />
      <span className={`ox-wait${over ? ' over' : ''}`} title={sla ? `Target ${URGENCY[r.urgency].target}` : 'Elektif'}><Clock size={13} aria-hidden="true" />{waitText(r.wait_h)}{sla && <i style={{ '--w': `${pct}%` }} />}</span></header>
    <div className="ox-qc-pt"><b>{mask(r.patient_name, priv)}</b><small>RM {r.mrn} · {r.source_unit}</small></div>
    <div className="ox-qc-proc">{r.procedures.map((p, i) => <span key={i}>{p.name}<Lat v={p.laterality} /></span>)}</div>
    <dl className="ox-qc-meta"><div><dt>Diagnosis</dt><dd>{r.diagnosis || '—'}</dd></div><div><dt>Anestesi</dt><dd>{ANESTHESIA[r.anesthesia_plan]}</dd></div><div><dt>Durasi</dt><dd>{r.est_minutes} mnt</dd></div>
      <div><dt>Operator</dt><dd>{r.operator_name || '—'}</dd></div>{r.target_date && <div><dt>Target</dt><dd>{dmy(r.target_date)}</dd></div>}</dl>
    <div className={`ox-qc-ready${miss.length ? '' : ' ok'}`}>
      <span className="ox-seg-bar" aria-hidden="true">{crit.map(i => <i key={i.key} className={i.state} />)}</span>
      <span><b>Kesiapan {ok}/{crit.length}</b>{miss.length ? <small>Belum: {miss.map(i => i.label.replace(/ \(.*\)/, '')).join(', ')}</small> : <small>Semua dokumen & persiapan lengkap</small>}</span>
    </div>
    {r.status_reason && <p className="ox-note">{r.status_reason}</p>}
    <footer>
      {sched && <button className="btn sm primary" onClick={() => setModal({ t: 'schedule', request: r })}><CalendarClock size={14} aria-hidden="true" /> Jadwalkan</button>}
      {triage && r.status !== 'CLARIFICATION' && !sched && <button className="btn sm primary" onClick={() => setModal({ t: 'triage', r, decision: 'accept' })}><Check size={14} aria-hidden="true" /> Verifikasi & terima</button>}
      {triage && r.status === 'CLARIFICATION' && <button className="btn sm primary" onClick={() => setModal({ t: 'triage', r, decision: 'accept' })}><Check size={14} aria-hidden="true" /> Terima</button>}
      <Link className="btn sm" href={`/rme/ehr/${r.encounter_id}#ops`}><ExternalLink size={14} aria-hidden="true" /> RME pasien</Link>
      {triage && <span className="ox-menu"><button className="icon-btn" aria-label="Aksi lain" aria-expanded={menu} onClick={() => setMenu(v => !v)}><MoreHorizontal size={17} /></button>
        {menu && <span className="ox-menu-l" onMouseLeave={() => setMenu(false)}>
          {sched && <button onClick={() => { setMenu(false); setModal({ t: 'triage', r, decision: 'accept' }); }}>Verifikasi / ubah prioritas</button>}
          <button onClick={() => { setMenu(false); setModal({ t: 'triage', r, decision: 'clarify' }); }}>Minta klarifikasi</button>
          <button className="danger" onClick={() => { setMenu(false); setModal({ t: 'triage', r, decision: 'reject' }); }}>Tolak permintaan</button></span>}</span>}
    </footer>
  </article>;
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
function Planner({ b, day, priv, setModal }) {
  const ors = b.rooms.filter(r => r.kind === 'OR');
  const cases = b.cases.filter(k => k.status !== 'CANCELLED');
  const dayStart = +new Date(`${day}T00:00:00+07:00`);
  const hourOf = t => (+new Date(t) - dayStart) / 3600000;
  const hOf = v => { const [h, m] = String(v || '0:0').split(':').map(Number); return h + (m || 0) / 60; };
  const lo = Math.max(0, Math.min(7, ...cases.map(k => Math.floor(hourOf(k.scheduled_start)))));
  const hi = Math.min(24, Math.max(21, ...cases.map(k => Math.ceil(hourOf(k.scheduled_end)))));
  const span = hi - lo;
  const pct = h => `${((Math.min(hi, Math.max(lo, h)) - lo) / span) * 100}%`;
  const nowH = hourOf(Date.now());
  const pending = b.queue.filter(r => r.status === 'ACCEPTED' || (r.status === 'SUBMITTED' && r.urgency === 'EMERGENCY'));
  const [sel, setSel] = useState(null); // permintaan yang sedang ditempatkan
  const [ghost, setGhost] = useState(null);
  const pick = pending.find(r => r.request_id === sel);
  useEffect(() => { if (sel && !pick) setSel(null); }, [sel, pick]);
  const wrap = useRef(null);
  const focusH = day === today() ? Math.min(nowH, ...cases.filter(k => !['COMPLETED', 'CANCELLED', 'ABORTED'].includes(k.status)).map(k => hourOf(k.scheduled_start))) : cases.length ? Math.min(...cases.map(k => hourOf(k.scheduled_start))) : lo;
  const scrolled = useRef('');
  useEffect(() => { const el = wrap.current; if (!el || scrolled.current === day || el.scrollWidth <= el.clientWidth) return; scrolled.current = day; const g = el.firstElementChild; const lane = g.querySelector('.ox-g-room')?.offsetWidth || 120; el.scrollLeft = Math.max(0, ((focusH - lo) / span) * (g.scrollWidth - lane) - (el.clientWidth - lane) / 4); }, [day, focusH, lo, span]);
  const at = (e, el) => { const rect = el.getBoundingClientRect(); const h = lo + ((e.clientX - rect.left) / rect.width) * span; return Math.max(lo, Math.min(hi - .25, Math.round(h * 4) / 4)); };
  const fmtH = q => `${String(Math.floor(q)).padStart(2, '0')}:${String(Math.round((q % 1) * 60)).padStart(2, '0')}`;
  const onLane = (e, room) => {
    if (!b.can.manage || e.target.closest('.ox-blk')) return;
    const start = `${day}T${fmtH(at(e, e.currentTarget))}`;
    if (pick) setModal({ t: 'schedule', request: pick, preset: { room: room.code, start } });
    else setModal({ t: 'slot', room: room.code, start, pending });
  };
  const roomSum = ors.reduce((a, r) => ({ ...a, [r.code]: b.roomState.find(x => x.code === r.code) }), {});
  return <div className="ox-plan">
    <div className="ox-bar">
      <div className="ox-legend" aria-label="Keterangan warna"><span className="l-plan">Terjadwal</span><span className="l-run">Di kamar</span><span className="l-rec">Pemulihan</span><span className="l-done">Selesai</span><span className="l-emer">Cito</span><span className="l-turn">Turnover</span><span className="l-closed">Di luar jam</span></div>
      {b.can.manage && <span className={`ox-hintpill${pick ? ' on' : ''}`}><MousePointerClick size={14} aria-hidden="true" />{pick ? <>Klik jam kosong untuk menempatkan <b>{mask(pick.patient_name, priv)}</b> ({pick.est_minutes} mnt)<button className="ox-link" onClick={() => setSel(null)}>Batal</button></> : 'Pilih pasien di kiri, lalu klik jam kosong pada kamar'}</span>}
    </div>
    <div className="ox-plan-grid">
      <aside className="ox-pq-box"><h4>Belum terjadwal <em>{pending.length}</em></h4>
        {pending.length ? <div className="ox-pq-list">{pending.map(r => <button key={r.request_id} type="button" className={`ox-pq u-${r.urgency.toLowerCase()}${sel === r.request_id ? ' on' : ''}`} disabled={!b.can.manage} aria-pressed={sel === r.request_id} onClick={() => setSel(sel === r.request_id ? null : r.request_id)}>
          <span className="ox-pq-h"><UrgPill u={r.urgency} short /><SrcPill s={r.source} /><small>{r.est_minutes} mnt</small></span><b>{mask(r.patient_name, priv)}</b><small>{r.procedures.map(p => p.name).join(' + ')}</small>{r.target_date && <small className="ox-pq-t">Target {dmy(r.target_date)}</small>}
          {sel === r.request_id && <span className="ox-pq-sel"><Check size={12} aria-hidden="true" /> Dipilih</span>}</button>)}</div>
          : <Empty icon={CheckCircle2} title="Semua terjadwal" text="Permintaan baru muncul di sini setelah diverifikasi di tab Antrean." />}
      </aside>
      <div className="ox-gantt-wrap" ref={wrap}><div className={`ox-gantt${pick ? ' placing' : ''}`} style={{ '--cols': span }}>
        <div className="ox-g-head"><span className="ox-g-room ox-g-corner">Kamar</span>{Array.from({ length: span }, (_, i) => <span key={i} className={`ox-g-h${day === today() && Math.floor(nowH) === lo + i ? ' now' : ''}`}>{String(lo + i).padStart(2, '0')}.00</span>)}</div>
        {ors.map(r => { const rs = roomSum[r.code]; const off = r.status !== 'ACTIVE'; const oh = hOf(r.open_time), ch = hOf(r.close_time);
          return <div key={r.code} className={`ox-g-row${off ? ' off' : ''}`}>
          <span className="ox-g-room"><b>{r.code}</b><small>{off ? (r.status === 'MAINTENANCE' ? 'Maintenance' : 'Nonaktif') : r.specialty}</small>{rs && !off && <span className="ox-g-util" title="Utilisasi"><i style={{ width: `${rs.util}%` }} /><em>{rs.util}%</em></span>}</span>
          <div className="ox-g-lane" onClick={e => !off && onLane(e, r)} onMouseMove={e => pick && !off && setGhost({ room: r.code, h: at(e, e.currentTarget) })} onMouseLeave={() => setGhost(null)}
            role={b.can.manage && !off ? 'button' : undefined} aria-label={b.can.manage && !off ? `Jadwalkan di ${r.code}` : undefined}>
            {oh > lo && <i className="ox-closed" style={{ left: 0, width: pct(oh) }} aria-hidden="true" />}
            {ch < hi && <i className="ox-closed" style={{ left: pct(ch), right: 0 }} aria-hidden="true" />}
            {cases.filter(k => k.room_code === r.code).map(k => {
              const s = hourOf(k.scheduled_start), e = hourOf(k.scheduled_end), t = (r.turnover_min || 0) / 60;
              const cls = k.status === 'COMPLETED' ? 'done' : INROOM.includes(k.status) ? 'run' : k.status === 'RECOVERY' ? 'rec' : k.status === 'ABORTED' ? 'abort' : 'plan';
              return <span key={k.case_id} className="ox-blk-wrap" style={{ left: pct(s), width: `calc(${pct(e + t)} - ${pct(s)})` }}>
                <button type="button" className={`ox-blk ${cls}${k.urgency === 'EMERGENCY' ? ' emer' : ''}${k.late ? ' late' : ''}`} style={{ width: `${((e - s) / (e - s + t)) * 100}%` }} onClick={() => setModal({ t: 'case', k })} title={`${k.number} · ${hm(k.scheduled_start)}–${hm(k.scheduled_end)} · ${CASE_STATUS[k.status]?.[0] || k.status}`}>
                  <b>{k.urgency === 'EMERGENCY' && <Siren size={11} aria-hidden="true" />}{hm(k.scheduled_start)}–{hm(k.scheduled_end)}</b><span>{mask(k.patient_name, priv)}</span><small>{procText(k)}</small>
                  {k.procedures.length > 1 && <span className="ox-blk-sub">{k.procedures.map(p => <i key={p.procedure_id} className={p.status.toLowerCase()} title={p.name} />)}</span>}
                </button>{t > 0 && <i className="ox-turn" aria-hidden="true" />}
              </span>;
            })}
            {pick && ghost?.room === r.code && <span className="ox-ghost" style={{ left: pct(ghost.h), width: `calc(${pct(ghost.h + pick.est_minutes / 60)} - ${pct(ghost.h)})` }} aria-hidden="true"><b>{fmtH(ghost.h)}</b></span>}
            {day === today() && nowH > lo && nowH < hi && <i className="ox-now" style={{ left: pct(nowH) }} aria-hidden="true"><em>{hm(Date.now())}</em></i>}
          </div>
        </div>; })}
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
    {k.kit?.rx > 0 && <div className="or-note ok"><Package size={14} aria-hidden="true" /> Paket operasi dari dokter: {k.kit.rx} resep{k.kit.gear_total ? ` · alat ${k.kit.gear_done}/${k.kit.gear_total} siap` : ''} · obat {k.kit.drug_state === 'dispensed' ? 'sudah diserahkan' : k.kit.drug_state === 'ordered' ? 'menunggu telaah farmasi' : 'disiapkan farmasi'}.</div>}
    <div className="or-cm-cl">{['SIGN_IN', 'TIME_OUT', 'SIGN_OUT'].map(p => { const c = k.checklists.find(x => x.phase === p); return <span key={p} className={c?.status === 'DONE' ? 'ok' : ''}>{c?.status === 'DONE' ? '✓' : '○'} {p.replace('_', ' ')}</span>; })}</div>
  </Modal>;
}

/* ---------- Mutu (agregat periode) ---------- */
const QI = [
  ['Efisiensi kamar operasi', [
    ['first_ontime_pct', 'Ketepatan mulai case pertama', '%', q => `${q.first_ontime}/${q.first_n} case pertama tepat waktu`, 80, 'up', 'Pasien pertama tiap kamar masuk ≤ 15 menit dari jadwal.'],
    ['cancel_pct', 'Pembatalan / penghentian', '%', q => `${q.cancelled} dari ${q.scheduled} case terjadwal`, 5, 'down', 'Case yang dibatalkan atau dihentikan setelah dijadwalkan.'],
    ['req_to_sched_h', 'Waktu permintaan → jadwal', ' jam', () => 'rata-rata semua prioritas', null, 'down', 'Rata-rata jeda dari permintaan dikirim sampai case dijadwalkan.']]],
  ['Keselamatan & dokumentasi', [
    ['who_pct', 'Kepatuhan WHO Surgical Safety Checklist', '%', q => `${q.who_full}/${q.completed} case selesai lengkap 3 fase`, 100, 'up', 'Sign In, Time Out, dan Sign Out tuntas pada case yang selesai.'],
    ['report_pct', 'Laporan operasi ditandatangani', '%', q => `${q.proc_signed}/${q.proc_done} prosedur`, 100, 'up', 'Prosedur selesai yang laporan operasinya sudah ditandatangani operator.']]],
];
function Quality() {
  const [days, setDays] = useState(30);
  const [q, setQ] = useState(null);
  useEffect(() => { setQ(null); api(`/api/orms?view=quality&days=${days}`, 'GET', undefined, { background: true }).then(setQ).catch(() => setQ({})); }, [days]);
  return <div className="ox-qual">
    <div className="ox-bar">
      <div className="ox-seg" role="tablist" aria-label="Periode">{[7, 30, 90].map(d => <button key={d} role="tab" aria-selected={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{d} hari</button>)}</div>
      <small className="ox-foot">Agregat tanpa data individu. Garis acuan bersifat sementara — target resmi ditetapkan komite mutu setelah baseline.</small>
    </div>
    {!q ? <div className="dc-skel"><span style={{ height: 120 }} /><span style={{ height: 200 }} /></div> : <>
      <div className="ox-vol"><span className="ox-vol-ic" aria-hidden="true"><ChartColumn size={20} /></span><div><b>{q.volume ?? 0}</b><span>case dilakukan · {days} hari terakhir</span></div>
        <div className="ox-vol-s"><span><b>{q.completed ?? 0}</b><small>selesai</small></span><span><b>{q.cancelled ?? 0}</b><small>batal / henti</small></span><span><b>{q.proc_done ?? 0}</b><small>prosedur</small></span></div></div>
      {QI.map(([title, list]) => <Sec key={title} title={title}>
        <div className="ox-qgrid">{list.map(([k, l, u, sub, target, dir, def]) => { const v = q[k]; const has = v != null && v !== '';
          const okv = !has || target == null ? null : dir === 'up' ? Number(v) >= target : Number(v) <= target;
          return <div key={k} className={`ox-qi${okv === true ? ' ok' : okv === false ? ' bad' : ''}`}>
            <span className="ox-qi-t">{l}<span className="ox-tip" tabIndex={0} aria-label={def} data-tip={def}>?</span></span>
            <b>{has ? `${v}${u}` : '—'}</b>
            {u === '%' && <span className="ox-gauge" aria-hidden="true"><i style={{ width: `${has ? v : 0}%` }} />{target != null && <em style={{ left: `${target}%` }} />}</span>}
            <small>{has ? sub(q) : 'Belum ada data pada periode ini'}</small>
            {target != null && <span className="ox-qi-s">{okv === null ? 'Menunggu data' : okv ? 'Sesuai acuan' : 'Di luar acuan'} · acuan {dir === 'up' ? '≥' : '≤'} {target}{u}</span>}
          </div>; })}</div>
      </Sec>)}
    </>}
  </div>;
}

/* ---------- Master kamar ---------- */
function Rooms({ rooms, facilities, roomState, can, reload, toast }) {
  const [ed, setEd] = useState(null);
  const hOf = v => { const [h, m] = String(v || '0:0').split(':').map(Number); return h + (m || 0) / 60; };
  const groups = [['OR', 'Kamar operasi', DoorOpen], ['PACU', 'Ruang pemulihan', BedDouble]];
  const n = s => rooms.filter(r => r.status === s).length;
  return <div className="ox-rooms-m">
    <div className="ox-bar">
      <div className="ox-rsum"><span className="ok"><b>{n('ACTIVE')}</b> aktif</span><span className="warn"><b>{n('MAINTENANCE')}</b> maintenance</span><span><b>{n('INACTIVE')}</b> nonaktif</span><span><b>{rooms.filter(r => r.emergency_ready && r.status === 'ACTIVE').length}</b> siap cito</span></div>
      {can.write && <button className="btn primary sm" onClick={() => setEd({ code: '', name: '', kind: 'OR', facility: rooms[0]?.facility || facilities[0]?.code || '', specialty: '', open_time: '07:00', close_time: '21:00', turnover_min: 30, emergency_ready: false, status: 'ACTIVE', note: '', sort: 50, _new: true })}><Plus size={15} aria-hidden="true" /> Tambah kamar</button>}
    </div>
    {[...facilities, ...(rooms.some(r => !r.facility) ? [{ code: null, name: 'Belum ditetapkan gedung', note: 'Ubah kamar untuk memilih gedung' }] : [])].flatMap(f => groups.map(([kind, title, I]) => [f, kind, title, I])).map(([f, kind, title, I]) => { const list = rooms.filter(r => r.kind === kind && (r.facility || null) === f.code); if (!list.length) return null;
      return <Sec key={f.code + kind} icon={I} title={`${f.name} · ${title}`} sub={f.note} count={list.length}>
        <div className="ox-rtable">
          <div className="ox-rr ox-rh"><span>Kamar</span><span>Jam operasional</span><span>Turnover</span><span>Status</span><span /></div>
          {list.map(r => { const rs = roomState?.find(x => x.code === r.code); const oh = hOf(r.open_time), ch = hOf(r.close_time);
            return <div key={r.code} className={`ox-rr s-${r.status.toLowerCase()}`}>
              <span className="ox-rr-id"><b>{r.code}</b><span><b>{r.name}</b><small>{kind === 'PACU' ? 'Ruang pemulihan' : r.specialty || '—'}{r.emergency_ready ? '' : ''}</small>{r.note && <small className="muted">{r.note}</small>}</span>{r.emergency_ready && <em className="ox-cito"><Siren size={11} aria-hidden="true" /> cito</em>}</span>
              <span className="ox-rr-hours"><span className="ox-24" aria-hidden="true"><i style={{ left: `${(oh / 24) * 100}%`, width: `${(Math.max(0, ch - oh) / 24) * 100}%` }} /></span><small>{t5(r.open_time)}–{t5(r.close_time)}{rs ? ` · hari ini ${rs.cases} case, ${rs.util}%` : ''}</small></span>
              <span className="ox-rr-to">{kind === 'OR' ? `${r.turnover_min} mnt` : '—'}</span>
              <span><span className={`dc-pill ${r.status === 'ACTIVE' ? 'ok' : r.status === 'MAINTENANCE' ? 'warn' : 'mute'}`}>{r.status === 'MAINTENANCE' && <Wrench size={11} aria-hidden="true" />}{r.status === 'ACTIVE' ? 'Aktif' : r.status === 'MAINTENANCE' ? 'Maintenance' : 'Nonaktif'}</span></span>
              <span className="ox-rr-a">{can.write && <button className="btn sm" onClick={() => setEd({ ...r, open_time: t5(r.open_time), close_time: t5(r.close_time) })}>Ubah</button>}</span>
            </div>; })}
        </div>
      </Sec>; })}
    {ed && <Modal title={ed._new ? 'Kamar baru' : `Ubah ${ed.code}`} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={async () => { try { await api('/api/orms', 'POST', { action: 'room_save', ...ed }); toast('Kamar disimpan', ed.code, 'ok'); setEd(null); reload(); } catch (e) { toast('Gagal', e.message, 'warn'); } }}>Simpan</button></>}>
      <label>Gedung (facility)<select value={ed.facility || ''} onChange={e => setEd({ ...ed, facility: e.target.value })}><option value="">— pilih gedung —</option>{facilities.map(f => <option key={f.code} value={f.code}>{f.name}</option>)}</select></label>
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
