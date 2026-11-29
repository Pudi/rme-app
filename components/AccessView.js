'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { Save, Info } from 'lucide-react';
import { api } from '@/lib/client';
import { Badge, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';
import Icon from './Icon';
import Notice from './Notice';

const CODE = 'master.iam.access';

// Urutkan menu menjadi baris pohon (depth-first) beserta kedalaman
export function flattenMenus(menus) {
  const byParent = {};
  menus.forEach(m => (byParent[m.parent_code || ''] ||= []).push(m));
  const rows = [];
  const walk = (p, d) => (byParent[p] || []).forEach(m => { rows.push({ ...m, depth: d }); walk(m.code, d + 1); });
  walk('', 0);
  return rows;
}
const descendants = (rows, code) => rows.filter(r => r.kind === 'PAGE' && !r.is_public && (r.code === code || r.code.startsWith(code + '.')));
const Perm = ({ v }) => <span className={`perm ${v === 'RW' ? 'rw' : v === 'R' ? 'r' : 'none'}`}>{v || '—'}</span>;
const StatusTag = ({ m }) => (m.status === 'PLANNED' ? <span className="tag-plan">Rencana</span> : m.status === 'HIDDEN' ? <Badge kind="gray">Tersembunyi</Badge> : null);

export default function AccessView() {
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get('user') ? 'user' : 'role');
  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Hak Akses Menu</h2>
          <div className="muted small">Hybrid RBAC + ABAC: hak dasar per golongan, pengecualian per user, lalu dibatasi Kebijakan ABAC.</div></div>
        <ReadOnlyBadge code={CODE} />
      </div>
      <div className="seg" role="tablist" style={{ marginBottom: 14 }}>
        <button role="tab" aria-selected={tab === 'role'} className={tab === 'role' ? 'on' : ''} onClick={() => setTab('role')}>Per Golongan (RBAC)</button>
        <button role="tab" aria-selected={tab === 'user'} className={tab === 'user' ? 'on' : ''} onClick={() => setTab('user')}>Per User (override)</button>
      </div>
      {tab === 'role' ? <RoleMatrix initial={params.get('group')} /> : <UserOverrides initial={params.get('user')} />}
    </>
  );
}

function RoleMatrix({ initial }) {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [groups, setGroups] = useState([]);
  const [gid, setGid] = useState(initial || '');
  const [data, setData] = useState(null);
  const [perms, setPerms] = useState({});
  const [busy, setBusy] = useState(false);

  useEffect(() => { api('/api/access/roles').then(g => { setGroups(g); setGid(x => x || String(g.find(z => !z.is_system)?.id || g[0]?.id || '')); }); }, []);
  const load = useCallback(async () => {
    if (!gid) return;
    const d = await api(`/api/access/roles/${gid}`);
    setData(d); setPerms(d.perms);
  }, [gid]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data ? flattenMenus(data.menus) : []), [data]);
  const dirty = data && JSON.stringify(normalize(perms)) !== JSON.stringify(normalize(data.perms));
  const ro = !canWrite || data?.group.is_system;

  const setOne = (code, read, write) => setPerms(p => ({ ...p, [code]: { read: read || write, write } }));
  const setMany = (code, level) => setPerms(p => {
    const n = { ...p };
    descendants(rows, code).forEach(r => { n[r.code] = { read: level !== '-', write: level === 'RW' }; });
    return n;
  });
  const summary = code => {
    const ds = descendants(rows, code);
    const r = ds.filter(d => perms[d.code]?.read).length, w = ds.filter(d => perms[d.code]?.write).length;
    return `${r}/${ds.length} baca · ${w} tulis`;
  };

  async function save() {
    setBusy(true);
    try { const r = await api(`/api/access/roles/${gid}`, 'PUT', { perms }); toast('Hak akses disimpan', `${r.changed} perubahan. Berlaku pada permintaan berikutnya user.`); await load(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }

  return (
    <>
      <div className="toolbar">
        <select value={gid} onChange={e => setGid(e.target.value)} aria-label="Pilih golongan">
          {groups.map(g => <option key={g.id} value={g.id}>{g.nama} ({g.kode}) · {g.jumlah_user} user</option>)}
        </select>
        {!ro && <button className="btn primary" disabled={!dirty || busy} onClick={save}><Save size={16} /> Simpan perubahan</button>}
      </div>
      {data?.group.is_system && <div style={{ marginBottom: 12 }}><Notice type="info" title="Golongan sistem" message="Administrator Sistem selalu memiliki akses penuh ke semua menu (termasuk menu baru) dan tidak terkena kebijakan ABAC, untuk mencegah sistem terkunci." /></div>}
      {data && (
        <div className="card tbl-wrap">
          <table className="matrix">
            <thead><tr><th>Menu</th><th style={{ width: 70, textAlign: 'center' }}>Read</th><th style={{ width: 70, textAlign: 'center' }}>Write</th><th>Kode</th></tr></thead>
            <tbody>
              {rows.map(m => {
                const pad = { paddingLeft: 10 + m.depth * 18 };
                if (m.kind === 'SECTION') return <tr key={m.code} className="sec-row"><td colSpan={4}>{m.label}</td></tr>;
                if (m.kind === 'GROUP') return (
                  <tr key={m.code} className="grp-row">
                    <td style={pad}><span className="lbl"><Icon name={m.icon || 'Folder'} /> {m.label} <span className="muted small">({summary(m.code)})</span></span></td>
                    <td colSpan={2} style={{ textAlign: 'center' }}>
                      {!ro && <span className="row" style={{ justifyContent: 'center', gap: 4 }}>
                        {[['-', 'Kosongkan'], ['R', 'Baca semua'], ['RW', 'Tulis semua']].map(([lv, t]) => <button key={lv} className="btn sm" title={t} onClick={() => setMany(m.code, lv)}>{lv === '-' ? '—' : lv}</button>)}
                      </span>}
                    </td>
                    <td className="small muted">{m.code}</td>
                  </tr>
                );
                const p = data.group.is_system || m.is_public ? { read: true, write: true } : perms[m.code] || {};
                return (
                  <tr key={m.code}>
                    <td style={pad}><span className="lbl"><Icon name={m.icon} /> {m.label} <StatusTag m={m} />{m.is_public && <Badge kind="gray">Semua user</Badge>}</span></td>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" aria-label={`Baca ${m.label}`} checked={!!p.read} disabled={ro || m.is_public} onChange={e => setOne(m.code, e.target.checked, e.target.checked && !!p.write)} /></td>
                    <td style={{ textAlign: 'center' }}><input type="checkbox" aria-label={`Tulis ${m.label}`} checked={!!p.write} disabled={ro || m.is_public} onChange={e => setOne(m.code, !!p.read || e.target.checked, e.target.checked)} /></td>
                    <td className="small muted">{m.code}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small" style={{ marginTop: 10 }}><Info size={13} /> Write otomatis menyertakan Read. Menu baru dari Manajemen Menu langsung muncul di matriks ini.</p>
    </>
  );
}
const normalize = p => Object.fromEntries(Object.entries(p).filter(([, v]) => v.read || v.write).map(([k, v]) => [k, `${!!v.read}${!!v.write}`]).sort());

function UserOverrides({ initial }) {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [uid, setUid] = useState(initial || '');
  const [data, setData] = useState(null);
  const [ov, setOv] = useState({});      // { code: { read, write, valid_until, reason } }
  const [busy, setBusy] = useState(false);
  const [onlyAccess, setOnlyAccess] = useState(true);

  useEffect(() => { const t = setTimeout(() => api(`/api/access/users?q=${encodeURIComponent(q)}`).then(setUsers), 250); return () => clearTimeout(t); }, [q]);
  const load = useCallback(async () => {
    if (!uid) return setData(null);
    const d = await api(`/api/access/users/${uid}`);
    const m = {};
    d.overrides.forEach(o => { m[o.menu_code] ||= { valid_until: o.valid_until || '', reason: o.reason }; m[o.menu_code][o.action] = o.effect; });
    setData(d); setOv(m);
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data ? flattenMenus(data.menus).filter(m => m.kind === 'PAGE' && !m.is_public) : []), [data]);
  const setField = (code, k, v) => setOv(o => ({ ...o, [code]: { ...(o[code] || {}), [k]: v } }));

  async function save() {
    const overrides = [];
    for (const [code, o] of Object.entries(ov)) for (const action of ['read', 'write']) {
      if (o[action]) overrides.push({ menu_code: code, action, effect: o[action], valid_until: o.valid_until || null, reason: o.reason || '' });
    }
    setBusy(true);
    try { await api(`/api/access/users/${uid}`, 'PUT', { overrides }); toast('Override disimpan'); await load(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }

  const visible = rows.filter(m => !onlyAccess || data?.effective[m.code]?.read || data?.rolePerms[m.code] || ov[m.code]?.read || ov[m.code]?.write);

  return (
    <>
      <div className="toolbar">
        <input placeholder="Cari user (nama / username / NIP)" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari user" />
        <select value={uid} onChange={e => setUid(e.target.value)} aria-label="Pilih user">
          <option value="">— pilih user —</option>
          {users.map(u => <option key={u.id} value={u.id}>{u.nama} ({u.username}) · {u.group_nama}{u.overrides ? ` · ${u.overrides} override` : ''}</option>)}
        </select>
      </div>
      {data && <>
        <div className="row between" style={{ marginBottom: 10 }}>
          <div className="small">Golongan: <b>{data.user.group_nama}</b> · Jenis akun: <b>{data.user.user_type}</b> · Unit: <b>{data.attrs['user.units'].join(', ') || '-'}</b></div>
          <div className="row">
            <label className="row" style={{ margin: 0, fontWeight: 400 }}><input type="checkbox" checked={onlyAccess} onChange={e => setOnlyAccess(e.target.checked)} /> Hanya menu yang relevan</label>
            {canWrite && !data.user.is_system && <button className="btn primary" disabled={busy} onClick={save}><Save size={16} /> Simpan override</button>}
          </div>
        </div>
        {data.user.is_system && <div style={{ marginBottom: 12 }}><Notice type="info" title="Golongan sistem" message="User ini Administrator Sistem dengan akses penuh; override tidak diperlukan." /></div>}
        <div className="card tbl-wrap">
          <table className="matrix">
            <thead><tr><th>Menu</th><th>Golongan</th><th>Override baca</th><th>Override tulis</th><th>Berlaku s/d</th><th>Alasan</th><th>Efektif*</th></tr></thead>
            <tbody>
              {visible.map(m => {
                const o = ov[m.code] || {};
                const eff = data.effective[m.code] || {};
                const has = o.read || o.write;
                const dis = !canWrite || data.user.is_system;
                return (
                  <tr key={m.code}>
                    <td><span className="lbl"><Icon name={m.icon} /> {m.label} <StatusTag m={m} /></span><div className="muted small">{m.code}</div></td>
                    <td><Perm v={data.rolePerms[m.code]} /></td>
                    {['read', 'write'].map(a => (
                      <td key={a}><select value={o[a] || ''} disabled={dis} onChange={e => setField(m.code, a, e.target.value)} aria-label={`Override ${a} ${m.label}`} style={{ minWidth: 120 }}>
                        <option value="">Ikuti golongan</option><option value="ALLOW">Izinkan</option><option value="DENY">Tolak</option>
                      </select></td>
                    ))}
                    <td><input type="date" value={o.valid_until || ''} disabled={dis || !has} onChange={e => setField(m.code, 'valid_until', e.target.value)} aria-label="Berlaku sampai" /></td>
                    <td><input value={o.reason || ''} disabled={dis || !has} placeholder={has ? 'Wajib diisi' : ''} onChange={e => setField(m.code, 'reason', e.target.value)} aria-label="Alasan" style={{ minWidth: 160 }} /></td>
                    <td title={(eff.reasons || []).join('\n')}><Perm v={eff.write ? 'RW' : eff.read ? 'R' : ''} /></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>* Hak efektif saat ini (setelah override & kebijakan ABAC, dengan asumsi login password). Arahkan kursor untuk melihat alasan; uji konteks lain di Kebijakan ABAC → Simulator.</p>
      </>}
    </>
  );
}
