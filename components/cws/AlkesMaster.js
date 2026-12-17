'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, CloudDownload, Download, Globe, Link2, MapPin, Plus, RefreshCw, Search, Stethoscope, Upload, Wrench } from 'lucide-react';
import { api, fmtDate, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { parseCsv, toCsv, download } from './csv';
import DeviceConnect from '../mdc/DeviceConnect';
import LocationTab, { locParts, locPath } from './UnitLocation';
import UnitRest, { RestPill, REST_EMPTY } from './UnitRest';

/* Master Alat Kesehatan — katalog selaras KFA alkes SATUSEHAT + izin edar (AKL/AKD/PKRT), dan inventaris unit alat & kalibrasi (FHIR Device) */
const KIND = { BHP: 'BMHP', ALAT: 'Alat', IMPLAN: 'Implan', REAGEN: 'Reagen/IVD' };
const KIND_FULL = { BHP: 'Bahan Medis Habis Pakai', ALAT: 'Alat (aset/elektromedik)', IMPLAN: 'Implan', REAGEN: 'Reagen / IVD' };
const REG = { AKL: 'AKL (impor)', AKD: 'AKD (dalam negeri)', PKRT: 'PKRT', LAINNYA: 'Lainnya / belum ada' };
const UST = { active: ['Aktif', 'st-done'], maintenance: ['Pemeliharaan', 'st-mon'], inactive: ['Tidak dipakai', 'st-wait'], disposed: ['Dihapus', 'st-cancel'] };
const SRC = { SATUSEHAT: ['SATUSEHAT', 'ok'], RS: ['Ref. RS', ''], SIMRS: ['SIMRS', ''], CONTOH: ['Contoh', 'warn'] };
const CATS = ['Peralatan Kimia Klinik dan Toksikologi Klinik', 'Peralatan Hematologi dan Patologi', 'Peralatan Imunologi dan Mikrobiologi', 'Peralatan Anestesi', 'Peralatan Kardiologi',
  'Peralatan Gigi', 'Peralatan Telinga, Hidung dan Tenggorokan', 'Peralatan Gastroenterologi-Urologi', 'Peralatan Rumah Sakit Umum dan Perorangan', 'Peralatan Neurologi',
  'Peralatan Obstetrik dan Ginekologi', 'Peralatan Mata', 'Peralatan Ortopedi', 'Peralatan Kesehatan Fisik', 'Peralatan Radiologi', 'Peralatan Bedah Umum dan Bedah Plastik', 'Diagnostik In Vitro'];
const COLS = [['kode', 'code'], ['nama', 'name'], ['kode_kfa', 'kfa_code'], ['nama_kfa', 'kfa_display'], ['nie', 'nie'], ['jenis_izin', 'registration_type'], ['kelas_risiko', 'risk_class'],
  ['kategori', 'category'], ['subkategori', 'subcategory'], ['jenis', 'device_kind'], ['merek', 'brand'], ['tipe_model', 'model'], ['produsen', 'manufacturer'], ['negara_asal', 'origin_country'],
  ['satuan', 'uom'], ['kemasan', 'packaging'], ['steril', 'sterile'], ['sekali_pakai', 'single_use'], ['elektromedik', 'electromedic'], ['lateks', 'latex'], ['interval_kalibrasi_bulan', 'calibration_months'],
  ['aktif', 'is_active'], ['terverifikasi', 'verified']];
const Due = ({ d }) => d == null ? <span className="muted">–</span> : d < 0 ? <span className="pill-mini bad">Lewat {-d} hari</span> : d <= 30 ? <span className="pill-mini warn">{d} hari lagi</span> : <span className="pill-mini ok">{d} hari</span>;

export default function AlkesMaster({ canWrite }) {
  const toast = useToast();
  const [tab, setTab] = useState('katalog');
  const [meta, setMeta] = useState(null);
  const loadMeta = useCallback(() => api('/api/alkes/units?meta=1', 'GET', undefined, { background: true }).then(setMeta).catch(() => {}), []);
  useEffect(() => { loadMeta(); }, [loadMeta]);
  const s = meta?.stats;
  return (
    <div className="wl">
      <div className="rg-head"><div><h2><Stethoscope size={22} /> Alat Kesehatan (KFA Alkes)</h2>
        <p className="muted">Katalog produk alkes diselaraskan dengan <b>KFA SATUSEHAT</b> (Kamus Farmasi & Alat Kesehatan) dan <b>Nomor Izin Edar</b> Kemenkes (AKL/AKD/PKRT), kelas risiko A–D. Unit alat (aset) dikirim ke SATUSEHAT sebagai resource <b>Device</b>.</p></div></div>
      <div className="wl-stats al-stats">
        <div className="wl-stat st-serve"><span>Produk aktif</span><b>{s?.products ?? '–'}</b></div>
        <div className="wl-stat st-done"><span>Ter-mapping KFA</span><b>{s ? `${s.mapped}/${s.products}` : '–'}</b></div>
        <div className="wl-stat st-wait"><span>Unit alat</span><b>{s?.total ?? '–'}</b></div>
        <div className="wl-stat st-cancel"><span>Kalibrasi lewat</span><b>{s?.overdue ?? '–'}</b></div>
        <div className="wl-stat st-mon"><span>Kalibrasi ≤ 30 hari</span><b>{s?.due30 ?? '–'}</b></div>
        <div className="wl-stat st-mon"><span>Pemeliharaan</span><b>{s?.maintenance ?? '–'}</b></div>
      </div>
      <div className="pm-tabs" role="tablist">{[['katalog', 'Katalog Alkes'], ['unit', 'Inventaris & Kalibrasi'], ['konek', 'Konektivitas Alat']].map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
      {tab === 'katalog' ? <Catalog canWrite={canWrite} toast={toast} onChanged={loadMeta} /> : tab === 'unit' ? <Units canWrite={canWrite} toast={toast} units={meta?.units || []} onChanged={loadMeta} /> : <DeviceConnect canWrite={canWrite} toast={toast} />}
    </div>
  );
}

/* ---------------- Katalog ---------------- */
function Catalog({ canWrite, toast, onChanged }) {
  const [f, setF] = useState({ q: '', kind: '', risk: '', category: '', mapped: '' });
  const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [kfa, setKfa] = useState(null); const [imp, setImp] = useState(null);
  const load = useCallback(() => api(`/api/alkes?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const done = () => { load(); onChanged(); };
  const save = async () => { try { await api('/api/alkes', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); done(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const refresh = async () => { try { const r = await api(`/api/alkes/${ed.id}`, 'POST', { action: 'kfa_refresh' }); toast('Data KFA diperbarui', r.item.name); setEd(null); done(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  async function pickFile(e) { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; const r = parseCsv(await file.text(), COLS); setImp({ ...r, name: file.name, source: /kfa|satu ?sehat/i.test(file.name) ? 'SATUSEHAT' : 'RS' }); }
  const runImport = async () => { try { const r = await api('/api/alkes/import', 'POST', { rows: imp.rows, source: imp.source }); toast('Impor selesai', `${r.inserted} baru, ${r.updated} diperbarui`); setImp(null); done(); } catch (e) { toast('Gagal impor', e.message, 'danger'); } };
  const fromKfa = x => { setKfa(null); setEd(v => ({ ...(v || { device_kind: 'BHP', is_active: true, uom: 'pcs' }), code: v?.code || `AK-${x.kfa_code}`.slice(0, 40), name: v?.name || x.name, kfa_code: x.kfa_code, kfa_display: x.name,
    nie: x.nie || v?.nie || '', manufacturer: x.manufacturer || v?.manufacturer || '', brand: x.brand || v?.brand || '', risk_class: (x.risk_class || v?.risk_class || '').toString().slice(-1).toUpperCase() || v?.risk_class, source: 'SATUSEHAT', kfa_raw: x.raw })); };
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={set(k)} {...p} /></label>;
  const C = (k, l) => <label className="check"><input type="checkbox" checked={!!ed[k]} onChange={set(k)} /> {l}</label>;
  return <>
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari nama, kode, KFA, NIE, merek, produsen…" /></div>
      <select value={f.kind} onChange={e => setF(x => ({ ...x, kind: e.target.value }))} aria-label="Jenis"><option value="">Semua jenis</option>{Object.entries(KIND_FULL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.risk} onChange={e => setF(x => ({ ...x, risk: e.target.value }))} aria-label="Kelas risiko"><option value="">Semua kelas</option>{'ABCD'.split('').map(k => <option key={k} value={k}>Kelas {k}</option>)}</select>
      <select value={f.mapped} onChange={e => setF(x => ({ ...x, mapped: e.target.value }))} aria-label="Mapping KFA"><option value="">KFA: semua</option><option value="yes">Sudah KFA</option><option value="no">Belum KFA</option></select>
    </div>
    <div className="row al-actions">
      <button className="btn" onClick={() => setKfa({ q: '', r: null })}><CloudDownload size={15} /> Cari di KFA SATUSEHAT</button>
      {canWrite && <><button className="btn" onClick={() => download('template-impor-alkes.csv', toCsv(COLS, [{ code: 'AK-SPUIT3', name: 'Spuit 3 mL 23G', kfa_code: '', nie: 'KEMENKES RI AKL 1234567890', registration_type: 'AKL', risk_class: 'B', category: CATS[8], device_kind: 'BHP', uom: 'pcs', sterile: 'true', single_use: 'true', electromedic: 'false', is_active: 'true' }]))}><Download size={15} /> Template CSV</button>
        <label className="btn file-btn"><Upload size={15} /> Impor CSV<input type="file" accept=".csv,text/csv" onChange={pickFile} hidden /></label>
        <button className="btn primary" onClick={() => setEd({ device_kind: 'BHP', registration_type: 'AKL', is_active: true, uom: 'pcs', source: 'RS' })}><Plus size={15} /> Alkes baru</button></>}
      <button className="btn" onClick={() => download('katalog-alkes.csv', toCsv(COLS, rows || []))}><Download size={15} /> Ekspor</button>
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Nama alkes</th><th>KFA</th><th>Izin edar</th><th>Kelas</th><th>Jenis</th><th>Kategori</th><th>Sumber</th><th>Status</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd(r)}>
        <td>{r.code}</td><td><b>{r.name}</b><small className="muted block">{[r.brand, r.model, r.manufacturer].filter(Boolean).join(' · ')}{r.units ? ` · ${r.units} unit` : ''}</small></td>
        <td>{r.kfa_code ? <span className="code" title={r.kfa_display || ''}>{r.kfa_code}</span> : <span className="pill-mini warn">Belum</span>}</td>
        <td className="small">{r.nie || <span className="muted">–</span>}<small className="muted block">{r.registration_type}</small></td>
        <td>{r.risk_class ? <span className={`risk r-${r.risk_class}`}>{r.risk_class}</span> : '–'}</td>
        <td className="small">{KIND[r.device_kind]}{r.sterile && ' · steril'}{r.single_use && ' · sekali pakai'}{r.electromedic && ' · elektromedik'}</td>
        <td className="small">{r.category || '–'}</td><td><span className={`pill-mini ${SRC[r.source]?.[1] || ''}`}>{SRC[r.source]?.[0] || r.source}</span></td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">Perlu verifikasi</span>}</td></tr>)}
        {rows && !rows.length && <tr><td colSpan={9} className="muted">Tidak ada data.</td></tr>}{!rows && <tr><td colSpan={9} className="muted">Memuat…</td></tr>}</tbody></table></div>

    {kfa && <KfaSearch toast={toast} onClose={() => setKfa(null)} onPick={canWrite ? fromKfa : null} />}
    {ed && <Modal wide title={ed.id ? ed.name : 'Alkes baru'} onClose={() => setEd(null)} footer={<>
      {ed.id && ed.kfa_code && <button className="btn" onClick={refresh}><RefreshCw size={14} /> Tarik ulang data KFA</button>}
      <button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <h4>Identitas produk</h4>
      <div className="form-grid g3">{F('code', 'Kode lokal', { disabled: !!ed.id })}<label className="span2">Nama alkes<input value={ed.name ?? ''} onChange={set('name')} /></label>
        <label>Jenis<select value={ed.device_kind} onChange={set('device_kind')}>{Object.entries(KIND_FULL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Kategori (Permenkes 62/2017)<select value={ed.category || ''} onChange={set('category')}><option value="">—</option>{CATS.map(c => <option key={c}>{c}</option>)}</select></label>
        {F('subcategory', 'Subkategori')}{F('brand', 'Merek')}{F('model', 'Tipe / model')}{F('manufacturer', 'Produsen')}{F('origin_country', 'Negara asal')}{F('uom', 'Satuan')}{F('packaging', 'Kemasan')}</div>
      <h4>SATUSEHAT & izin edar</h4>
      <div className="form-grid g3">{F('kfa_code', 'Kode KFA alkes')}<label className="span2">Nama di KFA<input value={ed.kfa_display ?? ''} onChange={set('kfa_display')} /></label>
        {F('nie', 'Nomor Izin Edar (NIE)', { placeholder: 'KEMENKES RI AKL …' })}
        <label>Jenis izin edar<select value={ed.registration_type || 'LAINNYA'} onChange={set('registration_type')}>{Object.entries(REG).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Kelas risiko<select value={ed.risk_class || ''} onChange={set('risk_class')}><option value="">—</option>{'ABCD'.split('').map(k => <option key={k} value={k}>Kelas {k}{k === 'A' ? ' (rendah)' : k === 'D' ? ' (tinggi)' : ''}</option>)}</select></label></div>
      <button className="btn sm" type="button" onClick={() => setKfa({})}><Link2 size={14} /> Cari & tautkan ke KFA SATUSEHAT</button>
      <h4>Karakteristik</h4>
      <div className="row">{C('sterile', 'Steril')}{C('single_use', 'Sekali pakai')}{C('electromedic', 'Elektromedik (wajib kalibrasi)')}{C('latex', 'Mengandung lateks')}{C('is_active', 'Aktif')}{C('verified', 'Terverifikasi Instalasi Farmasi/IPSRS')}</div>
      <div className="form-grid g3">{F('calibration_months', 'Interval kalibrasi (bulan)', { inputMode: 'numeric' })}
        <label>Sumber data<select value={ed.source || 'RS'} onChange={set('source')}>{Object.entries(SRC).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></label>
        <label>Catatan<input value={ed.notes ?? ''} onChange={set('notes')} /></label></div>
      {ed.updated_at && <p className="muted small">Diperbarui {fmtTime(ed.updated_at)}{ed.updated_by_name ? ` oleh ${ed.updated_by_name}` : ''}</p>}
    </Modal>}
    {imp && <Modal wide title={`Impor ${imp.name}`} onClose={() => setImp(null)} footer={<><button className="btn" onClick={() => setImp(null)}>Batal</button><button className="btn primary" disabled={!imp.rows.length} onClick={runImport}>Impor {imp.rows.length} baris</button></>}>
      <p className="small">Baris dengan <b>kode</b> sama memperbarui item yang ada; kode KFA tidak boleh dipakai dua item.{imp.unknown.length > 0 && <> Kolom diabaikan: <i>{imp.unknown.join(', ')}</i>.</>}</p>
      <label>Sumber data<select value={imp.source} onChange={e => setImp(x => ({ ...x, source: e.target.value }))}><option value="SATUSEHAT">KFA SATUSEHAT</option><option value="RS">Referensi RS</option><option value="SIMRS">SIMRS / e-Katalog RS</option></select></label>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Nama</th><th>KFA</th><th>NIE</th><th>Kelas</th><th>Jenis</th></tr></thead>
        <tbody>{imp.rows.slice(0, 15).map((r, i) => <tr key={i}><td>{r.code}</td><td>{r.name}</td><td>{r.kfa_code}</td><td>{r.nie}</td><td>{r.risk_class}</td><td>{r.device_kind}</td></tr>)}</tbody></table></div>
      {imp.rows.length > 15 && <p className="muted small">… dan {imp.rows.length - 15} baris lain.</p>}</Modal>}
  </>;
}

function KfaSearch({ toast, onClose, onPick }) {
  const [t, setT] = useState(''); const [r, setR] = useState(null); const [busy, setBusy] = useState(false);
  const run = async e => { e?.preventDefault(); if (t.trim().length < 2) return; setBusy(true); try { setR(await api(`/api/alkes/kfa?q=${encodeURIComponent(t)}`)); } catch (er) { toast('Gagal', er.message, 'danger'); } finally { setBusy(false); } };
  const list = r ? [...r.remote.map(x => ({ ...x, src: 'API SATUSEHAT' })), ...r.local.map(x => ({ ...x, src: 'Rilis KFA (CTS)' }))] : [];
  return <Modal wide title="Cari alat kesehatan di KFA SATUSEHAT" onClose={onClose}>
    <form className="row" onSubmit={run}><div className="search-box grow"><Search size={15} /><input autoFocus value={t} onChange={e => setT(e.target.value)} placeholder="Nama alkes, merek, atau kode KFA…" /></div><button className="btn primary" disabled={busy}>{busy ? 'Mencari…' : 'Cari'}</button></form>
    {r && !r.configured && <p className="nc-callout warn small"><AlertTriangle size={15} /><span>Kredensial SATUSEHAT ({r.env}) belum dikonfigurasi di server, jadi pencarian langsung ke API KFA belum aktif. Hasil di bawah hanya dari rilis KFA yang diimpor di Clinical Terminology. Atur <code>SATUSEHAT_CLIENT_ID</code> & <code>SATUSEHAT_CLIENT_SECRET</code> di environment server (bukan di repositori), atau impor file KFA alkes lewat <b>Impor CSV</b>.</span></p>}
    {r?.error && <p className="nc-callout warn small"><AlertTriangle size={15} /> {r.error}</p>}
    {r && <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode KFA</th><th>Nama</th><th>NIE</th><th>Produsen</th><th>Sumber</th><th /></tr></thead>
      <tbody>{list.map(x => <tr key={x.src + x.kfa_code}><td><span className="code">{x.kfa_code}</span></td><td>{x.name}</td><td className="small">{x.nie || '–'}</td><td className="small">{x.manufacturer || '–'}</td><td className="small muted">{x.src}</td>
        <td>{x.linked_to ? <span className="pill-mini ok"><CheckCircle2 size={11} /> {x.linked_to}</span> : onPick && <button className="btn sm primary" onClick={() => onPick(x)}>Gunakan</button>}</td></tr>)}
        {!list.length && <tr><td colSpan={6} className="muted">Tidak ada hasil.</td></tr>}</tbody></table></div>}
  </Modal>;
}

/* ---------------- Inventaris & kalibrasi ---------------- */
const UNIT_TABS = [['data', 'Data & kalibrasi', Wrench], ['lokasi', 'Lokasi', MapPin], ['rest', 'REST client', Globe]];
function Units({ canWrite, toast, units, onChanged }) {
  const [f, setF] = useState({ q: '', status: '', due: '' }); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [devices, setDevices] = useState([]); const [spaces, setSpaces] = useState(null);
  const [mtab, setMtab] = useState('data'); const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/api/alkes/units?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { api('/api/alkes', 'GET', undefined, { background: true }).then(r => setDevices(r.filter(d => d.is_active && ['ALAT', 'IMPLAN'].includes(d.device_kind)))).catch(() => {}); }, []);
  useEffect(() => { api('/api/alkes/units?spaces=1', 'GET', undefined, { background: true }).then(setSpaces).catch(() => setSpaces([])); }, []);
  const open = r => { setMtab('data'); setEd(r ? { ...r, last_calibration: r.last_calibration?.slice(0, 10), next_calibration: r.next_calibration?.slice(0, 10), acquired_on: r.acquired_on?.slice(0, 10),
    rest: r.rest ? { ...REST_EMPTY, ...r.rest, auth_secret: '', saved_auth_type: r.rest.auth_type } : undefined } : { status: 'active' }); };
  const save = async () => {
    setBusy(true);
    try {
      const { rest, ...u } = ed; // REST tanpa alamat dasar dianggap tidak dikonfigurasi (hapus bila sebelumnya ada)
      const payload = { ...u, ...(rest === undefined ? {} : { rest: rest && rest.base_url?.trim() ? rest : null }) };
      const r = await api('/api/alkes/units', 'POST', payload);
      toast('Tersimpan', r.next_calibration ? `Kalibrasi berikutnya ${fmtDate(r.next_calibration)}` : ''); setEd(null); load(); onChanged();
    } catch (e) {
      toast('Gagal', e.message, 'danger');
      const fld = e.data?.field; // arahkan ke tab yang bermasalah
      if (['base_url', 'method', 'path', 'query', 'headers', 'body', 'auth_name', 'auth_secret', 'field_map'].includes(fld)) setMtab('rest');
      else if (fld === 'space_id') setMtab('lokasi');
    } finally { setBusy(false); }
  };
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.value }));
  const setMany = o => setEd(x => ({ ...x, ...o }));
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={set(k)} {...p} /></label>;
  const dev = devices.find(d => d.id === ed?.device_id);
  const sp = ed && spaces?.find(x => x.space_id === ed.space_id);
  const where = ed ? locPath({ ...ed, building_name: sp?.building_name, floor_name: sp?.floor_name, floor_level: sp?.floor_level, space_name: sp?.name }) : '';
  return <>
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari nama alat, nomor aset, nomor seri, ruangan, gedung…" /></div>
      <select value={f.status} onChange={e => setF(x => ({ ...x, status: e.target.value }))} aria-label="Status"><option value="">Semua status</option>{Object.entries(UST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select>
      <div className="seg">{[['', 'Semua'], ['overdue', 'Kalibrasi lewat'], ['30', '≤ 30 hari']].map(([k, l]) => <button key={k} className={f.due === k ? 'on' : ''} onClick={() => setF(x => ({ ...x, due: k }))}>{l}</button>)}</div>
      {canWrite && <button className="btn primary" onClick={() => open(null)}><Plus size={15} /> Tambah unit alat</button>}
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>No. aset</th><th>Alat</th><th>No. seri / UDI</th><th>Lokasi</th><th>Status</th><th>Kalibrasi terakhir</th><th>Kalibrasi berikutnya</th><th>Sertifikat</th></tr></thead>
      <tbody>{rows?.map(r => { const L = locParts(r); return <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && open(r)}>
        <td data-label="No. aset"><b>{r.asset_code}</b></td><td data-label="Alat">{r.name}<small className="muted block">{[r.brand, r.model].filter(Boolean).join(' · ')}{r.kfa_code ? ` · KFA ${r.kfa_code}` : ' · belum KFA'}</small>{r.rest && <small className="block"><RestPill rest={r.rest} /></small>}</td>
        <td className="small" data-label="No. seri">{r.serial_number || '–'}{r.udi && <small className="muted block">UDI {r.udi}</small>}</td>
        <td className="small" data-label="Lokasi">{L.main ? <><b className="ul-main">{L.main}</b>{L.sub && <small className="muted block">{L.sub}</small>}</> : '–'}</td>
        <td data-label="Status"><span className={`wl-st ${UST[r.status][1]}`}>{UST[r.status][0]}</span></td><td className="small" data-label="Kalibrasi terakhir">{fmtDate(r.last_calibration)}</td>
        <td className="small" data-label="Kalibrasi berikutnya">{fmtDate(r.next_calibration)} <Due d={r.days_left} /></td><td className="small" data-label="Sertifikat">{r.calibration_cert || '–'}</td></tr>; })}
        {rows && !rows.length && <tr><td colSpan={8} className="muted">Belum ada unit alat. Klik <b>Tambah unit alat</b> untuk mencatat alat elektromedik/aset dan memantau kalibrasi.</td></tr>}</tbody></table></div>
    {ed && <Modal wide title={ed.id ? `Unit ${ed.asset_code}` : 'Tambah unit alat'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
      <p className={`ul-where${where || ed.unit_id ? '' : ' off'}`}><MapPin size={14} aria-hidden="true" /> {where || (ed.unit_id && units.find(u => String(u.id) === String(ed.unit_id))?.nama) || 'Lokasi belum diisi'}{ed.location && (where || ed.unit_id) ? ` · ${ed.location}` : ''}</p>
      <div className="pm-tabs ur-mtabs" role="tablist">{UNIT_TABS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={mtab === k} className={mtab === k ? 'on' : ''} onClick={() => setMtab(k)}><I size={14} aria-hidden="true" /> {l}
        {k === 'rest' && ed.rest?.base_url && <i className="ur-n">1</i>}</button>)}</div>
      {mtab === 'data' && <>
        <div className="form-grid g3">
          <label className="span2">Produk alkes (katalog: Alat/Implan)<select value={ed.device_id || ''} onChange={set('device_id')}><option value="">— pilih —</option>{devices.map(d => <option key={d.id} value={d.id}>{d.name}{d.kfa_code ? ` · KFA ${d.kfa_code}` : ''}</option>)}</select></label>
          {F('asset_code', 'Nomor aset / inventaris')}{F('serial_number', 'Nomor seri')}{F('udi', 'UDI (bila ada)')}
          <label>Status<select value={ed.status} onChange={set('status')}>{Object.entries(UST).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></label>
          {F('acquired_on', 'Tanggal perolehan', { type: 'date' })}</div>
        <h4><Wrench size={15} /> Kalibrasi</h4>
        <div className="form-grid g3">{F('last_calibration', 'Kalibrasi terakhir', { type: 'date' })}{F('next_calibration', 'Kalibrasi berikutnya', { type: 'date' })}{F('calibration_cert', 'No. sertifikat')}{F('calibration_by', 'Lembaga penguji (mis. BPFK/LPFK)')}
          <label className="span2">Catatan<input value={ed.notes ?? ''} onChange={set('notes')} /></label></div>
        {dev?.calibration_months && <p className="muted small">Bila tanggal berikutnya kosong, dihitung otomatis: terakhir + {dev.calibration_months} bulan.</p>}
        {dev && !dev.kfa_code && <p className="nc-callout warn small"><AlertTriangle size={15} /><span>Produk belum ter-mapping KFA; resource Device ke SATUSEHAT akan memakai nama saja (perlu mapping).</span></p>}
      </>}
      {mtab === 'lokasi' && <LocationTab ed={ed} set={set} setMany={setMany} units={units} spaces={spaces} canWrite={canWrite} />}
      {mtab === 'rest' && <UnitRest value={ed.rest} onChange={v => setEd(x => ({ ...x, rest: v }))} unitId={ed.id} canWrite={canWrite} toast={toast} onApply={setMany} />}
    </Modal>}
  </>;
}
