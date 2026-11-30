'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Clock3, MoreVertical, Printer, RefreshCw, Search, User, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { ageOf } from '@/lib/nik';
import { Modal, useToast } from '../ui';
import { SS_LABEL, openPrint } from './common';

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
const payerKind = c => (c === 'BPJS' ? 'bpjs' : c === 'UMUM' ? 'umum' : 'lain');

/* Daftar kunjungan IGD hari ini: ringkasan triase, filter, kartu pasien */
export default function IgdList({ tick, canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [q, setQ] = useState('');
  const [lv, setLv] = useState('all');
  const [sort, setSort] = useState('time');
  const [triage, setTriage] = useState(null);
  const [cancel, setCancel] = useState(null);
  const [reason, setReason] = useState('');
  const [menu, setMenu] = useState(null);
  const load = useCallback(() => api('/api/reg/registrations?channel=igd_desk', 'GET', undefined, { background: true }).then(setD).catch(() => {}), []);
  useEffect(() => { load(); const t = setInterval(load, 30000); return () => clearInterval(t); }, [load, tick]);
  useEffect(() => { if (!menu) return; const h = () => setMenu(null); document.addEventListener('click', h); return () => document.removeEventListener('click', h); }, [menu]);

  const active = (d?.rows || []).filter(r => r.registration_status !== 'cancelled');
  const counts = useMemo(() => active.reduce((a, r) => { a[r.triage_level || 0] = (a[r.triage_level || 0] || 0) + 1; return a; }, {}), [active]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    let x = (d?.rows || []).filter(r => (lv === 'all' || String(r.triage_level || 0) === lv) && (!s || [r.full_name, r.mrn, r.temp_id, r.encounter_number].some(v => v?.toLowerCase().includes(s))));
    if (sort === 'esi') x = [...x].sort((a, b) => (a.triage_level || 9) - (b.triage_level || 9) || new Date(a.created_at) - new Date(b.created_at));
    return x;
  }, [d, q, lv, sort]);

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
        <div><h3>Kunjungan IGD hari ini</h3><span className="muted small">{active.length} pasien aktif{d.rows.length > active.length ? ` · ${d.rows.length - active.length} dibatalkan` : ''}</span></div>
        <button className="btn sm" onClick={load}><RefreshCw size={14} /> Muat ulang</button>
      </header>

      <div className="igd-summary" role="group" aria-label="Filter triase">
        <button className={lv === 'all' ? 'on' : ''} onClick={() => setLv('all')}><b>{active.length}</b><span>Semua</span></button>
        {[1, 2, 3, 4, 5, 0].map(k => (
          <button key={k} className={`esi-${k}${lv === String(k) ? ' on' : ''}`} aria-pressed={lv === String(k)} onClick={() => setLv(lv === String(k) ? 'all' : String(k))}>
            <b>{counts[k] || 0}</b><span>{k ? `Level ${k}` : 'Belum'}</span></button>))}
      </div>

      <div className="igd-tools">
        <div className="igd-search"><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nama, No. RM, TMP, atau no. kunjungan" aria-label="Cari kunjungan IGD" /></div>
        <div className="seg" role="tablist" aria-label="Urutkan">
          <button role="tab" aria-selected={sort === 'time'} className={sort === 'time' ? 'on' : ''} onClick={() => setSort('time')}>Terbaru</button>
          <button role="tab" aria-selected={sort === 'esi'} className={sort === 'esi' ? 'on' : ''} onClick={() => setSort('esi')}>Prioritas triase</button>
        </div>
      </div>

      {!rows.length && <p className="muted igd-empty">{d.rows.length ? 'Tidak ada kunjungan yang cocok dengan filter.' : 'Belum ada kunjungan IGD hari ini.'}</p>}
      <ul className="igd-cards">
        {rows.map(r => {
          const temp = r.patient_status === 'temporary' || r.temporary_identity;
          const g = r.gender_code === 'male' ? 'm' : r.gender_code === 'female' ? 'f' : 'u';
          const age = ageOf(r.birth_date);
          const cancelled = r.registration_status === 'cancelled';
          return (
            <li key={r.registration_id} className={`igd-card g-${g}${cancelled ? ' off' : ''}`}>
              <div className="igd-card-top">
                <span className="igd-avatar" aria-hidden="true"><User size={20} /></span>
                <div className="igd-who">
                  <div className="igd-name">{temp ? 'PASIEN TIDAK DIKENAL' : r.full_name}</div>
                  <div className="igd-sub">
                    <b>{g === 'm' ? 'L' : g === 'f' ? 'P' : '?'}</b>
                    {temp ? <span className="igd-tmp">{r.temp_id}</span> : <span>{r.mrn}</span>}
                    {age != null && <span>{temp ? `±${age} th` : `${age} th`}</span>}
                    {!temp && r.birth_date && <span>{r.birth_date}</span>}
                  </div>
                </div>
                <div className="igd-more">
                  <button className="icon-btn" aria-label={`Aksi ${r.encounter_number}`} onClick={e => { e.stopPropagation(); setMenu(menu === r.registration_id ? null : r.registration_id); }}><MoreVertical size={18} /></button>
                  {menu === r.registration_id && <ul role="menu" onClick={e => e.stopPropagation()}>
                    <li><button role="menuitem" onClick={() => { setMenu(null); openPrint('gelang', r.registration_id); }}><Printer size={15} /> Cetak gelang</button></li>
                    {canWrite && !cancelled && <li><button role="menuitem" onClick={() => { setMenu(null); setTriage(r); }}>Ubah triase</button></li>}
                    {canWrite && !cancelled && <li><button role="menuitem" className="danger" onClick={() => { setMenu(null); setCancel(r); }}><XCircle size={15} /> Batalkan kunjungan</button></li>}
                  </ul>}
                </div>
              </div>
              <div className="igd-chips">
                <EsiChip level={r.triage_level} onClick={canWrite && !cancelled ? () => setTriage(r) : undefined} />
                {cancelled && <span className="igd-badge cancel">Dibatalkan</span>}
                <span className={`igd-payer p-${payerKind(r.payer_code)}`}>{r.payer_name || 'Penjamin belum diisi'}</span>
              </div>
              <div className="igd-meta">
                <span>{r.arrival_source || 'Asal kedatangan -'}</span><span className="mono">{r.encounter_number}</span>
                <span title="Status integrasi SATUSEHAT">SATUSEHAT: {SS_LABEL[r.ss_status] || '-'}</span>
              </div>
              <div className="igd-time"><Clock3 size={14} aria-hidden="true" /><span title={new Date(r.created_at).toLocaleString('id-ID', { dateStyle: 'full', timeStyle: 'short', timeZone: 'Asia/Jakarta' })}>{when(r.created_at)}</span>{!cancelled && ago(r.created_at) && <span className="igd-ago">{ago(r.created_at)}</span>}</div>
            </li>);
        })}
      </ul>

      {triage && <Modal title={`Triase — ${triage.patient_status === 'temporary' ? triage.temp_id : triage.full_name}`} onClose={() => setTriage(null)} footer={<button className="btn" onClick={() => setTriage(null)}>Batal</button>}>
        <p className="muted small">Emergency Severity Index (ESI). Ditetapkan oleh petugas triase; perubahan tercatat di audit.</p>
        <div className="esi-pick">{[1, 2, 3, 4, 5].map(k => (
          <button key={k} className={`esi-opt esi-${k}${triage.triage_level === k ? ' cur' : ''}`} onClick={() => setLevel(k)}>
            <b>ESI {k}</b><span>{ESI[k].label}</span><small>{ESI[k].hint}</small></button>))}</div>
      </Modal>}
      {cancel && <Modal title={`Batalkan ${cancel.encounter_number}?`} onClose={() => setCancel(null)}
        footer={<><button className="btn" onClick={() => setCancel(null)}>Kembali</button><button className="btn danger" disabled={reason.trim().length < 5} onClick={doCancel}>Batalkan kunjungan</button></>}>
        <p>Registrasi, kunjungan, dan job SATUSEHAT yang belum terkirim akan berstatus batal (tidak dihapus).</p>
        <label htmlFor="igd-cx">Alasan pembatalan</label><input id="igd-cx" value={reason} onChange={e => setReason(e.target.value)} />
      </Modal>}
    </section>
  );
}
