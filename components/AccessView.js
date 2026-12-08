'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowRight, Ban, CalendarClock, Check, ChevronDown, Eye, Globe, Info, Layers, MessageSquareText, PenLine, Save, Search, ShieldCheck, ShieldX, Undo2, UserCog, Users, X } from 'lucide-react';
import Avatar from './Avatar';
import { nf } from './cts/hubkit';
import { api } from '@/lib/client';
import { useToast } from './ui';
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
const Perm = ({ v, title }) => <span className={`perm ${v === 'RW' ? 'rw' : v === 'R' ? 'r' : 'none'}`} title={title}>{v === 'RW' ? 'Tulis' : v === 'R' ? 'Baca' : 'Tidak'}</span>;
const StatusTag = ({ m }) => (m.status === 'PLANNED' ? <span className="um-pill mm-st t-warn">Rencana</span> : m.status === 'HIDDEN' ? <span className="um-pill p-nonaktif">Tersembunyi</span> : null);
const lvOf = p => (p?.write ? 'RW' : p?.read ? 'R' : '-');
const LV = [['-', 'Tidak', Ban], ['R', 'Baca', Eye], ['RW', 'Tulis', PenLine]];
const hue = s => { let h = 0; for (const c of String(s || '')) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };

/* Sakelar 3 tingkat (Tidak / Baca / Tulis) — lebih jelas daripada dua kotak centang */
function Level({ value, onChange, disabled, label, compact }) {
  return (
    <div className={`ax-lv${compact ? ' sm' : ''}`} role="radiogroup" aria-label={label}>
      {LV.map(([k, l, I]) => (
        <button key={k} type="button" role="radio" aria-checked={value === k} className={`${value === k ? 'on' : ''} v-${k === '-' ? 'n' : k.toLowerCase()}`} disabled={disabled} onClick={() => onChange(k)} title={l}>
          <I size={13} aria-hidden="true" /><span>{l}</span></button>))}
    </div>
  );
}
function SaveBar({ count, busy, onReset, onSave, label = 'Simpan perubahan' }) {
  if (!count) return null;
  return (
    <div className="ax-save" role="region" aria-label="Perubahan belum disimpan">
      <span><i className="ax-pulse" aria-hidden="true" /><b>{count}</b> perubahan belum disimpan</span>
      <div className="row" style={{ gap: 6 }}><button className="btn" onClick={onReset} disabled={busy}><Undo2 size={15} /> Batalkan</button>
        <button className="btn primary" onClick={onSave} disabled={busy}><Save size={15} /> {busy ? 'Menyimpan…' : label}</button></div>
    </div>
  );
}
// kelompokkan baris datar menjadi section → item
function bySection(rows) {
  const out = [];
  rows.forEach(r => { if (r.kind === 'SECTION' || !out.length) out.push({ sec: r.kind === 'SECTION' ? r : null, items: [] }); if (r.kind !== 'SECTION') out.at(-1).items.push(r); });
  return out;
}

export default function AccessView() {
  const params = useSearchParams();
  const [tab, setTab] = useState(params.get('user') ? 'user' : 'role');
  return (
    <div className="ax">
      <header className="um-head">
        <div><h2>Hak Akses Menu</h2><p className="muted small">Hybrid RBAC + ABAC: hak dasar per golongan, pengecualian per user, lalu dibatasi Kebijakan ABAC.</p></div>
        <ReadOnlyBadge code={CODE} />
      </header>
      <div className="ax-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'role'} className={tab === 'role' ? 'on' : ''} onClick={() => setTab('role')}><Layers size={17} /><span><b>Per Golongan</b><small>Hak dasar (RBAC)</small></span></button>
        <button role="tab" aria-selected={tab === 'user'} className={tab === 'user' ? 'on' : ''} onClick={() => setTab('user')}><UserCog size={17} /><span><b>Per User</b><small>Pengecualian (override)</small></span></button>
      </div>
      {tab === 'role' ? <RoleMatrix initial={params.get('group')} /> : <UserOverrides initial={params.get('user')} />}
    </div>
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
  const [q, setQ] = useState('');
  const [flt, setFlt] = useState('');
  const [gq, setGq] = useState('');

  useEffect(() => { api('/api/access/roles').then(g => { setGroups(g); setGid(x => x || String(g.find(z => !z.is_system)?.id || g[0]?.id || '')); }); }, []);
  const load = useCallback(async () => {
    if (!gid) return;
    const d = await api(`/api/access/roles/${gid}`);
    setData(d); setPerms(d.perms);
  }, [gid]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data ? flattenMenus(data.menus) : []), [data]);
  const pages = useMemo(() => rows.filter(r => r.kind === 'PAGE' && !r.is_public), [rows]);
  const changed = useMemo(() => (data ? pages.filter(r => lvOf(perms[r.code]) !== lvOf(data.perms[r.code])).map(r => r.code) : []), [pages, perms, data]);
  const ro = !canWrite || data?.group.is_system;
  const isSys = data?.group.is_system;
  const lvl = code => (isSys ? 'RW' : lvOf(perms[code]));

  const setLv = (code, lv) => setPerms(p => ({ ...p, [code]: { read: lv !== '-', write: lv === 'RW' } }));
  const setMany = (code, level) => setPerms(p => {
    const n = { ...p };
    descendants(rows, code).forEach(r => { n[r.code] = { read: level !== '-', write: level === 'RW' }; });
    return n;
  });
  const sum = list => ({ n: list.length, r: list.filter(d => lvl(d.code) !== '-').length, w: list.filter(d => lvl(d.code) === 'RW').length });
  const total = sum(pages);

  const term = q.trim().toLowerCase();
  const show = m => {
    if (m.kind !== 'PAGE') return true;
    if (term && !`${m.label} ${m.code}`.toLowerCase().includes(term)) return false;
    if (flt === 'on') return lvl(m.code) !== '-' || m.is_public;
    if (flt === 'off') return lvl(m.code) === '-' && !m.is_public;
    if (flt === 'chg') return changed.includes(m.code);
    return true;
  };
  const filtering = !!term || !!flt;

  async function save() {
    setBusy(true);
    try { const r = await api(`/api/access/roles/${gid}`, 'PUT', { perms }); toast('Hak akses disimpan', `${r.changed} perubahan. Berlaku pada permintaan berikutnya user.`); await load(); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  const pick = id => { if (changed.length && !confirm('Ada perubahan yang belum disimpan. Pindah golongan dan buang perubahan?')) return; setGid(String(id)); };
  const g = groups.find(x => String(x.id) === String(gid));
  const glist = groups.filter(x => !gq || `${x.nama} ${x.kode}`.toLowerCase().includes(gq.toLowerCase()));

  return (
    <div className="ax-grid">
      <aside className="card ax-side" aria-label="Golongan">
        <div className="ax-side-h"><b>Golongan</b><span className="muted small">{groups.length}</span></div>
        <div className="field kp-search ax-mini"><Search size={15} aria-hidden="true" /><input placeholder="Cari golongan…" value={gq} onChange={e => setGq(e.target.value)} aria-label="Cari golongan" /></div>
        <select className="ax-sel" value={gid} onChange={e => pick(e.target.value)} aria-label="Pilih golongan">
          {groups.map(x => <option key={x.id} value={x.id}>{x.nama} · {x.jumlah_user} user</option>)}
        </select>
        <ul className="ax-glist">
          {glist.map(x => (
            <li key={x.id}><button type="button" className={String(x.id) === String(gid) ? 'on' : ''} onClick={() => pick(x.id)} aria-current={String(x.id) === String(gid)}>
              <span className="ax-gdot" style={{ '--h': hue(x.kode || x.nama) }}>{(x.kode || x.nama).slice(0, 2)}</span>
              <span className="ax-gname"><b>{x.nama}</b><small>{x.kode}{x.is_system && ' · sistem'}</small></span>
              <span className="ax-gn" title="Jumlah user"><Users size={12} aria-hidden="true" />{x.jumlah_user}</span>
            </button></li>))}
        </ul>
      </aside>

      <div className="ax-main">
        {g && <div className="card ax-hero">
          <span className="ax-gdot lg" style={{ '--h': hue(g.kode || g.nama) }}>{(g.kode || g.nama).slice(0, 2)}</span>
          <div className="ax-hero-t"><b>{g.nama}</b><span className="muted small">{g.kode} · {nf(g.jumlah_user)} user{isSys && ' · golongan sistem'}</span></div>
          <div className="ax-meter">
            <div><span>Baca</span><b>{nf(total.r)}<small>/{nf(total.n)}</small></b><i><em style={{ width: `${total.n ? total.r / total.n * 100 : 0}%` }} /></i></div>
            <div className="w"><span>Tulis</span><b>{nf(total.w)}<small>/{nf(total.n)}</small></b><i><em style={{ width: `${total.n ? total.w / total.n * 100 : 0}%` }} /></i></div>
          </div>
        </div>}
        {isSys && <Notice type="info" title="Golongan sistem" message="Administrator Sistem selalu memiliki akses penuh ke semua menu (termasuk menu baru) dan tidak terkena kebijakan ABAC, untuk mencegah sistem terkunci." />}

        <div className="um-tools">
          <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari menu atau kode…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari menu" /></div>
          <div className="um-filters">
            <div className="seg" role="tablist" aria-label="Filter">
              {[['', 'Semua', total.n], ['on', 'Diberi akses', total.r], ['off', 'Tanpa akses', total.n - total.r], ['chg', 'Diubah', changed.length]].map(([k, l, n]) => (
                <button key={k} role="tab" aria-selected={flt === k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{l}<em> {nf(n)}</em></button>))}
            </div>
            <span className="muted small ax-legend"><PenLine size={12} /> Tulis otomatis termasuk Baca</span>
          </div>
        </div>

        {!data && <div className="card um-empty">Memuat…</div>}
        {data && bySection(rows).map(({ sec, items }) => {
          const vis = items.filter(show).filter(m => m.kind === 'PAGE' || !filtering || items.some(x => x.kind === 'PAGE' && x.code.startsWith(`${m.code}.`) && show(x)));
          if (!vis.some(m => m.kind === 'PAGE')) return null;
          const st = sec ? sum(descendants(rows, sec.code)) : null;
          return (
            <section key={sec?.code || 'root'} className="card mm-sec">
              {sec && <header className="mm-sec-h"><div><b>{sec.label}</b>{st && <span className="muted small">{nf(st.r)} baca · {nf(st.w)} tulis dari {nf(st.n)}</span>}</div></header>}
              <ul className="mm-tree ax-tree">
                {vis.map(m => {
                  const d = { '--d': Math.max(0, m.depth - 1) };
                  if (m.kind === 'GROUP') {
                    const s2 = sum(descendants(rows, m.code));
                    const all = s2.n && s2.w === s2.n ? 'RW' : s2.n && s2.r === s2.n && s2.w === 0 ? 'R' : s2.r === 0 ? '-' : null;
                    return (
                      <li key={m.code} className="mm-row is-grp" style={d}>
                        <span className="mm-ico g"><Icon name={m.icon || 'Folder'} size={18} /></span>
                        <div className="mm-main"><div className="mm-title"><b>{m.label}</b><span className="mm-count">{nf(s2.r)}/{nf(s2.n)} baca · {nf(s2.w)} tulis</span></div>
                          <span className="mm-bar sm" aria-hidden="true"><i style={{ width: `${s2.n ? s2.r / s2.n * 100 : 0}%` }} /></span></div>
                        {!ro && s2.n > 0 && <div className="ax-bulk"><span className="muted small">Semua:</span><Level compact value={all} onChange={lv => setMany(m.code, lv)} label={`Atur semua ${m.label}`} /></div>}
                      </li>);
                  }
                  const chg = changed.includes(m.code);
                  return (
                    <li key={m.code} className={`mm-row is-page${chg ? ' chg' : ''}`} style={d}>
                      <span className="mm-ico"><Icon name={m.icon} size={16} /></span>
                      <div className="mm-main"><div className="mm-title"><b>{m.label}</b><StatusTag m={m} />{m.is_public && <span className="um-pill p-info"><Globe size={11} /> Semua user</span>}{chg && <span className="ax-chg">diubah</span>}</div>
                        <div className="mm-meta"><code>{m.code}</code></div></div>
                      {m.is_public ? <span className="muted small ax-pub">Terbuka untuk semua</span>
                        : <Level value={lvl(m.code)} disabled={ro} onChange={lv => setLv(m.code, lv)} label={`Hak ${m.label}`} />}
                    </li>);
                })}
              </ul>
            </section>);
        })}
        {!ro && <SaveBar count={changed.length} busy={busy} onReset={() => setPerms(data.perms)} onSave={save} />}
      </div>
    </div>
  );
}

const ovSig = o => (o && (o.read || o.write) ? `${o.read || ''}|${o.write || ''}|${o.valid_until || ''}|${(o.reason || '').trim()}` : '');

function UserOverrides({ initial }) {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [q, setQ] = useState('');
  const [users, setUsers] = useState(null);
  const [uid, setUid] = useState(initial || '');
  const [data, setData] = useState(null);
  const [ov, setOv] = useState({});      // { code: { read, write, valid_until, reason } }
  const [base, setBase] = useState({});
  const [busy, setBusy] = useState(false);
  const [flt, setFlt] = useState('rel');
  const [mq, setMq] = useState('');

  useEffect(() => { const t = setTimeout(() => api(`/api/access/users?q=${encodeURIComponent(q)}`).then(setUsers).catch(() => setUsers([])), 250); return () => clearTimeout(t); }, [q]);
  const load = useCallback(async () => {
    if (!uid) return setData(null);
    const d = await api(`/api/access/users/${uid}`);
    const m = {};
    d.overrides.forEach(o => { m[o.menu_code] ||= { valid_until: o.valid_until || '', reason: o.reason }; m[o.menu_code][o.action] = o.effect; });
    setData(d); setOv(m); setBase(m);
  }, [uid]);
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => {
    if (!data) return [];
    const out = []; let sec = null, grp = null;
    flattenMenus(data.menus).forEach(m => {
      if (m.kind === 'SECTION') { sec = m; grp = null; return; }
      if (m.kind === 'GROUP' && m.depth <= 1) { grp = m; return; }
      if (m.kind !== 'PAGE' || m.is_public) return;
      if (m.depth <= (sec ? 1 : 0)) grp = null;
      const g = grp || sec;
      out.push({ ...m, gkey: g?.code || '_', glabel: g?.label || 'Lainnya', gicon: grp?.icon || null });
    });
    return out;
  }, [data]);
  const [fold, setFold] = useState({});
  const setField = (code, k, v) => setOv(o => ({ ...o, [code]: { ...(o[code] || {}), [k]: v } }));
  const changedOv = useMemo(() => [...new Set([...Object.keys(ov), ...Object.keys(base)])].filter(k => ovSig(ov[k]) !== ovSig(base[k])), [ov, base]);
  const dirty = !!data && changedOv.length > 0;
  const nOv = Object.values(ov).filter(o => o.read || o.write).length;
  const missing = Object.entries(ov).filter(([, o]) => (o.read || o.write) && String(o.reason || '').trim().length < 5).map(([k]) => k);

  async function save() {
    if (missing.length) { toast('Alasan wajib diisi', `Lengkapi alasan (min. 5 karakter) untuk ${missing.length} override.`, 'warn'); return; }
    const overrides = [];
    for (const [code, o] of Object.entries(ov)) for (const action of ['read', 'write']) {
      if (o[action]) overrides.push({ menu_code: code, action, effect: o[action], valid_until: o.valid_until || null, reason: o.reason || '' });
    }
    setBusy(true);
    try { await api(`/api/access/users/${uid}`, 'PUT', { overrides }); toast('Override disimpan'); await load(); api(`/api/access/users?q=${encodeURIComponent(q)}`).then(setUsers).catch(() => {}); }
    catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setBusy(false);
  }
  const pick = id => { if (dirty && !confirm('Ada perubahan override yang belum disimpan. Pindah user dan buang perubahan?')) return; setUid(String(id)); };

  const term = mq.trim().toLowerCase();
  const visible = rows.filter(m => {
    if (term && !`${m.label} ${m.code}`.toLowerCase().includes(term)) return false;
    const o = ov[m.code];
    if (flt === 'ov') return o?.read || o?.write;
    if (flt === 'rel') return data?.effective[m.code]?.read || data?.rolePerms[m.code] || o?.read || o?.write;
    return true;
  });
  const sel = users?.find(u => String(u.id) === String(uid));
  const dis = !canWrite || data?.user.is_system;
  const groupsV = [];
  visible.forEach(m => { if (groupsV.at(-1)?.key !== m.gkey) groupsV.push({ key: m.gkey, label: m.glabel, icon: m.gicon, items: [] }); groupsV.at(-1).items.push(m); });
  const effOf = c => { const e = data?.effective[c] || {}; return e.write ? 'RW' : e.read ? 'R' : ''; };
  const stat = useMemo(() => {
    if (!data) return null;
    let r = 0, w = 0, al = 0, dn = 0;
    rows.forEach(m => { const v = effOf(m.code); if (v) r++; if (v === 'RW') w++; const o = ov[m.code] || {}; if (o.read === 'ALLOW' || o.write === 'ALLOW') al++; if (o.read === 'DENY' || o.write === 'DENY') dn++; });
    return { r, w, al, dn, n: rows.length };
  }, [data, rows, ov]); // eslint-disable-line react-hooks/exhaustive-deps
  const clearOv = code => setOv(o => ({ ...o, [code]: { ...(o[code] || {}), read: '', write: '' } }));
  const TRI = [['', 'Ikuti', null], ['ALLOW', 'Izinkan', Check], ['DENY', 'Tolak', Ban]];

  return (
    <div className="ax-grid">
      <aside className="card ax-side" aria-label="Pilih user">
        <div className="ax-side-h"><b>User</b>{users && <span className="muted small">{users.length >= 50 ? '50+' : users.length}</span>}</div>
        <div className="field kp-search ax-mini"><Search size={15} aria-hidden="true" /><input placeholder="Nama, username, NIP…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari user" /></div>
        <ul className="ax-glist ax-ulist">
          {users === null && <li className="muted small ax-li-empty">Memuat…</li>}
          {users?.length === 0 && <li className="muted small ax-li-empty">Tidak ada user cocok</li>}
          {users?.map(u => (
            <li key={u.id}><button type="button" className={String(u.id) === String(uid) ? 'on' : ''} onClick={() => pick(u.id)} aria-current={String(u.id) === String(uid)}>
              <Avatar user={u} size={32} />
              <span className="ax-gname"><b>{u.nama}</b><small>{u.username} · {u.group_nama}</small></span>
              {u.overrides > 0 && <span className="ax-ovn" title={`${u.overrides} override`}>{u.overrides}</span>}
            </button></li>))}
        </ul>
      </aside>

      <div className="ax-main">
        {!data && <div className="card um-empty"><UserCog size={30} aria-hidden="true" /><b>Pilih user</b><span className="muted small">Cari dan pilih user di daftar untuk melihat hak efektif dan mengatur pengecualian.</span></div>}
        {data && <>
          <div className="card ax-hero">
            <Avatar user={sel || { id: data.user.id, nama: data.user.nama }} size={52} />
            <div className="ax-hero-t"><b>{data.user.nama}</b>
              <span className="muted small">@{data.user.username} · {data.user.user_type}</span>
              <span className="ax-tags"><span className="um-grp" style={{ '--h': hue(data.user.group_kode || data.user.group_nama) }}>{data.user.group_nama}</span>
                {(data.attrs['user.units'] || []).slice(0, 3).map(x => <span key={x} className="ax-unit">{x}</span>)}
                {(data.attrs['user.units'] || []).length > 3 && <span className="ax-unit">+{data.attrs['user.units'].length - 3}</span>}</span>
            </div>
            <div className="ax-ustat">
              <div className="s-r"><Eye size={15} aria-hidden="true" /><b>{nf(stat.r)}</b><small>dapat diakses</small></div>
              <div className="s-w"><PenLine size={15} aria-hidden="true" /><b>{nf(stat.w)}</b><small>dapat menulis</small></div>
              <div className="s-a"><ShieldCheck size={15} aria-hidden="true" /><b>{nf(stat.al)}</b><small>override izinkan</small></div>
              <div className="s-d"><ShieldX size={15} aria-hidden="true" /><b>{nf(stat.dn)}</b><small>override tolak</small></div>
            </div>
          </div>
          {data.user.is_system && <Notice type="info" title="Golongan sistem" message="User ini Administrator Sistem dengan akses penuh; override tidak diperlukan." />}

          <section className="card ax-ov">
            <div className="ax-ovstick">
              <div className="ax-ovtools">
                <div className="field kp-search"><Search size={17} aria-hidden="true" /><input type="search" placeholder="Cari menu atau kode…" value={mq} onChange={e => setMq(e.target.value)} aria-label="Cari menu" /></div>
                <div className="seg" role="tablist" aria-label="Filter">
                  {[['rel', 'Relevan'], ['ov', 'Ada override'], ['', 'Semua']].map(([k, l]) => (
                    <button key={k} role="tab" aria-selected={flt === k} className={flt === k ? 'on' : ''} onClick={() => setFlt(k)}>{l}{k === 'ov' && <em> {nf(nOv)}</em>}</button>))}
                </div>
                <span className="muted small ax-legend"><Info size={12} aria-hidden="true" /> {nf(visible.length)} menu · Tolak selalu menang atas Izinkan</span>
              </div>
              <div className="ax-ov-row ax-ov-th" aria-hidden="true"><span>Menu</span><span>Golongan</span><span>Override baca</span><span>Override tulis</span><span>Efektif</span></div>
            </div>
            {!visible.length && <div className="um-empty"><Search size={26} aria-hidden="true" /><b>Tidak ada menu</b><span className="muted small">Ubah filter atau kata kunci.</span></div>}
            {groupsV.map(gv => {
              const closed = fold[gv.key] && !term;
              const nOvG = gv.items.filter(m => ov[m.code]?.read || ov[m.code]?.write).length;
              return (
                <div key={gv.key} className="ax-ovg">
                  <button type="button" className={`ax-ovg-h${closed ? ' closed' : ''}`} onClick={() => setFold(f => ({ ...f, [gv.key]: !f[gv.key] }))} aria-expanded={!closed}>
                    <span className="ax-ovg-i">{gv.icon ? <Icon name={gv.icon} size={14} /> : <Layers size={14} />}</span>
                    <b>{gv.label}</b><span className="muted small">{gv.items.length} menu</span>
                    {nOvG > 0 && <span className="ax-ovn" title={`${nOvG} override`}>{nOvG}</span>}
                    <ChevronDown size={16} className="ax-ovg-c" aria-hidden="true" />
                  </button>
                  {!closed && gv.items.map(m => {
                    const o = ov[m.code] || {};
                    const eff = data.effective[m.code] || {};
                    const has = o.read || o.write;
                    const effV = effOf(m.code);
                    const roleV = data.rolePerms[m.code] || '';
                    const diff = (roleV || '') !== effV;
                    const miss = has && String(o.reason || '').trim().length < 5;
                    return (
                      <article key={m.code} className={`ax-ov-row${has ? ' has' : ''}${changedOv.includes(m.code) ? ' chg' : ''}`} style={{ '--d': Math.max(0, m.depth - 2) }}>
                        <div className="ax-ov-m"><span className="mm-ico"><Icon name={m.icon} size={16} /></span><div className="mm-main"><div className="mm-title"><b>{m.label}</b><StatusTag m={m} />{changedOv.includes(m.code) && <span className="ax-chg">diubah</span>}</div><div className="mm-meta"><code>{m.code}</code></div></div></div>
                        <div className="ax-ov-c" data-l="Golongan"><Perm v={roleV} /></div>
                        {['read', 'write'].map(a => (
                          <div key={a} className="ax-ov-c" data-l={a === 'read' ? 'Override baca' : 'Override tulis'}>
                            <div className="ax-tri" role="radiogroup" aria-label={`Override ${a === 'read' ? 'baca' : 'tulis'} ${m.label}`}>
                              {TRI.map(([k, l, I]) => (
                                <button key={k} type="button" role="radio" aria-checked={(o[a] || '') === k} disabled={dis} className={`${(o[a] || '') === k ? 'on' : ''} e-${k || 'i'}`} onClick={() => setField(m.code, a, k)}>{I && <I size={12} aria-hidden="true" />}{l}</button>))}
                            </div>
                          </div>))}
                        <div className="ax-ov-c ax-ov-eff" data-l="Efektif">
                          <span className={`ax-effv${diff ? ' diff' : ''}`} title={(eff.reasons || []).join('\n') || undefined}>{diff && <ArrowRight size={12} aria-hidden="true" />}<Perm v={effV} /></span>
                          {has && !dis && <button type="button" className="ax-ov-clr" onClick={() => clearOv(m.code)} aria-label={`Hapus override ${m.label}`} title="Kembalikan ke hak golongan"><X size={14} /></button>}
                        </div>
                        {has && <div className="ax-ov-x">
                          <label><CalendarClock size={13} /> Berlaku s/d<input type="date" value={o.valid_until || ''} disabled={dis} onChange={e => setField(m.code, 'valid_until', e.target.value)} /></label>
                          <label className={`grow${miss ? ' miss' : ''}`}><MessageSquareText size={13} /> Alasan<input value={o.reason || ''} disabled={dis} placeholder="Wajib, mis. tugas sementara di unit lain (min. 5 karakter)" onChange={e => setField(m.code, 'reason', e.target.value)} /></label>
                        </div>}
                        {has && eff.reasons?.length > 0 && <div className="ax-why muted small">{eff.reasons.slice(0, 2).join(' · ')}</div>}
                      </article>);
                  })}
                </div>);
            })}
          </section>
          <p className="muted small" style={{ marginTop: 10 }}>Hak efektif = setelah override & kebijakan ABAC, dengan asumsi login password. Uji konteks lain di Kebijakan ABAC → Simulator.</p>
          {!dis && <SaveBar count={changedOv.length} busy={busy} onReset={() => setOv(base)} onSave={save} label="Simpan override" />}
        </>}
      </div>
    </div>
  );
}
