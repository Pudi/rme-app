'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BadgeCheck, CheckCircle2, ChevronRight, Download, Droplets, Link2Off, Lock, Pill, Plus, Power, Route, Search, ShieldAlert, Syringe, Trash2, Upload, X } from 'lucide-react';
import { DEPTS } from '@/lib/pm';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { RankBars } from './Charts';

const CATEGORY = { LAB_PK: 'Lab Patologi Klinik', LAB_PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', RAD: 'Radiologi', ECHO: 'Ekokardiografi', EKG: 'EKG', ENDO: 'Endoskopi', HD: 'Hemodialisis', LAIN: 'Lainnya' };

/* ================= Formularium ================= */
const FORMS = ['Tablet', 'Kapsul', 'Kaplet', 'Sirup', 'Suspensi', 'Injeksi', 'Infus', 'Salep', 'Krim', 'Tetes', 'Suppositoria', 'Inhaler', 'Puyer'];
const ROUTES = ['oral', 'IV', 'IM', 'SC', 'topikal', 'inhalasi', 'rektal', 'sublingual', 'tetes mata'];
const FLAGS = [['high_alert', 'High alert', 'Obat berisiko tinggi: verifikasi ganda saat dispensing', ShieldAlert, 'bad'],
  ['narcotic', 'Narkotika / psikotropika', 'Disimpan di lemari khusus & pencatatan tersendiri', Lock, 'nk'],
  ['fornas', 'Fornas', 'Masuk Formularium Nasional (JKN)', BadgeCheck, 'info'],
  ['verified', 'Terverifikasi farmasi', 'Sudah dicek Instalasi Farmasi, siap dipakai klinis', CheckCircle2, 'ok'],
  ['is_active', 'Aktif', 'Tampil saat dokter menulis resep', Power, 'brand']];
const formIcon = f => (/injeksi|infus/i.test(f || '') ? Syringe : /sirup|suspensi|tetes/i.test(f || '') ? Droplets : Pill);
const FILTERS = [['', 'Semua', Pill], ['verify', 'Perlu verifikasi', AlertTriangle], ['ok', 'Terverifikasi', CheckCircle2], ['ha', 'High alert', ShieldAlert], ['nk', 'Narkotika', Lock], ['nokfa', 'Tanpa KFA', Link2Off], ['off', 'Nonaktif', Power]];
const fmatch = (r, f) => !f || (f === 'verify' ? r.is_active && !r.verified : f === 'ok' ? r.verified && r.is_active : f === 'ha' ? r.high_alert : f === 'nk' ? r.narcotic : f === 'nokfa' ? !r.kfa_code : !r.is_active);

export function Formulary({ canWrite }) {
  const toast = useToast();
  const [term, setTerm] = useState(''); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [flt, setFlt] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api(`/api/cws/drugs?master=1&q=${encodeURIComponent(term)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [term, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const save = async () => { setBusy(true); try { await api('/api/cws/drugs', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const all = rows || []; const list = all.filter(r => fmatch(r, flt));
  const n = Object.fromEntries(FILTERS.map(([k]) => [k, all.filter(r => fmatch(r, k)).length]));
  return <div className="fm">
    <section className="fm-hero">
      <div className="fm-hero-t"><span className="fm-hero-ic" aria-hidden="true"><Pill size={22} /></span>
        <div><h2>Katalog Obat Lokal / Formularium</h2><p>Data awal adalah <b>contoh</b>. Instalasi Farmasi wajib memverifikasi dan melengkapi kode KFA (SATUSEHAT) sebelum dipakai klinis.</p></div></div>
      {canWrite && <button className="btn primary fm-new" onClick={() => setEd({ is_active: true })}><Plus size={16} /> Obat baru</button>}
      <div className="fm-kpis" role="group" aria-label="Saring obat">{FILTERS.map(([k, l, I], i) => <button key={k || 'all'} type="button" className={`fm-kpi k-${k || 'all'}${flt === k ? ' on' : ''}`} aria-pressed={flt === k} onClick={() => setFlt(flt === k ? '' : k)} style={{ '--i': i }}>
        <I size={15} aria-hidden="true" /><b>{rows ? n[k] : '–'}</b><span>{l}</span></button>)}</div>
    </section>
    <label className="fm-search"><Search size={17} aria-hidden="true" /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, kode, atau KFA…" aria-label="Cari obat" />{term && <button type="button" className="icon-btn" onClick={() => setTerm('')} aria-label="Hapus pencarian"><X size={15} /></button>}</label>
    {!rows ? <div className="fm-grid">{[0, 1, 2, 3, 4, 5].map(i => <div key={i} className="fm-card fm-skel" />)}</div>
      : list.length ? <div className="fm-grid" key={flt + term}>{list.map((r, i) => { const I = formIcon(r.form); return (
        <button type="button" key={r.id} className={`fm-card${!r.is_active ? ' off' : ''}${r.high_alert ? ' ha' : ''}`} onClick={() => canWrite && setEd(r)} disabled={!canWrite} style={{ '--i': Math.min(i, 14) }}>
          <span className="fm-ic" aria-hidden="true"><I size={18} /></span>
          <span className="fm-main">
            <b>{r.name}</b>
            <small>{[r.code, [r.form, r.strength].filter(Boolean).join(' '), r.route].filter(Boolean).join(' · ')}</small>
            <span className="fm-tags">
              {r.kfa_code ? <span className="fm-tag kfa">KFA {r.kfa_code}</span> : <span className="fm-tag nokfa"><Link2Off size={11} /> Belum ada KFA</span>}
              {r.high_alert && <span className="fm-tag bad">High alert</span>}{r.narcotic && <span className="fm-tag nk">Narkotika</span>}{r.fornas && <span className="fm-tag info">Fornas</span>}
            </span>
          </span>
          <span className={`fm-st ${!r.is_active ? 'off' : r.verified ? 'ok' : 'warn'}`}>{!r.is_active ? 'Nonaktif' : r.verified ? <><CheckCircle2 size={12} /> Terverifikasi</> : 'Perlu verifikasi'}</span>
          {canWrite && <ChevronRight size={16} className="fm-go" aria-hidden="true" />}
        </button>); })}</div>
      : <div className="fm-empty"><Pill size={30} /><b>Tidak ada obat yang cocok</b><p>Ubah kata kunci atau filter.</p></div>}
    {ed && <DrugForm ed={ed} setEd={setEd} busy={busy} onSave={save} />}
  </div>;
}

function DrugForm({ ed, setEd, busy, onSave }) {
  const set = (k, v) => setEd(x => ({ ...x, [k]: v }));
  const F = (k, l, p = {}) => <label className="fm-f"><span>{l}</span><input value={ed[k] ?? ''} onChange={e => set(k, e.target.value)} {...p} /></label>;
  const I = formIcon(ed.form);
  return <Modal wide title={ed.id ? 'Ubah obat' : 'Obat baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" disabled={busy} onClick={onSave}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
    <div className={`fm-prev${ed.high_alert ? ' ha' : ''}`} aria-live="polite">
      <span className="fm-ic" aria-hidden="true"><I size={20} /></span>
      <span className="fm-main"><b>{ed.name || 'Nama obat'}</b><small>{[ed.code || 'KODE', [ed.form, ed.strength].filter(Boolean).join(' '), ed.unit && `per ${ed.unit}`, ed.route].filter(Boolean).join(' · ')}</small>
        <span className="fm-tags">{ed.high_alert && <span className="fm-tag bad">High alert</span>}{ed.narcotic && <span className="fm-tag nk">Narkotika</span>}{ed.fornas && <span className="fm-tag info">Fornas</span>}
          <span className={`fm-tag ${ed.verified ? 'ok' : 'warn'}`}>{ed.verified ? 'Terverifikasi' : 'Perlu verifikasi'}</span>{ed.is_active === false && <span className="fm-tag">Nonaktif</span>}</span></span>
    </div>
    <section className="fm-sec" style={{ '--i': 0 }}><h4>Identitas</h4>
      <div className="fm-row">{F('code', 'Kode', { placeholder: 'mis. OB-AMBRO', autoCapitalize: 'characters' })}{F('name', 'Nama generik + kekuatan', { placeholder: 'mis. Ambroxol 30 mg' })}</div>
      <label className="fm-f"><span>Kode KFA <em>SATUSEHAT</em></span><input value={ed.kfa_code ?? ''} onChange={e => set('kfa_code', e.target.value)} placeholder="mis. 93000371" inputMode="numeric" />
        {!ed.kfa_code && <small className="fm-hint"><Link2Off size={12} /> Belum terhubung KFA — wajib sebelum kirim data obat ke SATUSEHAT.</small>}</label>
    </section>
    <section className="fm-sec" style={{ '--i': 1 }}><h4>Sediaan</h4>
      <span className="fm-lbl">Bentuk sediaan</span>
      <div className="fm-chips">{FORMS.map(f => <button key={f} type="button" className={ed.form === f ? 'on' : ''} aria-pressed={ed.form === f} onClick={() => set('form', ed.form === f ? '' : f)}>{f}</button>)}
        {ed.form && !FORMS.includes(ed.form) && <button type="button" className="on">{ed.form}</button>}</div>
      <div className="fm-row three">{F('strength', 'Kekuatan', { placeholder: '30 mg' })}{F('unit', 'Satuan', { placeholder: 'tab' })}<label className="fm-f"><span>Bentuk lain</span><input value={FORMS.includes(ed.form) ? '' : ed.form ?? ''} onChange={e => set('form', e.target.value)} placeholder="ketik bila tak ada di daftar" /></label></div>
      <span className="fm-lbl">Rute pemberian</span>
      <div className="fm-chips">{ROUTES.map(r => <button key={r} type="button" className={ed.route === r ? 'on' : ''} aria-pressed={ed.route === r} onClick={() => set('route', ed.route === r ? '' : r)}>{r}</button>)}</div>
    </section>
    <section className="fm-sec" style={{ '--i': 2 }}><h4>Keamanan & status</h4>
      <div className="fm-flags">{FLAGS.map(([k, l, d, Ic, tone]) => { const on = k === 'is_active' ? ed.is_active !== false : !!ed[k]; return (
        <button key={k} type="button" role="switch" aria-checked={on} className={`fm-flag t-${tone}${on ? ' on' : ''}`} onClick={() => set(k, !on)}>
          <span className="fm-fic" aria-hidden="true"><Ic size={16} /></span><span className="fm-ftx"><b>{l}</b><small>{d}</small></span><span className="fm-sw" aria-hidden="true"><i /></span>
        </button>); })}</div>
      <label className="fm-f"><span>Catatan</span><textarea rows={2} value={ed.notes ?? ''} onChange={e => set('notes', e.target.value)} placeholder="mis. sumber data, aturan khusus, sinonim" /></label>
    </section>
  </Modal>;
}

/* ================= Katalog penunjang ================= */
// Kolom impor (header CSV) → field. Mendukung header Indonesia maupun nama field.
const COLS = [['kode', 'code'], ['kategori', 'category'], ['kelompok', 'group_name'], ['nama', 'name'], ['loinc', 'loinc'], ['loinc_display', 'loinc_display'], ['tipe_hasil', 'result_type'],
  ['satuan', 'unit'], ['rujukan_bawah', 'ref_low'], ['rujukan_atas', 'ref_high'], ['rujukan_teks', 'ref_text'], ['kritis_bawah', 'crit_low'], ['kritis_atas', 'crit_high'],
  ['spesimen', 'specimen'], ['kode_spesimen_snomed', 'specimen_code'], ['aktif', 'is_active'], ['terverifikasi', 'verified']];
function parseCsv(text) {
  const firstLine = text.split(/\r?\n/)[0] || ''; const delim = (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ',';
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
    else if (ch === '"') q = true; else if (ch === delim) { row.push(cur); cur = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cur); cur = ''; if (row.some(x => x.trim())) rows.push(row); row = []; }
    else cur += ch;
  }
  row.push(cur); if (row.some(x => x.trim())) rows.push(row);
  const head = (rows.shift() || []).map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const map = head.map(h => COLS.find(([id, f]) => id === h || f === h)?.[1] || null);
  return { rows: rows.map(r => Object.fromEntries(map.map((f, i) => [f, (r[i] ?? '').trim()]).filter(([f, v]) => f && v !== ''))), unknown: head.filter((h, i) => !map[i]) };
}
const csvCell = v => { const t = v == null ? '' : String(v); return /[",;\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
const download = (name, text) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const SRC = { SATUSEHAT: ['SATUSEHAT', 'ok'], RS: ['Ref. RS', ''], SIMRS: ['SIMRS', ''], CONTOH: ['Contoh', 'warn'] };

function TermPicker({ system, value, onPick, placeholder }) {
  const [t, setT] = useState(''); const [r, setR] = useState(null);
  useEffect(() => { if (t.trim().length < 2) { setR(null); return; } const h = setTimeout(() => api(`/api/cws/terminology?system=${system}&q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(setR).catch(() => setR(null)), 300); return () => clearTimeout(h); }, [t, system]);
  return <div className="term-pick"><div className="search-box"><Search size={14} /><input value={t} onChange={e => setT(e.target.value)} placeholder={placeholder} /></div>
    {r && !r.loaded && <small className="muted">Rilis {system === 'LOINC' ? 'LOINC' : 'SNOMED CT'} belum diimpor di Clinical Terminology — isi kode manual sesuai Master SATUSEHAT.</small>}
    {r?.rows?.length > 0 && <ul className="pick-list">{r.rows.map(x => <li key={x.code}><button type="button" onClick={() => { onPick(x); setT(''); setR(null); }}><span className="code">{x.code}</span><span>{x.display}</span></button></li>)}</ul>}
    {value && <small className="muted">Terpilih: {value}</small>}</div>;
}

export function ServiceCatalog({ canWrite }) {
  const toast = useToast();
  const [dept, setDept] = useState('LAB_PK'); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [term, setTerm] = useState('');
  const [specs, setSpecs] = useState([]); const [imp, setImp] = useState(null); const [spEd, setSpEd] = useState(null);
  const load = useCallback(() => api('/api/cws/catalog?all=1').then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [toast]);
  const loadSpecs = useCallback(() => api('/api/cws/specimens').then(setSpecs).catch(() => {}), []);
  useEffect(() => { load(); loadSpecs(); }, [load, loadSpecs]);
  const D = DEPTS.find(x => x[0] === dept);
  const list = (rows || []).filter(r => D[3].includes(r.category) && (!term || `${r.name} ${r.code} ${r.loinc || ''} ${r.group_name}`.toLowerCase().includes(term.toLowerCase())));
  const mapped = list.filter(r => r.loinc).length;
  const save = async () => { try { await api('/api/cws/catalog', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={e => setEd(x => ({ ...x, [k]: e.target.value }))} {...p} /></label>;
  async function pickFile(e) {
    const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
    const { rows: rs, unknown } = parseCsv(await f.text());
    setImp({ name: f.name, rows: rs, unknown, source: /satu ?sehat|loinc/i.test(f.name) ? 'SATUSEHAT' : 'RS' });
  }
  async function runImport() { try { const r = await api('/api/cws/catalog/import', 'POST', { rows: imp.rows, source: imp.source }); toast('Impor selesai', `${r.inserted} item baru, ${r.updated} diperbarui`); setImp(null); load(); } catch (e) { toast('Gagal impor', e.message, 'danger'); } }
  const exportCsv = () => download(`katalog-penunjang-${dept.toLowerCase()}.csv`, [COLS.map(c => c[0]).join(','), ...list.map(r => COLS.map(([, f]) => csvCell(r[f])).join(','))].join('\n'));
  const templateCsv = () => download('template-impor-katalog-penunjang.csv', [COLS.map(c => c[0]).join(','), 'PK-HB,LAB_PK,Hematologi,Hemoglobin,718-7,Hemoglobin [Mass/volume] in Blood,numeric,g/dL,12,18,,7,20,Darah EDTA,119297000,true,false', 'RAD-THPA,RAD,Radiologi Konvensional,Foto Thorax PA,,,report,,,,,,,,,true,false'].join('\n'));
  const saveSp = async () => { try { await api('/api/cws/specimens', 'POST', spEd); toast('Spesimen tersimpan'); setSpEd(null); loadSpecs(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return <div className="wl">
    <div className="rg-head"><div><h2>Katalog Pemeriksaan Penunjang</h2></div>
      <div className="row">{canWrite && <><button className="btn" onClick={templateCsv}><Download size={15} /> Template CSV</button>
        <label className="btn file-btn"><Upload size={15} /> Impor CSV<input type="file" accept=".csv,text/csv" onChange={pickFile} hidden /></label>
        <button className="btn primary" onClick={() => setEd({ category: D[3][0], result_type: dept.startsWith('LAB') || dept === 'MIKRO' ? 'numeric' : 'report', is_active: true, source: 'RS' })}><Plus size={15} /> Item baru</button></>}
        <button className="btn" onClick={exportCsv}><Download size={15} /> Ekspor</button></div></div>
    <div className="seg pm-seg">{DEPTS.map(([k, short]) => <button key={k} className={dept === k ? 'on' : ''} onClick={() => setDept(k)}>{short} <small>{(rows || []).filter(r => DEPTS.find(x => x[0] === k)[3].includes(r.category)).length}</small></button>)}</div>
    <div className="row wl-filters"><div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, kode, LOINC, kelompok…" /></div>
      <span className="pill-mini ok">{mapped}/{list.length} ter-mapping LOINC</span></div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Pemeriksaan</th><th>Kelompok</th><th>LOINC</th><th>Spesimen (SNOMED)</th><th>Nilai rujukan</th><th>Sumber</th><th>Status</th></tr></thead>
      <tbody>{list.map(r => <tr key={r.code} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd({ ...r, _existing: true })}><td>{r.code}</td><td><b>{r.name}</b><small className="muted block">{CATEGORY[r.category]}</small></td><td className="small">{r.group_name}</td>
        <td>{r.loinc ? <span className="code" title={r.loinc_display || ''}>{r.loinc}</span> : <span className="muted small">belum</span>}</td>
        <td className="small">{r.specimen_name || r.specimen || '–'}{r.specimen_code && <small className="muted block">{r.specimen_code}</small>}</td>
        <td className="small">{r.ref_text || (r.ref_low != null ? `${r.ref_low}–${r.ref_high} ${r.unit}` : '–')}</td>
        <td><span className={`pill-mini ${SRC[r.source]?.[1] || ''}`}>{SRC[r.source]?.[0] || r.source}</span></td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">Perlu verifikasi</span>}</td></tr>)}
        {rows && !list.length && <tr><td colSpan={8} className="muted">Belum ada item pada instalasi ini.</td></tr>}</tbody></table></div>
    <section className="ehr-card" style={{ marginTop: 16 }}><header><h3>Jenis Spesimen (SNOMED CT · SATUSEHAT Specimen.type)</h3>{canWrite && <button className="btn sm" onClick={() => setSpEd({})}><Plus size={14} /> Spesimen</button>}</header>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode SNOMED</th><th>Nama</th><th>Display</th><th>Wadah</th><th>Status</th></tr></thead>
        <tbody>{specs.map(x => <tr key={x.code} className={canWrite ? 'click' : ''} onClick={() => canWrite && setSpEd(x)}><td><span className="code">{x.code}</span></td><td>{x.display_id}</td><td className="small muted">{x.display}</td><td className="small">{x.container}</td>
          <td>{x.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">Perlu verifikasi</span>}</td></tr>)}</tbody></table></div></section>
    {ed && <Modal wide title={ed.name || 'Item pemeriksaan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3">{F('code', 'Kode', { disabled: !!ed._existing })}{F('name', 'Nama pemeriksaan')}
        <label>Kategori<select value={ed.category} onChange={e => setEd(x => ({ ...x, category: e.target.value }))}>{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {F('group_name', 'Kelompok (mis. Hematologi, USG, CT Scan)')}
        <label>Tipe hasil<select value={ed.result_type} onChange={e => setEd(x => ({ ...x, result_type: e.target.value }))}><option value="numeric">Angka</option><option value="text">Teks singkat</option><option value="report">Laporan/ekspertise</option></select></label>
        <label>Sumber data<select value={ed.source || 'RS'} onChange={e => setEd(x => ({ ...x, source: e.target.value }))}><option value="SATUSEHAT">Master SATUSEHAT</option><option value="RS">Referensi RS</option><option value="SIMRS">SIMRS</option><option value="CONTOH">Contoh</option></select></label></div>
      <h4>Kode SATUSEHAT</h4>
      <div className="form-grid g3">{F('loinc', 'Kode LOINC', { placeholder: 'mis. 718-7' })}<label className="span2">Display LOINC<input value={ed.loinc_display || ''} onChange={e => setEd(x => ({ ...x, loinc_display: e.target.value }))} /></label></div>
      <TermPicker system="LOINC" value={ed.loinc ? `${ed.loinc} ${ed.loinc_display || ''}` : ''} placeholder="Cari di rilis LOINC (Clinical Terminology)…" onPick={x => setEd(v => ({ ...v, loinc: x.code, loinc_display: x.display }))} />
      <div className="form-grid g3">
        <label>Jenis spesimen (SNOMED CT)<select value={ed.specimen_code || ''} onChange={e => setEd(x => ({ ...x, specimen_code: e.target.value || null, specimen: specs.find(s => s.code === e.target.value)?.display_id || x.specimen }))}>
          <option value="">— tanpa spesimen —</option>{specs.map(s => <option key={s.code} value={s.code}>{s.display_id} ({s.code})</option>)}</select></label>
        {F('specimen', 'Keterangan spesimen / tabung')}{F('unit', 'Satuan (UCUM)')}</div>
      <h4>Nilai rujukan & kritis</h4>
      <div className="form-grid g3">{F('ref_low', 'Rujukan bawah', { inputMode: 'decimal' })}{F('ref_high', 'Rujukan atas', { inputMode: 'decimal' })}{F('ref_text', 'Rujukan (teks)')}{F('crit_low', 'Kritis ≤', { inputMode: 'decimal' })}{F('crit_high', 'Kritis ≥', { inputMode: 'decimal' })}{F('sort', 'Urutan', { inputMode: 'numeric' })}</div>
      <div className="row"><label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={e => setEd(x => ({ ...x, is_active: e.target.checked }))} /> Aktif</label>
        <label className="check"><input type="checkbox" checked={!!ed.verified} onChange={e => setEd(x => ({ ...x, verified: e.target.checked }))} /> Terverifikasi instalasi</label></div></Modal>}
    {imp && <Modal wide title={`Impor ${imp.name}`} onClose={() => setImp(null)} footer={<><button className="btn" onClick={() => setImp(null)}>Batal</button><button className="btn primary" disabled={!imp.rows.length} onClick={runImport}>Impor {imp.rows.length} baris</button></>}>
      <p className="small">Baris dengan <b>kode</b> yang sama akan memperbarui item yang ada (data lain tidak dihapus).{imp.unknown.length > 0 && <> Kolom diabaikan: <i>{imp.unknown.join(', ')}</i>.</>}</p>
      <label>Sumber data<select value={imp.source} onChange={e => setImp(x => ({ ...x, source: e.target.value }))}><option value="SATUSEHAT">Master SATUSEHAT (LOINC Kemenkes)</option><option value="RS">Referensi RS</option><option value="SIMRS">SIMRS</option></select></label>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th>Kode</th><th>Kategori</th><th>Kelompok</th><th>Nama</th><th>LOINC</th><th>Spesimen</th></tr></thead>
        <tbody>{imp.rows.slice(0, 15).map((r, i) => <tr key={i}><td>{r.code}</td><td>{r.category}</td><td>{r.group_name}</td><td>{r.name}</td><td>{r.loinc}</td><td>{r.specimen_code || r.specimen}</td></tr>)}</tbody></table></div>
      {imp.rows.length > 15 && <p className="muted small">… dan {imp.rows.length - 15} baris lain.</p>}</Modal>}
    {spEd && <Modal title={spEd.code ? `Spesimen ${spEd.display_id}` : 'Jenis spesimen baru'} onClose={() => setSpEd(null)} footer={<><button className="btn" onClick={() => setSpEd(null)}>Batal</button><button className="btn primary" onClick={saveSp}>Simpan</button></>}>
      <TermPicker system="SNOMED" placeholder="Cari specimen di rilis SNOMED CT…" value={spEd.code ? `${spEd.code} ${spEd.display || ''}` : ''} onPick={x => setSpEd(v => ({ ...v, code: x.code, display: x.display }))} />
      <div className="form-grid">{['code', 'Kode SNOMED CT', 'display', 'Display (EN)', 'display_id', 'Nama (Indonesia)', 'container', 'Wadah / tabung'].reduce((a, v, i, arr) => (i % 2 ? a : [...a, [arr[i], arr[i + 1]]]), []).map(([k, l]) =>
        <label key={k}>{l}<input value={spEd[k] || ''} onChange={e => setSpEd(x => ({ ...x, [k]: e.target.value }))} /></label>)}</div>
      <label className="check"><input type="checkbox" checked={!!spEd.verified} onChange={e => setSpEd(x => ({ ...x, verified: e.target.checked }))} /> Terverifikasi</label></Modal>}
  </div>;
}

/* ================= Master Clinical Pathway ================= */
const ST = { draft: ['Draft', 'st-wait'], active: ['Aktif', 'st-done'], retired: ['Arsip', 'st-cancel'] };
const PROF = ['dokter', 'perawat', 'bidan', 'gizi', 'fisio', 'farmasi'];
export function PathwayMaster({ canWrite }) {
  const toast = useToast();
  const [rows, setRows] = useState(null); const [ed, setEd] = useState(null); const [view, setView] = useState(null);
  const load = useCallback(() => api('/api/cws/pathways').then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const open = async (p, edit) => { const full = await api(`/api/cws/pathways/${p.id}`); edit ? setEd({ ...full, icd10_codes: full.icd10_codes.join(', ') }) : setView(full); };
  const save = async () => { try { await api('/api/cws/pathways', 'POST', ed); toast('Pathway tersimpan'); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const action = async (p, a) => { try { await api(`/api/cws/pathways/${p.id}`, 'POST', { action: a }); toast('Berhasil', { activate: 'Pathway disahkan & aktif', retire: 'Pathway diarsipkan', revise: 'Versi baru (draft) dibuat' }[a]); setView(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const actRow = (i, k, v) => setEd(x => ({ ...x, activities: x.activities.map((a, j) => (j === i ? { ...a, [k]: v } : a)) }));
  return <div className="wl">
    <div className="rg-head"><div><h2><Route size={22} /> Clinical Pathway</h2><p className="muted">Disusun per ICD-10 mengacu PNPK/PPK, disahkan pengguna lain (Komite Medik/PMKP), berversi. Pathway aktif otomatis disarankan di EHR saat diagnosa utama cocok.</p></div>
      {canWrite && <button className="btn primary" onClick={() => setEd({ code: '', name: '', icd10_codes: '', target_los: 3, description: '', activities: [{ day_no: 1, profession: 'dokter', category: 'Asesmen', activity: '' }] })}><Plus size={15} /> Pathway baru</button>}</div>
    <div className="tbl-wrap"><table className="tbl cardify"><thead><tr><th>Kode</th><th>Nama</th><th>ICD-10</th><th>Versi</th><th>LOS</th><th>Aktivitas</th><th>Dipakai</th><th>Status</th><th /></tr></thead>
      <tbody>{rows?.map(p => <tr key={p.id} className="click" onClick={() => open(p, false)}><td>{p.code}</td><td><b>{p.name}</b></td><td>{p.icd10_codes.join(', ')}</td><td>v{p.version}</td><td>{p.target_los} hr</td><td>{p.activities}</td><td>{p.used}</td>
        <td><span className={`wl-st ${ST[p.status][1]}`}>{ST[p.status][0]}</span></td><td>{canWrite && p.status === 'draft' && <button className="btn sm" onClick={e => { e.stopPropagation(); open(p, true); }}>Ubah</button>}</td></tr>)}</tbody></table></div>
    {view && <Modal wide title={`${view.name} · v${view.version}`} onClose={() => setView(null)} footer={canWrite && <>
      {view.status === 'draft' && <button className="btn primary" onClick={() => action(view, 'activate')}>Sahkan & aktifkan</button>}
      {view.status === 'active' && <button className="btn danger" onClick={() => action(view, 'retire')}>Arsipkan</button>}
      {view.status !== 'draft' && <button className="btn" onClick={() => action(view, 'revise')}>Buat versi baru</button>}</>}>
      <p className="small muted">ICD-10: {view.icd10_codes.join(', ')} · Target LOS {view.target_los} hari{view.approved_at && ` · Disahkan ${fmtTime(view.approved_at)}`}</p>{view.description && <p>{view.description}</p>}
      <div className="two-col"><div><h4>Aktivitas</h4><ol className="plain">{view.activities.map(a => <li key={a.id}><span className="pill-mini">H{a.day_no}</span> <span className="pill-mini">{a.profession}</span> {a.activity}</li>)}</ol></div>
        <div><h4>Kepatuhan per aktivitas ({view.compliance[0]?.total || 0} episode)</h4><RankBars rows={view.compliance.filter(c => c.total).map(c => ({ name: `H${c.day_no} ${c.activity}`, n: Math.round((c.done / c.total) * 100) }))} empty="Belum dipakai pada episode." />
          <small className="muted">Nilai = % episode yang menuntaskan aktivitas.</small></div></div></Modal>}
    {ed && <Modal wide title={ed.id ? `Ubah ${ed.name}` : 'Pathway baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan draft</button></>}>
      <div className="form-grid g3"><label>Kode<input value={ed.code} onChange={e => setEd(x => ({ ...x, code: e.target.value }))} placeholder="CP-DHF" /></label>
        <label className="span2">Nama<input value={ed.name} onChange={e => setEd(x => ({ ...x, name: e.target.value }))} /></label>
        <label>ICD-10 pemicu<input value={ed.icd10_codes} onChange={e => setEd(x => ({ ...x, icd10_codes: e.target.value }))} placeholder="A91, A90" /></label>
        <label>Target LOS (hari)<input type="number" value={ed.target_los} onChange={e => setEd(x => ({ ...x, target_los: e.target.value }))} /></label>
        <label>Deskripsi / referensi<input value={ed.description} onChange={e => setEd(x => ({ ...x, description: e.target.value }))} /></label></div>
      <h4>Aktivitas</h4>
      <div className="tbl-wrap"><table className="tbl compact"><thead><tr><th style={{ width: 70 }}>Hari</th><th style={{ width: 120 }}>Profesi</th><th style={{ width: 140 }}>Kategori</th><th>Aktivitas</th><th /></tr></thead>
        <tbody>{ed.activities.map((a, i) => <tr key={i}><td><input type="number" value={a.day_no} onChange={e => actRow(i, 'day_no', e.target.value)} /></td>
          <td><select value={a.profession} onChange={e => actRow(i, 'profession', e.target.value)}>{PROF.map(p => <option key={p}>{p}</option>)}</select></td>
          <td><input value={a.category} onChange={e => actRow(i, 'category', e.target.value)} /></td><td><input value={a.activity} onChange={e => actRow(i, 'activity', e.target.value)} /></td>
          <td><button className="icon-btn" onClick={() => setEd(x => ({ ...x, activities: x.activities.filter((_, j) => j !== i) }))} aria-label="Hapus"><Trash2 size={14} /></button></td></tr>)}</tbody></table></div>
      <button className="btn sm" onClick={() => setEd(x => ({ ...x, activities: [...x.activities, { day_no: x.activities.at(-1)?.day_no || 1, profession: 'dokter', category: '', activity: '' }] }))}><Plus size={14} /> Aktivitas</button>
    </Modal>}
  </div>;
}
