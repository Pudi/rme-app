'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Ambulance, CalendarClock, Clock3, FileCheck2, Link2, MonitorSmartphone, MoreVertical, Printer, RefreshCw, Search, Tag, User, UserCheck, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { ageOf } from '@/lib/nik';
import { Modal, useToast } from '../ui';
import { SS_LABEL, openPrint, useRegMaster } from './common';
import { LINE_LABEL, SepDialog, SkdpDialog, SwitchIgdDialog, printWithNotice } from './AdmissionTools';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { rm7 } from '@/lib/mrn';

/* Triase Emergency Severity Index (ESI) — label & warna konsisten di seluruh IGD */
export const ESI = {
  1: { label: 'Resusitasi', hint: 'Mengancam nyawa, perlu intervensi segera' },
  2: { label: 'Emergensi', hint: 'Risiko tinggi / nyeri berat / gangguan kesadaran' },
  3: { label: 'Urgen', hint: 'Stabil, butuh ≥ 2 sumber daya' },
  4: { label: 'Kurang urgen', hint: 'Stabil, butuh 1 sumber daya' },
  5: { label: 'Tidak urgen', hint: 'Stabil, tanpa kebutuhan sumber daya' },
};
export const EsiChip = ({ level, onClick }) => {
  const El = onClick ? 'button' : 'span';
  return <El type={onClick ? 'button' : undefined} onClick={onClick} className={`esi-chip esi-${level || 0}`} title={level ? `ESI ${level} — ${ESI[level].label}` : 'Belum ditriase'}>
    {level ? `ESI Level ${level}` : 'Belum triase'}</El>;
};

const when = s => {
  const d = new Date(s); const o = { timeZone: 'Asia/Jakarta' };
  return `${d.toLocaleDateString('id-ID', { ...o, weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })} · ${d.toLocaleTimeString('id-ID', { ...o, hour: '2-digit', minute: '2-digit' })}`;
};
const ago = s => { const m = Math.max(0, Math.round((Date.now() - new Date(s)) / 60000)); return m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} j ${m % 60} mnt lalu` : ''; };
const payerKind = (c, g) => (g === 'jkn' || c === 'BPJS' ? 'bpjs' : c === 'UMUM' ? 'umum' : 'lain');
// Status antrean (mode loket) — ringkasan & label
const QS = { waiting: 'Menunggu', called: 'Dipanggil', serving: 'Dilayani', done: 'Selesai', skipped: 'Dilewati' };
const VISIT = { outpatient: 'Rawat Jalan', control: 'Kontrol', emergency: 'IGD', inpatient: 'Rawat Inap', other: 'Lainnya' };
// Kanal pendaftaran mandiri (kiosk/web/mobile): tampil di Loket Admisi untuk verifikasi identitas & check-in
const SELF = { kiosk: 'Kiosk', web: 'Web', mobile: 'Mobile' };
const LOKET_CHANNELS = 'admission_desk,kiosk,web,mobile';
const jktDate = (add = 0) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date(Date.now() + add * 86400000));
const fmtDay = d => new Date(`${d}T00:00:00`).toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long' });
const queueKey = n => { const m = String(n || '').match(/^([A-Z]+)-(\d+)$/); return m ? [m[1], Number(m[2])] : ['~', 9999]; };

/* Daftar kunjungan hari ini berbentuk kartu pasien.
   mode 'igd'  : ringkasan & filter triase ESI, urut prioritas triase, cetak gelang
   mode 'loket': ringkasan & filter status antrean, filter poli, urut nomor antrean, cetak bukti */
export default function IgdList({ tick, canWrite, mode = 'igd' }) {
  const igd = mode === 'igd';
  const [poli, setPoli] = useState('');
  const toast = useToast();
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [lv, setLv] = useState('all');
  const [sort, setSort] = useState('time');
  const [triage, setTriage] = useState(null);
  const [cancel, setCancel] = useState(null);
  const [reason, setReason] = useState('');
  const [menu, setMenu] = useState(null);
  const [dlg, setDlg] = useState(null); // { kind: 'sep'|'skdp'|'igd', r }
  const [date, setDate] = useState(() => jktDate());
  const [src, setSrc] = useState('all');
  const [checkin, setCheckin] = useState(null); const [idOk, setIdOk] = useState(false);
  const today = jktDate();
  const master = useRegMaster();
  const load = useCallback(() => api(`/api/reg/registrations?channel=${igd ? 'igd_desk' : LOKET_CHANNELS}${igd ? '' : `&date=${date}`}`, 'GET', undefined, { background: true }).then(setD).catch(() => {}), [igd, date]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 30000); return () => clearInterval(t); }, [load, tick]);
  useRealtime(['worklist', 'queue'], () => load(), { wait: 800 });
  useEffect(() => { if (!menu) return; const h = () => setMenu(null); document.addEventListener('click', h); return () => document.removeEventListener('click', h); }, [menu]);

  const isSelf = r => !!SELF[r.registration_channel];
  const srcOk = r => src === 'all' || (src === 'self' ? isSelf(r) : !isSelf(r));
  const srcCount = useMemo(() => { const x = (d?.rows || []).filter(r => r.registration_status !== 'cancelled'); return { all: x.length, self: x.filter(isSelf).length, desk: x.filter(r => !isSelf(r)).length, pending: x.filter(r => isSelf(r) && !r.arrival_at).length }; }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  const active = (d?.rows || []).filter(r => r.registration_status !== 'cancelled' && srcOk(r));
  const keyOf = r => (igd ? String(r.triage_level || 0) : (r.queue_status || 'waiting'));
  const counts = useMemo(() => active.filter(r => !poli || r.clinic_name === poli).reduce((a, r) => { a[keyOf(r)] = (a[keyOf(r)] || 0) + 1; return a; }, {}), [active, poli]); // eslint-disable-line react-hooks/exhaustive-deps
  const clinics = useMemo(() => [...new Set((d?.rows || []).map(r => r.clinic_name).filter(Boolean))].sort(), [d]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    let x = (d?.rows || []).filter(r => srcOk(r) && (lv === 'all' || (r.registration_status !== 'cancelled' && keyOf(r) === lv)) && (!poli || r.clinic_name === poli)
      && (!s || [r.full_name, r.mrn, r.temp_id, r.encounter_number, r.registration_number, r.queue_number].some(v => v?.toLowerCase().includes(s))));
    if (sort === 'esi') x = [...x].sort((a, b) => (a.triage_level || 9) - (b.triage_level || 9) || new Date(a.created_at) - new Date(b.created_at));
    if (sort === 'queue') x = [...x].sort((a, b) => { const [pa, na] = queueKey(a.queue_number); const [pb, nb] = queueKey(b.queue_number); return pa.localeCompare(pb) || na - nb; });
    return x;
  }, [d, q, lv, sort, poli, src]); // eslint-disable-line react-hooks/exhaustive-deps

  async function doCheckin() {
    try { await api(`/api/reg/registrations/${checkin.registration_id}`, 'POST', { action: 'checkin', identity_verified: true }); toast('Check-in berhasil', `${checkin.full_name} · ${checkin.queue_number || ''}`); setCheckin(null); setIdOk(false); load(); }
    catch (e) { toast('Gagal check-in', e.message, 'danger'); }
  }

  async function setLevel(level) {
    try { await api(`/api/reg/registrations/${triage.registration_id}`, 'POST', { action: 'triage', level }); toast(`Triase ESI ${level}`, triage.full_name); setTriage(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function doCancel() {
    try { await api(`/api/reg/registrations/${cancel.registration_id}`, 'POST', { action: 'cancel', reason }); toast('Kunjungan dibatalkan', cancel.encounter_number); setCancel(null); setReason(''); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  if (!d) return null;
  return (
    <section className="rg-card igd-list">
      <header className="igd-list-head">
        <div><h3>{igd ? 'Kunjungan IGD hari ini' : date === today ? 'Pendaftaran hari ini' : `Pendaftaran ${fmtDay(date)}`}</h3><span className="muted small">{active.length} pasien aktif{d.rows.filter(srcOk).length > active.length ? ` · ${d.rows.filter(srcOk).length - active.length} dibatalkan` : ''}{!igd && srcCount.pending > 0 && date === today ? ` · ${srcCount.pending} mandiri belum check-in` : ''}</span></div>
        <button className="btn sm" onClick={load}><RefreshCw size={14} /> Muat ulang</button>
      </header>

      {!igd && <div className="lk-bar">
        <div className="lk-days" role="group" aria-label="Tanggal layanan">
          {[['Hari ini', 0], ['Besok', 1], ['Lusa', 2]].map(([l, n]) => <button key={n} type="button" className={date === jktDate(n) ? 'on' : ''} aria-pressed={date === jktDate(n)} onClick={() => setDate(jktDate(n))}>{l}</button>)}
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Pilih tanggal layanan" />
        </div>
        <div className="seg lk-src" role="tablist" aria-label="Sumber pendaftaran">
          {[['all', 'Semua', srcCount.all], ['desk', 'Loket', srcCount.desk], ['self', 'Mandiri', srcCount.self]].map(([k, l, n]) => <button key={k} role="tab" aria-selected={src === k} className={src === k ? 'on' : ''} onClick={() => setSrc(k)}>{k === 'self' && <MonitorSmartphone size={14} aria-hidden="true" />} {l} <b>{n}</b></button>)}
        </div>
      </div>}

      <div className={`igd-summary${igd ? '' : ' qs'}`} role="group" aria-label={igd ? 'Filter triase' : 'Filter status antrean'}>
        <button className={lv === 'all' ? 'on' : ''} onClick={() => setLv('all')}><b>{Object.values(counts).reduce((a, b) => a + b, 0)}</b><span>Semua</span></button>
        {(igd ? [1, 2, 3, 4, 5, 0].map(k => [String(k), k ? `Level ${k}` : 'Belum', `esi-${k}`]) : Object.entries(QS).map(([k, l]) => [k, l, `qs-${k}`])).map(([k, l, cls]) => (
          <button key={k} className={`${cls}${lv === k ? ' on' : ''}`} aria-pressed={lv === k} onClick={() => setLv(lv === k ? 'all' : k)}>
            <b>{counts[k] || 0}</b><span>{l}</span></button>))}
      </div>

      <div className="igd-tools">
        <div className="igd-search"><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={igd ? 'Cari nama, No. RM, TMP, atau no. kunjungan' : 'Cari nama, No. RM, no. antrean, atau no. registrasi'} aria-label="Cari kunjungan" /></div>
        {!igd && clinics.length > 1 && <select value={poli} onChange={e => setPoli(e.target.value)} aria-label="Poliklinik" className="igd-poli"><option value="">Semua poliklinik</option>{clinics.map(c => <option key={c}>{c}</option>)}</select>}
        <div className="seg" role="tablist" aria-label="Urutkan">
          <button role="tab" aria-selected={sort === 'time'} className={sort === 'time' ? 'on' : ''} onClick={() => setSort('time')}>Terbaru</button>
          {igd ? <button role="tab" aria-selected={sort === 'esi'} className={sort === 'esi' ? 'on' : ''} onClick={() => setSort('esi')}>Prioritas triase</button>
            : <button role="tab" aria-selected={sort === 'queue'} className={sort === 'queue' ? 'on' : ''} onClick={() => setSort('queue')}>No. antrean</button>}
        </div>
      </div>

      {!rows.length && <p className="muted igd-empty">{d.rows.length ? 'Tidak ada kunjungan yang cocok dengan filter.' : (igd ? 'Belum ada kunjungan IGD hari ini.' : date === today ? 'Belum ada pendaftaran hari ini (loket maupun mandiri).' : `Belum ada pendaftaran untuk ${fmtDay(date)}.`)}</p>}
      <ul className="igd-cards">
        {rows.map(r => {
          const temp = r.patient_status === 'temporary' || r.temporary_identity;
          const g = r.gender_code === 'male' ? 'm' : r.gender_code === 'female' ? 'f' : 'u';
          const age = ageOf(r.birth_date);
          const cancelled = r.registration_status === 'cancelled';
          const self = isSelf(r); const needIn = !igd && self && !cancelled && !r.arrival_at;
          return (
            <li key={r.registration_id} className={`igd-card g-${g}${cancelled ? ' off' : ''}`}>
              <div className="igd-card-top">
                <span className="igd-avatar" aria-hidden="true"><User size={20} /></span>
                <div className="igd-who">
                  <div className="igd-name">{temp ? (g === 'm' ? 'Mr. X' : g === 'f' ? 'Mr. Y' : 'Pasien X') : r.full_name}</div>
                  <div className="igd-sub">
                    <b>{g === 'm' ? 'L' : g === 'f' ? 'P' : '?'}</b>
                    {temp ? <span className="igd-tmp">{r.temp_id}</span> : <span>{rm7(r.mrn)}</span>}
                    {age != null && <span>{temp ? `±${age} th` : `${age} th`}</span>}
                    {!temp && r.birth_date && <span>{r.birth_date}</span>}
                  </div>
                </div>
                <div className="igd-more">
                  <button className="icon-btn" aria-label={`Aksi ${r.encounter_number}`} onClick={e => { e.stopPropagation(); setMenu(menu === r.registration_id ? null : r.registration_id); }}><MoreVertical size={18} /></button>
                  {menu === r.registration_id && <ul role="menu" onClick={e => e.stopPropagation()}>
                    {needIn && canWrite && r.service_date === today && <li><button role="menuitem" onClick={() => { setMenu(null); setIdOk(false); setCheckin(r); }}><UserCheck size={15} /> Check-in & verifikasi identitas</button></li>}
                    <li><button role="menuitem" onClick={() => { setMenu(null); printWithNotice(toast, 'gelang', r.registration_id); }}><Tag size={15} /> Cetak gelang</button></li>
                    {!igd && <li><button role="menuitem" onClick={() => { setMenu(null); openPrint('bukti', r.registration_id); }}><Printer size={15} /> Cetak bukti pendaftaran</button></li>}
                    {r.payer_group === 'jkn' && !cancelled && r.link_type !== 'internal_referral' && !r.sep_number && canWrite && <li><button role="menuitem" onClick={() => { setMenu(null); setDlg({ kind: 'sep', r }); }}><FileCheck2 size={15} /> Buat / catat SEP</button></li>}
                    {r.payer_group === 'jkn' && <li><button role="menuitem" onClick={() => { setMenu(null); openPrint('sep', r.registration_id); }}><Printer size={15} /> Cetak SEP</button></li>}
                    {!cancelled && canWrite && <li><button role="menuitem" onClick={() => { setMenu(null); setDlg({ kind: 'skdp', r }); }}><CalendarClock size={15} /> {igd ? 'Surat kontrol / SPRI' : 'Surat kontrol (SKDP)'}</button></li>}
                    {!igd && !cancelled && !r.end_reason && canWrite && <li><button role="menuitem" onClick={() => { setMenu(null); setDlg({ kind: 'igd', r }); }}><Ambulance size={15} /> Alih ke IGD (MRS)</button></li>}
                    {igd && canWrite && !cancelled && <li><button role="menuitem" onClick={() => { setMenu(null); setTriage(r); }}>Ubah triase</button></li>}
                    {canWrite && !cancelled && <li><button role="menuitem" className="danger" onClick={() => { setMenu(null); setCancel(r); }}><XCircle size={15} /> Batalkan kunjungan</button></li>}
                  </ul>}
                </div>
              </div>
              <div className="igd-chips">
                {igd ? <EsiChip level={r.triage_level} onClick={canWrite && !cancelled ? () => setTriage(r) : undefined} />
                  : <><span className="q-no" title="Nomor antrean">{r.queue_number || '—'}</span>
                    {!cancelled && <span className={`q-st qs-${r.queue_status || 'waiting'}`}>{QS[r.queue_status] || 'Menunggu'}</span>}
                    <span className="q-poli">{r.clinic_name}</span></>}
                {cancelled && <span className="igd-badge cancel">Dibatalkan</span>}
                {!igd && self && <span className="lk-self" title="Didaftarkan pasien sendiri melalui pendaftaran mandiri"><MonitorSmartphone size={12} aria-hidden="true" /> Mandiri · {SELF[r.registration_channel]}</span>}
                {needIn && <span className="ag-chip warn">{r.verification_status === 'verified' ? 'Belum check-in' : 'Identitas belum diverifikasi'}</span>}
                {!igd && self && !cancelled && r.arrival_at && <span className="ag-chip ok"><UserCheck size={12} aria-hidden="true" /> Hadir</span>}
                {!igd && r.service_line === 'eksekutif' && <span className="ag-chip l-eksekutif">{LINE_LABEL.eksekutif}</span>}
                <span className={`igd-payer p-${payerKind(r.payer_code, r.payer_group)}`}>{r.payer_name || 'Penjamin belum diisi'}</span>
                {r.payer_group === 'jkn' && !cancelled && (r.sep_number ? <span className="ag-chip ok" title={r.sep_number}>SEP ✓</span>
                  : r.link_type === 'internal_referral' ? <span className="ag-chip">SEP induk</span> : <span className="ag-chip warn">SEP belum</span>)}
                {r.link_type === 'internal_referral' && <span className="ag-chip" title={r.parent_clinic}><Link2 size={12} /> rujuk internal · {r.parent_number}</span>}
                {r.link_type === 'switch_igd' && <span className="ag-chip warn" title={r.parent_clinic}><Ambulance size={12} /> alih dari {r.parent_clinic}</span>}
                {r.end_reason === 'alih_igd' && <span className="ag-chip bad"><Ambulance size={12} /> dialihkan ke IGD{r.switched_to ? ` · ${r.switched_to}` : ''}</span>}
              </div>
              <div className="igd-meta">
                {igd ? <><span>{r.arrival_source || 'Asal kedatangan -'}</span><span className="mono">{r.encounter_number}</span></>
                  : <><span>{VISIT[r.visit_type] || r.visit_type}</span><span className="mono">{r.registration_number}</span></>}
                <span title="Status integrasi SATUSEHAT">SATUSEHAT: {SS_LABEL[r.ss_status] || '-'}</span>
              </div>
              {needIn && canWrite && (r.service_date === today ? <button className="btn sm primary lk-in" onClick={() => { setIdOk(false); setCheckin(r); }}><UserCheck size={15} /> Check-in & verifikasi</button>
                : <p className="muted small lk-note">Check-in dapat dilakukan pada tanggal layanan.</p>)}
              <div className="igd-time"><Clock3 size={14} aria-hidden="true" /><span title={new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Jakarta' })}>{when(r.created_at)}</span>{!cancelled && (igd || ['waiting', 'called'].includes(r.queue_status || 'waiting')) && ago(r.created_at) && <span className="igd-ago">{ago(r.created_at)}</span>}</div>
            </li>);
        })}
      </ul>

      {triage && <Modal title={`Triase — ${triage.patient_status === 'temporary' ? triage.temp_id : triage.full_name}`} onClose={() => setTriage(null)} footer={<button className="btn" onClick={() => setTriage(null)}>Batal</button>}>
        <p className="muted small">Emergency Severity Index (ESI). Ditetapkan oleh petugas triase; perubahan tercatat di audit.</p>
        <div className="esi-pick">{[1, 2, 3, 4, 5].map(k => (
          <button key={k} className={`esi-opt esi-${k}${triage.triage_level === k ? ' cur' : ''}`} onClick={() => setLevel(k)}>
            <b>ESI {k}</b><span>{ESI[k].label}</span><small>{ESI[k].hint}</small></button>))}</div>
      </Modal>}
      {dlg?.kind === 'sep' && master && <SepDialog reg={dlg.r} vclaim={master.vclaim} onClose={() => setDlg(null)} onDone={load} />}
      {dlg?.kind === 'skdp' && master && <SkdpDialog reg={dlg.r} master={master} onClose={() => setDlg(null)} />}
      {dlg?.kind === 'igd' && master && <SwitchIgdDialog reg={dlg.r} master={master} onClose={() => setDlg(null)} onDone={load} />}
      {checkin && <Modal title="Check-in pendaftaran mandiri" onClose={() => setCheckin(null)}
        footer={<><button className="btn" onClick={() => setCheckin(null)}>Batal</button><button className="btn primary" disabled={!idOk} onClick={doCheckin}><UserCheck size={16} /> Check-in</button></>}>
        <dl className="lk-dl">
          <div><dt>Nama</dt><dd><b>{checkin.full_name}</b></dd></div>
          <div><dt>No. RM</dt><dd>{rm7(checkin.mrn)}</dd></div>
          <div><dt>Tanggal lahir</dt><dd>{checkin.birth_date || '-'}</dd></div>
          <div><dt>Poli · antrean</dt><dd>{checkin.clinic_name} · <b>{checkin.queue_number || '-'}</b></dd></div>
          <div><dt>Penjamin</dt><dd>{checkin.payer_name}</dd></div>
        </dl>
        {checkin.payer_group === 'jkn' && <p className="small muted">Penjamin BPJS: pastikan rujukan/SKDP sesuai, lalu buat SEP dari menu kartu setelah check-in.</p>}
        <label className="rg-check"><input type="checkbox" checked={idOk} onChange={e => setIdOk(e.target.checked)} /> Identitas telah dicocokkan dengan dokumen asli (KTP/KK/kartu)</label>
      </Modal>}
      {cancel && <Modal title={`Batalkan ${cancel.encounter_number}?`} onClose={() => setCancel(null)}
        footer={<><button className="btn" onClick={() => setCancel(null)}>Kembali</button><button className="btn danger" disabled={reason.trim().length < 5} onClick={doCancel}>Batalkan kunjungan</button></>}>
        <p>Registrasi, kunjungan, dan job SATUSEHAT yang belum terkirim akan berstatus batal (tidak dihapus).</p>
        <label htmlFor="igd-cx">Alasan pembatalan</label><input id="igd-cx" value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>}
    </section>
  );
}
