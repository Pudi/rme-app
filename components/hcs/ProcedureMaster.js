'use client';
import { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Search, Syringe, Upload, Wand2 } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { PROC_KINDS, COMPLEXITY, PERFORMERS, CHARGE_UNITS, SOURCES } from '@/scripts/hcs-const.mjs';
import { parseCsv } from '../cws/csv';
import { AssumptionNote, Kpis, TermPicker, csvDownload, useHcsSummary } from './common';

/* Master Tindakan: tindakan medis/keperawatan/penunjang yang ditarifkan, dengan kategori PMK 85/2015 (kecil/sedang/besar/khusus),
   pelaksana, setting, dan kodifikasi ICD-9-CM (koding RM & klaim INA-CBG) serta KPTL (SATUSEHAT). */
const COLS = [['kode', 'code'], ['nama', 'name'], ['layanan', 'service_code'], ['jenis', 'kind'], ['kategori', 'complexity'], ['pelaksana', 'performer'],
  ['setting', 'care_settings'], ['icd9cm', 'icd9cm'], ['kptl', 'kptl_code'], ['kode_katalog_penunjang', 'catalog_code'], ['special_cmg', 'cbg_special'], ['satuan', 'charge_unit'],
  ['informed_consent', 'needs_consent'], ['boleh_cito', 'cito_allowed'], ['aktif', 'is_active'], ['terverifikasi', 'verified']];
const SETTINGS = [['RJ', 'Rawat jalan'], ['IGD', 'IGD'], ['RI', 'Rawat inap']];
const CX_TONE = { SEDERHANA: '', KECIL: '', SEDANG: 'warn', BESAR: 'bad', KHUSUS: 'bad' };

export default function ProcedureMaster({ canWrite }) {
  const toast = useToast();
  const [sum, reloadSum] = useHcsSummary();
  const [f, setF] = useState({ q: '', service: '', kind: '', complexity: '', coding: '', active: '' });
  const [rows, setRows] = useState(null); const [services, setServices] = useState([]); const [ed, setEd] = useState(null); const [imp, setImp] = useState(null);
  const [icdNames, setIcdNames] = useState({}); const [sugg, setSugg] = useState(null);
  const load = useCallback(() => api(`/api/hcs/procedures?${new URLSearchParams(f)}`).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [f, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { api('/api/hcs/services?active=yes', 'GET', undefined, { background: true }).then(setServices).catch(() => {}); }, []);
  const set = k => e => setEd(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  const open = r => {
    setSugg(null);
    setIcdNames(Object.fromEntries((r.icd9_display || []).map(s => [s.split(' ')[0], s.split(' ').slice(1).join(' ')])));
    setEd({ ...r, care_settings: r.care_settings || ['RJ', 'IGD', 'RI'], icd9cm: r.icd9cm || [] });
  };
  const save = async () => {
    try { await api('/api/hcs/procedures', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); reloadSum(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  };
  const suggest = async () => {
    try { const r = await api(`/api/hcs/terms?kptl_for=${encodeURIComponent(ed.icd9cm.join(','))}`); setSugg(r); if (!r.length) toast('Tidak ada saran', 'Belum ada padanan KPTL resmi untuk kode ICD-9-CM ini (atau mapping SATUSEHAT belum diimpor).', 'warn'); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  async function pickFile(e) { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setImp({ ...parseCsv(await file.text(), COLS), name: file.name }); }
  const runImport = async () => {
    try { const rs = imp.rows.map(r => ({ ...r, icd9cm: r.icd9cm || '', care_settings: r.care_settings || 'RJ,IGD,RI' })); const r = await api('/api/hcs/procedures/import', 'POST', { rows: rs }); toast('Impor selesai', `${r.inserted} baru, ${r.updated} diperbarui`); setImp(null); load(); reloadSum(); }
    catch (e) { toast('Gagal impor', e.message, 'danger'); }
  };
  const toggleSetting = k => setEd(x => ({ ...x, care_settings: x.care_settings.includes(k) ? x.care_settings.filter(y => y !== k) : [...x.care_settings, k] }));
  return <div className="wl">
    <div className="rg-head"><div><h2><Syringe size={22} /> Master Tindakan</h2>
      <p className="muted">Tindakan yang ditarifkan beserta kategori (sederhana/kecil/sedang/besar/khusus), pelaksana, dan kodifikasi <b>ICD-9-CM</b> untuk rekam medis & klaim
        serta <b>KPTL</b> SATUSEHAT. Pemeriksaan laboratorium rinci tetap dikelola di Katalog Pemeriksaan Penunjang (tautkan lewat kode katalog).</p></div></div>
    <Kpis items={[['Tindakan aktif', sum?.procedures, 'st-serve'], ['Belum ICD-9-CM', sum?.no_icd9, 'st-cancel', 'Tindakan klinis tanpa kode ICD-9-CM'], ['Belum KPTL', sum?.no_kptl, 'st-wait'],
      ['Perlu verifikasi', sum?.procedures_unverified, 'st-mon'], ['Tanpa tarif berlaku', sum?.untariffed ?? '–', 'st-cancel', sum?.current_schedule ? `Dibanding ${sum.current_schedule.code}` : 'Belum ada daftar tarif umum yang berlaku']]} />
    <AssumptionNote />
    <div className="row wl-filters">
      <div className="search-box grow"><Search size={15} /><input value={f.q} onChange={e => setF(x => ({ ...x, q: e.target.value }))} placeholder="Cari kode, nama, ICD-9-CM, KPTL…" aria-label="Cari tindakan" /></div>
      <select value={f.service} onChange={e => setF(x => ({ ...x, service: e.target.value }))} aria-label="Layanan"><option value="">Semua layanan</option>{services.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}</select>
      <select value={f.kind} onChange={e => setF(x => ({ ...x, kind: e.target.value }))} aria-label="Jenis"><option value="">Semua jenis</option>{Object.entries(PROC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.complexity} onChange={e => setF(x => ({ ...x, complexity: e.target.value }))} aria-label="Kategori"><option value="">Semua kategori</option>{Object.entries(COMPLEXITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      <select value={f.coding} onChange={e => setF(x => ({ ...x, coding: e.target.value }))} aria-label="Kelengkapan"><option value="">Kelengkapan: semua</option><option value="no_icd9">Belum ICD-9-CM</option><option value="no_kptl">Belum KPTL</option><option value="unverified">Belum terverifikasi</option></select>
    </div>
    <div className="row hcs-actions">
      {canWrite && <><button className="btn primary" onClick={() => open({ kind: 'NON_OPERATIF', complexity: 'SEDANG', performer: 'DOKTER_SP', charge_unit: 'TINDAKAN', is_active: true, cito_allowed: true, source: 'RS' })}><Plus size={15} /> Tindakan baru</button>
        <button className="btn" onClick={() => csvDownload('template-impor-tindakan.csv', COLS, [{ code: 'OP-APP', name: 'Apendektomi terbuka', service_code: 'IBS', kind: 'OPERATIF', complexity: 'SEDANG', performer: 'DOKTER_SP', care_settings: ['RI'], icd9cm: ['47.09'], charge_unit: 'TINDAKAN', needs_consent: 'true', cito_allowed: 'true', is_active: 'true' }])}><Download size={15} /> Template CSV</button>
        <label className="btn file-btn"><Upload size={15} /> Impor CSV<input type="file" accept=".csv,text/csv" onChange={pickFile} hidden /></label></>}
      <button className="btn" onClick={() => csvDownload('master-tindakan.csv', COLS, rows || [])}><Download size={15} /> Ekspor CSV</button>
    </div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Tindakan</th><th>Jenis / kategori</th><th>Pelaksana</th><th>ICD-9-CM</th><th>KPTL</th><th>Status</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && open(r)}>
        <td><span className="code">{r.code}</span></td>
        <td><b>{r.name}</b><small className="muted block">{[r.service_name, r.care_settings?.join('/'), CHARGE_UNITS[r.charge_unit], r.needs_consent && 'informed consent'].filter(Boolean).join(' · ')}</small></td>
        <td className="small">{PROC_KINDS[r.kind] || r.kind}<span className={`pill-mini hcs-ml ${CX_TONE[r.complexity] || ''}`}>{COMPLEXITY[r.complexity]}</span></td>
        <td className="small">{PERFORMERS[r.performer] || r.performer}</td>
        <td>{r.icd9cm?.length ? <span className="hcs-codes">{r.icd9cm.map(c => <span key={c} className="code" title={(r.icd9_display || []).find(x => x.startsWith(`${c} `)) || ''}>{c}</span>)}</span> : <span className="muted small">—</span>}</td>
        <td>{r.kptl_code ? <span className="code" title={r.kptl_display || ''}>{r.kptl_code}</span> : <span className="muted small">—</span>}</td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">{r.source === 'CONTOH' ? 'Contoh' : 'Perlu verifikasi'}</span>}</td></tr>)}
        {rows && !rows.length && <tr><td colSpan={7} className="muted">Tidak ada tindakan.</td></tr>}{!rows && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}</tbody></table></div>

    {ed && <Modal wide title={ed.id ? ed.name : 'Tindakan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3 hcs-form">
        <label>Kode<input value={ed.code || ''} onChange={set('code')} disabled={!!ed.id} placeholder="mis. OP-APP" /></label>
        <label className="span2">Nama tindakan<input value={ed.name || ''} onChange={set('name')} /></label>
        <label>Layanan induk<select value={ed.service_code || ''} onChange={set('service_code')}><option value="">— umum (semua layanan) —</option>{services.map(s => <option key={s.code} value={s.code}>{s.name}</option>)}</select></label>
        <label>Jenis tindakan<select value={ed.kind} onChange={set('kind')}>{Object.entries(PROC_KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Kategori<select value={ed.complexity} onChange={set('complexity')}>{Object.entries(COMPLEXITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Pelaksana utama<select value={ed.performer} onChange={set('performer')}>{Object.entries(PERFORMERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Satuan tarif<select value={ed.charge_unit} onChange={set('charge_unit')}>{Object.entries(CHARGE_UNITS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Sumber data<select value={ed.source || 'RS'} onChange={set('source')}>{Object.entries(SOURCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
      </div>
      <fieldset className="hcs-fs"><legend>Setting pelayanan</legend><div className="row hcs-checks">{SETTINGS.map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={ed.care_settings.includes(k)} onChange={() => toggleSetting(k)} /> {l}</label>)}</div>
        <small className="muted">Rawat inap → tarif per kelas (KRIS, III, II, I, VIP, VVIP); rawat jalan/IGD → tarif non-kelas.</small></fieldset>
      <h4>Kodifikasi</h4>
      <TermPicker system="ICD9CM" label="ICD-9-CM (prosedur)" values={ed.icd9cm} display={icdNames}
        onAdd={(c, d) => { setEd(x => ({ ...x, icd9cm: x.icd9cm.includes(c) ? x.icd9cm : [...x.icd9cm, c] })); setIcdNames(n => ({ ...n, [c]: d })); }}
        onRemove={c => setEd(x => ({ ...x, icd9cm: x.icd9cm.filter(y => y !== c) }))} />
      <TermPicker system="KPTL" label="KPTL (SATUSEHAT)" single values={ed.kptl_code ? [ed.kptl_code] : []} display={ed.kptl_code ? { [ed.kptl_code]: ed.kptl_display } : {}}
        onAdd={(c, d) => setEd(x => ({ ...x, kptl_code: c, kptl_display: d }))} onRemove={() => setEd(x => ({ ...x, kptl_code: null, kptl_display: null }))} />
      {ed.icd9cm.length > 0 && <div className="row"><button type="button" className="btn sm" onClick={suggest}><Wand2 size={14} /> Saran KPTL dari mapping ICD-9-CM → KPTL</button></div>}
      {sugg?.length > 0 && <ul className="pick-list hcs-sugg">{sugg.map(s => <li key={`${s.icd9}-${s.code}`}><button type="button" onClick={() => { setEd(x => ({ ...x, kptl_code: s.code, kptl_display: s.display })); setSugg(null); }}>
        <span className="code">{s.code}</span><span>{s.display || '—'} <small className="muted">dari ICD-9-CM {s.icd9}{s.status && s.status !== 'active' ? ' · tidak aktif' : ''}</small></span></button></li>)}</ul>}
      <div className="form-grid g3 hcs-form">
        <label>Kode katalog penunjang<input value={ed.catalog_code || ''} onChange={set('catalog_code')} placeholder="opsional, mis. RAD-THPA" /></label>
        <label>Special CMG INA-CBG<input value={ed.cbg_special || ''} onChange={set('cbg_special')} placeholder="opsional (top-up prosedur khusus)" /></label>
        <label>Urutan<input inputMode="numeric" value={ed.sort_order ?? ''} onChange={set('sort_order')} /></label>
        <label className="span3">Keterangan<textarea rows={2} value={ed.description || ''} onChange={set('description')} /></label>
      </div>
      <div className="row hcs-checks">
        <label className="check"><input type="checkbox" checked={!!ed.needs_consent} onChange={set('needs_consent')} /> Wajib informed consent</label>
        <label className="check"><input type="checkbox" checked={ed.cito_allowed !== false} onChange={set('cito_allowed')} /> Boleh cito (tambahan tarif)</label>
        <label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={set('is_active')} /> Aktif</label>
        <label className="check"><input type="checkbox" checked={!!ed.verified} onChange={set('verified')} /> Terverifikasi (Komite Medis & Casemix)</label>
      </div>
      {ed.updated_by_name && <small className="muted">Terakhir diubah oleh {ed.updated_by_name}.</small>}
    </Modal>}

    {imp && <Modal wide title={`Impor ${imp.name}`} onClose={() => setImp(null)} footer={<><button className="btn" onClick={() => setImp(null)}>Batal</button><button className="btn primary" disabled={!imp.rows.length} onClick={runImport}>Impor {imp.rows.length} baris</button></>}>
      <p className="small">Baris dengan <b>kode</b> yang sama memperbarui tindakan yang ada; data lain tidak dihapus. Kode ICD-9-CM dan setting dipisah titik koma (mis. <code>13.41;13.71</code>, <code>RJ;RI</code>).
        {imp.unknown.length > 0 && <> Kolom diabaikan: <i>{imp.unknown.join(', ')}</i>.</>}</p>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Nama</th><th>Jenis</th><th>Kategori</th><th>ICD-9-CM</th></tr></thead>
        <tbody>{imp.rows.slice(0, 50).map((r, i) => <tr key={i}><td>{r.code}</td><td>{r.name}</td><td>{r.kind}</td><td>{r.complexity}</td><td>{r.icd9cm}</td></tr>)}</tbody></table></div>
      {imp.rows.length > 50 && <small className="muted">…dan {imp.rows.length - 50} baris lain.</small>}
    </Modal>}
  </div>;
}
