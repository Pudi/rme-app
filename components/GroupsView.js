'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Layers, Lock, Pencil, Plus, Search, ShieldAlert, ShieldCheck, Trash2, UserX, Users, X } from 'lucide-react';
import { nf } from './cts/hubkit';
import { api } from '@/lib/client';
import { Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';

const CODE = 'master.iam.roles';
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const mono = g => { const w = String(g.kode || g.nama || '?').replace(/_/g, ' ').split(' ').filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : (w[0] || '?').slice(0, 2)); };
const FLT = [['', 'Semua'], ['used', 'Ada user'], ['norights', 'Belum ada hak'], ['empty', 'Tanpa user']];
const SORTS = [['nama', 'Nama A–Z'], ['user', 'User terbanyak'], ['hak', 'Hak menu terbanyak']];
const match = (g, f) => (f === 'used' ? g.jumlah_user > 0 : f === 'norights' ? !g.is_system && !g.menu_baca : f === 'empty' ? !g.jumlah_user : true);

export default function GroupsView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const { read: canAccess } = useCan('master.iam.access');
  const { read: canUsers } = useCan('master.iam.users');
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('');
  const [sort, setSort] = useState('nama');
  const load = useCallback(() => api('/api/groups').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  async function remove(g) {
    if (!confirm(`Hapus golongan ${g.nama}?`)) return;
    try { await api(`/api/groups/${g.id}`, 'DELETE'); toast('Golongan dihapus'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const stats = useMemo(() => {
    const c = { n: 0, users: 0, pending: 0, norights: 0, empty: 0, used: 0, week: 0 };
    (rows || []).forEach(g => { c.n++; c.users += g.jumlah_user; c.pending += g.belum_aktif; c.week += g.aktif_7h || 0; if (match(g, 'norights')) c.norights++; if (!g.jumlah_user) c.empty++; else c.used++; });
    return c;
  }, [rows]);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    const x = (rows || []).filter(g => match(g, flt) && (!t || `${g.nama} ${g.kode} ${g.deskripsi || ''} ${(g.simrs_roles || []).join(' ')}`.toLowerCase().includes(t)));
    if (sort === 'user') x.sort((a, b) => b.jumlah_user - a.jumlah_user);
    if (sort === 'hak') x.sort((a, b) => (b.is_system - a.is_system) || (b.menu_baca - a.menu_baca));
    if (sort === 'nama') x.sort((a, b) => (b.is_system - a.is_system) || a.nama.localeCompare(b.nama, 'id'));
    return x;
  }, [rows, q, flt, sort]);
  const maxUser = Math.max(1, ...(rows || []).map(g => g.jumlah_user));

  return (
    <div className="mm">
      <header className="um-head">
        <div><h2>Golongan / Role</h2><p className="muted small">Kelompok user berdasarkan profesi/fungsi. Hak menu (Baca/Tulis) tiap golongan diatur di Hak Akses Menu.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah golongan</button>}</div>
      </header>

      <section className="um-kpi mm-kpi" aria-label="Ringkasan golongan">
        {[['', Layers, 'Golongan', stats.n, `${nf(stats.used)} dipakai user`, 'all'],
          ['used', Users, 'Total user', stats.users, `${nf(stats.week)} login 7 hari terakhir`, 'ok'],
          ['norights', ShieldAlert, 'Belum ada hak', stats.norights, 'perlu diatur hak menunya', 'warn'],
          ['empty', UserX, 'Tanpa user', stats.empty, `${nf(stats.pending)} user belum aktivasi`, 'gray']].map(([k, I, l, v, sub, tone], i) => (
          <button key={l} type="button" className={`um-k t-${tone}${flt === k && k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setFlt(flt === k ? '' : k)} aria-pressed={flt === k}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{rows ? nf(v) : '…'}</b><span>{l}</span><small>{sub}</small>
          </button>))}
      </section>

      <div className="um-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari nama, kode, atau peran SIMRS…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari golongan" />
          {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Hapus pencarian"><X size={16} /></button>}</div>
        <div className="um-filters">
          <div className="seg" role="tablist" aria-label="Filter">{FLT.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={flt === k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{l}<em> {nf(k ? stats[k] : stats.n)}</em></button>))}</div>
          <div className="um-sel"><select value={sort} onChange={e => setSort(e.target.value)} aria-label="Urutkan">{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        </div>
      </div>

      {rows === null && <div className="card um-empty">Memuat…</div>}
      {rows && !list.length && <div className="card um-empty"><Layers size={28} aria-hidden="true" /><b>Tidak ada golongan</b><span className="muted small">Ubah kata kunci atau filter.</span></div>}
      <section className="gr-grid" aria-live="polite">
        {list.map((g, i) => {
          const tot = g.total_menu || 0;
          const rp = g.is_system ? 100 : tot ? Math.round(g.menu_baca / tot * 100) : 0;
          const wp = g.is_system ? 100 : tot ? Math.round(g.menu_tulis / tot * 100) : 0;
          const roles = g.simrs_roles || [];
          return (
            <article key={g.id} className={`card gr-card${g.is_system ? ' sys' : ''}`} style={{ '--h': hue(g.kode || g.nama), '--i': Math.min(i, 12) }}>
              <header className="gr-h">
                <span className="gr-mono" aria-hidden="true">{mono(g)}</span>
                <div className="gr-t"><b title={g.nama}>{g.nama}</b><span><code>{g.kode}</code>{g.is_system && <span className="um-pill p-info"><Lock size={11} /> Sistem</span>}</span></div>
                {canWrite && <div className="gr-ic">
                  <button className="icon-btn" onClick={() => setEditing(g)} title="Ubah" aria-label={`Ubah ${g.nama}`}><Pencil size={15} /></button>
                  {!g.is_system && <button className="icon-btn danger" onClick={() => remove(g)} title={g.jumlah_user ? 'Pindahkan user dulu sebelum menghapus' : 'Hapus'} aria-label={`Hapus ${g.nama}`} disabled={g.jumlah_user > 0}><Trash2 size={15} /></button>}
                </div>}
              </header>
              <p className={`gr-desc small${g.deskripsi ? '' : ' muted'}`}>{g.deskripsi || 'Belum ada deskripsi.'}</p>

              <div className="gr-stats">
                <div className="gr-users">
                  <span className="gr-lbl">User</span>
                  <b>{nf(g.jumlah_user)}</b>
                  <i className="gr-ubar"><em style={{ width: `${g.jumlah_user / maxUser * 100}%` }} /></i>
                  <small className="muted">{g.belum_aktif > 0 ? <span className="t-warn">{nf(g.belum_aktif)} belum aktivasi</span> : g.jumlah_user ? `${nf(g.aktif_7h || 0)} login 7 hari` : 'Belum ada user'}</small>
                </div>
                <div className="gr-rights">
                  <span className="gr-lbl">Hak menu</span>
                  {g.is_system ? <b className="gr-full"><ShieldCheck size={15} /> Akses penuh</b>
                    : g.menu_baca ? <>
                      <div className="gr-meter"><span>Baca</span><i><em style={{ width: `${rp}%` }} /></i><b>{nf(g.menu_baca)}</b></div>
                      <div className="gr-meter w"><span>Tulis</span><i><em style={{ width: `${wp}%` }} /></i><b>{nf(g.menu_tulis)}</b></div>
                      <small className="muted">dari {nf(tot)} halaman</small></>
                      : <span className="gr-none"><ShieldAlert size={14} /> Belum ada hak menu</span>}
                </div>
              </div>

              {roles.length > 0 && <div className="gr-roles" title="Peran SIMRS yang dipetakan ke golongan ini">{roles.slice(0, 4).map(r => <span key={r} className="g-role">{r}</span>)}{roles.length > 4 && <span className="g-role more" title={roles.slice(4).join(', ')}>+{roles.length - 4}</span>}</div>}

              <footer className="gr-f">
                {canUsers && <Link className="btn sm" href={`/users?group=${g.id}`}><Users size={14} /> Lihat user</Link>}
                {canAccess && !g.is_system && <Link className={`btn sm${!g.menu_baca ? ' primary' : ''}`} href={`/master/access?group=${g.id}`}><ShieldCheck size={14} /> {g.menu_baca ? 'Atur hak akses' : 'Beri hak akses'}</Link>}
              </footer>
            </article>);
        })}
      </section>
      {editing && <GroupForm group={editing} groups={rows || []} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function GroupForm({ group, groups, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !group.id;
  const [f, setF] = useState({ kode: group.kode || '', nama: group.nama || '', deskripsi: group.deskripsi || '', copy_from: '' });
  const [kodeTouched, setKodeTouched] = useState(false);
  const STD = [['dokter spesialis radiologi', 'DOKTER_SP_RAD'], ['dokter spesialis lab', 'DOKTER_SP_LAB'], ['dokter spesialis patologi', 'DOKTER_SP_LAB'], ['dokter spesialis', 'DOKTER_SP'], ['dokter umum', 'DOKTER'],
    ['perawat bedah', 'PERAWAT_BEDAH'], ['perawat anestesi', 'PERAWAT_ANESTESI'], ['asisten apoteker', 'ASISTEN_APOTEKER'], ['ahli gizi', 'AHLI_GIZI'], ['mikrobiologi', 'MIKROBIOLOGI']];
  const std = (() => { const n = f.nama.toLowerCase(); const m = STD.find(([k]) => n.includes(k)); return m ? { kode: m[1] } : null; })();
  const taken = (groups || []).find(g => g.kode === f.kode.trim().toUpperCase());
  useEffect(() => { if (isNew && !kodeTouched) setF(x => ({ ...x, kode: (std?.kode || x.nama.trim().toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '')).slice(0, 20) })); }, [f.nama]); // eslint-disable-line react-hooks/exhaustive-deps
  async function save() {
    try { isNew ? await api('/api/groups', 'POST', f) : await api(`/api/groups/${group.id}`, 'PUT', f); toast('Golongan disimpan'); onSaved(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }
  return (
    <Modal title={isNew ? 'Tambah golongan' : 'Ubah golongan'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save} disabled={!f.nama.trim() || (isNew && (!!taken || f.kode.length < 2))}>Simpan</button></>}>
      <div className="mm-prev gr-prev" style={{ '--h': hue(f.kode || f.nama) }}><span className="gr-mono" aria-hidden="true">{mono(f)}</span>
        <div><b>{f.nama || 'Nama golongan'}</b><code className="muted small">{f.kode || 'KODE'}</code></div></div>
      <label htmlFor="g-n">Nama golongan</label><input id="g-n" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} placeholder="mis. Fisioterapis" autoFocus={isNew} />
      <label htmlFor="g-k">Kode</label><input id="g-k" value={f.kode} disabled={!isNew} onChange={e => { setKodeTouched(true); setF({ ...f, kode: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_') }); }} placeholder="otomatis dari nama, mis. FISIOTERAPI" />
      {isNew && taken && <small className="bad-txt">Kode ini sudah dipakai golongan "{taken.nama}".</small>}
      {isNew && std && std.kode !== f.kode && <small className="muted">Disarankan kode standar <button type="button" className="link" onClick={() => setF({ ...f, kode: std.kode })}>{std.kode}</button> agar dikenali fitur klinis (DPJP, order, nakes SATUSEHAT).</small>}
      {!isNew && <small className="muted">Kode tidak dapat diubah setelah dibuat.</small>}
      <label htmlFor="g-d">Deskripsi</label><textarea id="g-d" rows={2} value={f.deskripsi} onChange={e => setF({ ...f, deskripsi: e.target.value })} placeholder="Ringkasan tugas/fungsi golongan ini" />
      {isNew && <>
        <label htmlFor="g-c">Salin hak akses dari (opsional)</label>
        <select id="g-c" value={f.copy_from} onChange={e => setF({ ...f, copy_from: e.target.value })}>
          <option value="">— mulai tanpa hak —</option>{groups.filter(g => !g.is_system).map(g => <option key={g.id} value={g.id}>{g.nama}{g.menu_baca ? ` · ${g.menu_baca} baca / ${g.menu_tulis} tulis` : ' · belum ada hak'}</option>)}
        </select>
        <small className="muted">Hak menu bisa disesuaikan lagi di Hak Akses Menu setelah golongan dibuat.</small>
      </>}
    </Modal>
  );
}
