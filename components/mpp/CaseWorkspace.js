'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft, Stethoscope, BedDouble, Clock, Target, TrendingUp, CalendarClock, ShieldCheck, ClipboardList, Route, Users, LogOut, Activity, ClipboardCheck, ScrollText,
  Plus, Ban, ListTodo, Wallet, NotebookPen, CheckCircle2, Circle, AlertTriangle, FileHeart, ExternalLink, RefreshCw, UserCog, Repeat, Pill, FlaskConical, Info, XCircle, MinusCircle,
} from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import CostPanel from '@/components/bil/CostPanel';
import { MppHero, LosBar, LosBadge, CaseBadge, RiskBadge, Ring, CASE, DISCHARGE, CLAIM, TASK, CARE, fmtD, fmtDT, ago, dueTxt, toLocalInput, useOptions, Skel, Empty } from './common';

const TABS = [
  ['overview', 'Ringkasan', Activity], ['clinical', 'Klinis', Stethoscope], ['los', 'LOS', Clock], ['pathway', 'Pathway', Route],
  ['coord', 'Koordinasi', Users], ['discharge', 'Pulang', LogOut], ['util', 'Utilisasi', FlaskConical], ['cost', 'Biaya', Wallet], ['claim', 'Klaim', ClipboardCheck], ['audit', 'Audit', ScrollText],
];
const NOTE_T = { ASSESSMENT: 'Asesmen MPP', NOTE: 'Catatan', INTERVENTION: 'Intervensi', COORDINATION: 'Koordinasi', LOS_REASON: 'Alasan perpanjangan LOS', PATHWAY_REVIEW: 'Review pathway', UTILIZATION: 'Review utilisasi', DISCHARGE: 'Discharge planning', CLOSING: 'Penutupan case' };
const LOS_REASONS = ['Kondisi klinis belum stabil', 'Komplikasi / perburukan', 'Menunggu hasil penunjang', 'Menunggu tindakan/operasi', 'Menunggu konsultasi', 'Hambatan administrasi/penjamin', 'Keluarga/pendamping belum siap', 'Menunggu rujukan', 'Lainnya'];
const OUTCOMES = [['TERCAPAI', 'Tujuan tercapai'], ['SEBAGIAN', 'Tercapai sebagian'], ['TIDAK_TERCAPAI', 'Tidak tercapai'], ['RUJUK', 'Dirujuk'], ['MENINGGAL', 'Meninggal'], ['APS', 'Pulang atas permintaan sendiri']];
const LEVELS = ['RENDAH', 'SEDANG', 'TINGGI', 'KRITIS'];
const AUDIT = {
  CASE_OPEN: 'Case dibuka', CASE_STATUS: 'Status case diubah', CASE_ASSIGN: 'PIC MPP ditetapkan', SCREENING: 'Skrining', SCREENING_OVERRIDE: 'Skrining (override MPP)',
  NOTE_ADD: 'Catatan ditambahkan', BARRIER_ADD: 'Hambatan dicatat', BARRIER_UPDATE: 'Hambatan diperbarui', TASK_ADD: 'Tugas dibuat', TASK_UPDATE: 'Tugas diperbarui', TASK_ESCALATE: 'Tugas dieskalasi',
  DISCHARGE_PLAN_CREATE: 'Rencana pulang dibuat', DISCHARGE_PLAN_UPDATE: 'Rencana pulang diperbarui', CLAIM_CHECK: 'Checklist klaim dikonfirmasi', CLAIM_CHECK_RESET: 'Checklist kembali otomatis',
  CLAIM_STATUS: 'Status kesiapan klaim', ALERT_ACK: 'Alert diterima', ALERT_RESOLVE: 'Alert diselesaikan', ALERT_ASSIGN: 'Alert dialihkan',
};

export default function CaseWorkspace({ id }) {
  const toast = useToast();
  const opt = useOptions();
  const caseW = useCan('svc.mpp.census.case').write;
  const censusW = useCan('svc.mpp.census').write || caseW;
  const claimW = useCan('svc.mpp.census.claim').write || caseW;
  const ehr = useCan('svc.rekam_medis.worklist').read;
  const costR = useCan('svc.mpp.cost').read;
  const [d, setD] = useState(null);
  const [tab, setTab] = useState('overview');
  const [modal, setModal] = useState(null);
  const [err, setErr] = useState('');
  const load = useCallback(async (bg = false) => {
    try { setD(await api(`/api/mpp/cases/${id}`, 'GET', null, { background: bg })); setErr(''); }
    catch (e) { setErr(e.message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const t = sessionStorage.getItem('mp-tab'); if (t && TABS.some(x => x[0] === t)) setTab(t); } catch {} }, []);
  const pick = t => { setTab(t); try { sessionStorage.setItem('mp-tab', t); } catch {} };
  const act = async (payload, okMsg) => {
    try { await api(`/api/mpp/cases/${id}`, 'POST', payload); if (okMsg) toast('Tersimpan', okMsg, 'ok'); setModal(null); await load(true); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return false; }
  };

  if (err) return <div className="mp"><MppHero title="Patient Case" active="svc.mpp.census" /><Empty icon={AlertTriangle} title="Tidak dapat membuka case">{err} <Link href="/mpp/sensus">Kembali ke sensus</Link></Empty></div>;
  if (!d) return <div className="mp"><MppHero title="Patient Case" active="svc.mpp.census" /><Skel n={5} h={80} /></div>;
  const e = d.episode, c = d.case;
  const openB = d.barriers.filter(b => ['OPEN', 'IN_PROGRESS'].includes(b.status));
  const openT = d.tasks.filter(t => ['OPEN', 'IN_PROGRESS'].includes(t.status));
  const nexts = c ? (opt?.transitions?.[c.status] || []) : [];

  return (
    <div className="mp mp-ws">
      <MppHero title={e.full_name} active="svc.mpp.census" sub={`${e.mrn} · ${e.encounter_number} · ${e.gender_code === 'female' ? 'Perempuan' : e.gender_code === 'male' ? 'Laki-laki' : '–'}, ${e.age ?? '–'} th · ${e.payer_name || 'Penjamin –'}${e.sep_number ? ` · SEP ${e.sep_number}` : ''}`}
        right={<div className="row" style={{ flexWrap: 'nowrap' }}>
          <Link href="/mpp/sensus" className="btn mp-ghost" aria-label="Kembali ke sensus"><ArrowLeft size={16} /> <span className="hide-sm">Sensus</span></Link>
          {ehr && <Link href={`/rme/ehr/${id}`} className="btn mp-ghost" title="Buka EHR pasien (modul sumber)"><FileHeart size={16} /> <span className="hide-sm">EHR</span></Link>}
        </div>}>
        <div className="mp-ws-loc">
          <span><BedDouble size={14} aria-hidden="true" /> {e.ward_name} · <b>{e.bed_label}</b>{e.building_name ? ` · ${e.building_name}` : ''}</span>
          <span><Stethoscope size={14} aria-hidden="true" /> DPJP {e.dpjp_name || <i>belum ditetapkan</i>}</span>
          <span>{CARE[e.care_type] || e.care_type}{e.class_code ? ` · Kelas ${e.class_code}` : ''}</span>
          {!e.active && <span className="mp-tag t-ok">Sudah pulang {fmtD(e.discharged_at)}</span>}
          {e.readmission && <span className="mp-tag t-warn"><Repeat size={11} /> Readmisi ≤ 30 hari</span>}
        </div>
      </MppHero>

      <section className="mp-ind" aria-label="Indikator kasus">
        <div className="mp-indc s-los"><span><Clock size={15} /> Actual LOS</span><b>{d.los.actual}<small> hari</small></b><small>Masuk {fmtD(e.admitted_at)}</small></div>
        <div className="mp-indc"><span><Target size={15} /> Expected LOS</span><b>{d.los.expected}<small> hari</small></b><small title={d.los.source}>{d.los.kind === 'CP' ? 'Clinical Pathway' : d.los.kind === 'ICD' ? 'Kelompok diagnosis' : d.los.kind === 'CARE' ? 'Jenis perawatan' : 'Default'}{!d.los.verified && ' · belum disahkan'}</small></div>
        <div className={`mp-indc v-${d.los.state}`}><span><TrendingUp size={15} /> Variance</span><b>{d.los.variance > 0 ? '+' : ''}{d.los.variance}<small> hari</small></b><LosBadge s={d.los.state} /></div>
        <div className={`mp-indc${e.edd_passed ? ' v-OVER' : ''}`}><span><CalendarClock size={15} /> EDD</span><b className="sm">{d.plan?.edd ? fmtD(d.plan.edd) : '—'}</b><small>{DISCHARGE[e.discharge_state]}</small></div>
        <div className="mp-indc"><span><ShieldCheck size={15} /> Case</span><CaseBadge s={c?.status} /><small>{c ? <>Risiko <RiskBadge l={c.risk_level} /></> : 'Skrining belum dijalankan'}</small><small>{c?.mpp_name ? `PIC ${c.mpp_name}` : 'PIC belum ditetapkan'}</small></div>
      </section>

      <div className="mp-actions">
        {caseW && <button className="btn primary" onClick={() => setModal({ t: 'screen' })}><ShieldCheck size={16} /> {d.screenings.length ? 'Skrining ulang' : 'Jalankan skrining'}</button>}
        {caseW && nexts.map(s => <button key={s} className={`btn mp-tr t-${s}`} onClick={() => setModal({ t: 'transition', to: s })}>{s === 'ACTIVE' ? (c.status === 'PENDING_REVIEW' ? 'Validasi → Case aktif' : 'Aktifkan kembali') : `→ ${CASE[s][0]}`}</button>)}
        {caseW && c && <button className="btn" onClick={() => setModal({ t: 'assign' })}><UserCog size={16} /> PIC MPP</button>}
        {censusW && <button className="btn" onClick={() => setModal({ t: 'note', type: 'ASSESSMENT' })}><NotebookPen size={16} /> Asesmen</button>}
        {censusW && <button className="btn" onClick={() => setModal({ t: 'barrier' })}><Ban size={16} /> Hambatan</button>}
        {censusW && <button className="btn" onClick={() => setModal({ t: 'task' })}><ListTodo size={16} /> Tugas</button>}
        <button className="btn mp-icon" onClick={() => load()} aria-label="Muat ulang"><RefreshCw size={16} /></button>
      </div>

      <nav className="mp-tabs" role="tablist" aria-label="Bagian case">
        {TABS.filter(([k]) => k !== 'cost' || costR).map(([k, label, I]) => {
          const n = k === 'coord' ? openB.length + openT.length : k === 'claim' ? (d.claim.summary.total - d.claim.summary.ok) : 0;
          return <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => pick(k)}><I size={15} aria-hidden="true" />{label}{n > 0 && <b>{n}</b>}</button>;
        })}
      </nav>

      <div className="mp-panel" key={tab}>
        {tab === 'overview' && <Overview d={d} openB={openB} openT={openT} setModal={setModal} censusW={censusW} />}
        {tab === 'clinical' && <Clinical d={d} ehr={ehr} id={id} />}
        {tab === 'los' && <LosTab d={d} censusW={censusW} setModal={setModal} />}
        {tab === 'pathway' && <PathwayTab d={d} ehr={ehr} id={id} censusW={censusW} setModal={setModal} />}
        {tab === 'coord' && <Coord d={d} censusW={censusW} setModal={setModal} act={act} reload={() => load(true)} />}
        {tab === 'discharge' && <DischargeTab d={d} censusW={censusW} act={act} opt={opt} setModal={setModal} />}
        {tab === 'util' && <UtilTab d={d} censusW={censusW} setModal={setModal} />}
        {tab === 'cost' && costR && <CostPanel id={id} embedded />}
        {tab === 'claim' && <ClaimTab d={d} claimW={claimW} act={act} setModal={setModal} />}
        {tab === 'audit' && <AuditTab d={d} />}
      </div>

      {modal?.t === 'screen' && <ScreenModal d={d} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'transition' && <TransitionModal c={c} to={modal.to} episodeActive={e.active} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'assign' && <AssignModal c={c} opt={opt} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'note' && <NoteModal type={modal.type} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'barrier' && <BarrierModal opt={opt} preset={modal.preset} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'task' && <TaskModal opt={opt} preset={modal.preset} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'barrier_upd' && <BarrierUpdate b={modal.b} opt={opt} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'claim_check' && <ClaimCheckModal item={modal.item} onClose={() => setModal(null)} act={act} />}
      {modal?.t === 'claim_status' && <ClaimStatusModal cur={d.claim.status} summary={d.claim.summary} onClose={() => setModal(null)} act={act} />}
    </div>
  );
}

/* ---------- Tab: Ringkasan ---------- */
function Overview({ d, openB, openT, setModal, censusW }) {
  const sc = d.screenings[0];
  return (
    <div className="mp-cols">
      <section className="card mp-card">
        <header className="mp-card-h"><h3><ShieldCheck size={17} /> Hasil skrining</h3>{sc && <small className="muted">{fmtDT(sc.screened_at)} · {sc.by_name || 'Sistem'} · rule v{sc.rule_version}</small>}</header>
        {sc ? (<>
          <div className="mp-duo"><Ring pct={Math.min(100, sc.score * 10)} size={78} stroke={8} tone={sc.risk_level === 'TINGGI' ? 'rose' : sc.risk_level === 'SEDANG' ? 'amber' : 'teal'}><b>{sc.score}</b><small>skor</small></Ring>
            <div><RiskBadge l={sc.risk_level} /><p className="mp-note">{sc.recommendation === 'REVIEW_CASE' ? 'Rekomendasi: review untuk case management aktif.' : 'Rekomendasi: monitoring rutin.'}{sc.decision === 'OVERRIDDEN' && <><br /><b>Override MPP:</b> {sc.override_reason}</>}</p></div></div>
          <ul className="mp-factors">{(sc.factors || []).filter(f => f.hit).map(f => <li key={f.code}><CheckCircle2 size={14} /> {f.label}{f.why && <small> · {f.why}</small>}<b>+{f.weight}</b></li>)}</ul>
        </>) : <Empty icon={ShieldCheck} title="Belum diskrining">Skrining otomatis berjalan berkala; MPP dapat menjalankan skrining dan menambah faktor manual.</Empty>}
      </section>
      <section className="card mp-card">
        <header className="mp-card-h"><h3><Ban size={17} /> Hambatan & tugas terbuka</h3>{censusW && <button className="btn sm" onClick={() => setModal({ t: 'barrier' })}><Plus size={14} /> Hambatan</button>}</header>
        {openB.length || openT.length ? (
          <ul className="mp-open">
            {openB.map(b => <li key={b.barrier_id} className={`sev-${b.severity}`}><Ban size={14} /><span><b>{b.category_label}</b><small>{b.description}</small></span><small className={b.due_at && new Date(b.due_at) < new Date() ? 't-bad' : ''}>{b.pic_name || b.unit_name || '—'} · {dueTxt(b.due_at)}</small></li>)}
            {openT.map(t => <li key={t.task_id} className={`sev-${t.priority}`}><ListTodo size={14} /><span><b>{t.title}</b><small>{TASK[t.status]}</small></span><small className={t.due_at && new Date(t.due_at) < new Date() ? 't-bad' : ''}>{t.assignee_name || t.unit_name || '—'} · {dueTxt(t.due_at)}</small></li>)}
          </ul>
        ) : <Empty icon={CheckCircle2} title="Tidak ada hambatan terbuka" />}
      </section>
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><Activity size={17} /> Timeline</h3></header>
        {d.timeline.length ? <ol className="mp-tl">{d.timeline.map((t, i) => (
          <li key={i} className={`k-${t.kind}${t.severity ? ` sev-${t.severity}` : ''}`} style={{ '--i': Math.min(i, 12) }}><i aria-hidden="true" /><div><b>{t.kind === 'note' ? NOTE_T[t.type] || t.type : t.title}</b>{t.text && <p>{t.text}</p>}<small>{fmtDT(t.at)}{t.by ? ` · ${t.by}` : ''}</small></div></li>
        ))}</ol> : <p className="muted">Belum ada aktivitas.</p>}
      </section>
    </div>
  );
}

/* ---------- Tab: Klinis (read-only dari EHR) ---------- */
function Clinical({ d, ehr, id }) {
  const k = d.clinical;
  return (
    <div className="mp-cols">
      <div className="mp-srcnote mp-span2"><Info size={15} /> Ringkasan klinis dibaca dari EHR (sumber resmi). Perubahan data klinis dilakukan di EHR oleh profesi berwenang.{ehr && <Link href={`/rme/ehr/${id}`}> Buka EHR <ExternalLink size={12} /></Link>}</div>
      <section className="card mp-card"><header className="mp-card-h"><h3><Stethoscope size={17} /> Diagnosis</h3></header>
        {k.diagnoses.length ? <ul className="mp-dx">{k.diagnoses.map((x, i) => <li key={i}><code>{x.code}</code><span>{x.display}</span><span className={`mp-pill ${x.rank === 'primary' ? 'mp-c-act' : 'mp-c-none'}`}>{x.rank === 'primary' ? 'Utama' : 'Sekunder'}</span><small>{x.kind === 'final' ? 'Final' : 'Kerja'}</small></li>)}</ul> : <p className="muted">Belum ada diagnosis.</p>}
      </section>
      <section className="card mp-card"><header className="mp-card-h"><h3><Activity size={17} /> Tanda vital & EWS terakhir</h3></header>
        {k.vitals.length ? <div className="tbl-wrap"><table className="mp-tbl"><thead><tr><th>Waktu</th><th>TD</th><th>N</th><th>RR</th><th>S</th><th>SpO₂</th><th>EWS</th></tr></thead>
          <tbody>{k.vitals.map((v, i) => <tr key={i}><td>{fmtDT(v.measured_at)}</td><td>{v.sbp ? `${v.sbp}/${v.dbp}` : '–'}</td><td>{v.hr ?? '–'}</td><td>{v.rr ?? '–'}</td><td>{v.temp ?? '–'}</td><td>{v.spo2 ?? '–'}</td><td>{v.ews_score != null ? <span className={`mp-ews l-${v.ews_level}`}>{v.ews_score}</span> : '–'}</td></tr>)}</tbody></table></div> : <p className="muted">Belum ada data TTV.</p>}
      </section>
      <section className="card mp-card"><header className="mp-card-h"><h3><Users size={17} /> Tim perawatan</h3></header>
        {k.team.length ? <ul className="mp-team">{k.team.map((t, i) => <li key={i}><b>{t.nama}</b><small>{t.assignment_role === 'PRIMARY_DPJP' ? 'DPJP utama' : t.assignment_role === 'CONSULTANT' ? 'Konsultan / rawat bersama' : t.assignment_role === 'ATTENDING' ? 'Dokter jaga' : 'PPA'}{t.care_role ? ` · ${t.care_role}` : ''}</small></li>)}</ul> : <p className="muted">Belum ada penugasan di Worklist.</p>}
        {!!k.allergies.length && <><h4 className="mp-h4">Alergi</h4><div className="row">{k.allergies.map((a, i) => <span key={i} className="mp-tag t-bad">{a.substance}{a.severity ? ` (${a.severity})` : ''}</span>)}</div></>}
      </section>
      <section className="card mp-card"><header className="mp-card-h"><h3><NotebookPen size={17} /> Catatan klinis terakhir</h3></header>
        {k.notes.length ? <ul className="mp-cnotes">{k.notes.map((n, i) => <li key={i}><small>{n.note_type} · {n.profession} · {n.author} · {fmtDT(n.created_at)}</small>{n.a && <p><b>A:</b> {n.a}</p>}{n.p && <p><b>P:</b> {n.p}</p>}</li>)}</ul> : <p className="muted">Belum ada catatan bertanda tangan.</p>}
      </section>
      <section className="card mp-card mp-span2"><header className="mp-card-h"><h3><BedDouble size={17} /> Riwayat penempatan (Bed Management)</h3></header>
        <ol className="mp-moves">{k.transfers.map((t, i) => <li key={i}><b>{t.ward}</b> · {t.bed}<small>{fmtDT(t.started_at)} → {t.ended_at ? `${fmtDT(t.ended_at)}${t.end_reason ? ` (${t.end_reason})` : ''}` : 'sekarang'}</small></li>)}</ol>
      </section>
    </div>
  );
}

/* ---------- Tab: LOS ---------- */
function LosTab({ d, censusW, setModal }) {
  const h = d.los.history;
  const max = Math.max(d.los.expected, ...h.map(x => x.actual_los), 1);
  const reasons = d.notes.filter(n => n.note_type === 'LOS_REASON');
  return (
    <div className="mp-cols">
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><Clock size={17} /> Actual vs Expected LOS</h3>{censusW && <button className="btn sm" onClick={() => setModal({ t: 'note', type: 'LOS_REASON' })}><Plus size={14} /> Alasan perpanjangan</button>}</header>
        <div className="mp-losbig"><LosBar actual={d.los.actual} expected={d.los.expected} state={d.los.state} /><div className="mp-losnums"><span>Hari ke-<b>{d.los.actual}</b></span><span>Target <b>{d.los.expected}</b> hari</span><span>Variance <b>{d.los.variance > 0 ? '+' : ''}{d.los.variance}</b></span></div></div>
        <dl className="mp-dl"><dt>Sumber target</dt><dd>{d.los.source}</dd><dt>Referensi/versi</dt><dd><code>{d.los.ref}</code></dd><dt>Status pengesahan</dt><dd>{d.los.verified ? 'Disahkan' : 'Belum disahkan pemilik proses'}</dd></dl>
        <p className="mp-note">LOS di atas target tidak otomatis berarti pelayanan tidak sesuai atau klaim ditolak (BR-007). Expected LOS adalah target evaluasi.</p>
        {h.length > 1 && <div className="mp-spark" role="img" aria-label="Riwayat LOS harian">{h.map((x, i) => <span key={i} className={x.variance > 0 ? 'over' : ''} style={{ '--h': `${(x.actual_los / max) * 100}%`, '--i': i }} title={`${x.snap_date}: ${x.actual_los}/${x.expected_los}`} />)}<em style={{ bottom: `${(d.los.expected / max) * 100}%` }} /></div>}
      </section>
      <section className="card mp-card mp-span2"><header className="mp-card-h"><h3><NotebookPen size={17} /> Alasan perpanjangan rawat (histori)</h3></header>
        {reasons.length ? <ul className="mp-notes">{reasons.map(n => <li key={n.note_id}><b>{n.category || 'Alasan'}</b><p>{n.body}</p><small>{n.author_name} · {fmtDT(n.created_at)}</small></li>)}</ul> : <p className="muted">Belum ada alasan perpanjangan tercatat.</p>}
      </section>
    </div>
  );
}

/* ---------- Tab: Pathway (baca CP Engine) ---------- */
function PathwayTab({ d, ehr, id, censusW, setModal }) {
  const p = d.pathway;
  if (!p) return <Empty icon={Route} title="Pasien tidak memakai Clinical Pathway">Pathway dipasang DPJP dari EHR (CP Engine). MPP hanya membaca progres & variance — tidak membuat master pathway baru.{ehr && <><br /><Link href={`/rme/ehr/${id}`}>Buka EHR</Link></>}</Empty>;
  const days = [...new Set(p.activities.map(a => a.day_no))];
  return (
    <div className="mp-cols">
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><Route size={17} /> {p.code} · {p.name} <small className="muted">v{p.version}</small></h3>{censusW && <button className="btn sm" onClick={() => setModal({ t: 'note', type: 'PATHWAY_REVIEW' })}><Plus size={14} /> Review</button>}</header>
        <div className="mp-duo"><Ring pct={p.progress || 0} size={80} stroke={8} tone="teal" /><ul className="mp-mini"><li><span>Aktivitas terisi</span><b>{p.done}/{p.total}</b></li><li><span>Variance</span><b className={p.variance ? 't-warn' : ''}>{p.variance}</b></li><li><span>Target LOS CP</span><b>{p.target_los} hari</b></li></ul></div>
        <div className="mp-cpdays">{days.map(dn => (
          <div key={dn} className="mp-cpday"><h4>Hari {dn}{dn === d.los.actual && <span className="mp-tag">Hari ini</span>}</h4>
            <ul>{p.activities.filter(a => a.day_no === dn).map(a => (
              <li key={a.id} className={a.variance ? 'var' : a.done ? 'done' : ''}>{a.variance ? <AlertTriangle size={14} /> : a.done ? <CheckCircle2 size={14} /> : <Circle size={14} />}
                <span>{a.activity}<small>{a.profession}{a.category ? ` · ${a.category}` : ''}{a.variance && a.variance_reason ? ` · Variance: ${a.variance_reason}` : ''}</small></span></li>
            ))}</ul></div>
        ))}</div>
        <p className="mp-note">Pengisian aktivitas & alasan variance dilakukan profesi berwenang di EHR. Review MPP diarahkan ke profesi terkait melalui tugas koordinasi.</p>
      </section>
    </div>
  );
}

/* ---------- Tab: Koordinasi (hambatan, tugas, catatan) ---------- */
function Coord({ d, censusW, setModal, act, reload }) {
  const toast = useToast();
  const upd = async (t, patch) => {
    try { await api(`/api/mpp/tasks/${t.task_id}`, 'PATCH', patch); toast('Tersimpan', 'Tugas diperbarui.', 'ok'); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  return (
    <div className="mp-cols">
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><Ban size={17} /> Hambatan pelayanan</h3>{censusW && <button className="btn sm primary" onClick={() => setModal({ t: 'barrier' })}><Plus size={14} /> Hambatan</button>}</header>
        {d.barriers.length ? <ul className="mp-blist">{d.barriers.map(b => (
          <li key={b.barrier_id} className={`sev-${b.severity} st-${b.status}`}>
            <span className={`mp-sev s-${b.severity}`}>{b.severity}</span>
            <span className="mp-bm"><b>{b.category_label}{b.is_discharge && <span className="mp-tag">Pulang</span>}</b><p>{b.description}</p>
              <small>PIC {b.pic_name || b.unit_name || '—'} · {dueTxt(b.due_at)} · dicatat {b.created_by_name} {ago(b.created_at)}</small>{b.resolution && <small className="t-ok">Penyelesaian: {b.resolution}</small>}</span>
            <span className="mp-bs"><span className={`mp-pill st-${b.status}`}>{b.status === 'OPEN' ? 'Terbuka' : b.status === 'IN_PROGRESS' ? 'Ditangani' : b.status === 'RESOLVED' ? 'Selesai' : 'Batal'}</span>
              {censusW && ['OPEN', 'IN_PROGRESS'].includes(b.status) && <button className="btn sm" onClick={() => setModal({ t: 'barrier_upd', b })}>Perbarui</button>}</span>
          </li>))}</ul> : <p className="muted">Belum ada hambatan.</p>}
      </section>
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><ListTodo size={17} /> Tugas koordinasi</h3>{censusW && <button className="btn sm primary" onClick={() => setModal({ t: 'task' })}><Plus size={14} /> Tugas</button>}</header>
        {d.tasks.length ? <ul className="mp-tlist">{d.tasks.map(t => {
          const late = ['OPEN', 'IN_PROGRESS'].includes(t.status) && t.due_at && new Date(t.due_at) < new Date();
          return (
            <li key={t.task_id} className={`sev-${t.priority} st-${t.status}${late ? ' late' : ''}`}>
              <span className={`mp-sev s-${t.priority}`}>{t.priority}</span>
              <span className="mp-bm"><b>{t.title}</b>{t.detail && <p>{t.detail}</p>}<small>PIC {t.assignee_name || t.unit_name || '—'} · <span className={late ? 't-bad' : ''}>{dueTxt(t.due_at)}</span>{t.escalation_level ? ` · eskalasi ${t.escalation_level}×` : ''}</small>{t.result && <small className="t-ok">Hasil: {t.result}</small>}</span>
              <span className="mp-bs"><span className={`mp-pill st-${t.status}`}>{TASK[t.status]}</span>
                {t.status === 'OPEN' && <button className="btn sm" onClick={() => upd(t, { status: 'IN_PROGRESS' })}>Kerjakan</button>}</span>
            </li>);
        })}</ul> : <p className="muted">Belum ada tugas.</p>}
        <p className="mp-note">Perbarui hasil & penyelesaian tugas di menu <Link href="/mpp/tugas">Alert & Tugas</Link>.</p>
      </section>
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><NotebookPen size={17} /> Asesmen & catatan MPP</h3>{censusW && <div className="row"><button className="btn sm" onClick={() => setModal({ t: 'note', type: 'ASSESSMENT' })}><Plus size={14} /> Asesmen</button><button className="btn sm" onClick={() => setModal({ t: 'note', type: 'COORDINATION' })}><Plus size={14} /> Catatan</button></div>}</header>
        {d.notes.length ? <ul className="mp-notes">{d.notes.map(n => (
          <li key={n.note_id} className={`nt-${n.note_type}`}><span className="mp-pill">{NOTE_T[n.note_type]}</span>{n.category && <b> {n.category}</b>}
            {n.problem && <p><b>Masalah:</b> {n.problem}</p>}{n.goal && <p><b>Tujuan:</b> {n.goal}</p>}{n.plan && <p><b>Rencana:</b> {n.plan}</p>}{n.body && <p>{n.body}</p>}
            <small>{n.author_name} · {fmtDT(n.created_at)}</small></li>))}</ul> : <p className="muted">Belum ada catatan.</p>}
      </section>
    </div>
  );
}

/* ---------- Tab: Pulang ---------- */
function DischargeTab({ d, censusW, act, opt, setModal }) {
  const p = d.plan;
  const e = d.episode;
  const [f, setF] = useState(() => ({ edd: p?.edd ? String(p.edd).slice(0, 10) : '', needs: p?.needs || {}, admin_ready: !!p?.admin_ready, ready_for_dpjp: !!p?.ready_for_dpjp, note: p?.note || '', edd_reason: '' }));
  const [busy, setBusy] = useState(false);
  const eddChanged = p?.edd && String(p.edd).slice(0, 10) !== f.edd;
  const setNeed = (k, patch) => setF(x => ({ ...x, needs: { ...x.needs, [k]: { ...(x.needs[k] || {}), ...patch } } }));
  const steps = ['NOT_STARTED', 'PLANNING', 'BARRIER_IDENTIFIED', 'READY_FOR_DPJP_REVIEW', 'MEDICALLY_APPROVED', 'DISCHARGED'];
  const cur = steps.indexOf(e.discharge_state);
  const dB = d.barriers.filter(b => b.is_discharge && ['OPEN', 'IN_PROGRESS'].includes(b.status));
  const save = async () => { setBusy(true); const ok = await act({ action: 'plan_save', ...f }, 'Rencana pulang disimpan.'); if (ok) setF(x => ({ ...x, edd_reason: '' })); setBusy(false); };
  return (
    <div className="mp-cols">
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><LogOut size={17} /> Status pemulangan</h3>
          <Link className="btn sm" href={`/rme/ehr/${e.encounter_id}#status`}>Discharge planning & resume di EHR</Link></header>
        <ol className="mp-steps">{steps.map((s, i) => s === 'BARRIER_IDENTIFIED' && e.discharge_state !== s && !dB.length ? null : (
          <li key={s} className={i < cur ? 'done' : i === cur ? 'cur' : ''}><i aria-hidden="true">{i < cur ? <CheckCircle2 size={14} /> : i + 1}</i><span>{DISCHARGE[s]}</span></li>))}</ol>
        <div className="mp-split">
          <div className={`mp-srcbox ${e.dpjp_disposition ? 'ok' : ''}`}><b><Stethoscope size={15} /> Keputusan medis DPJP</b>
            {e.dpjp_disposition ? <p>Disetujui: <b>{e.dpjp_disposition}</b> · {fmtDT(e.dpjp_decided_at)}</p> : <p className="muted">Belum ada keputusan pulang di EHR. Status tidak ditampilkan sebagai “disetujui” sebelum DPJP mendokumentasikannya (BR-010).</p>}</div>
          <div className={`mp-srcbox ${f.admin_ready ? 'ok' : ''}`}><b><ClipboardList size={15} /> Kesiapan administratif</b><p className="muted">Dikelola MPP/Admisi, terpisah dari keputusan medis (FR-008-06).</p></div>
        </div>
      </section>
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><CalendarClock size={17} /> Rencana pulang</h3>{p?.updated_by_name && <small className="muted">Diperbarui {p.updated_by_name} · {fmtDT(p.updated_at)}</small>}</header>
        <fieldset disabled={!censusW || !e.active} className="mp-form">
          <div className="mp-frow">
            <label>Estimasi tanggal pulang (EDD)<input type="date" className="field" value={f.edd} onChange={x => setF({ ...f, edd: x.target.value })} /></label>
            {eddChanged && <label>Alasan perubahan EDD<input className="field" value={f.edd_reason} onChange={x => setF({ ...f, edd_reason: x.target.value })} placeholder="mis. menunggu hasil kultur" /></label>}
          </div>
          <div className="mp-needs">{(opt?.needs || []).map(([k, label]) => {
            const n = f.needs[k] || {};
            return (
              <div key={k} className={`mp-need${n.need ? ' on' : ''}${n.done ? ' done' : ''}`}>
                <label className="mp-check"><input type="checkbox" checked={!!n.need} onChange={x => setNeed(k, { need: x.target.checked })} /> {label}</label>
                {n.need && <><input className="field" placeholder="Keterangan / PIC" value={n.note || ''} onChange={x => setNeed(k, { note: x.target.value })} />
                  <label className="mp-check sm"><input type="checkbox" checked={!!n.done} onChange={x => setNeed(k, { done: x.target.checked })} /> Siap</label></>}
              </div>);
          })}</div>
          <label>Catatan rencana pulang<textarea className="field" rows={3} value={f.note} onChange={x => setF({ ...f, note: x.target.value })} /></label>
          <div className="mp-frow">
            <label className="mp-check"><input type="checkbox" checked={f.admin_ready} onChange={x => setF({ ...f, admin_ready: x.target.checked })} /> Administrasi siap (penjamin, berkas, transport)</label>
            <label className="mp-check"><input type="checkbox" checked={f.ready_for_dpjp} onChange={x => setF({ ...f, ready_for_dpjp: x.target.checked })} /> Siap untuk review DPJP</label>
          </div>
          {censusW && e.active && <div className="row end"><button type="button" className="btn" onClick={() => setModal({ t: 'barrier', preset: { discharge: true } })}><Ban size={15} /> Hambatan pulang</button><button type="button" className="btn primary" onClick={save} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan rencana pulang'}</button></div>}
        </fieldset>
        {!!p?.edd_history?.length && <><h4 className="mp-h4">Riwayat EDD</h4><ul className="mp-hist-l">{p.edd_history.slice().reverse().map((h, i) => <li key={i}><b>{h.edd ? fmtD(h.edd) : '—'}</b><small>{fmtDT(h.at)}{h.reason ? ` · ${h.reason}` : ''}</small></li>)}</ul></>}
      </section>
    </div>
  );
}

/* ---------- Tab: Utilisasi ---------- */
function UtilTab({ d, censusW, setModal }) {
  const u = d.utilization;
  const CAT = { LAB_PK: 'Lab PK', LAB_PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', RAD: 'Radiologi', ECHO: 'Echo', EKG: 'EKG', ENDO: 'Endoskopi', HD: 'Hemodialisis', LAIN: 'Lain' };
  const max = Math.max(1, ...u.by_category.map(c => c.n));
  const reviews = d.notes.filter(n => n.note_type === 'UTILIZATION');
  return (
    <div className="mp-cols">
      <div className="mp-srcnote mp-span2"><Info size={15} /> Review utilisasi bersifat evaluasi & koordinasi — <b>tidak memblokir</b> pelayanan klinis yang dibutuhkan (FR-009-04).</div>
      <section className="card mp-card"><header className="mp-card-h"><h3><FlaskConical size={17} /> Pemeriksaan penunjang</h3><small className="muted">{u.orders} item</small></header>
        {u.by_category.length ? <ul className="mp-bars">{u.by_category.map((c, i) => <li key={c.category} style={{ '--i': i }}><span>{CAT[c.category] || c.category}</span><span className="mp-bar"><span style={{ '--w': `${(c.n / max) * 100}%` }} /></span><b>{c.n}</b></li>)}</ul> : <p className="muted">Belum ada order penunjang.</p>}
        {!!u.repeated.length && <><h4 className="mp-h4">Pemeriksaan berulang (≥ 3×)</h4><ul className="mp-rep">{u.repeated.map(r => <li key={r.code}><Repeat size={13} /> {r.name} <b>{r.n}×</b></li>)}</ul></>}
      </section>
      <section className="card mp-card"><header className="mp-card-h"><h3><Pill size={17} /> Farmasi & konsultasi</h3></header>
        <ul className="mp-mini"><li><span>Resep</span><b>{u.prescriptions.length}</b></li><li><span>Item obat</span><b>{u.prescriptions.reduce((a, r) => a + r.items, 0)}</b></li><li><span>Resep pulang</span><b>{u.prescriptions.filter(r => r.kind === 'pulang').length}</b></li><li><span>Konsultan / rawat bersama</span><b>{u.consultations}</b></li></ul>
      </section>
      <section className="card mp-card mp-span2"><header className="mp-card-h"><h3><NotebookPen size={17} /> Review utilisasi</h3>{censusW && <button className="btn sm" onClick={() => setModal({ t: 'note', type: 'UTILIZATION' })}><Plus size={14} /> Review</button>}</header>
        {reviews.length ? <ul className="mp-notes">{reviews.map(n => <li key={n.note_id}><p>{n.body}</p><small>{n.author_name} · {fmtDT(n.created_at)}</small></li>)}</ul> : <p className="muted">Belum ada review utilisasi.</p>}
      </section>
    </div>
  );
}

/* ---------- Tab: Klaim ---------- */
function ClaimTab({ d, claimW, act, setModal }) {
  const s = d.claim.summary;
  const ICON = { OK: CheckCircle2, MISSING: XCircle, NA: MinusCircle };
  return (
    <div className="mp-cols">
      <section className="card mp-card mp-span2">
        <header className="mp-card-h"><h3><ClipboardCheck size={17} /> Claim readiness</h3>{claimW && d.case && <button className="btn sm primary" onClick={() => setModal({ t: 'claim_status' })}>Status: {CLAIM[d.claim.status]}</button>}</header>
        <div className="mp-duo"><Ring pct={s.pct} size={86} stroke={9} tone={s.pct >= 100 ? 'teal' : s.pct >= 60 ? 'amber' : 'rose'} />
          <div><b>{s.ok}/{s.total}</b> item wajib terpenuhi<p className="mp-note">Status klaim: <b>{CLAIM[d.claim.status]}</b>. Kesiapan dokumen bukan jaminan klaim diterima/dibayar (BR-011); coding & grouping tetap di Casemix (BR-012).</p></div></div>
        <ul className="mp-claim">{d.claim.items.map((it, i) => { const I = ICON[it.status] || Circle; return (
          <li key={it.code} className={`c-${it.status}`} style={{ '--i': i }}>
            <I size={17} aria-hidden="true" />
            <span className="mp-bm"><b>{it.label}{!it.required && <small className="muted"> (opsional)</small>}</b><small>{it.detail}{it.manual ? ` · dikonfirmasi ${it.checked_by || ''} ${it.checked_at ? fmtDT(it.checked_at) : ''}` : it.auto ? ' · otomatis dari sumber' : ''}</small></span>
            <span className="mp-owner">{it.owner}</span>
            {claimW && <span className="row" style={{ flexWrap: 'nowrap' }}>
              {it.status !== 'OK' && d.case && <button className="btn sm" title="Buat tugas koreksi ke pemilik dokumen" onClick={() => setModal({ t: 'task', preset: { title: `Lengkapi: ${it.label}`, category: 'KLAIM', source: 'CLAIM', detail: it.detail } })}><ListTodo size={13} /></button>}
              <button className="btn sm" onClick={() => setModal({ t: 'claim_check', item: it })}>{it.manual ? 'Ubah' : 'Konfirmasi'}</button></span>}
          </li>); })}</ul>
      </section>
    </div>
  );
}

/* ---------- Tab: Audit ---------- */
function AuditTab({ d }) {
  return (
    <section className="card mp-card">
      <header className="mp-card-h"><h3><ScrollText size={17} /> Audit trail</h3><small className="muted">Aktor, waktu, entitas, perubahan (BR-014)</small></header>
      {d.audit.length ? <ol className="mp-audit">{d.audit.map(a => (
        <li key={a.id}><b>{AUDIT[a.action] || a.action}</b><small>{a.actor_name || 'Sistem'} · {fmtDT(a.occurred_at)} · {a.entity}</small>
          {(a.before || a.after) && <code>{a.before ? JSON.stringify(a.before) : '∅'} → {a.after ? JSON.stringify(a.after) : '∅'}</code>}</li>))}</ol> : <p className="muted">Belum ada jejak audit.</p>}
      {!!d.case_history.length && <><h4 className="mp-h4">Riwayat case sebelumnya</h4><ul className="mp-hist-l">{d.case_history.map(c => <li key={c.case_id}><CaseBadge s={c.status} /><small>{fmtDT(c.opened_at)} → {fmtDT(c.closed_at)} {c.status_reason ? `· ${c.status_reason}` : ''}</small></li>)}</ul></>}
    </section>
  );
}

/* ---------- Modal ---------- */
function ScreenModal({ d, onClose, act }) {
  const [manual, setManual] = useState(d.last_manual || []);
  const [ov, setOv] = useState(''); const [reason, setReason] = useState(''); const [busy, setBusy] = useState(false);
  const auto = d.factors_preview.filter(f => f.kind === 'AUTO'), man = d.factors_preview.filter(f => f.kind === 'MANUAL');
  const score = auto.filter(f => f.hit).reduce((a, f) => a + f.weight, 0) + man.filter(f => manual.includes(f.code)).reduce((a, f) => a + f.weight, 0);
  const submit = async () => { setBusy(true); await act({ action: 'screen', manual, override_level: ov || null, override_reason: reason }, 'Skrining tersimpan.'); setBusy(false); };
  return (
    <Modal title="Skrining MPP" onClose={onClose} wide footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={submit} disabled={busy}>Simpan skrining</button></>}>
      <p className="mp-note">Hasil skrining adalah <b>rekomendasi</b>; aktivasi case divalidasi MPP (BR-004). Skor sementara: <b>{score}</b></p>
      <div className="mp-scr">
        <div><h4 className="mp-h4">Faktor otomatis (dari data sumber)</h4><ul className="mp-factors">{auto.map(f => <li key={f.code} className={f.hit ? 'hit' : ''}>{f.hit ? <CheckCircle2 size={14} /> : <Circle size={14} />} {f.label}{f.why && <small> · {f.why}</small>}<b>{f.hit ? `+${f.weight}` : 0}</b></li>)}</ul></div>
        <div><h4 className="mp-h4">Faktor penilaian MPP</h4><ul className="mp-factors">{man.map(f => <li key={f.code} className={manual.includes(f.code) ? 'hit' : ''}><label className="mp-check"><input type="checkbox" checked={manual.includes(f.code)} onChange={e => setManual(m => e.target.checked ? [...m, f.code] : m.filter(x => x !== f.code))} /> {f.label}</label><b>+{f.weight}</b></li>)}</ul></div>
      </div>
      <div className="mp-frow"><label>Override tingkat risiko (opsional)<select className="field" value={ov} onChange={e => setOv(e.target.value)}><option value="">Ikuti hasil skor</option>{['RENDAH', 'SEDANG', 'TINGGI'].map(l => <option key={l}>{l}</option>)}</select></label>
        {ov && <label>Alasan override (wajib)<input className="field" value={reason} onChange={e => setReason(e.target.value)} /></label>}</div>
    </Modal>
  );
}
function TransitionModal({ c, to, episodeActive, onClose, act }) {
  const [reason, setReason] = useState(''); const [outcome, setOutcome] = useState(''); const [busy, setBusy] = useState(false);
  const need = ['REJECTED', 'ON_HOLD', 'CLOSED'].includes(to) || (c.status === 'PENDING_REVIEW' && to === 'MONITORING');
  return (
    <Modal title={`Ubah status case → ${CASE[to][0]}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || (to === 'CLOSED' && episodeActive)} onClick={async () => { setBusy(true); await act({ action: 'transition', to, reason, outcome }, `Status case: ${CASE[to][0]}.`); setBusy(false); }}>Simpan</button></>}>
      <p><CaseBadge s={c.status} /> → <CaseBadge s={to} /></p>
      {to === 'CLOSED' && episodeActive && <p className="mp-warnbox">Case hanya dapat ditutup setelah pasien pulang (BR-013).</p>}
      {to === 'CLOSED' && <label>Hasil penutupan<select className="field" value={outcome} onChange={e => setOutcome(e.target.value)}><option value="">Pilih…</option>{OUTCOMES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
      <label>{need ? 'Alasan (wajib)' : 'Catatan (opsional)'}<textarea className="field" rows={3} value={reason} onChange={e => setReason(e.target.value)} /></label>
    </Modal>
  );
}
function AssignModal({ c, opt, onClose, act }) {
  const [uid, setUid] = useState(c.assigned_mpp_id || '');
  return (
    <Modal title="Tetapkan MPP / PIC case" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => act({ action: 'assign', user_id: uid || null }, 'PIC MPP diperbarui.')}>Simpan</button></>}>
      <UserSelect opt={opt} value={uid} onChange={setUid} label="MPP / Case Manager" />
    </Modal>
  );
}
function NoteModal({ type, onClose, act }) {
  const [f, setF] = useState({ note_type: type, category: type === 'LOS_REASON' ? LOS_REASONS[0] : '', problem: '', goal: '', plan: '', body: '' });
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={NOTE_T[f.note_type]} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await act({ action: 'note', ...f }, 'Catatan tersimpan.'); setBusy(false); }}>Simpan</button></>}>
      <label>Jenis<select className="field" value={f.note_type} onChange={e => setF({ ...f, note_type: e.target.value })}>{Object.entries(NOTE_T).filter(([k]) => k !== 'CLOSING').map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {f.note_type === 'LOS_REASON' && <label>Kategori alasan<select className="field" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{LOS_REASONS.map(r => <option key={r}>{r}</option>)}</select></label>}
      {f.note_type === 'ASSESSMENT' ? (<>
        <label>Masalah koordinasi<textarea className="field" rows={2} value={f.problem} onChange={e => setF({ ...f, problem: e.target.value })} /></label>
        <label>Tujuan<textarea className="field" rows={2} value={f.goal} onChange={e => setF({ ...f, goal: e.target.value })} /></label>
        <label>Rencana tindak lanjut<textarea className="field" rows={2} value={f.plan} onChange={e => setF({ ...f, plan: e.target.value })} /></label>
        <label>Catatan tambahan<textarea className="field" rows={2} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} /></label>
      </>) : <label>Isi catatan<textarea className="field" rows={5} value={f.body} onChange={e => setF({ ...f, body: e.target.value })} /></label>}
    </Modal>
  );
}
function BarrierModal({ opt, preset, onClose, act }) {
  const cats = (opt?.barriers || []).filter(b => !preset?.discharge || b.is_discharge);
  const [f, setF] = useState({ category: cats[0]?.code || '', description: '', severity: 'SEDANG', pic_user_id: '', pic_unit_id: '', due_at: toLocalInput(Date.now() + 24 * 3600000), with_task: true });
  const [busy, setBusy] = useState(false);
  const hint = cats.find(c => c.code === f.category)?.owner_hint;
  return (
    <Modal title={preset?.discharge ? 'Hambatan pemulangan' : 'Catat hambatan'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await act({ action: 'barrier_add', ...f, due_at: f.due_at ? new Date(f.due_at).toISOString() : null }, 'Hambatan dicatat.'); setBusy(false); }}>Simpan</button></>}>
      <div className="mp-frow"><label>Kategori<select className="field" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{cats.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}</select>{hint && <small className="muted">Pemilik umum: {hint}</small>}</label>
        <label>Tingkat<select className="field" value={f.severity} onChange={e => setF({ ...f, severity: e.target.value })}>{LEVELS.map(l => <option key={l}>{l}</option>)}</select></label></div>
      <label>Uraian hambatan<textarea className="field" rows={3} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
      <div className="mp-frow"><UserSelect opt={opt} value={f.pic_user_id} onChange={v => setF({ ...f, pic_user_id: v })} label="PIC penyelesaian" />
        <label>Unit<select className="field" value={f.pic_unit_id} onChange={e => setF({ ...f, pic_unit_id: e.target.value })}><option value="">—</option>{opt?.units.map(u => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label></div>
      <div className="mp-frow"><label>Tenggat<input type="datetime-local" className="field" value={f.due_at} onChange={e => setF({ ...f, due_at: e.target.value })} /></label>
        <label className="mp-check"><input type="checkbox" checked={f.with_task} onChange={e => setF({ ...f, with_task: e.target.checked })} /> Buat tugas untuk PIC/unit</label></div>
    </Modal>
  );
}
function BarrierUpdate({ b, opt, onClose, act }) {
  const [f, setF] = useState({ status: b.status === 'OPEN' ? 'IN_PROGRESS' : 'RESOLVED', resolution: '', pic_user_id: b.pic_user_id || '' });
  return (
    <Modal title="Perbarui hambatan" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => act({ action: 'barrier_update', id: b.barrier_id, ...f }, 'Hambatan diperbarui.')}>Simpan</button></>}>
      <p><b>{b.category_label}</b> — {b.description}</p>
      <label>Status<select className="field" value={f.status} onChange={e => setF({ ...f, status: e.target.value })}><option value="OPEN">Terbuka</option><option value="IN_PROGRESS">Ditangani</option><option value="RESOLVED">Selesai</option><option value="CANCELLED">Batal</option></select></label>
      <UserSelect opt={opt} value={f.pic_user_id} onChange={v => setF({ ...f, pic_user_id: v })} label="PIC" />
      <label>{['RESOLVED', 'CANCELLED'].includes(f.status) ? 'Penyelesaian / alasan (wajib)' : 'Catatan'}<textarea className="field" rows={3} value={f.resolution} onChange={e => setF({ ...f, resolution: e.target.value })} /></label>
    </Modal>
  );
}
function TaskModal({ opt, preset, onClose, act }) {
  const [f, setF] = useState({ title: preset?.title || '', detail: preset?.detail || '', category: preset?.category || 'KOORDINASI', source: preset?.source || 'MANUAL', assignee_id: '', unit_id: '', priority: 'SEDANG', due_at: toLocalInput(Date.now() + 24 * 3600000) });
  const [busy, setBusy] = useState(false);
  return (
    <Modal title="Tugas koordinasi" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={async () => { setBusy(true); await act({ action: 'task_add', ...f, due_at: f.due_at ? new Date(f.due_at).toISOString() : null }, 'Tugas dibuat & PIC diberi notifikasi.'); setBusy(false); }}>Buat tugas</button></>}>
      <label>Judul<input className="field" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} placeholder="mis. Konfirmasi jadwal operasi ke IBS" /></label>
      <label>Detail<textarea className="field" rows={2} value={f.detail} onChange={e => setF({ ...f, detail: e.target.value })} /></label>
      <div className="mp-frow"><UserSelect opt={opt} value={f.assignee_id} onChange={v => setF({ ...f, assignee_id: v })} label="PIC" />
        <label>Unit<select className="field" value={f.unit_id} onChange={e => setF({ ...f, unit_id: e.target.value })}><option value="">—</option>{opt?.units.map(u => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label></div>
      <div className="mp-frow"><label>Prioritas<select className="field" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })}>{LEVELS.map(l => <option key={l}>{l}</option>)}</select></label>
        <label>Tenggat<input type="datetime-local" className="field" value={f.due_at} onChange={e => setF({ ...f, due_at: e.target.value })} /></label></div>
    </Modal>
  );
}
function ClaimCheckModal({ item, onClose, act }) {
  const [st, setSt] = useState(item.status === 'OK' ? 'OK' : 'OK'); const [note, setNote] = useState('');
  return (
    <Modal title={`Konfirmasi: ${item.label}`} onClose={onClose} footer={<>{item.manual && item.auto && <button className="btn" onClick={() => act({ action: 'claim_check', item_code: item.code, status: 'AUTO' }, 'Kembali ke pemeriksaan otomatis.')}>Kembalikan ke otomatis</button>}<button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => act({ action: 'claim_check', item_code: item.code, status: st, note }, 'Checklist diperbarui.')}>Simpan</button></>}>
      <p className="mp-note">{item.auto ? 'Item ini diperiksa otomatis dari modul sumber. Konfirmasi manual hanya bila dokumen tersedia di luar sistem (mis. berkas fisik) — wajib beri keterangan.' : 'Item manual: konfirmasi kelengkapan dokumen.'}</p>
      <div className="seg" role="group">{[['OK', 'Lengkap'], ['MISSING', 'Belum'], ['NA', 'Tidak berlaku']].map(([k, l]) => <button key={k} type="button" className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div>
      <label>Keterangan<input className="field" value={note} onChange={e => setNote(e.target.value)} placeholder="mis. berkas fisik terverifikasi" /></label>
    </Modal>
  );
}
function ClaimStatusModal({ cur, summary, onClose, act }) {
  const [st, setSt] = useState(cur); const [reason, setReason] = useState('');
  return (
    <Modal title="Status kesiapan klaim" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => act({ action: 'claim_status', status: st, reason }, 'Status klaim diperbarui.')}>Simpan</button></>}>
      <p className="mp-note">Checklist wajib: <b>{summary.ok}/{summary.total}</b>. Status “Siap coding/verifikasi/Selesai” hanya bila checklist wajib lengkap.</p>
      <label>Status<select className="field" value={st} onChange={e => setSt(e.target.value)}>{Object.entries(CLAIM).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      {st === 'RETURNED_FOR_CORRECTION' && <label>Alasan pengembalian (wajib)<textarea className="field" rows={2} value={reason} onChange={e => setReason(e.target.value)} /></label>}
    </Modal>
  );
}
export function UserSelect({ opt, value, onChange, label }) {
  const [qq, setQ] = useState('');
  const list = useMemo(() => { const s = qq.trim().toLowerCase(); return (opt?.users || []).filter(u => !s || u.nama.toLowerCase().includes(s) || (u.group_nama || '').toLowerCase().includes(s)).slice(0, 60); }, [opt, qq]);
  const sel = (opt?.users || []).find(u => String(u.id) === String(value));
  return (
    <label>{label}
      <input className="field" placeholder="Cari nama / profesi…" value={qq} onChange={e => setQ(e.target.value)} aria-label={`Cari ${label}`} />
      <select className="field" value={value || ''} onChange={e => onChange(e.target.value)} aria-label={label}>
        <option value="">{sel ? '— hapus pilihan —' : '— pilih —'}</option>
        {sel && !list.includes(sel) && <option value={sel.id}>{sel.nama}</option>}
        {list.map(u => <option key={u.id} value={u.id}>{u.nama}{u.group_nama ? ` · ${u.group_nama}` : ''}</option>)}
      </select>
    </label>
  );
}
