'use client';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Ban, CalendarClock, CalendarRange, CheckCircle2, ClipboardList, FileSignature, FlaskConical, History, Info, PauseCircle, Pencil, Play, Plus, Printer, RotateCcw, ShieldAlert, Syringe, Trash2, Undo2 } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { dmy, hm } from '../rme/common';

/* Kemoterapi — Form EHR Kemoterapi: Protokol (DPJP) · Jadwal Terapi Sitostatika (grid Bulan × Minggu) · order per siklus/hari · konfirmasi pemberian (perawat).
   Order sesi membuat e-resep → telaah farmasi → Order Dispensing Sitostatika (Farmasi) → serah-terima & eMAR (Obat & Farmasi). */
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV'];
const P_ST = { draft: ['Draf', 'st-wait'], active: ['Aktif', 'st-serve'], completed: ['Selesai', 'st-done'], stopped: ['Dihentikan', 'st-cancel'], revised: ['Direvisi', 'st-mon'] };
const S_ST = { planned: ['Terjadwal', ''], postponed: ['Ditunda', 'st-wait'], ordered: ['Di-order DPJP', 'st-serve'], dispensed: ['Diserahkan farmasi', 'st-mon'], given: ['Diberikan', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const RX_ST = { ordered: 'menunggu telaah', verified: 'telaah ✓', dispensed: 'diserahkan', cancelled: 'batal' };
const COMP_ST = { draft: 'racik: draf', prepared: 'racik: disiapkan', verified: 'racik: terverifikasi', handed: 'racik: diserahkan' };
const ECOG = ['0 — aktivitas normal', '1 — terbatas aktivitas berat', '2 — rawat diri, tidak bekerja; < 50% di tempat tidur', '3 — rawat diri terbatas; > 50% di tempat tidur', '4 — tidak mampu rawat diri'];
const n2 = v => (v == null || v === '' ? '–' : String(Math.round(Number(v) * 100) / 100).replace('.', ','));
const iso = d => (d ? String(d).slice(0, 10) : '');
const dDiff = (a, b) => Math.round((Date.parse(`${iso(a)}T00:00:00Z`) - Date.parse(`${iso(b)}T00:00:00Z`)) / 864e5);
const addD = (d, n) => { const x = new Date(`${iso(d)}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dShort = d => new Date(`${iso(d)}T00:00:00Z`).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', timeZone: 'UTC' });
const dLong = d => new Date(`${iso(d)}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
const local = (dt = new Date()) => { const t = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000); return t.toISOString().slice(0, 16); };
const todayIso = () => new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const St = ({ m, s }) => <span className={`wl-st ${m[s]?.[1] || ''}`}>{m[s]?.[0] || s}</span>;
function bsaOf(w, h, cfg) {
  w = Number(String(w).replace(',', '.')); h = Number(String(h).replace(',', '.'));
  if (!(w > 0) || !(h > 0)) return { bsa: null };
  const raw = cfg?.bsa_formula === 'dubois' ? 0.007184 * w ** 0.425 * h ** 0.725 : Math.sqrt((w * h) / 3600);
  const cap = Number(cfg?.bsa_cap) > 0 ? Number(cfg.bsa_cap) : null;
  return { bsa: Math.round((cap && raw > cap ? cap : raw) * 1000) / 1000, raw: Math.round(raw * 1000) / 1000, capped: !!(cap && raw > cap) };
}
const parseDays = s => { const o = new Set(); for (const p of String(s || '').split(/[,;\s]+/).filter(Boolean)) { const m = p.match(/^(\d+)(?:-(\d+))?$/); if (!m) return null; for (let i = +m[1]; i <= +(m[2] || m[1]); i++) o.add(i); } return [...o].sort((a, b) => a - b); };
const daysTxt = a => (Array.isArray(a) ? (a.length > 2 && a[a.length - 1] - a[0] === a.length - 1 ? `${a[0]}-${a[a.length - 1]}` : a.join(',')) : String(a || ''));
const doseOf = (it, { bsa, weight, crcl }) => {
  const d = Number(String(it.dose).replace(',', '.')); if (!(d > 0)) return null;
  let c = it.basis === 'm2' ? (bsa ? d * bsa : null) : it.basis === 'kg' ? (weight ? d * weight : null) : it.basis === 'auc' ? (crcl ? d * (crcl + 25) : null) : d;
  const mx = Number(it.max_dose); if (c != null && mx > 0 && c > mx) c = mx;
  return c == null ? null : Math.round(c * 100) / 100;
};
const basisTxt = it => (it.basis === 'm2' ? `${n2(it.dose)} ${it.unit}/m²` : it.basis === 'kg' ? `${n2(it.dose)} ${it.unit}/kg` : it.basis === 'auc' ? `AUC ${n2(it.dose)}` : `${n2(it.dose)} ${it.unit}`);

export default function ChemoTab({ id, go, toast }) {
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [sel, setSel] = useState(null);
  const [view, setView] = useState('jadwal');
  const [m, setM] = useState(null);
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(null);
  const load = useCallback(bg => api(`/api/onko/encounters/${id}`, 'GET', undefined, { background: !!bg }).then(x => { setD(x); setErr(null); }).catch(setErr), [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['pharmacy'], () => { if (!document.hidden) load(true); }, { wait: 900 });
  const act = async (action, body = {}, ok = 'Tersimpan') => {
    setBusy(true);
    try { const r = await api(`/api/onko/encounters/${id}`, 'POST', { action, ...body }); if (ok) toast('Berhasil', ok); await load(true); return r; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; } finally { setBusy(false); }
  };
  const protocols = d?.protocols || [];
  const current = protocols.find(p => p.id === sel) || protocols.find(p => p.status === 'active') || protocols.find(p => p.status === 'draft') || protocols[0];
  if (err) return <p className="nc-callout warn"><AlertTriangle size={16} /> {err.message}</p>;
  if (!d) return <div className="ok-w"><div className="ok-skl" /><div className="ok-skl tall" /></div>;
  const role = d.role, canDoc = d.can_order, canNurse = ['nurse', 'admin'].includes(role);
  const lineage = current ? protocols.filter(p => (p.root_id || p.id) === (current.root_id || current.id)).sort((a, b) => a.version - b.version) : [];
  const sessions = current ? d.sessions.filter(s => lineage.some(p => p.id === s.protocol_id)) : [];
  const P = { d, current, lineage, sessions, canDoc, canNurse, act, busy, setM, go, toast, focus, setFocus };
  return (
    <div className="ok-w">
      <div className="ok-head">
        <div><h3><FlaskConical size={18} /> Kemoterapi</h3><small className="muted">Protokol DPJP → order per siklus/hari → racik aseptik farmasi → serah-terima → pemberian & pemantauan</small></div>
        {canDoc && <button className="btn primary sm" onClick={() => setM({ k: 'protocol' })}><Plus size={14} /> Protokol baru</button>}
      </div>
      {!protocols.length && <div className="ok-empty"><FlaskConical size={28} /><b>Belum ada protokol kemoterapi</b>
        <span className="muted">{canDoc ? 'Buat protokol: data klinis (BB/TB/BSA, ECOG), sifat kemoterapi, regimen dari master farmasi, jumlah siklus & interval — jadwal terapi dibuat otomatis.' : 'Protokol kemoterapi ditulis oleh DPJP.'}</span>
        {canDoc && <button className="btn primary" onClick={() => setM({ k: 'protocol' })}><Plus size={15} /> Buat protokol</button>}</div>}
      {protocols.length > 1 && <div className="ok-switch" role="tablist">{protocols.filter(p => p.status !== 'revised').map(p => <button key={p.id} role="tab" aria-selected={current?.id === p.id} className={current?.id === p.id ? 'on' : ''} onClick={() => setSel(p.id)}>
        <b>{p.regimen_name}</b><small>{p.number} · <St m={P_ST} s={p.status} /></small></button>)}</div>}
      {current && <>
        <Summary {...P} p={current} />
        <div className="seg ok-seg" role="tablist">{[['jadwal', 'Jadwal terapi', CalendarRange], ['protokol', 'Protokol & instruksi', ClipboardList], ['klinis', 'Data klinis', Info]].map(([k, l, I]) =>
          <button key={k} role="tab" aria-selected={view === k} className={view === k ? 'on' : ''} onClick={() => setView(k)}><I size={14} /> {l}</button>)}</div>
        {view === 'jadwal' && <Schedule {...P} />}
        {view === 'protokol' && <ProtocolView {...P} p={current} />}
        {view === 'klinis' && <Clinical d={d} />}
      </>}
      {m?.k === 'protocol' && <ProtocolForm d={d} edit={m.p} revise={m.revise} onClose={() => setM(null)} act={act} busy={busy} onDone={pid => { setSel(pid); setM(null); }} />}
      {m?.k === 'order' && <OrderModal d={d} s={m.s} p={current} onClose={() => setM(null)} act={act} busy={busy} id={id} />}
      {m?.k === 'give' && <GiveModal s={m.s} d={d} onClose={() => setM(null)} act={act} busy={busy} />}
      {m?.k === 'postpone' && <SimpleModal title={`Tunda siklus ${m.s.cycle_no} hari ${m.s.day_no}`} onClose={() => setM(null)} busy={busy}
        init={{ new_date: addD(m.s.planned_date, 7), reason: '', shift: true }} fields={[['new_date', 'Tanggal baru *', 'date'], ['reason', 'Alasan penundaan *', 'area', 'mis. neutropenia, infeksi, permintaan pasien'], ['shift', 'Geser juga sesi berikutnya (interval tetap)', 'check']]}
        onOk={f => act('session.postpone', { id: m.s.id, ...f }, 'Sesi ditunda.').then(r => r && setM(null))} ok="Tunda sesi" />}
      {m?.k === 'unorder' && <SimpleModal title="Batalkan order sesi" onClose={() => setM(null)} busy={busy} init={{ reason: '' }} fields={[['reason', 'Alasan pembatalan *', 'area']]}
        note="E-resep sesi ini ikut dibatalkan (hanya bila belum ditelaah farmasi)." onOk={f => act('session.unorder', { id: m.s.id, ...f }, 'Order dibatalkan.').then(r => r && setM(null))} ok="Batalkan order" danger />}
      {m?.k === 'stop' && <SimpleModal title={`Akhiri protokol ${m.p.number}`} onClose={() => setM(null)} busy={busy} init={{ reason: '', completed: false }}
        fields={[['reason', 'Alasan *', 'area', 'mis. progresi penyakit, toksisitas, permintaan pasien, seluruh siklus selesai'], ...(m.p.status === 'active' ? [['completed', 'Tandai selesai (bukan dihentikan)', 'check']] : [])]}
        note="Sesi yang belum di-order akan dibatalkan." onOk={f => act('protocol.stop', { id: m.p.id, ...f }, 'Protokol diakhiri.').then(r => r && setM(null))} ok="Akhiri protokol" danger />}
    </div>
  );
}

function Summary({ p, d, canDoc, act, busy, setM, sessions }) {
  const given = sessions.filter(s => s.status === 'given').length, total = sessions.filter(s => s.status !== 'cancelled').length;
  const next = sessions.find(s => ['planned', 'postponed', 'ordered', 'dispensed'].includes(s.status));
  const cycDone = new Set(sessions.filter(s => s.status === 'given').map(s => s.cycle_no)).size;
  return (
    <section className={`ok-sum s-${p.status}`}>
      <div className="ok-sum-main">
        <div className="ok-sum-t"><b>{p.regimen_name}</b><St m={P_ST} s={p.status} />{p.version > 1 && <span className="fx-chip info">versi {p.version}</span>}
          {p.regimen_id && p.regimen_status !== 'approved' && <span className="fx-chip warn">regimen belum disetujui KFT</span>}{!p.regimen_id && <span className="fx-chip warn">regimen individual</span>}</div>
        <small className="muted">{p.number} · {d.labels.intent[p.intent]} · {p.diagnosis}{p.icd10 ? ` (${p.icd10})` : ''} · DPJP {p.dpjp_name || '-'}</small>
        <div className="ok-kv">
          <span><small>BB / TB</small><b>{n2(p.weight)} kg · {n2(p.height)} cm</b></span>
          <span><small>BSA ({p.bsa_formula === 'dubois' ? 'DuBois' : 'Mosteller'})</small><b>{n2(p.bsa)} m²{p.bsa_capped ? ' (dibatasi)' : ''}</b></span>
          <span><small>ECOG</small><b>{p.ecog ?? '–'}</b></span>
          <span><small>Siklus</small><b>{cycDone}/{p.cycles} · tiap {p.interval_days % 7 === 0 ? `${p.interval_days / 7} minggu` : `${p.interval_days} hari`}</b></span>
          <span><small>Sesi diberikan</small><b>{given}/{total}</b></span>
          <span><small>Berikutnya</small><b>{next ? `S${next.cycle_no}·H${next.day_no} ${dShort(next.planned_date)}` : '–'}</b></span>
        </div>
        <div className="ok-prog" aria-label={`Progres ${given} dari ${total} sesi`}><i style={{ width: `${total ? (given / total) * 100 : 0}%` }} /></div>
      </div>
      <div className="ok-sum-a">
        {canDoc && p.status === 'draft' && <><button className="btn sm" onClick={() => setM({ k: 'protocol', p })}><Pencil size={14} /> Ubah</button>
          <button className="btn sm primary" disabled={busy} onClick={() => act('protocol.activate', { id: p.id }, 'Protokol aktif — jadwal terapi dibuat.')}><Play size={14} /> Aktifkan</button></>}
        {canDoc && p.status === 'active' && <button className="btn sm" onClick={() => setM({ k: 'protocol', p, revise: true })}><RotateCcw size={14} /> Revisi</button>}
        {canDoc && ['draft', 'active'].includes(p.status) && <button className="btn sm" onClick={() => setM({ k: 'stop', p })}><Ban size={14} /> Akhiri</button>}
        {p.status !== 'draft' && <button className="btn sm" onClick={() => { document.body.classList.add('ok-printing'); setTimeout(() => { window.print(); document.body.classList.remove('ok-printing'); }, 50); }}><Printer size={14} /> Cetak jadwal</button>}
      </div>
      {p.status === 'draft' && <p className="ok-note"><Info size={14} /> Draf belum menjadwalkan sesi. Tekan <b>Aktifkan</b> setelah protokol lengkap; regimen non-standar/individual wajib disertai justifikasi.</p>}
      {p.stop_reason && <p className="ok-note"><Info size={14} /> {p.status === 'completed' ? 'Selesai' : 'Dihentikan'}: {p.stop_reason}</p>}
      {p.revise_reason && <p className="ok-note"><History size={14} /> Revisi dari versi {p.version - 1} mulai siklus {p.start_cycle}: {p.revise_reason}</p>}
    </section>
  );
}

/* ---------- Jadwal Terapi Sitostatika: grid Bulan × Minggu + daftar sesi ---------- */
function Schedule({ d, current, lineage, sessions, canDoc, canNurse, setM, go, focus, setFocus }) {
  const live = sessions.filter(s => s.status !== 'cancelled');
  const chemo = useMemo(() => { const seen = new Map(); for (const p of lineage) for (const i of p.items.filter(x => x.phase === 'kemo')) { const k = (i.drug_id || i.name).toLowerCase(); if (!seen.has(k)) seen.set(k, { ...i, key: k, versions: [] }); seen.get(k).versions.push({ pid: p.id, days: i.days }); } return [...seen.values()]; }, [lineage]);
  const start = lineage[0]?.start_date || live[0]?.planned_date;
  const weeks = live.length ? Math.max(...live.map(s => Math.floor(dDiff(s.planned_date, start) / 7))) + 1 : 20;
  const months = Math.max(5, Math.ceil(weeks / 4));
  const cell = (row, w) => live.filter(s => Math.floor(dDiff(s.planned_date, start) / 7) === w && row.versions.some(v => v.pid === s.protocol_id && (v.days || []).includes(s.day_no)));
  const byCycle = useMemo(() => { const g = new Map(); for (const s of sessions) { if (!g.has(s.cycle_no)) g.set(s.cycle_no, []); g.get(s.cycle_no).push(s); } return [...g.entries()]; }, [sessions]);
  const listRef = useRef(null);
  const pickS = s => { setFocus(s.id); setTimeout(() => listRef.current?.querySelector(`[data-sid="${s.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 30); };
  return <div className="ok-col">
    <section className="ok-card ok-print">
      <header><h4><CalendarRange size={16} /> Jadwal Terapi Obat Sitostatika</h4><small className="muted">Mulai {start ? dLong(start) : '-'} · arsir biru = di-order DPJP · kuning = disiapkan/diserahkan farmasi · merah = diberikan perawat</small></header>
      <div className="ok-print-id"><b>{d.patient?.full_name}</b> · RM {d.patient?.mrn} · {current.diagnosis} · BB {n2(current.weight)} kg · TB {n2(current.height)} cm · BSA {n2(current.bsa)} m² · {current.regimen_name}</div>
      <div className="ok-tbl-w"><table className="ok-cyto"><thead><tr><th>No</th><th>Sitostatika</th><th>Nama obat</th><th>Dosis</th><th>Hari</th></tr></thead>
        <tbody>{chemo.map((c, i) => <tr key={c.key}><td>{i + 1}</td><td>Sitostatika {ROMAN[i] || i + 1}</td><td><b>{c.name}</b></td><td>{basisTxt(c)}{c.calc_dose ? ` ≈ ${n2(c.calc_dose)} ${c.unit}` : ''}</td><td>{daysTxt(c.days)}</td></tr>)}</tbody></table></div>
      <div className="ok-grid-w"><div className="ok-grid" style={{ '--w': months * 4 }}>
        <div className="ok-g-h ok-g-c0">Obat / Periode</div>
        {Array.from({ length: months }, (_, mI) => <div key={mI} className="ok-g-h ok-g-m" style={{ gridColumn: `span 4` }}>Bulan {ROMAN[mI] || mI + 1}</div>)}
        <div className="ok-g-h ok-g-c0 sub" />
        {Array.from({ length: months * 4 }, (_, w) => <div key={w} className="ok-g-h sub">M{(w % 4) + 1}</div>)}
        {chemo.map((row, i) => <Fragment key={row.key}>
          <div className="ok-g-r ok-g-c0"><b>Sitostatika {ROMAN[i] || i + 1}</b><small>{row.name}</small></div>
          {Array.from({ length: months * 4 }, (_, w) => { const ss = cell(row, w); const top = ss.find(s => s.status === 'given') || ss.find(s => s.status === 'dispensed') || ss.find(s => s.status === 'ordered') || ss[0];
            return <div key={w} className="ok-g-cell">{top ? <button type="button" className={`ok-box b-${top.status} ${focus && ss.some(s => s.id === focus) ? 'f' : ''}`} onClick={() => pickS(top)}
              title={ss.map(s => `Siklus ${s.cycle_no} hari ${s.day_no} · ${dLong(s.planned_date)} · ${S_ST[s.status][0]}`).join('\n')}>
              <span>{top.status === 'given' ? <CheckCircle2 size={11} /> : `S${top.cycle_no}`}</span></button> : <i className="ok-box empty" />}
              {top && <small>{dShort(top.given_at || top.planned_date)}</small>}</div>; })}
        </Fragment>)}
      </div></div>
      <div className="ok-legend"><span><i className="ok-box b-planned" /> Terjadwal</span><span><i className="ok-box b-ordered" /> Di-order DPJP</span><span><i className="ok-box b-dispensed" /> Disiapkan/diserahkan farmasi</span><span><i className="ok-box b-given" /> Diberikan</span><span><i className="ok-box b-postponed" /> Ditunda</span></div>
      <div className="ok-print-sign"><span>DPJP<br /><br />( {current.dpjp_name || '..................'} )</span><span>Apoteker<br /><br />( .................. )</span><span>Perawat<br /><br />( .................. )</span></div>
    </section>
    <section className="ok-card" ref={listRef}>
      <header><h4><CalendarClock size={16} /> Sesi per siklus</h4><small className="muted">Setiap sesi di-order ulang DPJP setelah cek BB, lab & ECOG hari itu</small></header>
      {!sessions.length && <p className="muted">Jadwal dibuat setelah protokol diaktifkan.</p>}
      {byCycle.map(([c, ss]) => <div key={c} className="ok-cyc"><div className="ok-cyc-h">Siklus {c}</div>
        {ss.map(s => { const late = ['planned', 'postponed'].includes(s.status) && s.planned_date < todayIso();
          return <div key={s.id} data-sid={s.id} className={`ok-ses s-${s.status} ${focus === s.id ? 'f' : ''}`}>
            <div className="ok-ses-m"><div className="ok-ses-t"><b>Hari {s.day_no}</b><span>{dLong(s.planned_date)}</span><St m={S_ST} s={s.status} />{late && <span className="fx-chip bad">lewat jadwal</span>}</div>
              {s.status === 'postponed' && <small className="muted">Ditunda: {s.postpone_reason}</small>}
              {s.status === 'cancelled' && <small className="muted">{s.cancel_reason}</small>}
              {s.prescription_id && <small className="muted">{s.rx_number} · {RX_ST[s.rx_status] || s.rx_status}{s.comp_status ? ` · ${COMP_ST[s.comp_status]}` : ''}{s.ho_pending ? ' · menunggu diterima ruangan' : ''} · order {s.ordered_by_name} {s.ordered_at ? `${dmy(s.ordered_at)} ${hm(s.ordered_at)}` : ''}</small>}
              {s.doses?.length > 0 && <small>BSA {n2(s.bsa)} m² · {s.doses.filter(x => x.phase === 'kemo').map(x => `${x.name} ${n2(x.final_dose)} ${x.unit}${x.pct !== 100 ? ` (${x.pct}%)` : ''}`).join(' · ')}</small>}
              {s.override_reason && <small className="ok-warn"><ShieldAlert size={12} /> Justifikasi DPJP: {s.override_reason}</small>}
              {s.status === 'given' && <small>Diberikan {s.given_by_name} · double-check {s.double_check_name} · {s.start_at ? `${dmy(s.start_at)} ${hm(s.start_at)}` : ''}{s.end_at ? `–${hm(s.end_at)}` : ''}{s.reaction !== 'tidak_ada' ? ` · ${d.labels.reaction[s.reaction]}` : ''}</small>}
            </div>
            <div className="ok-ses-a">
              {canDoc && ['planned', 'postponed'].includes(s.status) && current.status === 'active' && s.protocol_id === current.id && <>
                <button className="btn sm primary" onClick={() => setM({ k: 'order', s })}><FileSignature size={14} /> Order</button>
                <button className="btn sm" onClick={() => setM({ k: 'postpone', s })}><PauseCircle size={14} /> Tunda</button></>}
              {canDoc && s.status === 'ordered' && s.rx_status === 'ordered' && <button className="btn sm" onClick={() => setM({ k: 'unorder', s })}><Undo2 size={14} /> Batalkan order</button>}
              {canNurse && s.status === 'dispensed' && (s.ho_pending ? <button className="btn sm" onClick={() => go('med')}>Terima obat di Obat & Farmasi</button>
                : <button className="btn sm primary" onClick={() => setM({ k: 'give', s })}><Syringe size={14} /> Konfirmasi pemberian</button>)}
            </div></div>; })}
      </div>)}
    </section>
  </div>;
}

function ProtocolView({ p, lineage, d, setM, canDoc }) {
  const byPhase = ph => p.items.filter(i => i.phase === ph);
  const days = [...new Set(p.items.flatMap(i => i.days))].sort((a, b) => a - b);
  return <div className="ok-col">
    <section className="ok-card"><header><h4>Panel 1 · Identitas & data klinis</h4></header>
      <div className="ok-kv wrap">
        <span><small>Pasien</small><b>{d.patient?.full_name}</b></span><span><small>No. RM</small><b>{d.patient?.mrn}</b></span>
        <span><small>Jenis kelamin / umur</small><b>{d.patient?.gender_code === 'female' ? 'Perempuan' : d.patient?.gender_code === 'male' ? 'Laki-laki' : '-'} · {d.patient?.age ?? '-'} th</b></span>
        <span><small>Diagnosa utama</small><b>{p.diagnosis}{p.icd10 ? ` (${p.icd10})` : ''}</b></span>{p.diagnosis_extra && <span><small>Diagnosa tambahan</small><b>{p.diagnosis_extra}</b></span>}
        <span><small>BB / TB / BSA</small><b>{n2(p.weight)} kg · {n2(p.height)} cm · {n2(p.bsa)} m²</b></span>
        <span><small>Status performa</small><b>{p.ecog != null ? `ECOG ${ECOG[p.ecog]}` : '–'}</b></span>{p.ecog_note && <span><small>Catatan performa</small><b>{p.ecog_note}</b></span>}
      </div>{p.clinical_note && <p className="ok-pre"><small className="muted">Catatan lain</small><br />{p.clinical_note}</p>}</section>
    <section className="ok-card"><header><h4>Panel 2 · Sifat kemoterapi & regimen</h4><span className="fx-chip info">{d.labels.intent[p.intent]}</span></header>
      {p.nonstandard_reason && <p className="ok-note"><ShieldAlert size={14} /> Justifikasi regimen: {p.nonstandard_reason}</p>}
      <ItemTable items={p.items} /></section>
    <section className="ok-card"><header><h4>Panel 3 · Instruksi per hari siklus (pre · kemoterapi · post)</h4><small className="muted">Berlaku tiap siklus; mengalir ke e-resep saat sesi di-order</small></header>
      <div className="ok-tbl-w"><table className="ok-tbl"><thead><tr><th>Hari ke</th><th>Jenis</th><th>Obat & dosis</th><th>Waktu / durasi</th></tr></thead>
        <tbody>{days.flatMap(day => ['pre', 'kemo', 'post'].flatMap(ph => byPhase(ph).filter(i => i.days.includes(day)).map(i => <tr key={`${day}-${i.id}`} className={`ph-${ph}`}>
          <td>{day}</td><td>{d.labels.phase[ph]}</td><td><b>{i.name}</b> {basisTxt(i)}{i.calc_dose ? ` (≈ ${n2(i.calc_dose)} ${i.unit})` : ''} {i.route}{i.diluent ? ` · dalam ${i.diluent}` : ''}</td><td>{[i.timing, i.duration].filter(Boolean).join(' · ') || '–'}</td></tr>)))}</tbody></table></div>
    </section>
    {lineage.length > 1 && <section className="ok-card"><header><h4><History size={16} /> Riwayat versi</h4></header>
      <ul className="ok-hist">{lineage.map(v => <li key={v.id}><b>v{v.version} · {v.number}</b> <St m={P_ST} s={v.status} /> <small className="muted">{dmy(v.created_at)} · {v.created_by_name}{v.revise_reason ? ` · ${v.revise_reason}` : ''}</small></li>)}</ul></section>}
  </div>;
}
function ItemTable({ items }) {
  return <div className="ok-tbl-w"><table className="ok-tbl"><thead><tr><th>No</th><th>Jenis</th><th>Nama obat</th><th>Dosis</th><th>Dosis total</th><th>Rute</th><th>Hari ke</th><th>Durasi · pelarut</th></tr></thead>
    <tbody>{items.map((i, k) => <tr key={i.id || k} className={`ph-${i.phase}`}><td>{k + 1}</td><td>{i.phase === 'kemo' ? 'Kemo' : i.phase === 'pre' ? 'Pre' : 'Post'}</td>
      <td><b>{i.name}</b>{i.max_dose ? <small className="muted"> · maks {n2(i.max_dose)} {i.unit}</small> : null}{i.cum_limit ? <small className="muted"> · kumulatif ≤ {n2(i.cum_limit)} mg/m²</small> : null}{i.note && <small className="ok-warn"> · {i.note}</small>}</td>
      <td>{basisTxt(i)}</td><td>{i.calc_dose ? `${n2(i.calc_dose)} ${i.unit}` : '–'}</td><td>{i.route}</td><td>{daysTxt(i.days)}</td><td>{[i.duration, i.diluent].filter(Boolean).join(' · ') || '–'}</td></tr>)}</tbody></table></div>;
}

function Clinical({ d }) {
  const L = d.settings.lab;
  return <div className="ok-grid2">
    <section className="ok-card"><header><h4>TTV terakhir</h4></header>
      {!d.vitals.length ? <p className="muted">Belum ada TTV.</p> : <div className="ok-tbl-w"><table className="ok-tbl"><thead><tr><th>Waktu</th><th>TD</th><th>Nadi</th><th>RR</th><th>Suhu</th><th>BB</th><th>TB</th><th>BSA</th></tr></thead>
        <tbody>{d.vitals.map((v, i) => <tr key={i}><td>{dmy(v.measured_at)} {hm(v.measured_at)}</td><td>{v.sbp ? `${v.sbp}/${v.dbp}` : '–'}</td><td>{v.hr ?? '–'}</td><td>{v.rr ?? '–'}</td><td>{v.temp ?? '–'}</td><td>{v.weight ?? '–'}</td><td>{v.height ?? '–'}</td>
          <td>{v.weight && v.height ? n2(bsaOf(v.weight, v.height, d.settings).bsa) : '–'}</td></tr>)}</tbody></table></div>}</section>
    <section className="ok-card"><header><h4>Laboratorium terakhir</h4><small className="muted">Ambang kebijakan: ANC ≥ {L.anc_min} · leukosit ≥ {L.wbc_min} · trombosit ≥ {L.plt_min} ×10³/µL · Hb ≥ {L.hb_min} · kreatinin ≤ {L.crea_max} · SGPT ≤ {L.sgpt_max}</small></header>
      <div className="ok-labs">{Object.entries(d.labels.lab).filter(([k]) => k !== 'anc').map(([k, [l, u]]) => { const x = d.lab[k]; return <span key={k} className={x?.flag && x.flag !== 'N' ? 'abn' : ''}><small>{l}</small><b>{x ? n2(x.value) : '–'}</b><small>{x ? `${u} · ${dmy(x.at)}` : 'belum ada'}</small></span>; })}</div></section>
    <section className="ok-card"><header><h4>Dosis kumulatif (sesi diberikan)</h4></header>
      {!d.cumulative.length ? <p className="muted">Belum ada pemberian.</p> : <ul className="ok-hist">{d.cumulative.map(c => <li key={c.k}><b>{c.k}</b> · {Math.round(c.per_m2)} mg/m² · total {n2(c.total)} mg</li>)}</ul>}</section>
    <section className="ok-card"><header><h4>Persetujuan tindakan</h4></header>
      {d.consent ? <p className="ok-ok"><CheckCircle2 size={15} /> {d.consent.consent_number} · {d.consent.procedure_label}</p>
        : <p className="ok-warn"><AlertTriangle size={14} /> Belum ada persetujuan tindakan kemoterapi yang sah{d.settings.require_consent ? ' — wajib sebelum order sesi' : ''}. Buat lewat menu Persetujuan (Persetujuan Tindakan Kedokteran, prosedur “Kemoterapi …”).</p>}</section>
  </div>;
}

/* ---------- Form Protokol (Panel 1–3) ---------- */
const blank = () => ({ phase: 'kemo', drug_id: '', name: '', basis: 'm2', dose: '', unit: 'mg', route: 'IV', days: '1', duration: '', timing: '', diluent: '', max_dose: '', cum_limit: '', compound: true, note: '' });
function ProtocolForm({ d, edit, revise, onClose, act, busy, onDone }) {
  const dx = d.diagnoses?.[0];
  const src = edit;
  const [f, setF] = useState(() => src ? { regimen_id: src.regimen_id || '', regimen_name: src.regimen_name, nonstandard_reason: src.nonstandard_reason, intent: src.intent, diagnosis: src.diagnosis, diagnosis_extra: src.diagnosis_extra, icd10: src.icd10,
    weight: String(revise && d.weight ? d.weight : Number(src.weight)), height: String(Number(src.height)), ecog: src.ecog ?? '', ecog_note: src.ecog_note, clinical_note: src.clinical_note, cycles: String(src.cycles), interval: String(src.interval_days % 7 === 0 ? src.interval_days / 7 : src.interval_days), iunit: src.interval_days % 7 === 0 ? 'w' : 'd',
    start_date: revise ? '' : iso(src.start_date), crea: d.lab.crea ? String(d.lab.crea.value) : '', revise_reason: '', items: src.items.map(i => ({ ...i, days: daysTxt(i.days), dose: String(Number(i.dose)), max_dose: i.max_dose ? String(Number(i.max_dose)) : '', cum_limit: i.cum_limit ? String(Number(i.cum_limit)) : '' })) }
    : { regimen_id: '', regimen_name: '', nonstandard_reason: '', intent: '', diagnosis: dx ? dx.display : '', diagnosis_extra: d.diagnoses?.slice(1, 3).map(x => x.display).join('; ') || '', icd10: dx?.code || '',
      weight: d.weight ? String(d.weight) : '', height: d.height ? String(d.height) : '', ecog: '', ecog_note: '', clinical_note: '', cycles: '6', interval: '3', iunit: 'w', start_date: todayIso(), crea: d.lab.crea ? String(d.lab.crea.value) : '', items: [blank()] });
  const s = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setI = (k, key, v) => setF(x => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, [key]: v } : it)) }));
  const bs = bsaOf(f.weight, f.height, d.settings);
  const age = d.patient?.age, sex = d.patient?.gender_code;
  const crcl = (() => { const w = Number(f.weight), c = Number(String(f.crea).replace(',', '.')); if (!(age > 0 && w > 0 && c > 0)) return null; let v = ((140 - age) * w) / (72 * c); if (sex === 'female') v *= 0.85; return Math.round(Math.min(v, d.settings.crcl_cap || 125) * 10) / 10; })();
  const interval = Number(f.interval) * (f.iunit === 'w' ? 7 : 1);
  const reg = d.regimens.find(r => r.id === f.regimen_id);
  const applyReg = id => {
    const r = d.regimens.find(x => x.id === id);
    if (!r) { setF(x => ({ ...x, regimen_id: '', regimen_name: x.regimen_name || 'Regimen individual' })); return; }
    setF(x => ({ ...x, regimen_id: r.id, regimen_name: r.name, cycles: String(r.default_cycles), interval: String(r.cycle_days % 7 === 0 ? r.cycle_days / 7 : r.cycle_days), iunit: r.cycle_days % 7 === 0 ? 'w' : 'd',
      items: r.items.map(i => ({ ...blank(), ...i, drug_id: i.drug_id || '', dose: String(Number(i.dose)), max_dose: i.max_dose ? String(Number(i.max_dose)) : '', cum_limit: i.cum_limit ? String(Number(i.cum_limit)) : '' })) }));
  };
  const sched = useMemo(() => { const days = [...new Set(f.items.flatMap(i => parseDays(i.days) || []))]; if (!f.start_date || !(Number(f.cycles) > 0) || !(interval > 0) || !days.length) return [];
    return Array.from({ length: Math.min(Number(f.cycles), 24) }, (_, c) => ({ c: c + 1, dates: days.map(dd => addD(f.start_date, c * interval + dd - 1)) })); }, [f.items, f.start_date, f.cycles, interval]);
  const needReason = !f.regimen_id || reg?.status !== 'approved';
  const body = () => ({ ...f, interval_days: interval, items: f.items.map(i => ({ ...i, drug_id: i.drug_id || null })), id: edit && !revise ? edit.id : undefined });
  const save = async activate => {
    if (revise) { const r = await act('protocol.revise', { ...body(), id: edit.id }, 'Protokol direvisi — jadwal siklus berikutnya diperbarui.'); if (r) onDone(r.id); return; }
    const r = await act('protocol.save', body(), activate ? null : 'Draf protokol tersimpan.');
    if (!r) return;
    if (activate) { const a = await act('protocol.activate', { id: r.id }, 'Protokol aktif — jadwal terapi dibuat.'); if (!a) { onDone(r.id); return; } }
    onDone(r.id);
  };
  const pickDrug = (k, name) => { const dr = d.drugs.find(x => x.name.toLowerCase() === name.toLowerCase()); setF(x => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, name, drug_id: dr?.id || '', route: dr && !it.name ? dr.route || it.route : it.route } : it)) })); };
  return (
    <Modal wide title={revise ? `Revisi protokol ${edit.number}` : edit ? `Ubah draf ${edit.number}` : 'Protokol kemoterapi baru'} onClose={onClose}
      footer={<>{!revise && <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draf</button>}<button className="btn primary" disabled={busy} onClick={() => save(true)}>{revise ? 'Simpan revisi' : 'Simpan & aktifkan'}</button></>}>
      <div className="ok-form">
        {revise && <div className="nc-callout warn"><RotateCcw size={15} /><div>Revisi berlaku mulai siklus yang belum di-order; siklus yang sudah berjalan tetap tercatat pada versi lama.
          <label className="fx-lbl">Alasan revisi *<textarea rows={2} value={f.revise_reason} onChange={e => s('revise_reason', e.target.value)} placeholder="mis. penurunan dosis karena neutropenia G3 siklus 2" /></label></div></div>}
        <fieldset><legend>Panel 1 · Identitas & data klinis</legend>
          <div className="ok-idbar"><b>{d.patient?.full_name}</b><span>RM {d.patient?.mrn}</span><span>{sex === 'female' ? 'Perempuan' : sex === 'male' ? 'Laki-laki' : '-'}</span><span>{d.patient?.birth_date ? dmy(d.patient.birth_date) : '-'} · {age ?? '-'} th</span></div>
          <div className="ok-f3">
            <label className="fx-lbl ok-span2">Diagnosa utama *<input value={f.diagnosis} onChange={e => s('diagnosis', e.target.value)} placeholder="mis. Karsinoma kolon stadium III" /></label>
            <label className="fx-lbl">ICD-10<input value={f.icd10} onChange={e => s('icd10', e.target.value.toUpperCase())} placeholder="C18.9" /></label>
            <label className="fx-lbl ok-span3">Diagnosa tambahan<input value={f.diagnosis_extra} onChange={e => s('diagnosis_extra', e.target.value)} /></label>
            <label className="fx-lbl">Berat badan (kg) *<input inputMode="decimal" value={f.weight} onChange={e => s('weight', e.target.value)} /></label>
            <label className="fx-lbl">Tinggi badan (cm) *<input inputMode="decimal" value={f.height} onChange={e => s('height', e.target.value)} /></label>
            <div className="ok-bsa"><small>BSA / LPT ({d.settings.bsa_formula === 'dubois' ? 'DuBois' : 'Mosteller'})</small><b>{bs.bsa ? `${n2(bs.bsa)} m²` : '–'}</b>{bs.capped && <small className="ok-warn">dibatasi {d.settings.bsa_cap} (hitung {n2(bs.raw)})</small>}</div>
            <label className="fx-lbl ok-span2">Status performa (ECOG)<select value={f.ecog} onChange={e => s('ecog', e.target.value)}><option value="">Pilih…</option>{ECOG.map((t, i) => <option key={i} value={i}>ECOG {t}</option>)}</select></label>
            <label className="fx-lbl">Kreatinin (mg/dL)<input inputMode="decimal" value={f.crea} onChange={e => s('crea', e.target.value)} placeholder="untuk AUC" /><small className="muted">{crcl ? `CrCl ≈ ${n2(crcl)} mL/mnt` : 'CrCl: isi kreatinin'}</small></label>
            <label className="fx-lbl ok-span3">Status performa (uraian)<input value={f.ecog_note} onChange={e => s('ecog_note', e.target.value)} /></label>
            <label className="fx-lbl ok-span3">Catatan lain (alergi, komorbid, kemoterapi sebelumnya)<textarea rows={2} value={f.clinical_note} onChange={e => s('clinical_note', e.target.value)} /></label>
          </div>
        </fieldset>
        <fieldset><legend>Panel 2 · Sifat kemoterapi & regimen</legend>
          <div className="ok-radio" role="radiogroup" aria-label="Sifat kemoterapi">{Object.entries(d.labels.intent).map(([k, l]) => <label key={k} className={f.intent === k ? 'on' : ''}><input type="radio" name="intent" checked={f.intent === k} onChange={() => s('intent', k)} /> {l}</label>)}</div>
          <div className="ok-f3">
            <label className="fx-lbl ok-span2">Template regimen (master farmasi)<select value={f.regimen_id} onChange={e => applyReg(e.target.value)}><option value="">— Regimen individual —</option>
              {d.regimens.map(r => <option key={r.id} value={r.id}>{r.name}{r.status !== 'approved' ? ' (draf — belum disetujui KFT)' : ''} · {r.indication}</option>)}</select></label>
            <label className="fx-lbl">Nama regimen<input value={f.regimen_name} onChange={e => s('regimen_name', e.target.value)} /></label>
          </div>
          {needReason && <label className="fx-lbl ok-reason">Justifikasi regimen {f.regimen_id ? 'belum disetujui KFT' : 'individual'} * <textarea rows={2} value={f.nonstandard_reason} onChange={e => s('nonstandard_reason', e.target.value)} placeholder="Dasar klinis/literatur, rekomendasi tim tumor, dsb." /></label>}
          <div className="ok-items">{f.items.map((it, k) => { const calc = doseOf(it, { bsa: bs.bsa, weight: Number(f.weight), crcl }); const badDays = !parseDays(it.days);
            return <div key={k} className={`ok-it ph-${it.phase}`}>
              <div className="ok-it-h"><b>{k + 1}</b><select value={it.phase} onChange={e => setI(k, 'phase', e.target.value)} aria-label="Jenis">{Object.entries(d.labels.phase).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
                <input className="ok-it-n" list="ok-drugs" value={it.name} onChange={e => pickDrug(k, e.target.value)} placeholder="Nama obat (master farmasi)" aria-label="Nama obat" />
                {it.drug_id ? <span className="fx-chip info">formularium</span> : it.name && <span className="fx-chip">di luar formularium</span>}
                <button type="button" className="btn sm ghost" aria-label="Hapus baris" onClick={() => setF(x => ({ ...x, items: x.items.filter((_, j) => j !== k) }))}><Trash2 size={14} /></button></div>
              <div className="ok-it-g">
                <label>Dasar<select value={it.basis} onChange={e => setI(k, 'basis', e.target.value)}>{Object.entries(d.labels.basis).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
                <label>{it.basis === 'auc' ? 'Target AUC' : `Dosis${it.basis === 'm2' ? ' / m²' : it.basis === 'kg' ? ' / kg' : ''}`}<input inputMode="decimal" value={it.dose} onChange={e => setI(k, 'dose', e.target.value)} /></label>
                <label>Satuan<input value={it.unit} onChange={e => setI(k, 'unit', e.target.value)} /></label>
                <label>Dosis total<output className={calc ? '' : 'muted'}>{calc ? `${n2(calc)} ${it.unit}` : it.basis === 'auc' ? 'isi kreatinin' : '–'}</output></label>
                <label>Rute<input value={it.route} onChange={e => setI(k, 'route', e.target.value)} /></label>
                <label>Hari ke<input className={badDays ? 'bad' : ''} value={it.days} onChange={e => setI(k, 'days', e.target.value)} placeholder="1 · 1,8 · 1-5" /></label>
                <label>Durasi<input value={it.duration} onChange={e => setI(k, 'duration', e.target.value)} placeholder="2 jam" /></label>
                <label>Waktu<input value={it.timing} onChange={e => setI(k, 'timing', e.target.value)} placeholder="30 mnt sebelum" /></label>
                {it.phase === 'kemo' && <><label className="w2">Pelarut<input value={it.diluent} onChange={e => setI(k, 'diluent', e.target.value)} placeholder="NaCl 0,9% 250 mL" /></label>
                  <label>Dosis maks<input inputMode="decimal" value={it.max_dose} onChange={e => setI(k, 'max_dose', e.target.value)} placeholder={it.unit} /></label>
                  <label>Kumulatif ≤ (mg/m²)<input inputMode="decimal" value={it.cum_limit} onChange={e => setI(k, 'cum_limit', e.target.value)} /></label></>}
              </div></div>; })}
            <datalist id="ok-drugs">{d.drugs.map(x => <option key={x.id} value={x.name}>{x.strength} {x.unit}</option>)}</datalist>
            <div className="ok-it-add">{['pre', 'kemo', 'post'].map(ph => <button key={ph} type="button" className="btn sm" onClick={() => setF(x => ({ ...x, items: [...x.items, { ...blank(), phase: ph, basis: ph === 'kemo' ? 'm2' : 'flat', compound: ph === 'kemo' }] }))}><Plus size={14} /> {d.labels.phase[ph]}</button>)}</div>
          </div>
          <div className="ok-f3">
            <label className="fx-lbl">Jumlah siklus *<input inputMode="numeric" value={f.cycles} onChange={e => s('cycles', e.target.value)} /></label>
            <label className="fx-lbl">Interval *<span className="ok-inl"><input inputMode="numeric" value={f.interval} onChange={e => s('interval', e.target.value)} /><select value={f.iunit} onChange={e => s('iunit', e.target.value)} aria-label="Satuan interval"><option value="w">minggu</option><option value="d">hari</option></select></span></label>
            <label className="fx-lbl">{revise ? 'Mulai siklus berikutnya' : 'Tanggal mulai siklus 1 *'}<input type="date" value={f.start_date} onChange={e => s('start_date', e.target.value)} />{revise && <small className="muted">Kosong = sesuai jadwal lama</small>}</label>
          </div>
        </fieldset>
        <fieldset><legend>Panel 3 · Pratinjau jadwal</legend>
          {!sched.length ? <p className="muted">Lengkapi siklus, interval, tanggal mulai & hari pemberian.</p>
            : <div className="ok-sched">{sched.map(x => <span key={x.c}><b>S{x.c}</b>{x.dates.map(dt => dShort(dt)).join(', ')}</span>)}{Number(f.cycles) > 24 && <span>…</span>}</div>}
        </fieldset>
      </div>
    </Modal>);
}

/* ---------- Order sesi (DPJP) ---------- */
function OrderModal({ d, s, p, onClose, act, busy, id }) {
  const lab0 = Object.fromEntries(Object.keys(d.labels.lab).map(k => [k, d.lab[k] ? String(d.lab[k].value) : '']));
  const labAt = Object.values(d.lab).map(x => x.at).filter(Boolean).sort()[0];
  const [f, setF] = useState({ weight: d.weight ? String(d.weight) : String(Number(p.weight)), height: d.height ? String(d.height) : String(Number(p.height)), lab: lab0, lab_at: labAt ? local(new Date(labAt)) : '', ecog: '', doses: {}, override_reason: '' });
  const [pv, setPv] = useState(null);
  const [perr, setPerr] = useState(null);
  const t = useRef(null);
  useEffect(() => {
    clearTimeout(t.current);
    t.current = setTimeout(() => api(`/api/onko/encounters/${id}`, 'POST', { action: 'session.preview', id: s.id, ...f, lab_at: f.lab_at || null }, { background: true }).then(x => { setPv(x); setPerr(null); }).catch(e => setPerr(e.message)), 350);
    return () => clearTimeout(t.current);
  }, [f, id, s.id]);
  const setL = (k, v) => setF(x => ({ ...x, lab: { ...x.lab, [k]: v } }));
  const setD = (iid, k, v) => setF(x => ({ ...x, doses: { ...x.doses, [iid]: { ...x.doses[iid], [k]: v } } }));
  const blocks = pv?.findings.filter(x => x.level === 'block') || [];
  const L = d.settings.lab;
  const thr = { anc: `≥ ${L.anc_min}`, wbc: `≥ ${L.wbc_min}`, plt: `≥ ${L.plt_min}`, hb: `≥ ${L.hb_min}`, crea: `≤ ${L.crea_max}`, sgpt: `≤ ${L.sgpt_max}` };
  return (
    <Modal wide title={`Order kemoterapi · siklus ${s.cycle_no} hari ${s.day_no}`} onClose={onClose}
      footer={<button className="btn primary" disabled={busy || !pv} onClick={() => act('session.order', { id: s.id, ...f, lab_at: f.lab_at || null }, 'Order terkirim — e-resep menunggu telaah farmasi.').then(r => r && onClose())}><FileSignature size={15} /> Order & kirim ke farmasi</button>}>
      <div className="ok-form">
        <p className="muted">{p.regimen_name} · jadwal {dLong(s.planned_date)} · BSA protokol {n2(p.bsa)} m²</p>
        <fieldset><legend>Pemeriksaan pra-siklus</legend>
          <div className="ok-f4">
            <label className="fx-lbl">BB hari ini (kg)<input inputMode="decimal" value={f.weight} onChange={e => setF(x => ({ ...x, weight: e.target.value }))} /></label>
            <label className="fx-lbl">TB (cm)<input inputMode="decimal" value={f.height} onChange={e => setF(x => ({ ...x, height: e.target.value }))} /></label>
            <div className="ok-bsa"><small>BSA dipakai</small><b>{pv?.bsa ? `${n2(pv.bsa)} m²` : '–'}</b>{pv?.crcl && <small>CrCl {n2(pv.crcl)} mL/mnt</small>}</div>
            <label className="fx-lbl">ECOG hari ini *<select value={f.ecog} onChange={e => setF(x => ({ ...x, ecog: e.target.value }))}><option value="">Pilih…</option>{ECOG.map((tt, i) => <option key={i} value={i}>{i}</option>)}</select></label>
          </div>
          <div className="ok-f4 labs">{Object.entries(d.labels.lab).map(([k, [l, u]]) => <label key={k} className="fx-lbl">{l}<span className="ok-inl"><input inputMode="decimal" value={f.lab[k]} onChange={e => setL(k, e.target.value)} /><small>{u}</small></span><small className="muted">ambang {thr[k]}{d.lab[k] ? ` · lab ${dmy(d.lab[k].at)}` : ''}</small></label>)}
            <label className="fx-lbl">Tanggal hasil lab<input type="datetime-local" value={f.lab_at} onChange={e => setF(x => ({ ...x, lab_at: e.target.value }))} /></label></div>
        </fieldset>
        <fieldset><legend>Dosis hari ke-{s.day_no}</legend>
          {perr && <p className="nc-callout danger"><AlertTriangle size={15} /> {perr}</p>}
          <div className="ok-tbl-w"><table className="ok-tbl ok-dose"><thead><tr><th>Obat</th><th>Dasar</th><th>Hitungan</th><th>% dosis</th><th>Dosis akhir</th><th>Alasan modifikasi</th></tr></thead>
            <tbody>{(pv?.doses || []).map(x => { const m = f.doses[x.item_id] || {}; return <tr key={x.item_id} className={`ph-${x.phase}`}>
              <td><b>{x.name}</b><small className="muted"> · {x.route}{x.duration ? ` · ${x.duration}` : ''}</small>{x.packs && <small className="muted"> · {x.packs} {x.pack_unit}</small>}</td>
              <td>{basisTxt(x)}</td><td>{x.calc != null ? `${n2(x.calc)} ${x.unit}` : '–'}</td>
              <td><input className="ok-num" inputMode="numeric" value={m.pct ?? '100'} onChange={e => setD(x.item_id, 'pct', e.target.value)} aria-label={`Persentase dosis ${x.name}`} /></td>
              <td><input className="ok-num w" inputMode="decimal" value={m.final ?? ''} placeholder={x.final != null ? n2(x.final) : ''} onChange={e => setD(x.item_id, 'final', e.target.value)} aria-label={`Dosis akhir ${x.name}`} /> {x.unit}</td>
              <td><input value={m.reason ?? ''} onChange={e => setD(x.item_id, 'reason', e.target.value)} placeholder={x.phase === 'kemo' ? 'bila dosis diubah' : ''} aria-label={`Alasan ${x.name}`} /></td></tr>; })}</tbody></table></div>
        </fieldset>
        <div className="ok-find">{pv?.findings.map((x, i) => <p key={i} className={`lv-${x.level}`}>{x.level === 'block' ? <ShieldAlert size={14} /> : x.level === 'warn' ? <AlertTriangle size={14} /> : <Info size={14} />} {x.text}</p>)}
          {pv && !pv.findings.length && <p className="lv-ok"><CheckCircle2 size={14} /> Semua pemeriksaan keselamatan terpenuhi.</p>}</div>
        {blocks.length > 0 && <label className="fx-lbl">Justifikasi klinis DPJP untuk melanjutkan (≥ 15 karakter)<textarea rows={2} value={f.override_reason} onChange={e => setF(x => ({ ...x, override_reason: e.target.value }))}
          placeholder="Hanya untuk temuan ambang lab/kumulatif. Data wajib (lab, ECOG, persetujuan) tidak dapat dilewati." /></label>}
      </div>
    </Modal>);
}

/* ---------- Konfirmasi pemberian (Perawat) ---------- */
const GCHECK = [['pasien', 'Identitas pasien (2 identitas) & gelang'], ['obat', 'Obat & label racikan sesuai order (nama, dosis, BUD)'], ['dosis', 'Dosis sesuai'], ['rute', 'Rute & kecepatan infus sesuai'], ['waktu', 'Waktu & urutan (pre-medikasi sudah)'],
  ['akses', 'Patensi akses vena / tidak ada tanda ekstravasasi'], ['apd', 'APD sitostatika & spill kit tersedia']];
function GiveModal({ s, d, onClose, act, busy }) {
  const [f, setF] = useState({ checks: {}, double_check: '', start_at: local(), end_at: '', reaction: 'tidak_ada', note: '' });
  const all = GCHECK.every(([k]) => f.checks[k]);
  return (
    <Modal wide title={`Konfirmasi pemberian · siklus ${s.cycle_no} hari ${s.day_no}`} onClose={onClose}
      footer={<button className="btn primary" disabled={busy || !all} onClick={() => act('session.give', { id: s.id, ...f }, 'Pemberian kemoterapi tercatat (eMAR & jadwal terapi).').then(r => r && onClose())}><Syringe size={15} /> Konfirmasi & paraf elektronik</button>}>
      <p className="muted">{s.doses.filter(x => x.phase === 'kemo').map(x => `${x.name} ${n2(x.final_dose)} ${x.unit}`).join(' · ')} · {s.rx_number}</p>
      <div className="im-5r">{GCHECK.map(([k, l]) => <label key={k} className={`fx-ck ${f.checks[k] ? 'on' : ''}`}><input type="checkbox" checked={!!f.checks[k]} onChange={e => setF(x => ({ ...x, checks: { ...x.checks, [k]: e.target.checked } }))} /><span><b>{l}</b></span>{f.checks[k] && <CheckCircle2 size={16} />}</label>)}</div>
      <div className="ok-f3">
        <label className="fx-lbl">Double-check perawat kedua *<input value={f.double_check} onChange={e => setF(x => ({ ...x, double_check: e.target.value }))} placeholder="username / NIP" /></label>
        <label className="fx-lbl">Mulai<input type="datetime-local" value={f.start_at} onChange={e => setF(x => ({ ...x, start_at: e.target.value }))} /></label>
        <label className="fx-lbl">Selesai<input type="datetime-local" value={f.end_at} onChange={e => setF(x => ({ ...x, end_at: e.target.value }))} /></label>
        <label className="fx-lbl ok-span3">Reaksi selama pemberian<select value={f.reaction} onChange={e => setF(x => ({ ...x, reaction: e.target.value }))}>{Object.entries(d.labels.reaction).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      </div>
      {f.reaction !== 'tidak_ada' && <p className="nc-callout warn"><AlertTriangle size={15} /> {f.reaction === 'ringan' ? 'Uraikan reaksi & penanganan.' : 'Reaksi ini otomatis dilaporkan sebagai dugaan ESO (MESO) ke farmasi klinik.'}{f.reaction === 'ekstravasasi' ? ' Hentikan infus, ikuti prosedur penanganan ekstravasasi, lapor DPJP.' : ''}</p>}
      <label className="fx-lbl">Catatan{f.reaction !== 'tidak_ada' ? ' *' : ''}<textarea rows={2} value={f.note} onChange={e => setF(x => ({ ...x, note: e.target.value }))} /></label>
    </Modal>);
}

function SimpleModal({ title, fields, init, onOk, onClose, busy, ok, note, danger }) {
  const [f, setF] = useState(init);
  return <Modal title={title} onClose={onClose} footer={<button className={`btn ${danger ? 'danger' : 'primary'}`} disabled={busy} onClick={() => onOk(f)}>{ok}</button>}>
    {note && <p className="muted">{note}</p>}
    {fields.map(([k, l, type, ph]) => type === 'check' ? <label key={k} className={`fx-ck ${f[k] ? 'on' : ''}`}><input type="checkbox" checked={!!f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.checked }))} /><span><b>{l}</b></span></label>
      : <label key={k} className="fx-lbl">{l}{type === 'area' ? <textarea rows={3} value={f[k]} placeholder={ph} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} /> : <input type={type || 'text'} value={f[k]} onChange={e => setF(x => ({ ...x, [k]: e.target.value }))} />}</label>)}
  </Modal>;
}
