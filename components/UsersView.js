'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, UserStatus, useToast } from './ui';

export default function UsersView() {
  const toast = useToast();
  const [groups, setGroups] = useState([]);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('');
  const [editing, setEditing] = useState(null);   // null | {} (baru) | user
  const [acting, setActing] = useState(null);     // user untuk menu aksi

  const load = useCallback(async () => {
    try { setRows(await api(`/api/users?q=${encodeURIComponent(q)}&group_id=${groupId}`)); }
    catch (e) { toast('Gagal memuat', e.message, 'danger'); }
  }, [q, groupId, toast]);

  useEffect(() => { api('/api/groups').then(setGroups).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  return (
    <>
      <div className="top">
        <h2 style={{ margin: 0 }}>Master User</h2>
        <button className="btn primary" onClick={() => setEditing({})}>+ Tambah User</button>
      </div>
      <div className="toolbar">
        <input placeholder="Cari nama / username / NIP" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari user" />
        <select value={groupId} onChange={e => setGroupId(e.target.value)} aria-label="Filter golongan">
          <option value="">Semua golongan</option>
          {groups.map(g => <option key={g.id} value={g.id}>{g.nama}</option>)}
        </select>
      </div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Nama</th><th>Username</th><th>Golongan</th><th>Biometrik</th><th>Status</th><th>Login terakhir</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="muted">Tidak ada data.</td></tr>}
            {rows?.map(u => (
              <tr key={u.id}>
                <td className="main-cell"><b>{u.nama}</b><div className="muted small">{u.nip}</div></td>
                <td data-label="Username">{u.username}</td>
                <td data-label="Golongan"><Badge>{u.group_nama}</Badge></td>
                <td data-label="Biometrik">
                  <span>{u.fingerprints > 0 && <Badge kind="ok">Sidik jari</Badge>}
                  {u.has_face && <Badge kind="ok">Wajah</Badge>}
                  {!u.fingerprints && !u.has_face && <Badge kind="gray">Belum</Badge>}</span>
                </td>
                <td data-label="Status"><UserStatus u={u} /></td>
                <td data-label="Login terakhir" className="small">{fmtTime(u.last_login)}</td>
                <td className="actions">
                  <button className="btn sm" onClick={() => setEditing(u)}>Ubah</button>{' '}
                  <button className="btn sm" onClick={() => setActing(u)}>Aksi ▾</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UserForm user={editing} groups={groups} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
      {acting && <UserActions user={acting} onClose={() => setActing(null)} onDone={() => { setActing(null); load(); }} />}
    </>
  );
}

function UserForm({ user, groups, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !user.id;
  const [f, setF] = useState({
    username: user.username || '', nama: user.nama || '', nip: user.nip || '', email: user.email || '',
    phone: user.phone || '', group_id: user.group_id || groups[1]?.id || groups[0]?.id || '',
    active: user.active ?? true, password: '',
  });
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });

  async function save() {
    setBusy(true);
    const body = { nama: f.nama, nip: f.nip, email: f.email, phone: f.phone, group_id: Number(f.group_id) };
    try {
      if (isNew) await api('/api/users', 'POST', { ...body, username: f.username, password: f.password });
      else await api(`/api/users/${user.id}`, 'PUT', { ...body, active: f.active === true || f.active === 'true' });
      toast('Tersimpan', '', 'ok', 2500);
      onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); setBusy(false); }
  }

  return (
    <Modal title={isNew ? 'Tambah User' : 'Ubah User'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="form-grid">
        <div><label htmlFor="f-u">Username</label><input id="f-u" value={f.username} onChange={set('username')} disabled={!isNew} autoComplete="off" /></div>
        <div><label htmlFor="f-n">Nama lengkap</label><input id="f-n" value={f.nama} onChange={set('nama')} /></div>
        <div><label htmlFor="f-nip">NIP / No. STR</label><input id="f-nip" value={f.nip} onChange={set('nip')} /></div>
        <div><label htmlFor="f-g">Golongan</label>
          <select id="f-g" value={f.group_id} onChange={set('group_id')}>
            {groups.map(g => <option key={g.id} value={g.id}>{g.nama}</option>)}
          </select></div>
        <div><label htmlFor="f-e">Email</label><input id="f-e" type="email" value={f.email} onChange={set('email')} /></div>
        <div><label htmlFor="f-p">No. HP</label><input id="f-p" value={f.phone} onChange={set('phone')} /></div>
        {isNew ? (
          <div><label htmlFor="f-pw">Password awal (min. 8)</label><input id="f-pw" type="password" value={f.password} onChange={set('password')} autoComplete="new-password" /></div>
        ) : (
          <div><label htmlFor="f-a">Status</label>
            <select id="f-a" value={String(f.active)} onChange={set('active')}>
              <option value="true">Aktif</option><option value="false">Nonaktif</option>
            </select></div>
        )}
      </div>
    </Modal>
  );
}

function UserActions({ user, onClose, onDone }) {
  const toast = useToast();
  const [pw, setPw] = useState(null); // null = belum mode reset password

  async function run(path, body, msg) {
    try { await api(`/api/users/${user.id}${path}`, path ? 'POST' : 'DELETE', body); toast(msg); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  if (pw !== null) {
    return (
      <Modal title={`Reset password: ${user.username}`} onClose={onClose}
        footer={<><button className="btn" onClick={() => setPw(null)}>Kembali</button>
          <button className="btn primary" onClick={() => run('/reset-password', { password: pw }, 'Password direset')}>Simpan</button></>}>
        <label htmlFor="rp">Password baru (min. 8 karakter)</label>
        <input id="rp" type="password" value={pw} onChange={e => setPw(e.target.value)} autoComplete="new-password" autoFocus />
        <p className="muted small">User wajib mengganti password ini saat login berikutnya.</p>
      </Modal>
    );
  }
  return (
    <Modal title={user.nama} onClose={onClose}>
      <div className="row col">
        <button className="btn" onClick={() => setPw('')}>Reset password</button>
        {user.locked && <button className="btn" onClick={() => run('/unlock', undefined, 'Akun dibuka')}>Buka kunci akun</button>}
        <button className="btn" onClick={() => confirm('Hapus semua data biometrik (sidik jari & wajah) user ini?') && run('/reset-biometric', undefined, 'Biometrik direset')}>
          Reset data biometrik
        </button>
        <button className="btn danger" onClick={() => confirm(`Hapus user ${user.username}? Tindakan ini permanen.`) && run('', undefined, 'User dihapus')}>
          Hapus user
        </button>
        <button className="btn" onClick={onClose}>Tutup</button>
      </div>
    </Modal>
  );
}
