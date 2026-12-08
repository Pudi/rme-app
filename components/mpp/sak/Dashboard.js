'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Building2, FileCheck2, Award, AlertTriangle, RefreshCw, Link2, Search, Eye, TrendingUp, BarChart3, Layers, ChevronRight, ChevronLeft, Download, Info, Gauge, Bot, ShieldCheck, DatabaseZap } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { CountUp, Ring, Skel, Empty, ago } from '../common';
import { TYPE, TypeTag, ScoreBar, BandTag, SevBadge, FBadge, TrendChart, fmtPct, pctOf, band } from './common';

const SEG = [['', 'Semua layanan'], ['IGD', 'IGD'], ['RJ', 'Rawat Jalan'], ['RI', 'Rawat Inap']];

export default function SakDashboard({ nav, go }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [period, setPeriod] = useState(nav.period || '');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState(false);
  const [qq, setQ] = useState('');
  const [scope, setScope] = useState('pop');
  const [page, setPage] = useState(1);
  const PER = 12;
  useEffect(() => { try { const t = localStorage.getItem('sa-type'); if (t) setType(t); } catch {} }, []);
  const pickType = t => { setType(t); try { localStorage.setItem('sa-type', t); } catch {} };
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try { setD(await api(`/api/mpp/sak?${new URLSearchParams({ view: 'dashboard', period_id: period, type })}`, 'GET', null, { background: bg })); }
    catch (e) { toast('Gagal memuat dashboard SAK', e.message, 'danger'); } finally { setBusy(false); }
  }, [period, type, toast]);
  useEffect(() => { load(); }, [load]);

  const thr = d?.cfg?.thresholds;
  const rows = useMemo(() => (d?.sessions || []).map(s => ({ ...s, pct: pctOf(s.progress?.num, s.progress?.den), prog: pctOf(s.progress?.done, s.progress?.total) }))
    .filter(s => !qq || `${s.unit_name} ${TYPE[s.service_type]?.label}`.toLowerCase().includes(qq.toLowerCase())), [d, qq]);
  const units = useMemo(() => [...rows].filter(r => r.pct != null).sort((a, b) => b.pct - a.pct), [rows]);
  const recap = useMemo(() => scope === 'pop' ? rows.filter(r => r.population_n > 0 || r.sample_n > 0) : rows, [rows, scope]);
  const pages = Math.max(1, Math.ceil(recap.length / PER));
  useEffect(() => { setPage(1); }, [qq, scope, type, period]);
  const shown = recap.slice((Math.min(page, pages) - 1) * PER, Math.min(page, pages) * PER);

  if (!d) return <Skel n={6} h={110} />;
  const k = d.kpi;
  if (!d.period) return (
    <section className="card"><Empty icon={FileCheck2} title="Belum ada periode evaluasi">
      Mulai dari tab <b>Sesi Evaluasi</b>: buat periode (mis. Triwulan I), pilih unit layanan, lalu sistem menghitung populasi dan sampel secara otomatis.
      <span className="sa-empty-act"><button className="btn primary" onClick={() => go({ tab: 'sessions' })}>Buka Sesi Evaluasi <ChevronRight size={15} /></button></span>
    </Empty></section>
  );

  return (
    <div className="sa-dash">
      <div className="sa-toolbar card">
        <label className="sa-period"><span>Periode</span>
          <select className="field" value={d.period.id} onChange={e => { setPeriod(e.target.value); go({ period: e.target.value }, true); }} aria-label="Periode evaluasi">
            {d.periods.map(p => <option key={p.id} value={p.id}>{p.name}{p.sessions ? '' : ' (belum ada sesi)'}</option>)}
          </select></label>
        <div className="seg sa-seg" role="tablist" aria-label="Jenis layanan">
          {SEG.map(([v, l]) => <button key={v} role="tab" aria-selected={type === v} className={type === v ? 'on' : ''} onClick={() => pickType(v)}>{l}</button>)}
        </div>
        <span className={`sa-integ ${d.integration.ok ? 'ok' : 'bad'}`} title="Bukti dibaca langsung (read-only) dari RME: pengkajian, asuhan keperawatan SDKI/SLKI/SIKI, CPPT, TTV, tim PPA">
          <Link2 size={14} aria-hidden="true" /> Integrasi RME: <b>{d.integration.ok ? 'Aktif' : 'Gangguan'}</b>{d.integration.last_data && <small> · data terbaru {ago(d.integration.last_data)}</small>}
        </span>
        <div className="sa-tool-r">
          <a className="btn" href={`/api/mpp/sak?view=export&period_id=${d.period.id}`} title="Ekspor agregat tanpa identitas pasien (FR-028)"><Download size={15} /> <span className="hide-sm">Ekspor</span></a>
          <button className="btn" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={15} className={busy ? 'spin' : ''} /> <span className="hide-sm">Perbarui</span></button>
        </div>
      </div>

      <section className="sa-kpis" aria-label="Indikator utama">
        <Kpi i={0} tone="indigo" icon={Building2} label="Cakupan evaluasi" big={<><CountUp n={k.units_eval} /> <small>/ {k.units_total} unit</small></>}
          sub={`${k.units_final} unit final · populasi ${k.population.toLocaleString('id-ID')} episode`} onClick={() => go({ tab: 'sessions' })} />
        <Kpi i={1} tone="teal" icon={FileCheck2} label="Berkas dievaluasi" big={<><CountUp n={k.samples_done} /> <small>/ {k.samples}</small></>}
          sub={`${fmtPct(pctOf(k.samples_done, k.samples))} dari sampel dinamis`} ring={pctOf(k.samples_done, k.samples)} />
        <Kpi i={2} tone="brand" icon={Award} label={`Skor kepatuhan${k.preliminary ? ' (sementara)' : ''}`} big={fmtPct(k.score)}
          sub={k.delta != null ? <span className={k.delta >= 0 ? 't-ok' : 't-bad'}>{k.delta >= 0 ? '▲' : '▼'} {Math.abs(k.delta).toLocaleString('id-ID')} poin dari {k.prev_name}</span> : `${k.num} Ya dari ${k.den} indikator tervalidasi`} />
        <Kpi i={3} tone="amber" icon={AlertTriangle} label="Temuan prioritas" big={<CountUp n={k.findings_high} />}
          sub={k.findings_overdue ? <span className="t-bad">{k.findings_overdue} RTL terlambat · {k.findings_open} terbuka</span> : `${k.findings_open} temuan terbuka`} onClick={() => go({ tab: 'findings' })} />
      </section>

      {!thr?.approved && <p className="sa-note"><Info size={15} aria-hidden="true" /> Label mutu (Baik/Perlu Tindak Lanjut) belum ditampilkan karena ambang kategori belum disahkan tata kelola mutu (BR-015). Angka yang tampil adalah persentase numerik dan status proses.</p>}

      <div className="mp-grid">
        <section className="card mp-card" style={{ '--i': 1 }}>
          <header className="mp-card-h"><h3><TrendingUp size={17} aria-hidden="true" /> Tren kepatuhan SAK</h3><small className="muted">{d.trend.length} periode terakhir</small></header>
          <div className="sa-trend-wrap"><TrendChart data={d.trend} /></div>
        </section>
        <section className="card mp-card" style={{ '--i': 2 }}>
          <header className="mp-card-h"><h3><BarChart3 size={17} aria-hidden="true" /> Kepatuhan per unit</h3><small className="muted">{units.length} unit bernilai</small></header>
          {units.length ? <div className="sa-cols" role="list">
            {units.slice(0, 8).map((u, i) => {
              const b = band(u.pct, thr);
              return (
                <button key={u.id} role="listitem" className={`sa-col t-${b?.tone || 'brand'}`} style={{ '--h': `${Math.max(4, u.pct)}%`, '--i': i }} onClick={() => go({ tab: 'sessions', s: u.id })} title={`${u.unit_name}: ${fmtPct(u.pct)}`}>
                  <b>{Math.round(u.pct)}%</b><span className="sa-col-bar" /><small>{u.unit_name.replace(/^Poli /, '')}</small>
                </button>
              );
            })}
          </div> : <p className="muted small">Belum ada indikator tervalidasi pada periode ini.</p>}
        </section>
        <section className="card mp-card" style={{ '--i': 3 }}>
          <header className="mp-card-h"><h3><Layers size={17} aria-hidden="true" /> Domain instrumen SAK</h3></header>
          <ul className="sa-domains">
            {d.domains.length ? d.domains.map((x, i) => (
              <li key={x.code} style={{ '--i': i }}><span className="sa-dcode">{x.code}</span><span className="sa-dname">{x.name}</span><ScoreBar pct={x.pct} thr={thr} label={x.name} /></li>
            )) : <li className="muted small">Belum ada data domain.</li>}
          </ul>
        </section>
      </div>

      <div className="mp-grid">
        <section className="card mp-card mp-span2" style={{ '--i': 4 }}>
          <header className="mp-card-h"><h3><Gauge size={17} aria-hidden="true" /> Rekap kepatuhan per unit layanan</h3>
            <label className="field kp-search sa-search"><Search size={16} aria-hidden="true" /><input type="search" value={qq} onChange={e => setQ(e.target.value)} placeholder="Cari unit layanan…" aria-label="Cari unit layanan" /></label>
            <div className="seg sa-seg" role="tablist" aria-label="Cakupan unit">
              {[['pop', `Berpopulasi (${rows.filter(r => r.population_n > 0 || r.sample_n > 0).length})`], ['all', `Semua (${rows.length})`]].map(([v, l]) => <button key={v} role="tab" aria-selected={scope === v} className={scope === v ? 'on' : ''} onClick={() => setScope(v)}>{l}</button>)}
            </div>
          </header>
          {recap.length ? (<>
            <div className="sa-recap" role="table" aria-label="Rekap per unit">
              <div className="sa-rh" role="row"><span role="columnheader">Unit layanan</span><span role="columnheader">Populasi · Sampel</span><span role="columnheader">Progres validasi</span><span role="columnheader">Kepatuhan</span><span role="columnheader">Status</span><span role="columnheader" className="sr-only">Aksi</span></div>
              {shown.map((s, i) => (
                <div key={s.id} className="sa-rr" role="row" style={{ '--i': Math.min(i, 12) }}>
                  <span role="cell" className="sa-ru"><b>{s.unit_name}</b><TypeTag t={s.service_type} /></span>
                  <span role="cell" className="sa-rn"><b>{s.population_n ?? '—'}</b> <small>N</small> · <b>{s.sample_n ?? '—'}</b> <small>n</small></span>
                  <span role="cell"><span className="sa-prog" aria-label={`Progres ${fmtPct(s.prog)}`}><i style={{ '--w': `${s.prog || 0}%` }} /></span><small className="muted">{s.progress?.done || 0}/{s.progress?.total || 0}</small></span>
                  <span role="cell"><ScoreBar pct={s.pct} thr={thr} /></span>
                  <span role="cell"><BandTag pct={s.status === 'FINAL' ? s.pct : null} thr={thr} status={s.status} /></span>
                  <span role="cell"><button className="btn sm sa-eye" onClick={() => go({ tab: 'sessions', s: s.id })} aria-label={`Buka sesi ${s.unit_name}`}><Eye size={15} /></button></span>
                </div>
              ))}
            </div>
            {pages > 1 && <div className="kp-pager">
              <span className="muted small">Halaman {Math.min(page, pages)} dari {pages} · {recap.length} unit</span>
              <div className="row"><button className="btn" disabled={page <= 1} onClick={() => setPage(x => x - 1)} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
                <button className="btn" disabled={page >= pages} onClick={() => setPage(x => x + 1)} aria-label="Berikutnya"><ChevronRight size={16} /></button></div>
            </div>}
          </>) : <Empty icon={Search} title={qq ? 'Tidak ada unit yang cocok' : scope === 'pop' && rows.length ? 'Belum ada unit dengan populasi' : 'Belum ada sesi pada periode ini'}>{!qq && (scope === 'pop' && rows.length ? 'Pilih "Semua" untuk melihat seluruh unit.' : 'Buat sesi evaluasi untuk unit layanan dari tab Sesi Evaluasi.')}</Empty>}
        </section>
        <section className="card mp-card" style={{ '--i': 5 }}>
          <header className="mp-card-h"><h3><AlertTriangle size={17} aria-hidden="true" /> Prioritas tindak lanjut</h3>
            <button className="btn sm" onClick={() => go({ tab: 'findings' })}>Semua ({k.findings_open}) <ChevronRight size={14} /></button></header>
          {d.findings.length ? <ol className="sa-prio">
            {d.findings.map((f, i) => (
              <li key={f.id}><button onClick={() => go({ tab: 'findings', f: f.id })}>
                <span className={`sa-num sev-${f.severity}`}>{i + 1}</span>
                <span className="sa-prio-t"><b>{f.title}</b><small>{f.unit_name} · {f.sample_count}/{f.sample_total} berkas</small></span>
                <span className="sa-prio-r"><SevBadge s={f.severity} />{f.overdue ? <span className="sa-pill f-late">Terlambat</span> : <FBadge s={f.status} />}</span>
              </button></li>
            ))}
          </ol> : <Empty icon={ShieldCheck} title="Tidak ada temuan terbuka">Temuan dibentuk otomatis saat sesi difinalisasi.</Empty>}
        </section>
      </div>

      {d.metrics && <section className="card mp-card sa-metrics" style={{ '--i': 6 }}>
        <header className="mp-card-h"><h3><Bot size={17} aria-hidden="true" /> Kinerja mesin aturan & proses</h3><small className="muted">Metrik keberhasilan produk (bab 12)</small></header>
        <div className="sa-mgrid">
          <Metric label="Automation coverage" v={d.metrics.automation} hint="Indikator diputus otomatis oleh aturan deterministik" />
          <Metric label="Evidence availability" v={d.metrics.evidence} hint="Hasil indikator yang memiliki bukti RME" />
          <Metric label="Auditor review rate" v={d.metrics.review} hint="Hasil yang sudah divalidasi auditor" />
          <Metric label="Koreksi auditor" v={d.metrics.override} hint="Hasil mesin yang diubah auditor (bahan kalibrasi aturan)" tone="amber" />
          <Metric label="RTL closure rate" v={d.metrics.closure} hint="Temuan jatuh tempo yang selesai terverifikasi" tone="teal" />
        </div>
        {d.integration.nodata > 0 && <p className="sa-note warn"><DatabaseZap size={15} aria-hidden="true" /> {d.integration.nodata} hasil indikator berstatus <b>Tidak Ada Data</b> — bukan otomatis nilai 0; auditor memverifikasi sumber (BR-010).</p>}
      </section>}
    </div>
  );
}

function Kpi({ i, tone, icon: I, label, big, sub, ring, onClick }) {
  const body = (<>
    <span className="mp-kic" aria-hidden="true">{ring != null ? <Ring pct={ring} size={46} stroke={5} tone={tone}><I size={17} /></Ring> : <I size={21} />}</span>
    <span className="mp-kt"><span>{label}</span><b>{big}</b><small>{sub}</small></span>
  </>);
  return onClick ? <button className={`mp-kpi sa-kpi t-${tone}`} style={{ '--i': i }} onClick={onClick}>{body}</button> : <div className={`mp-kpi sa-kpi t-${tone}`} style={{ '--i': i }}>{body}</div>;
}
function Metric({ label, v, hint, tone = 'indigo' }) {
  return <div className={`sa-metric t-${tone}`} title={hint}><Ring pct={v || 0} size={58} stroke={6} tone={tone}><b className="sa-mv">{v == null ? '—' : `${Math.round(v)}%`}</b></Ring><span><b>{label}</b><small>{hint}</small></span></div>;
}
