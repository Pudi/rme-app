'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Plus, Search, AlertTriangle, CalendarClock, UserRound, CheckCircle2, Send, RotateCcw, Ban, ListTodo, TrendingUp, History, Target, Check, Undo2, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast, Modal } from '@/components/ui';
import { Skel, Empty, fmtD, fmtDT, dueTxt } from '../common';
import { SevBadge, FBadge, FSTATUS, fmtPct } from './common';
import { ReasonModal } from './Sessions';

const FLOW = ['OPEN', 'ASSIGNED', 'IN_PROGRESS', 'SUBMITTED', 'VERIFIED_CLOSED'];
const ACT = { FINDING_CREATE: 'Temuan dibuat', FINDING_UPDATE: 'Temuan diperbarui', ACTION_ADD: 'Tindakan ditambahkan', ACTION_DONE: 'Tindakan selesai', ACTION_UNDO: 'Tindakan dibuka lagi', ACTION_CANCEL: 'Tindakan dibatalkan', SUBMIT: 'Diajukan verifikasi', VERIFY_CLOSE: 'Diverifikasi & ditutup', NEEDS_REVISION: 'Dikembalikan untuk revisi', CANCEL: 'Dibatalkan' };

export default function Findings({ nav, go }) {
  if (nav.f) return <FindingView id={nav.f} back={() => go({ f: null })} />;
  return <FindingList go={go} />;
}

function FindingList({ go }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [f, setF] = useState({ status: 'open', severity: '', unit: '', overdue: '' });
  const [qq, setQ] = useState('');
  const [add, setAdd] = useState(false);
  const load = useCallback(async () => {
    try { setD(await api(`/api/mpp/sak?${new URLSearchParams({ view: 'findings', ...f })}`)); } catch (e) { toast('Gagal memuat temuan', e.message, 'danger'); }
  }, [f, toast]);
  useEffect(() => { load(); }, [load]);
  const list = useMemo(() => (d?.findings || []).filter(x => !qq || `${x.title} ${x.unit_name} ${x.pic_name || ''}`.toLowerCase().includes(qq.toLowerCase())), [d, qq]);
  if (!d) return <Skel n={5} h={76} />;
  const me = d.me;
  return (
    <div className="sa-fl">
      <div className="sa-toolbar card">
        <div className="seg sa-seg" role="tablist" aria-label="Status">
          {[['open', 'Terbuka'], ['SUBMITTED', 'Menunggu verifikasi'], ['VERIFIED_CLOSED', 'Selesai'], ['', 'Semua']].map(([v, l]) => <button key={v} role="tab" aria-selected={f.status === v} className={f.status === v ? 'on' : ''} onClick={() => setF({ ...f, status: v })}>{l}</button>)}
        </div>
        <select className="field sa-sel" value={f.severity} onChange={e => setF({ ...f, severity: e.target.value })} aria-label="Prioritas"><option value="">Semua prioritas</option><option value="HIGH">Tinggi</option><option value="MEDIUM">Sedang</option><option value="LOW">Rendah</option></select>
        <select className="field sa-sel" value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })} aria-label="Unit"><option value="">Semua unit</option>{d.units.map(u => <option key={u.key} value={u.key}>{u.name}</option>)}</select>
        <label className="sa-chk"><input type="checkbox" checked={f.overdue === '1'} onChange={e => setF({ ...f, overdue: e.target.checked ? '1' : '' })} /> Terlambat</label>
        <label className="field kp-search sa-search"><Search size={16} aria-hidden="true" /><input type="search" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari temuan, unit, PIC…" aria-label="Cari temuan" /></label>
        {(me.audit || me.approve || me.rtl) && <div className="sa-tool-r"><button className="btn primary" onClick={() => setAdd(true)}><Plus size={15} /> Temuan</button></div>}
      </div>
      {list.length ? <div className="sa-flist">
        {list.map((x, i) => {
          const step = FLOW.indexOf(x.status);
          return (
            <button key={x.id} className={`card sa-fcard sev-${x.severity}${x.overdue ? ' late' : ''}`} style={{ '--i': Math.min(i, 12) }} onClick={() => go({ f: x.id })}>
              <span className="sa-fcard-h"><SevBadge s={x.severity} /><FBadge s={x.status} />{x.overdue && <span className="sa-pill f-late"><AlertTriangle size={12} /> Terlambat</span>}{x.due_soon && <span className="sa-pill f-soon">Jatuh tempo ≤ 3 hari</span>}{x.auto_generated && <span className="sa-pill">Otomatis</span>}</span>
              <b className="sa-fcard-t">{x.title}</b>
              <span className="sa-fcard-m"><span>{x.unit_name}</span>{x.period_name && <span>{x.period_name}</span>}{x.sample_total > 0 && <span>{x.sample_count}/{x.sample_total} berkas</span>}</span>
              <span className="sa-steps" aria-label={`Tahap ${FSTATUS[x.status]?.[0]}`}>{FLOW.map((s, k) => <i key={s} className={k <= step ? 'on' : ''} />)}</span>
              <span className="sa-fcard-f"><span><UserRound size={13} /> {x.pic_name || 'PIC belum ditetapkan'}</span><span className={x.overdue ? 't-bad' : ''}><CalendarClock size={13} /> {x.due_date ? `${fmtD(x.due_date)} · ${dueTxt(`${String(x.due_date).slice(0, 10)}T23:59:00+07:00`)}` : '—'}</span><span><ListTodo size={13} /> {x.actions_done}/{x.actions} tindakan</span></span>
            </button>
          );
        })}
      </div> : <section className="card"><Empty icon={ShieldCheck} title="Tidak ada temuan pada filter ini">Temuan dibentuk otomatis dari indikator berjawaban Tidak saat sesi difinalisasi, atau ditambahkan manual oleh auditor/kepala unit.</Empty></section>}
      {add && <AddFinding units={d.units} periods={d.periods} onClose={() => setAdd(false)} onDone={id => { setAdd(false); go({ f: id }); }} />}
    </div>
  );
}

function AddFinding({ units, periods, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState({ unit_key: units[0]?.key || '', period_id: periods[0]?.id || '', severity: 'MEDIUM', title: '', description: '', domain_code: '' });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await api('/api/mpp/sak', 'POST', { action: 'finding_create', ...f }); toast('Temuan dibuat', f.title, 'ok'); onDone(r.id); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  return (
    <Modal title="Temuan baru" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy || f.title.trim().length < 5}>Simpan</button></>}>
      <div className="sa-form">
        <label>Unit layanan<select className="field" value={f.unit_key} onChange={e => setF({ ...f, unit_key: e.target.value })}>{units.map(u => <option key={u.key} value={u.key}>{u.name}</option>)}</select></label>
        <div className="sa-2">
          <label>Periode<select className="field" value={f.period_id} onChange={e => setF({ ...f, period_id: e.target.value })}><option value="">—</option>{periods.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          <label>Prioritas<select className="field" value={f.severity} onChange={e => setF({ ...f, severity: e.target.value })}><option value="HIGH">Tinggi</option><option value="MEDIUM">Sedang</option><option value="LOW">Rendah</option></select></label>
        </div>
        <label>Domain<select className="field" value={f.domain_code} onChange={e => setF({ ...f, domain_code: e.target.value })}><option value="">Lintas domain</option>{['A Pengkajian', 'B Diagnosa', 'C Perencanaan', 'D Tindakan', 'E Evaluasi', 'F Catatan'].map(x => <option key={x} value={x[0]}>{x}</option>)}</select></label>
        <label>Judul temuan<input className="field" value={f.title} onChange={e => setF({ ...f, title: e.target.value })} maxLength={300} placeholder="mis. Evaluasi hasil tindakan belum konsisten" /></label>
        <label>Uraian<textarea className="field" rows={3} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
      </div>
    </Modal>
  );
}

function FindingView({ id, back }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [edit, setEdit] = useState(null);
  const [plan, setPlan] = useState('');
  const [done, setDone] = useState(null);
  const [modal, setModal] = useState(null);
  const [busy, setBusy] = useState(false);
  const [users, setUsers] = useState([]);
  const load = useCallback(async () => {
    try { const x = await api(`/api/mpp/sak?view=finding&id=${id}`); setD(x); setEdit({ pic_id: x.finding.pic_id || '', pic_name: x.finding.pic_name || '', due_date: x.finding.due_date ? String(x.finding.due_date).slice(0, 10) : '', root_causes: x.finding.root_causes || [], root_analysis: x.finding.root_analysis || '', success_indicator: x.finding.success_indicator || '' }); }
    catch (e) { toast('Gagal memuat temuan', e.message, 'danger'); back(); }
  }, [id, toast, back]);
  useEffect(() => { load(); }, [load]);
  const act = async (action, extra = {}, msg) => {
    setBusy(true);
    try { await api('/api/mpp/sak', 'POST', { ...extra, action: 'finding', id, sub: action }); if (msg) toast(msg, '', 'ok'); await load(); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; } finally { setBusy(false); }
  };
  const findUsers = async t => { if (t.length < 2) return setUsers([]); try { setUsers((await api(`/api/mpp/sak?view=users&q=${encodeURIComponent(t)}`, 'GET', null, { background: true })).users); } catch { setUsers([]); } };
  if (!d || !edit) return <Skel n={4} h={100} />;
  const x = d.finding; const me = d.me;
  const closed = ['VERIFIED_CLOSED', 'CANCELLED'].includes(x.status);
  const canRtl = (me.rtl || me.audit || me.approve) && !closed;
  const canVerify = (me.approve || me.audit) && x.status === 'SUBMITTED';
  const step = FLOW.indexOf(x.status);
  const actsOpen = d.actions.filter(a => a.status !== 'CANCELLED');
  return (
    <div className="sa-fv">
      <div className="sa-back"><button className="btn sm" onClick={back}><ArrowLeft size={15} /> Daftar temuan</button></div>
      <section className={`card sa-fvh sev-${x.severity}`}>
        <span className="sa-fcard-h"><SevBadge s={x.severity} /><FBadge s={x.status} />{x.overdue && <span className="sa-pill f-late"><AlertTriangle size={12} /> Terlambat</span>}{x.indicator_code && <span className="sa-pill">Indikator {x.indicator_code}</span>}</span>
        <h2>{x.title}</h2>
        <p className="sa-fvh-d">{x.description}</p>
        <span className="sa-fcard-m"><span>{x.unit_name}</span>{x.period_name && <span>{x.period_name}</span>}<span>Dibuat {fmtDT(x.created_at)}{x.created_name ? ` oleh ${x.created_name}` : ''}</span></span>
        <ol className="sa-flow" aria-label="Alur RTL">
          {FLOW.map((s, k) => <li key={s} className={k < step ? 'done' : k === step ? 'cur' : ''}><span>{k < step ? <Check size={12} /> : k + 1}</span>{FSTATUS[s][0]}</li>)}
        </ol>
        {x.status === 'NEEDS_REVISION' && <p className="sa-note warn"><RotateCcw size={15} /> Dikembalikan untuk revisi: {x.verify_note}</p>}
        {x.status === 'VERIFIED_CLOSED' && <p className="sa-note ok"><CheckCircle2 size={15} /> Diverifikasi {x.verified_name} · {fmtDT(x.verified_at)}{x.verify_note ? ` — ${x.verify_note}` : ''}</p>}
      </section>

      <div className="mp-cols">
        <section className="card mp-card">
          <header className="mp-card-h"><h3><Target size={17} aria-hidden="true" /> Analisis & penanggung jawab</h3></header>
          <div className="sa-form">
            <label>PIC
              {canRtl ? <span className="sa-ac"><input className="field" value={edit.pic_name} onChange={e => { setEdit({ ...edit, pic_name: e.target.value, pic_id: '' }); findUsers(e.target.value); }} placeholder="Ketik nama pegawai…" aria-label="Cari PIC" />
                {users.length > 0 && <span className="sa-ac-l" role="listbox">{users.map(u => <button key={u.id} role="option" aria-selected={false} onClick={() => { setEdit({ ...edit, pic_id: u.id, pic_name: u.nama }); setUsers([]); }}>{u.nama}<small>{u.grp}</small></button>)}</span>}
              </span> : <b>{x.pic_name || '—'}</b>}
            </label>
            <label>Target selesai{canRtl ? <input className="field" type="date" value={edit.due_date} onChange={e => setEdit({ ...edit, due_date: e.target.value })} /> : <b>{fmtD(x.due_date)}</b>}</label>
            <fieldset className="sa-roots"><legend>Akar masalah</legend>
              {d.roots.map(r => <label key={r} className={`sa-chip${edit.root_causes.includes(r) ? ' on' : ''}`}><input type="checkbox" disabled={!canRtl} checked={edit.root_causes.includes(r)} onChange={e => setEdit({ ...edit, root_causes: e.target.checked ? [...edit.root_causes, r] : edit.root_causes.filter(y => y !== r) })} />{r}</label>)}
            </fieldset>
            <label>Analisis penyebab<textarea className="field" rows={3} disabled={!canRtl} value={edit.root_analysis} onChange={e => setEdit({ ...edit, root_analysis: e.target.value })} placeholder="Mengapa masalah terjadi? (5 why / fishbone ringkas)" /></label>
            <label>Indikator keberhasilan<input className="field" disabled={!canRtl} value={edit.success_indicator} onChange={e => setEdit({ ...edit, success_indicator: e.target.value })} placeholder="mis. Kepatuhan indikator ≥ target pada audit ulang periode berikutnya" /></label>
            {canRtl && <button className="btn primary" disabled={busy} onClick={() => act('update', { pic_id: edit.pic_id || null, due_date: edit.due_date, root_causes: edit.root_causes, root_analysis: edit.root_analysis, success_indicator: edit.success_indicator }, 'Temuan disimpan')}>Simpan analisis</button>}
          </div>
        </section>
        <section className="card mp-card">
          <header className="mp-card-h"><h3><ListTodo size={17} aria-hidden="true" /> Rencana tindak lanjut ({actsOpen.filter(a => a.status === 'DONE').length}/{actsOpen.length})</h3></header>
          <ul className="sa-acts">
            {d.actions.map(a => (
              <li key={a.id} className={`s-${a.status}`}>
                <span className="sa-act-ic">{a.status === 'DONE' ? <Check size={14} /> : a.status === 'CANCELLED' ? <Ban size={14} /> : <span />}</span>
                <span className="sa-act-t"><b>{a.plan}</b><small>{a.owner_name || '—'} · target {fmtD(a.due_date)}{a.done_at ? ` · selesai ${fmtD(a.done_at)}` : ''}</small>{a.evidence_note && <em>Bukti: {a.evidence_note}</em>}</span>
                {canRtl && a.status === 'OPEN' && <span className="sa-act-a"><button className="btn sm" onClick={() => setDone(a)}><Check size={14} /> Selesai</button><button className="btn sm" aria-label="Batalkan tindakan" onClick={() => act('action_cancel', { action_id: a.id })}><Ban size={14} /></button></span>}
                {canRtl && a.status === 'DONE' && x.status !== 'SUBMITTED' && <button className="btn sm" aria-label="Buka lagi" onClick={() => act('action_undo', { action_id: a.id })}><Undo2 size={14} /></button>}
              </li>
            ))}
            {!d.actions.length && <li className="muted small">Belum ada rencana tindakan.</li>}
          </ul>
          {canRtl && x.status !== 'SUBMITTED' && <div className="sa-addact">
            <input className="field" value={plan} onChange={e => setPlan(e.target.value)} placeholder="Tindakan perbaikan (mis. refreshing SDKI-SLKI-SIKI untuk perawat ruangan)" maxLength={1000} onKeyDown={e => { if (e.key === 'Enter' && plan.trim().length >= 5) { act('action_add', { plan }).then(ok => ok && setPlan('')); } }} />
            <button className="btn" disabled={busy || plan.trim().length < 5} onClick={() => act('action_add', { plan }).then(ok => ok && setPlan(''))}><Plus size={15} /> Tambah</button>
          </div>}
          <div className="sa-fv-act">
            {canRtl && ['ASSIGNED', 'IN_PROGRESS', 'NEEDS_REVISION'].includes(x.status) && <button className="btn primary" disabled={busy || !actsOpen.length || actsOpen.some(a => a.status !== 'DONE') || !x.pic_id} onClick={() => act('submit', {}, 'Diajukan untuk verifikasi')} title="Semua tindakan harus selesai dengan bukti"><Send size={15} /> Ajukan verifikasi</button>}
            {canVerify && <><button className="btn primary" disabled={busy} onClick={() => setModal('verify')}><ShieldCheck size={15} /> Verifikasi & tutup</button><button className="btn" onClick={() => setModal('revise')}><RotateCcw size={15} /> Perlu revisi</button></>}
            {(me.approve || me.audit) && !closed && <button className="btn sa-danger-t" onClick={() => setModal('cancel')} aria-label="Batalkan temuan"><Ban size={15} /></button>}
          </div>
        </section>
      </div>

      <div className="mp-cols">
        <section className="card mp-card">
          <header className="mp-card-h"><h3><TrendingUp size={17} aria-hidden="true" /> Efektivitas perbaikan</h3></header>
          <p className="muted small">Dinilai dari hasil audit ulang periode berikutnya, bukan hanya karena RTL ditandai selesai.</p>
          <div className="sa-effect">
            <span><small>Periode temuan</small><b>{fmtPct(x.baseline_pct)}</b></span>
            {d.effect.length ? d.effect.map(e => <span key={e.name} className={e.pct != null && x.baseline_pct != null ? (e.pct >= x.baseline_pct ? 'up' : 'down') : ''}><small>{e.name}{e.status !== 'FINAL' ? ' (sementara)' : ''}</small><b>{fmtPct(e.pct)}</b></span>)
              : <span className="muted small">Belum ada audit periode berikutnya untuk indikator ini.</span>}
          </div>
        </section>
        <section className="card mp-card">
          <header className="mp-card-h"><h3><History size={17} aria-hidden="true" /> Jejak audit</h3></header>
          <ul className="sa-log">{d.log.map((l, i) => <li key={i}><time>{fmtDT(l.created_at)}</time><b>{ACT[l.action] || l.action}</b><span>{l.actor}{l.reason ? ` — ${l.reason}` : ''}</span></li>)}</ul>
        </section>
      </div>
      {done && <ReasonModal title="Tandai tindakan selesai" label="Bukti penyelesaian (mis. notulen pelatihan, SPO baru, daftar hadir, hasil supervisi)" min={5} onClose={() => setDone(null)} onSave={v => act('action_done', { action_id: done.id, evidence_note: v }, 'Tindakan selesai')} />}
      {modal === 'verify' && <ReasonModal title="Verifikasi & tutup temuan" label="Catatan verifikasi (opsional, min. 0 karakter)" min={0} onClose={() => setModal(null)} onSave={v => act('verify', { note: v }, 'Temuan ditutup')} />}
      {modal === 'revise' && <ReasonModal title="Kembalikan untuk revisi" label="Apa yang perlu diperbaiki?" min={5} onClose={() => setModal(null)} onSave={v => act('revise', { note: v }, 'Dikembalikan untuk revisi')} />}
      {modal === 'cancel' && <ReasonModal danger title="Batalkan temuan" label="Alasan pembatalan" min={5} onClose={() => setModal(null)} onSave={v => act('cancel', { note: v }, 'Temuan dibatalkan')} />}
    </div>
  );
}
