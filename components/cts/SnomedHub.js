'use client';
import { useEffect, useState } from 'react';
import { BookMarked, LayoutGrid, Network } from 'lucide-react';
import { api } from '@/lib/client';
import Notice from '../Notice';
import { ConceptDetail } from './common';
import TabHub from './TabHub';
import { Empty, Pager, SearchBox, nf, usePaged } from './hubkit';

/* SNOMED CT SATUSEHAT: Konsep SNOMED CT · Per Use Case · Terminologi Klinis Kemkes */
const CODE = 'master.cts.snomed';
const API = '/api/cts/snomed';

function UsecaseSelect({ summary, value, onChange, field = 'snomed' }) {
  return (
    <div className="kp-filters">
      <select value={value} onChange={e => onChange(e.target.value)} aria-label="Use case">
        <option value="">Semua use case ({summary?.usecases.filter(u => !field || u[field]).length || 0})</option>
        {summary?.usecases.filter(u => !field || u[field]).map(u => <option key={u.usecase_key} value={u.usecase_key}>{u.usecase}{field ? ` (${u[field]})` : ''}</option>)}
      </select>
    </div>
  );
}

function Concepts({ system, summary }) {
  const [q, setQ] = useState(''), [usecase, setUsecase] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'concepts', { system, q, usecase });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder={system === 'SNOMED' ? 'Cari kode atau istilah SNOMED CT… (mis. 170968001, prognosis, overweight)' : 'Cari kode atau istilah… (mis. PR000001, prognosis)'} />
      <UsecaseSelect summary={summary} value={usecase} onChange={setUsecase} field={system === 'SNOMED' ? 'snomed' : 'kemkes'} />
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>{system === 'SNOMED' ? 'Concept ID' : 'Kode'}</th><th>Istilah</th><th>Dipakai pada use case</th><th>Elemen FHIR</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                <td className="main-cell"><code>{r.code}</code></td>
                <td data-label="Istilah" className="wrap"><span><b className="lo-name">{r.display}</b>{r.labels?.length > 0 && <div className="muted small">{r.labels.slice(0, 2).join(' · ')}</div>}</span></td>
                <td data-label="Use case" className="wrap"><span className="sn-uc">{r.usecases.slice(0, 4).map(u => <span key={u} className="kp-cat">{u}</span>)}{r.usecases.length > 4 && <span className="muted small">+{r.usecases.length - 4}</span>}</span></td>
                <td data-label="Elemen" className="small wrap"><span>{(r.elements || []).slice(0, 2).map(e => <div key={e}><code className="sn-el">{e}</code></div>)}</span></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system={system} code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function Usage({ summary }) {
  const [q, setQ] = useState(''), [usecase, setUsecase] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'usage', { q, usecase });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari variabel, elemen FHIR, kode, atau istilah…" />
      <UsecaseSelect summary={summary} value={usecase} onChange={setUsecase} field={null} />
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode</th><th>Istilah</th><th>Variabel / bagian</th><th>Use case</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><button className="kp-link" onClick={() => setDetail([r.system_code, r.code])}><code>{r.code}</code></button> <span className={r.system_code === 'SNOMED' ? 'kp-kind' : 'lo-local'}>{r.system_code === 'SNOMED' ? 'SNOMED CT' : 'Kemkes'}</span></td>
                <td data-label="Istilah" className="wrap"><span><b className="lo-name">{r.display}</b>{r.label && <div className="muted small">{r.label}</div>}</span></td>
                <td data-label="Variabel" className="small wrap"><span>{r.section || '—'}{r.element && <div><code className="sn-el">{r.element}</code></div>}</span></td>
                <td data-label="Use case"><span className="kp-cat">{r.usecase}</span></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system={detail[0]} code={detail[1]} onClose={() => setDetail(null)} />}
    </>
  );
}

export default function SnomedHub() {
  const [s, setS] = useState(null);
  useEffect(() => { api(`${API}?view=summary`).then(setS).catch(() => {}); }, []);
  const tabs = [
    { key: 'konsep', label: 'Konsep SNOMED CT', hint: 'Subset yang dipakai SATUSEHAT', Icon: Network, code: CODE, tone: 'a', render: () => <Concepts system="SNOMED" summary={s} /> },
    { key: 'usecase', label: 'Per Use Case', hint: 'Variabel & elemen FHIR', Icon: LayoutGrid, code: CODE, tone: 'b', render: () => <Usage summary={s} /> },
    { key: 'kemkes', label: 'Terminologi Klinis Kemkes', hint: 'Kode lokal nasional', Icon: BookMarked, code: CODE, tone: 'c', render: () => <Concepts system="KEMKES" summary={s} /> },
  ];
  const counts = s ? { konsep: `${nf(s.snomed)} konsep`, usecase: `${nf(s.usecases.length)} use case · ${nf(s.usage)} pemakaian`, kemkes: `${nf(s.kemkes)} kode` } : {};
  return (
    <>
      <TabHub title="SNOMED CT" tabs={tabs} counts={counts} />
      {s && !s.fullRelease && <div className="kp-source"><Notice type="info" title="Subset SNOMED CT SATUSEHAT"
        message="Daftar ini adalah kode SNOMED CT yang ditetapkan pada Lampiran Terminologi SATUSEHAT per use case. Rilis SNOMED CT lengkap memerlukan Affiliate License (SNOMED International/MLDS); setelah RS memperoleh berkas RF2, muat lewat Terminologi › Import & Rilis." /></div>}
      {s && <p className="kp-source muted small">Sumber: satusehat.kemkes.go.id › Terminologi › Lampiran Terminologi · CodeSystem <code>http://snomed.info/sct</code> dan <code>http://terminology.kemkes.go.id/CodeSystem/clinical-term</code></p>}
    </>
  );
}
