'use client';
import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Building2, ChevronRight, CloudDownload, CloudUpload, Download, Hospital, Map as MapIcon, Network, Plus, RefreshCw, Search, Upload, UserRound } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { InfoTip, Modal, useToast } from '../ui';
import { parseCsv, toCsv, download } from '../cws/csv';

/* Master Data Integration — Wilayah, MSI (Fasilitas Kesehatan), Organisasi, Tenaga Kesehatan sesuai aturan SATUSEHAT Kemenkes */
const LEVEL = { 1: 'Provinsi', 2: 'Kabupaten/Kota', 3: 'Kecamatan', 4: 'Kelurahan/Desa' };
function Integ({ s }) {
  if (!s) return null;
  return <div className="integ-pill-row"><span className={`integ-pill ${s.credentialed ? 'ok' : 'warn'}`}>{s.credentialed ? <CloudDownload size={14} /> : <AlertTriangle size={14} />}
    {s.credentialed ? <>SATUSEHAT terhubung · <b>{s.env}</b></> : <>SATUSEHAT belum terhubung · <b>{s.env}</b></>}
    <InfoTip>{s.credentialed ? <>Terhubung ke SATUSEHAT <b>{s.env}</b>{s.orgId ? <> · Organization ID RS <code>{s.orgId}</code></> : ' · SATUSEHAT_ORG_ID belum diset'}.</>
      : <>Kredensial SATUSEHAT belum diset di server — sinkron langsung nonaktif; data tetap bisa dikelola & diimpor CSV. Atur <code>SATUSEHAT_CLIENT_ID</code>, <code>SATUSEHAT_CLIENT_SECRET</code>, <code>SATUSEHAT_ORG_ID</code> di environment server (bukan di repositori).</>}</InfoTip></span></div>;
}
function ImportModal({ title, imp, setImp, onRun, columns, sources }) {
  return <Modal wide title={title} onClose={() => setImp(null)} footer={<><button className="btn" onClick={() => setImp(null)}>Batal</button><button className="btn primary" disabled={!imp.rows.length} onClick={onRun}>Impor {imp.rows.length} baris</button></>}>
    {imp.unknown.length > 0 && <p className="small muted">Kolom diabaikan: <i>{imp.unknown.join(', ')}</i></p>}
    {sources && <label>Sumber data<select value={imp.source} onChange={e => setImp(x => ({ ...x, source: e.target.value }))}>{sources.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>}
    <div className="tbl-wrap"><table className="tbl compact"><thead><tr>{columns.map(c => <th key={c[1]}>{c[0]}</th>)}</tr></thead>
      <tbody>{imp.rows.slice(0, 15).map((r, i) => <tr key={i}>{columns.map(c => <td key={c[1]}>{r[c[1]]}</td>)}</tr>)}</tbody></table></div>
    {imp.rows.length > 15 && <p className="muted small">… dan {imp.rows.length - 15} baris lain.</p>}</Modal>;
}
function RegionPicker({ value, onChange, maxLevel = 4 }) {
  const [t, setT] = useState(''); const [r, setR] = useState([]); const [path, setPath] = useState([]);
  useEffect(() => { if (!value) { setPath([]); return; } api(`/api/mdi/regions?path=${encodeURIComponent(value)}`, 'GET', undefined, { background: true }).then(setPath).catch(() => {}); }, [value]);
  useEffect(() => { if (t.trim().length < 2) { setR([]); return; } const h = setTimeout(() => api(`/api/mdi/regions?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(x => setR(x.filter(y => y.level <= maxLevel))).catch(() => {}), 250); return () => clearTimeout(h); }, [t, maxLevel]);
  return <div className="term-pick"><div className="search-box"><Search size={14} /><input value={t} onChange={e => setT(e.target.value)} placeholder="Cari wilayah (nama atau kode Kemendagri)…" /></div>
    {r.length > 0 && <ul className="pick-list">{r.map(x => <li key={x.code}><button type="button" onClick={() => { onChange(x.code); setT(''); setR([]); }}><span className="code">{x.code}</span><span>{x.name}<small className="muted"> · {LEVEL[x.level]}{x.parent_name ? ` · ${x.parent_name}` : ''}</small></span></button></li>)}</ul>}
    {value && <small className="muted">Terpilih: {path.map(p => p.name).join(' › ') || value} <code>{value.replace(/\./g, '')}</code> <button type="button" className="link danger" onClick={() => onChange(null)}>hapus</button></small>}</div>;
}

/* ================= Master Wilayah ================= */
const RCOLS = [['kode', 'code'], ['nama', 'name']];
export function RegionMaster({ canWrite, embedded = false }) {
  const toast = useToast();
  const [trail, setTrail] = useState([]); const [rows, setRows] = useState(null); const [t, setT] = useState(''); const [meta, setMeta] = useState(null); const [imp, setImp] = useState(null); const [busy, setBusy] = useState(false);
  const parent = trail.at(-1);
  const load = useCallback(() => api(t.trim().length >= 2 ? `/api/mdi/regions?q=${encodeURIComponent(t)}` : `/api/mdi/regions?parent=${parent?.code || ''}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [parent, t, toast]);
  const loadMeta = useCallback(() => api('/api/mdi/regions?stats=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}), []);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  const open = r => { if (r.level < 4) { setT(''); setTrail(x => [...x, r]); } };
  const sync = async () => { setBusy(true); try { const r = await api('/api/mdi/regions', 'POST', { action: 'sync', parent: parent?.code || '' }); toast('Sinkron selesai', `${r.inserted} baru, ${r.updated} diperbarui`); load(); loadMeta(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  async function pick(e) { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setImp({ ...parseCsv(await f.text(), RCOLS), source: 'KEMENDAGRI' }); }
  const runImp = async () => { try { const r = await api('/api/mdi/regions', 'POST', { rows: imp.rows, source: imp.source }); toast('Impor selesai', `${r.inserted} baru, ${r.updated} diperbarui`); setImp(null); load(); loadMeta(); } catch (e) { toast('Gagal impor', e.message, 'danger'); } };
  const st = Object.fromEntries((meta?.stats || []).map(x => [x.level, x.n]));
  return <div className="wl">
    {!embedded && <div className="rg-head"><div><h2><MapIcon size={22} /> Master Wilayah</h2><p className="muted">Kode wilayah administrasi <b>Kemendagri</b> (provinsi 2 digit, kab/kota 35.15, kecamatan 35.15.01, desa 35.15.01.2001). SATUSEHAT memakai kode yang sama <b>tanpa titik</b> pada <code>address.extension administrativeCode</code> (Patient, Organization, Location).</p></div></div>}
    <Integ s={meta?.status} />
    <div className="wl-stats">{[1, 2, 3, 4].map(l => <div key={l} className="wl-stat st-serve"><span>{LEVEL[l]}</span><b>{st[l] || 0}</b></div>)}</div>
    <div className="row wl-filters">
      <nav className="crumbs"><button className="link" onClick={() => setTrail([])}>Indonesia</button>{trail.map((r, i) => <Fragment key={r.code}><ChevronRight size={14} /><button className="link" onClick={() => setTrail(trail.slice(0, i + 1))}>{r.name}</button></Fragment>)}</nav>
      <div className="search-box grow"><Search size={15} /><input value={t} onChange={e => setT(e.target.value)} placeholder="Cari nama atau kode di seluruh wilayah…" /></div>
      {canWrite && <><button className="btn" disabled={busy || parent?.level === 4} onClick={sync}><RefreshCw size={15} /> Sinkron {parent ? LEVEL[parent.level + 1] : 'Provinsi'} dari SATUSEHAT</button>
        <button className="btn" onClick={() => download('template-wilayah-kemendagri.csv', toCsv(RCOLS, [{ code: '35.15', name: 'Kabupaten Sidoarjo' }, { code: '35.15.01', name: '(nama kecamatan)' }]))}><Download size={15} /> Template</button>
        <label className="btn file-btn"><Upload size={15} /> Impor CSV<input type="file" accept=".csv,text/csv" onChange={pick} hidden /></label></>}
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode Kemendagri</th><th>Kode SATUSEHAT</th><th>Nama</th><th>Tingkat</th><th>Turunan</th><th>Sumber</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.code} className={r.level < 4 ? 'click' : ''} onClick={() => open(r)}><td><span className="code">{r.code}</span></td><td className="small">{r.code_plain}</td>
        <td><b>{r.name}</b>{r.parent_name && <small className="muted block">{r.parent_name}</small>}</td><td className="small">{LEVEL[r.level]}</td><td>{r.children ?? '–'}{r.level < 4 && <ChevronRight size={13} />}</td><td className="small muted">{r.source}</td></tr>)}
        {rows && !rows.length && <tr><td colSpan={6} className="muted">Belum ada {parent ? LEVEL[parent.level + 1].toLowerCase() : 'data'}. {canWrite && 'Sinkron dari SATUSEHAT atau impor CSV data resmi Kemendagri.'}</td></tr>}</tbody></table></div>
    {imp && <ImportModal title="Impor wilayah" imp={imp} setImp={setImp} onRun={runImp} columns={[['Kode', 'code'], ['Nama', 'name']]} sources={[['KEMENDAGRI', 'Kepmendagri (kode & data wilayah)'], ['SATUSEHAT', 'Master wilayah SATUSEHAT'], ['RS', 'Lainnya']]} />}
  </div>;
}

/* ================= MSI / Fasilitas Kesehatan ================= */
const FKIND = { RS: 'Rumah Sakit', PUSKESMAS: 'Puskesmas', KLINIK: 'Klinik', PRAKTIK: 'Praktik Mandiri', LAB: 'Laboratorium', APOTEK: 'Apotek', UTD: 'UTD', LAINNYA: 'Lainnya' };
const FCOLS = [['nama', 'name'], ['jenis', 'kind'], ['kode_kemenkes', 'kode_kemenkes'], ['kode_bpjs', 'kode_bpjs'], ['kelas', 'rs_class'], ['kepemilikan', 'ownership'], ['akreditasi', 'accreditation'],
  ['alamat', 'address'], ['kode_wilayah', 'region_code'], ['kode_pos', 'postal_code'], ['telepon', 'phone'], ['email', 'email'], ['satusehat_org_id', 'satusehat_org_id']];
export function FacilityMaster({ canWrite, embedded = false }) {
  const toast = useToast();
  const [f, setF] = useState({ q: '', kind: '' }); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [imp, setImp] = useState(null);
  const load = useCallback(() => api(`/api/mdi/facilities?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [f, toast]);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);
  const self = rows?.find(r => r.is_self);
  const save = async () => { try { await api('/api/mdi/facilities', 'POST', { ...ed, is_self_root: ed.is_self }); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  async function pick(e) { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setImp({ ...parseCsv(await file.text(), FCOLS), source: 'KEMENKES' }); }
  const runImp = async () => { try { const r = await api('/api/mdi/facilities', 'POST', { action: 'import', rows: imp.rows, source: imp.source }); toast('Impor selesai', `${r.inserted} baru, ${r.updated} diperbarui`); setImp(null); load(); } catch (e) { toast('Gagal impor', e.message, 'danger'); } };
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={set(k)} {...p} /></label>;
  return <div className="wl">
    {!embedded && <div className="rg-head"><div><h2><Hospital size={22} /> MSI — Fasilitas Kesehatan</h2><p className="muted">Data sarana kesehatan: <b>kode faskes Kemenkes</b> (registrasi RS/fasyankes), <b>kode PPK BPJS</b>, jenis, kelas, kepemilikan, akreditasi, dan wilayah. Faskes RS sendiri menyimpan <b>Organization ID SATUSEHAT</b> (root organisasi); faskes lain dipakai sebagai tujuan rujukan.</p></div></div>}
    {self && <section className="ehr-card self-card"><header><h3><Building2 size={17} /> {self.name} <span className="pill-mini ok">Faskes ini</span></h3>{canWrite && <button className="btn sm" onClick={() => setEd(self)}>Ubah</button>}</header>
      <div className="kv">{[['Kode Kemenkes', self.kode_kemenkes], ['Kode BPJS (PPK)', self.kode_bpjs], ['Kelas', self.rs_class], ['Kepemilikan', self.ownership], ['Akreditasi', self.accreditation], ['Wilayah', [self.region_name, self.province_name].filter(Boolean).join(', ')], ['Organization ID SATUSEHAT', self.satusehat_org_id]].map(([k, v]) =>
        <div key={k}><small>{k}</small><b className={v ? '' : 'muted'}>{v || 'belum diisi'}</b></div>)}</div></section>}
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari nama, kode Kemenkes, kode BPJS…" /></div>
      <select value={f.kind} onChange={e => setF(x => ({ ...x, kind: e.target.value }))} aria-label="Jenis"><option value="">Semua jenis</option>{Object.entries(FKIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      {canWrite && <><button className="btn" onClick={() => download('template-faskes.csv', toCsv(FCOLS, [{ name: 'RSUD Contoh', kind: 'RS', kode_kemenkes: '3515000', kode_bpjs: '0000R000', rs_class: 'B', ownership: 'Pemerintah Daerah', region_code: '35.15' }]))}><Download size={15} /> Template</button>
        <label className="btn file-btn"><Upload size={15} /> Impor CSV<input type="file" accept=".csv,text/csv" onChange={pick} hidden /></label>
        <button className="btn primary" onClick={() => setEd({ kind: 'RS', referral_target: true, is_active: true })}><Plus size={15} /> Faskes</button></>}
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Nama</th><th>Jenis / kelas</th><th>Kode Kemenkes</th><th>Kode BPJS</th><th>Wilayah</th><th>Rujukan</th><th>Status</th></tr></thead>
      <tbody>{rows?.filter(r => !r.is_self).map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd(r)}><td><b>{r.name}</b><small className="muted block">{r.address}</small></td>
        <td className="small">{FKIND[r.kind]}{r.rs_class ? ` · Kelas ${r.rs_class}` : ''}<small className="muted block">{r.ownership}</small></td><td>{r.kode_kemenkes || '–'}</td><td>{r.kode_bpjs || '–'}</td>
        <td className="small">{[r.region_name, r.province_name].filter(Boolean).join(', ') || '–'}</td><td>{r.referral_target ? <span className="pill-mini ok">Ya</span> : '–'}</td><td>{r.is_active ? <span className="pill-mini ok">Aktif</span> : <span className="pill-mini">Nonaktif</span>}</td></tr>)}
        {rows && rows.filter(r => !r.is_self).length === 0 && <tr><td colSpan={7} className="muted">Belum ada faskes lain. Impor data faskes (mis. daftar faskes rujukan) dari Kemenkes/BPJS.</td></tr>}</tbody></table></div>
    {ed && <Modal wide title={ed.id ? ed.name : 'Fasilitas kesehatan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3"><label className="span2">Nama fasilitas<input value={ed.name ?? ''} onChange={set('name')} /></label>
        <label>Jenis<select value={ed.kind} onChange={set('kind')}>{Object.entries(FKIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        {F('kode_kemenkes', 'Kode faskes Kemenkes')}{F('kode_bpjs', 'Kode PPK BPJS')}{F('rs_class', 'Kelas RS (A/B/C/D)')}{F('ownership', 'Kepemilikan')}{F('accreditation', 'Status akreditasi')}{F('phone', 'Telepon')}{F('email', 'Email')}{F('postal_code', 'Kode pos')}
        <label className="span3">Alamat<input value={ed.address ?? ''} onChange={set('address')} /></label></div>
      <label>Wilayah (Kemendagri)</label><RegionPicker value={ed.region_code} onChange={v => setEd(x => ({ ...x, region_code: v }))} />
      <div className="form-grid g3">{F('satusehat_org_id', ed.is_self ? 'Organization ID SATUSEHAT (dari portal SATUSEHAT)' : 'Organization ID SATUSEHAT (bila ada)')}</div>
      <div className="row">{!ed.is_self && <label className="check"><input type="checkbox" checked={!!ed.referral_target} onChange={set('referral_target')} /> Tujuan rujukan</label>}
        <label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /> Aktif</label></div>
    </Modal>}
    {imp && <ImportModal title="Impor fasilitas kesehatan" imp={imp} setImp={setImp} onRun={runImp} columns={[['Nama', 'name'], ['Jenis', 'kind'], ['Kemenkes', 'kode_kemenkes'], ['BPJS', 'kode_bpjs'], ['Wilayah', 'region_code']]}
      sources={[['KEMENKES', 'Data faskes Kemenkes'], ['BPJS', 'Data faskes BPJS'], ['RS', 'Referensi RS']]} />}
  </div>;
}

/* ================= Organisasi ================= */
const OTYPE = { prov: 'Faskes (root)', dept: 'Departemen/Instalasi/Unit', team: 'Tim', other: 'Lainnya' };
const SYNC = { local: ['Lokal', ''], queued: ['Antre SATUSEHAT', 'warn'], synced: ['Terdaftar', 'ok'], error: ['Gagal', 'bad'] };
export function OrganizationMaster({ canWrite }) {
  const toast = useToast();
  const [rows, setRows] = useState(null); const [meta, setMeta] = useState(null); const [ed, setEd] = useState(null); const [sel, setSel] = useState([]); const [t, setT] = useState(''); const [open, setOpen] = useState({});
  const load = useCallback(() => api('/api/mdi/organizations').then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [toast]);
  useEffect(() => { load(); api('/api/mdi/organizations?meta=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}); }, [load]);
  const tree = useMemo(() => { const by = {}; for (const r of rows || []) (by[r.parent_id || 'root'] ||= []).push(r); return by; }, [rows]);
  const flat = useMemo(() => {
    const out = []; const tl = t.trim().toLowerCase();
    if (tl) return (rows || []).filter(r => `${r.name} ${r.code}`.toLowerCase().includes(tl)).map(r => ({ ...r, depth: 0 }));
    const walk = (pid, depth) => { for (const r of tree[pid] || []) { out.push({ ...r, depth }); if (depth === 0 || open[r.id]) walk(r.id, depth + 1); } };
    walk('root', 0); return out;
  }, [rows, tree, open, t]);
  const save = async () => { try { await api('/api/mdi/organizations', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const queue = async () => { try { const r = await api('/api/mdi/organizations', 'POST', { action: 'queue', ids: sel }); toast('Diantrekan', `${r.queued} organisasi ke antrean SATUSEHAT${r.skipped.length ? `; ${r.skipped.length} dilewati (induk belum punya ID SATUSEHAT)` : ''}`, r.skipped.length ? 'warn' : 'ok'); setSel([]); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const pull = async () => { try { const r = await api('/api/mdi/organizations', 'POST', { action: 'pull' }); toast('Sinkron selesai', `${r.total} organisasi di SATUSEHAT, ${r.matched} dicocokkan`); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const counts = (rows || []).reduce((a, r) => ((a[r.sync_status] = (a[r.sync_status] || 0) + 1), a), {});
  return <div className="wl">
    <div className="rg-head"><div><h2><Network size={22} /> Organisasi (SATUSEHAT Organization)</h2><p className="muted">Hierarki organisasi sesuai SATUSEHAT: <b>faskes (root, Organization ID dari portal SATUSEHAT)</b> → sub-organisasi bertipe <code>dept</code> yang menunjuk induknya lewat <code>partOf</code>. Tautan ke master Unit dipakai untuk Location & Encounter.</p></div></div>
    <Integ s={meta?.status} />
    <div className="wl-stats">{Object.entries(SYNC).map(([k, [l]]) => <div key={k} className="wl-stat st-serve"><span>{l}</span><b>{counts[k] || 0}</b></div>)}</div>
    <div className="row wl-filters"><div className="search-box grow"><Search size={15} /><input value={t} onChange={e => setT(e.target.value)} placeholder="Cari nama atau kode organisasi…" /></div>
      {canWrite && <><button className="btn" disabled={!sel.length} onClick={queue}><CloudUpload size={15} /> Antrekan ke SATUSEHAT ({sel.length})</button><button className="btn" onClick={pull}><CloudDownload size={15} /> Tarik dari SATUSEHAT</button>
        <button className="btn primary" onClick={() => setEd({ org_type: 'dept', is_active: true, parent_id: rows?.find(r => r.org_type === 'prov')?.id })}><Plus size={15} /> Organisasi</button></>}</div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr>{canWrite && <th />}<th>Nama</th><th>Kode (identifier)</th><th>Tipe</th><th>Unit</th><th>ID SATUSEHAT</th><th>Status</th></tr></thead>
      <tbody>{flat.map(r => { const kids = (tree[r.id] || []).length; return <tr key={r.id} className={r.is_active ? '' : 'off'}>
        {canWrite && <td>{!r.satusehat_id && r.is_active && <input type="checkbox" checked={sel.includes(r.id)} onChange={e => setSel(s => (e.target.checked ? [...s, r.id] : s.filter(x => x !== r.id)))} aria-label={`Pilih ${r.name}`} />}</td>}
        <td style={{ paddingLeft: 10 + r.depth * 22 }}>{kids > 0 && r.depth > 0 && !t ? <button className="link" onClick={() => setOpen(o => ({ ...o, [r.id]: !o[r.id] }))}>{open[r.id] ? '▾' : '▸'}</button> : null} <b className={canWrite ? 'click-txt' : ''} onClick={() => canWrite && setEd(r)}>{r.name}</b>{kids > 0 && <small className="muted"> · {kids} sub</small>}</td>
        <td className="small"><code>{r.code}</code></td><td className="small">{OTYPE[r.org_type]}</td><td className="small">{r.unit_kode || '–'}</td><td className="small">{r.satusehat_id ? <code>{r.satusehat_id}</code> : '–'}</td>
        <td><span className={`pill-mini ${SYNC[r.sync_status][1]}`}>{SYNC[r.sync_status][0]}</span></td></tr>; })}</tbody></table></div>
    {ed && <Modal wide title={ed.id ? ed.name : 'Organisasi baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3"><label>Kode (identifier)<input value={ed.code ?? ''} onChange={set('code')} disabled={ed.org_type === 'prov' && !!ed.id} /></label><label className="span2">Nama<input value={ed.name ?? ''} onChange={set('name')} /></label>
        <label>Tipe<select value={ed.org_type} onChange={set('org_type')}>{Object.entries(OTYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label className="span2">Induk (partOf)<select value={ed.parent_id || ''} onChange={set('parent_id')} disabled={ed.org_type === 'prov'}><option value="">—</option>{(rows || []).filter(r => r.id !== ed.id && r.org_type !== 'team').map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
        <label>Tautan Unit<select value={ed.unit_id || ''} onChange={set('unit_id')}><option value="">—</option>{(meta?.units || []).map(u => <option key={u.id} value={u.id}>{u.instalasi ? `${u.instalasi} / ` : ''}{u.nama}</option>)}</select></label>
        <label>Telepon<input value={ed.phone ?? ''} onChange={set('phone')} /></label><label>Email<input value={ed.email ?? ''} onChange={set('email')} /></label>
        <label className="span2">ID Organization SATUSEHAT<input value={ed.satusehat_id ?? ''} onChange={set('satusehat_id')} placeholder="diisi otomatis setelah terdaftar / tarik dari SATUSEHAT" /></label></div>
      <label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /> Aktif</label></Modal>}
  </div>;
}

/* ================= Tenaga Kesehatan ================= */
const IHS = { pending: ['Belum dicek', ''], found: ['Terverifikasi', 'ok'], not_found: ['Tidak ditemukan', 'bad'], multiple: ['Ganda', 'warn'], error: ['Gagal', 'warn'], no_nik: ['NIK kosong', 'warn'] };
export function PractitionerMaster({ canWrite }) {
  const toast = useToast();
  const [f, setF] = useState({ q: '', profession: '', ihs: '', sip: '' }); const [rows, setRows] = useState(null); const [meta, setMeta] = useState(null); const [ed, setEd] = useState(null); const [sel, setSel] = useState([]); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/api/mdi/practitioners?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [f, toast]);
  const loadMeta = useCallback(() => api('/api/mdi/practitioners?meta=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}), []);
  useEffect(() => { const h = setTimeout(load, 250); return () => clearTimeout(h); }, [load]);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  const P = meta?.professions || {}; const s = meta?.stats;
  const save = async () => { try { await api('/api/mdi/practitioners', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); loadMeta(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const lookup = async ids => { setBusy(true); try { const r = await api('/api/mdi/practitioners', 'POST', { action: 'ihs_lookup', ids }); toast('Pencarian IHS selesai', `${r.found} ditemukan, ${r.not_found} tidak ditemukan, ${r.no_nik} tanpa NIK, ${r.error} gagal`); setSel([]); load(); loadMeta(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const manual = async () => { const v = prompt('Nomor IHS praktisi (dari portal SATUSEHAT):'); if (!v) return; try { await api('/api/mdi/practitioners', 'POST', { action: 'ihs_manual', id: ed.id, ihs: v }); toast('Nomor IHS disimpan'); setEd(null); load(); loadMeta(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={set(k)} {...p} /></label>;
  return <div className="wl">
    <div className="rg-head"><div><h2><UserRound size={22} /> Tenaga Kesehatan (Practitioner)</h2><p className="muted">Data nakes untuk SATUSEHAT: <b>Nomor IHS praktisi dicari dengan NIK</b> (tidak dibuat lokal; nakes harus terdaftar di SISDMK/SATUSEHAT). NIK disimpan terenkripsi dan hanya ditampilkan tersamar. Nomor IHS DPJP dipakai otomatis saat Encounter dikirim. STR berlaku seumur hidup dan SIP 5 tahun (UU 17/2023).</p></div></div>
    <Integ s={meta?.status} />
    <div className="wl-stats al-stats">{[['Nakes aktif', s?.total, 'st-serve'], ['IHS terverifikasi', s ? `${s.ihs}/${s.total}` : null, 'st-done'], ['Tanpa NIK', s?.no_nik, 'st-wait'], ['SIP kedaluwarsa', s?.sip_expired, 'st-cancel'], ['SIP ≤ 90 hari', s?.sip_90, 'st-mon']].map(([l, v, c]) =>
      <div key={l} className={`wl-stat ${c}`}><span>{l}</span><b>{v ?? '–'}</b></div>)}</div>
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari nama, NIP, STR, SIP, IHS, atau NIK lengkap…" /></div>
      <select value={f.profession} onChange={e => setF(x => ({ ...x, profession: e.target.value }))} aria-label="Profesi"><option value="">Semua profesi</option>{Object.entries(P).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.ihs} onChange={e => setF(x => ({ ...x, ihs: e.target.value }))} aria-label="Status IHS"><option value="">Status IHS: semua</option>{Object.entries(IHS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
      <select value={f.sip} onChange={e => setF(x => ({ ...x, sip: e.target.value }))} aria-label="SIP"><option value="">SIP: semua</option><option value="expired">Kedaluwarsa</option><option value="90">≤ 90 hari</option><option value="none">Belum ada SIP</option></select>
      {canWrite && <><button className="btn" disabled={!sel.length || busy} onClick={() => lookup(sel)}><CloudDownload size={15} /> Cari IHS ({sel.length})</button>
        <button className="btn primary" onClick={() => setEd({ profession: 'dokter', is_active: true, str_lifetime: true })}><Plus size={15} /> Nakes</button></>}
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr>{canWrite && <th><input type="checkbox" aria-label="Pilih semua" checked={!!rows?.length && sel.length === Math.min(50, rows.length)} onChange={e => setSel(e.target.checked ? (rows || []).slice(0, 50).map(r => r.id) : [])} /></th>}<th>Nama</th><th>Profesi</th><th>NIK</th><th>STR</th><th>SIP</th><th>Nomor IHS</th><th>Unit kerja</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={e => canWrite && e.target.type !== 'checkbox' && setEd({ ...r, birth_date: r.birth_date?.slice(0, 10), str_valid_until: r.str_valid_until?.slice(0, 10), sip_valid_until: r.sip_valid_until?.slice(0, 10) })}>
        {canWrite && <td><input type="checkbox" checked={sel.includes(r.id)} onChange={e => setSel(x => (e.target.checked ? [...x, r.id].slice(0, 50) : x.filter(y => y !== r.id)))} aria-label={`Pilih ${r.name}`} /></td>}
        <td><b>{r.name}</b><small className="muted block">{r.nip ? `NIP ${r.nip}` : r.username || ''}</small></td><td className="small">{P[r.profession] || r.profession}{r.specialty && <small className="muted block">{r.specialty}</small>}</td>
        <td className="small">{r.nik_masked || <span className="muted">–</span>}</td><td className="small">{r.str_number || '–'}{r.str_number && <small className="muted block">{r.str_lifetime ? 'Seumur hidup' : fmtDate(r.str_valid_until)}</small>}</td>
        <td className="small">{r.sip_number || '–'}{r.sip_valid_until && <small className="block">{r.sip_days < 0 ? <span className="pill-mini bad">Kedaluwarsa</span> : r.sip_days <= 90 ? <span className="pill-mini warn">{r.sip_days} hari</span> : fmtDate(r.sip_valid_until)}</small>}</td>
        <td className="small">{r.ihs_number ? <code>{r.ihs_number}</code> : ''} <span className={`pill-mini ${IHS[r.ihs_status][1]}`} title={r.ihs_message || ''}>{IHS[r.ihs_status][0]}</span></td><td className="small">{r.organization_name || '–'}</td></tr>)}
        {rows && !rows.length && <tr><td colSpan={8} className="muted">Tidak ada data.</td></tr>}</tbody></table></div>
    {rows?.length >= 2000 && <p className="muted small">Menampilkan 2.000 baris pertama — persempit dengan pencarian/filter.</p>}
    {ed && <Modal wide title={ed.id ? ed.name : 'Tenaga kesehatan baru'} onClose={() => setEd(null)} footer={<>{ed.id && <><button className="btn" disabled={busy} onClick={() => lookup([ed.id])}><CloudDownload size={14} /> Cari IHS</button><button className="btn" onClick={manual}>Isi IHS manual</button></>}
      <button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3"><label className="span2">Nama lengkap dengan gelar<input value={ed.name ?? ''} onChange={set('name')} /></label>
        <label>Profesi<select value={ed.profession} onChange={set('profession')}>{Object.entries(P).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>NIK {ed.nik_masked && <small className="muted">(tersimpan: {ed.nik_masked})</small>}<input value={ed.nik ?? ''} onChange={set('nik')} inputMode="numeric" maxLength={16} placeholder={ed.nik_masked ? 'isi hanya untuk mengganti' : '16 digit'} autoComplete="off" /></label>
        <label>Jenis kelamin<select value={ed.gender || ''} onChange={set('gender')}><option value="">—</option><option value="L">Laki-laki</option><option value="P">Perempuan</option></select></label>{F('birth_date', 'Tanggal lahir', { type: 'date' })}
        {F('specialty', 'Spesialisasi / kompetensi')}{F('str_number', 'Nomor STR')}
        <label>Masa berlaku STR<select value={ed.str_lifetime === false ? 'date' : 'life'} onChange={e => setEd(x => ({ ...x, str_lifetime: e.target.value === 'life' }))}><option value="life">Seumur hidup</option><option value="date">Bertanggal</option></select></label>
        {ed.str_lifetime === false ? F('str_valid_until', 'STR berlaku s.d.', { type: 'date' }) : <span />}{F('sip_number', 'Nomor SIP')}{F('sip_valid_until', 'SIP berlaku s.d.', { type: 'date' })}
        <label className="span2">Unit kerja (Organisasi)<select value={ed.organization_id || ''} onChange={set('organization_id')}><option value="">—</option>{(meta?.orgs || []).map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label></div>
      <label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /> Aktif</label>
      {ed.ihs_message && <p className="nc-callout warn small"><AlertTriangle size={15} /><span>{ed.ihs_message}{ed.ihs_checked_at ? ` · dicek ${fmtTime(ed.ihs_checked_at)}` : ''}</span></p>}
    </Modal>}
  </div>;
}
