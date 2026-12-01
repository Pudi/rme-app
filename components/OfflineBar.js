'use client';
import { useCallback, useEffect, useState } from 'react';
import { CloudOff, RefreshCw, Trash2, WifiOff, CheckCircle2, AlertTriangle } from 'lucide-react';
import { Modal, useToast } from './ui';
import { fmtTime } from '@/lib/client';

/* Indikator mode offline & antrean sinkron (lib/offline.js). Tampil hanya saat offline atau ada data belum terkirim. */
const ST = { pending: ['Menunggu', 'warn'], conflict: ['Konflik', 'bad'], failed: ['Ditolak server', 'bad'] };
export default function OfflineBar({ userId }) {
  const toast = useToast();
  const [s, setS] = useState({ online: true, pending: 0, problems: 0, syncing: false });
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const off = useCallback(() => import('@/lib/offline'), []);
  const refresh = useCallback(async () => { const o = await off(); setItems(await o.outboxItems()); setS(await o.status()); }, [off]);
  useEffect(() => {
    off().then(o => o.initOffline(userId));
    const onSt = e => setS(e.detail);
    const onSync = e => toast('Sinkronisasi selesai', `${e.detail.sent} data offline terkirim ke server.`);
    const onQ = e => toast('Disimpan di perangkat', `${e.detail.label} akan dikirim otomatis saat koneksi kembali.`, 'warn', 7000);
    window.addEventListener('rme-offline', onSt); window.addEventListener('rme-synced', onSync); window.addEventListener('rme-queued', onQ);
    return () => { window.removeEventListener('rme-offline', onSt); window.removeEventListener('rme-synced', onSync); window.removeEventListener('rme-queued', onQ); };
  }, [userId, off, toast]);
  useEffect(() => { if (open) refresh(); }, [open, s.pending, s.problems, refresh]);
  if (s.online && !s.pending && !s.problems && !s.syncing) return null;
  const label = !s.online ? 'Offline' : s.syncing ? 'Menyinkronkan…' : s.problems ? `${s.problems} perlu ditinjau` : `${s.pending} belum terkirim`;
  return <>
    <button className={`offline-chip ${!s.online ? 'off' : s.problems ? 'bad' : ''}`} onClick={() => setOpen(true)} aria-label={`Status offline: ${label}`}>
      {!s.online ? <WifiOff size={16} /> : s.syncing ? <RefreshCw size={16} className="spin" /> : s.problems ? <AlertTriangle size={16} /> : <CloudOff size={16} />}
      <span>{label}</span>{!s.online && s.pending > 0 && <em>{s.pending}</em>}
    </button>
    {open && <Modal wide title="Mode offline & sinkronisasi" onClose={() => setOpen(false)} footer={<>
      <button className="btn" onClick={() => setOpen(false)}>Tutup</button>
      <button className="btn primary" disabled={!s.online || s.syncing} onClick={async () => { (await off()).syncNow(); }}><RefreshCw size={15} /> Sinkron sekarang</button></>}>
      <p className={`nc-callout small ${s.online ? '' : 'warn'}`}>{s.online ? <CheckCircle2 size={15} /> : <WifiOff size={15} />}<span>{s.online
        ? 'Terhubung. Data yang disimpan saat offline dikirim otomatis berurutan; server menolak duplikat.'
        : 'Perangkat offline. Worklist & EHR pasien yang pernah dibuka (≤ 24 jam) tetap bisa dilihat dari penyimpanan terenkripsi di perangkat. TTV, CPPT, diagnosa, resep, order penunjang, status pelayanan, dan checklist pathway disimpan di perangkat lalu dikirim otomatis saat online. Status pulang, AI, dan verifikasi farmasi/penunjang membutuhkan koneksi.'}</span></p>
      <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Waktu</th><th>Data</th><th>Status</th><th>Keterangan</th><th /></tr></thead>
        <tbody>{items.map(i => <tr key={i.id}><td className="small">{fmtTime(i.createdAt)}</td><td><b>{i.label}</b><small className="muted block">{i.url.replace(/^\/api\//, '')}</small></td>
          <td><span className={`pill-mini ${ST[i.state]?.[1] || ''}`}>{ST[i.state]?.[0] || i.state}</span></td><td className="small">{i.error || '–'}</td>
          <td><div className="row nowrap">{i.state !== 'pending' && <button className="btn sm" onClick={async () => { (await off()).retry(i.id); setTimeout(refresh, 400); }}>Kirim ulang</button>}
            <button className="icon-btn" title="Buang dari antrean" onClick={async () => { if (confirm(`Buang "${i.label}" dari antrean? Data ini tidak akan tersimpan di server.`)) { await (await off()).discard(i.id); refresh(); } }}><Trash2 size={14} /></button></div></td></tr>)}
          {!items.length && <tr><td colSpan={5} className="muted">Tidak ada data dalam antrean.</td></tr>}</tbody></table></div>
      <p className="muted small">Konflik terjadi bila data di server sudah berubah (mis. status pelayanan diubah petugas lain) atau validasi menolak. Tinjau di EHR lalu input ulang bila perlu.</p>
    </Modal>}
  </>;
}
