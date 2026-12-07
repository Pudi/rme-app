'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BedDouble, Building2, Check, ChevronDown, Clock3, Search, X } from 'lucide-react';
import { CARE } from './common';

const RECENT_KEY = 'rme.denah.recent';

/* Pemilih ruangan Denah Bed: tombol ringkas + panel (bottom sheet di ponsel) berisi pencarian,
   ruangan terakhir dibuka, dan daftar per gedung › lantai dengan animasi. Pengganti <select> bawaan. */
export default function WardPicker({ tree, value, onChange }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState([]);
  const [closing, setClosing] = useState(false);
  const inp = useRef(null);
  const wards = useMemo(() => (tree || []).flatMap(b => b.floors.flatMap(f => f.wards.filter(w => w.is_active).map(w => ({ ...w, b, f })))), [tree]);
  const cur = wards.find(w => w.ward_id === value);

  useEffect(() => { try { setRecent(JSON.parse(localStorage.getItem(RECENT_KEY) || '[]')); } catch { setRecent([]); } }, []);
  useEffect(() => {
    if (!value) return;
    setRecent(r => { const n = [value, ...r.filter(x => x !== value)].slice(0, 4); try { localStorage.setItem(RECENT_KEY, JSON.stringify(n)); } catch { /* abaikan */ } return n; });
  }, [value]);
  useEffect(() => {
    if (!open) return;
    const k = e => e.key === 'Escape' && close();
    window.addEventListener('keydown', k);
    const t = setTimeout(() => inp.current?.focus({ preventScroll: true }), 220);
    return () => { window.removeEventListener('keydown', k); clearTimeout(t); };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  function close() { setClosing(true); setTimeout(() => { setOpen(false); setClosing(false); setQ(''); }, 180); }
  function pick(id) { onChange(id); close(); }

  const term = q.trim().toLowerCase();
  const groups = useMemo(() => (tree || []).map(b => ({ b, floors: b.floors.map(f => ({ f, wards: f.wards.filter(w => w.is_active && (!term || `${w.name} ${w.code} ${b.name} ${CARE[w.care_type] || ''}`.toLowerCase().includes(term))) })).filter(x => x.wards.length) }))
    .filter(g => g.floors.length), [tree, term]);
  const nFound = groups.reduce((a, g) => a + g.floors.reduce((s, f) => s + f.wards.length, 0), 0);
  const recents = recent.map(id => wards.find(w => w.ward_id === id)).filter(w => w && w.ward_id !== value);
  let i = 0;

  const sheet = open && (
    <div className={`wp-bg${closing ? ' out' : ''}`} onMouseDown={e => e.target === e.currentTarget && close()}>
      <div className="wp-sheet" role="dialog" aria-modal="true" aria-label="Pilih ruangan">
        <span className="wp-grip" aria-hidden="true" />
        <div className="wp-head">
          <div><b>Pilih ruangan</b><small>{wards.length} ruangan aktif · {tree.length} gedung</small></div>
          <button className="icon-btn" onClick={close} aria-label="Tutup"><X size={18} /></button>
        </div>
        <label className="wp-search"><Search size={16} aria-hidden="true" />
          <input ref={inp} value={q} onChange={e => setQ(e.target.value)} placeholder="Cari ruangan, gedung, atau jenis (ICU, Anak…)" aria-label="Cari ruangan" />
          {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Hapus pencarian"><X size={14} /></button>}
        </label>
        <div className="wp-body">
          {!term && recents.length > 0 && <section className="wp-sec">
            <h4><Clock3 size={13} aria-hidden="true" /> Terakhir dibuka</h4>
            <div className="wp-recent">{recents.map(w => <button key={w.ward_id} type="button" onClick={() => pick(w.ward_id)} style={{ '--i': i++ }}>
              <b>{w.name}</b><small>{w.b.name}</small></button>)}</div>
          </section>}
          {groups.map(({ b, floors }) => <section key={b.building_id} className="wp-sec">
            <h4><Building2 size={13} aria-hidden="true" /> {b.name}</h4>
            {floors.map(({ f, wards: ws }) => <div key={f.floor_id} className="wp-floor">
              <span className="wp-lvl" aria-hidden="true">Lt {f.level}</span>
              <div className="wp-list">{ws.map(w => { const on = w.ward_id === value; return (
                <button key={w.ward_id} type="button" className={`wp-item${on ? ' on' : ''}`} aria-pressed={on} onClick={() => pick(w.ward_id)} style={{ '--i': Math.min(i++, 18) }}>
                  <span className={`wp-ic c-${w.care_type}`} aria-hidden="true"><BedDouble size={16} /></span>
                  <span className="wp-tx"><b>{w.name}</b><small>{CARE[w.care_type] || w.care_type} · Lantai {f.level}</small></span>
                  <span className="wp-n">{w.n_beds}<small>bed</small></span>
                  {on && <Check size={16} className="wp-ck" aria-hidden="true" />}
                </button>); })}</div>
            </div>)}
          </section>)}
          {!nFound && <p className="wp-empty">Tidak ada ruangan cocok dengan “{q}”.</p>}
        </div>
      </div>
    </div>
  );

  return (
    <>
      <button type="button" className="wp-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open}>
        <span className="wp-tic" aria-hidden="true"><BedDouble size={16} /></span>
        <span className="wp-ttx"><b>{cur ? cur.name : 'Pilih ruangan'}</b><small>{cur ? `${cur.b.name} · Lantai ${cur.f.level} · ${cur.n_beds} bed` : `${wards.length} ruangan`}</small></span>
        <ChevronDown size={16} className="wp-chev" aria-hidden="true" />
      </button>
      {sheet && typeof document !== 'undefined' ? createPortal(sheet, document.body) : null}
    </>
  );
}
