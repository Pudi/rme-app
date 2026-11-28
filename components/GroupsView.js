'use client';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { MODULES, moduleName } from '@/lib/modules';
import { Badge, Modal, useToast } from './ui';

export default function GroupsView() {
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => api('/api/groups').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  async function remove(g) {
    if (!confirm(`Hapus golongan ${g.nama}?`)) return;
    try { await api(`/api/groups/${g.id}`, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  return (
    <>
      <div className="top">
        <div>
          <h2 style={{ margin: 0 }}>Golongan User</h2>
          <div className="muted small">Kelompokkan user berdasarkan profesi dan atur hak akses modul tiap golongan.</div>
        </div>
        <button className="btn primary" onClick={() => setEditing({})}>+ Tambah Golongan</button>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Golongan</th><th>Hak akses</th><th>User</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={4} className="muted">Memuat…</td></tr>}
            {rows?.map(g => (
              <tr key={g.id}>
                <td className="main-cell"><b>{g.nama}</b> <span className="muted small">({g.kode})</span><div className="muted small">{g.deskripsi}</div></td>
                <td data-label="Hak akses" className="wrap"><span>{g.permissions.map(p => <Badge key={p}>{moduleName(p)}</Badge>)}</span></td>
                <td data-label="Jumlah user">{g.jumlah_user}</td>
                <td className="actions">
                  <button className="btn sm" onClick={() => setEditing(g)}>Ubah</button>{' '}
                  {!g.is_system && <button className="btn sm danger" onClick={() => remove(g)}>Hapus</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <GroupForm group={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function GroupForm({ group, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !group.id;
  const [f, setF] = useState({ kode: group.kode || '', nama: group.nama || '', deskripsi: group.deskripsi || '' });
  const [perms, setPerms] = useState(new Set(group.permissions || []));
  const toggle = k => { const s = new Set(perms); s.has(k) ? s.delete(k) : s.add(k); setPerms(s); };

  async function save() {
    const body = { ...f, permissions: [...perms] };
    try {
      if (isNew) await api('/api/groups', 'POST', body);
      else await api(`/api/groups/${group.id}`, 'PUT', body);
      onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }

  return (
    <Modal title={isNew ? 'Tambah Golongan' : 'Ubah Golongan'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <label htmlFor="g-k">Kode</label>
      <input id="g-k" value={f.kode} onChange={e => setF({ ...f, kode: e.target.value })} disabled={!isNew} placeholder="mis. FISIOTERAPI" />
      <label htmlFor="g-n">Nama golongan</label>
      <input id="g-n" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} />
      <label htmlFor="g-d">Deskripsi</label>
      <input id="g-d" value={f.deskripsi} onChange={e => setF({ ...f, deskripsi: e.target.value })} />
      <label>Hak akses modul</label>
      <div className="perm-grid">
        {MODULES.map(([k, n]) => (
          <label key={k}>
            <input type="checkbox" checked={group.is_system || perms.has(k)} disabled={group.is_system} onChange={() => toggle(k)} /> {n}
          </label>
        ))}
      </div>
      {group.is_system && <p className="muted small">Golongan sistem selalu memiliki seluruh hak akses.</p>}
    </Modal>
  );
}
