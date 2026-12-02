'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronRight, ChevronDown, Search, Upload } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge } from '../ui';
import { useCan } from '../Shell';
import Notice from '../Notice';
import { ConceptDetail, FlagChips, STATUS_KIND, useFlagTypes } from './common';

/* Penjelajah satu sistem terminologi — layar "ICD Hierarchy", "ICD-9-CM Hierarchy", "KFA Catalog", dll. */
export default function BrowserView({ system, embedded = false }) {
  const [info, setInfo] = useState(null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState(null);
  const [detail, setDetail] = useState(null);
  const { read: canImport } = useCan('master.cts.search.imports');
  const flagTypes = useFlagTypes();
  const [flag, setFlag] = useState('');
  const [flagged, setFlagged] = useState(null);
  const [rev, setRev] = useState(0);

  useEffect(() => { api(`/api/cts/browse?system=${system}`).then(setInfo).catch(e => setInfo({ error: e.message })); }, [system, rev]);
  useEffect(() => { if (!flag) return setFlagged(null); api(`/api/cts/browse?system=${system}&flag=${flag}`).then(d => setFlagged(d.items)); }, [flag, system, rev]);
  useEffect(() => {
    if (!q.trim()) return setFound(null);
    const t = setTimeout(() => api(`/api/cts/browse?system=${system}&q=${encodeURIComponent(q)}`).then(d => setFound(d.items)), 300);
    return () => clearTimeout(t);
  }, [q, system]);

  if (!info) return <p className="muted">Memuat…</p>;
  if (info.error) return <div className="alert">{info.error}</div>;
  const s = info.system;
  return (
    <>
      {embedded ? (
        <div className="th-meta"><code>{s.canonical_uri}</code>{s.uri_status === 'PERLU_VERIFIKASI' && <Badge kind="warn">URI perlu verifikasi</Badge>}<span>{s.publisher}</span>
          {info.stats.release && <span>Rilis {info.stats.release.version}{info.stats.release.effective_date ? ` · ${fmtDate(info.stats.release.effective_date)}` : ''}</span>}</div>
      ) : (
      <div className="top">
        <div><h2 style={{ margin: 0 }}>{s.name}</h2>
          <div className="muted small"><code>{s.canonical_uri}</code> {s.uri_status === 'PERLU_VERIFIKASI' && <Badge kind="warn">URI perlu verifikasi</Badge>} · {s.publisher}</div></div>
        <div className="small" style={{ textAlign: 'right' }}><b>{info.stats.concepts.toLocaleString('id-ID')}</b> konsep
          {info.stats.release && <div className="muted">Rilis {info.stats.release.version}{info.stats.release.effective_date ? ` · ${fmtDate(info.stats.release.effective_date)}` : ''}</div>}</div>
      </div>
      )}
      {info.stats.concepts === 0 ? (
        <div className="card">
          <Notice type="info" title="Belum ada data" message={`${s.description} Data belum dimuat. Lisensi: ${s.license_ref || '-'}.`} />
          {canImport && <Link href="/cts/search?tab=import" className="btn primary" style={{ marginTop: 12 }}><Upload size={16} /> Buka Import & Rilis</Link>}
        </div>
      ) : (<>
        <div className="field" style={{ marginBottom: 12 }}><Search size={18} aria-hidden="true" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder={`Cari kode atau istilah di ${s.name}`} aria-label="Cari" /></div>
        {system === 'ICD10' && flagTypes.length > 0 && (
          <div className="seg" role="tablist" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <button role="tab" aria-selected={!flag} className={!flag ? 'on' : ''} onClick={() => setFlag('')}>Semua</button>
            {flagTypes.map(t => <button key={t.code} role="tab" aria-selected={flag === t.code} className={flag === t.code ? 'on' : ''} onClick={() => setFlag(t.code)}>{t.label} ({t.jumlah})</button>)}
          </div>
        )}
        <div className={`card${embedded ? ' tree-card' : ''}`}>
          {flag && flagged ? (flagged.length ? <ul className="tree">{flagged.map(c => (
            <li key={c.code} className="tree-row"><span className="tog" /><button className="lbl" onClick={() => setDetail(c.code)}><code>{c.code}</code> {c.display}</button>
              {c.include_descendants && c.children > 0 && <span className="muted small">+ turunan</span>}<span className="muted small">{c.set_by_nama}</span></li>))}</ul>
            : <p className="muted">Belum ada kode pada kategori ini. Buka detail kode ICD-10 untuk menandainya.</p>) : found ? (found.length ? <ul className="tree">{found.map(c => (
            <li key={c.code} className="tree-row"><span className="tog" /><button className="lbl" onClick={() => setDetail(c.code)}><code>{c.code}</code> {c.display}
              {c.matched_synonym && <span className="muted small"> · “{c.matched_synonym}”</span>}</button><FlagChips flags={c.flags} />{c.status !== 'active' && <Badge kind="gray">{c.status}</Badge>}</li>))}</ul>
            : <p className="muted">Tidak ditemukan.</p>)
            : <Tree system={system} items={info.items} onOpen={setDetail} />}
        </div>
      </>)}
      {detail && <ConceptDetail system={system} code={detail} onClose={() => { setDetail(null); setRev(r => r + 1); }} />}
    </>
  );
}

function Tree({ system, items, onOpen }) {
  return <ul className="tree">{items.map(c => <Node key={c.code} system={system} c={c} onOpen={onOpen} />)}</ul>;
}
function Node({ system, c, onOpen }) {
  const [open, setOpen] = useState(false);
  const [kids, setKids] = useState(null);
  async function toggle() {
    if (!open && !kids) setKids((await api(`/api/cts/browse?system=${system}&parent=${encodeURIComponent(c.code)}`)).items);
    setOpen(o => !o);
  }
  return (
    <li>
      <div className="tree-row">
        {c.children ? <button className="tog" onClick={toggle} aria-expanded={open} aria-label={`${open ? 'Tutup' : 'Buka'} ${c.code}`}>{open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}</button> : <span className="tog" />}
        <button className="lbl" onClick={() => onOpen(c.code)}><code>{c.code}</code> {c.display}</button>
        <FlagChips flags={(c.flags || []).filter(f => !f.inherited)} />
        {c.children > 0 && <span className="muted small">{c.children}</span>}
        {c.status !== 'active' && <Badge kind={STATUS_KIND[c.status] || 'gray'}>{c.status}</Badge>}
      </div>
      {open && kids && <Tree system={system} items={kids} onOpen={onOpen} />}
    </li>
  );
}
