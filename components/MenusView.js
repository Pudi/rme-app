'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/client';
import { Badge, Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';
import { flattenMenus } from './AccessView';
import Icon, { ICON_NAMES } from './Icon';
import Notice from './Notice';

const CODE = 'master.iam.menus';
const KIND = { SECTION: 'Section', GROUP: 'Domain / grup', PAGE: 'Halaman (fitur)' };
const STATUS = { ACTIVE: ['ok', 'Aktif'], PLANNED: ['warn', 'Rencana'], HIDDEN: ['gray', 'Tersembunyi'] };

/* Manajemen Menu: daftar fitur/domain yang bisa terus ditambah.
   Menu baru langsung muncul di sidebar (bagi yang berhak) dan di matriks Hak Akses Menu. */
export default function MenusView() {
  const toast = useToast();
  const router = useRouter();
  const { write: canWrite } = useCan(CODE);
  const [menus, setMenus] = useState(null);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(null);
  const load = useCallback(() => api('/api/menus').then(setMenus).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const rows = useMemo(() => (menus ? flattenMenus(menus) : []), [menus]);
  const done = msg => { toast(msg); load(); router.refresh(); }; // refresh sidebar

  return (
    <>
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Manajemen Menu</h2>
          <div className="muted small">Struktur menu & domain RME. Fitur baru didaftarkan di sini (status Rencana) agar hak aksesnya bisa diatur sejak awal.</div></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setAdding({ parent_code: 'master', kind: 'GROUP' })}><Plus size={16} /> Domain Master baru</button>}</div>
      </div>
      <div className="card tbl-wrap">
        <table className="matrix">
          <thead><tr><th>Menu</th><th>Jenis</th><th>Status</th><th>Kode / path</th><th></th></tr></thead>
          <tbody>
            {rows.map(m => {
              const [k, l] = STATUS[m.status];
              return (
                <tr key={m.code} className={m.kind === 'SECTION' ? 'sec-row' : m.kind === 'GROUP' ? 'grp-row' : ''}>
                  <td style={{ paddingLeft: 10 + m.depth * 18 }}><span className="lbl">{m.kind !== 'SECTION' && <Icon name={m.icon || 'Folder'} />} {m.label}{m.is_public && <Badge kind="gray">Semua user</Badge>}</span></td>
                  <td className="small">{KIND[m.kind]}</td>
                  <td><Badge kind={k}>{l}</Badge></td>
                  <td className="small"><code>{m.code}</code>{m.kind === 'PAGE' && <div className="muted">{m.path || `/m/${m.code}`}</div>}</td>
                  <td className="actions">{canWrite && <span className="row" style={{ justifyContent: 'flex-end' }}>
                    {m.kind !== 'PAGE' && <button className="btn sm" onClick={() => setAdding({ parent_code: m.code, kind: m.kind === 'SECTION' ? 'GROUP' : 'PAGE' })}><Plus size={14} /> Sub</button>}
                    <button className="btn sm" onClick={() => setEditing(m)}>Ubah</button></span>}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {adding && <MenuForm parentOptions={rows.filter(r => r.kind !== 'PAGE')} initial={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); done('Menu ditambahkan'); }} />}
      {editing && <MenuForm menu={editing} onClose={() => setEditing(null)} onSaved={msg => { setEditing(null); done(msg || 'Menu disimpan'); }} />}
    </>
  );
}

function MenuForm({ menu, initial, parentOptions = [], onClose, onSaved }) {
  const toast = useToast();
  const isNew = !menu;
  const [f, setF] = useState(menu ? { ...menu, path: menu.path || '', icon: menu.icon || '', doc_ref: menu.doc_ref || '' }
    : { parent_code: initial.parent_code, segment: '', label: '', kind: initial.kind, status: 'PLANNED', path: '', icon: 'Circle', description: '', doc_ref: '' });
  const set = k => e => setF({ ...f, [k]: e.target.value });
  async function save() {
    try {
      if (isNew) await api('/api/menus', 'POST', f);
      else await api(`/api/menus/${encodeURIComponent(menu.code)}`, 'PUT', f);
      onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
  }
  async function remove() {
    if (!confirm(`Hapus menu ${menu.code}? Hak akses yang terkait ikut terhapus.`)) return;
    try { await api(`/api/menus/${encodeURIComponent(menu.code)}`, 'DELETE'); onSaved('Menu dihapus'); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={isNew ? 'Tambah menu' : `Ubah menu: ${menu.code}`} onClose={onClose}
      footer={<>{!isNew && !menu.is_system && <button className="btn danger" onClick={remove}>Hapus</button>}<button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      {isNew && <div className="form-grid">
        <div><label htmlFor="mp">Induk</label><select id="mp" value={f.parent_code} onChange={set('parent_code')}>
          {parentOptions.map(p => <option key={p.code} value={p.code}>{' '.repeat(p.depth * 3)}{p.label}</option>)}</select></div>
        <div><label htmlFor="mk">Jenis</label><select id="mk" value={f.kind} onChange={set('kind')}><option value="GROUP">Domain / grup</option><option value="PAGE">Halaman (fitur)</option></select></div>
        <div><label htmlFor="ms">Segmen kode</label><input id="ms" value={f.segment} onChange={set('segment')} placeholder="mis. icdo" />
          <div className="muted small">Kode: <code>{f.parent_code}.{f.segment || '…'}</code></div></div>
      </div>}
      <div className="form-grid">
        <div><label htmlFor="ml">Label</label><input id="ml" value={f.label} onChange={set('label')} /></div>
        <div><label htmlFor="mst">Status</label><select id="mst" value={f.status} onChange={set('status')}>
          <option value="PLANNED">Rencana (halaman pengembangan)</option><option value="ACTIVE">Aktif</option><option value="HIDDEN">Tersembunyi</option></select></div>
        <div><label htmlFor="mi">Ikon</label>
          <div className="row" style={{ flexWrap: 'nowrap' }}><Icon name={f.icon} size={20} />
            <select id="mi" value={f.icon || ''} onChange={set('icon')}>{ICON_NAMES.map(n => <option key={n}>{n}</option>)}</select></div></div>
        {(f.kind === 'PAGE') && <div><label htmlFor="mpa">Path halaman</label>
          <input id="mpa" value={f.path} onChange={set('path')} disabled={!isNew && menu.is_system} placeholder="kosong = halaman rencana otomatis" /></div>}
        {!isNew && <div><label htmlFor="mo">Urutan</label><input id="mo" type="number" value={f.sort_order} onChange={set('sort_order')} /></div>}
      </div>
      <label htmlFor="md">Deskripsi</label><input id="md" value={f.description} onChange={set('description')} placeholder="Ringkasan fungsi / ruang lingkup" />
      <label htmlFor="mdr">Acuan dokumen</label><input id="mdr" value={f.doc_ref} onChange={set('doc_ref')} placeholder="mis. Kajian Awal CTS & Master Terminologi RME" />
      {!isNew && menu.is_system && <div style={{ marginTop: 10 }}><Notice type="info" message="Menu bawaan: kode dan path tidak dapat diubah atau dihapus, tetapi label, ikon, status, dan urutan bisa disesuaikan." /></div>}
    </Modal>
  );
}
