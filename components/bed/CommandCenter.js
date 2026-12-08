'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, BadgeCheck, BedDouble, Brush, Building2, CheckCircle2, ClipboardPlus, Clock3, Gauge, MapPinned, RefreshCw, Siren, UserRound } from 'lucide-react';
import { api } from '@/lib/client';
import { CARE, CountUp, DarkHero, ESI_TAG, PRIORITY, REQ_STATUS, syncAgo, useChanged, useClock } from './common';
import { ESI } from '../reg/IgdList';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

const DOTS = ['occupied', 'reserved', 'non_operational', 'available'];
const DOT_MAX = 48;
const waitMin = s => Math.max(0, Math.round((Date.now() - new Date(s)) / 60000));
const fmtWait = m => (m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} j ${m % 60} mnt`);

function Kpi({ tone, Icon, label, n, sub }) {
  const flash = useChanged(n);
  return (
    <div className={`cc-kpi k-${tone}${flash ? ' flash' : ''}`}>
      <span className="cc-kic" aria-hidden="true"><Icon size={20} /></span>
      <span className="cc-kt"><span>{label}</span><b><CountUp n={n} /></b>{sub && <small>{sub}</small>}</span>
    </div>
  );
}
function BorRing({ pct }) {
  const r = 30; const c = 2 * Math.PI * r; const tone = pct >= 85 ? 'hi' : pct >= 60 ? 'mid' : 'lo';
  return (
    <div className={`cc-kpi cc-bor t-${tone}`}>
      <svg viewBox="0 0 72 72" width="64" height="64" aria-hidden="true"><circle cx="36" cy="36" r={r} className="trk" /><circle cx="36" cy="36" r={r} className="val" style={{ strokeDasharray: c, strokeDashoffset: c * (1 - Math.min(100, pct) / 100) }} /></svg>
      <span className="cc-kt"><span>BOR operasional</span><b><CountUp n={pct} />%</b><small>{pct >= 85 ? 'Kapasitas kritis' : pct >= 60 ? 'Ideal (60–85%)' : 'Kapasitas longgar'}</small></span>
    </div>
  );
}

/* Room & Ward Command Center — kapasitas operasional, denah gedung bertingkat, antrean IGD, permintaan bed */
export default function CommandCenter() {
  const [d, setD] = useState(null);
  const [bld, setBld] = useState(null);
  const [care, setCare] = useState('');
  const [onlyFree, setOnlyFree] = useState(false);
  const [, force] = useState(0);
  const clock = useClock();
  const load = useCallback(() => api('/api/bed/dashboard', 'GET', undefined, { background: true }).then(setD).catch(() => setD(x => x || { error: true })), []);
  useEffect(() => { load(); const i = setInterval(fallbackPoll(load), 20000); const t = setInterval(() => force(n => n + 1), 15000); return () => { clearInterval(i); clearInterval(t); }; }, [load]);
  useRealtime(['bed'], () => load(), { wait: 800 });

  const buildings = useMemo(() => {
    const m = new Map();
    for (const w of d?.wards || []) {
      if (!m.has(w.building_id)) m.set(w.building_id, { id: w.building_id, code: w.building_code, name: w.building_name, floors: new Map(), total: 0, occupied: 0, available: 0 });
      const b = m.get(w.building_id); b.total += w.total; b.occupied += w.occupied; b.available += w.available;
      if (!b.floors.has(w.floor_id)) b.floors.set(w.floor_id, { id: w.floor_id, level: w.level, name: w.floor_name, wards: [] });
      b.floors.get(w.floor_id).wards.push(w);
    }
    return [...m.values()].filter(b => b.total).map(b => ({ ...b, floors: [...b.floors.values()].sort((x, y) => x.level - y.level) }));
  }, [d]);
  const cares = useMemo(() => [...new Set((d?.wards || []).filter(w => w.total).map(w => w.care_type))], [d]);
  const cur = buildings.find(b => b.id === bld) || buildings[0];

  if (!d) return <div className="bm"><div className="cc-skel" aria-hidden="true">{[0, 1, 2, 3].map(i => <span key={i} />)}</div></div>;
  const s = d.byStatus || {};
  const total = Object.values(s).reduce((a, b) => a + b, 0);
  const off = (s.cleaning || 0) + (s.maintenance || 0) + (s.closed || 0);
  const operational = total - (s.maintenance || 0) - (s.closed || 0);
  const bor = operational ? Math.round(((s.occupied || 0) / operational) * 100) : 0;
  const floors = (cur?.floors || []).map(f => ({ ...f, wards: f.wards.filter(w => (!care || w.care_type === care) && (!onlyFree || w.available > 0)) })).filter(f => f.wards.length).reverse();
  const distr = [['available', s.available], ['occupied', s.occupied], ['reserved', s.reserved], ['cleaning', s.cleaning], ['maintenance', (s.maintenance || 0) + (s.closed || 0)]];

  return (
    <div className="bm cc">
      <DarkHero title="Room & Ward Command Center" sub="RSUD R.T. Notopuro • Gedung / Lantai / Ruangan / Kamar / Bed"
        right={<><span className="bm-live"><i aria-hidden="true" /> LIVE • {clock} WIB</span><button className="bm-sync" onClick={load} title="Muat ulang"><RefreshCw size={14} /> {syncAgo(d.synced_at)}</button></>} />

      {!total ? (
        <section className="bm-empty">
          <MapPinned size={40} aria-hidden="true" />
          <h3>Belum ada data gedung & bed</h3>
          <p>Inventaris gedung, lantai, ruangan, kamar, dan bed wajib diverifikasi fisik oleh IPSRS & Kepala Ruang, lalu dimasukkan di <b>Master Data Integration › Lokasi & Ruangan</b>.</p>
          {d.can?.master && <Link className="btn primary" href="/master/lokasi">Buka Master Lokasi</Link>}
        </section>
      ) : <>
        <div className="cc-kpis">
          <Kpi tone="ok" Icon={CheckCircle2} label="Bed siap" n={s.available || 0} sub={`dari ${total} bed`} />
          <Kpi tone="occ" Icon={UserRound} label="Terisi" n={s.occupied || 0} sub={`${operational} bed operasional`} />
          <Kpi tone="res" Icon={Clock3} label="Reservasi" n={s.reserved || 0} sub={`${d.requests.length} permintaan berjalan`} />
          <Kpi tone="off" Icon={Brush} label="Tidak operasional" n={off} sub={`${s.cleaning || 0} cleaning · ${s.maintenance || 0} maint. · ${s.closed || 0} tutup`} />
          <BorRing pct={bor} />
        </div>
        <div className="cc-distr" role="img" aria-label={distr.map(([k, n]) => `${k} ${n || 0}`).join(', ')}>
          {distr.filter(([, n]) => n).map(([k, n]) => <i key={k} className={`d-${k}`} style={{ flexGrow: n }} title={`${n}`} />)}
        </div>

        {d.capacity && <Link href="/bed/kapasitas" className="cc-cap" title="Buka Kapasitas & SK">
          <span><small>TT SK</small><b>{d.capacity.lines.sk_open}</b></span>
          <span><small>TT real (SIMKAR)</small><b>{d.capacity.lines.real}</b></span>
          <span><small>Bed sistem</small><b>{d.capacity.system.beds}</b></span>
          <span className={d.capacity.system.verified < d.capacity.system.beds ? 'warn' : 'ok'}><small><BadgeCheck size={11} /> Terverifikasi</small><b>{d.capacity.system.verified}</b></span>
          <span><small>Tambahan · transit</small><b>{d.capacity.system.extra} · {d.capacity.system.transit}</b></span>
          <em>Kapasitas & SK <ArrowRight size={13} /></em>
        </Link>}

        <div className="bm-grid">
          <section className="bm-card cc-map">
            <header><h3><Building2 size={18} /> Denah gedung & ruangan</h3><Link href="/bed/denah" className="muted small">Denah bed <ArrowRight size={12} /></Link></header>
            {buildings.length > 1 && <div className="cc-blds" role="tablist" aria-label="Gedung">{buildings.map(b => {
              const p = b.total ? Math.round((b.occupied / b.total) * 100) : 0;
              return <button key={b.id} role="tab" aria-selected={cur?.id === b.id} className={`cc-bld${cur?.id === b.id ? ' on' : ''}`} onClick={() => setBld(b.id)}>
                <b>{b.name}</b><small><span className="t-ok">{b.available} siap</span> · {b.total} bed</small><span className="cc-mini"><i style={{ width: `${p}%` }} /></span></button>;
            })}</div>}
            <div className="cc-filter">
              <div className="cc-chips" role="group" aria-label="Jenis ruangan">
                <button className={!care ? 'on' : ''} aria-pressed={!care} onClick={() => setCare('')}>Semua</button>
                {cares.map(c => <button key={c} className={care === c ? 'on' : ''} aria-pressed={care === c} onClick={() => setCare(care === c ? '' : c)}>{CARE[c]}</button>)}
              </div>
              <label className="cc-free"><input type="checkbox" checked={onlyFree} onChange={e => setOnlyFree(e.target.checked)} /> Ada bed siap</label>
            </div>
            <div className="cc-floors" key={`${cur?.id}-${care}-${onlyFree}`}>
              {!floors.length && <p className="muted small">Tidak ada ruangan yang cocok dengan filter.</p>}
              {floors.map((f, fi) => (
                <div key={f.id} className="cc-floor" style={{ '--fi': fi }}>
                  <span className="cc-lv" aria-hidden="true"><small>LT</small>{f.level}</span>
                  <ul className="cc-wards">{f.wards.map((w, wi) => {
                    const occ = w.total ? Math.round((w.occupied / w.total) * 100) : 0;
                    let k = 0; const dots = DOTS.flatMap(st => Array.from({ length: w[st] || 0 }, () => st)).slice(0, DOT_MAX);
                    return (
                      <li key={w.ward_id} style={{ '--wi': wi }}><Link href={`/bed/denah?ward=${w.ward_id}`} className={`cc-ward care-${w.care_type}${w.available ? '' : ' full'}`} title={`Buka denah ${w.name}`}>
                        <span className="cc-wh"><b>{w.name}</b><span className={`cc-pct ${occ >= 85 ? 'hi' : occ >= 60 ? 'mid' : 'lo'}`}>{occ}%</span></span>
                        <span className="cc-wsub">{CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''}{w.esi_zone ? ` · ${w.esi_zone}` : ''}</span>
                        <span className="cc-dots" aria-label={`${w.available} siap, ${w.occupied} terisi, ${w.reserved} reservasi, ${w.non_operational} tidak operasional dari ${w.total}`}>
                          {dots.map(st => <i key={k++} className={`d-${st}`} style={{ '--di': k }} />)}{w.total > DOT_MAX && <em>+{w.total - DOT_MAX}</em>}</span>
                        <span className="cc-wc"><b className="t-ok"><CountUp n={w.available} /></b> siap <span className="muted">/ {w.total} bed</span>{!w.available && <span className="cc-full">PENUH</span>}</span>
                      </Link></li>);
                  })}</ul>
                </div>))}
            </div>
          </section>

          <section className="bm-card cc-q">
            <header><h3><Siren size={18} /> Prioritas klinis • Antrean IGD</h3><Link href="/pendaftaran/igd" className="muted small">IGD <ArrowRight size={12} /></Link></header>
            {!d.igdQueue.length && <div className="cc-calm"><CheckCircle2 size={28} aria-hidden="true" /><span>Tidak ada pasien IGD yang menunggu.</span></div>}
            <ul className="cc-queue">
              {d.igdQueue.slice(0, 12).map((p, i) => {
                const tag = ESI_TAG[p.triage_level]; const m = waitMin(p.created_at); const urgent = p.triage_level && p.triage_level <= 2 && !p.location;
                return (
                  <li key={p.encounter_id} className={`esi-l${p.triage_level || 0}${urgent ? ' urgent' : ''}`} style={{ '--i': i }}>
                    <span className="cc-esi" aria-hidden="true">{p.triage_level || '?'}</span>
                    <div className="bm-q-who"><b>{p.patient_status === 'temporary' ? 'Pasien tidak dikenal' : p.full_name}</b>
                      <span className="muted small">{p.triage_level ? ESI[p.triage_level].label : 'Belum triase'}{p.location ? ` • ${p.location}` : ''} • <Clock3 size={11} aria-hidden="true" /> {fmtWait(m)}</span></div>
                    <div className="bm-q-r">
                      {tag ? <span className={`bm-tag ${tag[1]}`}>{tag[0]}</span> : <span className="bm-tag esi-0">TRIASE</span>}
                      {p.request_status ? <span className="muted small">{REQ_STATUS[p.request_status]}</span>
                        : d.can?.request && <Link className="btn sm" href={`/bed/permintaan?encounter=${p.encounter_id}`}><ClipboardPlus size={13} /> Ajukan bed</Link>}
                    </div>
                  </li>);
              })}
            </ul>
          </section>
        </div>

        <section className="bm-card">
          <header><h3><BedDouble size={18} /> Permintaan bed • Hybrid allocation</h3><Link href="/bed/permintaan" className="muted small">Semua permintaan <ArrowRight size={12} /></Link></header>
          {!d.requests.length ? <div className="cc-calm"><Gauge size={28} aria-hidden="true" /><span>Tidak ada permintaan bed yang berjalan.</span></div> : (
            <div className="bm-table cc-req">
              <div className="bm-tr bm-th"><span>Encounter</span><span>Kebutuhan klinis</span><span>Rekomendasi / bed</span><span>Proses</span></div>
              {d.requests.map((r, i) => (
                <Link key={r.request_id} href={`/bed/permintaan?id=${r.request_id}`} className="bm-tr" style={{ '--i': i }}>
                  <span data-label="Encounter"><b className="mono">{r.encounter_number}</b><span className="muted small">{r.full_name} · {r.request_number}</span></span>
                  <span data-label="Kebutuhan">{CARE[r.target_care_type]}{r.needs?.length ? ` • ${r.needs.join(', ')}` : ''}{r.isolation_need !== 'none' ? ` • isolasi ${r.isolation_need}` : ''}
                    <span className={`bm-prio p-${r.clinical_priority}`}>{PRIORITY[r.clinical_priority][0]}</span></span>
                  <span data-label="Bed">{r.reservation ? `${r.reservation.building} › Lt ${r.reservation.level} › ${r.reservation.ward} › Kamar ${r.reservation.room} › Bed ${r.reservation.bed}`
                    : r.recommendation ? `${r.recommendation.building_name} › Lt ${r.recommendation.level} › ${r.recommendation.ward_name} › Kamar ${r.recommendation.room_name || r.recommendation.room_code} › Bed ${r.recommendation.label}` : <span className="t-warn">Tidak ada bed layak</span>}
                    <span className="muted small">DPJP {r.dpjp_display || r.dpjp_name}</span></span>
                  <span data-label="Proses" className={`bm-proc s-${r.status}`}>{r.status === 'submitted' ? (r.recommendation ? 'Siap reservasi' : 'Menunggu bed') : REQ_STATUS[r.status]}</span>
                </Link>))}
            </div>)}
        </section>
      </>}
    </div>
  );
}
