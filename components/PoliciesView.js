'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2, FlaskConical } from 'lucide-react';
import { api } from '@/lib/client';
import { ATTRIBUTES, OPERATORS, attrLabel, opLabel } from '@/lib/abac';
import { Badge, Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';
import { flattenMenus } from './AccessView';

const CODE = 'master.iam.policies';
const ACTION = { read: 'Baca (dan tulis)', write: 'Tulis', all: 'Baca & tulis' };

export default function PoliciesView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const [rows, setRows] = useState(null);
  const [menus, setMenus] = useState([]);
  const [editing, setEditing] = useState(null);

  const load = useCallback(() => api('/api/access/policies').then(d => { setRows(d.policies); setMenus(d.menus); })
    .catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);

  async function toggle(p) {
    try { await api(`/api/access/policies/${p.id}`, 'PUT', { is_active: !p.is_active }); toast(p.is_active ? 'Kebijakan dinonaktifkan' : 'Kebijakan diaktifkan'); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function remove(p) {
    if (!confirm(`Hapus kebijakan "${p.name}"?`)) return;
    try { await api(`/api/access/policies/${p.id}`, 'DELETE'); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Kebijakan ABAC</h2>
          <div className="muted small">Aturan berbasis atribut yang <b>membatasi</b> hak dari golongan/override bila semua kondisinya terpenuhi (deny-overrides).</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah kebijakan</button>}</div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: '1fr', gap: 10 }}>
        {rows === null && <p className="muted">Memuat…</p>}
        {rows?.map(p => (
          <div key={p.id} className="card" style={{ opacity: p.is_active ? 1 : .7 }}>
            <div className="row between">
              <div style={{ minWidth: 0 }}><b>{p.name}</b> {p.is_active ? <Badge kind="ok">Aktif</Badge> : <Badge kind="gray">Nonaktif</Badge>}
                <div className="muted small">{p.description}</div></div>
              {canWrite && <div className="row">
                <button className="btn sm" onClick={() => toggle(p)}>{p.is_active ? 'Nonaktifkan' : 'Aktifkan'}</button>
                <button className="btn sm" onClick={() => setEditing(p)}>Ubah</button>
                <button className="btn sm danger" onClick={() => remove(p)} aria-label={`Hapus ${p.name}`}><Trash2 size={14} /></button>
              </div>}
            </div>
            <div className="small" style={{ marginTop: 8 }}>
              <b>TOLAK</b> akses <b>{ACTION[p.action]}</b> pada <b>{p.menu_scope === '*' ? 'semua menu' : `${p.menu_label || p.menu_scope} (beserta sub-menu)`}</b> bila:
              <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>{p.conditions.map((c, i) => <li key={i}>{attrLabel(c.attr)} <i>{opLabel(c.op)}</i> <code>{c.value}</code></li>)}</ul>
            </div>
          </div>
        ))}
      </div>
      <Simulator menus={menus} />
      {editing && <PolicyForm policy={editing} menus={menus} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </>
  );
}

function PolicyForm({ policy, menus, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({
    name: policy.name || '', description: policy.description || '', menu_scope: policy.menu_scope || '*',
    action: policy.action || 'write', is_active: policy.is_active ?? false,
    conditions: policy.conditions?.length ? policy.conditions : [{ attr: 'user.user_type', op: 'eq', value: '' }],
  });
  const rows = useMemo(() => flattenMenus(menus), [menus]);
  const setCond = (i, k, v) => setF(x => ({ ...x, conditions: x.conditions.map((c, j) => (j === i ? { ...c, [k]: v } : c)) }));
  async function save() {
    try {
      if (policy.id) await api(`/api/access/policies/${policy.id}`, 'PUT', f); else await api('/api/access/policies', 'POST', f);
      toast('Kebijakan disimpan'); onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }
  return (
    <Modal title={policy.id ? 'Ubah kebijakan' : 'Kebijakan baru'} onClose={onClose}
      footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <label htmlFor="pn">Nama</label><input id="pn" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} />
      <label htmlFor="pd">Deskripsi / dasar kebijakan</label><input id="pd" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} />
      <div className="form-grid">
        <div><label htmlFor="ps">Cakupan menu</label>
          <select id="ps" value={f.menu_scope} onChange={e => setF({ ...f, menu_scope: e.target.value })}>
            <option value="*">Semua menu</option>
            {rows.filter(m => !m.is_public).map(m => <option key={m.code} value={m.code}>{' '.repeat(m.depth * 3)}{m.label}{m.kind !== 'PAGE' ? ' (semua sub-menu)' : ''}</option>)}
          </select></div>
        <div><label htmlFor="pa">Aksi yang ditolak</label>
          <select id="pa" value={f.action} onChange={e => setF({ ...f, action: e.target.value })}>
            <option value="write">Tulis saja (jadi baca saja)</option><option value="all">Baca & tulis (menu disembunyikan)</option>
          </select></div>
      </div>
      <label>Kondisi (semua harus terpenuhi)</label>
      {f.conditions.map((c, i) => {
        const def = ATTRIBUTES.find(a => a.attr === c.attr);
        return (
          <div key={i} className="cond-row">
            <select value={c.attr} onChange={e => setCond(i, 'attr', e.target.value)} aria-label="Atribut">{ATTRIBUTES.map(a => <option key={a.attr} value={a.attr}>{a.label}</option>)}</select>
            <select value={c.op} onChange={e => setCond(i, 'op', e.target.value)} aria-label="Operator">{OPERATORS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            {def?.options && ['eq', 'neq'].includes(c.op)
              ? <select value={c.value} onChange={e => setCond(i, 'value', e.target.value)} aria-label="Nilai"><option value="">—</option>{def.options.map(o => <option key={o}>{o}</option>)}</select>
              : <input value={c.value} onChange={e => setCond(i, 'value', e.target.value)} placeholder="Nilai" aria-label="Nilai" />}
            <button className="btn sm" disabled={f.conditions.length === 1} onClick={() => setF(x => ({ ...x, conditions: x.conditions.filter((_, j) => j !== i) }))} aria-label="Hapus kondisi"><Trash2 size={14} /></button>
          </div>
        );
      })}
      <button className="btn sm" onClick={() => setF(x => ({ ...x, conditions: [...x.conditions, { attr: 'env.hour', op: 'not_between', value: '7-16' }] }))}><Plus size={14} /> Kondisi</button>
      <label className="row" style={{ fontWeight: 400, marginTop: 12 }}><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Aktifkan sekarang</label>
      <p className="muted small">Uji dahulu dengan Simulator sebelum mengaktifkan. Golongan sistem (Administrator) tidak terkena kebijakan ini.</p>
    </Modal>
  );
}

function Simulator({ menus }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [users, setUsers] = useState([]);
  const [f, setF] = useState({ user_id: '', method: 'PASSWORD', datetime: '', ip: '' });
  const [res, setRes] = useState(null);
  useEffect(() => { const t = setTimeout(() => api(`/api/access/users?q=${encodeURIComponent(q)}`).then(setUsers).catch(() => {}), 250); return () => clearTimeout(t); }, [q]);
  const byCode = useMemo(() => Object.fromEntries(menus.map(m => [m.code, m])), [menus]);
  async function run() {
    try { setRes(await api('/api/access/simulate', 'POST', f)); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const rows = res ? Object.entries(res.effective).filter(([c, p]) => !byCode[c]?.is_public && (p.read || p.reasons.some(r => r.startsWith('ABAC') || r.startsWith('Override')))) : [];
  return (
    <section className="card" style={{ marginTop: 18 }}>
      <h3 className="row"><FlaskConical size={18} /> Simulator akses</h3>
      <p className="muted small">Hitung hak efektif seorang user untuk konteks tertentu tanpa perlu login sebagai user tersebut.</p>
      <div className="form-grid">
        <div><label htmlFor="sq">Cari user</label><input id="sq" value={q} onChange={e => setQ(e.target.value)} placeholder="nama / username" /></div>
        <div><label htmlFor="su">User</label><select id="su" value={f.user_id} onChange={e => setF({ ...f, user_id: e.target.value })}>
          <option value="">— pilih —</option>{users.map(u => <option key={u.id} value={u.id}>{u.nama} · {u.group_nama}</option>)}</select></div>
        <div><label htmlFor="sm">Metode login</label><select id="sm" value={f.method} onChange={e => setF({ ...f, method: e.target.value })}><option>PASSWORD</option><option>PASSKEY</option></select></div>
        <div><label htmlFor="sd">Waktu (WIB)</label><input id="sd" type="datetime-local" value={f.datetime} onChange={e => setF({ ...f, datetime: e.target.value })} /></div>
        <div><label htmlFor="si">IP</label><input id="si" value={f.ip} onChange={e => setF({ ...f, ip: e.target.value })} placeholder="opsional" /></div>
      </div>
      <button className="btn primary" style={{ marginTop: 12 }} disabled={!f.user_id} onClick={run}>Jalankan simulasi</button>
      {res && (<>
        <p className="small" style={{ marginTop: 12 }}>Atribut: {Object.entries(res.attrs).map(([k, v]) => <code key={k} style={{ marginRight: 8 }}>{k}={Array.isArray(v) ? `[${v.join(',')}]` : String(v)}</code>)}</p>
        <div className="tbl-wrap"><table className="matrix">
          <thead><tr><th>Menu</th><th>Hasil</th><th>Alasan</th></tr></thead>
          <tbody>{rows.length ? rows.map(([c, p]) => (
            <tr key={c}><td>{byCode[c]?.label || c}<div className="muted small">{c}</div></td>
              <td><span className={`perm ${p.write ? 'rw' : p.read ? 'r' : 'none'}`}>{p.write ? 'RW' : p.read ? 'R' : '—'}</span></td>
              <td className="small wrap"><span>{p.reasons.join(' → ')}</span></td></tr>
          )) : <tr><td colSpan={3} className="muted">User ini tidak memiliki akses menu (selain menu umum).</td></tr>}</tbody>
        </table></div>
      </>)}
    </section>
  );
}
