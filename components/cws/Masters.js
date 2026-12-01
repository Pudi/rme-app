'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus, Route, Search, Trash2 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { RankBars } from './Charts';

const CATEGORY = { LAB_PK: 'Lab Patologi Klinik', LAB_PA: 'Patologi Anatomi', MIKRO: 'Mikrobiologi', RAD: 'Radiologi', ECHO: 'Ekokardiografi', EKG: 'EKG', ENDO: 'Endoskopi', HD: 'Hemodialisis', LAIN: 'Lainnya' };

/* ================= Formularium ================= */
export function Formulary({ canWrite }) {
  const toast = useToast();
  const [term, setTerm] = useState(''); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null);
  const load = useCallback(() => api(`/api/cws/drugs?master=1&q=${encodeURIComponent(term)}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [term, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  const save = async () => { try { await api('/api/cws/drugs', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={e => setEd(x => ({ ...x, [k]: e.target.value }))} {...p} /></label>;
  const C = (k, l) => <label className="check"><input type="checkbox" checked={!!ed[k]} onChange={e => setEd(x => ({ ...x, [k]: e.target.checked }))} /> {l}</label>;
  return <div className="wl">
    <div className="rg-head"><div><h2>Katalog Obat Lokal / Formularium</h2><p className="muted">Data awal adalah <b>contoh</b> — Instalasi Farmasi wajib memverifikasi dan melengkapi kode KFA (SATUSEHAT) sebelum dipakai klinis.</p></div>
      {canWrite && <button className="btn primary" onClick={() => setEd({ is_active: true })}><Plus size={15} /> Obat baru</button>}</div>
    <div className="search-box"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, kode, KFA…" /></div>
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>Bentuk</th><th>Rute</th><th>KFA</th><th>Tanda</th><th>Status</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.id} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd(r)}><td>{r.code}</td><td><b>{r.name}</b></td><td>{r.form} {r.strength}</td><td>{r.route}</td><td>{r.kfa_code || <span className="muted">–</span>}</td>
        <td>{r.high_alert && <span className="ha">HA</span>}{r.narcotic && <span className="ha nk">N</span>}{r.fornas && <span className="pill-mini">Fornas</span>}</td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">Perlu verifikasi</span>}</td></tr>)}</tbody></table></div>
    {ed && <Modal wide title={ed.id ? `Ubah ${ed.name}` : 'Obat baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3">{F('code', 'Kode')}{F('name', 'Nama generik + kekuatan')}{F('kfa_code', 'Kode KFA')}{F('form', 'Bentuk sediaan')}{F('strength', 'Kekuatan')}{F('unit', 'Satuan')}{F('route', 'Rute')}{F('notes', 'Catatan')}</div>
      <div className="row">{C('high_alert', 'High alert')}{C('narcotic', 'Narkotika/psikotropika')}{C('fornas', 'Fornas')}{C('is_active', 'Aktif')}{C('verified', 'Terverifikasi farmasi')}</div></Modal>}
  </div>;
}

/* ================= Katalog penunjang ================= */
export function ServiceCatalog({ canWrite }) {
  const toast = useToast();
  const [cat, setCat] = useState(''); const [rows, setRows] = useState(null); const [ed, setEd] = useState(null);
  const load = useCallback(() => api(`/api/cws/catalog?all=1&category=${cat}`).then(setRows).catch(e => toast('Gagal', e.message, 'danger')), [cat, toast]);
  useEffect(() => { load(); }, [load]);
  const save = async () => { try { await api('/api/cws/catalog', 'POST', ed); toast('Tersimpan', ed.name); setEd(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  const F = (k, l, p = {}) => <label>{l}<input value={ed[k] ?? ''} onChange={e => setEd(x => ({ ...x, [k]: e.target.value }))} {...p} /></label>;
  return <div className="wl">
    <div className="rg-head"><div><h2>Katalog Pemeriksaan Penunjang</h2><p className="muted">Nilai rujukan & batas kritis contoh (dewasa umum) — wajib ditetapkan Instalasi Lab/Radiologi sesuai metode & alat RS. LOINC untuk interoperabilitas SATUSEHAT.</p></div>
      {canWrite && <button className="btn primary" onClick={() => setEd({ category: cat || 'LAB_PK', result_type: 'numeric', is_active: true })}><Plus size={15} /> Pemeriksaan baru</button>}</div>
    <div className="seg">{[['', 'Semua'], ...Object.entries(CATEGORY)].map(([k, l]) => <button key={k} className={cat === k ? 'on' : ''} onClick={() => setCat(k)}>{l}</button>)}</div>
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Kode</th><th>Pemeriksaan</th><th>Kelompok</th><th>LOINC</th><th>Tipe</th><th>Nilai rujukan</th><th>Kritis</th><th>Status</th></tr></thead>
      <tbody>{rows?.map(r => <tr key={r.code} className={canWrite ? 'click' : ''} onClick={() => canWrite && setEd({ ...r, _existing: true })}><td>{r.code}</td><td><b>{r.name}</b></td><td className="small">{CATEGORY[r.category]} · {r.group_name}</td><td>{r.loinc || '–'}</td><td>{r.result_type}</td>
        <td className="small">{r.ref_text || (r.ref_low != null ? `${r.ref_low}–${r.ref_high} ${r.unit}` : '–')}</td><td className="small">{r.crit_low != null || r.crit_high != null ? `≤${r.crit_low ?? '-'} / ≥${r.crit_high ?? '-'}` : '–'}</td>
        <td>{!r.is_active ? <span className="pill-mini">Nonaktif</span> : r.verified ? <span className="pill-mini ok">Terverifikasi</span> : <span className="pill-mini warn">Perlu verifikasi</span>}</td></tr>)}</tbody></table></div>
    {ed && <Modal wide title={ed.name || 'Pemeriksaan baru'} onClose={() => setEd(null)} footer={<><button className="btn" onClick={() => setEd(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid g3">{F('code', 'Kode', { disabled: !!ed._existing })}{F('name', 'Nama')}
        <label>Kategori<select value={ed.category} onChange={e => setEd(x => ({ ...x, category: e.target.value }))}>{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        {F('group_name', 'Kelompok')}{F('loinc', 'LOINC')}
        <label>Tipe hasil<select value={ed.result_type} onChange={e => setEd(x => ({ ...x, result_type: e.target.value }))}><option value="numeric">Angka</option><option value="text">Teks singkat</option><option value="report">Laporan/ekspertise</option></select></label>
        {F('unit', 'Satuan')}{F('ref_low', 'Rujukan bawah', { inputMode: 'decimal' })}{F('ref_high', 'Rujukan atas', { inputMode: 'decimal' })}{F('ref_text', 'Rujukan (teks)')}{F('crit_low', 'Kritis ≤', { inputMode: 'decimal' })}{F('crit_high', 'Kritis ≥', { inputMode: 'decimal' })}{F('specimen', 'Spesimen')}{F('sort', 'Urutan', { inputMode: 'numeric' })}</div>
      <div className="row"><label className="check"><input type="checkbox" checked={ed.is_active !== false} onChange={e => setEd(x => ({ ...x, is_active: e.target.checked }))} /> Aktif</label>
        <label className="check"><input type="checkbox" checked={!!ed.verified} onChange={e => setEd(x => ({ ...x, verified: e.target.checked }))} /> Terverifikasi instalasi</label></div></Modal>}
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
    <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Kode</th><th>Nama</th><th>ICD-10</th><th>Versi</th><th>LOS</th><th>Aktivitas</th><th>Dipakai</th><th>Status</th><th /></tr></thead>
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
