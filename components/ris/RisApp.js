'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CalendarClock, CalendarDays, ChevronLeft, ChevronRight, ClipboardList, Clock, Droplets, Hourglass, ListOrdered, Plus, RefreshCw, ScanLine, Settings, ShieldAlert, Siren, Stethoscope } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { PRIORITY, APPT_STATUS, DAYS_SHORT, dowOf, addDays, windowsOf, hm, atWib, wibMinutes } from '@/lib/ris-logic';
import { T, DAYLONG, sexAge, encOf, mins, dur, ST_CLASS, SCR, typeLabel, todayWib } from './util';
import DeptWorklist from '../cws/DeptWorklist';
import RisBook from './RisBook';
import RisAppt from './RisAppt';
import RisMaster from './RisMaster';

/* RIS Radiologi (v0.93.0) — papan jadwal & antrian modalitas (MRI, CT, USG, X-Ray …) mengikuti IHE Scheduled Workflow.
   Tab: Antrian (kerja harian per modalitas) · Jadwal (grid slot) · Belum dijadwalkan · Menunggu ekspertise · Order & Hasil (worklist penunjang) · Modalitas & Slot (master). */
const TABS = [['antrian', 'Antrian', ListOrdered], ['jadwal', 'Jadwal', CalendarDays], ['belum', 'Belum dijadwalkan', Hourglass], ['baca', 'Menunggu ekspertise', Stethoscope], ['order', 'Order & Hasil', ClipboardList], ['master', 'Modalitas & Slot', Settings]];
const RANK = { in_progress: 0, arrived: 1, booked: 2, completed: 3, noshow: 4, discontinued: 5, cancelled: 6 };
const PR = { stat: 0, urgent: 1, routine: 2 };
const sortQueue = (a, b) => (RANK[a.status] - RANK[b.status]) || (a.status === 'arrived' ? (PR[a.priority] - PR[b.priority]) || (new Date(a.arrived_at) - new Date(b.arrived_at)) : (new Date(a.scheduled_start) - new Date(b.scheduled_start)) || a.queue_seq - b.queue_seq);

export default function RisApp({ initialTab = 'antrian', depts }) {
  const toast = useToast();
  const canWrite = useCan('svc.penunjang_medis.rad').write;
  const master = useCan('svc.penunjang_medis.rad.master');
  const canOverride = useCan('svc.penunjang_medis.rad.override').write;
  const tabs = TABS.filter(t => t[0] !== 'master' || master.read);
  const [tab, setTabState] = useState(tabs.some(t => t[0] === initialTab) ? initialTab : 'antrian');
  const [date, setDate] = useState(todayWib());
  const [d, setD] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const [modId, setModId] = useState('');
  const [open, setOpen] = useState(null);
  const [book, setBook] = useState(null);
  const [orderOpen, setOrderOpen] = useState(null);
  const setTab = t => { setTabState(t); try { const u = new URL(window.location.href); u.searchParams.set('tab', t); window.history.replaceState(null, '', u); } catch { /* abaikan */ } };
  const load = useCallback(() => api(`/api/ris/board?date=${date}`, 'GET', undefined, { background: true }).then(r => { setD(r); setNow(Date.now()); }).catch(e => setD(x => x || { error: e.message })), [date]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 30000); return () => clearInterval(t); }, [load]);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(t); }, []);
  useRealtime(['orders'], () => load(), { wait: 800 });
  const mods = d?.modalities || [];
  // modalitas nonaktif tetap tampil bila masih punya jadwal pada tanggal ini (petugas perlu check-in / menjadwal ulang pasien)
  const activeMods = mods.filter(m => m.status !== 'inactive' || d?.appointments?.some(a => a.modality_id === m.id));
  const selMod = mods.find(m => m.id === modId) || activeMods.find(m => m.mode === 'SLOT' && m.status === 'active') || activeMods.find(m => m.mode === 'SLOT') || activeMods[0];
  const st = d?.stats;
  const goOrder = id => { setOrderOpen(id); setOpen(null); setTab('order'); };
  const afterChange = () => load();
  const count = k => ({ belum: st?.unscheduled, baca: st?.reading }[k]);

  return (
    <div className="wl ris">
      <div className="rg-head"><div><h2><ScanLine size={22} /> Radiologi · RIS</h2><p className="muted">Jadwal & antrian pemeriksaan per modalitas (IHE Scheduled Workflow): order → jadwal → hadir & skrining → pemeriksaan → citra → ekspertise.</p></div>
        <div className="row">{depts?.length > 1 && <div className="seg">{depts.map(([k, l]) => <a key={k} href={`/penunjang?dept=${k}`} className={k === 'RAD' ? 'on' : ''}>{l}</a>)}</div>}
          <button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui</button></div></div>
      <div className="ris-tabs seg" role="tablist" aria-label="Bagian RIS">{tabs.map(([k, l, Ic]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Ic size={14} /> {l}{count(k) > 0 && <b className={`ris-n${k === 'belum' && st?.unscheduled ? ' warn' : ''}`}>{count(k)}</b>}</button>)}</div>

      {d?.error && <p className="nc-callout warn">{d.error}</p>}
      {['antrian', 'jadwal'].includes(tab) && <>
        <div className="ris-bar">
          <div className="ris-date"><button className="icon-btn" onClick={() => setDate(addDays(date, -1))} aria-label="Hari sebelumnya"><ChevronLeft size={18} /></button>
            <label><span className="sr-only">Tanggal</span><input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></label>
            <button className="icon-btn" onClick={() => setDate(addDays(date, 1))} aria-label="Hari berikutnya"><ChevronRight size={18} /></button>
            {date !== todayWib() && <button className="btn sm" onClick={() => setDate(todayWib())}>Hari ini</button>}</div>
          <strong className="ris-dl">{DAYLONG(date)}</strong>
          {tab === 'antrian' && activeMods.length > 1 && <div className="seg ris-mf" role="group" aria-label="Filter modalitas"><button className={!modId ? 'on' : ''} onClick={() => setModId('')}>Semua</button>{activeMods.map(m => <button key={m.id} className={modId === m.id ? 'on' : ''} onClick={() => setModId(m.id)}>{m.code}</button>)}</div>}
          {tab === 'jadwal' && activeMods.some(m => m.mode === 'SLOT') && <div className="seg ris-mf" role="group" aria-label="Pilih modalitas">{activeMods.filter(m => m.mode === 'SLOT').map(m => <button key={m.id} className={selMod?.id === m.id ? 'on' : ''} onClick={() => setModId(m.id)}>{m.code}</button>)}</div>}
        </div>
        {st && <div className="ris-kpi">{[['Terjadwal', st.booked, 'st-wait'], ['Hadir / menunggu', st.arrived, 'st-mon'], ['Diperiksa', st.in_progress, 'st-serve'], ['Selesai', st.completed, 'st-done'], ['Tidak hadir', st.noshow, 'st-cancel'], ['Rata-rata tunggu', st.avg_wait_min != null ? `${st.avg_wait_min} m` : '–', 'st-done']].map(([l, v, c]) => <div key={l} className={`wl-stat ${c}`}><span>{l}</span><b>{v}</b></div>)}</div>}
        {d?.overdue?.length > 0 && date === d.today && <div className="nc-callout warn ris-over"><AlertTriangle size={15} /> <span><b>{d.overdue.length} jadwal hari lalu</b> belum ditandai hadir/tidak hadir.{' '}{d.overdue.slice(0, 4).map(o => <button key={o.id} className="link" onClick={() => setOpen(o.id)}>{o.full_name} ({o.queue_label})</button>)}</span></div>}
        {d?.closures?.length > 0 && <div className="nc-callout ris-clos"><Clock size={14} /> Penutupan: {d.closures.map(c => `${mods.find(m => m.id === c.modality_id)?.code || 'Semua'} ${T(c.starts_at)}–${T(c.ends_at)}${c.reason ? ` (${c.reason})` : ''}`).join(' · ')}</div>}
        {d && !activeMods.length && <div className="dvc-empty"><ScanLine size={26} /><b>Belum ada modalitas aktif</b><span>{master.read ? 'Buka tab Modalitas & Slot, sesuaikan modalitas contoh dengan alat Instalasi Radiologi, lalu aktifkan.' : 'Hubungi admin/kepala Instalasi Radiologi untuk mengaktifkan modalitas.'}</span>{master.read && <button className="btn primary" onClick={() => setTab('master')}>Buka Modalitas & Slot</button>}</div>}
        {tab === 'antrian' && d && <Queue d={d} mods={activeMods.filter(m => !modId || m.id === modId)} now={now} onOpen={setOpen} />}
        {tab === 'jadwal' && d && selMod && <Grid d={d} mod={selMod} date={date} now={now} canWrite={canWrite} onOpen={setOpen} onBook={(m, start) => setBook({ pick: { modality: m, start } })} />}
      </>}
      {tab === 'belum' && d && <Unscheduled list={d.unscheduled} now={now} canWrite={canWrite} onBook={u => setBook({ pick: { order: u } })} />}
      {tab === 'baca' && d && <Reading list={d.reading} now={now} onOpen={setOpen} onOrder={goOrder} />}
      {tab === 'order' && <DeptWorklist dept="RAD" depts={[]} embedded openId={orderOpen} onOpenConsumed={() => setOrderOpen(null)} />}
      {tab === 'master' && master.read && <RisMaster canWrite={master.write} />}

      {open && <RisAppt id={open} now={now} canWrite={canWrite} canOverride={canOverride} onClose={() => setOpen(null)} onChanged={afterChange} onOrder={goOrder} onReschedule={a => { setOpen(null); setBook({ appt: a }); }} />}
      {book && <RisBook unscheduled={d?.unscheduled || []} mods={mods} pick={book.pick} appt={book.appt} onClose={() => setBook(null)} onDone={() => { setBook(null); load(); }} />}
    </div>
  );
}

function Chips({ a }) {
  return <span className="ris-chips">
    {a.priority !== 'routine' && <span className={`pill-mini ${a.priority === 'stat' ? 'bad' : 'warn'}`}>{PRIORITY[a.priority]}</span>}
    {a.contrast && <span className="ris-chip warn"><Droplets size={11} /> Kontras</span>}{a.sedation && <span className="ris-chip warn">Sedasi</span>}{a.overbooked && <span className="ris-chip bad"><Siren size={11} /> Sisipan</span>}
    {a.screening && a.status !== 'completed' && <span className={`ris-chip scr-${SCR[a.screening][1]}`}><ShieldAlert size={11} /> {SCR[a.screening][0]}{a.overridden ? ' · override' : ''}</span>}
  </span>;
}
function Row({ a, now, onOpen }) {
  const late = a.status === 'booked' && new Date(a.scheduled_start) < now - 15 * 60000;
  return <button className={`ris-row s-${a.status}${late ? ' late' : ''}`} onClick={() => onOpen(a.id)}>
    <span className="ris-time"><b>{T(a.scheduled_start)}</b><small>{a.queue_label}</small></span>
    <span className="ris-main"><b>{a.full_name}</b><small>{a.mrn || '-'} · {sexAge(a)} · {encOf(a.encounter_class)}</small><small className="ris-ex">{a.exams}</small><Chips a={a} /></span>
    <span className="ris-side"><span className={`wl-st ${ST_CLASS[a.status]}`}>{APPT_STATUS[a.status]}</span>
      {a.status === 'arrived' && a.arrived_at && <small className={mins(a.arrived_at, now) > 30 ? 'bad-txt' : 'muted'}>menunggu {mins(a.arrived_at, now)} m</small>}
      {a.status === 'in_progress' && a.started_at && <small className="muted">berjalan {mins(a.started_at, now)} m</small>}
      {late && <small className="bad-txt">terlambat {mins(a.scheduled_start, now)} m</small>}
      {a.status === 'completed' && a.studies > 0 && <small className="muted">citra tersedia</small>}</span></button>;
}
function Queue({ d, mods, now, onOpen }) {
  return <div className="ris-queue">{mods.map(m => {
    const list = d.appointments.filter(a => a.modality_id === m.id).sort(sortQueue);
    const cur = list.filter(a => a.status === 'in_progress'); const wait = list.filter(a => a.status === 'arrived'); const sched = list.filter(a => a.status === 'booked'); const rest = list.filter(a => ['completed', 'noshow', 'cancelled', 'discontinued'].includes(a.status));
    return <section key={m.id} className={`ris-mod ${m.status}`}>
      <header><span className={`dvc-ic d-RAD`}><ScanLine size={18} /></span><div><b>{m.name}</b><small className="muted">{typeLabel(m.mod_type)}{m.room ? ` · ${m.room}` : ''} · {m.mode === 'QUEUE' ? 'antrian' : `kapasitas ${m.capacity}`}</small></div>
        <span className="ris-mc">{m.status === 'maintenance' && <span className="ris-pill warn">Perawatan</span>}<span className="ris-chip">{wait.length} menunggu</span><span className="ris-chip">{sched.length} terjadwal</span></span></header>
      {!list.length && <p className="muted small ris-none">Belum ada jadwal pada tanggal ini.</p>}
      {cur.length > 0 && <div className="ris-grp"><small>Sedang diperiksa</small>{cur.map(a => <Row key={a.id} a={a} now={now} onOpen={onOpen} />)}</div>}
      {wait.length > 0 && <div className="ris-grp"><small>Hadir · menunggu dipanggil</small>{wait.map(a => <Row key={a.id} a={a} now={now} onOpen={onOpen} />)}</div>}
      {sched.length > 0 && <div className="ris-grp"><small>Terjadwal · belum hadir</small>{sched.map(a => <Row key={a.id} a={a} now={now} onOpen={onOpen} />)}</div>}
      {rest.length > 0 && <details className="ris-grp"><summary>Selesai & lainnya ({rest.length})</summary>{rest.map(a => <Row key={a.id} a={a} now={now} onOpen={onOpen} />)}</details>}
    </section>;
  })}</div>;
}

/* Grid slot per modalitas: baris per interval; sel kosong → "Jadwalkan" (pilih order yang cocok jenisnya) */
function Grid({ d, mod, date, now, canWrite, onOpen, onBook }) {
  const appts = d.appointments.filter(a => a.modality_id === mod.id && ['booked', 'arrived', 'in_progress', 'completed'].includes(a.status));
  const closures = d.closures.filter(c => !c.modality_id || c.modality_id === mod.id);
  const step = mod.slot_minutes, buf = mod.buffer_minutes || 0;
  const wins = windowsOf(mod, date);
  const bookable = mod.status === 'active';
  const rows = [];
  for (const [a, b] of wins) for (let t = a; t < b; t += step) rows.push(t);
  // jadwal di luar jam operasional (CITO 24 jam, jam diubah setelah booking, modalitas nonaktif) tetap harus terlihat
  for (const a of appts) { const m0 = wibMinutes(a.scheduled_start); if (!rows.some(t => m0 >= t && m0 < t + step)) rows.push(Math.floor(m0 / step) * step); }
  rows.sort((x, y) => x - y);
  if (!rows.length) return bookable ? <p className="muted">{mod.name} tidak beroperasi pada {DAYS_SHORT[dowOf(date) - 1]} (tidak ada jam operasional).</p> : <p className="nc-callout warn">{mod.name} sedang {mod.status === 'maintenance' ? 'dalam perawatan' : 'nonaktif'}; tidak dapat dijadwalkan.</p>;
  const ivl = a => [new Date(a.scheduled_start).getTime(), new Date(a.scheduled_end).getTime() + buf * 60000];
  const cap = mod.capacity;
  return <>{!bookable && <p className="nc-callout warn">{mod.name} sedang {mod.status === 'maintenance' ? 'dalam perawatan' : 'nonaktif'}; tidak dapat dijadwalkan. Jadwal yang sudah ada tetap tampil agar pasien bisa dilayani atau dijadwal ulang.</p>}<div className="ris-grid-v" role="list" aria-label={`Jadwal ${mod.name}`}>{rows.map(t => {
    const s0 = atWib(date, t).getTime(), s1 = s0 + step * 60000;
    const starts = appts.filter(a => { const x = new Date(a.scheduled_start).getTime(); return x >= s0 && x < s1; });
    const occ = appts.filter(a => { const [x, y] = ivl(a); return x < s1 && y > s0; });
    const closed = closures.find(c => new Date(c.starts_at) < s1 && new Date(c.ends_at) > s0);
    const past = s1 < now;
    const free = bookable && !closed && occ.length < cap && !past;
    return <div key={t} role="listitem" className={`ris-gr${past ? ' past' : ''}${closed ? ' closed' : ''}${Math.abs(now - s0) < step * 60000 && now >= s0 && now < s1 ? ' now' : ''}`}>
      <span className="ris-gt">{hm(t)}</span>
      <div className="ris-gc">{starts.map(a => <button key={a.id} className={`ris-gcard s-${a.status}`} onClick={() => onOpen(a.id)}>
        <b>{a.full_name}</b><small>{a.exams} · {T(a.scheduled_start)}–{T(a.scheduled_end)} · {a.queue_label}</small><Chips a={a} /></button>)}
        {!starts.length && occ.length > 0 && <span className="ris-gcont muted">terisi ({occ[0].full_name?.split(' ')[0]}…)</span>}
        {closed && <span className="ris-gcont muted">Ditutup{closed.reason ? ` · ${closed.reason}` : ''}</span>}
        {free && canWrite && <button className="ris-gfree" onClick={() => onBook(mod, atWib(date, t).toISOString())}><Plus size={13} /> Jadwalkan{cap > 1 ? ` (${cap - occ.length} kosong)` : ''}</button>}
        {free && !canWrite && !starts.length && <span className="ris-gcont muted">kosong</span>}
      </div></div>;
  })}</div></>;
}

function Unscheduled({ list, now, canWrite, onBook }) {
  if (!list.length) return <div className="dvc-empty"><CalendarClock size={26} /><b>Semua order radiologi sudah terjadwal</b><span>Order baru dari EHR muncul di sini secara real-time.</span></div>;
  return <div className="ris-unsch"><p className="muted small">Order radiologi terbuka yang belum memiliki jadwal. CITO dan urgent di atas; order IGD/rawat inap sebaiknya dijadwalkan lebih dulu.</p>
    {list.map(u => <article key={`${u.id}${u.mod_type}`} className={`ris-un p-${u.priority}`}>
      <span className={`pill-mini ${u.priority === 'stat' ? 'bad' : u.priority === 'urgent' ? 'warn' : ''}`}>{PRIORITY[u.priority]}</span>
      <div className="ris-un-m"><b>{u.full_name}</b><small className="muted">{u.mrn || '-'} · {sexAge(u)} · {encOf(u.encounter_class)} · {u.number}</small>
        <span>{u.items.map(i => i.name).join(', ')}</span><small className="muted">Indikasi: {u.clinical_indication || '—'} · Peminta {u.requester_name}</small></div>
      <div className="ris-un-s"><span className="ris-chip">{typeLabel(u.mod_type)}</span><span className="ris-chip">±{dur(u.duration_min)}</span>{u.contrast !== 'none' && <span className="ris-chip warn"><Droplets size={11} /> Kontras</span>}
        <small className={mins(u.ordered_at, now) > (u.priority === 'stat' ? 30 : 24 * 60) ? 'bad-txt' : 'muted'}>menunggu {dur(mins(u.ordered_at, now))}</small>
        {canWrite && <button className="btn sm primary" onClick={() => onBook(u)}><CalendarClock size={14} /> Jadwalkan</button>}</div></article>)}</div>;
}
function Reading({ list, now, onOpen, onOrder }) {
  if (!list.length) return <div className="dvc-empty"><Stethoscope size={26} /><b>Tidak ada studi yang menunggu ekspertise</b><span>Pemeriksaan yang sudah selesai dan belum divalidasi radiolog tampil di sini.</span></div>;
  return <div className="ris-unsch"><p className="muted small">Pemeriksaan selesai yang belum memiliki ekspertise final. Radiolog menulis laporan & memvalidasi di Order & Hasil; hasil final dikirim ke EHR dan SATUSEHAT (DiagnosticReport).</p>
    {list.map(a => <article key={a.id} className={`ris-un p-${a.priority}`}>
      <span className={`pill-mini ${a.priority === 'stat' ? 'bad' : a.priority === 'urgent' ? 'warn' : ''}`}>{PRIORITY[a.priority]}</span>
      <div className="ris-un-m"><b>{a.full_name}</b><small className="muted">{a.mrn || '-'} · {a.modality_name} · {a.order_number}</small><span>{a.exams}</span></div>
      <div className="ris-un-s"><span className={`ris-chip ${a.studies ? '' : 'warn'}`}>{a.studies ? `${a.studies} studi di PACS` : 'Citra belum tiba'}</span>
        <small className={mins(a.ended_at, now) > (a.priority === 'routine' ? 24 * 60 : 60) ? 'bad-txt' : 'muted'}>selesai {dur(mins(a.ended_at, now))} lalu</small>
        <button className="btn sm" onClick={() => onOpen(a.id)}>Detail</button><button className="btn sm primary" onClick={() => onOrder(a.order_id)}>Tulis ekspertise</button></div></article>)}</div>;
}
