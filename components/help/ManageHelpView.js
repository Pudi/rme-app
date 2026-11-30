'use client';
import { useCallback, useEffect, useState } from 'react';
import { Plus } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import Markdown from '../Markdown';

const ST = { published: 'ok', draft: 'warn', archived: 'gray' };

// Kelola Panduan & FAQ — setiap suntingan dicatat sebagai revisi versi aplikasi saat ini
export default function ManageHelpView() {
  const toast = useToast();
  const { write } = useCan('master.help.articles');
  const [d, setD] = useState(null);
  const [kind, setKind] = useState('');
  const [edit, setEdit] = useState(null);
  const load = useCallback(() => api('/api/help/manage').then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  if (!d) return <p className="muted">Memuat…</p>;
  const rows = d.items.filter(a => !kind || a.kind === kind);
  return (
    <>
      <div className="top"><div><h2 style={{ margin: 0 }}>Kelola Panduan & FAQ</h2><div className="muted small">Versi aplikasi saat ini <b>v{d.version}</b>. Suntingan dicatat sebagai revisi versi ini; artikel bawaan yang disunting tidak ditimpa rilis berikutnya.</div></div>
        <div className="row"><ReadOnlyBadge code="master.help.articles" />{write && <button className="btn primary" onClick={() => setEdit({ kind: kind || 'GUIDE' })}><Plus size={16} /> Artikel baru</button>}</div></div>
      <div className="toolbar"><select value={kind} onChange={e => setKind(e.target.value)} aria-label="Jenis"><option value="">Panduan & FAQ</option><option value="GUIDE">Panduan</option><option value="FAQ">FAQ</option></select></div>
      <div className="card tbl-wrap cards">
        <table>
          <thead><tr><th>Judul</th><th>Jenis</th><th>Kategori</th><th>Menu terkait</th><th>Versi</th><th>Status</th><th></th></tr></thead>
          <tbody>{rows.map(a => (
            <tr key={a.id}>
              <td className="main-cell"><b>{a.title}</b><div className="muted small">{a.slug}{a.is_builtin ? ' · bawaan' : ''}{a.edited_by_nama ? ` · disunting ${a.edited_by_nama}` : ''}</div></td>
              <td data-label="Jenis">{a.kind === 'GUIDE' ? 'Panduan' : 'FAQ'}</td>
              <td data-label="Kategori" className="small">{a.category}</td>
              <td data-label="Menu" className="small">{a.menu_label || 'Semua user'}</td>
              <td data-label="Versi" className="small">sejak v{a.since_version}<div className="muted">diperbarui v{a.updated_version}</div></td>
              <td data-label="Status"><Badge kind={ST[a.status]}>{a.status}</Badge></td>
              <td className="actions">{write && <button className="btn sm" onClick={() => setEdit(a)}>Ubah</button>}</td>
            </tr>))}</tbody>
        </table>
      </div>
      {edit && <ArticleForm a={edit} menus={d.menus} version={d.version} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); load(); }} />}
    </>
  );
}

function ArticleForm({ a, menus, version, onClose, onSaved }) {
  const toast = useToast();
  const isNew = !a.id;
  const [f, setF] = useState({ slug: a.slug || '', kind: a.kind || 'GUIDE', category: a.category || 'Umum', title: a.title || '', body: a.body || '',
    menu_code: a.menu_code || '', status: a.status || 'draft', note: '' });
  const [preview, setPreview] = useState(false);
  const set = k => e => setF({ ...f, [k]: e.target.value });
  async function save() {
    try { isNew ? await api('/api/help/manage', 'POST', f) : await api(`/api/help/manage/${a.id}`, 'PUT', f); toast('Artikel disimpan', `Revisi v${version}`); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function remove() {
    if (!confirm('Hapus artikel ini?')) return;
    try { await api(`/api/help/manage/${a.id}`, 'DELETE'); onSaved(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  return (
    <Modal title={isNew ? 'Artikel baru' : `Ubah: ${a.title}`} onClose={onClose}
      footer={<>{!isNew && !a.is_builtin && <button className="btn danger" onClick={remove}>Hapus</button>}<button className="btn" onClick={() => setPreview(p => !p)}>{preview ? 'Sunting' : 'Pratinjau'}</button><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      {preview ? <div className="card"><h3>{f.title}</h3><Markdown text={f.body} /></div> : <>
        <div className="form-grid">
          {isNew && <div><label htmlFor="hs">Slug</label><input id="hs" value={f.slug} onChange={set('slug')} placeholder="mis. cara-membuat-resep" /></div>}
          <div><label htmlFor="hk">Jenis</label><select id="hk" value={f.kind} onChange={set('kind')} disabled={!isNew}><option value="GUIDE">Panduan</option><option value="FAQ">FAQ</option></select></div>
          <div><label htmlFor="hc">Kategori</label><input id="hc" value={f.category} onChange={set('category')} /></div>
          <div><label htmlFor="hm">Menu terkait (pembatas akses)</label><select id="hm" value={f.menu_code} onChange={set('menu_code')}><option value="">Semua user</option>{menus.map(m => <option key={m.code} value={m.code}>{m.label} ({m.code})</option>)}</select></div>
          <div><label htmlFor="hst">Status</label><select id="hst" value={f.status} onChange={set('status')}><option value="draft">Draft</option><option value="published">Terbit</option>{!isNew && <option value="archived">Arsip</option>}</select></div>
        </div>
        <label htmlFor="ht">Judul / pertanyaan</label><input id="ht" value={f.title} onChange={set('title')} />
        <label htmlFor="hb">Isi (Markdown: ## judul, - daftar, **tebal**, `kode`, [teks](/path))</label>
        <textarea id="hb" rows={12} value={f.body} onChange={set('body')} style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13 }} />
        {!isNew && <><label htmlFor="hn">Catatan revisi</label><input id="hn" value={f.note} onChange={set('note')} placeholder={`mis. Disesuaikan dengan fitur v${version}`} /></>}
        {!isNew && <p className="muted small">Terakhir diubah {fmtTime(a.updated_at)} · sejak v{a.since_version}, diperbarui v{a.updated_version}</p>}
      </>}
    </Modal>
  );
}
