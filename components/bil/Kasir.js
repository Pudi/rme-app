'use client';
import { useCallback, useEffect, useState } from 'react';
import { BedDouble, ChevronLeft, ChevronRight, Receipt, RefreshCw, Search, Siren, Stethoscope, TriangleAlert } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '@/components/ui';
import CostPanel from './CostPanel';
import { BasisBadge, CAP_STATE, rupiah, rupiahShort } from './common';

const TYPES = [['', 'Semua'], ['RI', 'Rawat inap'], ['IGD', 'IGD'], ['RJ', 'Rawat jalan']];
const STATUS = [['active', 'Aktif'], ['done', 'Selesai 30 hari'], ['all', 'Semua']];

/* Kasir / Billing: daftar episode (aktif & selesai) dengan total biaya berjalan + rincian dan entri biaya di sisi kanan.
   Layar lebar: master–detail; ponsel: rincian terbuka sebagai dialog. */
function useWide() {
  const [w, setW] = useState(false);
  useEffect(() => { const m = window.matchMedia('(min-width: 1060px)'); const f = () => setW(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f); }, []);
  return w;
}

export default function Kasir() {
  const toast = useToast();
  const wide = useWide();
  const [f, setF] = useState({ q: '', status: 'active', type: '', payer: '', page: 1 });
  const [d, setD] = useState(null);
  const [sel, setSel] = useState(null);
  const [busy, setBusy] = useState(false);
  const [tick, setTick] = useState(0);
  const load = useCallback(async (bg = false) => {
    setBusy(true);
    try { setD(await api(`/api/bil/patients?${new URLSearchParams({ q: f.q, status: f.status, type: f.type, payer: f.payer, page: f.page })}`, 'GET', null, { background: bg })); }
    catch (e) { toast('Gagal memuat', e.message, 'danger'); } finally { setBusy(false); }
  }, [f, toast]);
  useEffect(() => { const t = setTimeout(() => load(), f.q ? 300 : 0); return () => clearTimeout(t); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (wide && !sel && d?.items?.length) setSel(d.items[0].encounter_id); }, [wide, d]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = p => setF(x => ({ ...x, page: 1, ...p }));
  const pages = d ? Math.max(1, Math.ceil(d.total / d.limit)) : 1;
  const sum = d?.items?.reduce((n, x) => n + x.total, 0) || 0;
  const cur = d?.items?.find(x => x.encounter_id === sel);
  const refreshAll = () => { load(true); setTick(x => x + 1); };

  return (
    <div className="bl-page">
      <div className="rg-head"><div><h2><Receipt size={22} aria-hidden="true" /> Biaya Pasien</h2>
        <p className="muted">Biaya berjalan semua episode — dihitung otomatis dari bed, visite, tindakan, penunjang, ventilator, dan resep yang diserahkan. Petugas hanya menambah yang belum tercatat di modul sumber.</p></div>
        <button type="button" className="btn" onClick={refreshAll} disabled={busy}><RefreshCw size={16} className={busy ? 'spin' : ''} aria-hidden="true" /> Perbarui</button></div>

      <section className="bl-kpis" aria-label="Ringkasan">
        <div><small>Episode {STATUS.find(s => s[0] === f.status)?.[1].toLowerCase()}</small><b>{d ? d.total.toLocaleString('id-ID') : '—'}</b></div>
        <div><small>Total biaya halaman ini</small><b>{d ? rupiahShort(sum) : '—'}</b></div>
        <div><small>Dasar tarif</small>{d ? <BasisBadge basis={d.price_basis.mode} /> : <b>—</b>}</div>
        <div><small>Belum bertarif</small><b>{d ? d.items.filter(i => i.unpriced > 0).length : '—'}<em> pasien</em></b></div>
      </section>

      <div className="bl-filters">
        <label className="field kp-search bl-q"><Search size={16} aria-hidden="true" /><input value={f.q} onChange={e => set({ q: e.target.value })} placeholder="Cari nama, No. RM, atau nomor kunjungan" aria-label="Cari pasien" /></label>
        <div className="seg" role="group" aria-label="Status episode">{STATUS.map(([k, l]) => <button key={k} type="button" className={f.status === k ? 'on' : ''} onClick={() => set({ status: k })}>{l}</button>)}</div>
        <div className="seg" role="group" aria-label="Jenis layanan">{TYPES.map(([k, l]) => <button key={k} type="button" className={f.type === k ? 'on' : ''} onClick={() => set({ type: k })}>{l}</button>)}</div>
        <select value={f.payer} onChange={e => set({ payer: e.target.value })} aria-label="Penjamin"><option value="">Semua penjamin</option>{d?.payers?.map(p => <option key={p.code} value={p.code}>{p.name}</option>)}</select>
      </div>

      <div className={`bl-ks${wide ? ' wide' : ''}`}>
        <section className="bl-list" aria-label="Daftar episode">
          {!d ? <div className="bl-skel"><span /><span /><span /></div> : d.items.length === 0 ? <div className="bl-empty"><b>Tidak ada episode</b><p>Ubah filter atau kata kunci pencarian.</p></div> : (
            <ul>{d.items.map(i => (
              <li key={i.encounter_id}><button type="button" className={`bl-row${sel === i.encounter_id ? ' on' : ''}`} onClick={() => setSel(i.encounter_id)}>
                <span className={`bl-ty t-${i.type}`} aria-hidden="true">{i.type === 'RI' ? <BedDouble size={15} /> : i.type === 'IGD' ? <Siren size={15} /> : <Stethoscope size={15} />}</span>
                <span className="bl-r-main"><b>{i.full_name}</b>
                  <small>{i.mrn} · {i.type === 'RI' ? `${i.ward_name}${i.bed_label ? ` · ${i.bed_label}` : ''}` : i.type === 'IGD' ? 'IGD' : i.clinic_name || 'Rawat jalan'} · {i.payer_name || i.payer_code}</small>
                  <small>{i.encounter_number}{i.status === 'finished' ? ' · selesai' : ''}</small></span>
                <span className="bl-r-amt"><b>{i.basis === 'KOSONG' ? '—' : `${i.basis === 'ESTIMASI' ? '≈ ' : ''}${rupiah(i.total)}`}</b>
                  {i.unpriced > 0 && <em className="w"><TriangleAlert size={11} aria-hidden="true" />{i.unpriced} belum bertarif</em>}
                  {i.cap && <em className={`cap s-${CAP_STATE[i.cap.state][1]}`}>{i.cap.ratio}% plafon</em>}</span>
              </button></li>))}</ul>
          )}
          {d && pages > 1 && <nav className="kp-pager" aria-label="Halaman"><button className="btn sm" disabled={f.page <= 1} onClick={() => setF(x => ({ ...x, page: x.page - 1 }))} aria-label="Sebelumnya"><ChevronLeft size={15} /></button>
            <span className="muted small">Halaman {f.page} dari {pages} · {d.total.toLocaleString('id-ID')} episode</span>
            <button className="btn sm" disabled={f.page >= pages} onClick={() => setF(x => ({ ...x, page: x.page + 1 }))} aria-label="Berikutnya"><ChevronRight size={15} /></button></nav>}
        </section>

        {wide && <aside className="bl-detail card" aria-label="Rincian biaya">
          {sel ? <>
            {cur && <header className="bl-d-head"><b>{cur.full_name}</b><span>{cur.mrn} · {cur.encounter_number}</span></header>}
            <CostPanel key={sel} id={sel} tick={tick} embedded onLoaded={r => setD(x => x && ({ ...x, items: x.items.map(i => (i.encounter_id === r.encounter_id ? { ...i, total: r.total, basis: r.basis, unpriced: r.unpriced, cap: r.cap } : i)) }))} />
          </> : <div className="bl-empty"><b>Pilih pasien</b><p>Rincian biaya muncul di sini.</p></div>}
        </aside>}
      </div>

      {!wide && sel && <Modal title={cur ? `${cur.full_name} · ${cur.mrn}` : 'Biaya pasien'} wide onClose={() => setSel(null)}>
        <CostPanel key={sel} id={sel} embedded onLoaded={r => setD(x => x && ({ ...x, items: x.items.map(i => (i.encounter_id === r.encounter_id ? { ...i, total: r.total, basis: r.basis, unpriced: r.unpriced, cap: r.cap } : i)) }))} />
      </Modal>}
    </div>
  );
}
