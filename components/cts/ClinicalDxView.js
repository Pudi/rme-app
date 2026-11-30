'use client';
import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Plus, Trash2, Search } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { ConceptDetail, ConceptPicker, FlagChips, useFlagTypes } from './common';

const CODE = 'master.cts.clinical_dx';

/* Master Diagnosa Klinis: nama diagnosa yang dipakai dokter, mengelompokkan kode ICD-10.
   Kategori (kronis/khusus) diturunkan otomatis dari flag kode ICD-10 anggotanya. */
export default function ClinicalDxView() {
  const toast = useToast();
  const params = useSearchParams();
  const { write } = useCan(CODE);
  const flagTypes = useFlagTypes();
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [flag, setFlag] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [open, setOpen] = useState(params.get('id') ? Number(params.get('id')) : null);
  const [adding, setAdding] = useState(false);
  const load = useCallback(() => api(`/api/cts/clinical-dx?q=${encodeURIComponent(q)}&flag=${flag}&status=${status}`).then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [q, flag, status, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>Diagnosa Klinis</h2>
        <div className="muted small">Nama diagnosa klinis RS yang mengelompokkan satu atau lebih kode ICD-10. Kategori kronis/khusus mengikuti flag kode ICD-10 anggotanya.</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{write && <button className="btn primary" onClick={() => setAdding(true)}><Plus size={16} /> Diagnosa klinis baru</button>}</div></div>
      <div className="toolbar">
        <div className="field" style={{ flex: 2, minWidth: 200 }}><Search size={16} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari nama, sinonim, kode, atau kode ICD-10" aria-label="Cari diagnosa klinis" /></div>
        <select value={flag} onChange={e => setFlag(e.target.value)} aria-label="Kategori"><option value="">Semua kategori</option>{flagTypes.map(t => <option key={t.code} value={t.code}>{t.label}</option>)}</select>
        <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Status"><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option><option value="">Semua status</option></select>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Diagnosa klinis</th><th>Kode</th><th>ICD-10</th><th>Kategori</th><th>Status</th></tr></thead>
          <tbody>
            {rows?.length === 0 && <tr><td colSpan={5} className="muted">Belum ada diagnosa klinis. Buat dari sini atau dari detail kode di menu ICD-10 (Diagnosis).</td></tr>}
            {rows?.map(d => (
              <tr key={d.id} style={{ cursor: 'pointer' }} onClick={() => setOpen(d.id)}>
                <td className="main-cell"><b>{d.nama}</b>{d.sinonim && <div className="muted small">{d.sinonim}</div>}</td>
                <td data-label="Kode"><code>{d.kode}</code></td>
                <td data-label="ICD-10" className="small wrap"><span>{d.icd_codes || '-'} <span className="muted">({d.jumlah_icd})</span></span></td>
                <td data-label="Kategori" className="wrap"><span><FlagChips flags={d.flags} />{!d.flags.length && <span className="muted small">-</span>}</span></td>
                <td data-label="Status">{d.status === 'ACTIVE' ? <Badge kind="ok">Aktif</Badge> : <Badge kind="gray">Nonaktif</Badge>}</td>
              </tr>))}
          </tbody>
        </table>
      </div>
      {adding && <NewDx onClose={() => setAdding(false)} onCreated={id => { setAdding(false); load(); setOpen(id); }} />}
      {open && <DxDetail id={open} canWrite={write} onClose={() => { setOpen(null); load(); }} />}
    </>
  );
}

function NewDx({ onClose, onCreated }) {
  const toast = useToast();
  const [f, setF] = useState({ nama: '', sinonim: '', deskripsi: '' });
  const [icd, setIcd] = useState(null);
  const [desc, setDesc] = useState(false);
  async function save() {
    try { const r = await api('/api/cts/clinical-dx', 'POST', { ...f, from_icd: icd?.code, include_descendants: desc }); toast('Diagnosa klinis dibuat', r.kode); onCreated(r.id); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title="Diagnosa klinis baru" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={f.nama.trim().length < 3} onClick={save}>Simpan</button></>}>
      <ConceptPicker systems={[{ code: 'ICD10' }]} value={icd} onChange={v => { setIcd(v); if (v && !f.nama) setF(x => ({ ...x, nama: '' })); }} label="Inisialisasi dari kode ICD-10 (opsional)" />
      {icd && <label className="row" style={{ fontWeight: 400, marginTop: 8 }}><input type="checkbox" checked={desc} onChange={e => setDesc(e.target.checked)} /> Kelompokkan juga seluruh turunan {icd.code}</label>}
      <label htmlFor="nn">Nama diagnosa klinis</label><input id="nn" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} placeholder="mis. Hipertensi Esensial" />
      <label htmlFor="ns">Sinonim / singkatan</label><input id="ns" value={f.sinonim} onChange={e => setF({ ...f, sinonim: e.target.value })} placeholder="mis. HT, darah tinggi" />
      <label htmlFor="nd">Deskripsi / catatan klinis</label><input id="nd" value={f.deskripsi} onChange={e => setF({ ...f, deskripsi: e.target.value })} />
    </Modal>
  );
}

function DxDetail({ id, canWrite, onClose }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [add, setAdd] = useState(null);
  const [addDesc, setAddDesc] = useState(false);
  const [concept, setConcept] = useState(null);
  const load = useCallback(() => api(`/api/cts/clinical-dx/${id}`).then(x => { setD(x); setF({ nama: x.nama, sinonim: x.sinonim, deskripsi: x.deskripsi, status: x.status }); })
    .catch(e => toast('Gagal', e.message, 'danger')), [id, toast]);
  useEffect(() => { load(); }, [load]);

  async function saveInfo() { try { await api(`/api/cts/clinical-dx/${id}`, 'PUT', f); toast('Tersimpan'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  async function addIcd() {
    try {
      const r = await api(`/api/cts/clinical-dx/${id}/icd`, 'POST', { code: add.code, include_descendants: addDesc, is_primary: !d.icd.length });
      if (r.alsoIn.length) toast('Ditambahkan — perhatian', `Kode ${add.code} juga ada di: ${r.alsoIn.map(x => x.nama).join(', ')}`, 'warn', 9000); else toast('Kode ICD-10 ditambahkan');
      setAdd(null); setAddDesc(false); load();
    } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function update(i, patch) { try { await api(`/api/cts/clinical-dx/${id}/icd`, 'POST', { code: i.icd_code, include_descendants: i.include_descendants, is_primary: i.is_primary, ...patch }); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } }
  async function remove(i) { if (!confirm(`Keluarkan ${i.icd_code} dari kelompok?`)) return; try { await api(`/api/cts/clinical-dx/${id}/icd?code=${encodeURIComponent(i.icd_code)}`, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); } }

  if (!d || !f) return <Modal title="Diagnosa klinis" onClose={onClose}><p className="muted">Memuat…</p></Modal>;
  const total = d.icd.reduce((a, i) => a + 1 + i.turunan, 0);
  return (
    <Modal title={`${d.kode} — ${d.nama}`} onClose={onClose} footer={<>{canWrite && <button className="btn primary" onClick={saveInfo}>Simpan informasi</button>}<button className="btn" onClick={onClose}>Tutup</button></>}>
      <div className="row" style={{ gap: 6 }}><FlagChips flags={d.flags} />{!d.flags.length && <span className="muted small">Tidak termasuk kategori kronis/khusus (berdasarkan flag ICD-10 anggotanya).</span>}</div>
      <div className="form-grid">
        <div><label htmlFor="dn">Nama</label><input id="dn" value={f.nama} disabled={!canWrite} onChange={e => setF({ ...f, nama: e.target.value })} /></div>
        <div><label htmlFor="ds">Status</label><select id="ds" value={f.status} disabled={!canWrite} onChange={e => setF({ ...f, status: e.target.value })}><option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option></select></div>
        <div><label htmlFor="dy">Sinonim</label><input id="dy" value={f.sinonim} disabled={!canWrite} onChange={e => setF({ ...f, sinonim: e.target.value })} /></div>
        <div><label htmlFor="dd">Deskripsi</label><input id="dd" value={f.deskripsi} disabled={!canWrite} onChange={e => setF({ ...f, deskripsi: e.target.value })} /></div>
      </div>
      <h4>Kelompok ICD-10 ({d.icd.length} entri · mencakup {total} kode)</h4>
      <ul className="concept-list" style={{ maxHeight: 320 }}>
        {d.icd.map(i => (
          <li key={i.icd_code} className="row between" style={{ flexWrap: 'nowrap' }}>
            <button className="btn-ghost" style={{ textAlign: 'left', color: 'var(--ink)', flex: 1, minWidth: 0 }} onClick={() => setConcept(i.icd_code)}>
              <code>{i.icd_code}</code> {i.display} {i.is_primary && <Badge>Utama</Badge>} <FlagChips flags={i.flags} />
              {i.include_descendants && <span className="muted small"> + {i.turunan} turunan</span>}
            </button>
            {canWrite && <span className="row" style={{ flexWrap: 'nowrap', gap: 4 }}>
              {!i.is_primary && <button className="btn sm" onClick={() => update(i, { is_primary: true })}>Jadikan utama</button>}
              <label className="row small" style={{ margin: 0, fontWeight: 400, flexWrap: 'nowrap' }} title="Termasuk seluruh turunan"><input type="checkbox" checked={i.include_descendants} onChange={e => update(i, { include_descendants: e.target.checked })} /> turunan</label>
              <button className="btn sm danger" onClick={() => remove(i)} aria-label={`Keluarkan ${i.icd_code}`}><Trash2 size={14} /></button>
            </span>}
          </li>))}
        {!d.icd.length && <li className="muted small">Belum ada kode ICD-10.</li>}
      </ul>
      {canWrite && <div className="card" style={{ padding: 10, marginTop: 10 }}>
        <ConceptPicker systems={[{ code: 'ICD10' }]} value={add} onChange={setAdd} label="Tambah kode ICD-10 ke kelompok" />
        {add && <div className="row" style={{ marginTop: 8 }}>
          <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" checked={addDesc} onChange={e => setAddDesc(e.target.checked)} /> termasuk turunan</label>
          <button className="btn sm primary" onClick={addIcd}>Tambahkan {add.code}</button></div>}
      </div>}
      <p className="muted small">Dibuat {fmtTime(d.created_at)}{d.created_by_nama ? ` oleh ${d.created_by_nama}` : ''}{d.source_icd ? ` · diinisialisasi dari ICD-10 ${d.source_icd}` : ''}</p>
      {concept && <ConceptDetail system="ICD10" code={concept} onClose={() => { setConcept(null); load(); }} />}
    </Modal>
  );
}
