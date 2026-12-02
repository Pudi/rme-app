'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, Ruler, Scale, TestTubes } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge } from '../ui';
import { ConceptDetail } from './common';
import TabHub from './TabHub';
import { Chips, Empty, Pager, SearchBox, nf, usePaged } from './hubkit';

/* UCUM: Satuan · Satuan Lab SATUSEHAT (validasi) · Besaran */
const CODE = 'master.cts.ucum';
const API = '/api/cts/ucum';
const CAT = { Clinical: 'Klinis', Nonclinical: 'Non-klinis', Obsolete: 'Usang', Constant: 'Konstanta' };

function Units({ summary, property, setProperty }) {
  const [q, setQ] = useState(''), [category, setCategory] = useState('Clinical'), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'units', { q, category, property });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode, nama, simbol, atau sinonim satuan… (mis. mg/dL, milimol, gram)" />
      <div className="kp-filters">
        <Chips items={[['', 'Semua', summary?.total], ...(summary?.categories || []).filter(c => c.category).map(c => [c.category, CAT[c.category] || c.category, c.n])]} value={category} onChange={setCategory} />
        <select value={property} onChange={e => setProperty(e.target.value)} aria-label="Besaran">
          <option value="">Semua besaran ({summary?.properties.length || 0})</option>
          {summary?.properties.map(p => <option key={p.property} value={p.property}>{p.property} ({p.n})</option>)}
        </select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode UCUM</th><th>Nama satuan</th><th>Simbol</th><th>Besaran · LOINC property</th><th>Kelas</th></tr></thead>
          <tbody>
            <Empty d={d} cols={5} />
            {d?.rows.map(r => {
              const p = r.p || {};
              return (
                <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                  <td className="main-cell"><code>{r.code}</code> {r.kind === 'base-unit' && <span className="kp-kind">Satuan dasar</span>}</td>
                  <td data-label="Nama" className="wrap"><span><b className="lo-name">{r.display}</b>{p.guidance && <div className="muted small">{p.guidance}</div>}
                    {r.lab > 0 && <div><Badge kind="ok">{r.lab} pemeriksaan lab</Badge></div>}</span></td>
                  <td data-label="Simbol"><span className="uc-sym" dangerouslySetInnerHTML={{ __html: (p.printSymbol || r.code).replace(/<(?!\/?(sup|sub|i)>)[^>]*>/g, '') }} /></td>
                  <td data-label="Besaran" className="small wrap"><span>{p.property || '—'}{p.loincProperty && <div><span className="lo-attr">{p.loincProperty.replace(/;\s*etc\.?/i, '').trim()}</span></div>}</span></td>
                  <td data-label="Kelas" className="small"><span>{p.class || '—'}</span>{p.isMetric && <div><span className="lo-attr">metrik</span></div>}
                    {p.category && p.category !== 'Clinical' && <div><Badge kind="gray">{CAT[p.category] || p.category}</Badge></div>}</td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system="UCUM" code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

const STATUS = { valid: ['Valid UCUM', 'ok'], saran: ['Perlu disesuaikan', 'warn'], tidak: ['Bukan UCUM', 'bad'] };
function Lab({ summary }) {
  const [q, setQ] = useState(''), [status, setStatus] = useState('');
  const { d, setPage } = usePaged(API, 'lab', { q, status });
  const l = summary?.lab;
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari satuan seperti tertulis di lampiran, atau kode UCUM…" />
      <div className="kp-filters"><Chips items={[['', 'Semua', l?.total], ['valid', 'Valid UCUM', l?.valid], ['saran', 'Perlu disesuaikan', l?.saran], ['tidak', 'Bukan UCUM', l?.tidak]]} value={status} onChange={setStatus} /></div>
      <div className="card tbl-wrap cards tbl-elegant kp-map">
        <table>
          <thead><tr><th>Satuan di lampiran</th><th aria-label="menjadi" /><th>Kode UCUM untuk SATUSEHAT</th><th>Dipakai</th><th>Status</th></tr></thead>
          <tbody>
            <Empty d={d} cols={5} />
            {d?.rows.map(r => (
              <tr key={r.satuan}>
                <td className="main-cell"><code className={r.status === 'valid' ? '' : 'kp-old'} style={r.status === 'valid' ? undefined : { textDecoration: 'none' }}>{r.satuan}</code>
                  <span className="kp-desc muted small">{r.contoh.join(' · ')}</span></td>
                <td className="kp-arrow" data-label=""><ArrowRight size={16} aria-hidden="true" /></td>
                <td data-label="Kode UCUM" className="wrap"><span>{r.ucum ? <><code>{r.ucum}</code> {r.name}</> : <span className="muted">Tidak ada padanan — gunakan anotasi, mis. <code>{'{' + r.satuan.replace(/[{}]/g, '') + '}'}</code></span>}</span></td>
                <td data-label="Dipakai">{nf(r.n)} pemeriksaan</td>
                <td data-label="Status"><Badge kind={STATUS[r.status][1]}>{STATUS[r.status][0]}</Badge></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
    </>
  );
}

function Properties({ onPick }) {
  const [q, setQ] = useState('');
  const { d, setPage } = usePaged(API, 'properties', { q });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari besaran… (mis. mass, volume, amount of substance)" />
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Besaran</th><th>LOINC property</th><th>Contoh satuan</th><th>Jumlah</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.property} style={{ cursor: 'pointer' }} onClick={() => onPick(r.property)}>
                <td className="main-cell"><b className="lo-name">{r.property}</b></td>
                <td data-label="LOINC property" className="small wrap"><span>{r.loinc ? <span className="lo-attr">{r.loinc.replace(/;\s*etc\.?/i, '').trim()}</span> : '—'}</span></td>
                <td data-label="Contoh" className="wrap"><span className="sn-uc">{r.contoh.map(c => <code key={c}>{c}</code>)}</span></td>
                <td data-label="Jumlah"><Badge>{r.n} satuan</Badge></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
    </>
  );
}

export default function UcumHub() {
  const [s, setS] = useState(null);
  const [property, setProperty] = useState('');
  useEffect(() => { api(`${API}?view=summary`).then(setS).catch(() => {}); }, []);
  const pick = p => { setProperty(p); window.history.replaceState(null, '', '?tab=satuan'); };
  const tabs = [
    { key: 'satuan', label: 'Satuan', hint: 'Kode, nama, simbol, besaran', Icon: Ruler, code: CODE, tone: 'a', render: () => <Units summary={s} property={property} setProperty={setProperty} /> },
    { key: 'lab', label: 'Satuan Lab SATUSEHAT', hint: 'Validasi satuan lampiran lab', Icon: TestTubes, code: CODE, tone: 'b', render: () => <Lab summary={s} /> },
    { key: 'besaran', label: 'Besaran', hint: 'Kelompok per property', Icon: Scale, code: CODE, tone: 'c', render: () => <Properties onPick={pick} /> },
  ];
  const counts = s ? { satuan: `${nf(s.total)} satuan`, lab: `${s.lab.total} satuan · ${s.lab.valid} valid`, besaran: `${s.properties.length} besaran` } : {};
  return (
    <>
      <TabHub title="UCUM (Satuan)" tabs={tabs} counts={counts} />
      {s?.release && <p className="kp-source muted small">Sumber: definisi resmi UCUM dari NLM (@lhncbc/ucum-lhc) · rilis {s.release.version} · dimuat {fmtDate(s.release.activated_at)} · CodeSystem <code>http://unitsofmeasure.org</code>.
        {' '}SATUSEHAT mewajibkan <code>valueQuantity.system = http://unitsofmeasure.org</code> dengan kode UCUM yang valid (peka huruf besar/kecil).</p>}
    </>
  );
}
