'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CloudDownload, Download, Layers, Pill, RefreshCw, Search, Upload } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, InfoTip, useToast } from '../ui';
import { useCan } from '../Shell';
import { ConceptDetail } from './common';
import TabHub from './TabHub';
import { DemoActions, DemoPill } from './DemoBar';
import { Chips, Empty, Pager, SearchBox, nf, usePaged } from './hubkit';

/* KFA SATUSEHAT (produk farmasi): Produk KFA · Cari di SATUSEHAT · Struktur Kode · Sinkron & Import */
const CODE = 'master.pharmacy.kfa';
const API = '/api/cts/kfa';
export const KFA_LEVEL = {
  BZA: { name: 'Bahan Zat Aktif', fmt: '91xxxxxx', rule: 'Nama molekul kimia', fhir: 'Medication.ingredient', tone: 'b' },
  POV: { name: 'Produk Obat Virtual', fmt: '92xxxxxx', rule: 'Zat aktif + kekuatan + satuan + bentuk sediaan', fhir: 'Medication.code (resep/peresepan generik)', tone: 'a' },
  POA: { name: 'Produk Obat Aktual', fmt: '93xxxxxx', rule: 'Zat aktif + kekuatan + satuan + bentuk sediaan + (merek dagang)', fhir: 'Medication.code (pengeluaran/dispensing)', tone: 'c' },
};
const Lv = ({ k }) => <span className={`kfa-lv lv-${k}`}>{k}</span>;

function Products({ s }) {
  const [q, setQ] = useState(''), [level, setLevel] = useState(''), [detail, setDetail] = useState(null);
  const { d, setPage } = usePaged(API, 'list', { q, level });
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Cari nama obat, kode KFA, kode ATC, atau produsen…" />
      <div className="kp-filters"><Chips items={[['', 'Semua', s?.total], ...Object.keys(KFA_LEVEL).map(k => [k, `${k} · ${KFA_LEVEL[k].name}`, s?.levels?.[k] || 0])]} value={level} onChange={setLevel} /></div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Kode KFA</th><th>Nama produk</th><th>Sediaan · zat aktif</th><th>ATC</th><th>Produsen · NIE</th></tr></thead>
          <tbody>
            <Empty d={d} cols={5} text={s && !s.total ? 'Belum ada data KFA. Sinkronkan dari SATUSEHAT atau import berkas di tab Sinkron & Import.' : 'Tidak ditemukan.'} />
            {d?.rows.map(r => {
              const p = r.p || {};
              return (
                <tr key={r.code} style={{ cursor: 'pointer' }} onClick={() => setDetail(r.code)}>
                  <td className="main-cell"><code>{r.code}</code> <Lv k={r.kind} />{r.status !== 'active' && <span className="lo-src x">Tidak aktif</span>}</td>
                  <td data-label="Nama" className="wrap"><span><b className="lo-name">{r.display}</b>{p.brand && <div className="muted small">{p.brand}</div>}</span></td>
                  <td data-label="Sediaan" className="small wrap"><span>{p.dosage_form || '—'}{p.active_ingredients?.length > 0 && <div className="muted">{p.active_ingredients.join(' · ')}</div>}</span></td>
                  <td data-label="ATC" className="small wrap"><span>{p.atc ? <><code>{p.atc}</code>{r.atc_name && <div className="muted">{r.atc_name}</div>}</> : '—'}</span></td>
                  <td data-label="Produsen" className="small wrap"><span>{p.manufacturer || '—'}{p.nie && <div className="muted">NIE {p.nie}</div>}</span></td>
                </tr>);
            })}
          </tbody>
        </table>
      </div>
      <Pager d={d} setPage={setPage} />
      {detail && <ConceptDetail system="KFA" code={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function Live({ s, onSaved }) {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [q, setQ] = useState('');
  const { d, setPage } = usePaged(API, 'live', { q: q.trim().length >= 3 ? q : '' });
  const [busy, setBusy] = useState(null);
  async function save(it) {
    setBusy(it.kfa_code);
    try { await api(API, 'POST', { action: 'save', item: it }); toast('Disimpan ke CTS', `${it.kfa_code} — ${it.name}`); onSaved(); it.saved = true; } catch (e) { toast('Gagal', e.message, 'danger'); }
    setBusy(null);
  }
  if (s && !s.credentialed) return <ConnectPanel env={s.env} />;
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Ketik minimal 3 huruf: nama obat, zat aktif, atau kode KFA…" />
      <div className="kfa-live">
        {q.trim().length < 3 && <div className="card muted kfa-hint"><Search size={18} /> Pencarian langsung ke API KFA SATUSEHAT ({s?.env || '…'}). Hasil bisa disimpan ke master CTS.</div>}
        {q.trim().length >= 3 && !d && <p className="muted">Mencari di SATUSEHAT…</p>}
        {q.trim().length >= 3 && d?.rows?.length === 0 && <div className="card muted kfa-hint">Tidak ditemukan di KFA SATUSEHAT.</div>}
        {q.trim().length >= 3 && d?.rows?.map(r => (
          <article key={r.kfa_code} className="kfa-item">
            <div className="kfa-item-h"><code>{r.kfa_code}</code> <Lv k={r.level} />{!r.active && <span className="lo-src x">Tidak aktif</span>}</div>
            <b className="lo-name">{r.name}</b>
            <span className="muted small">{[r.p?.dosage_form, r.manufacturer, r.nie && `NIE ${r.nie}`, r.p?.atc && `ATC ${r.p.atc}`].filter(Boolean).join(' · ') || '—'}</span>
            {write && <button className="btn sm" disabled={r.saved || busy === r.kfa_code} onClick={() => save(r)}>{r.saved ? 'Sudah di CTS' : busy === r.kfa_code ? 'Menyimpan…' : 'Simpan ke CTS'}</button>}
          </article>))}
      </div>
      {q.trim().length >= 3 && <Pager d={d} setPage={setPage} />}
    </>
  );
}

function ConnectPanel({ env }) {
  return (
    <div className="kfa-connect card">
      <span className="th-ic" aria-hidden="true"><CloudDownload size={22} /></span>
      <div>
        <b>Hubungkan ke KFA SATUSEHAT</b>
        <p className="muted small">Data KFA resmi diambil langsung dari API SATUSEHAT Kemenkes ({env}). Fitur ini aktif otomatis setelah kredensial diisi.</p>
        <ol className="kfa-steps">
          <li>Buka <b>Vercel › Project › Settings › Environment Variables</b>.</li>
          <li>Isi <code>SATUSEHAT_CLIENT_ID</code>, <code>SATUSEHAT_CLIENT_SECRET</code>, dan <code>SATUSEHAT_ORG_ID</code> dari portal SATUSEHAT (bukan di repositori).</li>
          <li>Deploy ulang, lalu buka tab <b>Sinkron & Import</b> untuk memuat seluruh produk farmasi.</li>
        </ol>
      </div>
    </div>
  );
}

function Structure() {
  return (
    <>
      <div className="kfa-flow">
        {Object.entries(KFA_LEVEL).map(([k, v], i) => (
          <div key={k} className="kfa-flow-step">
            <div className={`kfa-card th-tab tone-${v.tone}`}>
              <span className="th-ic" aria-hidden="true">{k === 'BZA' ? <Layers size={20} /> : <Pill size={20} />}</span>
              <div className="kfa-card-b"><b>{k} — {v.name}</b>
                <dl><dt>Format kode</dt><dd><code>{v.fmt}</code></dd><dt>Tata penamaan</dt><dd>{v.rule}</dd><dt>Dipakai di FHIR</dt><dd>{v.fhir}</dd></dl></div>
            </div>
            {i < 2 && <ArrowRight className="kfa-arrow" size={20} aria-hidden="true" />}
          </div>))}
      </div>
      <div className="card kfa-note small">
        <b>CodeSystem FHIR</b> <code>http://sys-ids.kemkes.go.id/kfa</code>
        <InfoTip>Struktur Kamus KFA mengikuti dokumentasi SATUSEHAT (Terminologi › Lampiran Farmasi). Resep generik memakai kode POV; pengeluaran obat (dispensing) memakai POA; bahan zat aktif (BZA) mengisi Medication.ingredient.</InfoTip>
      </div>
    </>
  );
}

function SyncImport({ s, onDone }) {
  const toast = useToast();
  const { write } = useCan(CODE);
  const [prog, setProg] = useState(null);
  const stop = useRef(false);
  async function sync() {
    stop.current = false; setProg({ saved: 0, total: 0 });
    let page = 1, saved = 0;
    try {
      while (page && !stop.current) {
        const r = await api(API, 'POST', { action: 'sync', page });
        saved += r.saved; setProg({ saved, total: r.total });
        page = r.next;
      }
      toast('Sinkron KFA selesai', `${nf(saved)} produk farmasi dimuat dari SATUSEHAT.`); onDone();
    } catch (e) { toast('Sinkron gagal', e.message, 'danger'); }
    setProg(p => (p ? { ...p, end: true } : p));
  }
  const template = () => {
    const blob = new Blob(['kfa_code,name,dosage_form,atc,nie,manufacturer,parent\n'], { type: 'text/csv' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'template-kfa.csv'; a.click();
  };
  return (
    <div className="kfa-sync">
      <section className="card">
        <h3 className="row"><RefreshCw size={18} /> Sinkron dari API KFA SATUSEHAT</h3>
        {!s?.credentialed ? <ConnectPanel env={s?.env} /> : <>
          <p className="muted small">Memuat seluruh produk farmasi KFA ({s.env}) bertahap per 400 produk. Data yang sudah ada diperbarui, tidak dihapus.</p>
          {prog && <div className="kfa-prog"><i style={{ width: prog.total ? `${Math.min(100, (prog.saved / prog.total) * 100)}%` : '8%' }} /><span>{nf(prog.saved)}{prog.total ? ` / ${nf(prog.total)}` : ''} produk{prog.end ? ' · selesai' : ''}</span></div>}
          {write && <div className="row" style={{ gap: 8 }}><button className="btn primary" disabled={prog && !prog.end} onClick={sync}><CloudDownload size={16} /> {prog && !prog.end ? 'Menyinkronkan…' : 'Mulai sinkron'}</button>
            {prog && !prog.end && <button className="btn" onClick={() => { stop.current = true; }}>Hentikan</button>}</div>}
        </>}
      </section>
      <DemoActions system="KFA" n={s?.demo} total={(s?.total || 0) - (s?.demo || 0)} onChange={onDone} />
      <section className="card">
        <h3 className="row"><Upload size={18} /> Import berkas KFA <InfoTip>Gunakan berkas ekspor resmi KFA dari SATUSEHAT/Kemenkes. Kolom wajib: <code>kfa_code</code>, <code>name</code>; opsional: dosage_form, atc, nie, manufacturer, parent. Level BZA/POV/POA ditentukan otomatis dari kode.</InfoTip></h3>
        <div className="row" style={{ gap: 8 }}>
          <button className="btn" onClick={template}><Download size={16} /> Template CSV</button>
          <Link className="btn primary" href="/cts/search?tab=import"><Upload size={16} /> Buka Import & Rilis</Link>
        </div>
      </section>
    </div>
  );
}

export default function KfaHub() {
  const [s, setS] = useState(null);
  const load = () => api(`${API}?view=summary`).then(setS).catch(() => {});
  useEffect(() => { load(); }, []);
  const tabs = [
    { key: 'produk', label: 'Produk KFA', hint: 'BZA · POV · POA', Icon: Pill, code: CODE, tone: 'a', render: () => <Products s={s} /> },
    { key: 'cari', label: 'Cari di SATUSEHAT', hint: 'Pencarian langsung API KFA', Icon: Search, code: CODE, tone: 'b', render: () => <Live s={s} onSaved={load} /> },
    { key: 'struktur', label: 'Struktur Kode', hint: 'Hierarki resmi KFA', Icon: Layers, code: CODE, tone: 'c', render: () => <Structure /> },
    { key: 'sinkron', label: 'Sinkron & Import', hint: 'API SATUSEHAT atau berkas', Icon: RefreshCw, code: CODE, tone: 'd', render: () => <SyncImport s={s} onDone={load} /> },
  ];
  const tags = s ? { produk: `${nf(s.total)} produk`, cari: s.credentialed ? `SATUSEHAT ${s.env}` : 'Belum terhubung', sinkron: s.release && !s.demo ? s.release.version.replace(/^SATUSEHAT /, '') : s.demo ? 'Data contoh' : null } : {};
  return <TabHub title="Kamus Farmasi & Alkes (KFA)" tabs={tabs} tags={tags} extra={<DemoPill n={s?.demo} />} />;
}
