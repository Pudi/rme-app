'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  ArrowRight, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ClipboardList, Eye, FilePlus2, Heart,
  Info, Layers, MoreVertical, Pencil, Plus, Search, Settings, ShieldCheck, Star, Tag, UserRound, X,
} from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { ICD_CHAPTERS, chapterName, chapterOf } from '@/lib/icd-chapters';
import { useToast } from '../ui';
import { useCan, ReadOnlyBadge } from '../Shell';
import { ConceptDetail, FlagChips, flagShort, useFlagTypes } from './common';

const CODE = 'master.cts.clinical_dx';
const SIZE = 10;

/* Grouping ICD-10 ke Diagnosa Klinis: daftar, panel tambah/ubah, dan penjelasan alur. */
export default function ClinicalDxView() {
  const toast = useToast();
  const params = useSearchParams();
  const { write } = useCan(CODE);
  const flagTypes = useFlagTypes();
  const [data, setData] = useState(null);
  const [q, setQ] = useState('');
  const [flag, setFlag] = useState('');
  const [status, setStatus] = useState('ACTIVE');
  const [page, setPage] = useState(1);
  const [panel, setPanel] = useState(params.get('id') ? { id: Number(params.get('id')) } : null);
  const [concept, setConcept] = useState(null);

  const load = useCallback(() => api(`/api/cts/clinical-dx?q=${encodeURIComponent(q)}&flag=${flag}&status=${status}&page=${page}&size=${SIZE}`)
    .then(setData).catch(e => toast('Gagal memuat', e.message, 'danger')), [q, flag, status, page, toast]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);
  useEffect(() => { setPage(1); }, [q, flag, status]);

  async function removeIcd(d, code) {
    if (!confirm(`Lepaskan ICD-10 ${code} dari "${d.nama}"?`)) return;
    try { await api(`/api/cts/clinical-dx/${d.id}/icd?code=${encodeURIComponent(code)}`, 'DELETE'); toast('Kode dilepas', `${code} — ${d.nama}`); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  async function toggleStatus(d) {
    const next = d.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    try { await api(`/api/cts/clinical-dx/${d.id}`, 'PUT', { status: next }); toast(next === 'ACTIVE' ? 'Diaktifkan' : 'Dinonaktifkan', d.nama); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  }

  const rows = data?.rows || [];
  const from = data?.total ? (data.page - 1) * data.size + 1 : 0;
  return (
    <div className="dxk">
      <nav className="crumb-line" aria-label="Lokasi"><span>Terminologi</span><span>/</span><span>Diagnosa Klinis</span><span>/</span><b>Grouping ICD-10</b></nav>
      <div className="dxk-card">
        <header className="dxk-head">
          <span className="dxk-icon" aria-hidden="true"><ClipboardList size={26} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>Grouping ICD-10 ke Diagnosa Klinis</h2>
            <p>Mengelompokkan satu Diagnosa Klinis ke lebih dari satu kode ICD-10, serta penandaan kategori (kronis/penyakit khusus).</p>
          </div>
          <ReadOnlyBadge code={CODE} />
        </header>

        <div className="dxk-toolbar">
          <div className="dxk-search">
            <input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari diagnosa klinis atau kode ICD-10…" aria-label="Cari diagnosa klinis atau kode ICD-10" />
            <Search size={18} aria-hidden="true" />
          </div>
          <label className="dxk-select"><span>Kategori:</span>
            <select value={flag} onChange={e => setFlag(e.target.value)} aria-label="Filter kategori">
              <option value="">Semua</option>{flagTypes.map(t => <option key={t.code} value={t.code}>{flagShort(t.label)}</option>)}
            </select></label>
          <label className="dxk-select"><span>Status:</span>
            <select value={status} onChange={e => setStatus(e.target.value)} aria-label="Filter status">
              <option value="ACTIVE">Aktif</option><option value="INACTIVE">Nonaktif</option><option value="">Semua</option>
            </select></label>
          {write && <button className="btn primary dxk-add" onClick={() => setPanel({ id: null })}><Plus size={18} /> Tambah Diagnosa Klinis</button>}
        </div>

        <div className="dxk-table-wrap">
          <table className="dxk-table">
            <thead><tr><th className="c-no">No</th><th>Diagnosa Klinis</th><th>Kode ICD-10 Terhubung</th><th>Kategori</th><th>Status</th><th className="c-act">Aksi</th></tr></thead>
            <tbody>
              {!data && <tr><td colSpan={6} className="muted">Memuat…</td></tr>}
              {data && !rows.length && <tr><td colSpan={6} className="muted">{q || flag ? 'Tidak ada diagnosa klinis yang cocok.' : 'Belum ada diagnosa klinis. Klik "Tambah Diagnosa Klinis" untuk membuat kelompok pertama.'}</td></tr>}
              {rows.map((d, i) => (
                <tr key={d.id}>
                  <td className="c-no" data-label="No">{from + i}</td>
                  <td className="c-name">
                    <button className="dxk-name" onClick={() => setPanel({ id: d.id })}>{d.nama}</button>
                    <div className="muted small">{d.deskripsi || d.sinonim || <code>{d.kode}</code>}</div>
                  </td>
                  <td data-label="Kode ICD-10">
                    <div className="icd-chips">
                      {d.icd.map(c => (
                        <span key={c.code} className={`icd-chip${c.is_primary ? ' primary' : ''}`} title={`${c.code} — ${c.display}${c.include_descendants ? ' (termasuk seluruh turunan)' : ''}${c.is_primary ? ' · kode utama' : ''}`}>
                          <button type="button" className="icd-code" onClick={() => setConcept(c.code)}>{c.code}{c.include_descendants && <sup>+</sup>}</button>
                          {write && <button type="button" className="x" aria-label={`Lepaskan ${c.code}`} onClick={() => removeIcd(d, c.code)}><X size={13} /></button>}
                        </span>))}
                      {!d.icd.length && <span className="muted small">Belum ada kode</span>}
                    </div>
                  </td>
                  <td data-label="Kategori"><div className="flag-stack"><FlagChips flags={d.flags} short />{!d.flags.length && <span className="muted small">–</span>}</div></td>
                  <td data-label="Status"><span className={`st-pill ${d.status === 'ACTIVE' ? 'on' : 'off'}`}>{d.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}</span></td>
                  <td className="c-act">
                    <button className="icon-btn" onClick={() => setPanel({ id: d.id })} aria-label={`${write ? 'Ubah' : 'Lihat'} ${d.nama}`} title={write ? 'Ubah' : 'Lihat'}>{write ? <Pencil size={17} /> : <Eye size={17} />}</button>
                    <RowMenu items={[
                      { label: write ? 'Ubah' : 'Lihat detail', onClick: () => setPanel({ id: d.id }) },
                      d.icd[0] && { label: `Buka ICD-10 ${(d.icd.find(x => x.is_primary) || d.icd[0]).code}`, onClick: () => setConcept((d.icd.find(x => x.is_primary) || d.icd[0]).code) },
                      write && { label: d.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan', onClick: () => toggleStatus(d) },
                    ].filter(Boolean)} label={d.nama} />
                  </td>
                </tr>))}
            </tbody>
          </table>
        </div>
        {data?.total > 0 && (
          <footer className="dxk-foot">
            <span className="muted">Menampilkan {from}–{from + rows.length - 1} dari {data.total} data</span>
            <Pager page={data.page} pages={Math.ceil(data.total / data.size)} onPage={setPage} />
          </footer>)}
      </div>

      <div className="dxk-info">
        <section className="dxk-box">
          <h3><Settings size={20} aria-hidden="true" /> Alur Pengelolaan</h3>
          <ol className="flow">
            {[[UserRound, 'Administrator Terminologi'], [FilePlus2, 'Tambah/Ubah Diagnosa Klinis'], [Layers, 'Pilih ≥ 1 Kode ICD-10'],
              [Tag, 'Set Flagging (Kronis / Penyakit Khusus)'], [CheckCircle2, 'Simpan & Aktifkan']].map(([I, t], i, a) => (
              <li key={t}><div className={`flow-step${i === a.length - 1 ? ' done' : ''}`}><I size={26} aria-hidden="true" /><span>{t}</span></div>
                {i < a.length - 1 && <ArrowRight className="flow-arrow" size={20} aria-hidden="true" />}</li>))}
          </ol>
        </section>
        <UsageDemo />
        <section className="dxk-box benefit">
          <h3><ShieldCheck size={20} aria-hidden="true" /> Manfaat</h3>
          <ul className="checks">
            <li><Check size={18} aria-hidden="true" />Satu Diagnosa Klinis dapat memiliki &gt; 1 kode ICD-10.</li>
            <li><Check size={18} aria-hidden="true" />Flagging kategori Kronis dan/atau Penyakit Khusus.</li>
            <li><Check size={18} aria-hidden="true" />Memudahkan standardisasi input diagnosa, pelaporan, dan manajemen penyakit kronis/khusus.</li>
          </ul>
        </section>
      </div>

      {panel && <DxPanel id={panel.id} canWrite={write} flagTypes={flagTypes} onClose={() => setPanel(null)} onSaved={() => { setPanel(null); load(); }} />}
      {concept && <ConceptDetail system="ICD10" code={concept} onClose={() => { setConcept(null); load(); }} />}
    </div>
  );
}

function Pager({ page, pages, onPage }) {
  const nums = [];
  for (let n = 1; n <= pages; n++) if (n === 1 || n === pages || Math.abs(n - page) <= 2 || (page <= 3 && n <= 5)) nums.push(n);
  const out = [];
  nums.forEach((n, i) => { if (i && n - nums[i - 1] > 1) out.push('…' + n); out.push(n); });
  return (
    <nav className="pager" aria-label="Halaman">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Sebelumnya"><ChevronLeft size={18} /></button>
      {out.map(n => typeof n === 'string' ? <span key={n} className="gap">…</span>
        : <button key={n} className={n === page ? 'on' : ''} aria-current={n === page ? 'page' : undefined} onClick={() => onPage(n)}>{n}</button>)}
      <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Berikutnya"><ChevronRight size={18} /></button>
    </nav>
  );
}

function RowMenu({ items, label }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const h = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', h); return () => document.removeEventListener('mousedown', h);
  }, [open]);
  return (
    <span className="row-menu" ref={ref}>
      <button className="icon-btn" aria-haspopup="menu" aria-expanded={open} aria-label={`Menu lain untuk ${label}`} onClick={() => setOpen(o => !o)}><MoreVertical size={17} /></button>
      {open && <ul role="menu">{items.map(it => <li key={it.label}><button role="menuitem" onClick={() => { setOpen(false); it.onClick(); }}>{it.label}</button></li>)}</ul>}
    </span>
  );
}

/* Contoh pemanfaatan: pencarian diagnosa klinis seperti saat dokter mengisi diagnosa pasien (data asli). */
function UsageDemo() {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  useEffect(() => {
    if (q.trim().length < 2) return setRes([]);
    const t = setTimeout(() => api(`/api/cts/clinical-dx?q=${encodeURIComponent(q)}&status=ACTIVE&size=3`).then(r => setRes(r.rows)).catch(() => setRes([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <section className="dxk-box">
      <h3>Contoh Pemanfaatan di RME</h3>
      <div className="demo">
        <b>Entry Diagnosa Pasien</b>
        <div className="dxk-search"><input value={q} onChange={e => setQ(e.target.value)} placeholder="Ketik diagnosa, mis. Diabetes" aria-label="Contoh entry diagnosa pasien" /><Search size={18} aria-hidden="true" /></div>
        {res.length > 0 && <ul className="demo-list">{res.map(d => (
          <li key={d.id}>
            <div className="row" style={{ gap: 6 }}><span>{d.nama} ({d.kode})</span><FlagChips flags={d.flags} short /></div>
            <div className="muted small">({d.icd.map(c => c.code).join(', ') || 'tanpa kode ICD-10'})</div>
          </li>))}</ul>}
        {q.trim().length >= 2 && !res.length && <p className="muted small" style={{ margin: '8px 0 0' }}>Tidak ada diagnosa klinis aktif yang cocok.</p>}
        {q.trim().length < 2 && <p className="muted small" style={{ margin: '8px 0 0' }}>Pratinjau: dokter memilih diagnosa klinis, kode ICD-10 dan kategorinya terisi otomatis.</p>}
      </div>
    </section>
  );
}

const EMPTY = { kode: '', nama: '', deskripsi: '', sinonim: '', kelompok: '', status: 'ACTIVE', flags: [], icd: [] };

/* Panel kanan: tambah / ubah diagnosa klinis */
function DxPanel({ id, canWrite, flagTypes, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(null);
  const [meta, setMeta] = useState(null);
  const [more, setMore] = useState(true);
  const [saving, setSaving] = useState(false);
  const [warn, setWarn] = useState({});
  const ro = !canWrite;

  useEffect(() => {
    if (id) api(`/api/cts/clinical-dx/${id}`).then(d => {
      setMeta(d);
      setF({ kode: d.kode, nama: d.nama, deskripsi: d.deskripsi, sinonim: d.sinonim, kelompok: d.kelompok || '', status: d.status, flags: d.direct_flags,
        icd: d.icd.map(i => ({ code: i.icd_code, display: i.display, include_descendants: i.include_descendants, is_primary: i.is_primary, flags: i.flags, turunan: i.turunan })) });
    }).catch(e => { toast('Gagal', e.message, 'danger'); onClose(); });
    else api('/api/cts/clinical-dx/next-code').then(r => setF({ ...EMPTY, kode: r.kode })).catch(() => setF({ ...EMPTY }));
  }, [id, toast, onClose]);
  useEffect(() => { const k = e => e.key === 'Escape' && onClose(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [onClose]);

  const set = patch => setF(x => ({ ...x, ...patch }));
  async function addIcd(c) {
    if (f.icd.some(x => x.code === c.code)) return;
    const first = !f.icd.length;
    set({ icd: [...f.icd, { code: c.code, display: c.display, include_descendants: false, is_primary: first, flags: c.flags }], ...(first && !f.kelompok ? { kelompok: chapterOf(c.code)?.code || '' } : {}) });
    try {
      const r = await api(`/api/cts/clinical-dx/icd-search?code=${encodeURIComponent(c.code)}`);
      const others = r.clinical.filter(x => x.id !== id);
      if (others.length) setWarn(w => ({ ...w, [c.code]: others }));
    } catch { /* peringatan opsional */ }
  }
  const updIcd = (code, patch) => set({ icd: f.icd.map(x => x.code === code ? { ...x, ...patch } : patch.is_primary ? { ...x, is_primary: false } : x) });
  function delIcd(code) {
    const rest = f.icd.filter(x => x.code !== code);
    if (rest.length && !rest.some(x => x.is_primary)) rest[0] = { ...rest[0], is_primary: true };
    set({ icd: rest }); setWarn(({ [code]: _, ...w }) => w);
  }
  const toggleFlag = code => set({ flags: f.flags.includes(code) ? f.flags.filter(x => x !== code) : [...f.flags, code] });

  async function save() {
    setSaving(true);
    try {
      const payload = { kode: f.kode, nama: f.nama, deskripsi: f.deskripsi, sinonim: f.sinonim, kelompok: f.kelompok, status: f.status, flags: f.flags,
        icd: f.icd.map(x => ({ code: x.code, include_descendants: x.include_descendants, is_primary: x.is_primary })) };
      const r = id ? await api(`/api/cts/clinical-dx/${id}`, 'PUT', payload) : await api('/api/cts/clinical-dx', 'POST', payload);
      toast(id ? 'Diagnosa klinis diperbarui' : 'Diagnosa klinis ditambahkan', `${r.kode} — ${f.nama}`); onSaved();
    } catch (e) { toast('Gagal menyimpan', e.message, 'danger'); }
    setSaving(false);
  }

  // Kategori otomatis dari kode ICD-10 terpilih
  const auto = {};
  for (const c of f?.icd || []) for (const fl of c.flags || []) auto[fl.flag] ||= c.code;
  const valid = f && f.nama.trim().length >= 3 && f.kode.trim() && f.icd.length > 0;

  return (
    <div className="side-bg" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <aside className="side-panel" role="dialog" aria-modal="true" aria-label={id ? 'Ubah Diagnosa Klinis' : 'Tambah Diagnosa Klinis'}>
        <header><h3>{id ? (ro ? 'Detail Diagnosa Klinis' : 'Ubah Diagnosa Klinis') : 'Tambah Diagnosa Klinis'}</h3>
          <button className="icon-btn inv" onClick={onClose} aria-label="Tutup"><X size={22} /></button></header>
        {!f ? <div className="side-body"><p className="muted">Memuat…</p></div> : <>
          <div className="side-body">
            <label htmlFor="dk-kode">Kode Diagnosa Klinis <i className="req">*</i></label>
            <input id="dk-kode" value={f.kode} disabled={ro} onChange={e => set({ kode: e.target.value.toUpperCase() })} maxLength={20} />
            <label htmlFor="dk-nama">Nama Diagnosa Klinis <i className="req">*</i></label>
            <input id="dk-nama" value={f.nama} disabled={ro} onChange={e => set({ nama: e.target.value })} placeholder="mis. Diabetes Melitus" />
            <label htmlFor="dk-desk">Deskripsi</label>
            <textarea id="dk-desk" rows={3} value={f.deskripsi} disabled={ro} onChange={e => set({ deskripsi: e.target.value })} placeholder="mis. Kelompok diagnosis Diabetes Melitus (tipe 1, tipe 2, terkait lainnya)." />

            <label htmlFor="dk-icd">Pilih Kode ICD-10 (bisa lebih dari satu) <i className="req">*</i></label>
            <div className="icd-box">
              {!ro && <IcdSearch onPick={addIcd} exclude={f.icd.map(x => x.code)} />}
              <ul className="icd-selected">
                {f.icd.map(c => (
                  <li key={c.code} className={c.is_primary ? 'primary' : ''}>
                    <button type="button" className="star" disabled={ro} aria-pressed={c.is_primary} title={c.is_primary ? 'Kode utama' : 'Jadikan kode utama'} onClick={() => updIcd(c.code, { is_primary: true })}>
                      <Star size={14} fill={c.is_primary ? 'currentColor' : 'none'} /></button>
                    <span className="txt"><b>{c.code}</b> – {c.display}</span>
                    <button type="button" className={`desc${c.include_descendants ? ' on' : ''}`} disabled={ro} aria-pressed={c.include_descendants}
                      title="Sertakan seluruh turunan kode ini" onClick={() => updIcd(c.code, { include_descendants: !c.include_descendants })}>+turunan</button>
                    {!ro && <button type="button" className="x" aria-label={`Hapus ${c.code}`} onClick={() => delIcd(c.code)}><X size={15} /></button>}
                  </li>))}
                {!f.icd.length && <li className="empty muted small">Belum ada kode. Cari dan pilih kode ICD-10 di atas.</li>}
              </ul>
            </div>
            {Object.entries(warn).filter(([k]) => f.icd.some(x => x.code === k)).map(([k, o]) => (
              <p key={k} className="warn-line"><Info size={14} aria-hidden="true" /> {k} sudah tercakup di {o.map(x => `${x.kode} ${x.nama}${x.inherited ? ` (lewat ${x.via})` : ''}`).join(', ')}.</p>))}

            <h4 className="side-sub">Kategori Diagnosa (Flagging)</h4>
            <div className="flag-checks">
              {flagTypes.map(t => {
                const fromIcd = auto[t.code]; const direct = f.flags.includes(t.code);
                const I = t.code === 'KHUSUS' ? Star : t.code === 'KRONIS' ? Heart : Tag;
                return (
                  <label key={t.code} className="flag-check">
                    <input type="checkbox" checked={direct || !!fromIcd} disabled={ro || (!!fromIcd && !direct)} onChange={() => toggleFlag(t.code)} />
                    <span className={`flag-ico f-${t.code.toLowerCase()}`}><I size={16} fill={t.code === 'KHUSUS' ? 'currentColor' : 'none'} /></span>
                    <span>{t.label}{fromIcd && <span className="muted small"> · otomatis dari ICD-10 {fromIcd}</span>}</span>
                    <span className="info" title={t.description}><Info size={15} aria-label={t.description} /></span>
                  </label>);
              })}
            </div>

            <section className="more">
              <button type="button" className="more-head" aria-expanded={more} onClick={() => setMore(m => !m)}>Informasi Tambahan {more ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
              {more && <div className="more-body">
                <div className="more-grid">
                  <div><label htmlFor="dk-kel">Kelompok Penyakit</label>
                    <select id="dk-kel" value={f.kelompok} disabled={ro} onChange={e => set({ kelompok: e.target.value })}>
                      <option value="">— Pilih —</option>{ICD_CHAPTERS.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                    </select></div>
                  <div><span className="lbl">Status</span>
                    <label className="switch"><input type="checkbox" role="switch" checked={f.status === 'ACTIVE'} disabled={ro} onChange={e => set({ status: e.target.checked ? 'ACTIVE' : 'INACTIVE' })} />
                      <span className="track" aria-hidden="true" /><span>{f.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif'}</span></label></div>
                </div>
                <label htmlFor="dk-sin">Sinonim / singkatan</label>
                <input id="dk-sin" value={f.sinonim} disabled={ro} onChange={e => set({ sinonim: e.target.value })} placeholder="mis. DM, kencing manis" />
                {meta && <p className="muted small" style={{ margin: '10px 0 0' }}>Dibuat {fmtTime(meta.created_at)}{meta.created_by_nama ? ` oleh ${meta.created_by_nama}` : ''}{meta.kelompok ? ` · Bab ${meta.kelompok} ${chapterName(meta.kelompok)}` : ''}</p>}
              </div>}
            </section>
          </div>
          <footer className="side-foot">
            <button className="btn" onClick={onClose}>{ro ? 'Tutup' : 'Batal'}</button>
            {!ro && <button className="btn primary" disabled={!valid || saving} onClick={save} title={valid ? '' : 'Isi kode, nama, dan minimal satu kode ICD-10'}>{saving ? 'Menyimpan…' : 'Simpan'}</button>}
          </footer>
        </>}
      </aside>
    </div>
  );
}

function IcdSearch({ onPick, exclude }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState([]);
  const [hi, setHi] = useState(0);
  useEffect(() => {
    if (!q.trim()) return setRes([]);
    const t = setTimeout(() => api(`/api/cts/clinical-dx/icd-search?q=${encodeURIComponent(q)}`).then(r => { setRes(r); setHi(0); }).catch(() => setRes([])), 220);
    return () => clearTimeout(t);
  }, [q]);
  const list = res.filter(r => !exclude.includes(r.code));
  const pick = r => { onPick(r); setQ(''); setRes([]); };
  return (
    <div className="icd-search">
      <div className="dxk-search">
        <input id="dk-icd" value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kode/nama ICD-10…" autoComplete="off"
          role="combobox" aria-expanded={list.length > 0} aria-controls="dk-icd-list"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, list.length - 1)); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
            else if (e.key === 'Enter' && list[hi]) { e.preventDefault(); pick(list[hi]); }
          }} />
        <Search size={18} aria-hidden="true" />
      </div>
      {list.length > 0 && (
        <ul className="icd-results" id="dk-icd-list" role="listbox">{list.map((r, i) => (
          <li key={r.code} role="option" aria-selected={i === hi}><button type="button" className={i === hi ? 'hi' : ''} onMouseEnter={() => setHi(i)} onClick={() => pick(r)}>
            <b>{r.code}</b> {r.display}{r.matched_synonym && <span className="muted small"> · “{r.matched_synonym}”</span>} <FlagChips flags={r.flags} short /></button></li>))}
        </ul>)}
    </div>
  );
}
