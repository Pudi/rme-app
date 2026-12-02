'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, GitCompareArrows, History, ListChecks, Search, SlidersHorizontal } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge } from '../ui';
import { ConceptDetail } from './common';
import TabHub from './TabHub';

/* Master KPTL (SATUSEHAT Kemenkes): Daftar KPTL · Mapping ICD-9-CM → KPTL · Modifier · Perubahan Kode */
const CODE = 'master.cts.kptl';
const KIND = { base: ['Base code', 'gray'], tindakan: ['Tindakan & pemeriksaan', 'info'], kamar: ['Layanan kamar', 'warn'] };
const nf = n => (n ?? 0).toLocaleString('id-ID');

function usePaged(view, params) {
  const [d, setD] = useState(null);
  const [page, setPage] = useState(1);
  const key = JSON.stringify(params);
  useEffect(() => { setPage(1); }, [key]);
  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => api(`/api/cts/kptl?${new URLSearchParams({ view, page, ...params })}`).then(x => alive && setD(x)).catch(() => alive && setD({ rows: [], total: 0, page: 1, size: 25 })), 250);
    return () => { alive = false; clearTimeout(t); };
  }, [view, page, key]); // eslint-disable-line react-hooks/exhaustive-deps
  return { d, page, setPage };
}

function Pager({ d, setPage }) {
  if (!d?.total) return null;
  const pages = Math.ceil(d.total / d.size), from = (d.page - 1) * d.size + 1;
  return (
    <div className="kp-pager">
      <span className="muted small">{nf(from)}–{nf(Math.min(d.total, from + d.size - 1))} dari {nf(d.total)}</span>
      <div className="row" style={{ gap: 6 }}>
        <button className="icon-btn" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
        <b className="small">{d.page} / {nf(pages)}</b>
        <button className="icon-btn" disabled={d.page >= pages} onClick={() => setPage(d.page + 1)} aria-label="Berikutnya"><ChevronRight size={16} /></button>
      </div>
    </div>
  );
}

const SearchBox = ({ value, onChange, placeholder }) => (
  <div className="field kp-search"><Search size={18} aria-hidden="true" />
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={placeholder} /></div>
);
const Empty = ({ d, cols, text = 'Tidak ditemukan.' }) => (!d ? <tr><td colSpan={cols} className="muted">Memuat…</td></tr> : !d.rows.length ? <tr><td colSpan={cols} className="muted">{text}</td></tr> : null);

function Codes({ summary }) {
  const [q, setQ] = useState(''), [kind, setKind] = useState(''), [status, setStatus] = useState('active'), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged('codes', { q, kind, status });
  const chips = [['', 'Semua', summary ? summary.base + summary.tindakan + summary.kamar : null], ['tindakan', 'Tindakan & pemeriksaan', summary?.tindakan], ['kamar', 'Layanan kamar', summary?.kamar], ['base', 'Base code', summary?.base]];
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode KPTL, nama tindakan, atau sinonim…" />
      <div className="kp-filters">
        <div className="seg" role="tablist">{chips.map(([k, l, n]) => <button key={k} role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>{l}{n != null && <em> {nf(n)}</em>}</button>)}</div>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="active">Aktif</option><option value="inactive">Tidak aktif</option><option value="">Semua status</option></select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode KPTL</th><th>Display</th><th>Base code</th><th>Modifier diizinkan</th><th>ICD-9-CM</th><th>Status</th></tr></thead>
          <tbody>
            <Empty d={d} cols={6} />
            {d?.rows.map(r => (
              <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                <td className="main-cell"><code>{r.code}</code> <span className="kp-kind">{KIND[r.kind]?.[0] || r.kind}</span></td>
                <td data-label="Display" className="wrap"><span>{r.display}{r.nama && <div className="muted small">{r.nama}</div>}</span></td>
                <td data-label="Base code" className="small wrap"><span>{r.parent_code ? <><code>{r.parent_code}</code> {r.parent_display}</> : '—'}</span></td>
                <td data-label="Modifier" className="small wrap"><span>{r.modifiers || '—'}</span></td>
                <td data-label="ICD-9-CM">{r.icd9 ? <Badge kind="info">{r.icd9} padanan</Badge> : <span className="muted">—</span>}</td>
                <td data-label="Status"><Badge kind={r.status === 'active' ? 'ok' : 'gray'}>{r.status === 'active' ? 'Aktif' : 'Tidak aktif'}</Badge>{r.version && <div className="muted small">{r.version}</div>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system="KPTL" code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function Mapping() {
  const [q, setQ] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged('map', { q });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode/nama ICD-9-CM atau KPTL…" />
      <div className="card tbl-wrap cards tbl-elegant kp-map">
        <table>
          <thead><tr><th>ICD-9-CM</th><th aria-label="ke" /><th>KPTL</th><th>Status</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><button className="kp-link" onClick={() => setDetail(['ICD9CM', r.icd9])}><code>{r.icd9}</code></button> <span className="kp-desc">{r.icd9_display}</span></td>
                <td className="kp-arrow" data-label=""><ArrowRight size={16} aria-hidden="true" /></td>
                <td data-label="KPTL" className="wrap"><span><button className="kp-link" onClick={() => setDetail(['KPTL', r.kptl])}><code>{r.kptl}</code></button> {r.kptl_display}
                  {r.kptl_status === 'inactive' && <> <Badge kind="gray">KPTL tidak aktif</Badge></>}</span></td>
                <td data-label="Status"><Badge kind="ok">Resmi SATUSEHAT</Badge></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system={detail[0]} code={detail[1]} onClose={() => setDetail(null)} />}
    </>
  );
}

function Modifiers({ summary }) {
  const [q, setQ] = useState(''), [category, setCategory] = useState('');
  const { d, setPage } = usePaged('modifiers', { q, category });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode modifier, item, atau kategori…" />
      <div className="kp-filters">
        <select value={category} onChange={e => setCategory(e.target.value)} aria-label="Kategori modifier">
          <option value="">Semua kategori ({summary?.modifierCategories?.length || 0})</option>
          {summary?.modifierCategories?.map(c => <option key={c.category} value={c.category}>{c.category} ({c.n})</option>)}
        </select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode modifier</th><th>Item</th><th>Kategori kelompok</th></tr></thead>
          <tbody>
            <Empty d={d} cols={3} />
            {d?.rows.map(r => (
              <tr key={r.code}><td className="main-cell"><code>{r.code}</code></td><td data-label="Item" className="wrap"><span>{r.item}</span></td>
                <td data-label="Kategori"><span className="kp-cat">{r.category}</span></td></tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
    </>
  );
}

function Changes() {
  const [q, setQ] = useState('');
  const { d, setPage } = usePaged('changes', { q });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari kode atau nama lama/baru…" />
      <div className="card tbl-wrap cards tbl-elegant kp-map">
        <table>
          <thead><tr><th>Kode lama</th><th aria-label="menjadi" /><th>Kode baru</th><th>Versi</th></tr></thead>
          <tbody>
            <Empty d={d} cols={4} />
            {d?.rows.map(r => (
              <tr key={r.id}>
                <td className="main-cell"><code className="kp-old">{r.code_before}</code> <span className="kp-desc">{r.display_before}</span></td>
                <td className="kp-arrow" data-label=""><ArrowRight size={16} aria-hidden="true" /></td>
                <td data-label="Kode baru" className="wrap"><span><code>{r.code_after}</code> {r.display_after}</span></td>
                <td data-label="Versi"><Badge>{r.version || '-'}</Badge></td>
              </tr>))}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
    </>
  );
}

export default function KptlHub() {
  const [s, setS] = useState(null);
  useEffect(() => { api('/api/cts/kptl?view=summary').then(setS).catch(() => {}); }, []);
  const tabs = [
    { key: 'kode', label: 'Daftar KPTL', hint: 'Tindakan, pemeriksaan & kamar', Icon: ListChecks, code: CODE, tone: 'a', render: () => <Codes summary={s} /> },
    { key: 'mapping', label: 'Mapping ICD-9-CM', hint: 'Padanan prosedur → KPTL', Icon: GitCompareArrows, code: CODE, tone: 'b', render: () => <Mapping /> },
    { key: 'modifier', label: 'Modifier', hint: 'Kategori & kode modifier', Icon: SlidersHorizontal, code: CODE, tone: 'c', render: () => <Modifiers summary={s} /> },
    { key: 'perubahan', label: 'Perubahan Kode', hint: 'Kode lama → baru', Icon: History, code: CODE, tone: 'd', render: () => <Changes /> },
  ];
  const counts = s ? { kode: `${nf(s.active)} kode aktif`, mapping: `${nf(s.mappings)} padanan`, modifier: `${nf(s.modifiers)} modifier`, perubahan: `${nf(s.changes)} perubahan` } : {};
  return (
    <>
      <TabHub title="KPTL" tabs={tabs} counts={counts} />
      {s?.release && <p className="kp-source muted small">Sumber: dokumentasi resmi SATUSEHAT Kemenkes · Daftar KPTL {s.release.version.replace('SATUSEHAT ', '')} · dimuat {fmtDate(s.release.activated_at)} · CodeSystem <code>http://terminology.kemkes.go.id/CodeSystem/kptl</code></p>}
      {s && !s.release && <p className="kp-source muted small">Data KPTL belum dimuat. Muat dari <b>Terminologi › Import & Rilis</b> (sumber resmi SATUSEHAT).</p>}
    </>
  );
}
