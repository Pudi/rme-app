'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Building2, ClipboardPlus, MapPinned, RefreshCw } from 'lucide-react';
import { api } from '@/lib/client';
import { CARE, DarkHero, ESI_TAG, PRIORITY, REQ_STATUS, syncAgo, useClock } from './common';
import { ESI } from '../reg/IgdList';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Room & Ward Command Center — kapasitas operasional, denah gedung bertingkat, antrean IGD, permintaan bed */
export default function CommandCenter() {
  const [d, setD] = useState(null);
  const [bld, setBld] = useState(null);
  const [, force] = useState(0);
  const clock = useClock();
  const load = useCallback(() => api('/api/bed/dashboard', 'GET', undefined, { background: true }).then(setD).catch(() => setD(x => x || { error: true })), []);
  useEffect(() => { load(); const i = setInterval(fallbackPoll(load), 20000); const t = setInterval(() => force(n => n + 1), 5000); return () => { clearInterval(i); clearInterval(t); }; }, [load]);
  useRealtime(['bed'], () => load(), { wait: 800 });

  const buildings = useMemo(() => {
    const m = new Map();
    for (const w of d?.wards || []) {
      if (!m.has(w.building_id)) m.set(w.building_id, { id: w.building_id, code: w.building_code, name: w.building_name, floors: new Map() });
      const b = m.get(w.building_id);
      if (!b.floors.has(w.floor_id)) b.floors.set(w.floor_id, { id: w.floor_id, level: w.level, name: w.floor_name, wards: [] });
      b.floors.get(w.floor_id).wards.push(w);
    }
    return [...m.values()].map(b => ({ ...b, floors: [...b.floors.values()].sort((x, y) => x.level - y.level) }));
  }, [d]);
  const cur = buildings.find(b => b.id === bld) || buildings[0];

  if (!d) return <p className="muted">Memuat…</p>;
  const s = d.byStatus || {};
  const total = Object.values(s).reduce((a, b) => a + b, 0);
  const operational = total - (s.maintenance || 0) - (s.closed || 0);
  const bor = operational ? Math.round(((s.occupied || 0) / operational) * 100) : 0;

  return (
    <div className="bm">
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
        <div className="bm-kpis">
          <div className="bm-kpi k-ok"><span>Bed siap</span><b>{s.available || 0}</b></div>
          <div className="bm-kpi k-occ"><span>Terisi</span><b>{s.occupied || 0}</b><small>BOR operasional {bor}%</small></div>
          <div className="bm-kpi k-res"><span>Reservasi</span><b>{s.reserved || 0}</b></div>
          <div className="bm-kpi k-off"><span>Tidak operasional</span><b>{(s.cleaning || 0) + (s.maintenance || 0) + (s.closed || 0)}</b>
            <small>{s.cleaning || 0} cleaning · {s.maintenance || 0} maintenance · {s.closed || 0} ditutup</small></div>
        </div>

        <div className="bm-grid">
          <section className="bm-card">
            <header><h3>Denah gedung & ruangan</h3>
              {buildings.length > 1 && <div className="seg">{buildings.map(b => <button key={b.id} className={cur?.id === b.id ? 'on' : ''} onClick={() => setBld(b.id)}><Building2 size={14} /> {b.name}</button>)}</div>}</header>
            <div className="bm-floors">
              {cur?.floors.slice().reverse().map(f => (
                <div key={f.id} className="bm-floor">
                  <div className="bm-floor-h"><b>Lantai {f.level}</b><span className="muted small">{f.wards.map(w => w.name).join(' • ')}</span></div>
                  <ul>{f.wards.map(w => {
                    const occ = w.total ? Math.round((w.occupied / w.total) * 100) : 0;
                    return (
                      <li key={w.ward_id}><Link href={`/bed/denah?ward=${w.ward_id}`} className="bm-ward">
                        <span className="bm-ward-n"><b>{w.name}</b><span className="muted small">{CARE[w.care_type]}{w.class_code !== 'NONE' ? ` · Kelas ${w.class_code}` : ''}{w.esi_zone ? ` · ${w.esi_zone}` : ''}</span></span>
                        <span className="bm-bar" aria-label={`${w.available} tersedia, ${w.occupied} terisi, ${w.reserved} reservasi, ${w.non_operational} tidak operasional dari ${w.total}`}>
                          {['occupied', 'reserved', 'non_operational', 'available'].map(k => w[k] ? <i key={k} className={`b-${k}`} style={{ flex: w[k] }} /> : null)}</span>
                        <span className="bm-ward-c"><b className="t-ok">{w.available}</b> siap <span className="muted">/ {w.total} · {occ}%</span></span>
                      </Link></li>);
                  })}</ul>
                </div>))}
            </div>
          </section>

          <section className="bm-card">
            <header><h3>Prioritas klinis • Antrean IGD</h3><Link href="/pendaftaran/igd" className="muted small">IGD <ArrowRight size={12} /></Link></header>
            {!d.igdQueue.length && <p className="muted small">Tidak ada pasien IGD yang menunggu.</p>}
            <ul className="bm-queue">
              {d.igdQueue.slice(0, 12).map(p => {
                const tag = ESI_TAG[p.triage_level];
                return (
                  <li key={p.encounter_id}>
                    <div className="bm-q-who"><b>{p.patient_status === 'temporary' ? 'Pasien tidak dikenal' : p.full_name}</b>
                      <span className="muted small">{p.triage_level ? `ESI ${p.triage_level} • ${ESI[p.triage_level].label}` : 'Belum triase'}{p.location ? ` • ${p.location}` : ''}</span></div>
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
          <header><h3>Permintaan bed • Hybrid allocation</h3><Link href="/bed/permintaan" className="muted small">Semua permintaan <ArrowRight size={12} /></Link></header>
          {!d.requests.length ? <p className="muted small">Tidak ada permintaan bed yang berjalan.</p> : (
            <div className="bm-table">
              <div className="bm-tr bm-th"><span>Encounter</span><span>Kebutuhan klinis</span><span>Rekomendasi / bed</span><span>Proses</span></div>
              {d.requests.map(r => (
                <Link key={r.request_id} href={`/bed/permintaan?id=${r.request_id}`} className="bm-tr">
                  <span data-label="Encounter"><b className="mono">{r.encounter_number}</b><span className="muted small">{r.full_name} · {r.request_number}</span></span>
                  <span data-label="Kebutuhan">{CARE[r.target_care_type]}{r.needs?.length ? ` • ${r.needs.join(', ')}` : ''}{r.isolation_need !== 'none' ? ` • isolasi ${r.isolation_need}` : ''}
                    <span className={`bm-prio p-${r.clinical_priority}`}>{PRIORITY[r.clinical_priority][0]}</span></span>
                  <span data-label="Bed">{r.reservation ? `${r.reservation.building} / Lt ${r.reservation.level} / ${r.reservation.ward} ${r.reservation.bed}`
                    : r.recommendation ? `${r.recommendation.building_name} / Lt ${r.recommendation.level} / ${r.recommendation.ward_name} ${r.recommendation.label}` : <span className="t-warn">Tidak ada bed layak</span>}</span>
                  <span data-label="Proses" className={`bm-proc s-${r.status}`}>{r.status === 'submitted' ? (r.recommendation ? 'Siap reservasi' : 'Menunggu bed') : REQ_STATUS[r.status]}</span>
                </Link>))}
            </div>)}
        </section>
      </>}
    </div>
  );
}
