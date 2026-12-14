'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { AlarmClock, ArrowLeft, BedDouble, ChevronLeft, ChevronRight, Clock, CloudDownload, Download, LayoutGrid, LayoutPanelLeft, Loader2, Lock, Printer, RefreshCw, Rows3, Search, SlidersHorizontal, UserRound, Users, X } from 'lucide-react';
import { api } from '@/lib/client';
import { useToast } from '../ui';
import { TYPE, StatusPill, EsiBox, PayerPill, PatientAvatar, PatientIdLine, ageFull, rm7, hm, dmy, dur, LAST_UNIT, store } from './common';
import EncounterPanel from './EncounterPanel';
import BreakGlass from './BreakGlass';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

const PAGE = 10;
export default function Worklist() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const unit = sp.get('unit');
  const encParam = sp.get('encounter');
  const [d, setD] = useState(null);
  const [f, setF] = useState({ q: '', status: 'all', dpjp: '', esi: '', payer: '', page: 1 });
  const [qText, setQText] = useState('');
  const [adv, setAdv] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [spin, setSpin] = useState(false);
  const searchRef = useRef(null);
  const [sel, setSel] = useState(null);
  const [view, setView] = useState('split');
  const [bg, setBg] = useState(false);
  const [printing, setPrinting] = useState(null);
  const [err, setErr] = useState(null);

  useEffect(() => { if (!unit && !encParam) { const last = store.get(LAST_UNIT); router.replace(last ? `/rme/worklist?unit=${encodeURIComponent(last)}` : '/rme'); } }, [unit, encParam, router]);
  const qs = useMemo(() => new URLSearchParams({ unit: unit || '', ...Object.fromEntries(Object.entries(f).filter(([, v]) => v !== '' && v != null)), limit: PAGE }).toString(), [unit, f]);
  const load = useCallback((bgReq = true) => {
    if (!unit) return;
    return api(`/api/rme/worklist?${qs}`, 'GET', undefined, { background: bgReq }).then(r => { setD(r); setErr(null); store.set(LAST_UNIT, unit); }).catch(e => setErr(e.message));
  }, [qs, unit]);
  useEffect(() => { load(false); const i = setInterval(fallbackPoll(() => load()), 30000); return () => clearInterval(i); }, [load]);
  useRealtime(['worklist', 'ehr', 'orders', 'bed'], () => load(), { wait: 1000 });
  useEffect(() => { const t = setTimeout(() => setF(x => (x.q === qText ? x : { ...x, q: qText, page: 1 })), 300); return () => clearTimeout(t); }, [qText]);
  useEffect(() => { setSel(null); setD(null); setF({ q: '', status: 'all', dpjp: '', esi: '', payer: '', page: 1 }); setQText(''); }, [unit]);
  // Cetak: daftar dirender lewat portal ke <body>, dibersihkan setelah dialog cetak ditutup (afterprint).
  // window.print() di Android/Safari tidak menunggu — jangan hapus data cetak segera setelah dipanggil.
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(null);
    window.addEventListener('afterprint', done);
    const t = setTimeout(() => window.print(), 300);
    const safety = setTimeout(done, 120000);
    return () => { clearTimeout(t); clearTimeout(safety); window.removeEventListener('afterprint', done); };
  }, [printing]);

  const set = p => setF(x => ({ ...x, ...p, page: p.page || 1 }));
  const [prep, setPrep] = useState(null);
  async function prefetch() {
    const ids = (d?.items || []).map(r => r.encounter_id);
    const h = { background: true, headers: { 'x-rme-prefetch': '1' } };
    let ok = 0;
    setPrep(`0/${ids.length}`);
    await Promise.all(['/api/cws/catalog', '/api/cws/drugs?all=1', '/api/cws/templates?kind=RX', '/api/cws/templates?kind=SERVICE'].map(u => api(u, 'GET', undefined, { background: true }).catch(() => {})));
    for (const id of ids) {
      try { await api(`/api/rme/encounters/${id}`, 'GET', undefined, h); await api(`/api/cws/encounters/${id}`, 'GET', undefined, h); ok++; } catch { /* tanpa akses EHR */ }
      setPrep(`${ok}/${ids.length}`);
    }
    // kerangka halaman EHR untuk service worker
    if (ids[0]) await fetch(`/rme/ehr/${ids[0]}`).catch(() => {});
    setPrep(null);
    toast('Siap offline', `${ok} pasien di halaman ini tersimpan terenkripsi di perangkat (berlaku 24 jam).`);
  }
  async function print() { try { setPrinting(await api(`/api/rme/worklist?${qs}&format=print`)); } catch (e) { toast('Gagal', e.message, 'danger'); } }

  // Akses langsung lewat Break Glass / tautan episode (tanpa unit)
  if (!unit && encParam) return (
    <div className="wl">
      <div className="wl-back"><Link href="/rme" className="btn sm"><ArrowLeft size={14} /> Pilih Layanan</Link></div>
      <EncounterPanel id={encParam} standalone onClose={() => router.push('/rme')} />
    </div>
  );
  if (err && !d) return <div className="wl"><p className="nc-callout warn">{err}</p><Link className="btn" href="/rme">Pilih Layanan</Link></div>;
  if (!d) return <p className="muted">Memuat worklist…</p>;
  const offlineNote = d._offline ? <div className="offline-banner"><span><b>Mode offline</b> — worklist tersimpan per {new Date(d._cachedAt).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })}; status dapat berubah.</span></div> : null;
  const T = TYPE[d.unit.type];
  const s = d.summary;
  const pages = Math.max(1, Math.ceil(d.total / d.limit));
  const title = d.unit.type === 'IGD' ? 'Instalasi Gawat Darurat (IGD)' : d.unit.type === 'RJ' ? `Rawat Jalan – ${d.unit.name}` : `Rawat Inap – ${d.unit.name}`;
  const activeCount = d.unit.type === 'RJ' ? s.total : s.total;
  const split = view === 'split' && sel;
  const Kpi = ({ k, n, label, cls, icon: I, onClick, on }) => (
    <button type="button" className={`wl-kpi ${cls || ''}${on ? ' on' : ''}`} onClick={onClick} aria-pressed={!!on}>
      {I && <span className="wl-kpi-ic"><I size={20} /></span>}<span><b>{n}</b><small>{label}</small></span></button>);

  return (
    <div className={`wl ${T.cls}`}>
      {offlineNote}
      <header className="wl-head">
        <span className="wl-head-ic"><T.icon size={26} /></span>
        <div className="wl-head-t"><h2>{title} <span className="wl-unit-badge">Unit Aktif</span></h2>
          <p>Patient Worklist – {activeCount} {d.unit.type === 'RJ' ? 'Pasien Hari Ini' : 'Pasien Aktif'}{d.unit.sub ? <span className="muted"> · {d.unit.sub}</span> : null}</p></div>
        <div className="wl-head-act wl-tools" role="toolbar" aria-label="Aksi worklist">
          <Tool icon={Search} label="Cari pasien" on={searchOpen || !!f.q} onClick={() => { setSearchOpen(o => !o || !!qText); setTimeout(() => searchRef.current?.focus(), 30); }} />
          <Tool icon={SlidersHorizontal} label="Filter" on={adv} dot={f.status !== 'all' || !!f.esi || !!f.dpjp || !!f.payer} onClick={() => setAdv(a => !a)} />
          <span className="wl-tsep" aria-hidden="true" />
          <Tool icon={spin ? Loader2 : RefreshCw} spin={spin} label={`Refresh (diperbarui ${hm(d.synced_at)} WIB)`} onClick={async () => { setSpin(true); await load(false); setSpin(false); }} />
          <Tool icon={prep ? Loader2 : CloudDownload} spin={!!prep} label={prep ? `Menyiapkan offline ${prep}` : 'Siapkan offline: simpan data pasien di halaman ini ke perangkat (terenkripsi, 24 jam)'} badge={prep} disabled={!!prep || d._offline} onClick={prefetch} />
          <Tool icon={Printer} label="Cetak list" onClick={print} />
          <Tool icon={Download} label="Ekspor CSV" href={`/api/rme/worklist?${qs}&format=csv`} />
          {d.unit.type === 'RI' && <Tool icon={BedDouble} label="Denah bed" href={`/bed/denah?ward=${d.unit.ward_id}`} link />}
          <Tool icon={view === 'split' ? Rows3 : LayoutPanelLeft} label={view === 'split' ? 'Tampilan daftar penuh' : 'Tampilan daftar + panel detail'} cls="wl-view-t" onClick={() => setView(v => (v === 'split' ? 'table' : 'split'))} />
          <Tool icon={LayoutGrid} label="Ganti unit" href="/rme" link />
          {d.can?.breakglass && <Tool icon={Lock} label="Emergency Break Glass" cls="danger" on={bg} onClick={() => setBg(true)} />}
        </div>
      </header>

      {/* KPI per jenis unit */}
      <div className="wl-kpis">
        <Kpi n={s.total} label={d.unit.type === 'RJ' ? 'Total Pasien' : 'Total Pasien'} cls="k-total" icon={Users} on={f.status === 'all' && !f.esi} onClick={() => set({ status: 'all', esi: '' })} />
        {d.unit.type === 'IGD' && <>
          {[1, 2, 3, 4, 5].map(l => <Kpi key={l} n={s.esi[l]} label={`ESI Level ${l}`} cls={`k-esi esi-${l}`} on={f.esi === String(l)} onClick={() => set({ esi: f.esi === String(l) ? '' : String(l), status: 'active' })} />)}
          <Kpi n={s.triage_due ?? 0} label="Perlu triase / retriage" icon={AlarmClock} cls={`k-tri${s.triage_due ? ' due' : ''}`} on={f.esi === 'due'} onClick={() => set({ esi: f.esi === 'due' ? '' : 'due', status: 'active' })} />
          <div className="wl-kpi-group"><span>Status Pelayanan</span><div>
            {[['waiting', 'Menunggu', 'st-wait'], ['in_service', 'Dilayani', 'st-serve'], ['monitoring', 'Monitoring', 'st-mon'], ['finished', 'Selesai', 'st-done']].map(([k, l, c]) =>
              <button key={k} type="button" className={`wl-mini ${c}${f.status === k ? ' on' : ''}`} onClick={() => set({ status: f.status === k ? 'all' : k, esi: '' })}><small>{l}</small><b>{s.status[k]}</b></button>)}</div></div>
        </>}
        {d.unit.type === 'RJ' && [['waiting', 'Menunggu', 'st-wait'], ['examining', 'Sedang Diperiksa', 'st-serve'], ['done', 'Selesai', 'st-done'], ['referred', 'Rujuk/Rawat Inap', 'st-ref'], ['cancelled', 'Batal/Tidak Hadir', 'st-cancel']].map(([k, l, c]) =>
          <Kpi key={k} n={s.status[k] + (k === 'waiting' ? s.status.called : 0)} label={l} cls={c} on={f.status === k} onClick={() => set({ status: f.status === k ? 'all' : k })} />)}
        {d.unit.type === 'RI' && <>
          {[['active', 'Aktif Dirawat', 'st-done'], ['transfer_plan', 'Rencana Pindah', 'st-mon'], ['discharge_plan', 'Rencana Pulang', 'st-ref']].map(([k, l, c]) =>
            <Kpi key={k} n={s.status[k]} label={l} cls={c} on={f.status === k} onClick={() => set({ status: f.status === k ? 'all' : k })} />)}
          <Kpi n={s.isolation} label="Isolasi" cls="st-cancel" />
          <div className="wl-beds"><div><small>Kapasitas Bed</small><b>{s.beds.capacity}</b></div><div className="b-occ"><small>Terisi</small><b>{s.beds.occupied}</b></div>
            <div className="b-free"><small>Kosong</small><b>{s.beds.available}</b></div><div className="b-bor"><small>BOR</small><b>{String(s.beds.bor).replace('.', ',')}%</b></div></div>
        </>}
      </div>

      {/* Pencarian & filter (FR-011: dibatasi cakupan unit) — dibuka dari ikon toolbar */}
      {(searchOpen || f.q) && <div className="wl-filter wl-sbar">
        <label className="wl-search"><Search size={16} /><input ref={searchRef} value={qText} onChange={e => setQText(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { setQText(''); setSearchOpen(false); } }} placeholder={d.unit.type === 'RI' ? 'Cari nama / No. RM / kamar / bed…' : 'Cari nama / No. RM / No. Register…'} aria-label="Cari pasien" /></label>
        <button className="icon-btn" onClick={() => { setQText(''); setSearchOpen(false); }} aria-label="Tutup pencarian" title="Tutup pencarian"><X size={16} /></button>
      </div>}
      {adv && <div className="wl-filter wl-adv">
        {d.unit.type === 'IGD' && <label>ESI <select value={f.esi} onChange={e => set({ esi: e.target.value })}><option value="">Semua ESI</option>{[1, 2, 3, 4, 5].map(l => <option key={l} value={l}>ESI Level {l}</option>)}<option value="none">Belum triase</option><option value="due">Perlu triase / retriage</option></select></label>}
        <label>Status <select value={f.status} onChange={e => set({ status: e.target.value })}><option value="all">Semua Status</option><option value="active">Aktif saja</option>{Object.entries(d.status_labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label>{d.unit.type === 'RJ' ? 'Dokter' : 'DPJP'} <select value={f.dpjp} onChange={e => set({ dpjp: e.target.value })}><option value="">Semua</option><option value="__none">DPJP belum ditetapkan</option>{d.doctors.map(x => <option key={x}>{x}</option>)}</select></label>
        <label>Penjamin <select value={f.payer} onChange={e => set({ payer: e.target.value })}><option value="">Semua</option><option value="BPJS">BPJS Kesehatan</option><option value="UMUM">Umum</option><option value="ASURANSI">Asuransi lain</option><option value="PERUSAHAAN">Perusahaan</option></select></label>
        <button className="btn sm" onClick={() => { setQText(''); setF({ q: '', status: 'all', dpjp: '', esi: '', payer: '', page: 1 }); }}><X size={13} /> Reset</button>
        <span className="muted small">Diperbarui {hm(d.synced_at)} WIB · real-time</span>
      </div>}

      <div className={`wl-main${split ? ' split' : ''}`}>
        <section className="wl-list" aria-label="Daftar pasien">
          <div className={`wl-tr wl-th c-${d.unit.type}`}>{HEAD[d.unit.type].map(h => <span key={h}>{h}</span>)}</div>
          {!d.items.length && <p className="wl-empty">{f.q || f.status !== 'all' || f.esi || f.dpjp ? 'Tidak ada pasien yang cocok dengan filter.' : d.unit.type === 'RI' ? 'Belum ada pasien dirawat di ruangan ini.' : 'Belum ada pasien hari ini.'}</p>}
          {d.items.map((r, i) => <Row key={r.encounter_id} r={r} no={(d.page - 1) * d.limit + i + 1} type={d.unit.type} on={sel === r.encounter_id} onClick={() => setSel(sel === r.encounter_id ? null : r.encounter_id)} />)}
          <footer className="wl-pager">
            <span>Menampilkan {d.total ? (d.page - 1) * d.limit + 1 : 0} – {Math.min(d.page * d.limit, d.total)} dari {d.total} pasien</span>
            <nav aria-label="Halaman"><button disabled={d.page <= 1} onClick={() => set({ page: d.page - 1 })} aria-label="Sebelumnya"><ChevronLeft size={16} /></button>
              {pageList(d.page, pages).map((p, i) => p === '…' ? <span key={`e${i}`}>…</span> : <button key={p} className={p === d.page ? 'on' : ''} onClick={() => set({ page: p })} aria-current={p === d.page ? 'page' : undefined}>{p}</button>)}
              <button disabled={d.page >= pages} onClick={() => set({ page: d.page + 1 })} aria-label="Berikutnya"><ChevronRight size={16} /></button></nav>
          </footer>
        </section>
        {split && <EncounterPanel key={sel} id={sel} onClose={() => setSel(null)} onChanged={() => load(false)} />}
        {view === 'split' && !sel && d.items.length > 0 && <aside className="wl-hint"><UserRound size={30} /><p>Pilih pasien untuk melihat ringkasan episode, kolaborasi (DPJP & tim), serta riwayat.</p><small>Setiap pembukaan data pasien tercatat di jejak audit.</small></aside>}
      </div>

      {bg && <BreakGlass onClose={() => setBg(false)} onStarted={encId => { setBg(false); router.push(`/rme/worklist?encounter=${encId}`); }} />}
      {printing && <PrintList d={printing} title={title} />}
    </div>
  );
}

const HEAD = {
  IGD: ['No', 'Pasien', 'ESI', 'Waktu Datang', 'Status', 'DPJP / Tim', 'Penjamin'],
  RJ: ['No', 'Antrean', 'Pasien', 'Dokter', 'Waktu', 'Status', 'Penjamin'],
  RI: ['No', 'Pasien', 'Kamar / Bed', 'DPJP', 'LOS', 'Status', 'Penjamin'],
};
const Who = ({ r }) => (
  <span className="wl-who"><PatientAvatar sex={r.sex} />
    <span><b>{r.name}</b><PatientIdLine p={r} /></span></span>);
/* Tombol ikon toolbar (label tetap tersedia untuk pembaca layar & tooltip) */
function Tool({ icon: I, label, onClick, href, link, on, dot, badge, spin, disabled, cls = '' }) {
  const c = `wl-ib ${cls}${on ? ' on' : ''}`;
  const inner = <><I size={18} className={spin ? 'spin' : undefined} />{dot && <i className="wl-dot" />}{badge && <small className="wl-ib-b">{badge}</small>}</>;
  if (href && link) return <Link className={c} href={href} title={label} aria-label={label}>{inner}</Link>;
  if (href) return <a className={c} href={href} title={label} aria-label={label}>{inner}</a>;
  return <button type="button" className={c} onClick={onClick} disabled={disabled} title={label} aria-label={label} aria-pressed={on === undefined ? undefined : !!on}>{inner}</button>;
}
function Row({ r, no, type, on, onClick }) {
  const cells = type === 'IGD' ? [
    <Who key="p" r={r} />, <EsiBox key="e" l={r.esi} />,
    <span key="t" className="wl-time"><span><Clock size={12} /> {hm(r.arrival_at)} WIB</span><small className={r.overdue ? 't-late' : ''}>({dur(r.wait_min)}){r.overdue ? ' • lewat target' : ''}</small><RetriageTag r={r} /></span>,
    <StatusPill key="s" s={r.status} label={r.status === 'finished' && r.disposition ? `Selesai • ${DISP_SHORT[r.disposition] || ''}` : r.inpatient_ward ? `Rawat inap` : r.status_label} />,
    <span key="d" className="wl-doc"><b>{r.dpjp || '–'}</b>{r.team_count > 1 ? <small>Tim {r.team_count} orang</small> : r.area ? <small>{r.area}{r.bed ? ` • ${r.bed}` : ''}</small> : null}</span>,
    <PayerPill key="y" code={r.payer_code} label={r.payer} />,
  ] : type === 'RJ' ? [
    <span key="q" className="wl-queue">{r.queue_number || '–'}</span>, <Who key="p" r={r} />,
    <span key="d" className="wl-doc"><b>{r.dpjp || '–'}</b></span>, <span key="t">{hm(r.time)}</span>,
    <StatusPill key="s" s={r.status} label={r.status_label} />, <PayerPill key="y" code={r.payer_code} label={r.payer} />,
  ] : [
    <Who key="p" r={r} />, <span key="b" className="wl-bed"><b>{r.room} / {r.bed}</b><small>{r.class_code && r.class_code !== 'NONE' ? `Kelas ${r.class_code}` : 'Tanpa kelas'}</small>{r.isolation && r.isolation !== 'none' && <small className="t-iso">Isolasi {r.isolation}</small>}</span>,
    <span key="d" className="wl-doc"><b>{r.dpjp || '–'}</b>{r.consultants ? <small>Konsulen: {r.consultants}</small> : null}</span>,
    <span key="l">{r.los_days} hari</span>, <StatusPill key="s" s={r.status} label={r.status_label} />, <PayerPill key="y" code={r.payer_code} label={r.payer} />,
  ];
  const labels = HEAD[type].slice(1);
  return (
    <button type="button" className={`wl-tr c-${type}${on ? ' on' : ''}${r.overdue ? ' late' : ''}`} onClick={onClick} aria-pressed={on}>
      <span className="wl-no">{no}</span>{cells.map((c, i) => <span key={i} data-label={labels[i]}>{c}</span>)}
    </button>);
}
/* v0.87.0: status triase di baris IGD — belum dikaji / hitung mundur retriage / terlambat */
function RetriageTag({ r }) {
  if (!['waiting', 'in_service', 'monitoring'].includes(r.status)) return null;
  if (!r.triaged) return <small className="wl-tri none"><AlarmClock size={11} aria-hidden="true" /> Belum dikaji triase</small>;
  if (!r.retriage_at) return null;
  const m = Math.round((new Date(r.retriage_at) - Date.now()) / 60000);
  return m < 0 ? <small className="wl-tri late"><AlarmClock size={11} aria-hidden="true" /> Retriage terlambat {dur(-m)}</small>
    : <small className="wl-tri"><AlarmClock size={11} aria-hidden="true" /> Retriage {m < 1 ? 'sekarang' : `${dur(m)} lagi`}</small>;
}
const DISP_SHORT = { admit: 'Ranap', discharge: 'Pulang', refer: 'Rujuk', transfer: 'Pindah', deceased: 'Meninggal', aps: 'APS' };
function pageList(p, n) {
  if (n <= 7) return Array.from({ length: n }, (_, i) => i + 1);
  const s = new Set([1, n, p - 1, p, p + 1].filter(x => x >= 1 && x <= n));
  const arr = [...s].sort((a, b) => a - b); const out = [];
  arr.forEach((x, i) => { if (i && x - arr[i - 1] > 1) out.push('…'); out.push(x); });
  return out;
}
function PrintList({ d, title }) {
  const cols = HEAD[d.unit.type];
  const who = r => <>{r.name}<br />{rm7(r.mrn) || '-'} • {r.sex} • {ageFull(r.birth_date) || `${r.age ?? '-'} th`}{r.nik ? <> • NIK {r.nik}</> : null}</>;
  return createPortal(
    <section className="wl-print">
      <h1>{title}</h1><p>Patient Worklist • dicetak {dmy(new Date())} {hm(new Date())} WIB • {d.items.length} pasien • dokumen rahasia</p>
      <table><thead><tr>{cols.map(c => <th key={c}>{c}</th>)}</tr></thead><tbody>{d.items.map((r, i) => (
        <tr key={r.encounter_id}><td>{i + 1}</td>{d.unit.type === 'IGD' ? <><td>{who(r)}</td><td>{r.esi || '-'}</td><td>{hm(r.arrival_at)}</td><td>{r.status_label}</td><td>{r.dpjp || '-'}</td><td>{r.payer}</td></>
          : d.unit.type === 'RJ' ? <><td>{r.queue_number || '-'}</td><td>{who(r)}</td><td>{r.dpjp || '-'}</td><td>{hm(r.time)}</td><td>{r.status_label}</td><td>{r.payer}</td></>
          : <><td>{who(r)}</td><td>{r.room} / {r.bed}<br />Kelas {r.class_code}</td><td>{r.dpjp || '-'}</td><td>{r.los_days} hari</td><td>{r.status_label}</td><td>{r.payer}</td></>}</tr>))}
        {!d.items.length && <tr><td colSpan={cols.length}>Tidak ada pasien.</td></tr>}</tbody></table>
    </section>, document.body);
}
