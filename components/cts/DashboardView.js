'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BookMarked, CheckCircle2, Database, GitCompareArrows, Layers, Library, ListChecks, ListTree, Network, Pill, Ruler, Scissors, TestTube, XCircle } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, InfoTip } from '../ui';
import { nf } from './hubkit';

const JOB = { DONE: ['ok', 'Selesai'], RUNNING: ['warn', 'Berjalan'], FAILED: ['bad', 'Gagal'] };
// Tujuan klik per sistem; sistem baru tanpa halaman khusus memakai penjelajah umum
const PATH = { SNOMED: '/cts/snomed', ICD10: '/cts/icd?tab=icd10', ICD9CM: '/cts/icd?tab=icd9', LOINC: '/cts/loinc', UCUM: '/cts/ucum', KPTL: '/cts/kptl', KFA: '/cts/browse/KFA', ATC: '/cts/browse/ATC', KEMKES: '/cts/snomed?tab=kemkes' };
const ICON = { SNOMED: Network, ICD10: ListTree, ICD9CM: Scissors, LOINC: TestTube, UCUM: Ruler, KPTL: ListChecks, KFA: Pill, ATC: Library, KEMKES: BookMarked };
const TONE = ['a', 'b', 'c', 'd'];
const ago = t => { const m = Math.round((Date.now() - new Date(t)) / 60000); return m < 1 ? 'baru saja' : m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.round(m / 60)} jam lalu` : `${Math.round(m / 1440)} hari lalu`; };

// Dashboard CTS: KPI, kartu sistem terminologi (klik untuk membuka), import & aktivitas terbaru
export default function DashboardView() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/api/cts/summary').then(setD).catch(e => setD({ error: e.message })); }, []);
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <div className="alert">{d.error}</div>;
  const total = d.systems.reduce((a, s) => a + s.concepts, 0);
  const cnt = (arr, st) => arr.find(x => x.status === st)?.n || 0;
  const kpi = [['Total konsep', nf(total), Database, 'a'], ['Sistem berisi data', `${d.systems.filter(s => s.concepts).length}/${d.systems.length}`, Layers, 'c'],
    ['Mapping disetujui', nf(cnt(d.mappings, 'APPROVED')), GitCompareArrows, 'b'], ['Menunggu review', nf(cnt(d.mappings, 'IN_REVIEW')), CheckCircle2, 'd']];
  return (
    <div className="term-hub">
      <div className="top"><h2 style={{ margin: 0 }}>Dashboard CTS <InfoTip>Clinical Terminology Service RSUD R.T. Notopuro: ringkasan sistem terminologi, rilis aktif, mapping, dan aktivitas terbaru.</InfoTip></h2></div>
      <div className="au-kpis">
        {kpi.map(([l, v, Icon, tone]) => (
          <div key={l} className={`au-kpi th-tab tone-${tone}`}>
            <span className="th-ic" aria-hidden="true"><Icon size={20} /></span>
            <span className="th-txt"><small>{l}</small><b className="au-num">{v}</b></span>
          </div>))}
      </div>
      <h3 className="db-h">Sistem terminologi</h3>
      <div className="db-sys">
        {d.systems.map((s, i) => {
          const Icon = ICON[s.code] || Database;
          const body = (<>
            <span className={`th-ic db-ic tone-${TONE[i % 4]}`} aria-hidden="true"><Icon size={19} /></span>
            <span className="db-name"><b>{s.name}</b><small>{s.active_release ? s.active_release.version : 'Belum ada rilis'}</small></span>
            <b className="db-n">{nf(s.concepts)}</b>
            {s.concepts ? <i className="db-dot ok" title="Berisi data" /> : <i className="db-dot" title="Belum dimuat" />}
          </>);
          return PATH[s.code] ? <Link key={s.code} href={PATH[s.code]} className={`db-card th-tab tone-${TONE[i % 4]}${s.concepts ? '' : ' empty'}`}>{body}</Link>
            : <div key={s.code} className={`db-card th-tab tone-${TONE[i % 4]}${s.concepts ? '' : ' empty'}`}>{body}</div>;
        })}
      </div>
      <div className="db-cols">
        <section className="card db-panel"><h3>Import terbaru</h3>
          {d.jobs.length ? d.jobs.map(j => (
            <div key={j.id} className="db-row">
              <span className={`db-badge t-${JOB[j.status]?.[0]}`}>{j.status === 'FAILED' ? <XCircle size={15} /> : <CheckCircle2 size={15} />}</span>
              <div className="db-row-t"><b>{j.system_code}</b><small>{ago(j.started_at)} · {j.oleh || 'Sistem (build otomatis)'}</small>{j.error_summary && <small className="bad">{j.error_summary}</small>}</div>
              <Badge kind={JOB[j.status]?.[0]}>{JOB[j.status]?.[1] || j.status}</Badge>
            </div>)) : <p className="muted small">Belum ada import.</p>}
        </section>
        <section className="card db-panel"><h3>Aktivitas terbaru</h3>
          {d.activity.length ? d.activity.map((a, i) => (
            <div key={i} className="db-row">
              <span className="db-badge t-info"><Layers size={15} /></span>
              <div className="db-row-t"><b>{a.action.replace(/_/g, ' ').toLowerCase().replace(/^./, c => c.toUpperCase())}</b><small title={fmtTime(a.created_at)}>{ago(a.created_at)} · {a.oleh || 'Sistem'}</small></div>
            </div>)) : <p className="muted small">Belum ada aktivitas.</p>}
        </section>
      </div>
    </div>
  );
}
