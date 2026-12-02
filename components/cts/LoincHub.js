'use client';
import { useEffect, useState } from 'react';
import { Database, FlaskConical, ListOrdered, ScanLine } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge } from '../ui';
import { ConceptDetail } from './common';
import TabHub from './TabHub';
import { Chips, Empty, Pager, SearchBox, nf, usePaged } from './hubkit';

/* LOINC SATUSEHAT: Laboratorium · Radiologi & Nuklir · Answer List */
const CODE = 'master.cts.loinc';
const DOM = { PK: 'Patologi Klinik', PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', PARASIT: 'Parasitologi', RAD: 'Radiologi', GIGI: 'Radiologi Gigi', NUKLIR: 'Kedokteran Nuklir' };
const API = '/api/cts/loinc';

function Tests({ group, summary }) {
  const doms = group === 'lab' ? ['PK', 'PA', 'MIKRO', 'PARASIT'] : ['RAD', 'GIGI', 'NUKLIR'];
  const [q, setQ] = useState(''), [domain, setDomain] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'tests', { group, domain, q });
  const n = k => summary?.domains.filter(x => x.domain === k).reduce((a, x) => a + x.n, 0);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder={group === 'lab' ? 'Cari kode LOINC, nama pemeriksaan, atau kategori… (mis. glukosa, 2345-7)' : 'Cari kode atau nama pemeriksaan… (mis. CT kepala, thorax)'} />
      <div className="kp-filters"><Chips items={[['', 'Semua', summary ? doms.reduce((a, k) => a + n(k), 0) : null], ...doms.map(k => [k, DOM[k], summary ? n(k) : null])]} value={domain} onChange={setDomain} /></div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode</th><th>Nama pemeriksaan</th><th>{group === 'lab' ? 'Spesimen · hasil' : 'Modalitas · sistem'}</th><th>Atribut LOINC</th><th>Kelompok</th></tr></thead>
          <tbody>
            <Empty d={d} cols={5} />
            {d?.rows.map(r => {
              const p = r.p || {};
              return (
                <tr key={r.system_code + r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail([r.system_code, r.code])}>
                  <td className="main-cell"><code>{r.code}</code> {r.system_code === 'KEMKES' ? <span className="lo-local">Kode lokal Kemkes</span> : <span className="kp-kind">LOINC</span>}</td>
                  <td data-label="Nama" className="wrap"><span><b className="lo-name">{p.namaPemeriksaan || p.namaInggris || r.display}</b>{r.display && r.display !== p.namaPemeriksaan && <div className="muted small">{r.display}</div>}</span></td>
                  <td data-label={group === 'lab' ? 'Spesimen' : 'Modalitas'} className="small wrap"><span>
                    {group === 'lab' ? [p.spesimen, p.tipeHasil, p.satuan].filter(Boolean).join(' · ') || '—' : [p.method, p.system, p.radionuklida, p.farmaka].filter(x => x && x !== '-' && x !== 'NA').join(' · ') || '—'}
                    {p.permintaanHasil && <div className="muted">{p.permintaanHasil}</div>}</span></td>
                  <td data-label="Atribut" className="small wrap"><span>{[p.component, p.property, p.timing, p.scale].filter(x => x && x !== '-').map((x, i) => <span key={i} className="lo-attr">{x}</span>)}{!p.component && '—'}</span></td>
                  <td data-label="Kelompok" className="small wrap"><span><Badge kind={group === 'lab' ? 'info' : 'warn'}>{DOM[p.domain] || p.domain}</Badge>{p.kategori && <div className="muted">{p.kategori}</div>}
                    {r.answers > 0 && <div><Badge kind="ok">{r.answers} answer</Badge></div>}</span></td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system={detail[0]} code={detail[1]} onClose={() => setDetail(null)} />}
    </>
  );
}

function AllCodes({ summary }) {
  const [q, setQ] = useState(''), [src, setSrc] = useState(''), [status, setStatus] = useState('active'), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'all', { q, src, status });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode LOINC, nama, atau komponen… (mis. 2345-7, glucose)" />
      <div className="kp-filters">
        <Chips items={[['', 'Semua', summary?.all], ['satusehat', 'Lampiran SATUSEHAT', summary ? summary.all - summary.imported : null], ['import', 'Import berkas', summary?.imported]]} value={src} onChange={setSrc} />
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="active">Aktif</option><option value="inactive">Tidak aktif</option><option value="">Semua status</option></select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode</th><th>Nama (Long Common Name)</th><th>Atribut LOINC</th><th>Kelas · sumber</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} text={summary && !summary.all ? 'Belum ada data LOINC. Muat dari Terminologi › Import & Rilis.' : 'Tidak ditemukan.'} />
            {d?.rows.map(r => {
              const p = r.p || {};
              const attr = [p.component || p.COMPONENT, p.property || p.PROPERTY, p.timing || p.TIME_ASPCT, p.system || p.SYSTEM, p.scale || p.SCALE_TYP, p.method || p.METHOD_TYP].filter(x => x && x !== '-');
              return (
                <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                  <td className="main-cell"><code>{r.code}</code></td>
                  <td data-label="Nama" className="wrap"><span><b className="lo-name">{p.namaPemeriksaan || r.display}</b>{p.namaPemeriksaan && <div className="muted small">{r.display}</div>}</span></td>
                  <td data-label="Atribut" className="small wrap"><span>{attr.length ? attr.map((x, i) => <span key={i} className="lo-attr">{x}</span>) : '—'}</span></td>
                  <td data-label="Kelas" className="small wrap"><span>{p.CLASS || DOM[p.domain] || r.kind || '—'}<div>{p.domain ? <span className="lo-src s">SATUSEHAT</span> : <span className="lo-src i">Import berkas</span>}
                    {r.status !== 'active' && <span className="lo-src x">Tidak aktif</span>}</div></span></td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system="LOINC" code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function Answers({ summary }) {
  const [q, setQ] = useState(''), [list, setList] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'answers', { q, list });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode LA, jawaban, atau pemeriksaan… (mis. positive, E. coli)" />
      <div className="kp-filters">
        <select value={list} onChange={e => setList(e.target.value)} aria-label="Daftar">
          <option value="">Semua answer list ({nf(summary?.answers)})</option>
          <option value="__test">Jawaban per pemeriksaan ({nf(summary?.answerTests)} pemeriksaan)</option>
          {summary?.lists.map(l => <option key={l.list_name} value={l.list_name}>{l.list_name} ({l.n})</option>)}
        </select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode jawaban</th><th>Jawaban</th><th>Pemeriksaan LOINC / daftar</th><th>Urutan</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><button className="kp-link" onClick={() => setDetail(['LOINC', r.answer_code])}><code>{r.answer_code}</code></button></td>
                <td data-label="Jawaban"><b className="lo-name">{r.display}</b></td>
                <td data-label="Pemeriksaan" className="small wrap"><span>{r.loinc_code
                  ? <><button className="kp-link" onClick={() => setDetail(['LOINC', r.loinc_code])}><code>{r.loinc_code}</code></button> {r.nama || r.loinc_display}</>
                  : <span className="kp-cat">{r.list_name}</span>}</span></td>
                <td data-label="Urutan">{r.seq ?? '—'}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system={detail[0]} code={detail[1]} onClose={() => setDetail(null)} />}
    </>
  );
}

export default function LoincHub() {
  const [s, setS] = useState(null);
  useEffect(() => { api(`${API}?view=summary`).then(setS).catch(() => {}); }, []);
  const tabs = [
    { key: 'lab', label: 'Laboratorium', hint: 'PK, PA, mikrobiologi, parasitologi', Icon: FlaskConical, code: CODE, tone: 'a', render: () => <Tests group="lab" summary={s} /> },
    { key: 'radiologi', label: 'Radiologi & Nuklir', hint: 'XR, CT, MRI, USG, gigi, nuklir', Icon: ScanLine, code: CODE, tone: 'b', render: () => <Tests group="imaging" summary={s} /> },
    { key: 'answer', label: 'Answer List', hint: 'Nilai hasil, organisme, parasit', Icon: ListOrdered, code: CODE, tone: 'c', render: () => <Answers summary={s} /> },
    { key: 'semua', label: 'Semua Kode LOINC', hint: 'Termasuk hasil import berkas', Icon: Database, code: CODE, tone: 'd', render: () => <AllCodes summary={s} /> },
  ];
  const counts = s ? { lab: `${nf(s.lab)} pemeriksaan`, radiologi: `${nf(s.imaging)} pemeriksaan`, answer: `${nf(s.answers)} jawaban`, semua: `${nf(s.all)} kode` } : {};
  return (
    <>
      <TabHub title="LOINC" tabs={tabs} counts={counts} />
      {s && !s.release && <p className="kp-source muted small">Data LOINC belum dimuat. Muat dari <b>Terminologi › Import & Rilis</b> (sumber resmi SATUSEHAT).</p>}
    </>
  );
}
