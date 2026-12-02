'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { FileSpreadsheet, Plus, Search } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';
import RegisterImportDialog from './bed/RegisterImportDialog';

const CODE = 'master.services.units';
const JENIS = { PELAYANAN: 'Pelayanan', PENUNJANG: 'Penunjang', ADMINISTRASI: 'Administrasi' };

// Master Healthcare Services › Unit / Instalasi (dipakai untuk penempatan user & rotasi PPDS → atribut ABAC)
export default function UnitsView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [imp, setImp] = useState(false);
  const [q, setQ] = useState(''), [grp, setGrp] = useState('');
  const { write: canImport } = useCan('master.mdi.location');
  const load = useCallback(() => api('/api/units').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const groups = useMemo(() => [...new Set((rows || []).map(u => u.instalasi || 'Lainnya'))].sort(), [rows]);
  const list = useMemo(() => (rows || []).filter(u => (!grp || (u.instalasi || 'Lainnya') === grp)
    && (!q || `${u.kode} ${u.nama} ${u.instalasi}`.toLowerCase().includes(q.toLowerCase()))), [rows, q, grp]);
  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Unit / Instalasi</h2><div className="muted small">Unit kerja untuk penempatan user dan rotasi PPDS. Kode unit dipakai sebagai atribut ABAC <code>user.units</code>.</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />
          {canWrite && canImport && <button className="btn" onClick={() => setImp(true)}><FileSpreadsheet size={16} /> Impor dari register ruangan</button>}
          {canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah unit</button>}</div>
      </div>
      <div className="un-filter">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kode atau nama unit…" aria-label="Cari unit" /></div>
        <select value={grp} onChange={e => setGrp(e.target.value)} aria-label="Kelompok"><option value="">Semua kelompok ({rows?.length ?? 0})</option>{groups.map(g => <option key={g} value={g}>{g}</option>)}</select>
      </div>
      <div className="card tbl-wrap cards tbl-elegant">
        <table>
          <thead><tr><th>Unit</th><th>Kode</th><th>Kelompok</th><th>Jenis</th><th>Ruang</th><th>User</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows && !list.length && <tr><td colSpan={8} className="muted">Tidak ada unit yang cocok.</td></tr>}
            {list.map(u => (
              <tr key={u.id}>
                <td className="main-cell"><b>{u.nama}</b></td>
                <td data-label="Kode"><code>{u.kode}</code></td>
                <td data-label="Kelompok" className="small wrap">{u.instalasi || <span className="muted">—</span>}</td>
                <td data-label="Jenis">{JENIS[u.jenis] || u.jenis}</td>
                <td data-label="Ruang">{u.jumlah_ruang || <span className="muted">0</span>}</td>
                <td data-label="User">{u.jumlah_user}</td>
                <td data-label="Status">{u.is_active ? <Badge kind="ok">Aktif</Badge> : <Badge kind="gray">Nonaktif</Badge>}</td>
                <td className="actions">{canWrite && <button className="btn sm" onClick={() => setEditing(u)}>Ubah</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {imp && <RegisterImportDialog onClose={() => setImp(false)} onDone={load} />}
      {editing && <UnitForm unit={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function UnitForm({ unit, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ kode: unit.kode || '', nama: unit.nama || '', jenis: unit.jenis || 'PELAYANAN', instalasi: unit.instalasi || '', is_active: unit.is_active ?? true });
  async function save() {
    try { unit.id ? await api(`/api/units/${unit.id}`, 'PUT', f) : await api('/api/units', 'POST', f); toast('Unit disimpan'); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={unit.id ? 'Ubah unit' : 'Tambah unit'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid">
        <div><label htmlFor="uk">Kode</label><input id="uk" value={f.kode} disabled={!!unit.id} onChange={e => setF({ ...f, kode: e.target.value.toUpperCase() })} /></div>
        <div><label htmlFor="un">Nama</label><input id="un" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} /></div>
        <div><label htmlFor="ui">Kelompok / Instalasi</label><input id="ui" value={f.instalasi} placeholder="mis. Instalasi Rawat Inap" onChange={e => setF({ ...f, instalasi: e.target.value })} /></div>
        <div><label htmlFor="uj">Jenis</label><select id="uj" value={f.jenis} onChange={e => setF({ ...f, jenis: e.target.value })}>{Object.entries(JENIS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {unit.id && <div><label htmlFor="ua">Status</label><select id="ua" value={String(f.is_active)} onChange={e => setF({ ...f, is_active: e.target.value === 'true' })}><option value="true">Aktif</option><option value="false">Nonaktif</option></select></div>}
      </div>
    </Modal>
  );
}
