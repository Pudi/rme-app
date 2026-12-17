'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Banknote, BedDouble, ChevronLeft, ChevronRight, CircleDollarSign, Gauge, RefreshCw, Search, TriangleAlert, TrendingUp, Wallet, Users } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import { useCan } from '@/components/Shell';
import CostPanel from '@/components/bil/CostPanel';
import { BasisBadge, CAP_STATE, CatBar, rupiah, rupiahShort } from '@/components/bil/common';
import { MppHero, Skel, Empty, LosBadge, fmtD } from './common';

const ymd = d => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta' }).format(d);
const SORTS = [['cost', 'Biaya tertinggi'], ['perday', 'Biaya per hari'], ['ratio', '% plafon'], ['los', 'LOS terlama'], ['name', 'Nama']];

/* Dashboard biaya riil MPP: pasien rawat inap AKTIF (berjalan) dan TIDAK AKTIF (sudah pulang, per periode).
   Angka sama persis dengan Kasir/EHR (satu mesin biaya); MPP tidak memasukkan biaya — hanya memantau & mengisi plafon bila berwenang. */
export default function CostBoard() {
  const toast = useToast();
  const census = useCan('svc.mpp.census').read;
  const [f, setF] = useState({ status: 'active', from: ymd(new Date(Date.now() - 29 * 86400000)), to: ymd(new Date()), building: '', ward: '', payer: '', q: '', sort: 'cost', page: 1 });
  const [d, setD] = useState(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState(null);
  const set = p => setF(x => ({ ...x, page: 1, ...p }));
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try { setD(await api(`/api/bil/board?${new URLSearchParams({ ...f, page: f.page, limit: 15 })}`, 'GET', null, { background: bg })); }
    catch (e) { toast('Gagal memuat biaya', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => load(), f.q ? 300 : 0); return () => clearTimeout(t); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (f.status !== 'active') return undefined; const t = setInterval(() => load(true), 120000); return () => clearInterval(t); }, [load, f.status]);

  const wards = useMemo(() => (d?.facets.wards || []).filter(w => !f.building || w.building_id === f.building), [d, f.building]);
  const k = d?.kpi;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.limit)) : 1;
  const maxWard = Math.max(1, ...(d?.by_ward || []).map(w => w.total));
  const done = f.status === 'done';            // pilihan filter
  const isDone = d ? d.status === 'done' : done; // jenis data yang sedang tampil (bisa tertinggal sesaat saat berganti filter)

  return (
    <div className="mp">
      <MppHero title="Biaya Riil Pasien" active="svc.mpp.cost"
        sub="Biaya berjalan pasien rawat inap aktif dan biaya final pasien pulang — dihitung dari tarif Master Tarif atas layanan yang sudah tercatat (bed, visite, tindakan, penunjang, ventilator, resep)."
        right={<button className="btn mp-ghost" onClick={() => load()} disabled={busy} aria-label="Muat ulang"><RefreshCw size={16} className={busy ? 'spin' : ''} /> <span className="hide-sm">Perbarui</span></button>}>
        <div className="mp-filters" role="group" aria-label="Filter biaya">
          <div className="seg bl-seg-h" role="group" aria-label="Status pasien">
            <button type="button" className={!done ? 'on' : ''} onClick={() => set({ status: 'active' })}>Aktif (berjalan)</button>
            <button type="button" className={done ? 'on' : ''} onClick={() => set({ status: 'done' })}>Tidak aktif (pulang)</button>
          </div>
          {done && <>
            <input className="field" type="date" value={f.from} max={f.to} onChange={e => set({ from: e.target.value })} aria-label="Pulang dari tanggal" />
            <input className="field" type="date" value={f.to} min={f.from} max={ymd(new Date())} onChange={e => set({ to: e.target.value })} aria-label="Pulang sampai tanggal" /></>}
          <select className="field" value={f.building} onChange={e => set({ building: e.target.value, ward: '' })} aria-label="Gedung"><option value="">Semua gedung</option>{d?.facets.buildings.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
          <select className="field" value={f.ward} onChange={e => set({ ward: e.target.value })} aria-label="Ruangan"><option value="">Semua ruangan</option>{wards.map(w => <option key={w.id} value={w.id}>{w.name}</option>)}</select>
          <select className="field" value={f.payer} onChange={e => set({ payer: e.target.value })} aria-label="Penjamin"><option value="">Semua penjamin</option>{d?.facets.payers.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
        </div>
      </MppHero>

      {!d ? <Skel n={5} h={92} /> : (
        <>
          {d.price_basis.mode !== 'RESMI' && <div className="bl-banner" role="note"><TriangleAlert size={16} aria-hidden="true" />
            <span><b>{d.price_basis.mode === 'ESTIMASI' ? 'Angka estimasi.' : 'Belum ada dasar tarif.'}</b> {d.price_basis.mode === 'ESTIMASI' ? `Dihitung dari daftar tarif simulasi ${d.price_basis.fallback?.name || ''} karena belum ada daftar tarif resmi yang berlaku di Master Tarif.` : 'Isi Master Tarif agar biaya dapat dihitung.'}</span></div>}

          <section className="mp-kpis" aria-label="Indikator biaya">
            <Kpi i={0} icon={Users} tone="brand" label={isDone ? 'Pasien pulang' : 'Pasien aktif'} v={k.patients.toLocaleString('id-ID')} sub={isDone && d.period ? `${fmtD(d.period.from)} – ${fmtD(d.period.to)}` : 'rawat inap saat ini'} />
            <Kpi i={1} icon={Wallet} tone="teal" label={isDone ? 'Total biaya riil' : 'Biaya berjalan total'} v={rupiahShort(k.total_cost)} sub={rupiah(k.total_cost)} />
            <Kpi i={2} icon={Banknote} tone="indigo" label="Rata-rata per pasien" v={rupiahShort(k.avg_cost)} sub={`±${rupiahShort(k.avg_per_day)} per hari rawat`} />
            <Kpi i={3} icon={CircleDollarSign} tone="violet" label="Biaya tertinggi" v={rupiahShort(k.max_cost)} sub="satu episode" />
            <Kpi i={4} icon={Gauge} tone={k.over_cap ? 'rose' : 'amber'} label="Pasien JKN vs plafon" v={`${k.jkn_capped}/${k.jkn_patients}`} warn={k.over_cap > 0}
              sub={k.jkn_patients ? (k.jkn_capped ? `${k.over_cap} melebihi · ${k.warn_cap} mendekati (≥${d.warn_pct}%)` : 'plafon INA-CBG belum diisi') : 'tidak ada pasien JKN'} />
            <Kpi i={5} icon={TriangleAlert} tone={k.unpriced_patients ? 'amber' : 'brand'} label="Biaya belum lengkap" v={k.unpriced_patients.toLocaleString('id-ID')} warn={k.unpriced_patients > 0}
              sub={k.unpriced_patients ? 'ada item belum bertarif' : k.estimate_patients ? `${k.estimate_patients} memakai tarif estimasi` : 'semua item bertarif'} />
          </section>

          <div className="mp-grid">
            <section className="card mp-card" style={{ '--i': 1 }}>
              <header className="mp-card-h"><h3><TrendingUp size={17} aria-hidden="true" /> Komposisi biaya</h3></header>
              <CatBar by={d.by_cat} total={k.total_cost} />
            </section>
            <section className="card mp-card" style={{ '--i': 2 }}>
              <header className="mp-card-h"><h3><BedDouble size={17} aria-hidden="true" /> Per ruangan</h3></header>
              <ul className="mp-wards">{d.by_ward.map((w, i) => (
                <li key={w.ward} style={{ '--i': i }}><span className="mp-wn">{w.ward}</span><span className="mp-wv"><b>{rupiahShort(w.total)}</b> · {w.n} pasien · ±{rupiahShort(w.avg)}</span>
                  <span className="mp-bar"><span style={{ '--w': `${(w.total / maxWard) * 100}%` }} /></span></li>))}
                {!d.by_ward.length && <li className="muted">Belum ada data.</li>}</ul>
            </section>
            <section className="card mp-card" style={{ '--i': 3 }}>
              <header className="mp-card-h"><h3><Wallet size={17} aria-hidden="true" /> Per penjamin</h3></header>
              <ul className="mp-wards">{d.by_payer.map((p, i) => (
                <li key={p.payer} style={{ '--i': i }}><span className="mp-wn">{p.payer}</span><span className="mp-wv"><b>{rupiahShort(p.total)}</b> · {p.n} pasien</span>
                  <span className="mp-bar"><span style={{ '--w': `${(p.total / Math.max(1, d.by_payer[0].total)) * 100}%` }} /></span></li>))}
                {!d.by_payer.length && <li className="muted">Belum ada data.</li>}</ul>
              {k.jkn_capped > 0 && <p className="bl-jknnote">JKN: biaya riil {rupiahShort(k.jkn_capped_cost)} dari plafon {rupiahShort(k.jkn_cap_total)} ({k.jkn_cap_total ? Math.round((k.jkn_capped_cost / k.jkn_cap_total) * 100) : 0}%) pada {k.jkn_capped} pasien yang plafonnya sudah diisi.</p>}
            </section>
          </div>

          <section className="card mp-card bl-board" aria-label="Daftar pasien">
            <header className="mp-card-h"><h3><Users size={17} aria-hidden="true" /> {isDone ? 'Pasien pulang' : 'Pasien aktif'} · {d.total.toLocaleString('id-ID')}</h3>
              <div className="bl-bh">
                <label className="field kp-search"><Search size={15} aria-hidden="true" /><input value={f.q} onChange={e => set({ q: e.target.value })} placeholder="Cari nama, No. RM, ruangan, DPJP…" aria-label="Cari pasien" /></label>
                <select value={f.sort} onChange={e => set({ sort: e.target.value })} aria-label="Urutkan">{SORTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div></header>
            {d.items.length === 0 ? <Empty icon={Wallet} title="Tidak ada pasien">Ubah filter atau periode.</Empty> : (
              <div className="tbl-wrap"><table className="tbl cardify bl-tbl"><thead><tr><th>Pasien</th><th>Ruangan</th><th>LOS</th><th>Penjamin</th><th className="num">Biaya riil</th><th className="num">Per hari</th><th>Plafon INA-CBG</th><th>Status biaya</th></tr></thead>
                <tbody>{d.items.map(i => (
                  <tr key={i.encounter_id} className={i.masked ? 'bl-mask' : ''}>
                    <td data-label="Pasien"><button type="button" className="bl-link" disabled={i.masked} onClick={() => setSel(i)}><b>{i.full_name}</b></button><small className="muted block">{i.mrn}{i.dx_code ? ` · ${i.dx_code}` : ''}</small></td>
                    <td data-label="Ruangan">{i.ward_name || '—'}<small className="muted block">{i.bed_label || ''}{i.class_code && i.class_code !== 'NONE' ? ` · Kls ${i.class_code}` : ''}</small></td>
                    <td data-label="LOS">{i.actual_los} hr<small className="block"><LosBadge s={i.los_state} /></small></td>
                    <td data-label="Penjamin">{i.payer_name || i.payer_code || '—'}</td>
                    <td data-label="Biaya riil" className="num"><b>{i.basis === 'KOSONG' ? '—' : `${i.is_estimate ? '≈ ' : ''}${rupiah(i.total)}`}</b></td>
                    <td data-label="Per hari" className="num">{i.total ? rupiahShort(i.per_day) : '—'}</td>
                    <td data-label="Plafon">{i.cap ? <span className={`bl-capm s-${CAP_STATE[i.cap.state][1]}`}><b>{i.cap.ratio}%</b> dari {rupiahShort(i.cap.cbg_tariff)}<small>{i.cap.headroom >= 0 ? `sisa ${rupiahShort(i.cap.headroom)}` : `lebih ${rupiahShort(-i.cap.headroom)}`}</small></span> : <span className="muted">{i.payer_group === 'jkn' || i.payer_code === 'BPJS' ? 'belum diisi' : '—'}</span>}</td>
                    <td data-label="Status">{i.unpriced > 0 ? <span className="bl-flag w"><TriangleAlert size={12} aria-hidden="true" /> {i.unpriced} belum bertarif</span> : <BasisBadge basis={i.basis} small />}
                      {i.pending && (i.pending.rx > 0 || i.pending.orders > 0) && <small className="muted block">{i.pending.rx + i.pending.orders} menunggu diproses</small>}</td>
                  </tr>))}</tbody></table></div>)}
            {pages > 1 && <nav className="kp-pager" aria-label="Halaman"><button className="btn sm" disabled={f.page <= 1} onClick={() => setF(x => ({ ...x, page: x.page - 1 }))} aria-label="Sebelumnya"><ChevronLeft size={15} /></button>
              <span className="muted small">Halaman {f.page} dari {pages}</span>
              <button className="btn sm" disabled={f.page >= pages} onClick={() => setF(x => ({ ...x, page: x.page + 1 }))} aria-label="Berikutnya"><ChevronRight size={15} /></button></nav>}
            {!census && <p className="muted small">Identitas pasien disamarkan: akun Anda tidak memiliki akses Sensus MPP. Agregat biaya tetap ditampilkan.</p>}
            {d.items.some(i => i.masked) && census && <p className="muted small">Pasien di luar cakupan unit/tim Anda tampil dengan inisial; rincian hanya untuk pasien dalam cakupan.</p>}
          </section>
        </>
      )}

      {sel && <Modal title={`${sel.full_name} · ${sel.mrn}`} wide onClose={() => { setSel(null); load(true); }}>
        <CostPanel id={sel.encounter_id} embedded />
        {census && <p className="bl-lnk"><Link href={`/mpp/kasus/${sel.encounter_id}`}>Buka Patient Case di MPP →</Link></p>}
      </Modal>}
    </div>
  );
}

function Kpi({ i, icon: I, tone, label, v, sub, warn }) {
  return (
    <div className={`mp-kpi t-${tone}`} style={{ '--i': i }}>
      <span className="mp-kic" aria-hidden="true"><I size={20} /></span>
      <span className="mp-kt"><b>{v}</b><span>{label}</span><small className={warn ? 't-bad' : ''}>{sub}</small></span>
    </div>
  );
}
