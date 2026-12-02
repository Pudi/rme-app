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
      <div className="uc-grid">
        {!d && <p className="muted">Memuat…</p>}
        {d?.rows.length === 0 && <div className="card muted" style={{ textAlign: 'center', padding: 28, gridColumn: '1 / -1' }}>Tidak ditemukan.</div>}
        {d?.rows.map(r => {
          const p = r.p || {};
          const lp = (p.loincProperty || '').replace(/;\s*etc\.?/i, '').trim();
          return (
            <button key={r.code} className={`uc-card c-${p.category || 'x'}`} onClick={() => setDetail(r.code)}>
              <div className="uc-top"><code>{r.code}</code>
                <span className="uc-sym" dangerouslySetInnerHTML={{ __html: (p.printSymbol || r.code).replace(/<(?!\/?(sup|sub|i)>)[^>]*>/g, '') }} /></div>
              <b className="uc-name">{r.display}</b>
              {p.guidance && <span className="uc-guide">{p.guidance}</span>}
              <span className="uc-tags">
                {p.property && <span className="uc-tag prop">{p.property}</span>}
                {lp && <span className="uc-tag">{lp}</span>}
                {r.kind === 'base-unit' && <span className="uc-tag base">Satuan dasar</span>}
                {p.isMetric && <span className="uc-tag">metrik</span>}
                {p.category && p.category !== 'Clinical' && <span className="uc-tag gray">{CAT[p.category] || p.category}</span>}
                {r.lab > 0 && <span className="uc-tag lab">{r.lab} pemeriksaan lab</span>}
              </span>
            </button>);
        })}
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
            <Empty d={d} cols={5} text={l && !l.total ? 'Data pemeriksaan lab LOINC belum dimuat. Buka Terminologi › Import & Rilis, lalu klik "Muat / perbarui" pada LOINC SATUSEHAT.' : 'Tidak ditemukan.'} />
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
    </>
  );
}
