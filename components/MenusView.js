'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, ChevronsDownUp, ChevronsUpDown, EyeOff, Globe, Hammer, LayoutGrid, Link2, Lock, Pencil, Plus, Search, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { api } from '@/lib/client';
import { Modal, useToast } from './ui';
import { nf } from './cts/hubkit';
import { useCan, ReadOnlyBadge } from './Shell';
import { flattenMenus } from './AccessView';
import Icon, { ICON_NAMES } from './Icon';
import Notice from './Notice';

const CODE = 'master.iam.menus';
const KIND = { SECTION: 'Section', GROUP: 'Domain / grup', PAGE: 'Halaman (fitur)' };
const STATUS = { ACTIVE: ['ok', 'Aktif'], PLANNED: ['warn', 'Rencana'], HIDDEN: ['gray', 'Tersembunyi'] };
const ST_F = [['', 'Semua'], ['ACTIVE', 'Aktif'], ['PLANNED', 'Rencana'], ['HIDDEN', 'Tersembunyi']];

/* Manajemen Menu: daftar fitur/domain yang bisa terus ditambah.
   Menu baru langsung muncul di sidebar (bagi yang berhak) dan di matriks Hak Akses Menu.
   Tampilan pohon: Section → kartu, Domain → baris yang bisa dilipat, Halaman → baris fitur. */
export default function MenusView() {
  const toast = useToast();
  const router = useRouter();
  const { write: canWrite } = useCan(CODE);
  const [menus, setMenus] = useState(null);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(null);
  const [q, setQ] = useState('');
  const [st, setSt] = useState('');
  const [closed, setClosed] = useState(() => new Set());
  const load = useCallback(() => api('/api/menus').then(setMenus).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const rows = useMemo(() => (menus ? flattenMenus(menus) : []), [menus]);
  const done = msg => { toast(msg); load(); router.refresh(); }; // refresh sidebar

  const stats = useMemo(() => {
    const c = { page: 0, ACTIVE: 0, PLANNED: 0, HIDDEN: 0, group: 0, pub: 0 };
    rows.forEach(r => { if (r.kind === 'PAGE') { c.page++; c[r.status]++; if (r.is_public) c.pub++; } else if (r.kind === 'GROUP') c.group++; });
    return c;
  }, [rows]);
  // baris yang lolos filter + seluruh leluhurnya (agar konteks pohon tetap terlihat)
  const visible = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term && !st) return null;
    const keep = new Set();
    rows.forEach(r => {
      const hit = (!term || `${r.label} ${r.code} ${r.path || ''} ${r.description || ''}`.toLowerCase().includes(term)) && (!st || (r.kind === 'PAGE' && r.status === st));
      if (!hit) return;
      keep.add(r.code); let p = r.parent_code; while (p) { keep.add(p); p = rows.find(x => x.code === p)?.parent_code; }
      if (term && r.kind !== 'PAGE' && !st) rows.forEach(x => x.code.startsWith(`${r.code}.`) && keep.add(x.code));
    });
    return keep;
  }, [rows, q, st]);
  const childCount = useMemo(() => {
    const m = {};
    rows.forEach(r => { if (r.kind !== 'PAGE') return; let p = r.parent_code; while (p) { (m[p] ||= { n: 0, a: 0 }).n++; if (r.status === 'ACTIVE') m[p].a++; p = rows.find(x => x.code === p)?.parent_code; } });
    return m;
  }, [rows]);
  const filtering = !!visible;
  const isHidden = r => { // tersembunyi bila leluhur GROUP dilipat (kecuali sedang mencari)
    if (filtering) return !visible.has(r.code);
    let p = r.parent_code; while (p) { if (closed.has(p)) return true; p = rows.find(x => x.code === p)?.parent_code; } return false;
  };
  const toggle = code => setClosed(s => { const n = new Set(s); n.has(code) ? n.delete(code) : n.add(code); return n; });
  const groups = rows.filter(r => r.kind === 'GROUP');
  const allClosed = groups.length > 0 && groups.every(g => closed.has(g.code));

  // kelompokkan per SECTION
  const sections = [];
  rows.forEach(r => { if (r.kind === 'SECTION' || !sections.length) sections.push({ sec: r.kind === 'SECTION' ? r : null, items: [] }); if (r.kind !== 'SECTION') sections.at(-1).items.push(r); });

  return (
    <div className="mm">
      <header className="um-head">
        <div><h2>Manajemen Menu</h2><p className="muted small">Struktur menu & domain RME. Daftarkan fitur baru di sini (status Rencana) agar hak aksesnya bisa diatur sejak awal.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} />{canWrite && <button className="btn primary" onClick={() => setAdding({ parent_code: 'master', kind: 'GROUP' })}><Plus size={16} /> Domain Master baru</button>}</div>
      </header>

      <section className="um-kpi mm-kpi" aria-label="Ringkasan menu">
        {[['', LayoutGrid, 'Halaman', stats.page, `${nf(stats.group)} domain/grup`, 'all'],
          ['ACTIVE', CheckCircle2, 'Aktif', stats.ACTIVE, `${stats.page ? Math.round(stats.ACTIVE / stats.page * 100) : 0}% sudah berjalan`, 'ok'],
          ['PLANNED', Hammer, 'Rencana', stats.PLANNED, 'halaman pengembangan', 'warn'],
          ['HIDDEN', EyeOff, 'Tersembunyi', stats.HIDDEN, `${nf(stats.pub)} terbuka untuk semua`, 'gray']].map(([k, I, l, v, sub, tone], i) => (
          <button key={l} type="button" className={`um-k t-${tone}${st === k && k ? ' on' : ''}`} style={{ '--i': i }} onClick={() => setSt(st === k ? '' : k)} aria-pressed={st === k}>
            <span className="um-k-ico"><I size={18} aria-hidden="true" /></span><b>{menus ? nf(v) : '…'}</b><span>{l}</span><small>{sub}</small>
          </button>))}
      </section>

      <div className="um-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input placeholder="Cari label, kode, atau path menu…" value={q} onChange={e => setQ(e.target.value)} aria-label="Cari menu" />
          {q && <button type="button" className="icon-btn" onClick={() => setQ('')} aria-label="Hapus pencarian"><X size={16} /></button>}</div>
        <div className="um-filters">
          <div className="seg" role="tablist" aria-label="Status">{ST_F.map(([k, l]) => (
            <button key={k} role="tab" aria-selected={st === k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}<em> {nf(k ? stats[k] : stats.page)}</em></button>))}</div>
          {!filtering && <button type="button" className="btn sm" onClick={() => setClosed(allClosed ? new Set() : new Set(groups.map(g => g.code)))}>
            {allClosed ? <><ChevronsUpDown size={14} /> Buka semua</> : <><ChevronsDownUp size={14} /> Lipat semua</>}</button>}
        </div>
      </div>

      {menus === null && <div className="card um-empty">Memuat…</div>}
      {menus && filtering && visible.size === 0 && <div className="card um-empty"><Search size={28} aria-hidden="true" /><b>Tidak ada menu yang cocok</b><span className="muted small">Ubah kata kunci atau filter status.</span></div>}
      {sections.map(({ sec, items }) => {
        if (sec && isHidden(sec)) return null;
        const vis = items.filter(r => !isHidden(r));
        if (filtering && !vis.length) return null;
        const cc = sec ? childCount[sec.code] : null;
        return (
          <section key={sec?.code || 'root'} className="card mm-sec">
            {sec && <header className="mm-sec-h">
              <div><b>{sec.label}</b><span className="muted small">{cc ? `${nf(cc.a)}/${nf(cc.n)} halaman aktif` : 'Belum ada halaman'}</span></div>
              <div className="mm-sec-a">
                {cc && <span className="mm-bar" aria-hidden="true"><i style={{ width: `${(cc.a / cc.n) * 100}%` }} /></span>}
                {canWrite && <button className="icon-btn" title="Tambah domain di section ini" aria-label={`Tambah domain di ${sec.label}`} onClick={() => setAdding({ parent_code: sec.code, kind: 'GROUP' })}><Plus size={16} /></button>}
                {canWrite && <button className="icon-btn" title="Ubah section" aria-label={`Ubah ${sec.label}`} onClick={() => setEditing(sec)}><Pencil size={15} /></button>}
              </div>
            </header>}
            <ul className="mm-tree">
              {vis.map(m => {
                const [k, l] = STATUS[m.status];
                const isGrp = m.kind === 'GROUP'; const open = filtering || !closed.has(m.code);
                const c = childCount[m.code];
                return (
                  <li key={m.code} className={`mm-row ${isGrp ? 'is-grp' : 'is-page'} s-${m.status.toLowerCase()}`} style={{ '--d': Math.max(0, m.depth - 1) }}>
                    {isGrp ? <button type="button" className="mm-tg" onClick={() => toggle(m.code)} aria-expanded={open} aria-label={`${open ? 'Lipat' : 'Buka'} ${m.label}`} disabled={filtering}>
                      <ChevronRight size={16} className={open ? 'rot' : ''} /></button> : <span className="mm-tg" aria-hidden="true" />}
                    <span className={`mm-ico${isGrp ? ' g' : ''}`}><Icon name={m.icon || (isGrp ? 'Folder' : 'Circle')} size={isGrp ? 18 : 16} /></span>
                    <div className="mm-main">
                      <div className="mm-title"><b>{m.label}</b>
                        {isGrp ? <span className="mm-count">{c ? `${nf(c.n)} halaman` : 'kosong'}</span> : <span className={`um-pill mm-st t-${k}`}>{l}</span>}
                        {m.is_public && <span className="um-pill p-info"><Globe size={11} /> Semua user</span>}
                        {m.status === 'HIDDEN' && isGrp && <span className="um-pill p-nonaktif">Tersembunyi</span>}
                      </div>
                      {m.description && <div className="mm-desc muted small">{m.description}</div>}
                      <div className="mm-meta"><code>{m.code}</code>{m.kind === 'PAGE' && <span className="mm-path"><Link2 size={11} aria-hidden="true" />{m.path || `/m/${m.code}`}</span>}{m.is_system && <span className="mm-sys" title="Menu bawaan sistem"><Lock size={11} /> bawaan</span>}</div>
                    </div>
                    {canWrite && <div className="mm-act">
                      {isGrp && <button className="btn sm" onClick={() => setAdding({ parent_code: m.code, kind: 'PAGE' })} title="Tambah halaman/sub-domain"><Plus size={14} /> Sub</button>}
                      <button className="icon-btn" onClick={() => setEditing(m)} title="Ubah menu" aria-label={`Ubah ${m.label}`}><Pencil size={15} /></button>
                    </div>}
                  </li>);
              })}
            </ul>
          </section>);
      })}
      {adding && <MenuForm parentOptions={rows.filter(r => r.kind !== 'PAGE')} initial={adding} onClose={() => setAdding(null)} onSaved={() => { setAdding(null); done('Menu ditambahkan'); }} />}
      {editing && <MenuForm menu={editing} onClose={() => setEditing(null)} onSaved={msg => { setEditing(null); done(msg || 'Menu disimpan'); }} />}
    </div>
  );
}

/* Pemilih ikon: kisi ikon dengan pencarian (lebih mudah daripada daftar nama) */
function IconPicker({ value, onChange }) {
  const [open, setOpen] = useState(false); const [t, setT] = useState('');
  const list = ICON_NAMES.filter(n => n.toLowerCase().includes(t.toLowerCase()));
  return (
    <div className="mm-ip">
      <button type="button" className="mm-ip-btn" onClick={() => setOpen(!open)} aria-expanded={open}><span className="mm-ico"><Icon name={value} size={18} /></span><span>{value || 'Pilih ikon'}</span><ChevronDown size={15} /></button>
      {open && <div className="mm-ip-pop">
        <input autoFocus placeholder="Cari ikon…" value={t} onChange={e => setT(e.target.value)} aria-label="Cari ikon" />
        <div className="mm-ip-grid">{list.map(n => <button type="button" key={n} title={n} className={n === value ? 'on' : ''} onClick={() => { onChange(n); setOpen(false); }}><Icon name={n} size={18} /></button>)}
          {!list.length && <span className="muted small">Tidak ada ikon</span>}</div>
      </div>}
    </div>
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
    <Modal title={isNew ? 'Tambah menu' : 'Ubah menu'} onClose={onClose}
      footer={<>{!isNew && !menu.is_system && <button className="btn danger" onClick={remove}>Hapus</button>}<button className="btn" onClick={onClose}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
      <div className="mm-prev" aria-label="Pratinjau di sidebar"><span className="mm-ico"><Icon name={f.icon || 'Circle'} size={18} /></span>
        <div><b>{f.label || 'Label menu'}</b><code className="muted small">{isNew ? `${f.parent_code}.${f.segment || '…'}` : menu.code}</code></div>
        <span className={`um-pill mm-st t-${STATUS[f.status]?.[0] || 'gray'}`}>{STATUS[f.status]?.[1] || f.kind}</span></div>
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
        <div><label>Ikon</label><IconPicker value={f.icon} onChange={v => setF({ ...f, icon: v })} /></div>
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
