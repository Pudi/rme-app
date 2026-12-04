'use client';
import { useCallback, useEffect, useState } from 'react';
import { Megaphone, RefreshCw } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { useRegMaster } from './common';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { rm7 } from '@/lib/mrn';

const CODE = 'svc.pendaftaran.mandiri.antrean';
const ST = { waiting: ['gray', 'Menunggu'], called: ['warn', 'Dipanggil'], serving: ['', 'Dilayani'], done: ['ok', 'Selesai'], skipped: ['bad', 'Dilewati'], cancelled: ['gray', 'Batal'] };
const ACTIONS = { waiting: [['call', 'Panggil'], ['skip', 'Lewati']], called: [['serve', 'Layani'], ['call', 'Panggil ulang'], ['skip', 'Lewati']], serving: [['done', 'Selesai']], skipped: [['requeue', 'Kembalikan'], ['call', 'Panggil']] };

/* Worklist antrean per poli (status panggil/layani/selesai) — antrean bukan pengganti Encounter */
export default function QueueView() {
  const toast = useToast();
  const master = useRegMaster();
  const { write } = useCan(CODE);
  const [date, setDate] = useState('');
  const [clinic, setClinic] = useState('');
  const [d, setD] = useState(null);
  useEffect(() => { if (master && !date) setDate(master.today); }, [master, date]);
  const load = useCallback((bg = false) => date && api(`/api/reg/queue?date=${date}&clinic=${clinic}`, 'GET', undefined, { background: bg }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [date, clinic, toast]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(() => load(true)), 15000); return () => clearInterval(t); }, [load]);
  useRealtime(['queue'], () => load(true), { wait: 300 });

  async function act(t, action) {
    try { await api(`/api/reg/queue/${t.queue_id}`, 'POST', { action }); if (action === 'call') toast(`Memanggil ${t.queue_number}`, t.clinic_name); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const next = d?.rows.find(r => r.status === 'waiting');

  if (!master) return <p className="muted">Memuat…</p>;
  return (
    <div className="rg">
      <div className="rg-head"><div><h2>Antrean Pelayanan</h2><p className="muted">Nomor antrean unik per tanggal, poli, dan jenis antrean. Diperbarui otomatis tiap 15 detik.</p></div><ReadOnlyBadge code={CODE} /></div>
      <div className="toolbar">
        <input type="date" value={date} onChange={e => setDate(e.target.value)} aria-label="Tanggal" style={{ maxWidth: 180 }} />
        <select value={clinic} onChange={e => setClinic(e.target.value)} aria-label="Poliklinik" style={{ maxWidth: 260 }}>
          <option value="">Semua poliklinik</option>{master.clinics.filter(c => c.service_type === 'outpatient').map(c => <option key={c.code} value={c.code}>{c.name}</option>)}</select>
        <button className="btn" onClick={() => load()}><RefreshCw size={16} /> Muat ulang</button>
        {write && clinic && next && <button className="btn primary" onClick={() => act(next, 'call')}><Megaphone size={16} /> Panggil berikutnya ({next.queue_number})</button>}
      </div>
      {d && <div className="rg-stats">{Object.entries(ST).map(([k, [kind, l]]) => <span key={k} className="rg-stat"><Badge kind={kind}>{l}</Badge> <b>{d.stats[k] || 0}</b></span>)}</div>}
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>No.</th><th>Pasien</th><th>Poli</th><th>Status</th><th>Waktu</th><th>Aksi</th></tr></thead>
          <tbody>
            {d && !d.rows.length && <tr><td colSpan={6} className="muted">Belum ada antrean.</td></tr>}
            {d?.rows.map(t => (
              <tr key={t.queue_id} className={t.status === 'called' ? 'rg-called' : ''}>
                <td className="main-cell"><span className="rg-qno">{t.queue_number}</span></td>
                <td data-label="Pasien"><b>{t.full_name}</b><div className="muted small">{rm7(t.mrn)} · {t.registration_channel === 'kiosk' ? 'mandiri' : 'loket'}</div></td>
                <td data-label="Poli">{t.clinic_name}</td>
                <td data-label="Status"><Badge kind={ST[t.status]?.[0]}>{ST[t.status]?.[1] || t.status}</Badge></td>
                <td data-label="Waktu" className="small">Ambil {fmtTime(t.issued_at).split(', ').pop()}{t.called_at && <div className="muted">Panggil {fmtTime(t.called_at).split(', ').pop()}</div>}</td>
                <td className="row" style={{ gap: 4 }}>{write && (ACTIONS[t.status] || []).map(([a, l]) => <button key={a} className={`btn sm${a === 'call' || a === 'serve' ? ' primary' : ''}`} onClick={() => act(t, a)}>{l}</button>)}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
