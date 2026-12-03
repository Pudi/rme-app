'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Info, RefreshCw, ShieldAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { TYPE, LAST_UNIT, store, hm } from './common';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Halaman Pilih Layanan (FR-002/003): hanya unit sesuai mapping; angka memakai definisi yang sama dengan worklist */
const CHIPS = {
  IGD: [['waiting', 'Menunggu', 'st-wait'], ['in_service', 'Dilayani', 'st-serve'], ['monitoring', 'Monitoring', 'st-mon'], ['finished', 'Selesai', 'st-done']],
  RJ: [['waiting', 'Menunggu', 'st-wait'], ['examining', 'Diperiksa', 'st-serve'], ['done', 'Selesai', 'st-done'], ['cancelled', 'Batal', 'st-cancel']],
  RI: [['active', 'Dirawat', 'st-done'], ['transfer_plan', 'Rencana pindah', 'st-mon'], ['discharge_plan', 'Rencana pulang', 'st-ref']],
};
export default function UnitSelect() {
  const [d, setD] = useState(null);
  const [last, setLast] = useState(null);
  const load = useCallback(() => api('/api/rme/units', 'GET', undefined, { background: true }).then(setD).catch(e => setD({ error: e.message })), []);
  useRealtime(['worklist'], () => load(), { wait: 3000 });
  useEffect(() => { load(); setLast(store.get(LAST_UNIT)); const i = setInterval(fallbackPoll(load, 180000), 60000); return () => clearInterval(i); }, [load]);
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <p className="nc-callout warn">{d.error}</p>;
  const groups = ['IGD', 'RJ', 'RI'].map(t => [t, d.units.filter(u => u.type === t)]).filter(([, l]) => l.length);
  return (
    <div className="wl">
      <div className="rg-head"><div><h2>Pilih Layanan</h2><p className="muted">Pilih unit kerja aktif untuk membuka Patient Worklist. Hanya unit sesuai mapping Anda yang ditampilkan.</p></div>
        <div className="row"><button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui · {hm(d.synced_at)} WIB</button></div></div>
      {d.admin && <p className="nc-callout"><Info size={16} /> Anda melihat semua unit sebagai Administrator. Seluruh akses ke data pasien tetap tercatat di audit.</p>}
      {d.breakGlass?.length > 0 && <div className="wl-bg-banner"><ShieldAlert size={18} /><span>Sesi akses darurat aktif: {d.breakGlass.map(s => <Link key={s.session_id} href={`/rme/worklist?encounter=${s.open_encounter_id}`}>{s.full_name} (s.d. {hm(s.expires_at)})</Link>)}</span></div>}
      {!d.units.length && <section className="bm-empty"><Info size={36} /><h3>Belum ada unit kerja</h3><p>Akun Anda belum dipetakan ke unit pelayanan. Minta Administrator mengatur <b>Penempatan unit</b> akun Anda di <b>Manajemen User › Pengguna</b>.</p></section>}
      {groups.map(([t, list]) => {
        const T = TYPE[t];
        return (
          <section key={t} className="wl-group">
            <h3 className={T.cls}><T.icon size={18} /> {T.label} <span className="muted small">{list.length} unit</span></h3>
            <div className="wl-units">{list.map(u => (
              <Link key={u.key} href={`/rme/worklist?unit=${encodeURIComponent(u.key)}`} onClick={() => store.set(LAST_UNIT, u.key)} className={`wl-unit ${T.cls}${last === u.key ? ' last' : ''}`}>
                <div className="wl-unit-h"><span className="wl-unit-ic"><T.icon size={20} /></span><div><b>{u.name}</b><small>{u.sub}</small></div><ArrowRight size={16} className="wl-go" /></div>
                <div className="wl-unit-n"><b>{u.summary.total}</b><span>{t === 'RJ' ? 'kunjungan hari ini' : 'pasien aktif'}</span>
                  {t === 'IGD' && u.summary.esi && (u.summary.esi[1] + u.summary.esi[2]) > 0 && <span className="wl-alert">{u.summary.esi[1] + u.summary.esi[2]} ESI 1–2</span>}</div>
                <div className="wl-chips">{CHIPS[t].map(([k, l, c]) => <span key={k} className={`wl-chip ${c}`}><i />{l} <b>{u.summary.status[k] || 0}</b></span>)}</div>
                {last === u.key && <span className="wl-last">Terakhir dibuka</span>}
              </Link>))}</div>
          </section>);
      })}
      <details className="wl-def"><summary>Definisi angka ringkasan</summary><ul>{Object.entries(d.definitions).map(([k, v]) => <li key={k}><b>{TYPE[k].short}:</b> {v}</li>)}</ul></details>
    </div>
  );
}
