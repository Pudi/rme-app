'use client';
import { useState } from 'react';
import { BadgeCheck, BookOpen, CircleAlert, Pencil, Plus } from 'lucide-react';
import { api, fmtDate } from '@/lib/client';
import { Badge, Modal, useToast } from '../ui';
import { KIND } from './common';

/* Kategori & subkategori SDKI (blueprint 6.4): hierarki, kode, urutan, status, verifikasi */
export function ClassificationTab({ meta, onChange }) {
  const toast = useToast();
  const [edit, setEdit] = useState(null);
  const can = meta.can.author;
  async function save() {
    try { await api('/api/nursing/classification', edit.id ? 'PUT' : 'POST', edit); toast('Klasifikasi tersimpan'); setEdit(null); onChange(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const unverified = meta.categories.filter(c => !c.verified).length + meta.subcategories.filter(s => !s.verified).length;
  return (
    <section>
      {unverified > 0 && <div className="nc-callout warn"><CircleAlert size={16} aria-hidden="true" /> <span><b>{unverified} klasifikasi belum terverifikasi.</b> Klasifikasi awal disediakan sebagai draft dan wajib dicocokkan Komite Keperawatan dengan edisi SDKI resmi RS, lalu ditandai terverifikasi.</span></div>}
      <div className="row between" style={{ margin: '4px 0 12px' }}><span className="muted small">{meta.categories.length} kategori · {meta.subcategories.length} subkategori. Subkategori hanya dapat dipilih di bawah kategori induknya.</span>
        {can && <button className="btn sm primary" onClick={() => setEdit({ type: 'cat', code: '', name: '', sort_order: (meta.categories.length + 1) * 10 })}><Plus size={14} /> Kategori</button>}</div>
      <div className="nc-class-grid">
        {meta.categories.map(c => (
          <article key={c.id} className={`nc-class${c.status === 'inactive' ? ' off' : ''}`}>
            <header><div><code className="nc-code">{c.code}</code> <b>{c.name}</b></div>
              <div className="row" style={{ gap: 4 }}>{c.verified ? <span className="nc-ok"><BadgeCheck size={14} /> terverifikasi</span> : <span className="nc-warn-t">belum diverifikasi</span>}
                {can && <button className="icon-btn" aria-label={`Ubah ${c.name}`} onClick={() => setEdit({ ...c, type: 'cat' })}><Pencil size={15} /></button>}</div></header>
            <ul>{meta.subcategories.filter(s => Number(s.category_id) === Number(c.id)).map(s => (
              <li key={s.id} className={s.status === 'inactive' ? 'off' : ''}><span><code>{s.code}</code> {s.name}</span>
                <span className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>{s.n_used > 0 && <span className="muted small">{s.n_used} diagnosis</span>}{s.verified ? <BadgeCheck size={14} className="nc-ok" aria-label="terverifikasi" /> : null}
                  {can && <button className="icon-btn" aria-label={`Ubah ${s.name}`} onClick={() => setEdit({ ...s, type: 'sub' })}><Pencil size={14} /></button>}</span></li>))}</ul>
            {can && <button className="btn-ghost nc-add" onClick={() => setEdit({ type: 'sub', category_id: c.id, code: '', name: '', sort_order: 99 })}><Plus size={14} /> Subkategori</button>}
          </article>))}
      </div>
      {edit && <Modal title={`${edit.id ? 'Ubah' : 'Tambah'} ${edit.type === 'sub' ? 'subkategori' : 'kategori'}`} onClose={() => setEdit(null)}
        footer={<><button className="btn" onClick={() => setEdit(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
        <div className="rg-form">
          <div className="rg-field"><label htmlFor="cl-code">Kode</label><input id="cl-code" value={edit.code} disabled={!!edit.id} onChange={e => setEdit({ ...edit, code: e.target.value.toUpperCase() })} /></div>
          <div className="rg-field"><label htmlFor="cl-name">Nama</label><input id="cl-name" value={edit.name} onChange={e => setEdit({ ...edit, name: e.target.value })} /></div>
          {edit.type === 'sub' && <div className="rg-field"><label htmlFor="cl-par">Kategori induk</label><select id="cl-par" value={edit.category_id} onChange={e => setEdit({ ...edit, category_id: e.target.value })}>{meta.categories.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>}
          <div className="rg-field"><label htmlFor="cl-ord">Urutan tampil</label><input id="cl-ord" type="number" value={edit.sort_order} onChange={e => setEdit({ ...edit, sort_order: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="cl-st">Status</label><select id="cl-st" value={edit.status || 'active'} onChange={e => setEdit({ ...edit, status: e.target.value })}><option value="active">Aktif</option><option value="inactive">Nonaktif</option></select></div>
        </div>
        <label className="rg-check"><input type="checkbox" checked={!!edit.verified} onChange={e => setEdit({ ...edit, verified: e.target.checked })} /> Sudah dicocokkan dengan edisi SDKI resmi (terverifikasi)</label>
      </Modal>}
    </section>
  );
}

/* Versi standar & sumber referensi — satu versi aktif per terminologi; versi lama tetap tersimpan */
export function StandardsTab({ meta, onChange }) {
  const toast = useToast();
  const [form, setForm] = useState(null);
  const can = meta.can.author;
  async function save() {
    try { await api('/api/nursing/standards', form.id ? 'PUT' : 'POST', form); toast('Tersimpan'); setForm(null); onChange(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function setStatus(v, status) {
    if (status === 'active' && !confirm(`Aktifkan ${v.label}? Versi aktif ${v.terminology} sebelumnya menjadi tidak berlaku untuk entri baru (histori tetap).`)) return;
    try { await api('/api/nursing/standards', 'PUT', { id: v.id, status }); onChange(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const ST = { draft: ['gray', 'Draft'], active: ['ok', 'Aktif'], retired: ['', 'Tidak berlaku'] };
  return (
    <section className="nc-std">
      <div className="nc-std-col">
        <div className="row between"><h3>Versi standar</h3>{can && <button className="btn sm primary" onClick={() => setForm({ type: 'version', terminology: 'SDKI', label: '', source_id: meta.sources[0]?.id || '' })}><Plus size={14} /> Versi</button>}</div>
        {['SDKI', 'SLKI', 'SIKI'].map(k => (
          <div key={k} className={`nc-std-group ${KIND[k].cls}`}>
            <h4>{k} — {KIND[k].long}</h4>
            {!meta.versions.some(v => v.terminology === k) && <p className="muted small">Belum ada versi.</p>}
            {meta.versions.filter(v => v.terminology === k).map(v => (
              <div key={v.id} className="nc-std-row">
                <div><b>{v.label}</b> <Badge kind={ST[v.status][0]}>{ST[v.status][1]}</Badge>
                  <div className="muted small">{v.source_title || 'tanpa sumber'}{v.effective_date ? ` · berlaku ${fmtDate(v.effective_date)}` : ''} · {v.n_terms} entri</div></div>
                {can && <div className="row" style={{ gap: 4 }}>
                  {v.status !== 'active' && <button className="btn sm" onClick={() => setStatus(v, 'active')}>Aktifkan</button>}
                  {v.status === 'active' && <button className="btn sm" onClick={() => setStatus(v, 'retired')}>Pensiunkan</button>}
                  <button className="icon-btn" aria-label={`Ubah ${v.label}`} onClick={() => setForm({ ...v, type: 'version', effective_date: v.effective_date?.slice(0, 10) || '' })}><Pencil size={15} /></button></div>}
              </div>))}
          </div>))}
      </div>
      <div className="nc-std-col">
        <div className="row between"><h3>Sumber referensi</h3>{can && <button className="btn sm primary" onClick={() => setForm({ type: 'source', title: '' })}><Plus size={14} /> Sumber</button>}</div>
        {!meta.sources.length && <p className="muted small">Belum ada sumber. Catat buku/pedoman resmi beserta izin penggunaannya.</p>}
        {meta.sources.map(s => (
          <div key={s.id} className={`nc-src${s.is_active ? '' : ' off'}`}><BookOpen size={18} aria-hidden="true" />
            <div style={{ flex: 1 }}><b>{s.title}</b><div className="muted small">{[s.publisher, s.edition && `edisi ${s.edition}`, s.year].filter(Boolean).join(' · ')}</div>
              {s.license_note && <div className="small">Izin: {s.license_note}</div>}</div>
            {can && <button className="icon-btn" aria-label={`Ubah ${s.title}`} onClick={() => setForm({ ...s, type: 'source' })}><Pencil size={15} /></button>}</div>))}
      </div>
      {form && <Modal title={form.type === 'source' ? (form.id ? 'Ubah sumber' : 'Sumber referensi baru') : (form.id ? 'Ubah versi' : 'Versi standar baru')} onClose={() => setForm(null)}
        footer={<><button className="btn" onClick={() => setForm(null)}>Batal</button><button className="btn primary" onClick={save}>Simpan</button></>}>
        {form.type === 'source' ? <div className="rg-form">
          <div className="rg-field wide"><label htmlFor="s-t">Judul</label><input id="s-t" value={form.title} onChange={e => setForm({ ...form, title: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="s-p">Penerbit</label><input id="s-p" value={form.publisher || ''} onChange={e => setForm({ ...form, publisher: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="s-e">Edisi</label><input id="s-e" value={form.edition || ''} onChange={e => setForm({ ...form, edition: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="s-y">Tahun</label><input id="s-y" type="number" value={form.year || ''} onChange={e => setForm({ ...form, year: e.target.value })} /></div>
          <div className="rg-field"><label htmlFor="s-i">ISBN</label><input id="s-i" value={form.isbn || ''} onChange={e => setForm({ ...form, isbn: e.target.value })} /></div>
          <div className="rg-field wide"><label htmlFor="s-l">Catatan izin penggunaan</label><input id="s-l" value={form.license_note || ''} onChange={e => setForm({ ...form, license_note: e.target.value })} placeholder="mis. izin tertulis penerbit no. …" /></div>
          {form.id && <label className="rg-check wide"><input type="checkbox" checked={form.is_active !== false} onChange={e => setForm({ ...form, is_active: e.target.checked })} /> Sumber aktif</label>}
        </div> : <div className="rg-form">
          <div className="rg-field"><label htmlFor="v-k">Terminologi</label><select id="v-k" value={form.terminology} disabled={!!form.id} onChange={e => setForm({ ...form, terminology: e.target.value })}>{['SDKI', 'SLKI', 'SIKI'].map(k => <option key={k}>{k}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="v-l">Label versi</label><input id="v-l" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} placeholder="mis. Edisi 1 Cetakan III" /></div>
          <div className="rg-field"><label htmlFor="v-s">Sumber</label><select id="v-s" value={form.source_id || ''} onChange={e => setForm({ ...form, source_id: e.target.value })}><option value="">— Pilih —</option>{meta.sources.map(s => <option key={s.id} value={s.id}>{s.title}</option>)}</select></div>
          <div className="rg-field"><label htmlFor="v-d">Tanggal berlaku</label><input id="v-d" type="date" value={form.effective_date || ''} onChange={e => setForm({ ...form, effective_date: e.target.value })} /></div>
          <div className="rg-field wide"><label htmlFor="v-n">Catatan</label><input id="v-n" value={form.notes || ''} onChange={e => setForm({ ...form, notes: e.target.value })} placeholder="mis. ditetapkan SK Direktur no. …" /></div>
        </div>}
      </Modal>}
    </section>
  );
}
