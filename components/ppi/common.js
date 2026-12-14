'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import {
  ShieldPlus, LayoutDashboard, Users, ClipboardCheck, ListTodo, HandHelping, ChartColumn, SlidersHorizontal,
  Scissors, Syringe, Cable, Wind, BedDouble, Droplets, Hand, HardHat, Sparkles,
} from 'lucide-react';
import { useCan } from '../Shell';
import { bundleOf, visible } from '@/lib/ppi-logic';

export const TYPE_ICON = { IDO: Scissors, PHLEB: Syringe, IAD: Cable, VAP: Wind, HAP: BedDouble, CAUTI: Droplets, HH: Hand, APD: HardHat };
export const PHASE_LABEL = { insert: 'Pemasangan', pre: 'Pra operasi', durante: 'Durante operasi', daily: 'Monitoring harian', audit: 'Audit' };
export const CAND = { OPEN: ['Menunggu validasi', 'warn'], PENDING_EVIDENCE: ['Menunggu bukti', 'info'], CONFIRMED: ['Terkonfirmasi HAIs', 'danger'], NOT_CASE: ['Bukan kasus', 'ok'] };
export const ACT = { OPEN: ['Terbuka', 'warn'], IN_PROGRESS: ['Berjalan', 'info'], DONE: ['Selesai', 'ok'], VERIFIED: ['Terverifikasi', 'ok'], CANCELLED: ['Dibatalkan', 'muted'] };
export const SEV = { TINGGI: 'danger', SEDANG: 'warn', RENDAH: 'info' };

export const fmtD = v => v ? new Date(v).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' }) : '—';
export const fmtDT = v => v ? new Date(v).toLocaleString('id-ID', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jakarta' }) : '—';
export const nowLocal = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16);
export const pct = (m, e) => e ? Math.round((m / e) * 100) : null;
export const Pill = ({ tone = 'muted', children }) => <span className={`ppi-pill ${tone}`}>{children}</span>;
export function TypeChip({ code, label, color }) {
  const I = TYPE_ICON[code] || ShieldPlus;
  return <span className="ppi-tchip" style={{ '--c': color || 'var(--brand)' }}><I size={13} aria-hidden="true" />{label || code}</span>;
}

const NAV = [
  ['svc.ppi.dashboard', '/ppi', 'Dashboard', LayoutDashboard], ['svc.ppi.patients', '/ppi/pasien', 'Pasien', Users],
  ['svc.ppi.validation', '/ppi/validasi', 'Validasi', ClipboardCheck], ['svc.ppi.action', '/ppi/tindak-lanjut', 'Tindak lanjut', ListTodo],
  ['svc.ppi.program', '/ppi/audit', 'Audit program', HandHelping], ['svc.ppi.report', '/ppi/laporan', 'Laporan', ChartColumn],
  ['svc.ppi.config', '/ppi/konfigurasi', 'Konfigurasi', SlidersHorizontal],
];
export function PpiHero({ title, sub, active, right, children }) {
  const perms = NAV.map(([c]) => useCan(c).read); // eslint-disable-line react-hooks/rules-of-hooks
  return (
    <header className="ppi-hero">
      <div className="ppi-hero-top">
        <span className="ppi-hero-ic" aria-hidden="true"><ShieldPlus size={22} /></span>
        <div className="ppi-hero-t"><small>Pencegahan & Pengendalian Infeksi</small><h2>{title}</h2>{sub && <span>{sub}</span>}</div>
        {right && <div className="ppi-hero-right">{right}</div>}
      </div>
      {children}
      <nav className="ppi-nav" aria-label="Menu PPI">{NAV.map(([c, href, label, I], i) => perms[i] && <Link key={c} href={href} className={active === c ? 'on' : ''} aria-current={active === c ? 'page' : undefined}><I size={15} aria-hidden="true" />{label}</Link>)}</nav>
    </header>
  );
}

/* ============ Form dinamis (item dari ppi.form_def, berversi) ============ */
const YN = [['ya', 'Ya'], ['tidak', 'Tidak']];
export const isVisible = (it, ans) => visible(it, ans);
export function DynForm({ items, ans, setAns, auto = {}, readOnly, hideLegend }) {
  const groups = useMemo(() => {
    const g = [];
    for (const it of items || []) { let x = g.find(y => y.g === (it.g || '')); if (!x) g.push(x = { g: it.g || '', items: [] }); x.items.push(it); }
    return g;
  }, [items]);
  const set = (k, v) => setAns(a => ({ ...a, [k]: v }));
  return (
    <div className="ppi-form">
      {groups.map(gr => {
        const vis = gr.items.filter(it => visible(it, ans));
        if (!vis.length) return null;
        return (
          <fieldset key={gr.g} className={`ppi-grp ${gr.items.some(i => i.b) ? 'bundle' : ''}`}>
            {gr.g && !hideLegend && <legend>{gr.items.some(i => i.b) && <Sparkles size={13} aria-hidden="true" />}{gr.g}</legend>}
            {vis.map(it => <Item key={it.k} it={it} v={ans[it.k]} set={v => set(it.k, v)} auto={auto[it.k]} ro={readOnly} />)}
          </fieldset>
        );
      })}
    </div>
  );
}
function Item({ it, v, set, auto, ro }) {
  const opts = it.t === 'yn' ? [...YN, ...(it.na ? [['na', 'N/A']] : [])] : (it.o || []).map(o => [o, o === 'na' ? 'N/A' : o]);
  const bad = it.b && v != null && v !== '' && !(it.b.na || []).includes(v) && !(it.b.good || ['ya']).includes(v);
  return (
    <div className={`ppi-item ${bad ? 'bad' : ''} ${it.t === 'yn' && v === 'ya' && !it.b ? 'pos' : ''}`}>
      <div className="ppi-item-l">
        <span>{it.l}{it.u && it.t !== 'num' ? ` (${it.u})` : ''}</span>
        {auto && <em className="ppi-auto" title={auto.at ? `Diambil ${fmtDT(auto.at)}` : undefined}>Otomatis · {auto.from}</em>}
        {it.h && <small>{it.h}</small>}
      </div>
      <div className="ppi-item-c">
        {(it.t === 'yn' || (it.t === 'choice' && opts.length <= 4)) && (
          <div className="ppi-opts" role="radiogroup" aria-label={it.l}>
            {opts.map(([o, l]) => <button key={o} type="button" role="radio" aria-checked={v === o} disabled={ro} className={v === o ? 'on' : ''} onClick={() => set(v === o ? '' : o)}>{l}</button>)}
          </div>)}
        {it.t === 'choice' && opts.length > 4 && (
          <select className="field" value={v ?? ''} disabled={ro} onChange={e => set(e.target.value)} aria-label={it.l}>
            <option value="">— pilih —</option>{opts.map(([o, l]) => <option key={o} value={o}>{l}</option>)}
          </select>)}
        {it.t === 'multi' && (
          <div className="ppi-opts wrap">
            {opts.map(([o, l]) => { const on = (v || []).includes(o); return <button key={o} type="button" aria-pressed={on} disabled={ro} className={on ? 'on' : ''} onClick={() => set(on ? (v || []).filter(x => x !== o) : [...(v || []), o])}>{l}</button>; })}
          </div>)}
        {it.t === 'num' && <span className="ppi-num"><input className="field" inputMode="decimal" value={v ?? ''} disabled={ro} onChange={e => set(e.target.value)} aria-label={it.l} />{it.u && <small>{it.u}</small>}</span>}
        {it.t === 'text' && <input className="field" value={v ?? ''} disabled={ro} maxLength={500} onChange={e => set(e.target.value)} aria-label={it.l} />}
        {it.t === 'datetime' && <input type="datetime-local" className="field" value={v ?? ''} disabled={ro} onChange={e => set(e.target.value)} aria-label={it.l} />}
        {it.t === 'time' && <input type="time" className="field" value={v ?? ''} disabled={ro} onChange={e => set(e.target.value)} aria-label={it.l} />}
      </div>
    </div>
  );
}
export function BundleMeter({ items, ans, compact }) {
  const b = bundleOf(items, ans);
  const total = (items || []).filter(i => i.b && visible(i, ans)).length;
  if (!total) return null;
  const p = pct(b.met, b.eligible);
  return (
    <div className={`ppi-meter ${compact ? 'sm' : ''}`} title={b.miss.length ? `Belum patuh: ${b.miss.join('; ')}` : undefined}>
      <span>{b.eligible ? <>Bundle patuh <b>{b.met}/{b.eligible}</b>{b.eligible < total && <small> · {total - b.eligible} belum diisi/N/A</small>}</> : <>Bundle <small>belum diisi · {total} elemen</small></>}</span>
      <i><em style={{ width: `${p ?? 0}%` }} className={p == null ? '' : p >= 85 ? 'ok' : p >= 60 ? 'warn' : 'bad'} /></i>
      <b className="ppi-meter-v">{p == null ? '—' : `${p}%`}</b>
    </div>
  );
}
/* Ringkas jawaban untuk riwayat: hanya temuan positif & bundle tidak patuh */
export function answerHighlights(items, ans) {
  const out = [];
  for (const it of items || []) {
    const v = ans?.[it.k]; if (v == null || v === '') continue;
    if (it.b && !(it.b.na || []).includes(v) && !(it.b.good || ['ya']).includes(v)) out.push(['bad', it.l]);
    else if (!it.b && it.t === 'yn' && v === 'ya') out.push(['pos', it.l]);
    else if (it.k === 'vip' && Number(v) >= 2) out.push(['pos', `VIP ${v}`]);
  }
  return out;
}
export function downloadCsv(name, rows) {
  const esc = v => { const s = String(v ?? ''); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const blob = new Blob(['﻿' + rows.map(r => r.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
