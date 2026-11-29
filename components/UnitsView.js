'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';

const CODE = 'master.services.units';
const JENIS = { PELAYANAN: 'Pelayanan', PENUNJANG: 'Penunjang', ADMINISTRASI: 'Administrasi' };

// Master Healthcare Services › Unit / Instalasi (dipakai untuk penempatan user & rotasi PPDS → atribut ABAC)
export default function UnitsView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const load = useCallback(() => api('/api/units').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Unit / Instalasi</h2><div className="muted small">Unit kerja untuk penempatan user dan rotasi PPDS. Kode unit dipakai sebagai atribut ABAC <code>user.units</code>.</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah unit</button>}</div>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Unit</th><th>Kode</th><th>Jenis</th><th>User</th><th>Status</th><th></th></tr></thead>
          <tbody>
            {rows?.map(u => (
              <tr key={u.id}>
                <td className="main-cell"><b>{u.nama}</b></td>
                <td data-label="Kode"><code>{u.kode}</code></td>
                <td data-label="Jenis">{JENIS[u.jenis] || u.jenis}</td>
                <td data-label="User">{u.jumlah_user}</td>
                <td data-label="Status">{u.is_active ? <Badge kind="ok">Aktif</Badge> : <Badge kind="gray">Nonaktif</Badge>}</td>
                <td className="actions">{canWrite && <button className="btn sm" onClick={() => setEditing(u)}>Ubah</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UnitForm unit={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function UnitForm({ unit, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ kode: unit.kode || '', nama: unit.nama || '', jenis: unit.jenis || 'PELAYANAN', is_active: unit.is_active ?? true });
  async function save() {
    try { unit.id ? await api(`/api/units/${unit.id}`, 'PUT', f) : await api('/api/units', 'POST', f); toast('Unit disimpan'); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={unit.id ? 'Ubah unit' : 'Tambah unit'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="form-grid">
        <div><label htmlFor="uk">Kode</label><input id="uk" value={f.kode} disabled={!!unit.id} onChange={e => setF({ ...f, kode: e.target.value.toUpperCase() })} /></div>
        <div><label htmlFor="un">Nama</label><input id="un" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} /></div>
        <div><label htmlFor="uj">Jenis</label><select id="uj" value={f.jenis} onChange={e => setF({ ...f, jenis: e.target.value })}>{Object.entries(JENIS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        {unit.id && <div><label htmlFor="ua">Status</label><select id="ua" value={String(f.is_active)} onChange={e => setF({ ...f, is_active: e.target.value === 'true' })}><option value="true">Aktif</option><option value="false">Nonaktif</option></select></div>}
      </div>
    </Modal>
  );
}
