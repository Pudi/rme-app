'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Activity, AlertTriangle, CalendarClock, Check, ChevronDown, ClipboardCheck, ClipboardPlus, ExternalLink, FileText, Handshake, HeartPulse, Lock, LogIn, LogOut,
  PenLine, Plus, Scissors, ShieldCheck, Syringe, Timer, Trash2, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { CHECKLIST, PREP_ITEMS, ALDRETE, ALDRETE_OK, EVENT, PATHWAY, aldreteTotal } from '@/lib/orms-const';
import { CasePill, ReqPill, ProcPill, UrgPill, SrcPill, Lat, DoctorPick, CodeSearch, ScheduleModal, URGENCY, LATERALITY, DESTINATION, ANESTHESIA, SOURCE, fmt, hm, dmy, mins, nowInput } from './common';

/* Perjalanan Operasi (EHR) — roadmap pasien bedah dari permintaan hingga serah terima pascapemulihan.
   Satu kartu per case (sesi operasi) atau permintaan yang belum dijadwalkan; tahapan dapat diklik untuk membuka panel kerjanya. */
const STAGE_ICON = { request: ClipboardPlus, triage: ShieldCheck, schedule: CalendarClock, prep: ClipboardCheck, signin: LogIn, timeout: Timer, procedure: Scissors, signout: LogOut, recovery: HeartPulse, handover: Handshake };
const ST_LABEL = { done: 'Selesai', current: 'Sedang berjalan', todo: 'Belum', warn: 'Perlu tindakan', blocked: 'Terhenti' };

export default function OrJourney({ d, id, toast, go }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);
  const [stage, setStage] = useState(null);
  const [modal, setModal] = useState(null);
  const [rooms, setRooms] = useState([]);
  const roadRef = useRef(null);
  const load = useCallback(bg => api(`/api/orms?view=episode&encounter=${id}`, 'GET', undefined, { background: !!bg }).then(x => { setData(x); setErr(null); }).catch(setErr), [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['orms'], () => { if (!document.hidden) load(true); }, { ref: id, wait: 700 });
  useEffect(() => { if (data?.can.manage && data.can.schedule && !rooms.length) api('/api/orms?view=rooms', 'GET', undefined, { background: true }).then(r => setRooms(r.rows)).catch(() => {}); }, [data, rooms.length]);
  const items = useMemo(() => !data ? [] : [...data.requests.map(r => ({ kind: 'req', key: r.request_id, r, k: null, journey: r.journey, at: r.created_at })),
    ...data.cases.map(k => ({ kind: 'case', key: k.case_id, k, r: null, journey: k.journey, at: k.scheduled_start || k.created_at }))], [data]);
  const active = items.find(x => x.key === sel) || items.find(x => x.k && !['COMPLETED', 'CANCELLED', 'ABORTED'].includes(x.k.status)) || items.find(x => x.r && !['REJECTED', 'CANCELLED'].includes(x.r.status)) || items[0];
  const cur = active?.journey.find(s => s.state === 'current' || s.state === 'warn') || active?.journey.findLast(s => s.state === 'done') || active?.journey[0];
  const st = active && stage && active.journey.some(s => s.key === stage) ? stage : cur?.key;
  useEffect(() => { setStage(null); }, [active?.key]);
  // strip tahapan di ponsel dapat digeser: pusatkan tahap terpilih tanpa menggulir halaman
  useEffect(() => { const el = roadRef.current; const li = el?.querySelector('li.sel'); if (el && li && el.scrollWidth > el.clientWidth) el.scrollTo({ left: li.offsetLeft - (el.clientWidth - li.offsetWidth) / 2, behavior: 'smooth' }); }, [st, active?.key]);
  const act = async (body, ok, opt = {}) => {
    try { const r = await api('/api/orms', 'POST', body); if (ok) toast(ok, typeof opt.msg === 'function' ? opt.msg(r) : opt.msg || '', 'ok'); await load(true); return r; }
    catch (e) { if (opt.onError) return opt.onError(e); toast('Belum dapat diproses', e.message, 'warn'); throw e; }
  };
  if (err) return <div className="or-ehr"><p className="nc-callout warn"><AlertTriangle size={16} /> {err.message}</p></div>;
  if (!data) return <div className="or-ehr"><div className="dc-skel"><span style={{ height: 120 }} /><span style={{ height: 260 }} /></div></div>;
  const req = active?.r || null;
  const kase = active?.k || null;
  const ctx = { data, kase, req, act, toast, go, setModal, rooms, reload: () => load(true), toStage: setStage };
  return (
    <div className="or-ehr">
      <header className="or-top">
        <span className="or-top-ic" aria-hidden="true"><Scissors size={20} /></span>
        <div className="or-top-t"><h3>Perjalanan Operasi</h3>
          <small>{data.sce ? <>Episode bedah <b>{data.sce.number}</b> · {data.sce.status === 'ACTIVE' ? 'aktif' : 'ditutup'} · </> : ''}Asal {SOURCE[data.source.type]} — {data.source.unit}</small></div>
        <div className="or-top-a">
          {data.can.schedule && <Link className="btn sm" href="/operasi"><CalendarClock size={15} aria-hidden="true" /> Jadwal Operasi</Link>}
          {data.can.request && <button className="btn primary sm" onClick={() => setModal({ t: 'request' })}><Plus size={15} aria-hidden="true" /> Permintaan operasi</button>}
        </div>
      </header>
      {!items.length ? <div className="or-empty">
        <div className="or-empty-road" aria-hidden="true">{['request', 'schedule', 'procedure', 'recovery', 'handover'].map(k => { const I = STAGE_ICON[k]; return <span key={k}><I size={18} /></span>; })}</div>
        <b>Belum ada rencana operasi pada episode ini</b>
        <p>Ajukan permintaan dari encounter ini — sumber ({SOURCE[data.source.type]}), identitas, dan diagnosis RME terbawa otomatis. Setelah diverifikasi IBS, seluruh perjalanan pasien (persiapan, checklist WHO, tindakan, pemulihan) terpantau di sini.</p>
        {data.can.request && <button className="btn primary" onClick={() => setModal({ t: 'request' })}><ClipboardPlus size={16} aria-hidden="true" /> Ajukan permintaan operasi</button>}
      </div> : <>
        {items.length > 1 && <div className="or-switch" role="tablist" aria-label="Case operasi">{items.map(x => <button key={x.key} role="tab" aria-selected={x.key === active.key} className={x.key === active.key ? 'on' : ''} onClick={() => setSel(x.key)}>
          <b>{x.k ? x.k.number : x.r.number}</b><small>{x.k ? `${dmy(x.k.scheduled_start)} · ${x.k.room_code || '-'}` : 'Permintaan'}</small>{x.k ? <CasePill s={x.k.status} /> : <ReqPill s={x.r.status} />}</button>)}</div>}
        <Summary item={active} />
        <ol className="or-road" ref={roadRef} aria-label="Tahapan perjalanan operasi">{active.journey.map((s, i) => { const I = STAGE_ICON[s.key]; return (
          <li key={s.key} className={`${s.state}${st === s.key ? ' sel' : ''}`}>
            <button type="button" onClick={() => setStage(s.key)} aria-current={st === s.key ? 'step' : undefined} aria-label={`${i + 1}. ${s.label} — ${ST_LABEL[s.state]}`}>
              <span className="or-node">{s.state === 'done' ? <Check size={16} strokeWidth={3} /> : s.state === 'blocked' ? <X size={16} /> : <I size={16} />}</span>
              <span className="or-road-t"><b>{s.label}</b><small>{s.at ? hm(s.at) : ''}{s.at && s.note ? ' · ' : ''}{s.note || (s.state === 'todo' ? s.hint : '')}</small></span>
            </button>
          </li>); })}</ol>
        <section className="or-panel" aria-live="polite">
          <PanelHead s={active.journey.find(x => x.key === st)} />
          {st === 'request' && <PanelRequest r={req || kase?.request} kase={kase} {...ctx} />}
          {st === 'triage' && <PanelTriage r={req} kase={kase} {...ctx} />}
          {st === 'schedule' && <PanelSchedule {...ctx} />}
          {st === 'prep' && <PanelPrep {...ctx} />}
          {['signin', 'timeout', 'signout'].includes(st) && <PanelChecklist phase={{ signin: 'SIGN_IN', timeout: 'TIME_OUT', signout: 'SIGN_OUT' }[st]} {...ctx} />}
          {st === 'procedure' && <PanelProcedures {...ctx} />}
          {st === 'recovery' && <PanelRecovery {...ctx} />}
          {st === 'handover' && <PanelHandover {...ctx} />}
        </section>
        <Timeline events={data.events.filter(e => (kase ? e.case_id === kase.case_id || (kase.request_id && e.request_id === kase.request_id) : e.request_id === req?.request_id))} />
      </>}
      {modal?.t === 'request' && <RequestModal d={d} encounterId={id} src={data.source} edit={modal.edit} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(true); }} toast={toast} />}
      {modal?.t === 'schedule' && <ScheduleModal request={modal.request} kase={modal.kase} rooms={rooms} canOverride={data.can.override} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(true); }} />}
      {modal?.t === 'reason' && <ReasonModal {...modal} act={act} onClose={() => setModal(null)} />}
      {modal?.t === 'report' && <ReportModal p={modal.p} kase={kase} me={data.me} act={act} onClose={() => setModal(null)} />}
      {modal?.t === 'addproc' && <AddProcModal kase={kase} act={act} onClose={() => setModal(null)} />}
    </div>
  );
}

function Summary({ item }) {
  const k = item.k, r = item.r;
  const procs = k ? k.procedures : r.procedures;
  const ready = (k || r).readiness;
  const deg = Math.round((ready.pct / 100) * 360);
  return (
    <div className="or-sum">
      <div className="or-sum-main">
        <div className="or-sum-tags"><UrgPill u={k?.urgency || r.urgency} />{k ? <CasePill s={k.status} /> : <ReqPill s={r.status} />}<span className="or-code">{k?.number || r.number}</span></div>
        <h4>{procs.map(p => p.name).join(' + ')}</h4>
        <div className="or-sum-meta">
          {procs.filter(p => p.laterality && p.laterality !== 'NA').map((p, i) => <Lat key={i} v={p.laterality} />)}
          {k ? <><span><CalendarClock size={14} aria-hidden="true" /> {dmy(k.scheduled_start)} · {hm(k.scheduled_start)}–{hm(k.scheduled_end)}</span><span><b>{k.room_code}</b> {k.room_name}</span>
            <span><Syringe size={14} aria-hidden="true" /> {ANESTHESIA[k.anesthesia_type] || k.anesthesia_type}{k.anesthesiologist_name ? ` · ${k.anesthesiologist_name}` : ''}</span></>
            : <><span>{PATHWAY[r.pathway]}</span><span>Estimasi {r.est_minutes} mnt</span>{r.target_date && <span>Target {dmy(r.target_date)}</span>}</>}
        </div>
      </div>
      <div className="or-ring" style={{ '--deg': `${deg}deg` }} title="Kesiapan item kritis" role="img" aria-label={`Kesiapan ${ready.pct} persen`}>
        <span><b>{ready.pct}%</b><small>siap</small></span>
      </div>
    </div>
  );
}
const PanelHead = ({ s }) => s ? <div className="or-ph"><b>{s.label}</b><span className={`or-ph-st ${s.state}`}>{ST_LABEL[s.state]}</span><small>{s.hint}</small></div> : null;
const Note = ({ tone = '', children }) => <p className={`or-note ${tone}`}>{children}</p>;
const Kv = ({ k, children }) => <div className="or-kv"><span>{k}</span><b>{children || '—'}</b></div>;

/* ---------- Panel: Permintaan ---------- */
function PanelRequest({ r, kase, data, setModal }) {
  if (!r && kase) return <Note>Case dibuat dari permintaan {kase.request_id ? 'terkait' : 'langsung'}; detail tindakan ada di tahap Tindakan.</Note>;
  if (!r) return null;
  const mine = r.requester_id === data.me;
  const editable = ['SUBMITTED', 'CLARIFICATION', 'ACCEPTED'].includes(r.status) && (mine || data.can.manage || data.can.request);
  return <>
    {r.status === 'CLARIFICATION' && <Note tone="warn"><AlertTriangle size={15} aria-hidden="true" /> IBS meminta klarifikasi: <b>{r.status_reason}</b>. Perbarui permintaan untuk mengirim ulang.</Note>}
    <div className="or-kvs">
      <Kv k="Sumber">{SOURCE[r.source]} · {r.source_unit}</Kv><Kv k="Jalur pelayanan">{PATHWAY[r.pathway]}</Kv>
      <Kv k="Diagnosis">{r.diagnosis}{r.diagnosis_code ? ` (${r.diagnosis_code})` : ''}</Kv><Kv k="Rencana anestesi">{ANESTHESIA[r.anesthesia_plan]}</Kv>
      <Kv k="Pengirim">{r.requester_name} · {fmt(r.submitted_at)}</Kv><Kv k="Urgensi">{URGENCY[r.urgency]?.label}{r.urgency_reason ? ` — ${r.urgency_reason}` : ''}</Kv>
    </div>
    {r.indication && <p className="or-para"><b>Indikasi:</b> {r.indication}</p>}
    <ProcTable list={r.procedures} names={{ [r.operator_id]: r.operator_name }} />
    <Needs n={r.needs} />
    {r.note && <p className="or-para"><b>Catatan untuk IBS:</b> {r.note}</p>}
    {editable && <div className="or-acts"><button className="btn sm" onClick={() => setModal({ t: 'request', edit: r })}><PenLine size={14} aria-hidden="true" /> {r.status === 'CLARIFICATION' ? 'Jawab klarifikasi' : 'Perbarui'}</button>
      {(mine || data.can.manage) && <button className="btn sm danger" onClick={() => setModal({ t: 'reason', title: `Batalkan ${r.number}`, label: 'Alasan pembatalan', body: { action: 'request_cancel', request_id: r.request_id }, ok: 'Permintaan dibatalkan' })}>Batalkan</button>}</div>}
  </>;
}
function ProcTable({ list, names = {} }) {
  return <ul className="or-procs">{list.map((p, i) => <li key={i}><span className="or-seq">{p.seq || i + 1}</span><div><b>{p.name}</b><small>{[p.code && `ICD-9 ${p.code}`, p.specialty, p.region, `${p.est_minutes} mnt`].filter(Boolean).join(' · ')}</small>
    {(p.operator_name || names[p.operator_id]) && <small>Operator: {p.operator_name || names[p.operator_id]}</small>}</div><Lat v={p.laterality} />{p.status && <ProcPill s={p.status} />}</li>)}</ul>;
}
const NEED = { blood: 'Darah', implant: 'Implan', imaging: 'Imaging intraop', icu: 'ICU/HCU', isolation: 'Isolasi' };
const Needs = ({ n = {} }) => { const on = Object.keys(NEED).filter(k => n[k]); return on.length || n.special_tools ? <div className="or-needs">{on.map(k => <span key={k}>{NEED[k]}</span>)}{n.special_tools && <span>Alat: {n.special_tools}</span>}</div> : null; };

/* ---------- Panel: Verifikasi & triase ---------- */
function PanelTriage({ r, kase, data, act, setModal }) {
  const [u, setU] = useState(r?.urgency || 'ELECTIVE');
  if (kase || !r) return <Note tone="ok"><Check size={15} aria-hidden="true" /> Permintaan telah diverifikasi IBS dan dijadwalkan.</Note>;
  const can = data.can.manage && ['SUBMITTED', 'CLARIFICATION', 'ACCEPTED'].includes(r.status);
  return <>
    <div className="or-kvs"><Kv k="Status"><ReqPill s={r.status} /></Kv><Kv k="Prioritas klinis">{URGENCY[r.urgency]?.label} · target {URGENCY[r.urgency]?.target}</Kv>{r.status_reason && <Kv k="Catatan">{r.status_reason}</Kv>}</div>
    <Readiness items={r.readiness.items} go={null} />
    {can ? <div className="or-triage">
      <label>Prioritas klinis (ditetapkan dokter berwenang)<div className="or-seg">{Object.entries(URGENCY).map(([k, v]) => <button type="button" key={k} className={u === k ? `on ${k.toLowerCase()}` : ''} onClick={() => setU(k)}>{v.short}</button>)}</div></label>
      <div className="or-acts">
        {r.status !== 'ACCEPTED' && <button className="btn primary sm" onClick={() => act({ action: 'request_triage', request_id: r.request_id, decision: 'accept', urgency: u }, 'Masuk antrean IBS')}><Check size={14} aria-hidden="true" /> Terima ke antrean</button>}
        {r.status === 'ACCEPTED' && u !== r.urgency && <button className="btn sm" onClick={() => setModal({ t: 'reason', title: 'Ubah prioritas klinis', label: 'Alasan klinis', body: { action: 'request_triage', request_id: r.request_id, decision: 'priority', urgency: u }, ok: 'Prioritas diperbarui' })}>Simpan prioritas</button>}
        <button className="btn sm" onClick={() => setModal({ t: 'reason', title: 'Minta klarifikasi', label: 'Data yang perlu dilengkapi', body: { action: 'request_triage', request_id: r.request_id, decision: 'clarify' }, ok: 'Dikembalikan untuk klarifikasi' })}>Minta klarifikasi</button>
        <button className="btn sm danger" onClick={() => setModal({ t: 'reason', title: 'Tolak permintaan', label: 'Alasan penolakan', body: { action: 'request_triage', request_id: r.request_id, decision: 'reject' }, ok: 'Permintaan ditolak' })}>Tolak</button>
      </div></div> : <Note>Verifikasi kelengkapan dan prioritas dilakukan oleh koordinator IBS / dokter berwenang. Urutan antrean bukan FIFO murni.</Note>}
  </>;
}

/* ---------- Panel: Penjadwalan ---------- */
function PanelSchedule({ data, kase, req, setModal, rooms }) {
  if (!kase) {
    const can = data.can.manage && req && (req.status === 'ACCEPTED' || (req.status === 'SUBMITTED' && req.urgency === 'EMERGENCY'));
    return <>{can ? <><Note>Permintaan siap dijadwalkan. Sistem memeriksa bentrok kamar (termasuk turnover), operator, dan anestesi sebelum jadwal disimpan.</Note>
      <button className="btn primary" disabled={!rooms.length} onClick={() => setModal({ t: 'schedule', request: req })}><CalendarClock size={16} aria-hidden="true" /> Jadwalkan sekarang</button></>
      : <Note>Menunggu penjadwalan oleh koordinator IBS{req?.target_date ? ` (target ${dmy(req.target_date)})` : ''}.</Note>}</>;
  }
  const editable = data.can.manage && ['PLANNED', 'CONFIRMED', 'PREPARATION'].includes(kase.status);
  return <>
    <div className="or-kvs">
      <Kv k="Kamar">{kase.room_code} · {kase.room_name}</Kv><Kv k="Waktu">{dmy(kase.scheduled_start)} · {hm(kase.scheduled_start)}–{hm(kase.scheduled_end)} ({mins(kase.scheduled_start, kase.scheduled_end)} mnt)</Kv>
      <Kv k="Dokter anestesi">{kase.anesthesiologist_name}</Kv><Kv k="Tujuan pascaoperasi">{DESTINATION[kase.destination]}</Kv>
      <Kv k="Episode bedah">{kase.sce_number}</Kv>{kase.override_reason && <Kv k="Override jadwal">{kase.override_reason}</Kv>}
    </div>
    {kase.team?.length > 0 && <div className="or-team-v">{kase.team.map((t, i) => <span key={i}><small>{t.role}</small>{t.name}</span>)}</div>}
    {kase.status_reason && <Note tone="warn">{kase.status_reason}</Note>}
    {editable && <div className="or-acts"><button className="btn sm" disabled={!rooms.length} onClick={() => setModal({ t: 'schedule', kase })}><CalendarClock size={14} aria-hidden="true" /> Ubah jadwal</button>
      <button className="btn sm danger" onClick={() => setModal({ t: 'reason', title: `Tunda / batalkan ${kase.number}`, label: 'Alasan (dipakai untuk analitik penundaan)', min: 10, categories: true, requeue: true, body: { action: 'case_cancel', case_id: kase.case_id }, ok: 'Case dibatalkan' })}>Tunda / batalkan</button></div>}
  </>;
}

/* ---------- Panel: Persiapan ---------- */
function Readiness({ items, go }) {
  const IC = { ok: <Check size={14} strokeWidth={3} />, pending: <Timer size={14} />, missing: <X size={14} />, na: <span>–</span> };
  return <ul className="or-ready">{items.map(i => <li key={i.key} className={i.state}><span className="or-ready-ic" aria-hidden="true">{IC[i.state]}</span><div><b>{i.label}</b>{i.hint && <small>{i.hint}</small>}</div>
    {go && i.key.startsWith('consent') && i.state !== 'ok' && <button className="btn sm" onClick={() => go('consent')}>Buka Persetujuan <ExternalLink size={13} aria-hidden="true" /></button>}</li>)}</ul>;
}
function PanelPrep({ kase, req, data, act, go, setModal }) {
  const [pa, setPa] = useState(null);
  if (!kase) return <><Note>Persiapan aktif setelah dijadwalkan. Kelengkapan yang sudah dapat disiapkan:</Note><Readiness items={req?.readiness.items || []} go={go} /></>;
  const can = data.can.periop && ['CONFIRMED', 'PREPARATION'].includes(kase.status);
  const ready = kase.readiness;
  const toggle = (key, v) => act({ action: 'prep', case_id: kase.case_id, items: { [key]: v } });
  const a = kase.anesthesia || {};
  const prepKeys = ready.items.filter(i => i.key.startsWith('prep.')).map(i => i.key.slice(5));
  return <>
    <Readiness items={ready.items.filter(i => !i.key.startsWith('prep.'))} go={go} />
    <div className="or-sub"><h5><Syringe size={15} aria-hidden="true" /> Asesmen pra-anestesi</h5>
      {a.asa && !pa ? <div className="or-kvs"><Kv k="ASA">{a.asa}{a.emergency ? 'E' : ''}</Kv><Kv k="Mallampati">{a.mallampati}</Kv><Kv k="Rencana">{ANESTHESIA[a.plan]}</Kv><Kv k="Jalan napas">{a.airway}</Kv><Kv k="Oleh">{a.by_name} · {fmt(a.at)}</Kv>
        {a.risk && <Kv k="Risiko">{a.risk}</Kv>}</div> : !pa && <Note>Belum ada asesmen pra-anestesi.</Note>}
      {can && !pa && <button className="btn sm" onClick={() => setPa({ asa: a.asa || '', emergency: !!a.emergency, mallampati: a.mallampati || '', airway: a.airway || '', plan: a.plan || (kase.anesthesia_type !== 'TBD' ? kase.anesthesia_type : 'GENERAL'), risk: a.risk || '' })}>{a.asa ? 'Perbarui' : 'Isi asesmen'}</button>}
      {pa && <div className="or-form">
        <div className="or-grid">
          <label>ASA<div className="or-seg">{[1, 2, 3, 4, 5, 6].map(n => <button type="button" key={n} className={Number(pa.asa) === n ? 'on' : ''} onClick={() => setPa({ ...pa, asa: n })}>{n}</button>)}</div></label>
          <label>Mallampati<div className="or-seg">{['1', '2', '3', '4'].map(n => <button type="button" key={n} className={pa.mallampati === n ? 'on' : ''} onClick={() => setPa({ ...pa, mallampati: n })}>{n}</button>)}</div></label>
          <label>Teknik<select value={pa.plan} onChange={e => setPa({ ...pa, plan: e.target.value })}>{['GENERAL', 'REGIONAL', 'LOCAL', 'SEDATION', 'COMBINED'].map(k => <option key={k} value={k}>{ANESTHESIA[k]}</option>)}</select></label>
        </div>
        <label className="or-tick"><input type="checkbox" checked={pa.emergency} onChange={e => setPa({ ...pa, emergency: e.target.checked })} /> Emergensi (E)</label>
        <label>Penilaian jalan napas<input value={pa.airway} onChange={e => setPa({ ...pa, airway: e.target.value })} placeholder="mis. bukaan mulut 3 jari, TMD > 6 cm, leher bebas" /></label>
        <label>Risiko & rencana khusus<textarea rows={2} value={pa.risk} onChange={e => setPa({ ...pa, risk: e.target.value })} /></label>
        <div className="or-acts"><button className="btn sm" onClick={() => setPa(null)}>Batal</button><button className="btn primary sm" disabled={!pa.asa} onClick={() => act({ action: 'preanesthesia', case_id: kase.case_id, ...pa }, 'Asesmen pra-anestesi disimpan').then(() => setPa(null)).catch(() => {})}>Simpan</button></div>
      </div>}
    </div>
    <div className="or-sub"><h5><ShieldCheck size={15} aria-hidden="true" /> Penandaan lokasi operasi</h5>
      <p className="or-hint">Penanda digital melengkapi — bukan pengganti — penandaan fisik pada pasien dan verifikasi saat Sign In/Time Out.</p>
      {kase.procedures.map(p => <Marking key={p.procedure_id} p={p} kase={kase} can={data.can.periop && !['SIGNED_OUT', 'RECOVERY', 'COMPLETED', 'CANCELLED', 'ABORTED'].includes(kase.status)} act={act} setModal={setModal} />)}
    </div>
    <div className="or-sub"><h5><ClipboardCheck size={15} aria-hidden="true" /> Checklist persiapan pasien</h5>
      <ul className="or-checks">{PREP_ITEMS.filter(([k]) => prepKeys.includes(k)).map(([k, label, crit]) => { const v = kase.prep?.[k]; return (
        <li key={k}><label className={`or-cb${v?.v ? ' on' : ''}`}><input type="checkbox" checked={!!v?.v} disabled={!can} onChange={e => toggle(k, e.target.checked)} /><span>{label}{crit && <i title="Wajib">*</i>}</span>{v?.v && <small>{v.by_name} · {hm(v.at)}</small>}</label></li>); })}</ul>
    </div>
    {data.can.periop && ['CONFIRMED', 'PREPARATION'].includes(kase.status) && <div className="or-cta">
      <div><b>Pasien siap dibawa ke kamar operasi?</b><small>{ready.ready ? 'Semua item kritis lengkap.' : `${ready.total - ready.done} item kritis belum lengkap — hanya dapat dilanjutkan dengan pengecualian beralasan.`}</small></div>
      <InOrButton kase={kase} ready={ready} act={act} setModal={setModal} />
    </div>}
  </>;
}
function InOrButton({ kase, ready, act, setModal }) {
  const go = () => act({ action: 'advance', step: 'in_or', case_id: kase.case_id, version: kase.version }, 'Pasien masuk kamar operasi', {
    onError: e => {
      if (e.data?.code === 'ORMS-NOT-READY') setModal({ t: 'reason', title: 'Pengecualian kesiapan', label: `Belum lengkap: ${e.data.missing.map(m => m.label).join(', ')}. Alasan klinis melanjutkan`, min: 10, tone: 'warn',
        body: { action: 'advance', step: 'in_or', case_id: kase.case_id, exception: true }, ok: 'Pasien masuk kamar operasi (dengan pengecualian)' });
      else throw e;
    } }).catch(() => {});
  return <button className={`btn ${ready.ready ? 'primary' : ''}`} onClick={go}><LogIn size={16} aria-hidden="true" /> Pasien masuk kamar operasi</button>;
}
const MARK = { OPERATOR_CONFIRMED: ['Dikonfirmasi operator', 'info'], PHYSICAL_VERIFIED: ['Penandaan fisik terverifikasi', 'ok'], NOT_REQUIRED: ['Tidak diperlukan', 'mute'] };
function Marking({ p, can, act, setModal, kase }) {
  const m = p.marking || {};
  const needs = ['RIGHT', 'LEFT', 'BILATERAL'].includes(p.laterality);
  const save = status => act({ action: 'marking', case_id: kase.case_id, procedure_id: p.procedure_id, status, laterality: p.laterality }, 'Penandaan diperbarui');
  return (
    <div className={`or-mark ${needs ? 'need' : ''}`}>
      <div className="or-mark-side" aria-hidden="true"><Body lat={p.laterality} /></div>
      <div className="or-mark-b">
        <b>{p.name}</b><div className="or-mark-tags"><Lat v={p.laterality} />{p.region && <span className="or-chip">{p.region}</span>}{m.status ? <span className={`dc-pill ${MARK[m.status][1]}`}>{MARK[m.status][0]}</span> : needs && <span className="dc-pill warn">Belum ditandai</span>}{m.reverify && <span className="dc-pill bad">Re-verifikasi</span>}</div>
        {m.by_name && <small>{m.by_name} · {fmt(m.at)} · versi {m.version}{m.note ? ` — ${m.note}` : ''}</small>}
        {can && <div className="or-acts">
          {needs && m.status !== 'OPERATOR_CONFIRMED' && m.status !== 'PHYSICAL_VERIFIED' && <button className="btn sm" onClick={() => save('OPERATOR_CONFIRMED').catch(() => {})}>Konfirmasi operator</button>}
          {needs && m.status !== 'PHYSICAL_VERIFIED' && <button className="btn sm primary" onClick={() => save('PHYSICAL_VERIFIED').catch(() => {})}><Check size={14} aria-hidden="true" /> Penandaan fisik terverifikasi</button>}
          {!needs && !m.status && <button className="btn sm" onClick={() => setModal({ t: 'reason', title: 'Penandaan tidak diperlukan', label: 'Alasan', body: { action: 'marking', case_id: kase.case_id, procedure_id: p.procedure_id, status: 'NOT_REQUIRED', laterality: p.laterality }, field: 'note', ok: 'Dicatat' })}>Tidak diperlukan</button>}
          <button className="btn sm" onClick={() => setModal({ t: 'reason', title: `Ubah lateralitas — ${p.name}`, label: 'Alasan perubahan (versi lama tetap tersimpan, re-verifikasi diaktifkan)', field: 'note', select: { name: 'laterality', value: p.laterality, options: LATERALITY },
            body: { action: 'marking', case_id: kase.case_id, procedure_id: p.procedure_id, status: 'OPERATOR_CONFIRMED' }, ok: 'Lateralitas diubah — lakukan verifikasi ulang' })}>Ubah lateralitas</button>
        </div>}
      </div>
    </div>
  );
}
/* Siluet tubuh 2D (tampak depan) dengan penanda sisi — ilustrasi standar, bukan citra pasien. Kanan pasien = kiri layar. */
function Body({ lat }) {
  const R = lat === 'RIGHT' || lat === 'BILATERAL', L = lat === 'LEFT' || lat === 'BILATERAL', M = lat === 'MIDLINE';
  return <svg viewBox="0 0 60 100" width="52" height="86" role="img" aria-label="Ilustrasi anatomi standar, tampak depan">
    <g fill="var(--or-body)" stroke="var(--line)" strokeWidth="1"><circle cx="30" cy="11" r="8" /><rect x="19" y="21" width="22" height="34" rx="7" /><rect x="10" y="23" width="8" height="30" rx="4" /><rect x="42" y="23" width="8" height="30" rx="4" /><rect x="20" y="55" width="9" height="40" rx="4" /><rect x="31" y="55" width="9" height="40" rx="4" /></g>
    {R && <rect x="8" y="20" width="22" height="78" rx="6" fill="var(--danger)" opacity=".18" />}{L && <rect x="30" y="20" width="22" height="78" rx="6" fill="var(--brand)" opacity=".18" />}{M && <rect x="27" y="20" width="6" height="40" rx="3" fill="var(--warn)" opacity=".4" />}
    <text x="3" y="99" fontSize="8" fill="var(--muted)">Ka</text><text x="49" y="99" fontSize="8" fill="var(--muted)">Ki</text></svg>;
}

/* ---------- Panel: Checklist WHO ---------- */
function PanelChecklist({ phase, kase, data, act, setModal, toStage }) {
  const def = CHECKLIST[phase];
  const cl = kase?.checklists.find(c => c.phase === phase);
  const [busy, setBusy] = useState(false);
  if (!kase) return <Note>Checklist keselamatan bedah aktif setelah pasien dijadwalkan.</Note>;
  const done = cl?.status === 'DONE';
  const items = cl?.items || {};
  const can = data.can.periop && !done && !['COMPLETED', 'CANCELLED', 'ABORTED'].includes(kase.status);
  const req = def.items.filter(x => x[2]);
  const [opt, setOpt] = useState({}); // centang tampil seketika; dikembalikan bila server menolak
  const toggle = (key, v) => { setOpt(o => ({ ...o, [key]: v })); act({ action: 'checklist', case_id: kase.case_id, phase, items: { [key]: v } }).catch(() => {}).finally(() => setOpt(o => { const n = { ...o }; delete n[key]; return n; })); };
  const isOn = k => (k in opt ? opt[k] : !!items[k]?.v);
  const okN = req.filter(([k]) => isOn(k)).length;
  // Penghambat penguncian — dijelaskan spesifik beserta aksi langsung (sebelumnya hanya "Tahap sebelumnya belum selesai")
  const phDone = p => kase.checklists.some(c => c.phase === p && c.status === 'DONE');
  const preOr = ['CONFIRMED', 'PREPARATION'].includes(kase.status);
  const latBad = kase.procedures.filter(p => ['RIGHT', 'LEFT', 'BILATERAL'].includes(p.laterality) && !['NOT_PERFORMED', 'ABORTED'].includes(p.status) && (p.marking?.status !== 'PHYSICAL_VERIFIED' || (p.marking?.laterality && p.marking.laterality !== p.laterality)));
  const procOpen = kase.procedures.filter(p => ['PLANNED', 'VERIFIED', 'IN_PROGRESS'].includes(p.status));
  const blockers = [];
  if (phase === 'SIGN_IN' && preOr) blockers.push({ k: 'inor', text: 'Pasien belum tercatat masuk kamar operasi.' });
  if (phase === 'TIME_OUT' && !phDone('SIGN_IN')) blockers.push({ k: 'prev', text: 'Sign In belum dikunci.', stage: 'signin', btn: 'Buka Sign In' });
  if (phase === 'TIME_OUT' && latBad.length) blockers.push({ k: 'lat', text: `Penandaan lokasi (sisi) belum diverifikasi fisik: ${latBad.map(p => p.name).join(', ')}.` });
  if (phase === 'SIGN_OUT' && !phDone('TIME_OUT')) blockers.push({ k: 'prev', text: 'Time Out belum dikunci.', stage: 'timeout', btn: 'Buka Time Out' });
  if (phase === 'SIGN_OUT' && phDone('TIME_OUT') && procOpen.length) blockers.push({ k: 'proc', text: `${procOpen.length} prosedur belum selesai / belum ditandai tidak dikerjakan.`, stage: 'procedure', btn: 'Buka Tindakan' });
  const remain = req.length - okN;
  const ready = !blockers.length && remain === 0;
  return <>
    <div className="or-cl-h"><span className="or-cl-when">{def.when}</span><span className={`or-cl-n ${okN === req.length ? 'ok' : ''}`}>{okN}/{req.length} wajib</span>{done && <span className="dc-pill ok"><Lock size={12} aria-hidden="true" /> {cl.by_name} · {hm(cl.completed_at)}</span>}</div>
    {can && blockers.length > 0 && <ul className="or-blk">{blockers.map(b => <li key={b.k}><AlertTriangle size={15} aria-hidden="true" /><span>{b.text}</span>
      {b.k === 'inor' && <InOrButton kase={kase} ready={kase.readiness} act={act} setModal={setModal} />}
      {b.stage && <button type="button" className="btn sm" onClick={() => toStage?.(b.stage)}>{b.btn}</button>}</li>)}</ul>}
    {phase === 'TIME_OUT' && kase.procedures.some(p => p.laterality !== 'NA') && <div className="or-lat-band">{kase.procedures.filter(p => p.laterality !== 'NA').map(p => <span key={p.procedure_id}><b>{p.name}</b><Lat v={p.laterality} />{p.marking?.status === 'PHYSICAL_VERIFIED' ? <small className="ok">✓ penandaan fisik</small> : <small className="bad">✗ belum terverifikasi</small>}</span>)}</div>}
    {phase === 'TIME_OUT' && can && latBad.length > 0 && <div className="or-sub">{latBad.map(p => <Marking key={p.procedure_id} p={p} kase={kase} can={data.can.periop} act={act} setModal={setModal} />)}</div>}
    <ul className="or-checks">{def.items.map(([k, label, r]) => { const v = items[k]; return (
      <li key={k}><label className={`or-cb${isOn(k) ? ' on' : ''}`}><input type="checkbox" checked={isOn(k)} disabled={!can} onChange={e => toggle(k, e.target.checked)} /><span>{label}{r && <i title="Wajib">*</i>}</span>{isOn(k) && v?.v && <small>{v.by_name} · {hm(v.at)}</small>}</label></li>); })}</ul>
    {can && <div className={`or-cta${ready ? '' : ' wait'}`}><div><b>{ready ? `Siap mengunci ${def.label}` : `Kunci ${def.label}`}</b><small>{ready ? 'Konfirmasi dilakukan verbal bersama tim; identitas pengisi & waktu tercatat.' : blockers.length ? 'Selesaikan hal di atas lebih dulu.' : `${remain} item wajib (*) belum dicentang.`}</small></div>
      <button className="btn primary" disabled={busy || !ready || Object.keys(opt).length > 0} onClick={() => { setBusy(true); act({ action: 'checklist', case_id: kase.case_id, phase, complete: true }, `${def.label} selesai`).catch(() => {}).finally(() => setBusy(false)); }}><Lock size={15} aria-hidden="true" /> Kunci {def.label}</button></div>}
    {phase === 'SIGN_IN' && done && data.can.periop && !kase.times?.anesthesia_start && ['SIGNED_IN', 'IN_PROCEDURE'].includes(kase.status) &&
      <div className="or-acts"><button className="btn sm" onClick={() => act({ action: 'advance', step: 'anesthesia_start', case_id: kase.case_id }, 'Induksi anestesi dicatat').catch(() => {})}><Syringe size={14} aria-hidden="true" /> Catat induksi anestesi sekarang</button></div>}
    {phase === 'SIGN_IN' && kase.times?.anesthesia_start && <Note>Induksi anestesi: {fmt(kase.times.anesthesia_start)}</Note>}
    {phase === 'SIGN_OUT' && done && kase.status === 'SIGNED_OUT' && data.can.periop && <div className="or-cta"><div><b>Pindahkan pasien ke PACU</b><small>Waktu keluar kamar operasi menjadi dasar turnover & utilisasi.</small></div>
      <button className="btn primary" onClick={() => act({ action: 'advance', step: 'out_or', case_id: kase.case_id }, 'Pasien keluar kamar → PACU').catch(() => {})}><LogOut size={15} aria-hidden="true" /> Keluar kamar → PACU</button></div>}
  </>;
}

/* ---------- Panel: Tindakan (lane per prosedur, dapat paralel) ---------- */
function PanelProcedures({ kase, data, act, setModal }) {
  if (!kase) return <Note>Prosedur ditetapkan saat penjadwalan; tiap prosedur memiliki operator, lokasi, dan laporan sendiri.</Note>;
  const t0 = kase.times?.in_or || kase.scheduled_start;
  const tEnd = kase.times?.out_or || (['IN_PROCEDURE', 'SIGNED_IN', 'IN_OR', 'SIGNED_OUT'].includes(kase.status) ? new Date().toISOString() : kase.scheduled_end);
  const span = Math.max(30, mins(t0, tEnd));
  const pos = t => `${Math.min(100, Math.max(0, (mins(t0, t) / span) * 100))}%`;
  const timeOutDone = kase.checklists.some(c => c.phase === 'TIME_OUT' && c.status === 'DONE');
  const running = ['IN_PROCEDURE'].includes(kase.status);
  return <>
    {!timeOutDone && !['COMPLETED', 'RECOVERY', 'SIGNED_OUT'].includes(kase.status) && <Note tone="warn"><Lock size={14} aria-hidden="true" /> Insisi terkunci sampai Time Out selesai.</Note>}
    <div className="or-lanes">
      <div className="or-lane-axis"><span>{hm(t0)}</span><span>{hm(tEnd)}</span></div>
      {kase.times?.anesthesia_start && <div className="or-lane anes"><span className="or-lane-l">Anestesi</span><div className="or-lane-track"><i style={{ left: pos(kase.times.anesthesia_start), right: `calc(100% - ${pos(kase.times.anesthesia_end || tEnd)})` }} /></div></div>}
      {kase.procedures.map(p => <div key={p.procedure_id} className={`or-lane ${p.status.toLowerCase()}`}><span className="or-lane-l">#{p.seq} {p.specialty || p.name}</span>
        <div className="or-lane-track">{p.started_at && <i style={{ left: pos(p.started_at), right: `calc(100% - ${pos(p.ended_at || tEnd)})` }} />}</div></div>)}
    </div>
    <div className="or-pcards">{kase.procedures.map(p => <article key={p.procedure_id} className={`or-pcard ${p.status.toLowerCase()}`}>
      <header><span className="or-seq">{p.seq}</span><div><b>{p.name}</b><small>{[p.code && `ICD-9 ${p.code}`, p.specialty, p.region].filter(Boolean).join(' · ')}</small></div><Lat v={p.laterality} /></header>
      <div className="or-pcard-m"><span>Operator: <b>{p.operator_name || '—'}</b></span><ProcPill s={p.status} />{p.started_at && <span>{hm(p.started_at)}–{p.ended_at ? hm(p.ended_at) : '…'}{p.ended_at ? ` (${mins(p.started_at, p.ended_at)} mnt)` : ''}</span>}</div>
      {p.status_reason && <small className="or-hint">{p.status_reason}</small>}
      <div className="or-acts">
        {data.can.periop && ['PLANNED', 'VERIFIED'].includes(p.status) && <button className="btn sm primary" disabled={!timeOutDone} onClick={() => act({ action: 'advance', step: 'proc_start', case_id: kase.case_id, procedure_id: p.procedure_id }, `Insisi #${p.seq} dimulai`).catch(() => {})}><Scissors size={14} aria-hidden="true" /> Mulai</button>}
        {data.can.periop && p.status === 'IN_PROGRESS' && <button className="btn sm primary" onClick={() => act({ action: 'advance', step: 'proc_end', case_id: kase.case_id, procedure_id: p.procedure_id }, `Prosedur #${p.seq} selesai`).catch(() => {})}><Check size={14} aria-hidden="true" /> Selesai</button>}
        {data.can.periop && ['PLANNED', 'VERIFIED'].includes(p.status) && running && <button className="btn sm" onClick={() => setModal({ t: 'reason', title: `Tidak dikerjakan — ${p.name}`, label: 'Alasan', body: { action: 'advance', step: 'proc_skip', case_id: kase.case_id, procedure_id: p.procedure_id }, ok: 'Dicatat' })}>Tidak dikerjakan</button>}
        {(data.can.periop || p.report_status !== 'NONE') && <button className="btn sm" onClick={() => setModal({ t: 'report', p })}><FileText size={14} aria-hidden="true" /> Laporan {p.report_status === 'SIGNED' ? '✓' : p.report_status === 'DRAFT' ? '(draft)' : ''}</button>}
      </div>
    </article>)}</div>
    {(data.can.periop || data.can.manage) && !['SIGNED_OUT', 'RECOVERY', 'COMPLETED', 'CANCELLED', 'ABORTED'].includes(kase.status) && <button className="btn sm" onClick={() => setModal({ t: 'addproc' })}><Plus size={14} aria-hidden="true" /> Tambah prosedur / KSM lain</button>}
  </>;
}

/* ---------- Panel: Pemulihan (PACU) ---------- */
function PanelRecovery({ kase, data, act }) {
  const [f, setF] = useState({ scores: {}, pain: '', ponv: false, sbp: '', hr: '', spo2_val: '', note: '' });
  if (!kase || !['RECOVERY', 'COMPLETED'].includes(kase.status)) return <Note>Pemantauan pemulihan dimulai setelah Sign Out dan pasien keluar kamar operasi.</Note>;
  const list = kase.pacu || [];
  const total = aldreteTotal(f.scores); const full = ALDRETE.every(([k]) => [0, 1, 2].includes(f.scores[k]));
  const can = data.can.periop && kase.status === 'RECOVERY';
  return <>
    {list.length > 0 && <div className="or-pacu-trend" role="img" aria-label="Tren skor Aldrete">{list.map((o, i) => <span key={i} className={o.total >= ALDRETE_OK ? 'ok' : ''} style={{ '--h': `${o.total * 10}%` }} title={`${hm(o.at)} — ${o.total}/10`}><b>{o.total}</b><small>{hm(o.at)}</small></span>)}</div>}
    {list.length > 0 && <ul className="or-pacu-list">{[...list].reverse().slice(0, 6).map((o, i) => <li key={i}><b className={o.total >= ALDRETE_OK ? 'ok' : 'warn'}>{o.total}/10</b><span>{hm(o.at)} · nyeri {o.pain ?? '-'} · TD {o.sbp || '-'} · N {o.hr || '-'} · SpO₂ {o.spo2_val || '-'}%{o.ponv ? ' · PONV' : ''}</span><small>{o.by_name}</small></li>)}</ul>}
    {can && <div className="or-sub"><h5><Activity size={15} aria-hidden="true" /> Observasi Aldrete <span className={`or-score ${total >= ALDRETE_OK ? 'ok' : ''}`}>{full ? `${total}/10` : '—'}</span></h5>
      {ALDRETE.map(([k, label, opts]) => <div key={k} className="or-ald"><span>{label}</span><div className="or-seg wide">{opts.map((o, v) => <button type="button" key={v} className={f.scores[k] === v ? 'on' : ''} onClick={() => setF({ ...f, scores: { ...f.scores, [k]: v } })} title={o}><b>{v}</b><small>{o}</small></button>)}</div></div>)}
      <div className="or-grid">
        <label>Nyeri (0–10)<input type="number" min="0" max="10" value={f.pain} onChange={e => setF({ ...f, pain: e.target.value })} /></label>
        <label>TD sistolik<input type="number" value={f.sbp} onChange={e => setF({ ...f, sbp: e.target.value })} /></label>
        <label>Nadi<input type="number" value={f.hr} onChange={e => setF({ ...f, hr: e.target.value })} /></label>
        <label>SpO₂ %<input type="number" value={f.spo2_val} onChange={e => setF({ ...f, spo2_val: e.target.value })} /></label>
      </div>
      <label className="or-tick"><input type="checkbox" checked={f.ponv} onChange={e => setF({ ...f, ponv: e.target.checked })} /> Mual / muntah pascaoperasi (PONV)</label>
      <div className="or-acts"><button className="btn primary sm" disabled={!full} onClick={() => act({ action: 'pacu', case_id: kase.case_id, ...f }, 'Observasi tersimpan', { msg: r => `Aldrete ${r.total}/10${r.total >= ALDRETE_OK ? ' — layak pindah' : ''}` }).then(() => setF({ scores: {}, pain: '', ponv: false, sbp: '', hr: '', spo2_val: '', note: '' })).catch(() => {})}>Simpan observasi</button></div>
    </div>}
  </>;
}

/* ---------- Panel: Serah terima ---------- */
function PanelHandover({ kase, data, act }) {
  const last = kase?.pacu?.at(-1);
  const auto = kase ? [`Tindakan: ${kase.procedures.map(p => `${p.name}${p.laterality !== 'NA' ? ` (${LATERALITY[p.laterality]})` : ''} — ${p.status === 'COMPLETED' ? 'selesai' : p.status}`).join('; ')}`,
    `Anestesi: ${ANESTHESIA[kase.anesthesia_type] || kase.anesthesia_type}${kase.anesthesia?.asa ? `, ASA ${kase.anesthesia.asa}` : ''}`, last ? `Aldrete terakhir ${last.total}/10, nyeri ${last.pain ?? '-'}` : ''].filter(Boolean).join('\n') : '';
  const [f, setF] = useState({ to_unit: kase?.destination === 'ICU' || kase?.destination === 'HCU' ? kase.destination : kase?.destination === 'RJ' ? 'RJ' : kase?.destination === 'ODC' ? 'ODC' : 'RWI', receiver: '', summary: auto, instructions: '', risks: '', reason: '' });
  if (!kase) return <Note>Serah terima dilakukan setelah pemulihan.</Note>;
  const h = kase.handover || {};
  if (kase.status === 'COMPLETED') return <><Note tone="ok"><Check size={15} aria-hidden="true" /> Diserahkan ke <b>{h.to_unit}</b> — diterima {h.receiver} · {fmt(h.at)} (oleh {h.by_name}).</Note>
    <div className="or-kvs"><Kv k="Ringkasan">{h.summary}</Kv><Kv k="Instruksi">{h.instructions}</Kv><Kv k="Risiko">{h.risks}</Kv>{h.reason && <Kv k="Alasan klinis">{h.reason}</Kv>}</div></>;
  if (kase.status !== 'RECOVERY' || !data.can.periop) return <Note>Serah terima tersedia saat pasien dalam pemulihan.</Note>;
  const low = !['ICU', 'HCU'].includes(f.to_unit) && (!last || last.total < ALDRETE_OK);
  return <div className="or-form">
    {low && <Note tone="warn"><AlertTriangle size={15} aria-hidden="true" /> {last ? `Skor Aldrete terakhir ${last.total}/10 (< ${ALDRETE_OK}).` : 'Belum ada observasi Aldrete.'} Pindah ke ruangan memerlukan alasan klinis, atau pilih ICU/HCU.</Note>}
    <div className="or-grid"><label>Unit penerima<select value={f.to_unit} onChange={e => setF({ ...f, to_unit: e.target.value })}>{[['RWI', 'Rawat inap'], ['ICU', 'ICU'], ['HCU', 'HCU'], ['ODC', 'One Day Care'], ['RJ', 'Pulang / rawat jalan'], ['IGD', 'IGD']].map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Diterima oleh<input value={f.receiver} onChange={e => setF({ ...f, receiver: e.target.value })} placeholder="Nama perawat/dokter penerima" /></label></div>
    <label>Ringkasan (otomatis dari case — dapat disunting)<textarea rows={3} value={f.summary} onChange={e => setF({ ...f, summary: e.target.value })} /></label>
    <label>Instruksi pascaoperasi<textarea rows={2} value={f.instructions} onChange={e => setF({ ...f, instructions: e.target.value })} placeholder="Analgesia, mobilisasi, drain, diet, monitoring…" /></label>
    <label>Risiko / perhatian<input value={f.risks} onChange={e => setF({ ...f, risks: e.target.value })} /></label>
    {low && <label>Alasan klinis<input value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} placeholder="Min. 10 karakter" /></label>}
    <div className="or-acts"><button className="btn primary" disabled={f.receiver.trim().length < 3} onClick={() => act({ action: 'handover', case_id: kase.case_id, ...f }, 'Serah terima selesai — case ditutup').catch(() => {})}><Handshake size={16} aria-hidden="true" /> Serahkan & tutup case</button></div>
  </div>;
}

/* ---------- Timeline event ---------- */
function Timeline({ events }) {
  const [open, setOpen] = useState(false);
  if (!events.length) return null;
  return <section className={`or-tl ${open ? 'open' : ''}`}><button type="button" className="or-tl-h" onClick={() => setOpen(!open)} aria-expanded={open}><Activity size={15} aria-hidden="true" /> Jejak & timeline ({events.length})<ChevronDown size={16} aria-hidden="true" /></button>
    {open && <ol>{events.map(e => <li key={e.id}><time>{fmt(e.occurred_at)}</time><div><b>{EVENT[e.event_type] || e.event_type}</b>{e.payload?.procedure && <small> · {e.payload.procedure}</small>}{e.note && <small> — {e.note}</small>}<small className="or-tl-by">{e.actor_name}</small></div></li>)}</ol>}</section>;
}

/* ---------- Modal: alasan generik ---------- */
const CATS = [['PASIEN', 'Kondisi pasien'], ['PERSIAPAN', 'Persiapan belum lengkap'], ['KAMAR', 'Kamar / alat'], ['TIM', 'Operator / tim'], ['DARAH', 'Darah / implan'], ['BED', 'Bed pascaoperasi'], ['EMERGENSI', 'Didahului cito'], ['LAINNYA', 'Lainnya']];
function ReasonModal({ title, label, body, ok, min = 5, field = 'reason', select, categories, requeue, tone, act, onClose }) {
  const [v, setV] = useState(''); const [sel, setSel] = useState(select?.value || ''); const [cat, setCat] = useState('PASIEN'); const [rq, setRq] = useState(true); const [busy, setBusy] = useState(false);
  return <Modal title={<span className="or-mt">{tone === 'warn' && <AlertTriangle size={17} aria-hidden="true" />} {title}</span>} onClose={onClose}
    footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || v.trim().length < min} onClick={async () => { setBusy(true); try { await act({ ...body, [field]: v, ...(select ? { [select.name]: sel } : {}), ...(categories ? { category: cat } : {}), ...(requeue ? { requeue: rq } : {}) }, ok); onClose(); } catch { /* toast sudah tampil */ } finally { setBusy(false); } }}>Simpan</button></>}>
    {select && <label>Lateralitas baru<select value={sel} onChange={e => setSel(e.target.value)}>{Object.entries(select.options).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
    {categories && <label>Kategori penyebab<select value={cat} onChange={e => setCat(e.target.value)}>{CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
    <label>{label}<textarea rows={3} value={v} onChange={e => setV(e.target.value)} autoFocus /></label>
    <small className="or-hint">Minimal {min} karakter · tercatat di jejak audit.</small>
    {requeue && <label className="or-tick"><input type="checkbox" checked={rq} onChange={e => setRq(e.target.checked)} /> Kembalikan permintaan ke antrean untuk dijadwalkan ulang</label>}
  </Modal>;
}

/* ---------- Modal: laporan operasi per prosedur ---------- */
const RFIELDS = [['pre_dx', 'Diagnosis prabedah', 1], ['post_dx', 'Diagnosis pascabedah *', 1], ['findings', 'Temuan intraoperatif *', 3], ['technique', 'Teknik & langkah tindakan *', 4],
  ['complications', 'Komplikasi', 1], ['blood_loss', 'Perkiraan perdarahan (ml)', 1], ['implants', 'Implan / alat terpasang', 1], ['specimens', 'Spesimen (PA/kultur)', 1], ['drains', 'Drain', 1], ['plan', 'Instruksi & rencana pascabedah', 2]];
function ReportModal({ p, kase, me, act, onClose }) {
  const [r, setR] = useState(() => ({ pre_dx: '', post_dx: '', ...(p.report || {}) }));
  const [pw, setPw] = useState(''); const [sign, setSign] = useState(false); const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState({ addendum: '', reason: '' });
  const signed = p.report_status === 'SIGNED';
  const mine = !p.operator_id || p.operator_id === me;
  const save = async doSign => { setBusy(true); try { await act({ action: 'report', case_id: kase.case_id, procedure_id: p.procedure_id, report: r, sign: doSign, password: doSign ? pw : undefined }, doSign ? 'Laporan ditandatangani' : 'Draft laporan tersimpan'); onClose(); } catch { /* */ } finally { setBusy(false); } };
  return <Modal wide title={<span className="or-mt"><FileText size={18} aria-hidden="true" /> Laporan operasi #{p.seq} — {p.name}</span>} onClose={onClose}
    footer={signed ? <><button className="btn" onClick={onClose}>Tutup</button><button className="btn primary" disabled={busy || !add.addendum.trim() || add.reason.trim().length < 5} onClick={async () => { setBusy(true); try { await act({ action: 'report', case_id: kase.case_id, procedure_id: p.procedure_id, ...add }, 'Addendum tersimpan'); onClose(); } catch { /* */ } finally { setBusy(false); } }}>Simpan addendum</button></>
      : <><button className="btn" onClick={onClose}>Batal</button><button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>{mine && <button className="btn primary" disabled={busy || !['COMPLETED', 'ABORTED'].includes(p.status)} onClick={() => (sign ? save(true) : setSign(true))}><PenLine size={15} aria-hidden="true" /> {sign ? 'Tandatangani' : 'Tandatangani…'}</button>}</>}>
    <div className="or-rep-h"><Lat v={p.laterality} /><span>Operator: <b>{p.operator_name || '—'}</b></span>{p.started_at && <span>{hm(p.started_at)}–{p.ended_at ? hm(p.ended_at) : '…'}</span>}<ProcPill s={p.status} />{signed && <span className="dc-pill ok"><Lock size={12} aria-hidden="true" /> {p.signed_by_name} · {fmt(p.signed_at)}</span>}</div>
    {!mine && !signed && <Note>Laporan ini ditandatangani oleh operatornya ({p.operator_name}). Anda dapat menyimpan draft.</Note>}
    <div className="or-rep">{RFIELDS.map(([k, label, rows]) => <label key={k} className={rows > 2 ? 'wide' : ''}>{label}{rows > 1 ? <textarea rows={rows} value={r[k] || ''} disabled={signed} onChange={e => setR({ ...r, [k]: e.target.value })} /> : <input value={r[k] || ''} disabled={signed} onChange={e => setR({ ...r, [k]: e.target.value })} />}</label>)}</div>
    {sign && !signed && <label>Konfirmasi password (tanda tangan elektronik)<input type="password" autoComplete="current-password" value={pw} onChange={e => setPw(e.target.value)} autoFocus /></label>}
    {signed && <>{(p.addenda || []).map((a, i) => <div key={i} className="or-add"><b>Addendum {i + 1}</b> · {a.by_name} · {fmt(a.at)}<p>{a.text}</p><small>Alasan: {a.reason}</small></div>)}
      <label>Addendum (koreksi setelah ditandatangani)<textarea rows={3} value={add.addendum} onChange={e => setAdd({ ...add, addendum: e.target.value })} /></label>
      <label>Alasan addendum<input value={add.reason} onChange={e => setAdd({ ...add, reason: e.target.value })} /></label></>}
  </Modal>;
}

/* ---------- Modal: tambah prosedur (multi-KSM) ---------- */
function AddProcModal({ kase, act, onClose }) {
  const [p, setP] = useState({ name: '', code: '', laterality: 'NA', specialty: '', region: '', est_minutes: 60, operator_id: null, opName: '' });
  const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const inRoom = ['IN_OR', 'SIGNED_IN', 'IN_PROCEDURE'].includes(kase.status);
  return <Modal wide title="Tambah prosedur ke case" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !p.name.trim() || (inRoom && reason.trim().length < 5)} onClick={async () => { setBusy(true); try { await act({ action: 'add_procedure', case_id: kase.case_id, ...p, reason }, 'Prosedur ditambahkan'); onClose(); } catch { /* */ } finally { setBusy(false); } }}>Tambah</button></>}>
    <p className="or-hint">Prosedur oleh KSM lain dalam sesi & kamar yang sama ditambahkan sebagai prosedur baru (laporan & operator terpisah). Bila di kamar berbeda, buat permintaan/case terpisah.</p>
    <ProcEditor p={p} onChange={setP} />
    {inRoom && <label>Alasan penambahan saat operasi (verifikasi ulang tim)<input value={reason} onChange={e => setReason(e.target.value)} /></label>}
  </Modal>;
}
function ProcEditor({ p, onChange, onRemove }) {
  return <div className="or-pe">
    <div className="or-pe-name"><CodeSearch system="ICD9" text={p.name} code={p.code} label="Nama tindakan" placeholder="Nama tindakan atau cari ICD-9-CM…"
      onText={v => onChange({ ...p, name: v, code: '' })} onPick={h => onChange({ ...p, name: h.display, code: h.code })} />
      {onRemove && <button type="button" className="icon-btn" aria-label="Hapus tindakan" onClick={onRemove}><Trash2 size={15} /></button>}</div>
    <div className="or-seg lat" role="group" aria-label="Lateralitas">{Object.entries(LATERALITY).map(([k, v]) => <button type="button" key={k} className={p.laterality === k ? `on ${k.toLowerCase()}` : ''} onClick={() => onChange({ ...p, laterality: k })}>{k === 'NA' ? 'N/A' : v}</button>)}</div>
    <div className="or-grid">
      <label>KSM / spesialisasi<input value={p.specialty} onChange={e => onChange({ ...p, specialty: e.target.value })} placeholder="mis. Orthopedi" /></label>
      <label>Regio anatomi<input value={p.region} onChange={e => onChange({ ...p, region: e.target.value })} placeholder="mis. Femur" /></label>
      <label>Estimasi (mnt)<input type="number" min="10" step="5" value={p.est_minutes} onChange={e => onChange({ ...p, est_minutes: Number(e.target.value) || 0 })} /></label>
    </div>
    <label>Operator</label><DoctorPick value={p.operator_id} label={p.opName || p.operator_name} onChange={(id, n) => onChange({ ...p, operator_id: id, opName: n })} placeholder="Cari operator…" />
  </div>;
}

/* ---------- Modal: permintaan operasi ---------- */
function RequestModal({ d, encounterId, src, edit, onClose, onDone, toast }) {
  const dx = d?.diagnoses?.find(x => x.rank === 'primary' && x.status !== 'entered-in-error');
  const [f, setF] = useState(() => edit ? { ...edit, procedures: edit.procedures.map(p => ({ ...p })), needs: { ...(edit.needs || {}) } } : {
    urgency: 'ELECTIVE', urgency_reason: '', pathway: src.type === 'RWJ' ? 'ODC' : 'RWI', diagnosis: dx ? dx.display : '', diagnosis_code: dx?.code || '', indication: '',
    procedures: [{ name: '', code: '', laterality: 'NA', specialty: '', region: '', est_minutes: 60, operator_id: null }], anesthesia_plan: 'TBD', target_date: '', needs: {}, note: '',
  });
  const [busy, setBusy] = useState(false); const [dup, setDup] = useState(null);
  const [key] = useState(() => `orq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const total = f.procedures.reduce((n, p) => n + (Number(p.est_minutes) || 0), 0);
  const okUrg = !['EMERGENCY', 'URGENT'].includes(f.urgency) || f.urgency_reason.trim().length >= 5;
  async function save(force) {
    setBusy(true);
    try {
      const body = { ...f, est_minutes: total, operator_id: f.procedures[0]?.operator_id || null, force };
      if (edit) await api('/api/orms', 'POST', { action: 'request_update', request_id: edit.request_id, version: edit.version, ...body });
      else await api('/api/orms', 'POST', { action: 'request_create', encounter_id: encounterId, idempotency_key: key, ...body });
      toast(edit ? 'Permintaan diperbarui' : 'Permintaan operasi terkirim', edit ? '' : 'Masuk antrean verifikasi IBS', 'ok'); onDone();
    } catch (e) { if (e.data?.code === 'ORMS-DUP') setDup(e.message); else toast('Belum dapat dikirim', e.message, 'warn'); }
    finally { setBusy(false); }
  }
  return <Modal wide title={<span className="or-mt"><ClipboardPlus size={18} aria-hidden="true" /> {edit ? `Perbarui ${edit.number}` : 'Permintaan operasi'}</span>} onClose={onClose}
    footer={<><button className="btn" onClick={onClose}>Batal</button>{dup && <button className="btn" disabled={busy} onClick={() => save(true)}>Tetap kirim (tindakan terpisah)</button>}<button className="btn primary" disabled={busy || !f.diagnosis.trim() || !f.procedures.some(p => p.name.trim()) || !okUrg} onClick={() => save(false)}>{busy ? 'Mengirim…' : edit ? 'Simpan & kirim ulang' : 'Kirim ke IBS'}</button></>}>
    <div className="or-src-line"><SrcPill s={src.type} /> <span>Sumber otomatis dari encounter: <b>{SOURCE[src.type]}</b> — {src.unit}</span></div>
    {dup && <Note tone="warn"><AlertTriangle size={15} aria-hidden="true" /> {dup}</Note>}
    <label>Klasifikasi urgensi<div className="or-seg urg">{Object.entries(URGENCY).map(([k, v]) => <button type="button" key={k} className={f.urgency === k ? `on ${k.toLowerCase()}` : ''} onClick={() => set('urgency', k)}><b>{v.short}</b><small>{v.target}</small></button>)}</div></label>
    {['EMERGENCY', 'URGENT'].includes(f.urgency) && <label>Alasan klinis urgensi<input value={f.urgency_reason} onChange={e => set('urgency_reason', e.target.value)} placeholder="mis. akut abdomen dengan tanda peritonitis" /></label>}
    <label>Jalur pelayanan <small className="or-hint">(terpisah dari urgensi)</small><div className="or-seg">{Object.entries(PATHWAY).map(([k, v]) => <button type="button" key={k} className={f.pathway === k ? 'on' : ''} onClick={() => set('pathway', k)}>{v}</button>)}</div></label>
    <label>Diagnosis{dx && !edit && <small className="or-hint"> · dari RME</small>}</label>
    <CodeSearch system="ICD10" text={f.diagnosis} code={f.diagnosis_code} label="Diagnosis" placeholder="Ketik nama atau kode ICD-10…"
      onText={v => setF(x => ({ ...x, diagnosis: v, diagnosis_code: '' }))} onPick={h => setF(x => ({ ...x, diagnosis: h.display, diagnosis_code: h.code }))} />
    <label>Indikasi operasi<textarea rows={2} value={f.indication} onChange={e => set('indication', e.target.value)} /></label>
    <div className="or-sub"><h5><Scissors size={15} aria-hidden="true" /> Rencana tindakan <small>· total {total} mnt</small></h5>
      {f.procedures.map((p, i) => <ProcEditor key={i} p={p} onChange={np => set('procedures', f.procedures.map((x, j) => (j === i ? np : x)))} onRemove={f.procedures.length > 1 ? () => set('procedures', f.procedures.filter((_, j) => j !== i)) : null} />)}
      <button type="button" className="btn sm" onClick={() => set('procedures', [...f.procedures, { name: '', code: '', laterality: 'NA', specialty: '', region: '', est_minutes: 60, operator_id: null }])}><Plus size={14} aria-hidden="true" /> Prosedur lain (KSM sama/berbeda, sesi yang sama)</button></div>
    <div className="or-grid">
      <label>Rencana anestesi<select value={f.anesthesia_plan} onChange={e => set('anesthesia_plan', e.target.value)}>{Object.entries(ANESTHESIA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      <label>Target tanggal<input type="date" value={f.target_date || ''} onChange={e => set('target_date', e.target.value)} /></label>
    </div>
    <label>Kebutuhan khusus</label>
    <div className="or-need-pick">{Object.entries(NEED).map(([k, v]) => <button type="button" key={k} className={f.needs[k] ? 'on' : ''} aria-pressed={!!f.needs[k]} onClick={() => set('needs', { ...f.needs, [k]: !f.needs[k] })}>{f.needs[k] && <Check size={13} aria-hidden="true" />}{v}</button>)}</div>
    <label>Alat / set khusus<input value={f.needs.special_tools || ''} onChange={e => set('needs', { ...f.needs, special_tools: e.target.value })} placeholder="opsional" /></label>
    <label>Catatan untuk IBS<textarea rows={2} value={f.note} onChange={e => set('note', e.target.value)} /></label>
  </Modal>;
}
