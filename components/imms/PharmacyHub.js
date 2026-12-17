'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Activity, Biohazard, AlertTriangle, ArrowUpRight, BarChart3, BookMarked, Boxes, Cable, Calculator, ClipboardCheck, ClipboardList, GitCompareArrows, HandHelping, MessageSquareText, PackageCheck, Pill, RefreshCw, ShieldCheck, ShoppingCart, Stethoscope, TrendingUp, Truck, TriangleAlert, Undo2, Warehouse } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useCan } from '../Shell';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { PatientAvatar, ageFull, rm7, dmy, hm } from '../rme/common';
import Pharmacy from '../cws/Pharmacy';
import Sitostatika from '../onko/Sitostatika';
import { InvCtx } from '../farmasi/Common';
import Stock from '../farmasi/Stock';
import Receiving from '../farmasi/Receiving';
import Transfers from '../farmasi/Transfers';
import Procurement from '../farmasi/Procurement';
import Formulary from '../farmasi/Formulary';
import Quality from '../farmasi/Quality';
import Usage from '../farmasi/Usage';
import Forecast from '../farmasi/Forecast';
import Cost from '../farmasi/Cost';
import Integration from '../farmasi/Integration';

/* Farmasi — satu menu, tiga kelompok ruang kerja (v0.106.0; v0.107.0 menambah Pemakaian BMHP, Peramalan, Unit Cost, Integrasi):
   Pelayanan (IMMS: resep TRES, sitostatika, farmasi klinik, distribusi ke ruangan & retur, dashboard) ·
   Logistik (SIM-Farmasi: persediaan, penerimaan & karantina, distribusi depo, pengadaan) · Tata kelola (formularium, mutu & audit).
   Telaah & penyerahan resep memakai modul yang sudah ada (tidak diduplikasi); logistik dibaca/ditulis lewat /api/inv. */
const GROUPS = [['pel', 'Pelayanan', Pill], ['log', 'Logistik', Warehouse], ['tata', 'Tata kelola', ShieldCheck]];
const TABS = [['resep', 'Resep · TRES', ClipboardCheck, 'pel'], ['sitostatika', 'Sitostatika', Biohazard, 'pel'], ['klinik', 'Farmasi Klinik', Stethoscope, 'pel'], ['distribusi', 'Ke Ruangan & Retur', PackageCheck, 'pel'], ['dashboard', 'Dashboard IMMS', BarChart3, 'pel'],
  ['stok', 'Persediaan', Boxes, 'log'], ['terima', 'Penerimaan', Truck, 'log'], ['depo', 'Distribusi Depo', Warehouse, 'log'], ['pengadaan', 'Pengadaan', ShoppingCart, 'log'], ['pakai', 'Pemakaian BMHP', ClipboardList, 'log'], ['ramalan', 'Peramalan', TrendingUp, 'log'],
  ['formularium', 'Formularium', BookMarked, 'tata'], ['mutu', 'Mutu & Audit', ShieldCheck, 'tata'], ['biaya', 'Unit Cost', Calculator, 'tata'], ['integrasi', 'Integrasi', Cable, 'tata']];
const when = s => (s ? `${dmy(s)} ${hm(s)}` : '-');
const n2 = v => String(Math.round(Number(v || 0) * 100) / 100).replace('.', ',');
const age = h => (h < 1 ? '< 1 jam' : h < 48 ? `${h} jam` : `${Math.floor(h / 24)} hari`);
const sexOf = g => (g === 'male' ? 'L' : g === 'female' ? 'P' : '');
const unitOf = r => r.location || (r.encounter_class === 'EMER' ? 'IGD' : r.encounter_class === 'AMB' ? 'Rawat jalan' : 'Rawat inap');
const LEGACY = new Set(['resep', 'sitostatika', 'klinik', 'distribusi', 'dashboard']);

export default function PharmacyHub({ canWrite }) {
  const [tab, setTab] = useState('resep');
  const [sub, setSub] = useState('');
  const [boot, setBoot] = useState(null);
  const perm = {
    farmasi: useCan('svc.resep'), serah: useCan('svc.resep.serah'), stok: useCan('svc.resep.stok'), gudang: useCan('svc.resep.gudang'), pengadaan: useCan('svc.resep.pengadaan'), approve: useCan('svc.resep.pengadaan.approve'),
    kft: useCan('svc.resep.kft'), propose: useCan('svc.resep.kft.propose'), decide: useCan('svc.resep.kft.decide'), mutu: useCan('svc.resep.mutu'), config: useCan('svc.resep.config'),
  };
  const logi = perm.stok.read || perm.gudang.read || perm.pengadaan.read || perm.mutu.read;
  const visible = useMemo(() => ({
    resep: true, sitostatika: true, klinik: true, distribusi: true, dashboard: true,
    stok: logi, terima: perm.gudang.read || perm.pengadaan.read || perm.mutu.read, depo: perm.gudang.read || perm.stok.read, pengadaan: perm.pengadaan.read,
    pakai: perm.stok.read || perm.gudang.read, ramalan: perm.pengadaan.read || perm.mutu.read || perm.stok.read,
    formularium: perm.kft.read || perm.propose.read, mutu: perm.mutu.read || perm.pengadaan.read || perm.config.read,
    biaya: perm.mutu.read || perm.pengadaan.read, integrasi: perm.config.read || perm.mutu.read || perm.serah.write || perm.pengadaan.read,
  }), [logi, perm.gudang.read, perm.pengadaan.read, perm.mutu.read, perm.stok.read, perm.kft.read, perm.propose.read, perm.config.read, perm.serah.write]);
  const reload = useCallback(() => api('/api/inv?view=boot', 'GET', undefined, { background: true }).then(setBoot).catch(() => {}), []);
  useEffect(() => { reload(); const t = setInterval(reload, 120000); return () => clearInterval(t); }, [reload]);
  useEffect(() => {
    const f = () => {
      const u = new URL(window.location.href), q = u.searchParams.get('tab'), h = u.hash.slice(1), k = q || h;
      if (TABS.some(t => t[0] === k)) setTab(k);
      setSub(u.searchParams.get('sub') || '');
    };
    f(); window.addEventListener('hashchange', f); window.addEventListener('popstate', f); return () => { window.removeEventListener('hashchange', f); window.removeEventListener('popstate', f); };
  }, []);
  const pick = k => { setTab(k); setSub(''); history.replaceState(null, '', k === 'resep' ? window.location.pathname : LEGACY.has(k) ? `${window.location.pathname}#${k}` : `${window.location.pathname}?tab=${k}`); };
  const curGroup = (TABS.find(t => t[0] === tab) || TABS[0])[3];
  const c = boot?.counts || {};
  const badge = { terima: c.quarantine, depo: c.transfers, pengadaan: (c.pr_draft || 0) + (c.po_open || 0), formularium: c.proposals, mutu: c.recalls };
  const permKey = JSON.stringify(perm);
  const ctx = useMemo(() => ({ boot, reload, perm }), [boot, reload, permKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = GROUPS.filter(([g]) => TABS.some(t => t[3] === g && visible[t[0]]));
  return (
    <InvCtx.Provider value={ctx}>
      <div className="im-hub">
        <div className="rg-head"><div><h2><Pill size={22} /> Farmasi</h2><p className="muted">Sistem farmasi terintegrasi: pelayanan resep (telaah, racik, etiket, serah), farmasi klinik, persediaan per batch & ED, pengadaan, distribusi depo, formularium, dan mutu.</p></div></div>
        {groups.length > 1 && <div className="seg im-hub-tabs sf-groups" role="tablist" aria-label="Kelompok">{groups.map(([g, l, I]) => <button key={g} role="tab" aria-selected={curGroup === g} className={curGroup === g ? 'on' : ''} onClick={() => !(curGroup === g) && pick(TABS.find(t => t[3] === g && visible[t[0]])[0])}><I size={15} /> <span>{l}</span></button>)}</div>}
        <div className="seg im-hub-tabs" role="tablist" aria-label="Ruang kerja">{TABS.filter(t => t[3] === curGroup && visible[t[0]]).map(([k, l, I]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => pick(k)}><I size={15} /> <span>{l}</span>{badge[k] > 0 && <em>{badge[k]}</em>}</button>)}</div>
        {tab === 'resep' && <Pharmacy canWrite={canWrite} embedded />}
        {tab === 'sitostatika' && <Sitostatika canWrite={canWrite} />}
        {tab === 'klinik' && <Workbench canWrite={canWrite} />}
        {tab === 'distribusi' && <Distribution canWrite={canWrite} />}
        {tab === 'dashboard' && <Dashboard />}
        {tab === 'stok' && visible.stok && <Stock />}
        {tab === 'terima' && visible.terima && <Receiving />}
        {tab === 'depo' && visible.depo && <Transfers />}
        {tab === 'pengadaan' && visible.pengadaan && <Procurement />}
        {tab === 'pakai' && visible.pakai && <Usage />}
        {tab === 'ramalan' && visible.ramalan && <Forecast />}
        {tab === 'formularium' && visible.formularium && <Formulary />}
        {tab === 'mutu' && visible.mutu && <Quality sub={sub} />}
        {tab === 'biaya' && visible.biaya && <Cost />}
        {tab === 'integrasi' && visible.integrasi && <Integration sub={sub} />}
      </div>
    </InvCtx.Provider>
  );
}

function useView(view, extra = '') {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [at, setAt] = useState(null);
  const load = useCallback(() => api(`/api/imms/pharmacy?view=${view}${extra}`, 'GET', undefined, { background: true }).then(x => { setD(x); setAt(new Date()); }).catch(e => toast('Gagal memuat', e.message, 'danger')), [view, extra, toast]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 60000); return () => clearInterval(t); }, [load]);
  useRealtime(['pharmacy'], () => load(), { wait: 1000 });
  return [d, load, at];
}

function Pt({ r }) {
  const sx = sexOf(r.gender_code);
  return <Link href={`/rme/ehr/${r.encounter_id}#med`} className="im-pt" title="Buka Obat & Farmasi Klinik pasien"><PatientAvatar sex={sx} size={15} />
    <span className="im-pt-t"><b>{r.full_name}</b><small>{r.mrn ? rm7(r.mrn) : 'Identitas sementara'} · {[sx, ageFull(r.birth_date)].filter(Boolean).join(' · ')} · {unitOf(r)}</small></span><ArrowUpRight size={14} /></Link>;
}

function Lane({ I, title, sub, n, tone = '', children, empty }) {
  return <section className={`im-lane ${tone}`}><header><span className="im-lane-i"><I size={16} /></span><div><h4>{title}</h4><small className="muted">{sub}</small></div><b className="im-lane-n">{n ?? '–'}</b></header>
    <div className="im-lane-b">{n === 0 ? <p className="im-lane-e muted">{empty}</p> : children}</div></section>;
}

/* ---------- Farmasi klinik lintas pasien (worklist apoteker) ---------- */
function Workbench({ canWrite }) {
  const [d, load] = useView('workbench');
  const toast = useToast();
  const [close, setClose] = useState(null);
  const L = d?.labels;
  const doClose = async () => {
    try { await api('/api/imms/pharmacy', 'POST', { action: 'intervention.close', id: close.i.id, outcome: close.outcome }); toast('Berhasil', 'Intervensi ditutup.'); setClose(null); load(); }
    catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  if (!d) return <div className="im-lanes">{[0, 1, 2, 3].map(i => <div key={i} className="im-lane skl" />)}</div>;
  return <>
    <div className="im-lanes">
      <Lane I={GitCompareArrows} title="Rekonsiliasi admisi" sub="Rawat inap aktif belum ditandatangani" n={d.recon.length} tone={d.recon.length ? 'warn' : ''} empty="Semua pasien rawat inap sudah direkonsiliasi.">
        {d.recon.map(r => <div key={r.encounter_id} className="im-li"><Pt r={r} /><small>{r.recon_status ? `status: ${r.recon_status.replace('_', ' ')}${r.open_items ? ` · ${r.open_items} perbedaan terbuka` : ''}` : 'belum dimulai'} · dirawat {age(r.age_h)}</small></div>)}
      </Lane>
      <Lane I={MessageSquareText} title="Intervensi farmasi" sub="Menunggu respons / belum ditutup" n={d.interventions.length} tone={d.interventions.some(i => i.response === 'pending' && i.age_h >= 24) ? 'bad' : ''} empty="Tidak ada intervensi terbuka.">
        {d.interventions.map(i => <div key={i.id} className="im-li"><Pt r={i} />
          <p><b>{L.intervention[i.category] || i.category}</b>{i.rx_number && <code> {i.rx_number}</code>} — {i.problem}</p>
          <small className={i.response === 'pending' && i.age_h >= 24 ? 'im-late' : 'muted'}>{i.response === 'pending' ? `menunggu ${i.communicated_to_name || 'dokter'} · ${age(i.age_h)}` : `respons: ${i.response}${i.response_note ? ` — ${i.response_note}` : ''}`}</small>
          {canWrite && i.response !== 'pending' && <button className="btn sm" onClick={() => setClose({ i, outcome: '' })}>Tutup + outcome</button>}</div>)}
      </Lane>
      <Lane I={Activity} title="PTO jatuh tempo" sub="Evaluasi ≤ 12 jam ke depan" n={d.pto.length} tone={d.pto.some(c => c.overdue) ? 'bad' : ''} empty="Tidak ada evaluasi PTO terjadwal.">
        {d.pto.map(c => <div key={c.id} className="im-li"><Pt r={c} /><p><b>{c.parameter}</b>{c.target ? ` · target ${c.target}` : ''} — {c.problem}</p>
          <small className={c.overdue ? 'im-late' : 'muted'}>{c.overdue ? 'terlambat · ' : ''}jadwal {when(c.due_at)}{c.last_value ? ` · terakhir ${c.last_value}` : ''} · PJ {c.owner_name}</small></div>)}
      </Lane>
      <Lane I={MessageSquareText} title="PIO / KIE" sub="Terjadwal & tindak lanjut" n={d.counseling.length} empty="Tidak ada edukasi terjadwal.">
        {d.counseling.map(c => <div key={c.id} className="im-li"><Pt r={c} /><p><b>{c.medications || 'Edukasi obat'}</b> · {c.trigger.replace('_', ' ')}</p>
          <small className="muted">{c.status === 'planned' ? 'belum dilaksanakan' : `tindak lanjut ${when(c.follow_up_at)}`}{c.follow_up ? ` · ${c.follow_up}` : ''}</small></div>)}
      </Lane>
      <Lane I={TriangleAlert} title="Dugaan ESO (MESO)" sub="Laporan perlu tindak lanjut" n={d.meso.length} tone={d.meso.some(m => m.seriousness === 'serius') ? 'bad' : ''} empty="Tidak ada laporan terbuka.">
        {d.meso.map(m => <div key={m.id} className="im-li"><Pt r={m} /><p><b>{m.suspect}</b>{m.seriousness === 'serius' && <span className="wl-st st-cancel">Serius</span>} — {m.description}</p>
          <small className="muted">pelaporan: {m.report_status} · {when(m.created_at)}</small></div>)}
      </Lane>
    </div>
    {close && <Modal title="Tutup intervensi" onClose={() => setClose(null)} footer={<button className="btn primary" onClick={doClose}>Tutup</button>}>
      <p>{close.i.problem}</p><label className="fx-lbl">Outcome / hasil *<textarea rows={3} value={close.outcome} onChange={e => setClose(x => ({ ...x, outcome: e.target.value }))} /></label></Modal>}
  </>;
}

/* ---------- Distribusi ke ruangan & retur ---------- */
const RET_ST = { requested: ['Menunggu diterima', 'st-wait'], received: ['Menunggu disposition', 'st-serve'], dispositioned: ['Selesai', 'st-done'] };
function Distribution({ canWrite }) {
  const [d, load] = useView('distribution');
  const toast = useToast();
  const [m, setM] = useState(null);
  const L = d?.labels;
  const post = async (body, msg) => {
    try { await api('/api/imms/pharmacy', 'POST', body); toast('Berhasil', msg); setM(null); load(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  };
  if (!d) return <div className="im-lanes">{[0, 1].map(i => <div key={i} className="im-lane skl" />)}</div>;
  const late = d.pending.filter(p => p.wait_min >= 120).length;
  return <>
    <div className="im-lanes two">
      <Lane I={HandHelping} title="Serah-terima ke ruangan" sub="Sudah diserahkan farmasi, belum dikonfirmasi perawat" n={d.pending.length} tone={late ? 'warn' : ''} empty="Semua obat sudah diterima ruangan.">
        {d.pending.map(p => <div key={p.id} className="im-li"><Pt r={p} /><p><b>{p.name}</b> · {n2(p.handover_qty)} {p.unit} <code>{p.rx_number}</code></p>
          <small className={p.wait_min >= 120 ? 'im-late' : 'muted'}>diserahkan {when(p.created_at)} · {p.wait_min >= 60 ? `${Math.floor(p.wait_min / 60)} j ${p.wait_min % 60} mnt` : `${p.wait_min} mnt`}</small></div>)}
      </Lane>
      <Lane I={Undo2} title="Retur obat" sub="Terima fisik → disposition (karantina sebelum layak stok)" n={d.returns.filter(r => r.status !== 'dispositioned').length} empty="Tidak ada retur menunggu.">
        {d.returns.map(r => <div key={r.id} className={`im-li ${r.status === 'dispositioned' ? 'done' : ''}`}><Pt r={r} />
          <p><b>{r.name}</b> · diajukan {n2(r.requested_qty)} {r.unit} <span className={`wl-st ${RET_ST[r.status]?.[1]}`}>{RET_ST[r.status]?.[0]}</span></p>
          <small className="muted">{r.reason} · {r.requested_by_name} {when(r.requested_at)}{r.received_at ? ` · diterima ${n2(r.received_qty)} (${r.condition})` : ''}{r.disposition ? ` · ${L.disposition[r.disposition]}${Number(r.approved_qty) ? ` ${n2(r.approved_qty)}` : ''}` : ''}</small>
          {canWrite && r.status === 'requested' && <button className="btn sm primary" onClick={() => setM({ k: 'rcv', r, received_qty: String(Number(r.requested_qty)), condition: '' })}>Terima fisik</button>}
          {canWrite && r.status === 'received' && <button className="btn sm primary" onClick={() => setM({ k: 'disp', r, disposition: 'quarantine', approved_qty: String(Number(r.received_qty)), reason: '', stock_txn_ref: '' })}>Disposition</button>}
        </div>)}
      </Lane>
    </div>
    {m?.k === 'rcv' && <Modal title={`Terima fisik retur: ${m.r.name}`} onClose={() => setM(null)} footer={<button className="btn primary" onClick={() => post({ action: 'return.receive', id: m.r.id, received_qty: m.received_qty, condition: m.condition }, 'Retur diterima fisik.')}>Simpan</button>}>
      <p className="muted">Diajukan {n2(m.r.requested_qty)} {m.r.unit}. Penerimaan fisik mengurangi saldo ruangan, tetapi obat belum otomatis layak stok.</p>
      <div className="im-form"><label className="fx-lbl">Jumlah fisik diterima *<input inputMode="decimal" value={m.received_qty} onChange={e => setM(x => ({ ...x, received_qty: e.target.value }))} /></label>
        <label className="fx-lbl">Kondisi fisik *<input value={m.condition} placeholder="Kemasan utuh, ED 2027, suhu sesuai" onChange={e => setM(x => ({ ...x, condition: e.target.value }))} /></label></div></Modal>}
    {m?.k === 'disp' && <Modal title={`Disposition retur: ${m.r.name}`} onClose={() => setM(null)} footer={<button className="btn primary" onClick={() => post({ action: 'return.disposition', id: m.r.id, disposition: m.disposition, approved_qty: m.approved_qty, reason: m.reason, stock_txn_ref: m.stock_txn_ref }, 'Disposition tersimpan.')}>Simpan</button>}>
      <p className="muted">Diterima {n2(m.r.received_qty)} {m.r.unit} · kondisi: {m.r.condition}</p>
      <div className="im-disp">{Object.entries(L.disposition).map(([k, l]) => <button key={k} type="button" className={`fx-chip btnish ${m.disposition === k ? 'on' : ''}`} onClick={() => setM(x => ({ ...x, disposition: k }))}>{l}</button>)}</div>
      <div className="im-form">{m.disposition === 'reusable' && <label className="fx-lbl">Jumlah layak stok *<input inputMode="decimal" value={m.approved_qty} onChange={e => setM(x => ({ ...x, approved_qty: e.target.value }))} /></label>}
        <label className="fx-lbl">No. transaksi stok<input value={m.stock_txn_ref} placeholder="Dari sistem persediaan (opsional)" onChange={e => setM(x => ({ ...x, stock_txn_ref: e.target.value }))} /></label></div>
      <label className="fx-lbl">Alasan{m.disposition !== 'reusable' && ' *'}<textarea rows={2} value={m.reason} onChange={e => setM(x => ({ ...x, reason: e.target.value }))} /></label>
      <p className="muted small">Posting stok dilakukan di sistem persediaan; klaim/billing tidak diubah otomatis.</p></Modal>}
  </>;
}

/* ---------- Dashboard IMMS (agregat, tanpa identitas pasien) ---------- */
const KPI = [
  ['recon', 'Rekonsiliasi admisi', 'pasien rawat inap dengan rekonsiliasi admisi bertanda tangan', k => `${k.done}/${k.eligible}`, GitCompareArrows],
  ['disc', 'Perbedaan terselesaikan', 'perbedaan rekonsiliasi yang sudah diputuskan', k => `${k.done}/${k.total}${k.aging_h ? ` · median terbuka ${k.aging_h} jam` : ''}`, GitCompareArrows],
  ['pio', 'Cakupan PIO/KIE', 'episode dengan resep diserahkan yang mendapat edukasi tercatat', k => `${k.done}/${k.total}`, MessageSquareText],
  ['pto', 'Tindak lanjut PTO', 'kasus jatuh tempo yang sudah dievaluasi', k => `${k.followed}/${k.due} · ${k.overdue} terlambat`, Activity],
  ['meso', 'Kelengkapan MESO', 'laporan dengan data minimal lengkap', k => `${k.complete}/${k.total} · ${k.serious} serius`, TriangleAlert],
  ['handover', 'Serah-terima diterima', 'item yang sudah dikonfirmasi ruangan', k => `${k.done}/${k.total} · ${k.late} > 2 jam`, HandHelping],
  ['admin', 'Dokumentasi pemberian', 'catatan pemberian lengkap (pelaksana & alasan bila tidak diberikan)', k => `${k.documented}/${k.total} · ${k.exceptions} pengecualian`, ClipboardCheck],
  ['journey', 'Jejak obat lengkap', 'item serah-terima yang berlanjut ke pemberian/retur', k => `${k.complete}/${k.total}`, PackageCheck],
  ['interv', 'Rekomendasi diterima', 'intervensi diterima/dimodifikasi dari yang sudah direspons', k => `${k.accepted + k.modified}/${k.total - k.pending} · ${k.pending} menunggu`, MessageSquareText],
  ['integ', 'Integrasi SATUSEHAT', 'pengiriman resource obat yang berhasil', k => `${k.ok}/${k.total - k.queued} · ${k.failed} gagal`, RefreshCw],
];
function Dashboard() {
  const [days, setDays] = useState(30);
  const [d, , at] = useView('dashboard', `&days=${days}`);
  const a = d?.alerts;
  return <div className="im-dash">
    <div className="im-dash-h"><div className="seg">{[7, 30, 90].map(n => <button key={n} className={days === n ? 'on' : ''} onClick={() => setDays(n)}>{n} hari</button>)}</div>
      {at && <small className="muted">diperbarui {at.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })} · agregat tanpa identitas pasien</small>}</div>
    {a && (a.meso_serious + a.handover_late + a.pto_overdue + a.interv_late) > 0 && <div className="im-alerts">
      {a.meso_serious > 0 && <span className="bad"><AlertTriangle size={14} /> {a.meso_serious} dugaan ESO serius terbuka</span>}
      {a.handover_late > 0 && <span className="warn"><HandHelping size={14} /> {a.handover_late} serah-terima &gt; 2 jam</span>}
      {a.pto_overdue > 0 && <span className="warn"><Activity size={14} /> {a.pto_overdue} PTO terlambat</span>}
      {a.interv_late > 0 && <span className="warn"><MessageSquareText size={14} /> {a.interv_late} intervensi &gt; 24 jam tanpa respons</span>}</div>}
    <div className="im-kpis">{KPI.map(([k, l, desc, f, I]) => { const v = d?.kpi[k]; const p = v?.pct;
      const tone = p == null ? 'na' : p >= 90 ? 'ok' : p >= 70 ? 'warn' : 'bad';
      return <article key={k} className={`im-kpi ${d ? tone : 'skl'}`} title={desc}><header><I size={15} /><span>{l}</span></header>
        <b>{p == null ? '–' : `${String(p).replace('.', ',')}%`}</b><div className="im-bar-p"><i style={{ width: `${p ?? 0}%` }} /></div>
        <small>{v ? f(v) : d ? 'belum ada data' : ''}</small><small className="muted">{desc}</small></article>; })}
      {d && <article className="im-kpi na"><header><Undo2 size={15} /><span>Retur obat</span></header><b>{d.kpi.returns.waiting}</b><small>menunggu diterima · {d.kpi.returns.quarantine_wait} menunggu disposition</small>
        <small className="muted">median waktu terima {d.kpi.returns.median_min} mnt · {d.kpi.returns.quarantine} karantina</small></article>}
    </div>
    <p className="muted small">Indikator mengikuti Blueprint IMMS Bab 14. Target dan ambang ditetapkan Komite Farmasi & Terapi; warna: hijau ≥ 90%, kuning 70–89%, merah &lt; 70%.</p>
  </div>;
}
