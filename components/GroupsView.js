'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Plus, ShieldCheck } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';

const CODE = 'master.iam.roles';

export default function GroupsView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const { read: canAccess } = useCan('master.iam.access');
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
        <div><h2 style={{ margin: 0 }}>Golongan / Role</h2>
          <div className="muted small">Kelompok user berdasarkan profesi/fungsi. Hak menu (Read/Write) setiap golongan diatur di Hak Akses Menu.</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah golongan</button>}</div>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Golongan</th><th>Kode</th><th>Peran SIMRS</th><th>User</th><th>Hak menu</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={6} className="muted">Memuat…</td></tr>}
            {rows?.map(g => (
              <tr key={g.id}>
                <td className="main-cell"><b>{g.nama}</b>{g.is_system && <> <Badge>Sistem</Badge></>}<div className="muted small">{g.deskripsi}</div></td>
                <td data-label="Kode"><code>{g.kode}</code></td>
                <td data-label="Peran SIMRS" className="small wrap"><span className="g-simrs">{(g.simrs_roles || []).length ? g.simrs_roles.map(r => <span key={r} className="g-role">{r}</span>) : <span className="muted">–</span>}</span></td>
                <td data-label="User"><b>{g.jumlah_user}</b>{g.belum_aktif > 0 && <div className="muted small">{g.belum_aktif} belum aktivasi</div>}</td>
                <td data-label="Hak menu" className="small">{g.is_system ? 'Akses penuh' : g.menu_baca ? `${g.menu_baca} baca · ${g.menu_tulis} tulis` : <span className="t-warn">Belum ada hak — atur di Hak Akses Menu</span>}</td>
                <td className="actions"><span className="row" style={{ justifyContent: 'flex-end' }}>
                  {canAccess && !g.is_system && <Link className="btn sm" href={`/master/access?group=${g.id}`}><ShieldCheck size={14} /> Atur hak akses</Link>}
                  {canWrite && <button className="btn sm" onClick={() => setEditing(g)}>Ubah</button>}
                  {canWrite && !g.is_system && <button className="btn sm danger" onClick={() => remove(g)}>Hapus</button>}
                </span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <GroupForm group={editing} groups={rows || []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function GroupForm({ group, groups, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !group.id;
  const [f, setF] = useState({ kode: group.kode || '', nama: group.nama || '', deskripsi: group.deskripsi || '', copy_from: '' });
  async function save() {
    try { isNew ? await api('/api/groups', 'POST', f) : await api(`/api/groups/${group.id}`, 'PUT', f); toast('Golongan disimpan'); onSaved(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }
  return (
    <Modal title={isNew ? 'Tambah golongan' : 'Ubah golongan'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <label htmlFor="g-k">Kode</label><input id="g-k" value={f.kode} disabled={!isNew} onChange={e => setF({ ...f, kode: e.target.value })} placeholder="mis. FISIOTERAPI" />
      <label htmlFor="g-n">Nama golongan</label><input id="g-n" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} />
      <label htmlFor="g-d">Deskripsi</label><input id="g-d" value={f.deskripsi} onChange={e => setF({ ...f, deskripsi: e.target.value })} />
      {isNew && <>
        <label htmlFor="g-c">Salin hak akses dari (opsional)</label>
        <select id="g-c" value={f.copy_from} onChange={e => setF({ ...f, copy_from: e.target.value })}>
          <option value="">— mulai tanpa hak —</option>{groups.filter(g => !g.is_system).map(g => <option key={g.id} value={g.id}>{g.nama}</option>)}
        </select>
      </>}
    </Modal>
  );
}
