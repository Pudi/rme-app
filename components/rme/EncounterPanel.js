'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BedDouble, ClipboardList, FileHeart, FileText, MapPin, Pencil, Plus, ShieldAlert, ShieldCheck, Stethoscope, UserMinus, UserRound, Users, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { StatusPill, ESI_NAME, PayerPill, DISPOSITION, ROLE, hm, dmy, dur } from './common';

const CLASS_NAME = { EMER: 'IGD', AMB: 'Rawat Jalan', IMP: 'Rawat Inap' };
/* Panel detail episode (7.5): konteks episode aktif, DPJP & tim, penempatan bed, riwayat. Setiap pembukaan diaudit server. */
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
  const done = msg => { toast(msg); setModal(null); load(); onChanged?.(); };
  async function setStatus(body, msg) {
    try { await api(`/api/rme/encounters/${id}/status`, 'POST', { ...body, version: d.state.version }); done(msg); }
    catch (e) { toast('Gagal', e.message, 'danger'); if (e.status === 409) load(); }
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
  const badge = d.type === 'IGD' ? (e.esi ? <span className={`wl-badge esi-${e.esi}`}>ESI Level {e.esi}</span> : <span className="wl-badge esi-0">Belum triase</span>)
    : <span className={`wl-badge b-${d.type}`}>{d.type === 'RI' ? 'Rawat Inap' : 'Rawat Jalan'}</span>;
  const closed = ['finished', 'done', 'cancelled'].includes(d.status);
  return (
    <aside ref={ref} className={`wl-panel${standalone ? ' standalone' : ''}`} aria-label={`Detail ${p.name}`}>
      {d.access.via === 'break_glass' && <div className="wl-bg-live"><ShieldAlert size={16} /> Akses darurat (Break Glass) aktif s.d. {hm(d.access.expires_at)} WIB — seluruh aktivitas dicatat & direview.
        <button className="btn sm" onClick={async () => { await api(`/api/rme/break-glass/${d.access.session_id}`, 'POST', { action: 'revoke' }); toast('Sesi akses darurat diakhiri'); onClose?.(); }}>Akhiri sesi</button></div>}
      <header className="wl-p-h">
        <span className="wl-p-av" aria-hidden="true"><UserRound size={30} /></span>
        <div className="wl-p-id"><h3>{p.name}</h3><p>{p.mrn ? `RM ${p.mrn}` : 'Identitas sementara'} <span>{p.sex} / {p.age ?? '-'} th</span> <span>{dmy(p.birth_date)}</span></p></div>
        {badge}
        <Link href={`/rme/ehr/${id}`} className="btn primary sm wl-ehr-btn"><FileHeart size={15} /> Buka EHR</Link>
        {onClose && <button className="icon-btn" onClick={onClose} aria-label="Tutup panel"><X size={18} /></button>}
      </header>
      <nav className="wl-tabs" role="tablist">
        {[['sum', 'Ringkasan'], ['team', `Tim & DPJP (${activeTeam.length})`], ['hist', 'Riwayat']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}
      </nav>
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
            <section className="wl-c"><h4><Users size={16} /> DPJP / Tim</h4>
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
          {d.can?.status && !closed && <div className="wl-actions"><span className="muted small">Ubah status:</span><StatusActions d={d} setStatus={setStatus} setModal={setModal} /></div>}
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
      {modal?.kind === 'finish' && <Modal title={d.type === 'IGD' ? 'Selesaikan pelayanan IGD' : 'Rujuk / rawat inap'} onClose={() => setModal(null)}
        footer={<><button className="btn" onClick={() => setModal(null)}>Batal</button><button className="btn primary" disabled={!modal.disposition} onClick={() => setStatus({ status: modal.status, disposition: modal.disposition }, 'Status diperbarui')}>Simpan</button></>}>
        <p className="muted small">Pilih disposisi:</p>
        <div className="bm-choices">{Object.entries(DISPOSITION).filter(([k]) => d.type === 'IGD' || ['admit', 'refer', 'transfer'].includes(k)).map(([k, l]) =>
          <button key={k} type="button" className={modal.disposition === k ? 'on' : ''} onClick={() => setModal({ ...modal, disposition: k })}>{l}</button>)}</div>
        {modal.disposition === 'admit' && d.type === 'IGD' && <p className="nc-callout warn small">Rawat inap dicatat setelah bed dialokasikan lewat <Link href={`/bed/permintaan?encounter=${id}`}>Permintaan Bed</Link>.</p>}
      </Modal>}
    </aside>
  );
}

function StatusActions({ d, setStatus, setModal }) {
  const B = (status, label, primary) => <button key={status} className={`btn sm${primary ? ' primary' : ''}`} onClick={() => setStatus({ status }, `Status: ${label}`)}>{label}</button>;
  if (d.type === 'IGD') return <>
    {d.status !== 'in_service' && B('in_service', 'Dilayani', d.status === 'waiting')}
    {d.status !== 'monitoring' && B('monitoring', 'Monitoring')}
    <button className="btn sm" onClick={() => setModal({ kind: 'finish', status: 'finished' })}>Selesai & disposisi</button></>;
  if (d.type === 'RJ') return <>
    {d.status === 'waiting' && B('called', 'Panggil', true)}
    {['waiting', 'called'].includes(d.status) && B('examining', 'Periksa', d.status === 'called')}
    {['examining', 'called'].includes(d.status) && B('done', 'Selesai', d.status === 'examining')}
    {['examining', 'called'].includes(d.status) && <button className="btn sm" onClick={() => setModal({ kind: 'finish', status: 'referred' })}>Rujuk / Rawat inap</button>}
    {['waiting', 'called'].includes(d.status) && B('cancelled', 'Tidak hadir')}</>;
  return <button className="btn sm" onClick={() => setStatus({ discharge_plan: !d.state.discharge_plan }, d.state.discharge_plan ? 'Rencana pulang dibatalkan' : 'Ditandai rencana pulang')}>{d.state.discharge_plan ? 'Batalkan rencana pulang' : 'Tandai rencana pulang'}</button>;
}

function TeamTab({ d, id, onDone }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [opts, setOpts] = useState([]);
  const [end, setEnd] = useState(null);
  const closed = ['finished', 'done', 'cancelled'].includes(d.status);
  useEffect(() => {
    if (!f) return;
    const t = setTimeout(() => api(`/api/rme/providers?kind=${f.assignment_role === 'PPA' ? 'ppa' : 'doctor'}&q=${encodeURIComponent(f.search || '')}`, 'GET', undefined, { background: true }).then(setOpts).catch(() => setOpts([])), 250);
    return () => clearTimeout(t);
  }, [f?.assignment_role, f?.search]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    try { await api(`/api/rme/encounters/${id}/assignments`, 'POST', f); onDone('Penugasan disimpan'); setF(null); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function stop() {
    try { await api(`/api/rme/assignments/${end.assignment_id}`, 'PATCH', { reason: end.reason }); onDone('Penugasan diakhiri'); setEnd(null); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const active = d.team.filter(t => !t.valid_to);
  return <>
    {!active.length && <p className="muted">Belum ada DPJP atau anggota tim yang ditetapkan untuk episode ini.</p>}
    <ul className="wl-team">{active.map(t => (
      <li key={t.assignment_id} className={t.assignment_role === 'PRIMARY_DPJP' ? 'dpjp' : ''}>
        <span className="wl-av"><UserRound size={16} /></span>
        <div><b>{t.nama}</b><small>{ROLE[t.assignment_role]}{t.care_role ? ` • ${t.care_role}` : ''} • {t.group_name}</small><small className="muted">Sejak {dmy(t.valid_from)} {hm(t.valid_from)} • {t.reason}</small></div>
        {d.can?.assign && !closed && <button className="icon-btn" title="Akhiri penugasan" aria-label={`Akhiri penugasan ${t.nama}`} onClick={() => setEnd({ ...t, reason: '' })}><UserMinus size={15} /></button>}
      </li>))}</ul>
    {d.can?.assign && !closed && !f && <div className="row"><button className="btn primary sm" onClick={() => setF({ assignment_role: active.some(t => t.assignment_role === 'PRIMARY_DPJP') ? 'CONSULTANT' : 'PRIMARY_DPJP', user_id: null, search: '', care_role: '', reason: '' })}><Plus size={14} /> Tambah penugasan</button></div>}
    {f && <section className="wl-c wide wl-assign">
      <h4><Stethoscope size={16} /> Penugasan baru</h4>
      <label>Peran</label>
      <div className="bm-choices">{Object.entries(ROLE).map(([k, l]) => <button key={k} type="button" className={f.assignment_role === k ? 'on' : ''} onClick={() => setF({ ...f, assignment_role: k, user_id: null })}>{l}</button>)}</div>
      {f.assignment_role === 'PRIMARY_DPJP' && active.some(t => t.assignment_role === 'PRIMARY_DPJP') && <p className="nc-callout warn small">DPJP utama saat ini akan diakhiri dan digantikan (histori tetap tersimpan).</p>}
      <label htmlFor="wl-prov">{f.assignment_role === 'PPA' ? 'Tenaga kesehatan' : 'Dokter'}</label>
      <input id="wl-prov" value={f.search} onChange={ev => setF({ ...f, search: ev.target.value, user_id: null })} placeholder="Cari nama…" autoComplete="off" />
      <div className="wl-opts">{opts.map(o => <button key={o.id} type="button" className={f.user_id === o.id ? 'on' : ''} onClick={() => setF({ ...f, user_id: o.id, search: o.nama })}>{o.nama} <small>{o.group_name}</small></button>)}
        {!opts.length && <span className="muted small">Tidak ada hasil.</span>}</div>
      {f.assignment_role === 'PPA' && <><label htmlFor="wl-cr">Peran dalam tim</label><input id="wl-cr" value={f.care_role} onChange={ev => setF({ ...f, care_role: ev.target.value })} placeholder="mis. Perawat penanggung jawab, Ahli gizi" /></>}
      <label htmlFor="wl-rs">Alasan / dasar penugasan *</label>
      <input id="wl-rs" value={f.reason} onChange={ev => setF({ ...f, reason: ev.target.value })} placeholder="mis. Jadwal jaga, serah terima shift, permintaan konsul" />
      <div className="row"><button className="btn" onClick={() => setF(null)}>Batal</button><button className="btn primary" disabled={!f.user_id || f.reason.trim().length < 5} onClick={save}>Simpan penugasan</button></div>
    </section>}
    {end && <Modal title={`Akhiri penugasan ${end.nama}`} onClose={() => setEnd(null)} footer={<><button className="btn" onClick={() => setEnd(null)}>Batal</button><button className="btn danger" disabled={end.reason.trim().length < 5} onClick={stop}>Akhiri</button></>}>
      <label htmlFor="wl-er">Alasan *</label><input id="wl-er" value={end.reason} onChange={ev => setEnd({ ...end, reason: ev.target.value })} placeholder="mis. Pergantian shift, konsul selesai" />
      <p className="muted small">Penugasan tidak dihapus; waktu berakhir & alasan disimpan sebagai histori.</p></Modal>}
  </>;
}
