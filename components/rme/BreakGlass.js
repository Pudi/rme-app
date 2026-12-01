'use client';
import { useEffect, useState } from 'react';
import { Lock, Search, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { BG_REASON } from './common';

/* Emergency Break Glass (FR-013, BR-08): alasan wajib, konfirmasi identitas, cakupan & durasi terbatas, diaudit & direview */
export default function BreakGlass({ onClose, onStarted }) {
  const toast = useToast();
  const [term, setTerm] = useState('');
  const [res, setRes] = useState(null);
  const [pick, setPick] = useState(null);
  const [f, setF] = useState({ reason_code: '', reason_text: '', duration: 30, password: '', ack: false, encounter_id: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (term.trim().length < 3) { setRes(null); return; }
    const t = setTimeout(() => api(`/api/rme/break-glass/search?q=${encodeURIComponent(term.trim())}`, 'GET', undefined, { background: true }).then(setRes).catch(e => setRes({ error: e.message })), 400);
    return () => clearTimeout(t);
  }, [term]);
  const ok = pick && f.reason_code && f.reason_text.trim().length >= 15 && f.password && f.ack;
  async function start() {
    setBusy(true);
    try {
      await api('/api/rme/break-glass', 'POST', { patient_id: pick.patient_id, encounter_id: f.encounter_id || null, reason_code: f.reason_code, reason_text: f.reason_text, duration: f.duration, password: f.password });
      toast('Akses darurat aktif', `Berlaku ${f.duration} menit • tercatat untuk review`);
      onStarted(f.encounter_id || pick.active[0]?.encounter_id || pick.last_encounter_id);
    } catch (e) { toast('Ditolak', e.message, 'danger'); setF(x => ({ ...x, password: '' })); }
    finally { setBusy(false); }
  }
  return (
    <Modal title={<span className="wl-bg-title"><Lock size={18} /> Emergency Break Glass</span>} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn wl-bg-btn solid" disabled={!ok || busy || (!f.encounter_id && !pick?.active?.length)} onClick={start}><ShieldAlert size={15} /> Buka akses darurat</button></>}>
      <div className="nc-callout warn small"><span>Hanya untuk kebutuhan klinis <b>darurat</b> di luar unit/tim Anda. Akses dibatasi waktu, setiap data yang dibuka dicatat, dan sesi <b>wajib direview</b> oleh Rekam Medis / Komite.</span></div>
      {!pick ? <>
        <label className="wl-search"><Search size={16} /><input autoFocus value={term} onChange={e => setTerm(e.target.value)} placeholder="Nama pasien, No. RM, atau No. kunjungan (min. 3 karakter)" aria-label="Cari pasien" /></label>
        {res?.error && <p className="t-warn small">{res.error}</p>}
        {Array.isArray(res) && !res.length && <p className="muted small">Pasien tidak ditemukan.</p>}
        <ul className="wl-bg-res">{Array.isArray(res) && res.map(r => (
          <li key={r.patient_id}><button type="button" onClick={() => { setPick(r); setF(x => ({ ...x, encounter_id: r.active[0]?.encounter_id || '' })); }}>
            <b>{r.name}</b><small>{r.mrn ? `RM ${r.mrn}` : 'Identitas sementara'} • {r.sex}/{r.age ?? '-'} th • {r.active.length ? `${r.active.length} episode aktif` : 'tidak ada episode aktif'}</small></button></li>))}</ul>
      </> : <>
        <div className="wl-bg-pick"><b>{pick.name}</b> <small>{pick.mrn ? `RM ${pick.mrn}` : ''}</small><button className="btn sm" onClick={() => setPick(null)}>Ganti</button></div>
        <label>Cakupan akses</label>
        {!pick.active.length ? <p className="t-warn small">Pasien tidak memiliki episode aktif.</p> : <div className="bm-choices">{pick.active.map(a => (
          <button key={a.encounter_id} type="button" className={f.encounter_id === a.encounter_id ? 'on' : ''} onClick={() => setF({ ...f, encounter_id: a.encounter_id })}>{a.encounter_number} • {a.clinic || a.class}</button>))}</div>}
        <label htmlFor="bg-r">Alasan *</label>
        <select id="bg-r" value={f.reason_code} onChange={e => setF({ ...f, reason_code: e.target.value })}><option value="">Pilih alasan…</option>{Object.entries(BG_REASON).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <label htmlFor="bg-t">Penjelasan kebutuhan klinis *</label>
        <textarea id="bg-t" rows={3} value={f.reason_text} onChange={e => setF({ ...f, reason_text: e.target.value })} placeholder="mis. Pasien henti napas di bangsal, perlu riwayat alergi & obat (min. 15 karakter)" />
        <label>Durasi akses</label>
        <div className="seg">{[15, 30, 60].map(m => <button key={m} type="button" className={f.duration === m ? 'on' : ''} onClick={() => setF({ ...f, duration: m })}>{m} menit</button>)}</div>
        <label htmlFor="bg-p">Konfirmasi identitas (kata sandi Anda) *</label>
        <input id="bg-p" type="password" autoComplete="current-password" value={f.password} onChange={e => setF({ ...f, password: e.target.value })} />
        <label className="rg-check"><input type="checkbox" checked={f.ack} onChange={e => setF({ ...f, ack: e.target.checked })} /> Saya memahami akses ini tercatat atas nama saya dan akan direview.</label>
      </>}
    </Modal>
  );
}
