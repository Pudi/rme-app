'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { BedDouble, Clock, AlertTriangle, ShieldCheck, Route, ClipboardCheck, ListTodo, RefreshCw, ChevronRight, UserCheck, CalendarClock, Activity, TrendingUp } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import CostStrip from './CostStrip';
import { MppHero, CountUp, Ring, LosBar, LosBadge, CaseBadge, RiskBadge, DISCHARGE, ago, Skel, Empty } from './common';

const DSTEPS = ['NOT_STARTED', 'PLANNING', 'BARRIER_IDENTIFIED', 'READY_FOR_DPJP_REVIEW', 'MEDICALLY_APPROVED'];

export default function MppDashboard() {
  const toast = useToast();
  const census = useCan('svc.mpp.census').read;
  const [d, setD] = useState(null);
  const [f, setF] = useState({ building: '', ward: '', payer: '' });
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try { setD(await api(`/api/mpp/dashboard?${new URLSearchParams(f)}`, 'GET', null, { background: bg })); }
    catch (e) { toast('Gagal memuat dashboard', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { load(); const t = setInterval(() => load(true), 60000); return () => clearInterval(t); }, [load]);

  const k = d?.kpi;
  const wards = (d?.facets.wards || []).filter(w => !f.building || w.building_id === f.building);
  const maxDist = Math.max(1, ...(d?.dist || []).map(x => x.n));
  const losTotal = d ? Object.values(d.los_states).reduce((a, b) => a + b, 0) : 0;

  return (
    <div className="mp">
      <MppHero title="Dashboard MPP" active="svc.mpp.dashboard"
        sub="Pemantauan rawat inap: LOS, skrining & case management, discharge planning, Clinical Pathway, dan kesiapan klaim — data dibaca langsung dari Bed Management, Worklist, dan EHR."
        right={<button className="btn mp-ghost" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /> <span className="hide-sm">Perbarui</span></button>}>
        <div className="mp-filters" role="group" aria-label="Filter dashboard">
          <select className="field" value={f.building} onChange={e => setF({ ...f, building: e.target.value, ward: '' })} aria-label="Gedung">
            <option value="">Semua gedung</option>{d?.facets.buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <select className="field" value={f.ward} onChange={e => setF({ ...f, ward: e.target.value })} aria-label="Ruangan">
            <option value="">Semua ruangan</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <select className="field" value={f.payer} onChange={e => setF({ ...f, payer: e.target.value })} aria-label="Penjamin">
            <option value="">Semua penjamin</option>{d?.facets.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
          {d && <span className="mp-fresh" title="Waktu sinkronisasi data sumber (BR-015)"><i aria-hidden="true" />Sinkron {ago(d.synced_at)}{d.evaluated_at && <> · evaluasi {ago(d.evaluated_at)}</>}</span>}
        </div>
      </MppHero>

      {!d ? <Skel n={6} h={96} /> : (
        <>
          <section className="mp-kpis" aria-label="Indikator utama">
            <Kpi i={0} icon={BedDouble} tone="brand" label="Pasien rawat inap" n={k.inpatients} sub={`${k.occupied}/${k.capacity} TT terisi`} />
            <Kpi i={1} icon={Activity} tone="teal" label="BOR saat ini" n={k.bor} suffix="%" ring={k.bor} sub="Definisi RS: TT operasional" />
            <Kpi i={2} icon={Clock} tone="indigo" label="Rata-rata LOS aktif" n={k.avg_los_active} suffix=" hr" dec sub={`ALOS bulan ini ${k.alos_month} hr · ${k.discharged_month} pulang`} />
            <Kpi i={3} icon={AlertTriangle} tone="rose" label="Melebihi target LOS" n={k.over} sub={`${k.warning} mendekati target`} href={census ? '/mpp/sensus?status=over' : null} />
            <Kpi i={4} icon={UserCheck} tone="amber" label="Menunggu validasi case" n={k.pending} sub={`${k.active_cases} aktif · ${k.monitoring} monitoring`} href={census ? '/mpp/sensus?status=pending' : null} />
            <Kpi i={5} icon={ListTodo} tone="violet" label="Tugas terbuka" n={k.tasks_open} sub={k.tasks_overdue ? `${k.tasks_overdue} terlambat` : 'Tidak ada yang terlambat'} warn={k.tasks_overdue > 0} href="/mpp/tugas" />
          </section>
          {d.sak && <Link href="/mpp/sak" className="card sa-mppstrip">
            <span className="sa-mppstrip-ic" aria-hidden="true"><ClipboardCheck size={20} /></span>
            <span className="sa-mppstrip-t"><b>Evaluasi SAK · {d.sak.name}</b><small>{d.sak.final}/{d.sak.sessions} unit final · {d.sak.findings_open} temuan terbuka{d.sak.findings_overdue ? ` · ${d.sak.findings_overdue} RTL terlambat` : ''}</small></span>
            <span className="sa-mppstrip-v"><b>{d.sak.pct == null ? '—' : `${Math.round(d.sak.pct)}%`}</b><small>kepatuhan</small></span>
            <ChevronRight size={18} aria-hidden="true" />
          </Link>}

          <CostStrip />

          <div className="mp-grid">
            <section className="card mp-card mp-span2" style={{ '--i': 1 }}>
              <header className="mp-card-h"><h3><TrendingUp size={17} aria-hidden="true" /> Distribusi LOS pasien aktif</h3>
                <div className="mp-legend"><span><i className="l-ok" />Sesuai target</span><span><i className="l-over" />Melebihi target</span></div></header>
              <div className="mp-hist" role="img" aria-label="Histogram lama rawat">
                {d.dist.map((x, i) => (
                  <div key={x.label} className="mp-hcol" style={{ '--i': i }}>
                    <span className="mp-hval">{x.n}</span>
                    <span className="mp-hbar" style={{ '--h': `${(x.n / maxDist) * 100}%` }}>
                      <span className="over" style={{ '--h': x.n ? `${(x.over / x.n) * 100}%` : '0%' }} />
                    </span>
                    <span className="mp-hlab">{x.label}<small>hari</small></span>
                  </div>
                ))}
              </div>
              <div className="mp-stack" role="img" aria-label="Status LOS">
                {['NORMAL', 'WARNING', 'OVER', 'ESCALATE'].map(s => d.los_states[s] ? <span key={s} className={`s-${s}`} style={{ flex: d.los_states[s] }} title={`${s}: ${d.los_states[s]}`} /> : null)}
                {!losTotal && <span className="s-empty" style={{ flex: 1 }} />}
              </div>
              <div className="mp-stack-l">{['NORMAL', 'WARNING', 'OVER', 'ESCALATE'].map(s => <span key={s}><LosBadge s={s} /> <b>{d.los_states[s] || 0}</b></span>)}</div>
            </section>

            <section className="card mp-card" style={{ '--i': 2 }}>
              <header className="mp-card-h"><h3><ShieldCheck size={17} aria-hidden="true" /> Skrining & Case</h3></header>
              <div className="mp-duo">
                <Ring pct={k.inpatients ? (k.screened / k.inpatients) * 100 : 0} size={86} stroke={9} tone="teal" label="Cakupan skrining"><b>{k.screened}</b><small>/{k.inpatients}</small></Ring>
                <ul className="mp-mini">
                  {['TINGGI', 'SEDANG', 'RENDAH'].map(l => <li key={l}><RiskBadge l={l} /><b>{d.risk[l] || 0}</b></li>)}
                </ul>
              </div>
              <ul className="mp-bars">
                {[['PENDING_REVIEW', d.cases.PENDING_REVIEW], ['ACTIVE', d.cases.ACTIVE], ['MONITORING', d.cases.MONITORING], ['ON_HOLD', d.cases.ON_HOLD]].map(([s, n], i) => (
                  <li key={s} style={{ '--i': i }}><CaseBadge s={s} /><span className="mp-bar"><span style={{ '--w': `${k.inpatients ? (n / k.inpatients) * 100 : 0}%` }} /></span><b>{n || 0}</b></li>
                ))}
              </ul>
            </section>

            <section className="card mp-card mp-span2" style={{ '--i': 3 }}>
              <header className="mp-card-h"><h3><AlertTriangle size={17} aria-hidden="true" /> Pasien prioritas</h3>
                {census && <Link href="/mpp/sensus" className="mp-link">Buka sensus <ChevronRight size={14} /></Link>}</header>
              {d.priority.length ? (
                <ul className="mp-prio">
                  {d.priority.map((r, i) => {
                    const inner = (<>
                      <span className={`mp-av s-${r.los_state}`} aria-hidden="true">{r.actual_los}<small>hr</small></span>
                      <span className="mp-prio-m"><b>{r.full_name}</b><small>{r.mrn} · {r.ward_name} {r.bed_label} · {r.dx_code || 'Dx belum diisi'}</small>
                        <LosBar actual={r.actual_los} expected={r.expected_los} state={r.los_state} compact /></span>
                      <span className="mp-prio-r"><LosBadge s={r.los_state} />{r.case_status && <CaseBadge s={r.case_status} />}
                        <small>{r.variance > 0 ? `+${r.variance}` : r.variance} hari · target {r.expected_los}</small></span>
                    </>);
                    return <li key={r.encounter_id} style={{ '--i': i }}>{census && !r.masked ? <Link href={`/mpp/kasus/${r.encounter_id}`}>{inner}</Link> : <div>{inner}</div>}</li>;
                  })}
                </ul>
              ) : <Empty icon={ShieldCheck} title="Tidak ada pasien prioritas">Semua pasien rawat inap sesuai target LOS dan tidak ada tindak lanjut tertunda.</Empty>}
            </section>

            <section className="card mp-card" style={{ '--i': 4 }}>
              <header className="mp-card-h"><h3><CalendarClock size={17} aria-hidden="true" /> Discharge planning</h3></header>
              <div className="mp-duo">
                <Ring pct={k.plan_coverage} size={86} stroke={9} tone="indigo" label="Cakupan rencana pulang" />
                <ul className="mp-mini"><li><span>Hambatan terbuka</span><b>{k.barriers}</b></li><li><span>EDD terlewati</span><b className={k.edd_passed ? 't-bad' : ''}>{k.edd_passed}</b></li></ul>
              </div>
              <ol className="mp-funnel">
                {DSTEPS.map((s, i) => <li key={s} style={{ '--i': i }} className={`f-${s}`}><span>{DISCHARGE[s]}</span><b>{d.discharge[s] || 0}</b></li>)}
              </ol>
            </section>

            <section className="card mp-card" style={{ '--i': 5 }}>
              <header className="mp-card-h"><h3><Route size={17} aria-hidden="true" /> Clinical Pathway</h3><Link href="/clinical-pathway" className="mp-link">Master CP <ChevronRight size={14} /></Link></header>
              {d.pathway.patients ? (<>
                <div className="mp-duo">
                  <Ring pct={d.pathway.avg_progress} size={86} stroke={9} tone="teal" label="Rata-rata progres pathway" />
                  <ul className="mp-mini"><li><span>Pasien ber-CP</span><b>{d.pathway.patients}</b></li><li><span>Variance</span><b className={d.pathway.variance ? 't-warn' : ''}>{d.pathway.variance}</b></li></ul>
                </div>
                <ul className="mp-cplist">{d.pathway.list.map((c, i) => <li key={i}><span><b>{c.code}</b> {c.name}</span><span className="mp-bar"><span style={{ '--w': `${c.progress || 0}%` }} /></span><small>{c.progress ?? 0}%</small></li>)}</ul>
              </>) : <Empty icon={Route} title="Belum ada pasien ber-Clinical Pathway">Pathway dipasang DPJP dari EHR pasien (CP Engine). MPP hanya memantau progres & variance.</Empty>}
            </section>

            <section className="card mp-card" style={{ '--i': 6 }}>
              <header className="mp-card-h"><h3><ClipboardCheck size={17} aria-hidden="true" /> Claim readiness</h3></header>
              <div className="mp-duo">
                <Ring pct={k.claim_ready} size={86} stroke={9} tone="amber" label="Rata-rata kelengkapan dokumen" />
                <ul className="mp-mini"><li><span>Lengkap</span><b className="t-ok">{d.claim.ready || 0}</b></li><li><span>Sebagian</span><b>{d.claim.partial || 0}</b></li><li><span>Rendah (&lt;60%)</span><b className={d.claim.low ? 't-bad' : ''}>{d.claim.low || 0}</b></li></ul>
              </div>
              <p className="mp-note">Kesiapan dokumen ≠ jaminan klaim diterima (BR-011). Coding & grouping tetap kewenangan Casemix.</p>
            </section>

            <section className="card mp-card" style={{ '--i': 7 }}>
              <header className="mp-card-h"><h3><BedDouble size={17} aria-hidden="true" /> Per ruangan</h3></header>
              <ul className="mp-wards">{d.by_ward.map((w, i) => (
                <li key={w.ward} style={{ '--i': i }}><span className="mp-wn">{w.ward}</span><span className="mp-wv"><b>{w.n}</b> pasien · LOS {w.avg} hr{w.over ? <em> · {w.over} lewat target</em> : null}</span>
                  <span className="mp-bar"><span style={{ '--w': `${(w.n / Math.max(1, d.by_ward[0].n)) * 100}%` }} /></span></li>))}
                {!d.by_ward.length && <li className="muted">Belum ada pasien rawat inap.</li>}</ul>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Kpi({ i, icon: I, tone, label, n, sub, suffix = '', ring, href, warn, dec }) {
  const body = (<>
    <span className="mp-kic" aria-hidden="true">{ring != null ? <Ring pct={ring} size={44} stroke={5} tone={tone}><I size={16} /></Ring> : <I size={20} />}</span>
    <span className="mp-kt"><b>{dec ? Number(n).toLocaleString('id-ID', { maximumFractionDigits: 1 }) : <CountUp n={n} />}{suffix}</b><span>{label}</span><small className={warn ? 't-bad' : ''}>{sub}</small></span>
  </>);
  return href ? <Link href={href} className={`mp-kpi t-${tone}`} style={{ '--i': i }}>{body}</Link> : <div className={`mp-kpi t-${tone}`} style={{ '--i': i }}>{body}</div>;
}
