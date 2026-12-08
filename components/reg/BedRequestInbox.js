'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { BedDouble, ChevronRight, Clock3 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { rm7 } from '@/lib/mrn';

/* Kotak masuk Permintaan Bed di Loket IGD / Loket Admisi (v0.69.3):
   permintaan MRS dari dokter muncul otomatis bagi petugas pendaftaran yang berwenang menentukan kamar
   (svc.bed.request.allocate) — tanpa harus membuka menu Bed Management. */
const STEP = {
  submitted: ['Tentukan kamar', 'bad', 'Belum ada kamar'],
  reserved: ['Lihat', 'warn', 'Menunggu konfirmasi ruangan'],
  confirmed: ['Alokasikan', 'ok', 'Ruangan siap — alokasikan'],
};
const PRIO = { 1: 'Gawat', 2: 'Urgen', 3: 'Semi-urgen', 4: 'Elektif' };
const minAgo = t => Math.max(0, Math.round((Date.now() - new Date(t)) / 60000));
const ago = t => { const m = minAgo(t); return m < 60 ? `${m} mnt` : m < 1440 ? `${Math.floor(m / 60)} j ${m % 60} mnt` : `${Math.floor(m / 1440)} hari`; };

export default function BedRequestInbox({ source }) {
  const toast = useToast();
  const { write } = useCan('svc.bed.request.allocate');
  const [rows, setRows] = useState(null);
  const seen = useRef(null);
  const load = useCallback(() => api('/api/bed/requests?open=1', 'GET', undefined, { background: true }).then(r => {
    const list = (Array.isArray(r) ? r : []).filter(x => !source || x.source === source);
    const fresh = list.filter(x => x.status === 'submitted').map(x => x.request_id);
    if (seen.current) { const n = fresh.filter(id => !seen.current.has(id)); if (n.length) { const x = list.find(y => y.request_id === n[0]); toast('Permintaan bed baru', `${x.full_name} · DPJP ${x.dpjp_display || x.dpjp_name} — tentukan kamar`, 'warn'); } }
    seen.current = new Set(fresh);
    setRows(list);
  }).catch(() => setRows([])), [source, toast]);
  useEffect(() => { if (!write) return; load(); const t = setInterval(fallbackPoll(load), 20000); return () => clearInterval(t); }, [load, write]);
  useRealtime(['bed'], () => write && load(), { wait: 600 });
  if (!write || !rows?.length) return null;
  const todo = rows.filter(r => r.status !== 'reserved').length;
  return (
    <section className="bi" aria-label="Permintaan bed menunggu tindak lanjut">
      <header className="bi-h"><span className="bi-ic"><BedDouble size={18} /></span>
        <div><b>Permintaan bed dari dokter</b><small>{todo ? `${todo} perlu tindakan Anda` : 'Menunggu konfirmasi ruangan tujuan'} · tentukan kamar, ruangan mengonfirmasi, lalu alokasikan</small></div>
        <Link className="btn sm" href="/bed/permintaan">Semua <ChevronRight size={14} /></Link></header>
      <ul className="bi-list">{rows.map(r => {
        const s = STEP[r.status] || STEP.submitted;
        const target = r.reservation ? `${r.reservation.ward} · ${r.reservation.bed}` : r.preferred_ward?.ward || 'Ruangan sesuai';
        return <li key={r.request_id}><Link href={`/bed/permintaan?id=${r.request_id}`} className={`bi-row t-${s[1]}`}>
          <span className={`bi-p p-${r.clinical_priority}`}>{PRIO[r.clinical_priority]}</span>
          <span className="bi-m"><b>{r.patient_status === 'temporary' ? 'Pasien tidak dikenal' : r.full_name}</b>
            <small>{rm7(r.mrn)} · {r.encounter_number} · DPJP {r.dpjp_display || r.dpjp_name}</small>
            <small className="bi-t">→ {target} · <em>{s[2]}</em></small></span>
          <span className="bi-r"><small title={fmtTime(r.created_at)}><Clock3 size={12} /> {ago(r.created_at)}</small><span className={`btn sm${r.status === 'reserved' ? '' : ' primary'}`}>{s[0]}</span></span>
        </Link></li>;
      })}</ul>
    </section>
  );
}
