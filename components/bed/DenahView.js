'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Ban, CheckCircle2, ChevronLeft, ChevronRight, Clock3, LayoutGrid, Rows3, Search, ShieldAlert, Sparkles, User, Wrench, X } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { ageOf } from '@/lib/nik';
import { Modal, useToast } from '../ui';
import { Panel } from '../nursing/common';
import { CARE, CAP, Caps, DarkHero, ISO, Legend, STATUS, StatusText, syncAgo } from './common';
import { EsiChip } from '../reg/IgdList';
import WardPicker from './WardPicker';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Denah bed per gedung / lantai / ruangan (tampilan utama) + tabel alternatif aksesibilitas */
export default function DenahView() {
  const router = useRouter();
  const params = useSearchParams();
  const [tree, setTree] = useState(null);
  const wardId = params.get('ward');
  const [d, setD] = useState(null);
  const [view, setView] = useState('map');
  const [open, setOpen] = useState(null);
  const [fs, setFs] = useState(''); const [qq, setQq] = useState('');
  const prevSt = useRef({}); const [changed, setChanged] = useState({});

  useEffect(() => { api('/api/bed/tree').then(setTree).catch(() => setTree([])); }, []);
  const wards = useMemo(() => (tree || []).flatMap(b => b.floors.flatMap(f => f.wards.filter(w => w.is_active).map(w => ({ ...w, building: b, floor: f })))), [tree]);
  useEffect(() => { if (!wardId && wards.length) router.replace(`/bed/denah?ward=${wards.find(w => w.n_beds)?.ward_id || wards[0].ward_id}`, { scroll: false }); }, [wardId, wards, router]);
  const load = useCallback(() => wardId && api(`/api/bed/ward/${wardId}`, 'GET', undefined, { background: true }).then(x => {
    // Bed yang statusnya berubah sejak muatan sebelumnya → kilatan animasi
    const ch = {}; for (const b of x.beds) { const p = prevSt.current[b.bed_id]; if (p && p !== b.status) ch[b.bed_id] = true; prevSt.current[b.bed_id] = b.status; }
    if (Object.keys(ch).length) { setChanged(ch); setTimeout(() => setChanged({}), 2400); }
    setD({ ...x, at: new Date().toISOString() });
  }).catch(() => {}), [wardId]);
  useEffect(() => { setD(null); prevSt.current = {}; setFs(''); setQq(''); load(); const i = setInterval(fallbackPoll(load), 20000); return () => clearInterval(i); }, [load]);
  useRealtime(['bed'], () => load(), { wait: 800 });

  const rooms = useMemo(() => {
    const m = new Map();
    for (const b of d?.beds || []) { if (!m.has(b.room_id)) m.set(b.room_id, { id: b.room_id, code: b.room_code, name: b.room_name, class_code: b.class_code, isolation: b.isolation, gender: b.gender_policy, beds: [] }); m.get(b.room_id).beds.push(b); }
    return [...m.values()];
  }, [d]);
  const counts = (d?.beds || []).reduce((a, b) => { a[b.status] = (a[b.status] || 0) + 1; return a; }, {});

  const term = qq.trim().toLowerCase();
  const match = b => (!fs || b.status === fs) && (!term || `${b.label} ${b.room_code} ${b.occupant?.full_name || ''} ${b.occupant?.mrn || ''} ${b.reservation?.full_name || ''}`.toLowerCase().includes(term));
  const nMatch = (d?.beds || []).filter(match).length;
  const wi = wards.findIndex(x => x.ward_id === wardId);
  const go = id => id && router.replace(`/bed/denah?ward=${id}`, { scroll: false });
  const nBed = d?.beds.length || 0; const occPct = nBed ? Math.round(((counts.occupied || 0) / nBed) * 100) : 0;
  if (!tree) return <p className="muted">Memuat…</p>;
  if (!wards.length) return <div className="bm"><DarkHero title="Denah Bed" sub="Belum ada ruangan. Tambahkan di Master Data Integration › Lokasi & Ruangan." /></div>;
  const w = d?.ward;
  return (
    <div className="bm dz">
      <DarkHero title={w ? w.name : 'Denah Bed'} sub={w ? `${w.building_name} · Lantai ${w.level} · ketuk bed untuk detail & aksi` : 'Denah kamar dan bed'}
        right={<span className="bm-sync">{d ? `diperbarui ${syncAgo(d.at)}` : ''}</span>}>
        <div className="bm-hero-tools">
          <button className="dn-nav" disabled={wi <= 0} onClick={() => go(wards[wi - 1]?.ward_id)} aria-label="Ruangan sebelumnya" title="Ruangan sebelumnya"><ChevronLeft size={18} /></button>
          <WardPicker tree={tree} value={wardId} onChange={go} />
          <button className="dn-nav" disabled={wi < 0 || wi >= wards.length - 1} onClick={() => go(wards[wi + 1]?.ward_id)} aria-label="Ruangan berikutnya" title="Ruangan berikutnya"><ChevronRight size={18} /></button>
          <div className="seg bm-seg" role="tablist" aria-label="Tampilan">
            <button role="tab" aria-selected={view === 'map'} className={view === 'map' ? 'on' : ''} onClick={() => setView('map')}><LayoutGrid size={14} /> Denah</button>
            <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}><Rows3 size={14} /> Tabel</button>
          </div>
        </div>
      </DarkHero>
      {w && <section className="dz-sum">
        <div className="dz-head">
          <div className="dn-occ" style={{ '--p': occPct }} aria-label={`Okupansi ${occPct}%`}><span><b>{occPct}%</b><small>terisi</small></span></div>
          <div className="dz-ht"><b>{counts.occupied || 0} dari {nBed} bed terisi</b>
            <span>{[CARE[w.care_type], w.class_code !== 'NONE' && `Kelas ${w.class_code}`, w.esi_zone, `${rooms.length} kamar`].filter(Boolean).join(' · ')}</span>
            {!w.verified_at && <span className="dz-warn"><ShieldAlert size={13} /> Belum diverifikasi fisik</span>}</div>
        </div>
        <div className="dz-stats" role="group" aria-label="Saring status bed">
          <button className={`dz-st all${!fs ? ' on' : ''}`} aria-pressed={!fs} onClick={() => setFs('')}><b>{nBed}</b><span>Semua</span></button>
          {Object.entries(STATUS).filter(([k]) => counts[k] || k === 'available' || k === 'occupied').map(([k, v]) => { const I = ST_ICON[k]; return (
            <button key={k} className={`dz-st ${v.cls}${fs === k ? ' on' : ''}`} aria-pressed={fs === k} disabled={!counts[k]} onClick={() => setFs(fs === k ? '' : k)}>
              <b>{counts[k] || 0}</b><span><I size={12} aria-hidden="true" /> {v.label}</span><i style={{ width: `${nBed ? ((counts[k] || 0) / nBed) * 100 : 0}%` }} aria-hidden="true" /></button>); })}
        </div>
        <div className="field kp-search dn-search"><Search size={16} aria-hidden="true" /><input value={qq} onChange={e => setQq(e.target.value)} placeholder="Cari bed, kamar, atau pasien…" aria-label="Cari bed atau pasien" />{qq && <button className="icon-btn" onClick={() => setQq('')} aria-label="Hapus pencarian"><X size={14} /></button>}</div>
      </section>}
      {(fs || term) && d && <p className="dn-hint">{nMatch} dari {nBed} bed cocok · <button className="link" onClick={() => { setFs(''); setQq(''); }}>Tampilkan semua</button></p>}

      {!d ? <p className="muted">Memuat denah…</p> : !d.beds.length ? <p className="muted">Ruangan ini belum memiliki kamar/bed.</p> : view === 'map' ? (
        <div className="bm-rooms dn-rooms" key={wardId}>
          {rooms.map((r, ri) => { const free = r.beds.filter(b => b.status === 'available').length; const hit = r.beds.some(match); return (
            <section key={r.id} className={`bm-room dn-room${hit ? '' : ' dim'}`} style={{ '--ri': Math.min(ri, 12) }}>
              <header><span className="dz-rt"><b>Kamar {r.code}</b>{r.name && r.name.toLowerCase().replace(/[^a-z0-9]/g, '') !== r.code.toLowerCase().replace(/[^a-z0-9]/g, '') && <span>{r.name}</span>}</span>{r.class_code && r.class_code !== 'NONE' && <span>Kelas {r.class_code}</span>}{r.isolation !== 'none' && <span className="iso">{ISO[r.isolation]}</span>}
                <span className={`dn-free${free ? '' : ' none'}`}>{free ? `${free}/${r.beds.length} siap` : 'Penuh'}</span></header>
              <div className="dn-rbar" aria-hidden="true">{r.beds.map(b => <i key={b.bed_id} className={STATUS[b.status]?.cls} />)}</div>
              <div className="dz-beds">{r.beds.map((b, bi) => <BedCard key={b.bed_id} b={b} room={r.code} i={ri * 3 + bi} dim={!match(b)} flash={!!changed[b.bed_id]} onOpen={() => setOpen(b.bed_id)} />)}</div>
            </section>); })}
        </div>
      ) : (
        <div className="card tbl-wrap cards">
          <table><thead><tr><th>Bed</th><th>Kamar</th><th>Status</th><th>Pasien / keterangan</th><th>Alat</th></tr></thead>
            <tbody>{d.beds.filter(match).map(b => (
              <tr key={b.bed_id} style={{ cursor: 'pointer' }} onClick={() => setOpen(b.bed_id)}>
                <td className="main-cell"><b>{b.label}</b></td><td data-label="Kamar">{b.room_code}</td><td data-label="Status"><StatusText s={b.status} /></td>
                <td data-label="Pasien">{b.occupant?.full_name || (b.reservation ? `Reservasi ${b.reservation.request_number}` : b.task ? (b.task.reason || 'menunggu cleaning') : '—')}</td>
                <td data-label="Alat" className="small">{b.capabilities.map(c => CAP[c]?.label).join(', ') || '—'}</td></tr>))}</tbody></table>
        </div>)}
      <Legend />
      {open && <BedPanel id={open} wards={wards} onClose={() => setOpen(null)} onChanged={load} />}
    </div>
  );
}

const ST_ICON = { available: CheckCircle2, occupied: User, reserved: Clock3, cleaning: Sparkles, maintenance: Wrench, closed: Ban };
const losDay = s => (s ? Math.max(1, Math.ceil((Date.now() - new Date(s)) / 86400000)) : null);

/* Kode bed ringkas: "HCU-MAWAR-PINK-A" di kamar "HCU-MAWAR-PINK" → "A" (kode lengkap tetap di aria-label & title) */
const shortLabel = (label, room) => { const L = String(label || ''); const R = String(room || ''); return R && L.toUpperCase().startsWith(`${R.toUpperCase()}-`) && L.length > R.length + 1 ? L.slice(R.length + 1) : L; };

function BedCard({ b, room, onOpen, i = 0, dim, flash }) {
  const o = b.occupant; const r = b.reservation; const I = ST_ICON[b.status] || CheckCircle2; const los = o && losDay(o.started_at);
  const code = shortLabel(b.label, room);
  const sub = o ? (o.patient_status === 'temporary' ? 'Tidak dikenal' : o.full_name)
    : r ? `${r.status === 'confirmed' ? 'Siap · ' : 'Dipesan · '}${r.full_name}`
      : b.task ? (b.task.kind === 'cleaning' ? 'Menunggu cleaning' : b.task.reason) : !b.is_operational ? 'Nonaktif' : 'Siap dipakai';
  return (
    <button className={`dz-bed dn-bed ${STATUS[b.status]?.cls}${dim ? ' dim' : ''}${flash ? ' flash' : ''}`} style={{ '--i': Math.min(i, 30) }} onClick={onOpen} title={b.label} aria-label={`Bed ${b.label}, ${STATUS[b.status]?.label}${o ? `, ${sub}` : ''}`}>
      <span className="dz-bed-top"><span className={`dz-code${code.length > 4 ? ' long' : ''}`}>{code}</span><span className={`dn-ic s-${b.status}`} aria-hidden="true"><I size={15} /></span></span>
      <span className="dz-state">{STATUS[b.status]?.label}{los ? ` · hari ke-${los}` : ''}</span>
      <span className="dz-sub">{o && <User size={12} aria-hidden="true" />}{sub}</span>
      {b.bed_class && b.bed_class !== 'STANDARD' && <span className={`dz-cls c-${b.bed_class}`} title={b.class_to ? `Berlaku s.d. ${b.class_to}` : undefined}>{{ EXTRA: 'Tambahan', TRANSIT: 'Transit', TEMPORARY: 'Sementara' }[b.bed_class]}</span>}
      {b.capabilities.length > 0 && <span className="bm-caps dz-caps"><Caps list={b.capabilities} size={13} /></span>}
    </button>
  );
}

const REASONS = { discharge: 'Pulang', referral: 'Dirujuk', death: 'Meninggal', cancel: 'Batal / salah input' };

function BedPanel({ id, wards, onClose, onChanged }) {
  const toast = useToast();
  const [b, setB] = useState(null);
  const [can, setCan] = useState({});
  const [ask, setAsk] = useState(null);
  const [f, setF] = useState({});
  const [encs, setEncs] = useState([]);
  const [dest, setDest] = useState({ ward: '', beds: [] });
  const load = useCallback(() => Promise.all([api(`/api/bed/beds/${id}`), api('/api/bed/dashboard', 'GET', undefined, { background: true })])
    .then(([x, dd]) => { setB(x); setCan(dd.can || {}); }).catch(e => { toast('Gagal', e.message, 'danger'); onClose(); }), [id, toast, onClose]);
  useEffect(() => { load(); }, [load]);

  async function act(body, msg) {
    try { await api(`/api/bed/beds/${id}`, 'POST', body); toast(msg); setAsk(null); setF({}); await load(); onChanged(); }
    catch (e) { toast('Tidak dapat diproses', e.message, 'danger'); }
  }
  async function res(action, msg, extra = {}) {
    try { await api(`/api/bed/reservations/${b.reservation.reservation_id}`, 'POST', { action, ...extra }); toast(msg); setAsk(null); setF({}); await load(); onChanged(); }
    catch (e) { toast('Tidak dapat diproses', e.message, 'danger'); }
  }
  useEffect(() => { if (ask === 'place') api('/api/bed/encounters').then(x => setEncs(x.filter(e => e.encounter_class === 'EMER' && !e.location))).catch(() => {}); }, [ask]);
  useEffect(() => { if (dest.ward) api(`/api/bed/ward/${dest.ward}`).then(x => setDest(d => ({ ...d, beds: x.beds.filter(y => y.status === 'available' && y.bed_id !== id) }))); }, [dest.ward, id]);

  if (!b) return <Panel title="Memuat…" onClose={onClose}><p className="muted">Memuat…</p></Panel>;
  const o = b.occupant; const t = b.transfer; const incoming = t && t.to_bed_id === b.bed_id;
  const btns = [];
  if (b.status === 'available' && b.care_type === 'igd' && (can.ward || can.allocate)) btns.push(<button key="p" className="btn primary" onClick={() => setAsk('place')}>Tempatkan pasien IGD</button>);
  if (b.status === 'available' && can.ops) btns.push(<button key="m" className="btn" onClick={() => setAsk('maint')}>Maintenance / tutup bed</button>);
  if (b.status === 'reserved' && b.reservation) {
    if (b.reservation.status === 'active' && can.ward) btns.push(<button key="c" className="btn primary" onClick={() => res('confirm', 'Ruangan siap menerima')}>Konfirmasi ruangan siap</button>);
    if (b.reservation.status === 'confirmed' && (can.allocate || can.ward)) btns.push(<button key="a" className="btn primary" onClick={() => res('allocate', 'Pasien dialokasikan')}>Alokasikan & pindahkan pasien</button>);
    if (can.allocate || can.ward) btns.push(<button key="r" className="btn" onClick={() => setAsk('release')}>Lepas reservasi</button>);
  }
  if (incoming && can.ward) btns.push(<button key="ta" className="btn primary" onClick={() => act({ action: 'transfer_accept', transfer_id: t.transfer_id }, 'Transfer diterima')}>Terima transfer</button>,
    <button key="tr" className="btn" onClick={() => act({ action: 'transfer_reject', transfer_id: t.transfer_id }, 'Transfer ditolak')}>Tolak</button>);
  if (b.status === 'occupied' && o && can.ward && !t) btns.push(<button key="d" className="btn primary" onClick={() => setAsk('discharge')}>Pasien keluar</button>, <button key="t" className="btn" onClick={() => setAsk('transfer')}>Transfer</button>);
  if (b.status === 'cleaning' && can.ops) btns.push(<button key="cd" className="btn primary" onClick={() => act({ action: 'clean_done' }, 'Bed tersedia kembali')}>Cleaning selesai & terverifikasi</button>, <button key="m2" className="btn" onClick={() => setAsk('maint')}>Perlu maintenance</button>);
  if (['maintenance', 'closed'].includes(b.status) && can.ops) btns.push(<button key="mc" className="btn primary" onClick={() => act({ action: 'maint_close' }, 'Perbaikan selesai — menunggu cleaning')}>Selesai perbaikan / buka bed</button>);

  return (
    <Panel wide onClose={onClose} title={`Bed ${b.label}`} sub={<><span>{b.building_name} / Lantai {b.level} / {b.ward_name} / Kamar {b.room_code}</span> <span className={`bs-pill ${STATUS[b.status]?.cls}`}>{STATUS[b.status]?.label}</span></>}
      footer={btns.length ? btns : <span className="muted small">Tidak ada aksi untuk Anda pada status ini.</span>}>
      <dl className="nc-facts">
        <dt>Unit</dt><dd>{CARE[b.care_type]}{b.class_code !== 'NONE' ? ` · Kelas ${b.class_code}` : ''}{b.esi_zone ? ` · ${b.esi_zone}` : ''}</dd>
        <dt>Isolasi</dt><dd>{ISO[b.isolation]}</dd>
        <dt>Alat</dt><dd>{b.capabilities.length ? b.capabilities.map(c => <span key={c} className="nc-alias">{CAP[c]?.label}</span>) : '—'}</dd>
        <dt>Gender kamar</dt><dd>{{ mixed: 'Campur', male: 'Laki-laki', female: 'Perempuan' }[b.gender_policy]}</dd>
      </dl>
      {o && <section className="bm-occ"><h4>Pasien</h4>
        <div className="bm-occ-row"><b>{o.patient_status === 'temporary' ? 'Pasien tidak dikenal' : o.full_name}</b>{o.mrn && <span className="mono">{o.mrn}</span>}
          {o.birth_date && <span>{ageOf(o.birth_date)} th</span>}<EsiChip level={o.triage_level} /></div>
        <div className="muted small">{o.encounter_number} · sejak {fmtTime(o.started_at)}</div></section>}
      {b.reservation && <section className="bm-occ"><h4>Reservasi</h4>
        <div className="bm-occ-row"><b>{b.reservation.full_name}</b><span className="mono">{b.reservation.request_number}</span><span>{b.reservation.status === 'confirmed' ? 'Ruangan siap' : 'Menunggu konfirmasi ruangan'}</span></div>
        <div className="muted small">Berlaku sampai {fmtTime(b.reservation.expires_at)} — otomatis dilepas bila lewat.</div></section>}
      {t && <div className="nc-callout warn">{incoming ? <>Transfer masuk dari bed <b>{t.from_label}</b>: {t.reason}</> : <>Menunggu penerimaan transfer ke <b>{t.to_ward} {t.to_label}</b> — lokasi asal tetap aktif sampai tujuan menerima.</>}</div>}
      {b.task && <div className="nc-callout">{b.task.kind === 'cleaning' ? 'Menunggu cleaning & verifikasi sebelum tersedia.' : `${b.task.kind === 'closed' ? 'Bed ditutup' : 'Maintenance'}: ${b.task.reason}`} <span className="muted small">sejak {fmtTime(b.task.opened_at)}</span></div>}
      <section className="nc-sec"><h4>Riwayat status</h4>
        <ol className="nc-timeline">{b.history.map(h => <li key={h.history_id}><span className="dot" aria-hidden="true" />
          <div><b>{STATUS[h.from_status]?.label || '—'} → {STATUS[h.to_status]?.label}</b><div className="muted small">{h.actor_nama || 'sistem'} · {fmtTime(h.occurred_at)}</div>{h.reason && <div className="nc-note">{h.reason}</div>}</div></li>)}</ol></section>

      {ask === 'place' && <Modal title={`Tempatkan pasien di ${b.label}`} onClose={() => setAsk(null)} footer={<button className="btn" onClick={() => setAsk(null)}>Batal</button>}>
        {!encs.length ? <p className="muted">Tidak ada pasien IGD aktif tanpa lokasi.</p> : <ul className="nc-pick">{encs.map(e => <li key={e.encounter_id}><button onClick={() => act({ action: 'place_igd', encounter_id: e.encounter_id }, 'Pasien ditempatkan')}>
          <EsiChip level={e.triage_level} /> <b>{e.patient_status === 'temporary' ? e.temp_id : e.full_name}</b> <span className="muted small">{e.encounter_number}</span></button></li>)}</ul>}
      </Modal>}
      {ask === 'discharge' && <Modal title="Pasien keluar dari bed" onClose={() => setAsk(null)}
        footer={<><button className="btn" onClick={() => setAsk(null)}>Batal</button><button className="btn primary" disabled={!f.reason} onClick={() => act({ action: 'discharge', assignment_id: o.assignment_id, reason: f.reason, note: f.note }, 'Bed menunggu cleaning')}>Simpan</button></>}>
        <div className="rg-seg">{Object.entries(REASONS).map(([k, l]) => <button key={k} type="button" className={f.reason === k ? 'on' : ''} onClick={() => setF({ ...f, reason: k })}>{l}</button>)}</div>
        <label htmlFor="dc-n">Catatan</label><input id="dc-n" value={f.note || ''} onChange={e => setF({ ...f, note: e.target.value })} />
        <p className="muted small">Bed berstatus <b>Cleaning</b> dan baru tersedia setelah cleaning diverifikasi.</p>
      </Modal>}
      {ask === 'transfer' && <Modal title="Transfer pasien" onClose={() => setAsk(null)}
        footer={<><button className="btn" onClick={() => setAsk(null)}>Batal</button><button className="btn primary" disabled={!f.to || (f.reason_text || '').trim().length < 5} onClick={() => act({ action: 'transfer_request', assignment_id: o.assignment_id, to_bed_id: f.to, reason_text: f.reason_text }, 'Permintaan transfer dikirim')}>Ajukan transfer</button></>}>
        <label htmlFor="tf-w">Ruangan tujuan</label>
        <select id="tf-w" value={dest.ward} onChange={e => setDest({ ward: e.target.value, beds: [] })}><option value="">— Pilih —</option>{wards.map(x => <option key={x.ward_id} value={x.ward_id}>{x.building.name} · Lt {x.floor.level} · {x.name}</option>)}</select>
        {dest.ward && <><label>Bed tersedia</label><div className="bm-pickbeds">{dest.beds.map(x => <button key={x.bed_id} type="button" className={f.to === x.bed_id ? 'on' : ''} onClick={() => setF({ ...f, to: x.bed_id })}>{x.label}<Caps list={x.capabilities} size={12} /></button>)}
          {!dest.beds.length && <span className="muted small">Tidak ada bed tersedia.</span>}</div></>}
        <label htmlFor="tf-r">Alasan transfer</label><input id="tf-r" value={f.reason_text || ''} onChange={e => setF({ ...f, reason_text: e.target.value })} />
        <p className="muted small">Bed tujuan dikunci; lokasi asal tetap aktif sampai ruangan tujuan menerima.</p>
      </Modal>}
      {ask === 'maint' && <Modal title="Maintenance / penutupan bed" onClose={() => setAsk(null)}
        footer={<><button className="btn" onClick={() => setAsk(null)}>Batal</button><button className="btn danger" disabled={(f.reason_text || '').trim().length < 5} onClick={() => act({ action: 'maint_open', kind: f.kind || 'maintenance', reason_text: f.reason_text }, 'Bed tidak operasional')}>Simpan</button></>}>
        <div className="rg-seg"><button type="button" className={(f.kind || 'maintenance') === 'maintenance' ? 'on' : ''} onClick={() => setF({ ...f, kind: 'maintenance' })}>Maintenance</button><button type="button" className={f.kind === 'closed' ? 'on' : ''} onClick={() => setF({ ...f, kind: 'closed' })}>Tutup bed</button></div>
        <label htmlFor="mt-r">Alasan / tiket</label><input id="mt-r" value={f.reason_text || ''} onChange={e => setF({ ...f, reason_text: e.target.value })} placeholder="mis. rem roda rusak, tiket IPSRS #…" />
      </Modal>}
      {ask === 'release' && <Modal title="Lepas reservasi" onClose={() => setAsk(null)}
        footer={<><button className="btn" onClick={() => setAsk(null)}>Batal</button><button className="btn danger" disabled={(f.reason_text || '').trim().length < 5} onClick={() => res('release', 'Reservasi dilepas', { reason: f.reason_text })}>Lepas</button></>}>
        <label htmlFor="rl-r">Alasan</label><input id="rl-r" value={f.reason_text || ''} onChange={e => setF({ ...f, reason_text: e.target.value })} />
      </Modal>}
    </Panel>
  );
}
