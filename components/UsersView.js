'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, UserStatus, useToast } from './ui';
import RecoveryCaseModal from './RecoveryCaseModal';
import ActivateDefaultModal from './ActivateDefaultModal';
import { useCan, ReadOnlyBadge } from './Shell';
import Link from 'next/link';

export default function UsersView() {
  const toast = useToast();
  const { write: canWrite } = useCan('master.iam.users');
  const { read: canAccess } = useCan('master.iam.access');
  const [groups, setGroups] = useState([]);
  const [units, setUnits] = useState([]);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('');
  const [editing, setEditing] = useState(null);
  const [acting, setActing] = useState(null);
  const [recovering, setRecovering] = useState(null);
  const [activating, setActivating] = useState(null);

  const load = useCallback(async () => {
    try { const r = await api(`/api/users?q=${encodeURIComponent(q)}&group_id=${groupId}`); setRows(r); return r; }
    catch (e) { toast('Gagal memuat', e.message, 'danger'); }
  }, [q, groupId, toast]);

  useEffect(() => { api('/api/groups/options').then(setGroups).catch(() => {}); api('/api/units').then(setUnits).catch(() => {}); }, []);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Master User</h2><div className="muted small">Akun pegawai per golongan. Akun PPDS dikelola di menu Akses PPDS.</div></div>
        <div className="row"><ReadOnlyBadge code="master.iam.users" />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah User</button>}</div>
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
          <thead><tr><th>Nama</th><th>Username</th><th>Golongan</th><th>Unit</th><th>Biometrik</th><th>Status</th><th>Login terakhir</th><th></th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="muted">Tidak ada data.</td></tr>}
            {rows?.map(u => (
              <tr key={u.id}>
                <td className="main-cell"><b>{u.nama}</b><div className="muted small">{u.nip}</div></td>
                <td data-label="Username">{u.username}</td>
                <td data-label="Golongan"><Badge>{u.group_nama}</Badge></td>
                <td data-label="Unit" className="small wrap"><span>{u.units.map(x => x.kode).join(', ') || '-'}</span></td>
                <td data-label="Biometrik">{u.fingerprints ? <Badge kind="ok">{u.fingerprints} perangkat</Badge> : <Badge kind="gray">Belum</Badge>}</td>
                <td data-label="Status"><span>{!u.activated && <Badge kind="warn">Belum aktivasi</Badge>}<UserStatus u={u} /></span></td>
                <td data-label="Login terakhir" className="small">{fmtTime(u.last_login)}</td>
                <td className="actions">
                  {canWrite && !u.activated && u.active && <><button className="btn sm primary" onClick={() => setActivating(u)}>Aktivasi</button>{' '}</>}
                  {canWrite && <><button className="btn sm" onClick={() => setEditing(u)}>Ubah</button>{' '}
                  <button className="btn sm" onClick={() => setActing(u)}>Aksi ▾</button></>}
                  {canAccess && <>{' '}<Link className="btn sm" href={`/master/access?user=${u.id}`}>Hak</Link></>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && <UserForm user={editing} groups={groups} units={units} onClose={() => setEditing(null)} onSaved={async (id, isNew) => { setEditing(null); const r = await load(); if (isNew) { toast('User dibuat'); const nu = r?.find(x => x.id === id); if (nu) setActivating(nu); } }} />}
      {acting && <UserActions user={acting} onClose={() => setActing(null)} onDone={() => { setActing(null); load(); }}
        onRecover={() => { setRecovering(acting); setActing(null); }} onActivate={() => { setActivating(acting); setActing(null); }} />}
      {activating && <ActivateDefaultModal user={activating} onClose={() => setActivating(null)} onDone={load} />}
      {recovering && <RecoveryCaseModal user={recovering} onClose={() => setRecovering(null)} onDone={load} />}
    </>
  );
}

function UserForm({ user, groups, units, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !user.id;
  const choices = groups.filter(g => g.kode !== 'PPDS' || user.user_type === 'PPDS');
  const [f, setF] = useState({
    username: user.username || '', nama: user.nama || '', nip: user.nip || '', email: user.email || '',
    phone: user.phone || '', group_id: user.group_id || choices.find(g => g.kode === 'DOKTER')?.id || choices[0]?.id || '',
    active: user.active ?? true, contact_verified: false,
  });
  const [unitIds, setUnitIds] = useState((user.units || []).map(x => x.id));
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save() {
    setBusy(true);
    const body = { nama: f.nama, nip: f.nip, email: f.email, phone: f.phone, group_id: Number(f.group_id), unit_ids: unitIds };
    try {
      if (isNew) { const r = await api('/api/users', 'POST', { ...body, username: f.username, contact_verified: f.contact_verified }); onSaved(r.id, true); }
      else { await api(`/api/users/${user.id}`, 'PUT', { ...body, active: f.active === true || f.active === 'true' }); toast('Tersimpan', '', 'ok', 2500); onSaved(user.id, false); }
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); setBusy(false); }
  }

  return (
    <Modal title={isNew ? 'Tambah User' : 'Ubah User'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="form-grid">
        <div><label htmlFor="f-u">Username</label><input id="f-u" value={f.username} onChange={set('username')} disabled={!isNew} autoComplete="off" /></div>
        <div><label htmlFor="f-n">Nama lengkap</label><input id="f-n" value={f.nama} onChange={set('nama')} /></div>
        <div><label htmlFor="f-nip">NIP</label><input id="f-nip" value={f.nip} onChange={set('nip')} /></div>
        <div><label htmlFor="f-g">Golongan</label>
          <select id="f-g" value={f.group_id} onChange={set('group_id')} disabled={user.user_type === 'PPDS'}>
            {choices.map(g => <option key={g.id} value={g.id}>{g.nama}</option>)}
          </select></div>
        <div><label htmlFor="f-e">Email</label><input id="f-e" type="email" value={f.email} onChange={set('email')} /></div>
        <div><label htmlFor="f-p">No. HP</label><input id="f-p" type="tel" value={f.phone} onChange={set('phone')} /></div>
        {!isNew && (
          <div><label htmlFor="f-a">Status</label>
            <select id="f-a" value={String(f.active)} onChange={set('active')}>
              <option value="true">Aktif</option><option value="false">Nonaktif</option>
            </select></div>
        )}
      </div>
      <label>Penempatan unit kerja <span className="muted small">(atribut ABAC; unit pertama = unit utama)</span></label>
      <div className="perm-grid">
        {units.filter(x => x.is_active).map(x => (
          <label key={x.id}><input type="checkbox" checked={unitIds.includes(x.id)} onChange={e => setUnitIds(ids => e.target.checked ? [...ids, x.id] : ids.filter(i => i !== x.id))} /> {x.nama}</label>
        ))}
      </div>
      {isNew ? (
        <label className="row" style={{ fontWeight: 400, marginTop: 14 }}>
          <input type="checkbox" checked={f.contact_verified} onChange={set('contact_verified')} />
          Nomor HP sudah dicocokkan dengan data kepegawaian (boleh dipakai untuk pemulihan)
        </label>
      ) : <p className="muted small">Email yang didaftarkan dipakai untuk verifikasi lupa password. Mengubah nomor HP menghapus status terverifikasinya.</p>}
      {isNew && <p className="muted small">Setelah disimpan, lanjutkan dengan Aktivasi: user login memakai password default lalu wajib menggantinya. Isi email agar user dapat memakai fitur lupa password.</p>}
    </Modal>
  );
}

function UserActions({ user, onClose, onDone, onRecover, onActivate }) {
  const toast = useToast();
  const [verify, setVerify] = useState(null);
  const [note, setNote] = useState('');

  async function run(path, body, msg, method = 'POST') {
    try { await api(`/api/users/${user.id}${path}`, method, body); toast(msg); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  if (verify) {
    return (
      <Modal title={`Tandai ${verify === 'email' ? 'email' : 'nomor HP'} terverifikasi`} onClose={onClose}
        footer={<><button className="btn" onClick={() => setVerify(null)}>Kembali</button>
          <button className="btn primary" disabled={note.trim().length < 15} onClick={() => run('/verify-contact', { channel: verify, note }, 'Kontak ditandai terverifikasi')}>Simpan</button></>}>
        <p><b>{verify === 'email' ? user.email : user.phone}</b></p>
        <label htmlFor="vn2">Dasar verifikasi (wajib)</label>
        <textarea id="vn2" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="Mis.: Sesuai data SIMPEG per tanggal ..., dikonfirmasi langsung oleh pegawai" />
      </Modal>
    );
  }
  return (
    <Modal title={user.nama} onClose={onClose}>
      <div className="row col">
        <button className="btn primary" onClick={onActivate}>{user.activated ? 'Reset ke password default' : 'Aktivasi (password default)'}</button>
        <button className="btn" onClick={onRecover}>{user.activated ? 'Pemulihan via tautan/kode (Helpdesk)' : 'Aktivasi via tautan/kode (Helpdesk)'}</button>
        {user.locked && <button className="btn" onClick={() => run('/unlock', undefined, 'Pembatasan login dibuka')}>Buka pembatasan login</button>}
        {user.email && !user.email_verified && <button className="btn" onClick={() => setVerify('email')}>Tandai email terverifikasi</button>}
        {user.phone && !user.phone_verified && <button className="btn" onClick={() => setVerify('phone')}>Tandai nomor HP terverifikasi</button>}
        {user.fingerprints > 0 && <button className="btn" onClick={() => confirm('Cabut semua perangkat biometrik user ini (mis. perangkat hilang)?') && run('/revoke-passkeys', undefined, 'Semua perangkat dicabut')}>Cabut semua perangkat biometrik</button>}
        <button className="btn danger" onClick={() => confirm(`Hapus user ${user.username}? Tindakan ini permanen. Pertimbangkan menonaktifkan saja.`) && run('', undefined, 'User dihapus', 'DELETE')}>Hapus user</button>
        <button className="btn" onClick={onClose}>Tutup</button>
      </div>
    </Modal>
  );
}
