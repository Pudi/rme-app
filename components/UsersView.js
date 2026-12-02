'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AtSign, Camera, ChevronLeft, ChevronRight, Clock3, Fingerprint, KeyRound, Lock, Mail, MoreHorizontal, Pencil, Phone, Search, ShieldCheck, Trash2, UserCheck, UserPlus, UserX, Users } from 'lucide-react';
import Avatar, { resizeImage } from './Avatar';
import UnitPicker from './UnitPicker';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from './ui';
import { nf } from './cts/hubkit';
import RecoveryCaseModal from './RecoveryCaseModal';
import ActivateDefaultModal from './ActivateDefaultModal';
import { useCan, ReadOnlyBadge } from './Shell';
import Link from 'next/link';

const STATUS_F = [['', 'Semua'], ['aktif', 'Aktif'], ['belum', 'Belum aktivasi'], ['kunci', 'Terkunci'], ['nonaktif', 'Nonaktif']];
const SORTS = [['nama', 'Nama A–Z'], ['login', 'Login terbaru'], ['baru', 'Terbaru dibuat']];
const statusOf = u => (!u.active ? 'nonaktif' : u.locked ? 'kunci' : !u.activated ? 'belum' : 'aktif');
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
function lastSeen(s) {
  if (!s) return ['Belum pernah login', 'never'];
  const d = (Date.now() - new Date(s)) / 864e5;
  const t = d < 1 / 24 ? `${Math.max(1, Math.round(d * 1440))} mnt lalu` : d < 1 ? `${Math.round(d * 24)} jam lalu` : d < 30 ? `${Math.round(d)} hari lalu` : fmtTime(s);
  return [t, d <= 7 ? 'recent' : d <= 30 ? 'mid' : 'old'];
}

export default function UsersView() {
  const toast = useToast();
  const { write: canWrite } = useCan('master.iam.users');
  const { read: canAccess } = useCan('master.iam.access');
  const [groups, setGroups] = useState([]);
  const [units, setUnits] = useState([]);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [groupId, setGroupId] = useState('');
  const [act, setAct] = useState('');
  const [sort, setSort] = useState('nama');
  const [page, setPage] = useState(1);
  const PER = 40;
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
  useEffect(() => { setPage(1); }, [q, groupId, act, sort]);
  const stats = useMemo(() => {
    const c = { all: 0, aktif: 0, belum: 0, kunci: 0, nonaktif: 0, bio: 0, week: 0 };
    for (const u of rows || []) { c.all++; c[statusOf(u)]++; if (u.fingerprints > 0) c.bio++; if (u.last_login && Date.now() - new Date(u.last_login) < 7 * 864e5) c.week++; }
    return c;
  }, [rows]);
  const filtered = useMemo(() => {
    const x = (rows || []).filter(u => !act || statusOf(u) === act);
    if (sort === 'login') x.sort((a, b) => (b.last_login ? new Date(b.last_login) : 0) - (a.last_login ? new Date(a.last_login) : 0));
    if (sort === 'baru') x.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    return x;
  }, [rows, act, sort]);
  const pages = Math.max(1, Math.ceil(filtered.length / PER));
  const shown = filtered.slice((page - 1) * PER, page * PER);
  const pct = n => (stats.all ? Math.round(n / stats.all * 100) : 0);

  return (
    <div className="um">
      <header className="um-head">
        <div><h2>Master User</h2><p className="muted small">Akun pegawai per golongan & unit. Akun PPDS dikelola di menu Akses PPDS.</p></div>
        <div className="row"><ReadOnlyBadge code="master.iam.users" />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><UserPlus size={16} /> Tambah User</button>}</div>
      </header>

      <section className="um-kpi" aria-label="Ringkasan akun">
        {[['', Users, 'Total akun', stats.all, `${nf(stats.week)} login 7 hari terakhir`, 'all'],
          ['aktif', UserCheck, 'Aktif', stats.aktif, `${pct(stats.aktif)}% sudah aktivasi`, 'ok'],
          ['belum', KeyRound, 'Belum aktivasi', stats.belum, 'perlu password awal', 'warn'],
          ['kunci', Lock, 'Terkunci', stats.kunci, 'pembatasan login aktif', 'bad'],
          ['nonaktif', UserX, 'Nonaktif', stats.nonaktif, `${nf(stats.bio)} akun berbiometrik`, 'gray']].map(([k, I, l, v, sub, tone], i) => (
          <button key={l} type="button" className={`um-k t-${tone}${act === k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setAct(act === k ? '' : k)} aria-pressed={act === k}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{rows ? nf(v) : '…'}</b><span>{l}</span><small>{sub}</small>
          </button>))}
      </section>

      <div className="um-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari nama, username, NIP, atau ID pegawai…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari user" /></div>
        <div className="um-filters">
          <div className="seg" role="tablist" aria-label="Status">{STATUS_F.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={act === k} className={act === k ? 'on' : ''} onClick={() => setAct(k)}>{l}<em> {nf(k ? stats[k] : stats.all)}</em></button>))}</div>
          <div className="um-sel">
            <select value={groupId} onChange={e => setGroupId(e.target.value)} aria-label="Filter golongan"><option value="">Semua golongan</option>{groups.map(g => <option key={g.id} value={g.id}>{g.nama}</option>)}</select>
            <select value={sort} onChange={e => setSort(e.target.value)} aria-label="Urutkan">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          </div>
        </div>
      </div>

      <section className="um-list card" aria-live="polite">
        <div className="um-row um-th" aria-hidden="true"><span>Pengguna</span><span>Golongan & unit</span><span>Status</span><span>Login terakhir</span><span /></div>
        {rows === null && <p className="muted um-empty">Memuat…</p>}
        {rows && !filtered.length && <div className="um-empty"><Users size={30} aria-hidden="true" /><b>Tidak ada user</b><span className="muted small">Ubah kata kunci atau filter.</span></div>}
        {shown.map((u, i) => {
          const st = statusOf(u); const [seen, seenK] = lastSeen(u.last_login);
          return (
            <article key={u.id} className={`um-row s-${st}`} style={{ '--i': Math.min(i, 12) }}>
              <div className="um-who">
                <span className="um-av"><Avatar user={u} size={42} /><i className={`um-dot d-${st}`} aria-hidden="true" /></span>
                <div className="um-id">
                  <b title={u.nama}>{u.nama}</b>
                  <span className="muted small"><AtSign size={11} aria-hidden="true" />{u.username}{u.nip && <> · <span className="mono">{u.nip}</span></>}</span>
                  <span className="um-contact">
                    {u.email && <span className={u.email_verified ? 'v' : ''} title={u.email_verified ? 'Email terverifikasi' : 'Email belum terverifikasi'}><Mail size={11} aria-hidden="true" />{u.email_verified ? '✓' : ''}</span>}
                    {u.phone && <span className={u.phone_verified ? 'v' : ''} title={u.phone_verified ? 'No. HP terverifikasi' : 'No. HP belum terverifikasi'}><Phone size={11} aria-hidden="true" />{u.phone_verified ? '✓' : ''}</span>}
                    {u.fingerprints > 0 && <span className="v" title={`${u.fingerprints} perangkat biometrik`}><Fingerprint size={11} aria-hidden="true" />{u.fingerprints}</span>}
                  </span>
                </div>
              </div>
              <div className="um-org">
                <span className="um-grp" style={{ '--h': hue(u.group_kode || u.group_nama) }}>{u.group_nama}</span>
                <span className="um-units">{u.units.length ? <>{u.units.slice(0, 2).map(x => <span key={x.id ?? x.nama} title={x.nama}>{x.nama}</span>)}{u.units.length > 2 && <span className="more" title={u.units.slice(2).map(x => x.nama).join(', ')}>+{u.units.length - 2}</span>}</> : <span className="muted small">Belum ada unit</span>}</span>
              </div>
              <div className="um-st">
                <span className={`um-pill p-${st}`}>{{ aktif: 'Aktif', belum: 'Belum aktivasi', kunci: 'Terkunci', nonaktif: 'Nonaktif' }[st]}</span>
                {u.must_change && u.activated && <span className="um-pill p-info">Wajib ganti password</span>}
              </div>
              <div className={`um-seen k-${seenK}`}><Clock3 size={13} aria-hidden="true" /> {seen}</div>
              <div className="um-act">
                {canWrite && !u.activated && u.active && <button className="btn sm primary" onClick={() => setActivating(u)}><KeyRound size={14} /> Aktivasi</button>}
                {canWrite && <button className="icon-btn" onClick={() => setEditing(u)} aria-label={`Ubah ${u.nama}`} title="Ubah data"><Pencil size={16} /></button>}
                {canAccess && <Link className="icon-btn" href={`/master/access?user=${u.id}`} aria-label={`Hak akses ${u.nama}`} title="Hak akses"><ShieldCheck size={16} /></Link>}
                {canWrite && <button className="icon-btn" onClick={() => setActing(u)} aria-label={`Aksi lain ${u.nama}`} title="Aksi lain"><MoreHorizontal size={16} /></button>}
              </div>
            </article>);
        })}
      </section>
      {rows && filtered.length > PER && <nav className="kp-pager" aria-label="Halaman">
        <span className="muted small">{nf((page - 1) * PER + 1)}–{nf(Math.min(page * PER, filtered.length))} dari {nf(filtered.length)} user</span>
        <div className="row" style={{ gap: 6 }}>
          <button className="icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
          <b className="small">{page} / {pages}</b>
          <button className="icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Berikutnya"><ChevronRight size={16} /></button></div></nav>}
      {editing && <UserForm user={editing} groups={groups} units={units} onClose={() => setEditing(null)} onSaved={async (id, isNew) => { setEditing(null); const r = await load(); if (isNew) { toast('User dibuat'); const nu = r?.find(x => x.id === id); if (nu) setActivating(nu); } }} />}
      {acting && <UserActions user={acting} onClose={() => setActing(null)} onDone={() => { setActing(null); load(); }}
        onRecover={() => { setRecovering(acting); setActing(null); }} onActivate={() => { setActivating(acting); setActing(null); }} />}
      {activating && <ActivateDefaultModal user={activating} onClose={() => setActivating(null)} onDone={load} />}
      {recovering && <RecoveryCaseModal user={recovering} onClose={() => setRecovering(null)} onDone={load} />}
    </div>
  );
}

function UserForm({ user, groups, units, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !user.id;
  const choices = groups.filter(g => g.kode !== 'PPDS' || user.user_type === 'PPDS');
  const [f, setF] = useState({
    username: user.username || '', nama: user.nama || '', nip: user.nip || '', email: user.email || '',
    phone: user.phone || '', group_id: user.group_id || choices.find(g => g.kode === 'DOKTER')?.id || choices[0]?.id || '',
    active: user.active ?? true, contact_verified: false, gender: user.gender_from_nip ? '' : (user.gender || ''),
  });
  const [photo, setPhoto] = useState(null);          // dataURL baru (belum diunggah)
  const [dropPhoto, setDropPhoto] = useState(false);
  const nipGender = /^\d{18}$/.test(f.nip) ? ({ 1: 'L', 2: 'P' })[f.nip[14]] : null;
  const shownGender = f.gender || nipGender || null;
  async function pick(e) {
    const file = e.target.files?.[0]; e.target.value = '';
    if (!file) return;
    try { setPhoto(await resizeImage(file)); setDropPhoto(false); } catch (er) { toast('Foto ditolak', er.message, 'danger'); }
  }
  const [unitOpts, setUnitOpts] = useState(null);
  const [sel, setSel] = useState([]);
  useEffect(() => { api(`/api/users/unit-options${user.id ? `?user_id=${user.id}` : ''}`).then(r => { setUnitOpts(r.options); setSel(r.selected); }).catch(() => setUnitOpts([])); }, [user.id]);
  const [busy, setBusy] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });

  async function save() {
    setBusy(true);
    const body = { nama: f.nama, nip: f.nip, email: f.email, phone: f.phone, group_id: Number(f.group_id), unit_ids: sel.filter(k => k.startsWith('u:')).map(k => Number(k.slice(2))), wl_units: sel.filter(k => k.startsWith('wl:')).map(k => k.slice(3)), gender: f.gender || null };
    const savePhoto = async id => {
      if (photo) await api(`/api/users/${id}/photo`, 'PUT', { data: photo }).catch(e => toast('Foto gagal diunggah', e.message, 'warn'));
      else if (dropPhoto) await api(`/api/users/${id}/photo`, 'DELETE').catch(() => {});
    };
    try {
      if (isNew) { const r = await api('/api/users', 'POST', { ...body, username: f.username, contact_verified: f.contact_verified }); await savePhoto(r.id); onSaved(r.id, true); }
      else { await api(`/api/users/${user.id}`, 'PUT', { ...body, active: f.active === true || f.active === 'true' }); await savePhoto(user.id); toast('Tersimpan', '', 'ok', 2500); onSaved(user.id, false); }
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); setBusy(false); }
  }

  return (
    <Modal wide title={isNew ? 'Tambah User' : 'Ubah User'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={busy}>Simpan</button></>}>
      <div className="u-photo">
        <Avatar user={{ ...user, nama: f.nama, gender: shownGender, photo_v: dropPhoto ? null : user.photo_v }} src={photo || undefined} size={84} />
        <div>
          <b>Foto profil</b><div className="muted small">Otomatis dipotong persegi & dikecilkan. Tanpa foto, ikon mengikuti jenis kelamin.</div>
          <div className="row" style={{ marginTop: 8 }}>
            <label className="btn sm u-upload"><Camera size={14} /> {photo || (user.photo_v && !dropPhoto) ? 'Ganti foto' : 'Unggah foto'}<input type="file" accept="image/*" onChange={pick} hidden /></label>
            {(photo || (user.photo_v && !dropPhoto)) && <button type="button" className="btn sm" onClick={() => { setPhoto(null); setDropPhoto(!!user.photo_v); }}><Trash2 size={14} /> Hapus</button>}
          </div>
        </div>
      </div>
      <div className="form-grid">
        <div><label htmlFor="f-u">Username</label><input id="f-u" value={f.username} onChange={set('username')} disabled={!isNew} autoComplete="off" /></div>
        <div><label htmlFor="f-n">Nama lengkap</label><input id="f-n" value={f.nama} onChange={set('nama')} /></div>
        <div><label htmlFor="f-nip">NIP</label><input id="f-nip" value={f.nip} onChange={set('nip')} /></div>
        <div><label htmlFor="f-gd">Jenis kelamin</label>
          <select id="f-gd" value={f.gender} onChange={set('gender')}>
            <option value="">{nipGender ? `Otomatis dari NIP (${nipGender === 'L' ? 'Laki-laki' : 'Perempuan'})` : 'Belum diisi'}</option>
            <option value="L">Laki-laki</option><option value="P">Perempuan</option>
          </select></div>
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
      <label>Penempatan unit</label>
      {unitOpts === null ? <p className="muted small">Memuat unit…</p> : <UnitPicker options={unitOpts} selected={sel} onChange={setSel} />}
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
    <Modal title={<span className="u-cell"><Avatar user={user} size={36} /><span>{user.nama}</span></span>} onClose={onClose}>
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
