'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Briefcase, Building2, ChevronDown, DoorOpen, FileSpreadsheet, FlaskConical, HeartPulse, Layers, Pencil, Plus, Search, Settings2, Users, X } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from './ui';
import { useCan, ReadOnlyBadge } from './Shell';
import RegisterImportDialog from './bed/RegisterImportDialog';

const CODE = 'master.services.units';
/* Jenis unit (Healthcare Unit): pelayanan, penunjang, administrasi, operasional — tiap jenis punya warna palet sendiri */
const JENIS = {
  PELAYANAN: { label: 'Pelayanan', hint: 'Rawat jalan, rawat inap, IGD', Icon: HeartPulse, tone: 'p' },
  PENUNJANG: { label: 'Penunjang', hint: 'Lab, radiologi, farmasi', Icon: FlaskConical, tone: 's' },
  ADMINISTRASI: { label: 'Administrasi', hint: 'Manajemen, komite, keuangan', Icon: Briefcase, tone: 'a' },
  OPERASIONAL: { label: 'Operasional', hint: 'IPSRS, laundry, gizi, CSSD', Icon: Settings2, tone: 'o' },
};
// Palet populer (indigo, teal, amber, rose, violet, sky, emerald, orange) → warna avatar per kelompok
const HUES = [234, 172, 38, 346, 262, 199, 152, 22, 290, 128];
const hueOf = s => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return HUES[h % HUES.length]; };
const initials = s => String(s).replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(dan|di|ke|&)$/i.test(w)).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
const NONE = 'Tanpa kelompok';

function CountUp({ n }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    let raf; const t0 = performance.now(); const dur = 700;
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setV(n); return undefined; }
    const step = t => { const k = Math.min(1, (t - t0) / dur); setV(Math.round(n * (1 - Math.pow(1 - k, 3)))); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [n]);
  return <>{v.toLocaleString('id-ID')}</>;
}

// Master Healthcare Services › Unit / Instalasi (dipakai untuk penempatan user & rotasi PPDS → atribut ABAC)
export default function UnitsView() {
  const toast = useToast();
  const { write: canWrite } = useCan(CODE);
  const { write: canImport } = useCan('master.mdi.location');
  const [rows, setRows] = useState(null);
  const [editing, setEditing] = useState(null);
  const [imp, setImp] = useState(false);
  const [q, setQ] = useState(''); const [grp, setGrp] = useState(''); const [jenis, setJenis] = useState(''); const [st, setSt] = useState('active');
  const [view, setView] = useState('group'); const [closed, setClosed] = useState({});
  const load = useCallback(() => api('/api/units').then(setRows).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const v = localStorage.getItem('un-view'); if (v === 'list' || v === 'group') setView(v); } catch {} }, []);
  const setV = v => { setView(v); try { localStorage.setItem('un-view', v); } catch {} };

  const all = rows || [];
  const kpi = useMemo(() => {
    const act = all.filter(u => u.is_active);
    return { total: act.length, off: all.length - act.length, ...Object.fromEntries(Object.keys(JENIS).map(k => [k, act.filter(u => u.jenis === k).length])) };
  }, [all]);
  const groups = useMemo(() => {
    const m = {}; all.forEach(u => { const g = u.instalasi?.trim() || NONE; m[g] = (m[g] || 0) + 1; });
    return Object.entries(m).sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || a[0].localeCompare(b[0]));
  }, [all]);
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return all.filter(u => (st === 'all' || (st === 'active' ? u.is_active : !u.is_active)) && (!jenis || u.jenis === jenis)
      && (!grp || (u.instalasi?.trim() || NONE) === grp) && (!s || `${u.kode} ${u.nama} ${u.instalasi}`.toLowerCase().includes(s)))
      .sort((a, b) => a.nama.localeCompare(b.nama));
  }, [all, q, st, jenis, grp]);
  const grouped = useMemo(() => {
    const m = new Map(); list.forEach(u => { const g = u.instalasi?.trim() || NONE; if (!m.has(g)) m.set(g, []); m.get(g).push(u); });
    return [...m.entries()].sort((a, b) => (a[0] === NONE) - (b[0] === NONE) || a[0].localeCompare(b[0]));
  }, [list]);
  const tags = [jenis && [JENIS[jenis].label, () => setJenis('')], grp && [grp, () => setGrp('')], q.trim() && [`"${q.trim()}"`, () => setQ('')], st !== 'active' && [st === 'off' ? 'Nonaktif' : 'Semua status', () => setSt('active')]].filter(Boolean);

  const row = (u, i) => {
    const J = JENIS[u.jenis] || JENIS.PELAYANAN; const h = hueOf(u.instalasi || u.nama);
    return (
      <li key={u.id} className={`un-row${u.is_active ? '' : ' off'}`} style={{ '--h': h, '--i': Math.min(i, 14) }}>
        <span className="un-av" aria-hidden="true">{initials(u.nama)}</span>
        <div className="un-main">
          <b className="un-name">{u.nama}</b>
          <span className="un-meta"><code className="un-code">{u.kode}</code>{view === 'list' && <span className="un-grp">{u.instalasi || <i className="muted">tanpa kelompok</i>}</span>}</span>
        </div>
        <span className="un-facts">
        <span className={`un-jenis t-${J.tone}`}><J.Icon size={13} aria-hidden="true" /> {J.label}</span>
        <span className="un-stat" title="Jumlah ruang fisik (register ruangan)"><DoorOpen size={14} aria-hidden="true" /> <b>{u.jumlah_ruang || 0}</b><small>ruang</small></span>
        <span className="un-stat" title="Jumlah pengguna yang ditempatkan"><Users size={14} aria-hidden="true" /> <b>{u.jumlah_user || 0}</b><small>user</small></span>
        <span className={`un-st ${u.is_active ? 'on' : ''}`}>{u.is_active ? 'Aktif' : 'Nonaktif'}</span>
        </span>
        {canWrite ? <button className="icon-btn un-edit" aria-label={`Ubah unit ${u.nama}`} title="Ubah unit" onClick={() => setEditing(u)}><Pencil size={15} /></button> : <span />}
      </li>
    );
  };

  return (
    <div className="un">
      <div className="top">
        <div><h2 style={{ margin: 0 }}>Unit / Instalasi</h2><p className="muted">Unit kerja untuk penempatan user, rotasi PPDS, dan unit pengelola ruangan. Kode unit dipakai sebagai atribut ABAC <code>user.units</code>.</p></div>
        <div className="row"><ReadOnlyBadge code={CODE} />
          {canWrite && canImport && <button className="btn" onClick={() => setImp(true)}><FileSpreadsheet size={16} /> Impor dari register ruangan</button>}
          {canWrite && <button className="btn primary" onClick={() => setEditing({})}><Plus size={16} /> Tambah unit</button>}</div>
      </div>

      <div className="un-kpis" role="group" aria-label="Ringkasan jenis unit">
        <button type="button" className={`un-kpi t-all${!jenis ? ' on' : ''}`} aria-pressed={!jenis} onClick={() => setJenis('')}>
          <span className="un-kic" aria-hidden="true"><Building2 size={20} /></span><span className="un-kt"><b><CountUp n={kpi.total} /></b><span>Unit aktif</span><small>{kpi.off ? `${kpi.off} nonaktif` : `${groups.length} kelompok`}</small></span></button>
        {Object.entries(JENIS).map(([k, J]) => (
          <button key={k} type="button" className={`un-kpi t-${J.tone}${jenis === k ? ' on' : ''}`} aria-pressed={jenis === k} onClick={() => setJenis(jenis === k ? '' : k)}>
            <span className="un-kic" aria-hidden="true"><J.Icon size={20} /></span><span className="un-kt"><b><CountUp n={kpi[k] || 0} /></b><span>{J.label}</span><small>{J.hint}</small></span></button>))}
      </div>

      <div className="un-tools">
        <div className="field kp-search"><Search size={18} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Cari kode, nama unit, atau kelompok…" aria-label="Cari unit" /></div>
        <select value={grp} onChange={e => setGrp(e.target.value)} aria-label="Kelompok"><option value="">Semua kelompok ({groups.length})</option>{groups.map(([g, n]) => <option key={g} value={g}>{g} ({n})</option>)}</select>
        <div className="seg" role="tablist" aria-label="Status">{[['active', 'Aktif'], ['off', 'Nonaktif'], ['all', 'Semua']].map(([k, l]) => <button key={k} role="tab" aria-selected={st === k} className={st === k ? 'on' : ''} onClick={() => setSt(k)}>{l}</button>)}</div>
        <div className="seg" role="tablist" aria-label="Tampilan">{[['group', 'Per kelompok', Layers], ['list', 'Daftar', Building2]].map(([k, l, I]) => <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setV(k)}><I size={14} aria-hidden="true" /> {l}</button>)}</div>
      </div>
      {tags.length > 0 && <div className="un-tags"><span className="muted small">{list.length} unit ·</span>{tags.map(([l, clr]) => <button key={l} className="un-tag" onClick={clr} aria-label={`Hapus filter ${l}`}>{l} <X size={12} aria-hidden="true" /></button>)}</div>}

      {!rows ? <div className="un-skel" aria-hidden="true">{[0, 1, 2, 3, 4].map(i => <span key={i} />)}</div>
        : !list.length ? <div className="un-empty"><Building2 size={36} aria-hidden="true" /><b>Tidak ada unit yang cocok</b><span className="muted small">Ubah kata kunci atau hapus filter.</span></div>
          : view === 'list' ? <ul className="un-list">{list.map(row)}</ul>
            : grouped.map(([g, us]) => {
              const op = !closed[g]; const h = hueOf(g);
              return (
                <section key={g} className="un-group" style={{ '--h': h }}>
                  <button className="un-gh" aria-expanded={op} onClick={() => setClosed(c => ({ ...c, [g]: op }))}>
                    <ChevronDown size={18} className={op ? '' : 'rot'} aria-hidden="true" /><span className="un-gdot" aria-hidden="true" /><b>{g}</b><span className="un-gn">{us.length} unit</span>
                    <span className="un-gsum muted small">{us.reduce((a, u) => a + (u.jumlah_ruang || 0), 0)} ruang · {us.reduce((a, u) => a + (u.jumlah_user || 0), 0)} user</span>
                  </button>
                  {op && <ul className="un-list">{us.map(row)}</ul>}
                </section>);
            })}

      {imp && <RegisterImportDialog onClose={() => setImp(false)} onDone={load} />}
      {editing && <UnitForm unit={editing} groups={groups.map(([g]) => g).filter(g => g !== NONE)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); load(); }} />}
    </div>
  );
}

function UnitForm({ unit, groups, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState({ kode: unit.kode || '', nama: unit.nama || '', jenis: unit.jenis || 'PELAYANAN', instalasi: unit.instalasi || '', is_active: unit.is_active ?? true });
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { unit.id ? await api(`/api/units/${unit.id}`, 'PUT', f) : await api('/api/units', 'POST', f); toast('Unit disimpan', f.nama); onSaved(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title={unit.id ? 'Ubah unit' : 'Tambah unit'} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.nama.trim() || !f.kode.trim()} onClick={save}>{busy ? 'Menyimpan…' : 'Simpan'}</button></>}>
      <div className="un-prev" style={{ '--h': hueOf(f.instalasi || f.nama || 'x') }}><span className="un-av" aria-hidden="true">{initials(f.nama || '?')}</span><span><b>{f.nama || 'Nama unit'}</b><small>{f.kode || 'KODE'} · {f.instalasi || 'tanpa kelompok'}</small></span></div>
      <div className="form-grid un-form">
        <div><label htmlFor="uk">Kode</label><input id="uk" value={f.kode} disabled={!!unit.id} maxLength={15} placeholder="mis. RJ_ANAK" onChange={e => setF({ ...f, kode: e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '') })} />
          <small className="muted">{unit.id ? 'Kode tidak dapat diubah (dipakai hak akses).' : '2–15 karakter: huruf, angka, garis bawah.'}</small></div>
        <div><label htmlFor="un">Nama</label><input id="un" value={f.nama} onChange={e => setF({ ...f, nama: e.target.value })} /></div>
        <div><label htmlFor="ui">Kelompok / Instalasi</label><input id="ui" list="un-groups" value={f.instalasi} placeholder="mis. Instalasi Rawat Inap" onChange={e => setF({ ...f, instalasi: e.target.value })} />
          <datalist id="un-groups">{groups.map(g => <option key={g} value={g} />)}</datalist></div>
        <div className="un-full"><label>Jenis</label>
          <div className="un-jpick" role="radiogroup" aria-label="Jenis unit">{Object.entries(JENIS).map(([k, J]) => (
            <button key={k} type="button" role="radio" aria-checked={f.jenis === k} className={`t-${J.tone}${f.jenis === k ? ' on' : ''}`} onClick={() => setF({ ...f, jenis: k })}><J.Icon size={16} aria-hidden="true" /><b>{J.label}</b><small>{J.hint}</small></button>))}</div></div>
        {unit.id && <label className="rg-check un-full"><input type="checkbox" checked={f.is_active} onChange={e => setF({ ...f, is_active: e.target.checked })} /> Unit aktif</label>}
      </div>
    </Modal>
  );
}
