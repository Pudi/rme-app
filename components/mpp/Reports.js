'use client';
import { useCallback, useEffect, useState } from 'react';
import { Download, RefreshCw, Clock, Activity, CalendarCheck, Route, ClipboardCheck, CheckCircle2, ListTodo, TrendingUp, BookOpen } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import { MppHero, Ring, Skel, Empty, CountUp } from './common';

const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(new Date());
const PRESETS = [['month', 'Bulan ini'], ['last', 'Bulan lalu'], ['30', '30 hari'], ['90', '90 hari']];
function range(p) {
  const t = today(); const [y, m] = t.split('-').map(Number);
  if (p === 'month') return [t.slice(0, 8) + '01', t];
  if (p === 'last') { const s = new Date(Date.UTC(y, m - 2, 1)), e = new Date(Date.UTC(y, m - 1, 0)); return [s.toISOString().slice(0, 10), e.toISOString().slice(0, 10)]; }
  const n = Number(p); return [new Date(Date.now() - (n - 1) * 86400000).toISOString().slice(0, 10), t];
}

export default function Reports() {
  const toast = useToast();
  const canExport = useCan('svc.mpp.report').write;
  const [preset, setPreset] = useState('month');
  const [[from, to], setRange] = useState(() => range('month'));
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setD(await api(`/api/mpp/reports?from=${from}&to=${to}`)); } catch (e) { toast('Gagal memuat laporan', e.message, 'danger'); } finally { setBusy(false); }
  }, [from, to, toast]);
  useEffect(() => { load(); }, [load]);
  const k = d?.kpi;
  const maxT = Math.max(1, ...(d?.trend || []).map(x => x.n));
  const maxD = Math.max(1, ...(d?.dist || []).map(x => x.n));

  return (
    <div className="mp">
      <MppHero title="Laporan MPP" active="svc.mpp.report" sub="Indikator mutu & utilisasi rawat inap dengan definisi, periode, dan sumber yang dapat ditelusuri. Analisis per DPJP/unit perlu mempertimbangkan case mix & konteks klinis."
        right={<div className="row" style={{ flexWrap: 'nowrap' }}>
          {canExport && <a className="btn mp-ghost" href={`/api/mpp/reports?from=${from}&to=${to}&format=csv`} title="Ekspor terkontrol (dicatat di audit)"><Download size={16} /> <span className="hide-sm">CSV</span></a>}
          <button className="btn mp-ghost" onClick={load} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /></button></div>}>
        <div className="mp-filters">
          <div className="mp-chips">{PRESETS.map(([k2, l]) => <button key={k2} type="button" className={preset === k2 ? 'on' : ''} onClick={() => { setPreset(k2); setRange(range(k2)); }}>{l}</button>)}</div>
          <input type="date" className="field" value={from} max={to} onChange={e => { setPreset(''); setRange([e.target.value, to]); }} aria-label="Dari tanggal" />
          <input type="date" className="field" value={to} min={from} max={today()} onChange={e => { setPreset(''); setRange([from, e.target.value]); }} aria-label="Sampai tanggal" />
        </div>
      </MppHero>

      {!d ? <Skel n={6} h={96} /> : (<>
        <section className="mp-kpis" aria-label="Indikator periode">
          <RK i={0} icon={Clock} tone="indigo" label="Average LOS" v={k.alos} unit="hari" sub={`${k.discharged} pasien pulang`} />
          <RK i={1} icon={TrendingUp} tone={k.avg_variance > 0 ? 'rose' : 'teal'} label="Rata-rata variance LOS" v={(k.avg_variance > 0 ? '+' : '') + k.avg_variance} unit="hari" sub={`${k.over_target} melebihi target`} />
          <RK i={2} icon={Activity} tone="teal" label="BOR periode" v={k.bor} unit="%" ring={k.bor} sub={`${k.bed_days} hari rawat · ${k.capacity} TT`} />
          <RK i={3} icon={CalendarCheck} tone="brand" label="Cakupan discharge plan" v={k.plan_coverage} unit="%" ring={k.plan_coverage} sub={`Delayed discharge ${k.delayed_rate}% (dari ${k.with_edd} ber-EDD)`} />
          <RK i={4} icon={Route} tone="violet" label="Kepatuhan Clinical Pathway" v={k.cp_compliance ?? '—'} unit={k.cp_compliance != null ? '%' : ''} ring={k.cp_compliance} sub={`${k.cp_patients} pasien ber-CP`} />
          <RK i={5} icon={ClipboardCheck} tone="amber" label="Claim readiness rate" v={k.claim_ready} unit="%" ring={k.claim_ready} sub="Episode dengan checklist wajib lengkap" />
          <RK i={6} icon={CheckCircle2} tone="teal" label="MPP case resolution" v={k.case_resolution ?? '—'} unit={k.case_resolution != null ? '%' : ''} sub={`${k.cases_closed} case ditutup`} />
          <RK i={7} icon={ListTodo} tone="indigo" label="Task on-time completion" v={k.task_ontime ?? '—'} unit={k.task_ontime != null ? '%' : ''} sub={`${k.tasks_done} tugas selesai`} />
        </section>

        <div className="mp-grid">
          <section className="card mp-card mp-span2" style={{ '--i': 1 }}>
            <header className="mp-card-h"><h3><TrendingUp size={17} /> Tren pasien pulang & ALOS harian</h3></header>
            {d.trend.some(x => x.n) ? <div className="mp-trend" role="img" aria-label="Tren harian">{d.trend.map((x, i) => (
              <span key={x.date} className="mp-tcol" style={{ '--h': `${(x.n / maxT) * 100}%`, '--i': i }} title={`${x.date}: ${x.n} pulang · ALOS ${x.alos}`}><i /></span>))}</div>
              : <Empty icon={TrendingUp} title="Belum ada pasien pulang pada periode ini" />}
            <div className="mp-trend-x"><span>{from}</span><span>{to}</span></div>
          </section>
          <section className="card mp-card" style={{ '--i': 2 }}>
            <header className="mp-card-h"><h3><Clock size={17} /> Distribusi LOS</h3></header>
            <ul className="mp-bars">{d.dist.map((x, i) => <li key={x.label} style={{ '--i': i }}><span>{x.label} hari</span><span className="mp-bar"><span style={{ '--w': `${(x.n / maxD) * 100}%` }} /></span><b>{x.n}</b></li>)}</ul>
          </section>
          <section className="card mp-card mp-span2" style={{ '--i': 3 }}>
            <header className="mp-card-h"><h3>Per ruangan</h3></header>
            {d.by_ward.length ? <div className="tbl-wrap"><table className="mp-tbl"><thead><tr><th>Ruangan</th><th>Pulang</th><th>ALOS</th><th>Rata variance</th><th>Lewat target</th><th>Claim ready</th></tr></thead>
              <tbody>{d.by_ward.map(w => <tr key={w.ward}><td>{w.ward}</td><td>{w.n}</td><td>{w.alos}</td><td className={w.avg_var > 0 ? 't-bad' : ''}>{w.avg_var > 0 ? '+' : ''}{w.avg_var}</td><td>{w.over}</td><td>{w.claim}%</td></tr>)}</tbody></table></div> : <p className="muted">Belum ada data.</p>}
          </section>
          <section className="card mp-card" style={{ '--i': 4 }}>
            <header className="mp-card-h"><h3>Alasan perpanjangan LOS</h3></header>
            {d.reasons.length ? <ul className="mp-bars">{d.reasons.map((r, i) => <li key={r.reason} style={{ '--i': i }}><span>{r.reason}</span><span className="mp-bar"><span style={{ '--w': `${(r.n / d.reasons[0].n) * 100}%` }} /></span><b>{r.n}</b></li>)}</ul> : <p className="muted">Belum ada alasan tercatat.</p>}
          </section>
          <section className="card mp-card" style={{ '--i': 5 }}>
            <header className="mp-card-h"><h3>Hambatan per kategori</h3></header>
            {d.barriers.length ? <ul className="mp-bars">{d.barriers.map((b, i) => <li key={b.label} style={{ '--i': i }}><span>{b.label}</span><span className="mp-bar"><span style={{ '--w': `${(b.n / d.barriers[0].n) * 100}%` }} /></span><b>{b.resolved}/{b.n}</b></li>)}</ul> : <p className="muted">Belum ada hambatan.</p>}
          </section>
          <section className="card mp-card" style={{ '--i': 6 }}>
            <header className="mp-card-h"><h3>Per DPJP</h3></header>
            {d.by_dpjp.length ? <ul className="mp-wards">{d.by_dpjp.map(x => <li key={x.dpjp}><span className="mp-wn">{x.dpjp}</span><span className="mp-wv"><b>{x.n}</b> pasien · ALOS {x.alos}{x.over ? <em> · {x.over} lewat target</em> : null}</span></li>)}</ul> : <p className="muted">Belum ada data.</p>}
          </section>
          <section className="card mp-card" style={{ '--i': 7 }}>
            <header className="mp-card-h"><h3>Workload MPP</h3></header>
            {d.workload.length ? <ul className="mp-wards">{d.workload.map(x => <li key={x.nama}><span className="mp-wn">{x.nama}</span><span className="mp-wv"><b>{x.open}</b> case berjalan · {x.closed} ditutup · {x.tasks_done} tugas selesai</span></li>)}</ul> : <p className="muted">Belum ada case dengan PIC.</p>}
          </section>
          <section className="card mp-card mp-span2" style={{ '--i': 8 }}>
            <header className="mp-card-h"><h3><BookOpen size={17} /> Kamus indikator (ringkas)</h3><small className="muted">Versi metode LOS v{d.definitions.version}</small></header>
            <ul className="mp-defs"><li><b>LOS</b> {d.definitions.method}.</li><li><b>Average LOS</b> total LOS pasien pulang pada periode ÷ jumlah pasien pulang.</li><li><b>BOR</b> {d.definitions.bor}.</li>
              <li><b>Delayed discharge</b> pasien pulang setelah EDD terakhir ÷ pasien pulang yang memiliki EDD.</li><li><b>Kepatuhan CP</b> aktivitas terisi/variance beralasan ÷ aktivitas wajib (CP Engine).</li>
              <li><b>Claim readiness</b> episode dengan seluruh checklist wajib terpenuhi ÷ episode pulang. Bukan jaminan klaim diterima.</li></ul>
            <p className="mp-note">Definisi wajib disahkan pemilik indikator (Mutu/Bidang Pelayanan) sebelum dipakai sebagai laporan resmi.</p>
          </section>
        </div>
      </>)}
    </div>
  );
}

function RK({ i, icon: I, tone, label, v, unit, sub, ring }) {
  return (
    <div className={`mp-kpi t-${tone}`} style={{ '--i': i }}>
      <span className="mp-kic" aria-hidden="true">{ring != null ? <Ring pct={ring} size={44} stroke={5} tone={tone}><I size={16} /></Ring> : <I size={20} />}</span>
      <span className="mp-kt"><b>{typeof v === 'number' && Number.isInteger(v) ? <CountUp n={v} /> : v}{unit && <small> {unit}</small>}</b><span>{label}</span><small>{sub}</small></span>
    </div>
  );
}
