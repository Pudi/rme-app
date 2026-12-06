'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BellRing, ListTodo, CheckCircle2, AlertTriangle, Clock, RefreshCw, Plus, ArrowUpRight, Check, Siren, Inbox } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import { MppHero, CountUp, TASK, fmtDT, ago, dueTxt, toLocalInput, useOptions, Skel, Empty } from './common';
import { UserSelect } from './CaseWorkspace';

const SEV = { KRITIS: 'Kritis', TINGGI: 'Tinggi', SEDANG: 'Sedang', RENDAH: 'Rendah' };
const RULE = { LOS_ESCALATE: 'LOS eskalasi', LOS_OVER: 'LOS lewat target', LOS_WARNING: 'LOS mendekati target', EDD_PASSED: 'EDD terlewati', REVIEW_OVERDUE: 'Validasi case tertunda', TASK_OVERDUE: 'Tugas terlambat', BARRIER_OVERDUE: 'Hambatan terlambat', CLAIM_INCOMPLETE: 'Dokumen klaim kurang' };

export default function TaskCenter() {
  const toast = useToast();
  const opt = useOptions();
  const write = useCan('svc.mpp.tasks').write;
  const [tab, setTab] = useState('tasks');
  const [view, setView] = useState('mine');
  const [status, setStatus] = useState('open');
  const [alertSt, setAlertSt] = useState('open');
  const [d, setD] = useState(null);
  const [modal, setModal] = useState(null);
  const load = useCallback(async (bg = false) => {
    try { setD(await api(`/api/mpp/tasks?view=${view}&status=${status}&alert=${alertSt}`, 'GET', null, { background: bg })); }
    catch (e) { toast('Gagal memuat', e.message, 'danger'); }
  }, [view, status, alertSt, toast]);
  useEffect(() => { load(); const t = setInterval(() => load(true), 45000); return () => clearInterval(t); }, [load]);
  const patchTask = async (id, body, msg) => { try { await api(`/api/mpp/tasks/${id}`, 'PATCH', body); toast('Tersimpan', msg, 'ok'); setModal(null); load(true); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const patchAlert = async (id, body, msg) => { try { await api(`/api/mpp/alerts/${id}`, 'PATCH', body); toast('Tersimpan', msg, 'ok'); setModal(null); load(true); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const openAlerts = d?.alerts.filter(a => a.status !== 'RESOLVED').length || 0;

  return (
    <div className="mp">
      <MppHero title="Alert & Tugas" active="svc.mpp.tasks" sub="Tindak lanjut lintas unit dengan PIC, prioritas, tenggat, status, dan histori. Alert dibuat otomatis dari aturan LOS, hambatan, discharge, dan dokumen — terdeduplikasi."
        right={<div className="row" style={{ flexWrap: 'nowrap' }}>{write && <button className="btn mp-ghost" onClick={() => setModal({ t: 'new' })}><Plus size={16} /> <span className="hide-sm">Tugas baru</span></button>}<button className="btn mp-ghost" onClick={() => load()} aria-label="Muat ulang"><RefreshCw size={16} /></button></div>}>
        {d && <div className="mp-hstats">
          <span><ListTodo size={15} /> <b><CountUp n={d.counts.open} /></b> tugas terbuka</span>
          <span className={d.counts.overdue ? 'bad' : ''}><Clock size={15} /> <b><CountUp n={d.counts.overdue} /></b> terlambat</span>
          <span><CheckCircle2 size={15} /> <b><CountUp n={d.counts.done7} /></b> selesai 7 hari</span>
          <span className={openAlerts ? 'bad' : ''}><BellRing size={15} /> <b><CountUp n={openAlerts} /></b> alert aktif</span>
        </div>}
      </MppHero>

      <div className="mp-toolbar">
        <div className="seg" role="tablist"><button role="tab" aria-selected={tab === 'tasks'} className={tab === 'tasks' ? 'on' : ''} onClick={() => setTab('tasks')}><ListTodo size={14} /> Tugas</button>
          <button role="tab" aria-selected={tab === 'alerts'} className={tab === 'alerts' ? 'on' : ''} onClick={() => setTab('alerts')}><Siren size={14} /> Alert{openAlerts ? ` (${openAlerts})` : ''}</button></div>
        {tab === 'tasks' ? (<>
          <select className="field" value={view} onChange={e => setView(e.target.value)} aria-label="Cakupan"><option value="mine">Untuk saya & unit saya</option><option value="created">Yang saya buat</option>{d?.full && <option value="all">Semua tugas</option>}</select>
          <select className="field" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="open">Terbuka</option><option value="overdue">Terlambat</option><option value="done">Selesai/batal</option><option value="all">Semua</option></select>
        </>) : <select className="field" value={alertSt} onChange={e => setAlertSt(e.target.value)} aria-label="Status alert"><option value="open">Aktif</option><option value="resolved">Selesai</option><option value="all">Semua</option></select>}
      </div>

      {!d ? <Skel n={5} h={84} /> : tab === 'tasks' ? (
        d.tasks.length ? <ul className="mp-tc">{d.tasks.map((t, i) => (
          <li key={t.task_id} className={`sev-${t.priority} st-${t.status}${t.overdue ? ' late' : ''}`} style={{ '--i': Math.min(i, 14) }}>
            <span className={`mp-sev s-${t.priority}`}>{t.priority}</span>
            <span className="mp-bm"><b>{t.title}</b>
              {t.full_name && <small><Link href={`/mpp/kasus/${t.encounter_id}`}>{t.full_name} · {t.mrn}</Link>{t.ward_name ? ` · ${t.ward_name}` : ''}</small>}
              {t.detail && <p>{t.detail}</p>}
              <small>PIC {t.assignee_name || t.unit_name || '—'} · dari {t.created_by_name || 'Sistem'} {ago(t.created_at)} · <span className={t.overdue ? 't-bad' : ''}>{dueTxt(t.due_at)}</span>{t.escalation_level ? ` · eskalasi ${t.escalation_level}×` : ''}</small>
              {t.result && <small className="t-ok">Hasil: {t.result}</small>}</span>
            <span className="mp-bs"><span className={`mp-pill st-${t.status}`}>{TASK[t.status]}</span>
              {write && ['OPEN', 'IN_PROGRESS'].includes(t.status) && <span className="row" style={{ flexWrap: 'nowrap' }}>
                {t.status === 'OPEN' && <button className="btn sm" onClick={() => patchTask(t.task_id, { status: 'IN_PROGRESS' }, 'Tugas dikerjakan.')}>Kerjakan</button>}
                <button className="btn sm primary" onClick={() => setModal({ t: 'done', task: t })}><Check size={13} /> Selesai</button>
                <button className="btn sm" onClick={() => setModal({ t: 'more', task: t })} aria-label="Aksi lain">⋯</button></span>}</span>
          </li>))}</ul> : <Empty icon={Inbox} title="Tidak ada tugas">{status === 'open' ? 'Semua tugas sudah ditindaklanjuti.' : 'Tidak ada tugas pada filter ini.'}</Empty>
      ) : (
        d.alerts.length ? <ul className="mp-tc">{d.alerts.map((a, i) => (
          <li key={a.alert_id} className={`sev-${a.severity} al-${a.status}`} style={{ '--i': Math.min(i, 14) }}>
            <span className={`mp-sev s-${a.severity}`}>{SEV[a.severity]}</span>
            <span className="mp-bm"><b>{a.title}</b><small>{RULE[a.rule_code] || a.rule_code} · rule v{a.rule_version} · {fmtDT(a.created_at)}</small>
              {a.full_name && <small><Link href={`/mpp/kasus/${a.encounter_id}`}>{a.full_name} · {a.mrn}</Link></small>}<p>{a.message}</p>
              {a.status === 'ACK' && <small>Diterima {a.ack_name} {ago(a.ack_at)}</small>}{a.resolution && <small className="t-ok">{a.resolution}</small>}</span>
            <span className="mp-bs"><span className={`mp-pill al-${a.status}`}>{a.status === 'OPEN' ? 'Baru' : a.status === 'ACK' ? 'Diterima' : 'Selesai'}</span>
              {write && a.status !== 'RESOLVED' && <span className="row" style={{ flexWrap: 'nowrap' }}>
                {a.status === 'OPEN' && <button className="btn sm" onClick={() => patchAlert(a.alert_id, { action: 'ack' }, 'Alert diterima.')}>Terima</button>}
                <button className="btn sm" onClick={() => setModal({ t: 'new', alert: a })} title="Jadikan tugas"><ArrowUpRight size={13} /> Tugas</button>
                <button className="btn sm primary" onClick={() => setModal({ t: 'resolve', alert: a })}>Selesai</button></span>}</span>
          </li>))}</ul> : <Empty icon={CheckCircle2} title="Tidak ada alert">Tidak ada kondisi yang memerlukan perhatian saat ini.</Empty>
      )}

      {modal?.t === 'done' && <DoneModal task={modal.task} onClose={() => setModal(null)} onSave={(r, ev) => patchTask(modal.task.task_id, { status: 'COMPLETED', result: r, evidence: ev }, 'Tugas selesai.')} />}
      {modal?.t === 'more' && <MoreModal task={modal.task} opt={opt} onClose={() => setModal(null)} patch={(b, m) => patchTask(modal.task.task_id, b, m)} />}
      {modal?.t === 'resolve' && <ResolveModal alert={modal.alert} onClose={() => setModal(null)} onSave={r => patchAlert(modal.alert.alert_id, { action: 'resolve', resolution: r }, 'Alert diselesaikan.')} />}
      {modal?.t === 'new' && <NewTask opt={opt} alert={modal.alert} onClose={() => setModal(null)} done={() => { setModal(null); load(true); }} />}
    </div>
  );
}

function DoneModal({ task, onClose, onSave }) {
  const [r, setR] = useState(''); const [ev, setEv] = useState('');
  return <Modal title="Selesaikan tugas" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => onSave(r, ev)}>Selesai</button></>}>
    <p><b>{task.title}</b></p>
    <label>Hasil tindak lanjut (wajib)<textarea className="field" rows={3} value={r} onChange={e => setR(e.target.value)} /></label>
    <label>Bukti / referensi (opsional)<input className="field" value={ev} onChange={e => setEv(e.target.value)} placeholder="mis. no. surat kontrol, jadwal OK, nama petugas" /></label>
  </Modal>;
}
function MoreModal({ task, opt, onClose, patch }) {
  const [uid, setUid] = useState(''); const [due, setDue] = useState(task.due_at ? toLocalInput(task.due_at) : ''); const [note, setNote] = useState('');
  return <Modal title="Aksi tugas" onClose={onClose} footer={false}>
    <p><b>{task.title}</b></p>
    <div className="mp-frow"><UserSelect opt={opt} value={uid} onChange={setUid} label="Alihkan ke PIC" /><label>Tenggat baru<input type="datetime-local" className="field" value={due} onChange={e => setDue(e.target.value)} /></label></div>
    <div className="row end"><button className="btn primary" onClick={() => patch({ assignee_id: uid || null, due_at: due ? new Date(due).toISOString() : null }, 'Tugas diperbarui.')}>Simpan perubahan</button></div>
    <hr className="mp-hr" />
    <label>Catatan eskalasi / alasan pembatalan<input className="field" value={note} onChange={e => setNote(e.target.value)} /></label>
    <div className="row end"><button className="btn" onClick={onClose}>Tutup</button><button className="btn" onClick={() => patch({ status: 'CANCELLED', result: note }, 'Tugas dibatalkan.')}>Batalkan tugas</button>
      <button className="btn danger" onClick={() => patch({ action: 'escalate', note }, 'Tugas dieskalasi; PIC & MPP diberi notifikasi.')}><AlertTriangle size={14} /> Eskalasi</button></div>
  </Modal>;
}
function ResolveModal({ alert, onClose, onSave }) {
  const [r, setR] = useState('');
  return <Modal title="Selesaikan alert" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={() => onSave(r)}>Selesai</button></>}>
    <p><b>{alert.title}</b><br /><small className="muted">{alert.message}</small></p>
    <label>Tindak lanjut (wajib)<textarea className="field" rows={3} value={r} onChange={e => setR(e.target.value)} /></label>
  </Modal>;
}
function NewTask({ opt, alert, onClose, done }) {
  const toast = useToast();
  const [f, setF] = useState({ title: alert ? alert.title : '', detail: alert?.message || '', assignee_id: '', unit_id: '', priority: alert?.severity || 'SEDANG', due_at: toLocalInput(Date.now() + 24 * 3600000) });
  const save = async () => {
    try { await api('/api/mpp/tasks', 'POST', { ...f, due_at: new Date(f.due_at).toISOString(), encounter_id: alert?.encounter_id, alert_id: alert?.alert_id }); toast('Tersimpan', 'Tugas dibuat & PIC diberi notifikasi.', 'ok'); done(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  return <Modal title={alert ? 'Jadikan tugas' : 'Tugas baru'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Buat tugas</button></>}>
    <label>Judul<input className="field" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} /></label>
    <label>Detail<textarea className="field" rows={2} value={f.detail} onChange={e => setF({ ...f, detail: e.target.value })} /></label>
    <div className="mp-frow"><UserSelect opt={opt} value={f.assignee_id} onChange={v => setF({ ...f, assignee_id: v })} label="PIC" />
      <label>Unit<select className="field" value={f.unit_id} onChange={e => setF({ ...f, unit_id: e.target.value })}><option value="">—</option>{opt?.units.map(u => <option key={u.id} value={u.id}>{u.nama}</option>)}</select></label></div>
    <div className="mp-frow"><label>Prioritas<select className="field" value={f.priority} onChange={e => setF({ ...f, priority: e.target.value })}>{Object.keys(SEV).map(l => <option key={l}>{l}</option>)}</select></label>
      <label>Tenggat<input type="datetime-local" className="field" value={f.due_at} onChange={e => setF({ ...f, due_at: e.target.value })} /></label></div>
  </Modal>;
}
