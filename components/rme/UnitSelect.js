'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Info, RefreshCw, Search, SearchX, ShieldAlert, X } from 'lucide-react';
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
  // Pencarian & filter jenis layanan (diingat per perangkat)
  const [qq, setQ] = useState(''); const [type, setType] = useState(''); const [busy, setBusy] = useState(false);
  const qRef = useRef(null);
  useEffect(() => { try { const t = localStorage.getItem('rme-unit-type'); if (t) setType(t); } catch {} }, []);
  const pickType = t => { setType(t); try { localStorage.setItem('rme-unit-type', t); } catch {} };
  useEffect(() => {
    const k = e => { if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) { e.preventDefault(); qRef.current?.focus(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const units = d?.units || [];
  const norm = v => String(v || '').toLowerCase();
  const terms = norm(qq).trim().split(/\s+/).filter(Boolean);
  const hit = u => terms.every(t => norm(`${u.name} ${u.sub} ${TYPE[u.type]?.label} ${TYPE[u.type]?.short}`).includes(t));
  const searched = useMemo(() => units.filter(hit), [units, qq]); // eslint-disable-line react-hooks/exhaustive-deps
  const counts = useMemo(() => Object.fromEntries(['IGD', 'RJ', 'RI'].map(t => [t, searched.filter(u => u.type === t).length])), [searched]);
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <p className="nc-callout warn">{d.error}</p>;
  const shown = searched.filter(u => !type || u.type === type);
  const groups = ['IGD', 'RJ', 'RI'].map(t => [t, shown.filter(u => u.type === t)]).filter(([, l]) => l.length);
  const present = ['IGD', 'RJ', 'RI'].filter(t => units.some(u => u.type === t));
  const mark = txt => {
    const s0 = String(txt || ''); if (!terms.length) return s0;
    const re = new RegExp(`(${terms.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`, 'ig');
    return s0.split(re).map((x, i) => (i % 2 ? <mark key={i}>{x}</mark> : x));
  };
  const reset = () => { setQ(''); pickType(''); };
  return (
    <div className="wl">
      <div className="rg-head"><div><h2>Pilih Layanan</h2><p className="muted">Pilih unit kerja aktif untuk membuka Patient Worklist. Hanya unit sesuai mapping Anda yang ditampilkan.</p></div>
        <div className="row"><button className="btn" onClick={() => { setBusy(true); load().finally(() => setBusy(false)); }} disabled={busy}><RefreshCw size={15} className={busy ? 'us-spin' : ''} /> Perbarui · {hm(d.synced_at)} WIB</button></div></div>
      {d.admin && <p className="nc-callout"><Info size={16} /> Anda melihat semua unit sebagai Administrator. Seluruh akses ke data pasien tetap tercatat di audit.</p>}
      {d.breakGlass?.length > 0 && <div className="wl-bg-banner"><ShieldAlert size={18} /><span>Sesi akses darurat aktif: {d.breakGlass.map(s => <Link key={s.session_id} href={`/rme/worklist?encounter=${s.open_encounter_id}`}>{s.full_name} (s.d. {hm(s.expires_at)})</Link>)}</span></div>}
      {units.length > 0 && <div className="us-bar">
        <label className="field kp-search us-search"><Search size={18} aria-hidden="true" />
          <input ref={qRef} type="search" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari unit, poli, atau ruangan…" aria-label="Cari layanan" onKeyDown={e => { if (e.key === 'Escape') setQ(''); if (e.key === 'Enter' && shown.length === 1) { store.set(LAST_UNIT, shown[0].key); window.location.href = `/rme/worklist?unit=${encodeURIComponent(shown[0].key)}`; } }} />
          {qq ? <button type="button" className="us-clear" onClick={() => { setQ(''); qRef.current?.focus(); }} aria-label="Hapus pencarian"><X size={15} /></button> : <kbd className="us-kbd" aria-hidden="true">/</kbd>}</label>
        {present.length > 1 && <div className="us-types" role="tablist" aria-label="Jenis layanan">
          <button role="tab" aria-selected={!type} className={!type ? 'on' : ''} onClick={() => pickType('')}>Semua <em>{searched.length}</em></button>
          {present.map(t => { const T = TYPE[t]; return <button key={t} role="tab" aria-selected={type === t} className={`${T.cls}${type === t ? ' on' : ''}${counts[t] ? '' : ' zero'}`} onClick={() => pickType(type === t ? '' : t)}><T.icon size={15} aria-hidden="true" /> {T.short} <em>{counts[t]}</em></button>; })}
        </div>}
      </div>}
      {units.length > 0 && (qq || type) && <p className="us-res muted small" aria-live="polite">{shown.length ? <>Menampilkan <b>{shown.length}</b> dari {units.length} unit{shown.length === 1 && qq ? ' — tekan Enter untuk membuka' : ''}</> : null}</p>}
      {units.length > 0 && !shown.length && <section className="bm-empty us-empty"><SearchX size={34} /><h3>Tidak ada layanan yang cocok</h3><p>{qq ? <>Tidak ditemukan unit dengan kata &quot;{qq}&quot;{type ? ` pada ${TYPE[type].label}` : ''}.</> : 'Tidak ada unit pada jenis layanan ini.'}</p><button className="btn" onClick={reset}>Hapus pencarian & filter</button></section>}
      {!d.units.length && <section className="bm-empty"><Info size={36} /><h3>Belum ada unit kerja</h3><p>Akun Anda belum dipetakan ke unit pelayanan. Minta Administrator mengatur <b>Penempatan unit</b> akun Anda di <b>Manajemen User › Pengguna</b>.</p></section>}
      {groups.map(([t, list]) => {
        const T = TYPE[t];
        return (
          <section key={t} className="wl-group">
            <h3 className={T.cls}><T.icon size={18} /> {T.label} <span className="muted small">{list.length} unit</span></h3>
            <div className="wl-units">{list.map(u => (
              <Link key={u.key} href={`/rme/worklist?unit=${encodeURIComponent(u.key)}`} onClick={() => store.set(LAST_UNIT, u.key)} className={`wl-unit ${T.cls}${last === u.key ? ' last' : ''}`}>
                <div className="wl-unit-h"><span className="wl-unit-ic"><T.icon size={20} /></span><div><b>{mark(u.name)}</b><small>{mark(u.sub)}</small></div><ArrowRight size={16} className="wl-go" /></div>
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
