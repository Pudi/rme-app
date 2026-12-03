'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Pill, RefreshCw, Search } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Farmasi: telaah resep (administratif, farmasetik, klinis — Permenkes 72/2016) → verifikasi/kembalikan → penyerahan */
const TABS = [['ordered', 'Menunggu telaah'], ['verified', 'Siap diserahkan'], ['dispensed', 'Diserahkan (3 hari)'], ['cancelled', 'Batal/dikembalikan']];
export default function Pharmacy({ canWrite }) {
  const toast = useToast();
  const [status, setStatus] = useState('ordered');
  const [term, setTerm] = useState('');
  const [rows, setRows] = useState(null);
  const [rev, setRev] = useState(null);
  const load = useCallback(() => api(`/api/cws/farmasi?status=${status}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [status, term, toast]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 30000); return () => clearInterval(t); }, [load]);
  useRealtime(['pharmacy'], () => load(), { wait: 800 });
  const act = async (p, action, extra = {}) => { try { await api(`/api/cws/farmasi/${p.id}`, 'POST', { action, ...extra }); toast('Berhasil', { verify: 'Resep diverifikasi', reject: 'Resep dikembalikan ke dokter', dispense: 'Obat diserahkan' }[action]); setRev(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <div className="wl">
      <div className="rg-head"><div><h2><Pill size={22} /> Farmasi — Verifikasi Resep</h2><p className="muted">Resep elektronik dari EHR. CITO di urutan teratas.</p></div><button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui</button></div>
      <div className="row wl-filters"><div className="seg">{TABS.map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari pasien, No. RM, No. resep…" /></div></div>
      <div className="rx-grid">{rows?.map(p => <article key={p.id} className={`ehr-card rx-q ${p.cito ? 'cito' : ''}`}>
        <header><b>{p.number}</b>{p.cito && <span className="pill-mini bad">CITO</span>}{p.kind === 'pulang' && <span className="pill-mini">Obat pulang</span>}<small className="muted">{fmtTime(p.created_at)}</small></header>
        <p><b>{p.full_name}</b> <small className="muted">{p.mrn || '-'} · {p.encounter_class === 'EMER' ? 'IGD' : p.encounter_class === 'AMB' ? `RJ ${p.clinic || ''}` : 'Rawat Inap'}</small></p>
        <p className="small muted">Dx: {p.diagnoses || 'belum ada'} · Dokter: {p.prescriber_name}</p>
        <ul className="plain">{p.items.map(i => <li key={i.id}>{i.high_alert && <span className="ha">HA</span>}{i.narcotic && <span className="ha nk">N</span>} {i.name} — <b>{Number(i.qty)} {i.unit}</b> <span className="muted">· {i.signa}</span>{i.note && <small className="muted"> ({i.note})</small>}</li>)}</ul>
        {p.note && <p className="small">Catatan dokter: {p.note}</p>}{p.cancel_reason && <p className="small bad-txt">{p.cancel_reason}</p>}
        {canWrite && <footer className="row end">{p.status === 'ordered' && <button className="btn sm primary" onClick={() => setRev({ p, checks: {}, note: '' })}>Telaah & verifikasi</button>}
          {p.status === 'verified' && <button className="btn sm primary" onClick={() => confirm('Konfirmasi obat diserahkan disertai edukasi (PIO)?') && act(p, 'dispense')}><CheckCircle2 size={14} /> Serahkan</button>}</footer>}
      </article>)}
        {rows && !rows.length && <p className="muted">Tidak ada resep.</p>}{!rows && <p className="muted">Memuat…</p>}</div>
      {rev && <Modal wide title={`Telaah ${rev.p.number}`} onClose={() => setRev(null)} footer={<>
        <button className="btn danger" onClick={() => act(rev.p, 'reject', { note: rev.note })}>Kembalikan ke dokter</button>
        <button className="btn primary" onClick={() => act(rev.p, 'verify', { checks: rev.checks, note: rev.note })}>Verifikasi</button></>}>
        {rev.p.items.some(i => i.high_alert) && <p className="nc-callout warn"><AlertTriangle size={15} /> Mengandung obat high alert — lakukan double check.</p>}
        {[['administratif', 'Administratif: identitas pasien, dokter, tanggal, ruangan lengkap'], ['farmasetik', 'Farmasetik: nama, bentuk, kekuatan, jumlah, aturan pakai, stabilitas'], ['klinis', 'Klinis: indikasi, dosis, duplikasi, interaksi, alergi, kontraindikasi']].map(([k, l]) =>
          <label key={k} className="check"><input type="checkbox" checked={!!rev.checks[k]} onChange={e => setRev(r => ({ ...r, checks: { ...r.checks, [k]: e.target.checked } }))} /> {l}</label>)}
        <label>Catatan / konfirmasi ke dokter<textarea rows={3} value={rev.note} onChange={e => setRev(r => ({ ...r, note: e.target.value }))} /></label>
      </Modal>}
    </div>
  );
}
