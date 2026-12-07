'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { BarChart3, Download, Gauge, Layers, ListTree, Search, Upload } from 'lucide-react';
import { DddRules, DddUsage } from './AtcDdd';
import { api } from '@/lib/client';
import { InfoTip } from '../ui';
import { ConceptDetail } from './common';
import TabHub from './TabHub';
import { DemoActions, DemoPill } from './DemoBar';
import BrowserView from './BrowserView';
import { Chips, Empty, Pager, SearchBox, nf, usePaged } from './hubkit';

/* ATC (Anatomical Therapeutic Chemical, WHO Collaborating Centre for Drug Statistics Methodology):
   Hierarki · Cari · Struktur Level · Import */
const CODE = 'master.pharmacy.atc';
const API = '/api/cts/atc';
const LEVELS = [
  ['level1', '1', 'Kelompok utama anatomi', 'A', 'Alimentary tract and metabolism'],
  ['level2', '2', 'Subkelompok terapeutik', 'A10', 'Drugs used in diabetes'],
  ['level3', '3', 'Subkelompok farmakologi', 'A10B', 'Blood glucose lowering drugs, excl. insulins'],
  ['level4', '4', 'Subkelompok kimia', 'A10BA', 'Biguanides'],
  ['level5', '5', 'Zat kimia', 'A10BA02', 'metformin'],
];
// 14 kelompok utama anatomi ATC (WHOCC)
const MAIN = [['A', 'Alimentary tract and metabolism'], ['B', 'Blood and blood forming organs'], ['C', 'Cardiovascular system'], ['D', 'Dermatologicals'],
  ['G', 'Genito-urinary system and sex hormones'], ['H', 'Systemic hormonal preparations, excl. sex hormones and insulins'], ['J', 'Antiinfectives for systemic use'],
  ['L', 'Antineoplastic and immunomodulating agents'], ['M', 'Musculo-skeletal system'], ['N', 'Nervous system'], ['P', 'Antiparasitic products, insecticides and repellents'],
  ['R', 'Respiratory system'], ['S', 'Sensory organs'], ['V', 'Various']];

function Find({ s }) {
  const [q, setQ] = useState(''), [level, setLevel] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'list', { q, level });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode ATC atau nama zat… (mis. A10BA02, metformin, amoxicillin)" />
      <div className="kp-filters"><Chips items={[['', 'Semua', s?.total], ...LEVELS.map(([k, n]) => [k, `Level ${n}`, s?.levels?.[k] || 0])]} value={level} onChange={setLevel} /></div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode ATC</th><th>Nama</th><th>Hierarki</th><th>DDD</th><th>Produk KFA</th></tr></thead>
          <tbody>
            <Empty d={d} cols={5} text={s && !s.total ? 'Belum ada data ATC. Import indeks resmi WHO ATC/DDD di tab Import.' : 'Tidak ditemukan.'} />
            {d?.rows.map(r => (
              <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                <td className="main-cell"><code>{r.code}</code> <span className={`atc-lv l${r.p?.level || 0}`}>L{r.p?.level || '?'}</span></td>
                <td data-label="Nama" className="wrap"><b className="lo-name">{r.display}</b></td>
                <td data-label="Hierarki" className="small wrap"><span className="muted">{r.path || '—'}</span></td>
                <td data-label="DDD" className="small wrap"><span>{r.p?.ddd?.length ? r.p.ddd.map((x, i) => <span key={i} className="lo-attr">{x.ddd} {x.uom} {x.route}</span>) : '—'}</span></td>
                <td data-label="Produk KFA">{r.kfa ? <span className="lo-src s">{r.kfa} produk</span> : '—'}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system="ATC" code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function Structure() {
  return (
    <>
      <div className="atc-levels">
        {LEVELS.map(([k, n, name, ex, exName], i) => (
          <div key={k} className="atc-level" style={{ '--i': i }}>
            <span className="atc-n">{n}</span>
            <div><b>{name}</b><span className="muted small">Contoh</span><code>{ex}</code> <span className="small">{exName}</span></div>
          </div>))}
      </div>
      <h3 className="db-h">14 kelompok utama anatomi <InfoTip>Klasifikasi ATC dikelola WHO Collaborating Centre for Drug Statistics Methodology (WHOCC) dan dipakai sebagai rujukan klasifikasi obat oleh BPOM dan Kamus Farmasi KFA. Indeks lengkap beserta DDD diperbarui WHOCC setiap tahun.</InfoTip></h3>
      <div className="atc-main">{MAIN.map(([c, n]) => <div key={c} className="atc-main-i"><span>{c}</span><small>{n}</small></div>)}</div>
    </>
  );
}

function ImportTab({ s, onChange }) {
  const template = () => {
    const blob = new Blob(['atc_code,atc_name,ddd,uom,adm_r,note\n'], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'template-atc-who.csv'; a.click();
  };
  return (
    <div className="kfa-sync">
    <DemoActions system="ATC" n={s?.demo} total={(s?.total || 0) - (s?.demo || 0)} onChange={onChange} />
    <section className="card kfa-sync-one">
      <h3 className="row"><Upload size={18} /> Import indeks resmi WHO ATC/DDD <InfoTip>Gunakan indeks ATC/DDD resmi dari WHOCC (whocc.no / atcddd.fhi.no) edisi terbaru, atau daftar ATC resmi yang dipakai BPOM/KFA. Kolom wajib <code>atc_code</code> dan <code>atc_name</code>; DDD opsional. Induk tiap kode dibentuk otomatis dari panjang kode (1·3·4·5·7 karakter).</InfoTip></h3>
      <ol className="kfa-steps">
        <li>Unduh <b>Template CSV</b>, isi dari indeks resmi WHOCC.</li>
        <li>Buka <b>Terminologi › Import & Rilis</b>, pilih sistem <b>ATC</b> dan format <b>ATC WHO/WHOCC</b>.</li>
        <li>Unggah berkas. Hierarki dan DDD tampil di tab Hierarki & Cari.</li>
      </ol>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn" onClick={template}><Download size={16} /> Template CSV</button>
        <Link className="btn primary" href="/cts/search?tab=import"><Upload size={16} /> Buka Import & Rilis</Link>
      </div>
    </section>
    </div>
  );
}

export default function AtcHub() {
  const [s, setS] = useState(null);
  const load = () => api(`${API}?view=summary`).then(setS).catch(() => {});
  useEffect(() => { load(); }, []);
  const tabs = [
    { key: 'hierarki', label: 'Hierarki ATC', hint: '5 level WHO', Icon: ListTree, code: CODE, tone: 'a', render: () => <BrowserView system="ATC" embedded /> },
    { key: 'cari', label: 'Cari', hint: 'Kode, zat, DDD', Icon: Search, code: CODE, tone: 'b', render: () => <Find s={s} /> },
    { key: 'ddd', label: 'DDD & Alert', hint: 'Dosis harian WHO', Icon: Gauge, code: CODE, tone: 'e', render: () => <DddRules /> },
    { key: 'epo', label: 'Pemakaian', hint: 'EPO · DU90%', Icon: BarChart3, code: CODE, tone: 'f', render: () => <DddUsage /> },
    { key: 'struktur', label: 'Struktur Level', hint: 'Anatomi → zat kimia', Icon: Layers, code: CODE, tone: 'c', render: () => <Structure /> },
    { key: 'import', label: 'Import', hint: 'Indeks WHO ATC/DDD', Icon: Upload, code: CODE, tone: 'd', render: () => <ImportTab s={s} onChange={load} /> },
  ];
  const tags = s ? { hierarki: s.total ? `${nf(s.total)} kode` : 'Belum dimuat', cari: s.kfaLinked ? `${nf(s.kfaLinked)} produk KFA` : null, import: s.demo ? 'Data contoh' : s.release?.version || null } : {};
  return <TabHub title="Klasifikasi ATC" tabs={tabs} tags={tags} extra={<DemoPill n={s?.demo} />} />;
}
