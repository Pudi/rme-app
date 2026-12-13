'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CalendarClock, ChevronRight, ClipboardList, FileWarning, Gauge, ListChecks, LogOut, RefreshCw, Search, SlidersHorizontal, UserCheck } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { useCan } from '../Shell';
import { CX_LABEL, READY_LABEL } from '@/lib/dps-const';

/* Dashboard Pemulangan Pasien (Blueprint DPS bab 17): antrian kerja per tahap + indikator mutu.
   Cakupan data mengikuti hak (unit ruangan / tim asuhan / akses penuh MPP). */
const STAGE = {
  SCREEN_OVERDUE: ['Skrining terlambat', 'danger'], SCREEN_PENDING: ['Perlu skrining', 'warn'], PLANNING: ['Perencanaan', ''], PREPARATION: ['Persiapan', 'info'],
  BARRIER: ['Ada hambatan', 'warn'], READY_REVIEW: ['Siap review DPJP', 'ok'], APPROVED: ['Disetujui DPJP', 'ok'],
};
const FILTERS = [['', 'Semua aktif', ClipboardList], ['SCREEN_OVERDUE', 'Skrining terlambat', AlertTriangle], ['SCREEN_PENDING', 'Perlu skrining', ListChecks], ['BARRIER', 'Hambatan', AlertTriangle],
  ['READY_REVIEW', 'Siap review DPJP', UserCheck], ['APPROVED', 'Disetujui pulang', LogOut], ['no_summary', 'Pulang tanpa resume final', FileWarning], ['undelivered', 'Resume belum diserahkan', FileWarning], ['discharged', 'Sudah pulang', LogOut]];
const fmtD = v => (v ? new Date(`${String(v).slice(0, 10)}T00:00:00`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short' }) : '—');
const iso = d => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

export default function Dashboard() {
  const toast = useToast();
  const cfg = useCan('svc.pulang.config').read;
  const [d, setD] = useState(null);
  const [f, setF] = useState({ filter: '', ward: '', from: iso(new Date(Date.now() - 29 * 864e5)), to: iso(new Date()) });
  const [qq, setQ] = useState('');
  const load = useCallback(bg => api(`/api/dps/dashboard?${new URLSearchParams(f)}`, 'GET', undefined, { background: bg }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, toast]);
  useEffect(() => { load(true); }, [load]);
  const toks = qq.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (d?.rows || []).filter(r => !toks.length || toks.every(t => [r.name, r.mrn, r.number, r.ward, r.room, r.bed, r.dpjp].join(' ').toLowerCase().includes(t.replace(/^0+(?=\d)/, ''))));
  const cnt = k => (k === '' ? d?.counts.all : d?.counts[k]) ?? 0;
  return (
    <div className="dps-page">
      <section className="dps-hero">
        <div className="dps-hero-top">
          <span className="dps-hero-ic"><LogOut size={22} /></span>
          <div className="dps-hero-t"><small>Pemulangan Pasien · AKP 5–6</small><h2>Discharge Planning & Resume Pulang</h2>
            <span>Pantau skrining, kesiapan, keputusan DPJP, dan kelengkapan resume pulang pasien rawat inap.</span></div>
          <div className="dps-hero-r">
            {cfg && <Link className="btn dps-ghost" href="/pemulangan/konfigurasi"><SlidersHorizontal size={15} /> <span className="hide-sm">Konfigurasi</span></Link>}
            <button className="btn dps-ghost" onClick={() => load(false)} aria-label="Muat ulang"><RefreshCw size={15} /></button>
          </div>
        </div>
        <div className="dps-filt">
          <label className="dps-srch"><Search size={15} /><input className="field" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari nama, No. RM, ruang, DPJP" /></label>
          <select className="field" value={f.ward} onChange={e => setF(x => ({ ...x, ward: e.target.value }))} aria-label="Ruang"><option value="">Semua ruang</option>{(d?.wards || []).map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <span className="dps-per"><CalendarClock size={15} /><input type="date" className="field" value={f.from} max={f.to} onChange={e => setF(x => ({ ...x, from: e.target.value }))} aria-label="Dari" /> – <input type="date" className="field" value={f.to} min={f.from} onChange={e => setF(x => ({ ...x, to: e.target.value }))} aria-label="Sampai" /></span>
        </div>
      </section>

      <section className="dps-kpis" aria-label="Indikator mutu">
        {(d?.kpi || []).map(k => <div key={k.code} className={`dps-kpi ${k.code === 'delayed' ? (k.value ? 'warn' : 'ok') : k.value == null ? '' : k.code === 'barrier' ? (k.value > 30 ? 'warn' : '') : k.value >= 90 ? 'ok' : k.value >= 70 ? 'warn' : 'danger'}`}>
          <span>{k.label}</span><b>{k.value == null ? '—' : k.code === 'delayed' ? k.value : `${String(k.value).replace('.', ',')}%`}</b><small>{k.note}</small></div>)}
      </section>
      <p className="dps-foot"><Gauge size={13} /> Definisi operasional awal Blueprint bab 17 — target ditetapkan Komite Mutu setelah baseline. Periode pasien pulang {fmtD(f.from)} – {fmtD(f.to)}.</p>

      <section className="card dps-list">
        <div className="dps-tabs" role="tablist">{FILTERS.map(([k, l, I]) => <button key={k || 'all'} role="tab" aria-selected={f.filter === k} className={f.filter === k ? 'on' : ''} onClick={() => setF(x => ({ ...x, filter: k }))}>
          <I size={14} /> {l} <em>{cnt(k)}</em></button>)}</div>
        {!d ? <p className="muted dps-empty">Memuat…</p> : rows.length === 0 ? <p className="muted dps-empty">Tidak ada pasien pada filter ini.</p> :
          <ul className="dps-rows">{rows.map(r => { const [sl, st] = STAGE[r.stage] || ['', '']; return (
            <li key={r.encounter_id}><Link href={`/rme/ehr/${r.encounter_id}#status`} className="dps-row">
              <div className="dps-row-m"><b>{r.name}</b><small>{r.mrn} · {r.ward}{r.bed ? ` · ${r.room} / ${r.bed}` : ''} · DPJP {r.dpjp || '—'}</small></div>
              <div className="dps-row-c">
                {r.active ? <span className={`dps-pill ${st}`}>{sl}</span> : <span className="dps-pill">Pulang {fmtD(r.discharged_at)}</span>}
                {r.complexity && <span className={`dps-pill ${r.complexity === 'COMPLEX' ? 'danger' : r.complexity === 'ENHANCED' ? 'warn' : ''}`}>{CX_LABEL[r.complexity]}</span>}
                {r.readiness && r.active && <span className="dps-pill">{READY_LABEL[r.readiness]}</span>}
                <span className={`dps-pill ${['FINAL', 'AMENDED'].includes(r.summary) ? 'ok' : r.active ? '' : 'danger'}`}>Resume {{ DRAFT: 'draf', PENDING: 'menunggu DPJP', FINAL: 'final', AMENDED: 'final (addendum)' }[r.summary] || 'belum'}</span>
              </div>
              <div className="dps-row-n"><span>LOS <b>{r.los ?? '—'}</b></span><span className={r.edd_passed ? 'bad' : ''}>EDD <b>{fmtD(r.edd)}</b></span>{r.barriers > 0 && <span className="bad">{r.barriers} hambatan</span>}</div>
              <ChevronRight size={16} className="dps-row-go" />
            </Link></li>); })}</ul>}
      </section>
    </div>
  );
}
