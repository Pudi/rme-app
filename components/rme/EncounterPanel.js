'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, BedDouble, Check, CheckCircle2, Clock, HeartCrack, Home, Loader2, LogOut, Repeat, Send, History, LayoutDashboard, Handshake, Ambulance, ChevronRight, ClipboardList, Crown, Info, MessagesSquare, Search, FileHeart, FileText, MapPin, Pencil, Plus, ShieldAlert, ShieldCheck, Stethoscope, UserMinus, UserRound, Users, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useMe } from '../Shell';
import Avatar from '../Avatar';
import { BgLive } from './BreakGlass';
import { StatusPill, ESI_NAME, PayerPill, DISPOSITION, ROLE, PatientAvatar, PatientIdLine, hm, dmy, dur } from './common';

const CLASS_NAME = { EMER: 'IGD', AMB: 'Rawat Jalan', IMP: 'Rawat Inap' };
/* Panel detail episode (7.5): konteks episode aktif, kolaborasi (DPJP & tim), penempatan bed, riwayat. Setiap pembukaan diaudit server. */
export default function EncounterPanel({ id, onClose, onChanged, standalone }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('sum');
  const [modal, setModal] = useState(null);
  const ref = useRef(null);
  const load = useCallback(() => api(`/api/rme/encounters/${id}`).then(x => { setD(x); setError(null); }).catch(e => setError(e)), [id]);
  useEffect(() => { load(); }, [load]);
  // layar sempit: panel berada di bawah daftar → gulir ke panel setelah pasien dipilih
  useEffect(() => { if (!standalone && ref.current && window.innerWidth < 1200) ref.current.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [id, standalone, !!d]); // eslint-disable-line react-hooks/exhaustive-deps
  const [busy, setBusy] = useState(''); // tombol status yang sedang diproses (cegah klik ganda + umpan balik)
  const done = msg => { toast(msg); setModal(null); load(); onChanged?.(); };
  async function setStatus(body, msg, { keep } = {}) {
    if (busy) return false;
    setBusy(body.status || 'x');
    try { await api(`/api/rme/encounters/${id}/status`, 'POST', { ...body, version: d.state.version }); if (keep) { toast(msg); load(); onChanged?.(); } else done(msg); return true; }
    catch (e) { toast('Gagal', e.message, 'danger'); if (e.status === 409) load(); return false; }
    finally { setBusy(''); }
  }
  if (error) return (
    <aside className={`wl-panel${standalone ? ' standalone' : ''}`}>
      <header className="wl-p-h"><div><b>Akses ditolak</b></div>{onClose && <button className="icon-btn" onClick={onClose} aria-label="Tutup"><X size={18} /></button>}</header>
      <div className="wl-p-body"><p className="nc-callout warn">{error.message}</p></div></aside>);
  if (!d) return <aside className={`wl-panel${standalone ? ' standalone' : ''}`}><p className="muted" style={{ padding: 20 }}>Memuat…</p></aside>;
  const p = d.patient; const e = d.encounter;
  const dpjp = d.team.find(t => t.assignment_role === 'PRIMARY_DPJP' && !t.valid_to);
  const activeTeam = d.team.filter(t => !t.valid_to);
  const bed = d.beds.find(b => b.status === 'active');
  const badge = d.type === 'IGD' ? (e.esi ? <span className={`wl-badge esi-${e.esi}`}><Ambulance size={13} />ESI Level {e.esi}</span> : <span className="wl-badge esi-0"><Ambulance size={13} />Belum triase</span>)
    : null; // RJ/RI: label layanan tidak ditampilkan (sudah jelas dari worklist); IGD tetap menampilkan level ESI
  const closed = ['finished', 'done', 'cancelled'].includes(d.status);
  return (
    <aside ref={ref} className={`wl-panel${standalone ? ' standalone' : ''}`} aria-label={`Detail ${p.name}`}>
      {d.access.via === 'break_glass' && <BgLive expiresAt={d.access.expires_at} startedAt={d.access.started_at} onExpire={load}
        onEnd={async () => { if (!confirm('Akhiri sesi akses darurat sekarang?')) return; try { await api(`/api/rme/break-glass/${d.access.session_id}`, 'POST', { action: 'revoke' }); toast('Sesi akses darurat diakhiri'); onClose?.(); } catch (e) { toast('Gagal', e.message, 'danger'); } }} />}
      <header className="wl-p-h">
        <div className="wl-p-id">
          <div className="wl-p-name"><PatientAvatar sex={p.sex} size={20} cls="wl-p-av" /><h3>{p.name}</h3></div>
          <PatientIdLine p={p} end={badge} />
        </div>
        {onClose && <button className="icon-btn" onClick={onClose} aria-label="Tutup panel"><X size={18} /></button>}
      </header>
      <div className="wl-tabbar">
        <nav className="wl-tabs" role="tablist">
          {[['sum', LayoutDashboard, 'Ringkasan'], ['team', Handshake, <>Kolaborasi <span className="wl-tcount">{activeTeam.length}</span></>], ['hist', History, 'Riwayat']].map(([k, I, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><span className="wl-tic"><I size={14} /></span>{l}</button>)}
        </nav>
        <Link href={`/rme/ehr/${id}`} className="wl-rme" title="Buka Rekam Medis Elektronik (EHR) pasien" aria-label="Buka RME pasien"><span className="wl-tic"><FileHeart size={14} /></span><span className="wl-rme-l">RME</span></Link>
      </div>
      <div className="wl-p-body">
        {tab === 'sum' && <>
          <div className="wl-cards">
            <section className="wl-c">
              <h4><ClipboardList size={16} /> {d.type === 'RI' ? 'Informasi Perawatan' : d.type === 'RJ' ? 'Kunjungan Hari Ini' : 'Status Kunjungan'}</h4>
              <dl>
                <dt>No. Kunjungan</dt><dd className="mono">{e.encounter_number}</dd>
                {d.type === 'RJ' && <><dt>Poliklinik</dt><dd>{e.clinic || '-'}</dd><dt>Antrean</dt><dd>{e.queue?.queue_number || '-'}</dd></>}
                {d.type === 'RI' && bed && <><dt>Ruang</dt><dd>{bed.ward}</dd><dt>Kamar / Bed</dt><dd>{bed.room} / {bed.bed}</dd><dt>Kelas</dt><dd>{bed.class_code && bed.class_code !== 'NONE' ? `Kelas ${bed.class_code}` : '-'}</dd>
                  <dt>Tgl Masuk</dt><dd>{dmy(bed.started_at)} {hm(bed.started_at)} WIB</dd><dt>LOS</dt><dd>{Math.max(1, Math.ceil((Date.now() - new Date(bed.started_at)) / 86400000))} hari</dd></>}
                {d.type !== 'RI' && <><dt>{d.type === 'IGD' ? 'Waktu Datang' : 'Waktu Daftar'}</dt><dd>{dmy(e.arrival_at)} {hm(e.arrival_at)} WIB</dd>
                  {d.type === 'IGD' && !closed && <><dt>Durasi</dt><dd>{dur(Math.round((Date.now() - new Date(e.arrival_at)) / 60000))}</dd></>}</>}
                <dt>Status</dt><dd><StatusPill s={d.status} label={d.status_label} />{d.state.disposition && <small className="muted"> • {DISPOSITION[d.state.disposition]}</small>}</dd>
              </dl>
            </section>
            <section className="wl-c"><h4><ShieldCheck size={16} /> Penjamin</h4><dl><dt>Jenis</dt><dd><PayerPill code={e.payer_code} label={e.payer} /></dd>{d.type === 'IGD' && e.arrival_source && <><dt>Asal datang</dt><dd>{e.arrival_source}</dd></>}</dl></section>
            <section className="wl-c"><h4><Users size={16} /> Kolaborasi (DPJP / Tim)</h4>
              {dpjp ? <><p className="wl-c-main">{dpjp.nama}</p><small className="muted">Dokter Penanggung Jawab Pelayanan</small></> : <p className="t-warn">DPJP utama belum ditetapkan</p>}
              {activeTeam.filter(t => t !== dpjp).length > 0 && <ul className="wl-mini-team">{activeTeam.filter(t => t !== dpjp).map(t => <li key={t.assignment_id}>{t.nama} <small>{t.care_role || ROLE[t.assignment_role]}</small></li>)}</ul>}
              {d.can?.assign && !closed && <button className="btn sm" onClick={() => setTab('team')}><Stethoscope size={13} /> Kelola penugasan</button>}</section>
            {(d.type === 'IGD' || d.type === 'RI') && <section className="wl-c"><h4>{d.type === 'RI' ? <BedDouble size={16} /> : <MapPin size={16} />} Lokasi / Area</h4>
              {bed ? <dl><dt>Area</dt><dd>{bed.ward}</dd><dt>Bed</dt><dd>{bed.bed}</dd>{bed.isolation && bed.isolation !== 'none' && <><dt>Isolasi</dt><dd className="t-iso">{bed.isolation}</dd></>}</dl> : <p className="muted small">Belum ditempatkan di bed.</p>}</section>}
          </div>
          <section className="wl-c wide">
            <h4><FileText size={16} /> Catatan Terkini {d.state.updated_at && <small className="muted">{hm(d.state.updated_at)} WIB • {d.state.updated_by}</small>}
              {d.can?.status && <button className="icon-btn" onClick={() => setModal({ kind: 'note', note: d.state.note || '' })} aria-label="Ubah catatan"><Pencil size={14} /></button>}</h4>
            <p className={d.state.note ? '' : 'muted small'}>{d.state.note || 'Belum ada catatan ringkas. Dokumentasi klinis lengkap (asesmen, SOAP) berada di modul RME terkait.'}</p>
          </section>
          {d.can?.status && !closed && <div className="wl-actions"><span className="muted small">Ubah status:</span><StatusActions d={d} setStatus={setStatus} setModal={setModal} busy={busy} /></div>}
          {d.type === 'RI' && <p className="muted small">Pindah kamar/bed & pasien pulang diproses di <Link href={`/bed/denah`}>Bed Management › Denah Bed</Link> agar histori bed tetap konsisten.</p>}
        </>}

        {tab === 'team' && <TeamTab d={d} id={id} onDone={done} />}

        {tab === 'hist' && <>
          <h4 className="wl-sec">Riwayat penempatan bed</h4>
          {!d.beds.length ? <p className="muted small">Belum ada penempatan bed.</p> : <ol className="nc-timeline">{d.beds.map(b => <li key={b.assignment_id}><span className="dot" aria-hidden="true" /><div>
            <b>{b.building} Lt {b.level} / {b.ward} / {b.room} / {b.bed}</b> {b.status === 'active' && <StatusPill s="active" label="Aktif" />}
            <div className="muted small">{dmy(b.started_at)} {hm(b.started_at)} → {b.ended_at ? `${dmy(b.ended_at)} ${hm(b.ended_at)}${b.end_reason ? ` • ${b.end_reason}` : ''}` : 'sekarang'}</div></div></li>)}</ol>}
          <h4 className="wl-sec">Riwayat penugasan</h4>
          {!d.team.length ? <p className="muted small">Belum ada penugasan.</p> : <ol className="nc-timeline">{d.team.map(t => <li key={t.assignment_id}><span className="dot" aria-hidden="true" /><div>
            <b>{t.nama}</b> · {ROLE[t.assignment_role]}{t.care_role ? ` (${t.care_role})` : ''}
            <div className="muted small">{dmy(t.valid_from)} {hm(t.valid_from)} → {t.valid_to ? `${dmy(t.valid_to)} ${hm(t.valid_to)}` : 'aktif'} • oleh {t.assigned_by_name || '-'}</div>
            <div className="small">Alasan: {t.reason}{t.end_reason ? ` • Diakhiri: ${t.end_reason}` : ''}</div></div></li>)}</ol>}
          <h4 className="wl-sec">Kunjungan lain pasien</h4>
          {!d.visits.length ? <p className="muted small">Tidak ada kunjungan lain.</p> : <ul className="wl-visits">{d.visits.map(v => <li key={v.encounter_id}><span className="mono">{v.encounter_number}</span><span>{CLASS_NAME[v.encounter_class] || v.encounter_class}{v.clinic ? ` • ${v.clinic}` : ''}</span><span className="muted small">{dmy(v.at)} • {v.status}</span></li>)}</ul>}
          <p className="muted small">Isi rekam medis episode lain memerlukan otorisasi terpisah (BR-05).</p>
        </>}
      </div>

      {modal?.kind === 'note' && <Modal title="Catatan terkini" onClose={() => setModal(null)} footer={<><button className="btn" onClick={() => setModal(null)}>Batal</button><button className="btn primary" onClick={() => setStatus({ note: modal.note }, 'Catatan disimpan')}>Simpan</button></>}>
        <textarea rows={4} maxLength={500} value={modal.note} onChange={ev => setModal({ ...modal, note: ev.target.value })} placeholder="Ringkasan kondisi/label klinis singkat (minimum-necessary)" />
        <p className="muted small">Maks. 500 karakter. Jangan menuliskan diagnosis sensitif yang tidak diperlukan tim.</p></Modal>}
      {modal?.kind === 'finish' && d.type === 'IGD' && <FinishIgd d={d} id={id} setStatus={setStatus} busy={busy} onClose={() => setModal(null)} />}
      {modal?.kind === 'finish' && d.type !== 'IGD' && <Modal title="Rujuk / rawat inap" onClose={() => setModal(null)}
        footer={<><button className="btn" onClick={() => setModal(null)}>Batal</button><button className="btn primary" disabled={!modal.disposition || !!busy} onClick={() => setStatus({ status: modal.status, disposition: modal.disposition }, 'Status diperbarui')}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
        <p className="muted small">Pilih disposisi:</p>
        <div className="bm-choices">{Object.entries(DISPOSITION).filter(([k]) => ['admit', 'refer', 'transfer'].includes(k)).map(([k, l]) =>
          <button key={k} type="button" className={modal.disposition === k ? 'on' : ''} onClick={() => setModal({ ...modal, disposition: k })}>{l}</button>)}</div>
      </Modal>}
    </aside>
  );
}

function StatusActions({ d, setStatus, setModal, busy }) {
  const B = (status, label, primary) => <button key={status} className={`btn sm${primary ? ' primary' : ''}${busy === status ? ' is-busy' : ''}`} disabled={!!busy} aria-busy={busy === status} onClick={() => setStatus({ status }, `Status: ${label}`)}>{busy === status && <Loader2 size={14} className="spin" aria-hidden="true" />}{label}</button>;
  if (d.type === 'IGD') return <>
    {d.status !== 'in_service' && B('in_service', 'Dilayani', d.status === 'waiting')}
    {d.status !== 'monitoring' && B('monitoring', 'Monitoring')}
    <button className="btn sm fi-open" disabled={!!busy} onClick={() => setModal({ kind: 'finish', status: 'finished' })}><CheckCircle2 size={15} aria-hidden="true" /> Selesaikan pelayanan</button></>;
  if (d.type === 'RJ') return <>
    {d.status === 'waiting' && B('called', 'Panggil', true)}
    {['waiting', 'called'].includes(d.status) && B('examining', 'Periksa', d.status === 'called')}
    {['examining', 'called'].includes(d.status) && B('done', 'Selesai', d.status === 'examining')}
    {['examining', 'called'].includes(d.status) && <button className="btn sm" onClick={() => setModal({ kind: 'finish', status: 'referred' })}>Rujuk / Rawat inap</button>}
    {['waiting', 'called'].includes(d.status) && B('cancelled', 'Tidak hadir')}</>;
  return <button className="btn sm" onClick={() => setStatus({ discharge_plan: !d.state.discharge_plan }, d.state.discharge_plan ? 'Rencana pulang dibatalkan' : 'Ditandai rencana pulang')}>{d.state.discharge_plan ? 'Batalkan rencana pulang' : 'Tandai rencana pulang'}</button>;
}

const ROLE_META = {
  PRIMARY_DPJP: { icon: Crown, desc: 'Penanggung jawab utama (1 per episode)' },
  CONSULTANT: { icon: MessagesSquare, desc: 'Dokter yang dimintai konsultasi' },
  ATTENDING: { icon: Stethoscope, desc: 'Dokter yang ikut merawat' },
  PPA: { icon: Users, desc: 'Perawat, bidan, apoteker, gizi, dll.' },
};
const REASON_HINT = ['Jadwal jaga', 'Serah terima shift', 'Permintaan konsul', 'Rujukan internal'];
const CARE_HINT = ['Perawat penanggung jawab', 'Bidan penanggung jawab', 'Apoteker klinis', 'Ahli gizi'];
const END_HINT = ['Pergantian shift', 'Konsul selesai', 'Pindah unit', 'Salah input'];
const Chips = ({ items, onPick }) => <div className="tm-chips">{items.map(x => <button key={x} type="button" onClick={() => onPick(x)}>{x}</button>)}</div>;

/* Tab Kolaborasi (DPJP & tim): kartu DPJP utama, anggota tim aktif, dan formulir penugasan bertahap (peran → tenaga → keterangan opsional). */
function TeamTab({ d, id, onDone }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [opts, setOpts] = useState(null);
  const [end, setEnd] = useState(null);
  const [busy, setBusy] = useState(false);
  const closed = ['finished', 'done', 'cancelled'].includes(d.status);
  const can = d.can?.assign && !closed;
  useEffect(() => {
    if (!f) return;
    setOpts(null);
    const t = setTimeout(() => api(`/api/rme/providers?kind=${f.assignment_role === 'PPA' ? 'ppa' : 'doctor'}&q=${encodeURIComponent(f.search || '')}`, 'GET', undefined, { background: true }).then(setOpts).catch(() => setOpts([])), 250);
    return () => clearTimeout(t);
  }, [f?.assignment_role, f?.search]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = d.team.filter(t => !t.valid_to);
  const dpjp = active.find(t => t.assignment_role === 'PRIMARY_DPJP');
  const others = active.filter(t => t !== dpjp);
  const open = role => setF({ assignment_role: role || (dpjp ? 'CONSULTANT' : 'PRIMARY_DPJP'), sel: null, search: '', care_role: '', reason: '' });
  async function save() {
    setBusy(true);
    try {
      await api(`/api/rme/encounters/${id}/assignments`, 'POST', { assignment_role: f.assignment_role, user_id: f.sel.id, care_role: f.care_role, reason: f.reason });
      onDone(`${f.sel.nama} ditetapkan sebagai ${ROLE[f.assignment_role]}`); setF(null);
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  async function stop() {
    setBusy(true);
    try { await api(`/api/rme/assignments/${end.assignment_id}`, 'PATCH', { reason: end.reason }); onDone('Penugasan diakhiri'); setEnd(null); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(false);
  }
  const since = t => `Sejak ${dmy(t.valid_from)} ${hm(t.valid_from)}`;
  const EndBtn = ({ t }) => can && <button className="icon-btn tm-end" title="Akhiri penugasan" aria-label={`Akhiri penugasan ${t.nama}`} onClick={() => setEnd({ ...t, reason: '' })}><UserMinus size={16} /></button>;

  if (f) {
    const replacing = f.assignment_role === 'PRIMARY_DPJP' && dpjp;
    return <section className="tm-form" aria-label="Penugasan baru">
      <header className="tm-fh"><b><Stethoscope size={17} /> Penugasan baru</b><button className="icon-btn" aria-label="Batal" title="Batal" onClick={() => setF(null)}><X size={16} /></button></header>
      <div className="tm-step"><span className="tm-n">1</span><b>Pilih peran</b></div>
      <div className="tm-roles" role="radiogroup" aria-label="Peran penugasan">{Object.entries(ROLE).map(([k, l]) => {
        const M = ROLE_META[k]; const I = M.icon;
        return <button key={k} type="button" role="radio" aria-checked={f.assignment_role === k} className={f.assignment_role === k ? 'on' : ''} onClick={() => setF({ ...f, assignment_role: k, sel: k === 'PPA' || f.assignment_role === 'PPA' ? null : f.sel })}>
          <span className="tm-ri"><I size={18} /></span><span><b>{l}</b><small>{M.desc}</small></span>{f.assignment_role === k && <Check size={16} className="tm-ok" />}</button>;
      })}</div>
      {replacing && <p className="tm-note"><Info size={15} /> DPJP utama saat ini (<b>{dpjp.nama}</b>) akan otomatis diakhiri dan digantikan. Histori tetap tersimpan.</p>}

      <div className="tm-step"><span className="tm-n">2</span><b>Pilih {f.assignment_role === 'PPA' ? 'tenaga kesehatan' : 'dokter'}</b></div>
      {f.sel ? <div className="tm-picked">
        <Avatar user={f.sel} size={40} /><span><b>{f.sel.nama}</b><small>{f.sel.group_name}</small></span>
        <button type="button" className="btn sm" onClick={() => setF({ ...f, sel: null })}>Ganti</button></div>
        : <>
          <div className="tm-search"><Search size={16} aria-hidden="true" /><input value={f.search} onChange={ev => setF({ ...f, search: ev.target.value })} placeholder="Ketik nama untuk mencari…" autoComplete="off" aria-label="Cari nama" autoFocus /></div>
          <div className="tm-list" role="listbox" aria-label="Hasil pencarian">
            {opts === null ? <p className="tm-empty">Memuat…</p> : !opts.length ? <p className="tm-empty">Tidak ada nama yang cocok.</p>
              : opts.map(o => {
                const taken = active.some(t => t.user_id === o.id && t.assignment_role === f.assignment_role);
                return <button key={o.id} type="button" role="option" aria-selected="false" disabled={taken} onClick={() => setF({ ...f, sel: o })}>
                  <Avatar user={o} size={34} /><span><b>{o.nama}</b><small>{taken ? `Sudah ${ROLE[f.assignment_role]}` : o.group_name}</small></span><ChevronRight size={16} className="tm-go" /></button>;
              })}
          </div></>}

      <div className="tm-step"><span className="tm-n">3</span><b>Keterangan</b> <span className="tm-opt">opsional</span></div>
      {f.assignment_role === 'PPA' && <div className="tm-field">
        <label htmlFor="tm-cr">Peran dalam tim</label>
        <input id="tm-cr" value={f.care_role} maxLength={60} onChange={ev => setF({ ...f, care_role: ev.target.value })} placeholder="mis. Perawat penanggung jawab" />
        <Chips items={CARE_HINT} onPick={x => setF({ ...f, care_role: x })} /></div>}
      <div className="tm-field">
        <label htmlFor="tm-rs">Alasan / dasar penugasan</label>
        <input id="tm-rs" value={f.reason} maxLength={300} onChange={ev => setF({ ...f, reason: ev.target.value })} placeholder="Boleh dikosongkan" />
        <Chips items={REASON_HINT} onPick={x => setF({ ...f, reason: x })} /></div>

      <div className="tm-bar">
        <span className="tm-sum">{f.sel ? <><b>{f.sel.nama}</b> → {ROLE[f.assignment_role]}</> : 'Belum ada nama dipilih'}</span>
        <button className="btn" onClick={() => setF(null)}>Batal</button>
        <button className="btn primary" disabled={!f.sel || busy} onClick={save}><Check size={15} /> {busy ? 'Menyimpan…' : 'Simpan'}</button>
      </div>
    </section>;
  }

  return <div className="tm">
    {dpjp ? <div className="tm-dpjp">
      <Avatar user={{ ...dpjp, id: dpjp.user_id }} size={52} />
      <div className="tm-who"><span className="tm-tag"><Crown size={12} /> DPJP Utama</span><b>{dpjp.nama}</b><small>{dpjp.group_name} · {since(dpjp)}</small>{dpjp.reason && <small className="tm-why">{dpjp.reason}</small>}</div>
      {can && <button className="btn sm" onClick={() => open('PRIMARY_DPJP')}>Ganti</button>}
      <EndBtn t={dpjp} />
    </div> : <div className="tm-blank">
      <span className="tm-ri"><Crown size={20} /></span>
      <div><b>Belum ada DPJP utama</b><small>Tetapkan dokter penanggung jawab pelayanan untuk episode ini.</small></div>
      {can && <button className="btn primary sm" onClick={() => open('PRIMARY_DPJP')}><Plus size={14} /> Tetapkan DPJP</button>}
    </div>}

    <div className="tm-head"><b>Anggota tim</b><span className="tm-count">{others.length}</span>
      {can && <button className="btn sm" onClick={() => open(dpjp ? 'CONSULTANT' : 'PRIMARY_DPJP')}><Plus size={14} /> Tambah penugasan</button>}</div>
    {!others.length ? <p className="tm-empty">Belum ada konsulen, dokter pendamping, atau PPA.</p>
      : <ul className="tm-team">{others.map(t => {
        const I = ROLE_META[t.assignment_role]?.icon || UserRound;
        return <li key={t.assignment_id}>
          <Avatar user={{ ...t, id: t.user_id }} size={40} />
          <div className="tm-who"><b>{t.nama}</b>
            <span className={`tm-role r-${t.assignment_role}`}><I size={12} /> {ROLE[t.assignment_role]}{t.care_role ? ` · ${t.care_role}` : ''}</span>
            <small>{t.group_name} · {since(t)}{t.reason ? ` · ${t.reason}` : ''}</small></div>
          <EndBtn t={t} />
        </li>;
      })}</ul>}
    {closed && <p className="tm-empty">Episode sudah selesai — penugasan tidak dapat diubah.</p>}

    {end && <Modal title="Akhiri penugasan" onClose={() => setEnd(null)} footer={<><button className="btn" onClick={() => setEnd(null)}>Batal</button><button className="btn danger" disabled={busy} onClick={stop}><UserMinus size={15} /> Akhiri</button></>}>
      <div className="tm-picked"><Avatar user={{ ...end, id: end.user_id }} size={40} /><span><b>{end.nama}</b><small>{ROLE[end.assignment_role]}</small></span></div>
      <div className="tm-field"><label htmlFor="tm-er">Alasan <span className="tm-opt">opsional</span></label>
        <input id="tm-er" value={end.reason} maxLength={300} onChange={ev => setEnd({ ...end, reason: ev.target.value })} placeholder="Boleh dikosongkan" />
        <Chips items={END_HINT} onPick={x => setEnd({ ...end, reason: x })} /></div>
      <p className="muted small">Penugasan tidak dihapus; waktu berakhir & alasan disimpan sebagai histori.</p></Modal>}
  </div>;
}

/* ---------- Dialog Selesaikan pelayanan IGD (v0.66.1): disposisi bergambar, kelengkapan dinamis, status bed, umpan balik simpan ---------- */
const DISPO_UI = {
  discharge: [Home, 'Pasien pulang ke rumah', 'ok'], admit: [BedDouble, 'Lanjut rawat inap — butuh bed teralokasi', 'brand'], refer: [Send, 'Dirujuk ke fasilitas lain', 'brand'],
  transfer: [Repeat, 'Pindah ke unit layanan lain', 'brand'], aps: [LogOut, 'Pulang atas permintaan sendiri', 'warn'], deceased: [HeartCrack, 'Pasien meninggal dunia', 'dark'],
};
const losText = m => (m < 60 ? `${m} menit` : `${Math.floor(m / 60)} jam ${m % 60} menit`);
function FinishIgd({ d, id, setStatus, busy, onClose }) {
  const me = useMe();
  const [chk, setChk] = useState(null);
  const [disp, setDisp] = useState('');
  const [note, setNote] = useState('');
  const [death, setDeath] = useState({ at: '', cause: '' });
  const [assume, setAssume] = useState(false);
  const [ack, setAck] = useState(false);
  const [ok, setOk] = useState(null);
  const [now, setNow] = useState(() => Date.now());
  const load = useCallback(() => api(`/api/rme/encounters/${id}/status`, 'GET', undefined, { background: true }).then(setChk).catch(() => setChk({ items: [], info: [], bed: null })), [id]);
  useEffect(() => { load(); }, [load]);
  // segarkan saat kembali dari tab EHR (setelah melengkapi data) + jam LOS berjalan
  useEffect(() => { const f = () => !document.hidden && load(); document.addEventListener('visibilitychange', f); const t = setInterval(() => setNow(Date.now()), 30000); return () => { document.removeEventListener('visibilitychange', f); clearInterval(t); }; }, [load]);
  const arrival = chk?.arrival_at || d.encounter.arrival_at;
  const los = arrival ? Math.max(0, Math.round((now - new Date(arrival)) / 60000)) : null;
  const items = chk?.items || [];
  const miss = items.filter(i => !i.ok);
  const needBed = disp === 'admit' && !chk?.bed;
  const needAck = miss.length > 0 && disp && disp !== 'deceased';
  const needDeath = disp === 'deceased' && (!death.at || death.cause.trim().length < 3);
  const noDpjp = !!chk && items.some(i => i.key === 'dpjp' && !i.ok);
  const isDoc = /^DOKTER/.test(me?.group_kode || '');
  const can = disp && !needBed && !needDeath && (!noDpjp || assume) && (!needAck || ack) && !busy && chk;
  const label = disp ? DISPOSITION[disp] : '';
  async function submit() {
    if (!can) return;
    const body = { status: 'finished', disposition: disp }; if (note.trim()) body.note = note.trim();
    if (noDpjp && assume) body.assume_dpjp = true;
    if (disp === 'deceased') Object.assign(body, { death_at: new Date(death.at).toISOString(), death_cause: death.cause.trim() });
    if (await setStatus(body, `Pelayanan IGD selesai · ${label}`, { keep: true })) setOk({ disp, los });
  }
  if (ok) return <Modal title="Pelayanan IGD selesai" onClose={onClose} footer={<><Link className="btn" href={`/rme/ehr/${id}`}><FileHeart size={15} aria-hidden="true" /> Buka RME</Link><button className="btn primary" onClick={onClose}>Selesai</button></>}>
    <div className="fi-done" role="status"><span className="fi-done-ic"><Check size={30} aria-hidden="true" /></span><b>{d.patient.name}</b>
      <span>Disposisi <strong>{DISPOSITION[ok.disp]}</strong>{ok.los != null ? ` · lama di IGD ${losText(ok.los)}` : ''}</span>
      {ok.disp === 'discharge' && <small>Lanjutkan resume medis & resep pulang di RME bila belum.</small>}
      {ok.disp === 'refer' && <small>Lengkapi surat rujukan di RME pasien.</small>}</div>
  </Modal>;
  return <Modal title="Selesaikan pelayanan IGD" onClose={busy ? () => {} : onClose} wide
    footer={<><button className="btn" onClick={onClose} disabled={!!busy}>Batal</button>
      <button className={`btn ${disp === 'deceased' ? 'dark' : 'primary'} fi-go`} disabled={!can} onClick={submit} aria-busy={!!busy}>
        {busy ? <><Loader2 size={16} className="spin" aria-hidden="true" /> Menyimpan…</> : disp ? <><CheckCircle2 size={16} aria-hidden="true" /> Selesaikan · {label}</> : 'Pilih disposisi dulu'}</button></>}>
    <div className="fi-head">
      <div><b>{d.patient.name}</b><small>{d.patient.mrn} · {d.encounter.encounter_number}</small></div>
      <span className={`fi-los${los > 360 ? ' long' : ''}`} title="Lama di IGD sejak kedatangan"><Clock size={14} aria-hidden="true" />{los != null ? losText(los) : '—'}</span>
      {d.encounter.esi ? <span className={`wl-badge esi-${d.encounter.esi}`}>ESI {d.encounter.esi}</span> : <span className="wl-badge esi-0">Belum triase</span>}
    </div>
    <h4 className="fi-h">1 · Disposisi pasien</h4>
    <div className="fi-dispo" role="radiogroup" aria-label="Disposisi">{Object.entries(DISPOSITION).map(([k, l]) => { const [I, desc, tone] = DISPO_UI[k] || [Check, '', 'brand'];
      const bedWarn = k === 'admit' && chk && !chk.bed;
      return <button key={k} type="button" role="radio" aria-checked={disp === k} className={`fi-opt t-${tone}${disp === k ? ' on' : ''}`} onClick={() => { setDisp(k); setAck(false); }}>
        <span className="fi-opt-ic" aria-hidden="true"><I size={18} /></span><span><b>{l}</b><small>{k === 'admit' && chk?.bed ? `Bed siap: ${chk.bed.ward} · ${chk.bed.bed}` : desc}</small>{bedWarn && <em className="fi-tag">bed belum ada</em>}</span>{disp === k && <Check size={16} className="fi-tick" aria-hidden="true" />}</button>; })}</div>
    {needBed && <div className="fi-call warn"><BedDouble size={16} aria-hidden="true" /><span>Rawat inap baru bisa dicatat setelah bed dialokasikan.</span><Link className="btn sm" href={`/bed/permintaan?encounter=${id}`}>Buat permintaan bed</Link></div>}
    {disp === 'deceased' && <div className="fi-call dark"><HeartCrack size={16} aria-hidden="true" /><span>Data pasien akan ditandai meninggal dunia dan pendaftaran baru diblokir. Catat surat keterangan kematian di RME.</span></div>}
    {disp === 'deceased' && <div className="form-grid g3">
      <label>Waktu kematian<input type="datetime-local" value={death.at} onChange={e => setDeath(v => ({ ...v, at: e.target.value }))} required /></label>
      <label className="span2">Sebab kematian (sebab langsung)<input value={death.cause} onChange={e => setDeath(v => ({ ...v, cause: e.target.value }))} placeholder="mis. Henti jantung e.c. infark miokard akut" required /></label>
    </div>}
    <h4 className="fi-h">2 · Kelengkapan rekam medis {chk && <em className={miss.length ? 'warn' : 'ok'}>{items.length - miss.length}/{items.length}</em>}
      <button type="button" className="fi-refresh" onClick={load} aria-label="Periksa ulang kelengkapan" title="Periksa ulang"><Repeat size={13} /></button></h4>
    {!chk ? <div className="fi-skel"><span /><span /><span /></div> : <ul className="fi-list">{items.map(i => <li key={i.key} className={i.ok ? 'ok' : 'no'}>
      <span className="fi-li-ic" aria-hidden="true">{i.ok ? <Check size={14} /> : <AlertTriangle size={14} />}</span><span><b>{i.label}</b><small>{i.hint}</small></span>
      {!i.ok && i.tab && <Link className="fi-fix" href={`/rme/ehr/${id}#${i.tab}`} target="_blank">Lengkapi</Link>}</li>)}</ul>}
    {chk?.info?.length > 0 && <ul className="fi-info">{chk.info.map(t => <li key={t}>{t}</li>)}</ul>}
    {noDpjp && disp && (isDoc ? <label className="fi-ack"><input type="checkbox" checked={assume} onChange={e => setAssume(e.target.checked)} /> <span>DPJP utama belum ditetapkan. Saya DPJP utama pasien ini (dicatat di tim asuhan).</span></label>
      : <div className="fi-call warn"><AlertTriangle size={16} aria-hidden="true" /><span>DPJP utama wajib ditetapkan (tab Kolaborasi) sebelum pelayanan IGD diselesaikan.</span></div>)}
    {needAck && <label className="fi-ack"><input type="checkbox" checked={ack} onChange={e => setAck(e.target.checked)} /> <span>{miss.length} item belum lengkap. Saya tetap menyelesaikan pelayanan dan akan melengkapinya kemudian.</span></label>}
    <h4 className="fi-h">3 · Catatan serah terima <small>(opsional)</small></h4>
    <textarea rows={2} maxLength={500} value={note} onChange={e => setNote(e.target.value)} placeholder="mis. kondisi saat pulang, instruksi kontrol, ruangan tujuan" onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit(); }} />
  </Modal>;
}
