'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { api, fmtTime } from '@/lib/client';
import { Badge } from '../ui';

const JOB = { DONE: 'ok', RUNNING: 'warn', FAILED: 'bad' };
const PATH = { SNOMED: '/cts/browse/SNOMED', ICD10: '/cts/icd?tab=icd10', ICD9CM: '/cts/icd?tab=icd9', LOINC: '/cts/browse/LOINC', UCUM: '/cts/browse/UCUM', KPTL: '/cts/browse/KPTL', KFA: '/cts/browse/KFA', ATC: '/cts/browse/ATC' };

// Dashboard CTS: jumlah konsep per sistem, versi aktif, aktivitas terbaru, status import
export default function DashboardView() {
  const [d, setD] = useState(null);
  useEffect(() => { api('/api/cts/summary').then(setD).catch(e => setD({ error: e.message })); }, []);
  if (!d) return <p className="muted">Memuat…</p>;
  if (d.error) return <div className="alert">{d.error}</div>;
  const total = d.systems.reduce((a, s) => a + s.concepts, 0);
  const cnt = (arr, st) => arr.find(x => x.status === st)?.n || 0;
  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>Dashboard CTS</h2><div className="muted small">Clinical Terminology Service — RSUD R.T. Notopuro</div></div></div>
      <div className="grid stats" style={{ marginBottom: 14 }}>
        {[['Total konsep', total.toLocaleString('id-ID')], ['Sistem berisi data', `${d.systems.filter(s => s.concepts).length} / ${d.systems.length}`],
          ['Mapping disetujui', cnt(d.mappings, 'APPROVED')], ['Mapping menunggu review', cnt(d.mappings, 'IN_REVIEW')], ['ValueSet aktif', cnt(d.valuesets, 'active')]].map(([l, v]) => (
          <div key={l} className="card stat-box"><span className="muted small">{l}</span><b>{v}</b></div>))}
      </div>
      <h3>Sistem terminologi</h3>
      <div className="sys-grid" style={{ marginBottom: 18 }}>
        {d.systems.map(s => (
          <Link key={s.code} href={PATH[s.code]} className="sys-card">
            <div className="row between"><b>{s.name}</b>{s.concepts ? <Badge kind="ok">Berisi data</Badge> : <Badge kind="gray">Belum dimuat</Badge>}</div>
            <b className="n">{s.concepts.toLocaleString('id-ID')}</b>
            <div className="muted small">{s.active_release ? `Rilis aktif: ${s.active_release.version}` : 'Belum ada rilis aktif'}{s.synonyms ? ` · ${s.synonyms.toLocaleString('id-ID')} sinonim` : ''}</div>
            {s.uri_status === 'PERLU_VERIFIKASI' && <div className="small" style={{ color: 'var(--warn)' }}>URI perlu verifikasi SATUSEHAT</div>}
          </Link>
        ))}
      </div>
      <div className="grid cols">
        <section className="card"><h3>Import terbaru</h3>
          {d.jobs.length ? d.jobs.map(j => (
            <div key={j.id} className="row between" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <div className="small" style={{ minWidth: 0 }}><b>{j.system_code}</b> · {fmtTime(j.started_at)} · {j.oleh}<div className="muted" style={{ wordBreak: 'break-all' }}>{j.error_summary || j.source}</div></div>
              <Badge kind={JOB[j.status]}>{j.status}</Badge>
            </div>)) : <p className="muted small">Belum ada import.</p>}
        </section>
        <section className="card"><h3>Aktivitas terbaru</h3>
          {d.activity.length ? d.activity.map((a, i) => (
            <div key={i} className="small" style={{ padding: '6px 0', borderBottom: '1px solid var(--line)' }}>
              <b>{a.action}</b> · {fmtTime(a.created_at)} · {a.oleh}<div className="muted">{a.detail}</div></div>)) : <p className="muted small">Belum ada aktivitas.</p>}
        </section>
      </div>
    </>
  );
}
