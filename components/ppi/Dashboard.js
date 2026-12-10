'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { RefreshCw, Activity, Clock, AlertTriangle, ClipboardCheck, ShieldAlert, ListTodo, HandHelping, ChevronRight } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { PpiHero, TypeChip, Pill } from './common';

const fmtV = (v, u) => v == null ? '—' : `${String(v).replace('.', ',')}${u === 'rasio' ? '' : ` ${u}`}`;
/* Dashboard PPI (bab 9.4): kondisi hari ini + indikator bulan berjalan + tren 6 bulan */
export default function Dashboard() {
  const toast = useToast();
  const [d, setD] = useState(null);
  const load = useCallback(bg => api('/api/ppi/dashboard', 'GET', undefined, { background: bg }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(true); }, [load]);
  const act = d?.active || [];
  const sum = k => act.reduce((a, x) => a + (Number(x[k]) || 0), 0);
  const KPI = d ? [
    ['Surveilans aktif', sum('n'), Activity, '', '/ppi/pasien'], ['Belum dimonitor hari ini', sum('missing'), Clock, sum('missing') ? 'warn' : '', '/ppi/pasien?attention=1'],
    ['Lewat batas hari alat', sum('overdue'), AlertTriangle, sum('overdue') ? 'danger' : '', '/ppi/pasien?attention=1'],
    ['Kandidat menunggu validasi', d.candidates.open, ClipboardCheck, d.candidates.high ? 'danger' : d.candidates.open ? 'warn' : '', '/ppi/validasi'],
    ['HAIs terkonfirmasi bulan ini', d.candidates.confirmed_month, ShieldAlert, d.candidates.confirmed_month ? 'danger' : 'ok', '/ppi/laporan'],
    ['Tindak lanjut terbuka', d.actions.open, ListTodo, d.actions.overdue ? 'danger' : '', '/ppi/tindak-lanjut'],
    ['Audit program bulan ini', d.audits_month, HandHelping, '', '/ppi/audit'],
  ] : [];
  const rates = (d?.indicators || []).filter(i => i.measure === 'RATE');
  const others = (d?.indicators || []).filter(i => i.measure !== 'RATE');
  return (
    <div className="ppi-page">
      <PpiHero title="Dashboard Surveilans PPI" active="svc.ppi.dashboard" sub={d ? `Periode ${d.period} · data langsung dari EHR, IBS & Bed Management` : 'Memuat…'}
        right={<button className="btn ppi-ghost" onClick={() => load(false)} aria-label="Muat ulang"><RefreshCw size={15} /> <span className="hide-sm">Muat ulang</span></button>} />
      <div className="ppi-kpis">
        {KPI.map(([l, v, I, tone, href]) => <Link key={l} href={href} className={`ppi-kpi ${tone}`}><I size={18} aria-hidden="true" /><b>{v ?? 0}</b><span>{l}</span></Link>)}
      </div>
      <section className="card">
        <h3 className="ppi-h3">Surveilans aktif per jenis</h3>
        <div className="ppi-types">
          {(d?.types || []).filter(t => t.kind !== 'PROGRAM' && t.active).map(t => { const x = act.find(a => a.type_code === t.code) || {}; return (
            <Link key={t.code} href={`/ppi/pasien?type=${t.code}`} className="ppi-type" style={{ '--c': t.color }}>
              <TypeChip code={t.code} label={t.short} color={t.color} />
              <b>{x.n || 0}</b><small>{t.kind === 'PROCEDURE' ? 'dalam follow-up' : 'pasien'}</small>
              <span>{x.missing ? <Pill tone="warn">{x.missing} belum dimonitor</Pill> : null}{x.overdue ? <Pill tone="danger">{x.overdue} lewat batas</Pill> : null}{x.cand ? <Pill tone="danger">{x.cand} kandidat</Pill> : null}</span>
            </Link>); })}
        </div>
      </section>
      <div className="ppi-two">
        <section className="card">
          <h3 className="ppi-h3">Angka HAIs — {d?.period} <small>(hanya kasus tervalidasi)</small></h3>
          <div className="ppi-ind">
            {rates.map(i => <IndRow key={i.code} i={i} trend={d.trend.map(t => [t.period, t.values[i.code]])} />)}
          </div>
        </section>
        <section className="card">
          <h3 className="ppi-h3">Kepatuhan & pemakaian alat</h3>
          <div className="ppi-ind">{others.map(i => <IndRow key={i.code} i={i} trend={d.trend.map(t => [t.period, t.values[i.code]])} />)}</div>
        </section>
      </div>
      <p className="ppi-foot">Definisi kasus, numerator/denominator & target mengikuti keputusan Komite PPI (Permenkes 27/2017; Standar Akreditasi RS KMK HK.01.07/MENKES/1596/2024 bab PPI). Kandidat dari sistem bukan diagnosis HAIs sebelum divalidasi IPCN.</p>
    </div>
  );
}
export function IndRow({ i, trend }) {
  const vals = (trend || []).map(t => t[1]).filter(v => v != null);
  const max = Math.max(...vals, i.target || 0, 0.0001);
  return (
    <div className={`ppi-ir ${i.ok === false ? 'bad' : i.ok ? 'ok' : ''}`}>
      <div><b>{i.name}</b><small>{i.num} / {i.den} {i.denominator_label.toLowerCase()}{i.target != null ? ` · target ${i.direction === 'lower' ? '≤' : '≥'} ${String(i.target).replace('.', ',')}${i.unit === 'rasio' ? '' : ` ${i.unit}`}` : ''}</small></div>
      {trend && <span className="ppi-spark" aria-label={`Tren 6 bulan ${i.name}`}>{trend.map(([p, v]) => <i key={p} title={`${p}: ${fmtV(v, i.unit)}`} style={{ height: `${v == null ? 4 : Math.max(8, (v / max) * 100)}%` }} className={v == null ? 'nil' : ''} />)}</span>}
      <em>{fmtV(i.value, i.unit)}</em>
    </div>
  );
}
export function ChevronLink({ href, children }) { return <Link href={href} className="ppi-link">{children}<ChevronRight size={14} aria-hidden="true" /></Link>; }
