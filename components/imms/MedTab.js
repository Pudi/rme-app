'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, CheckCircle2, ClipboardList, FileSignature, GitCompareArrows, HandHelping, History, MessageSquareText, PackageCheck, PackageX, Pill, Plus, RotateCcw, ShieldCheck, Stethoscope, Syringe, TriangleAlert, Undo2, Activity } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { hm, dmy } from '../rme/common';
import { Prescriptions } from '../cws/EhrOrders';

/* IMMS — Patient Medication 360 (Blueprint IMMS Mockup B): satu tempat untuk riwayat obat, rekonsiliasi, pemberian (eMAR),
   farmasi klinik (intervensi, PIO/KIE, PTO, dugaan ESO) dan jejak perjalanan obat. v0.96.0: Resep (buat resep, templat, status farmasi) kini menjadi bagian di sini (bagian "Resep"), bukan menu tersendiri. */
const SECS = [['profil', 'Profil obat', Pill], ['recon', 'Rekonsiliasi', GitCompareArrows], ['resep', 'Resep', FileSignature], ['emar', 'Pemberian', Syringe], ['klinik', 'Farmasi klinik', Stethoscope], ['jejak', 'Jejak obat', History]];
const n2 = v => { const x = Number(v); return Number.isFinite(x) ? String(Math.round(x * 100) / 100).replace('.', ',') : '-'; };
const when = s => (s ? `${dmy(s)} ${hm(s)}` : '-');
const RX_ST = { ordered: ['Menunggu farmasi', 'st-wait'], verified: ['Terverifikasi', 'st-serve'], dispensed: ['Diserahkan', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const RECON_ST = { draft: ['Draf', 'st-wait'], in_review: ['Ditinjau', 'st-serve'], pending_clarification: ['Menunggu klarifikasi', 'st-wait'], resolved: ['Siap ditandatangani', 'st-mon'], signed: ['Ditandatangani', 'st-done'] };
const HO_ST = { pending: ['Menunggu diterima', 'st-wait'], accepted: ['Diterima', 'st-done'], partial: ['Diterima sebagian', 'st-mon'], rejected: ['Ditolak', 'st-cancel'] };
const ADM_ST = { given: 'st-done', omitted: 'st-cancel', hold: 'st-wait', refused: 'st-cancel', unavailable: 'st-wait', other: 'st-wait' };
const RET_ST = { requested: ['Diajukan', 'st-wait'], received: ['Diterima farmasi', 'st-serve'], dispositioned: ['Selesai', 'st-done'], cancelled: ['Dibatalkan', 'st-cancel'] };
const RESP = { pending: ['Menunggu respons', 'st-wait'], accepted: ['Diterima', 'st-done'], modified: ['Dimodifikasi', 'st-mon'], rejected: ['Ditolak', 'st-cancel'] };
const TOPICS = ['Indikasi', 'Dosis', 'Cara & waktu pakai', 'Durasi', 'Efek samping', 'Interaksi', 'Penyimpanan', 'Dosis terlewat', 'Tanda bahaya', 'Kontrol / follow-up'];
const RET_REASONS = ['Terapi dihentikan', 'Pasien pulang', 'Dosis diubah', 'Pasien menolak', 'Sisa obat', 'Kemasan rusak'];
const EV_LABEL = {
  'dispensing.completed': 'Dilayani farmasi', 'handover.created': 'Diserahkan ke ruangan', 'handover.accepted': 'Diterima perawat', 'handover.rejected': 'Ditolak saat serah-terima',
  'administration.given': 'Diberikan', 'administration.omitted': 'Terlewat', 'administration.hold': 'Ditunda', 'administration.refused': 'Ditolak pasien', 'administration.unavailable': 'Tidak tersedia', 'administration.other': 'Tidak diberikan',
  'administration.corrected': 'Koreksi pemberian', 'return.requested': 'Retur diajukan', 'return.received': 'Retur diterima fisik', 'return.reusable': 'Layak stok', 'return.quarantine': 'Karantina',
  'return.not_fit': 'Tidak layak pakai', 'return.dispose': 'Dimusnahkan', 'reconciliation.completed': 'Rekonsiliasi selesai',
};
const St = ({ m, s }) => <span className={`wl-st ${m[s]?.[1] || ''}`}>{m[s]?.[0] || s}</span>;
const Empty = ({ I = ClipboardList, t, s }) => <div className="im-empty"><I size={22} /><b>{t}</b>{s && <span>{s}</span>}</div>;

export default function MedTab(props) {
  const { id, go, toast, sub } = props; // props = konteks EHR (d, id, reload, toast, can, go) + bagian awal dari go('rx')
  const [d, setD] = useState(null);
  const [err, setErr] = useState(null);
  const [sec, setSec] = useState('profil');
  const [m, setM] = useState(null); // modal aktif
  const [busy, setBusy] = useState(false);
  const load = useCallback(bg => api(`/api/imms/encounters/${id}`, 'GET', undefined, { background: !!bg }).then(x => { setD(x); setErr(null); }).catch(setErr), [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { try { const s = sessionStorage.getItem(`im-sec:${id}`); if (s && SECS.some(x => x[0] === s)) setSec(s); } catch {} }, [id]);
  useRealtime(['pharmacy'], () => { if (!document.hidden) load(true); }, { ref: id, wait: 800 });
  const pick = k => { setSec(k); try { sessionStorage.setItem(`im-sec:${id}`, k); } catch {} };
  useEffect(() => { if (sub && SECS.some(x => x[0] === sub.k)) setSec(sub.k); }, [sub]); // go('rx') dari tempat lain → bagian Resep
  const act = async (action, body = {}, ok = 'Tersimpan') => {
    setBusy(true);
    try { const r = await api(`/api/imms/encounters/${id}`, 'POST', { action, ...body }); toast('Berhasil', ok); setM(null); await load(true); return r; }
    catch (e) { toast('Gagal', e.message, 'danger'); return null; } finally { setBusy(false); }
  };
  if (err) return <p className="nc-callout warn"><AlertTriangle size={16} /> {err.message}</p>;
  if (!d) return <div className="im"><div className="im-strip">{[0, 1, 2, 3].map(i => <div key={i} className="im-sc skl" />)}</div></div>;
  const s = d.summary, role = d.role;
  const can = { pharm: ['pharmacist', 'admin'].includes(role), ttk: ['pharmacist', 'ttk', 'admin'].includes(role), doc: ['doctor', 'admin'].includes(role),
    nurse: ['nurse', 'admin'].includes(role), clin: ['pharmacist', 'doctor', 'admin'].includes(role), any: role !== 'other' };
  const P = { d, can, act, busy, setM, go, toast };
  const badge = { recon: s.discrepancy_open || null, emar: s.handover_pending || null, klinik: (s.interventions_open + s.pto_overdue + s.meso_open) || null,
    resep: (props.d?.prescriptions || []).filter(x => x.status === 'ordered').length || null };
  return (
    <div className="im">
      <div className="im-head"><h3><Pill size={18} /> Obat & Farmasi Klinik</h3><small className="muted">Perjalanan obat pasien: riwayat → rekonsiliasi → resep → serah-terima → pemberian → pemantauan</small></div>
      <div className="im-strip" role="list">
        <Sc i={ClipboardList} n={s.home_active} l="Obat sebelum masuk" onClick={() => pick('profil')} />
        <Sc i={GitCompareArrows} n={s.discrepancy_open} l="Perbedaan terbuka" tone={s.discrepancy_open ? 'warn' : ''} onClick={() => pick('recon')} sub={s.recon_admisi_signed ? 'admisi ✓' : 'admisi belum'} />
        <Sc i={PackageCheck} n={s.custody_items} l="Obat di ruangan" sub={s.handover_pending ? `${s.handover_pending} menunggu diterima` : ''} tone={s.handover_pending ? 'warn' : ''} onClick={() => pick('emar')} />
        <Sc i={Activity} n={s.pto_active} l="PTO aktif" sub={s.pto_overdue ? `${s.pto_overdue} jatuh tempo` : ''} tone={s.pto_overdue ? 'bad' : ''} onClick={() => pick('klinik')} />
        <Sc i={TriangleAlert} n={s.meso_open} l="Dugaan ESO" tone={s.meso_open ? 'bad' : ''} onClick={() => pick('klinik')} />
        <Sc i={MessageSquareText} n={s.interventions_open} l="Intervensi terbuka" tone={s.interventions_open ? 'warn' : ''} onClick={() => pick('klinik')} />
      </div>
      <Allergies d={d} go={go} />
      {s.high_alert && <p className="im-ha"><AlertTriangle size={15} /><span>Terdapat obat <b>high-alert/narkotika</b> — pemberian memerlukan double-check petugas kedua.</span></p>}
      <div className="seg im-seg" role="tablist">{SECS.map(([k, l, I]) => <button key={k} role="tab" aria-selected={sec === k} className={sec === k ? 'on' : ''} onClick={() => pick(k)}><I size={14} /> {l}{badge[k] && <em>{badge[k]}</em>}</button>)}</div>
      {sec === 'profil' && <Profil {...P} />}
      {sec === 'recon' && <Recon {...P} />}
      {sec === 'resep' && <div className="im-embed"><Prescriptions d={props.d} id={id} reload={props.reload} toast={toast} can={props.can} /></div>}
      {sec === 'emar' && <Emar {...P} />}
      {sec === 'klinik' && <Klinik {...P} />}
      {sec === 'jejak' && <Jejak {...P} />}
      {m && <Forms m={m} setM={setM} act={act} busy={busy} d={d} />}
    </div>
  );
}

function Sc({ i: I, n, l, sub, tone = '', onClick }) {
  return <button type="button" role="listitem" className={`im-sc ${tone}`} onClick={onClick}><I size={16} /><b>{n}</b><span>{l}</span>{sub && <small>{sub}</small>}</button>;
}

function Allergies({ d, go }) {
  const a = d.allergies.filter(x => x.category !== 'nka');
  const nka = d.allergies.some(x => x.category === 'nka');
  return <div className={`im-alg ${a.length ? 'bad' : nka ? 'ok' : 'none'}`}>
    {a.length ? <><AlertTriangle size={15} /> <span><b>Alergi:</b> {a.map(x => `${x.substance}${x.reaction ? ` (${x.reaction})` : ''}${x.severity === 'berat' ? ' — berat' : ''}`).join(' · ')}</span></>
      : nka ? <><CheckCircle2 size={15} /> <span>Tidak ada alergi yang diketahui</span></> : <><AlertTriangle size={15} /> <span>Alergi belum dikaji</span></>}
    <button type="button" className="btn sm" onClick={() => go('asm')}>Kelola di Pengkajian</button>
  </div>;
}

/* ---------- Profil obat (D01) ---------- */
function Profil({ d, can, act, busy, setM, go }) {
  const L = d.labels;
  const active = d.home_meds.filter(h => h.status === 'active'), ended = d.home_meds.filter(h => h.status !== 'active');
  const rxs = useMemo(() => { const g = new Map(); for (const o of d.orders) { if (!g.has(o.prescription_id)) g.set(o.prescription_id, { ...o, items: [] }); g.get(o.prescription_id).items.push(o); } return [...g.values()]; }, [d.orders]);
  return <div className="im-grid">
    <section className="im-card">
      <header><h4><ClipboardList size={16} /> Obat sebelum masuk / BPMH</h4>{can.any && <button className="btn sm primary" onClick={() => setM({ k: 'home' })}><Plus size={14} /> Tambah</button>}</header>
      {!active.length && <Empty t="Belum ada riwayat obat" s="Catat obat rutin, obat luar, OTC, suplemen & herbal beserta sumber informasinya." />}
      <ul className="im-list">{active.map(h => <li key={h.id} className="im-row">
        <div className="im-row-m"><b>{h.name}</b>{h.high_alert && <span className="ha">HA</span>}<small>{[h.strength, h.dose, h.route, h.frequency].filter(Boolean).join(' · ') || 'dosis belum dicatat'}</small>
          <small className="muted">{L.kind[h.kind]} · sumber: {L.source[h.source]}{h.source_note ? ` (${h.source_note})` : ''}{h.last_taken ? ` · terakhir ${h.last_taken}` : ''}{h.adherence !== 'tidak_diketahui' ? ` · ${h.adherence === 'patuh' ? 'patuh' : 'tidak patuh'}` : ''}</small>
          <small className="muted">dicatat {h.recorded_by_name || '-'} · {when(h.created_at)}</small></div>
        <div className="im-row-a">{h.verified_at ? <span className="im-ok" title={`Diverifikasi ${h.verified_by_name} · ${when(h.verified_at)}`}><ShieldCheck size={14} /> Terverifikasi</span>
          : can.clin && <button className="btn sm" disabled={busy} onClick={() => act('home.verify', { id: h.id }, 'Riwayat obat diverifikasi.')}><ShieldCheck size={14} /> Verifikasi</button>}
          {can.any && <button className="btn sm" onClick={() => setM({ k: 'homeEnd', h })}>Ubah status</button>}</div></li>)}</ul>
      {ended.length > 0 && <details className="im-more"><summary>{ended.length} obat dihentikan</summary><ul className="im-list">{ended.map(h => <li key={h.id} className="im-row off"><div className="im-row-m"><b>{h.name}</b><small className="muted">dihentikan {when(h.ended_at)} · {h.end_reason}</small></div></li>)}</ul></details>}
    </section>
    <section className="im-card">
      <header><h4><Pill size={16} /> Resep episode ini</h4><button className="btn sm" onClick={() => go('rx')}>Buka Resep</button></header>
      {!rxs.length && <Empty t="Belum ada resep" s="Resep dibuat di bagian Resep; status farmasi tampil di sini." />}
      <ul className="im-list">{rxs.map(r => <li key={r.prescription_id} className="im-row col">
        <div className="im-row-h"><code>{r.number}</code><St m={RX_ST} s={r.status} />{r.kind === 'pulang' && <span className="fx-chip info">Obat pulang</span>}<small className="muted">{r.prescriber_name} · {when(r.created_at)}</small></div>
        <ul className="im-sub">{r.items.map(i => <li key={i.id}>{i.high_alert && <span className="ha">HA</span>}{i.narcotic && <span className="ha nk">N</span>}<b>{i.name}</b> <span className="muted">{n2(i.qty)} {i.unit} · {i.signa || '-'}</span></li>)}</ul></li>)}</ul>
    </section>
  </div>;
}

/* ---------- Rekonsiliasi (D02, Mockup C) ---------- */
function Recon({ d, can, act, busy, setM }) {
  const L = d.labels;
  const [edit, setEdit] = useState({});
  const set = (id, k, v) => setEdit(x => ({ ...x, [id]: { ...x[id], [k]: v } }));
  return <div className="im-col">
    <div className="im-bar"><p className="muted">Bandingkan obat sebelum masuk (BPMH) dengan order saat ini. Setiap perbedaan wajib diklasifikasi, diputuskan prescriber, dan didokumentasikan sebelum ditandatangani.</p>
      {can.clin && <div className="im-bar-a">{['admisi', 'transfer', 'pulang'].map(t => <button key={t} className="btn sm" disabled={busy} onClick={() => setM({ k: 'recon', t })}><Plus size={14} /> {L.transition[t]}</button>)}</div>}</div>
    {!d.reconciliations.length && <Empty I={GitCompareArrows} t="Belum ada rekonsiliasi" s={d.home_meds.length ? 'Mulai rekonsiliasi admisi untuk membandingkan BPMH dengan order.' : 'Catat dulu obat sebelum masuk (BPMH) di Profil obat.'} />}
    {d.reconciliations.map(r => { const open = r.items.filter(i => i.status === 'open').length; return <section key={r.id} className="im-card">
      <header><h4><GitCompareArrows size={16} /> Rekonsiliasi {L.transition[r.transition].toLowerCase()}</h4><St m={RECON_ST} s={r.status} />
        <small className="muted">{r.performed_by_name} · {when(r.created_at)}{r.signed_at ? ` · ditandatangani ${r.signed_by_name} ${when(r.signed_at)}` : ''}</small></header>
      {!r.items.length && <Empty t="Tidak ada obat untuk dibandingkan" s="BPMH dan order kosong." />}
      <div className="im-cmp" role="table">
        <div className="im-cmp-h" role="row"><span>Obat sebelum masuk</span><span>Order saat ini</span><span>Hasil & keputusan</span></div>
        {r.items.map(i => { const e = { classification: i.classification || '', decision: i.decision || '', assignee: i.assignee || '', clarification: i.clarification || '', responder: i.responder || '', ...edit[i.id] };
          const editable = r.status !== 'signed' && can.clin;
          return <div key={i.id} className={`im-cmp-r ${i.status} c-${i.comparison}`} role="row">
            <span data-l="BPMH">{i.home_text || <i className="muted">—</i>}</span>
            <span data-l="Order">{i.order_text || <i className="muted">tidak ada order</i>}</span>
            <div className="im-cmp-d"><b className={`im-cmp-t c-${i.comparison}`}>{L.comparison[i.comparison]}</b>
              {i.status === 'resolved' ? <small>{L.classification[i.classification] || '-'} · <b>{L.decision[i.decision] || '-'}</b>{i.clarification ? ` · ${i.clarification}` : ''}{i.responder ? ` · oleh ${i.responder}` : ''}{i.resolved_by_name ? ` · dicatat ${i.resolved_by_name}` : ''}</small>
                : editable ? <div className="im-cmp-f">
                  <select value={e.classification} onChange={x => set(i.id, 'classification', x.target.value)} aria-label="Klasifikasi"><option value="">Klasifikasi…</option>{Object.entries(L.classification).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <select value={e.decision} onChange={x => set(i.id, 'decision', x.target.value)} aria-label="Keputusan"><option value="">Keputusan…</option>{Object.entries(L.decision).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                  <select value={e.assignee} onChange={x => set(i.id, 'assignee', x.target.value)} aria-label="Penanggung jawab"><option value="">PJ klarifikasi…</option><option value="dokter">Dokter</option><option value="apoteker">Apoteker</option><option value="unit">Unit terkait</option></select>
                  <input value={e.clarification} onChange={x => set(i.id, 'clarification', x.target.value)} placeholder="Hasil klarifikasi / dasar keputusan" aria-label="Hasil klarifikasi" />
                  <input value={e.responder} onChange={x => set(i.id, 'responder', x.target.value)} placeholder="Dokter yang memutuskan (bila bukan Anda)" aria-label="Dokter yang memutuskan" />
                  <div className="im-cmp-b"><button className="btn sm" disabled={busy} onClick={() => act('recon.item', { id: i.id, ...e }, 'Perbedaan diperbarui.')}>Simpan</button>
                    <button className="btn sm primary" disabled={busy} onClick={() => act('recon.item', { id: i.id, ...e, resolve: true }, 'Perbedaan diselesaikan.').then(ok => ok && setEdit(x => { const y = { ...x }; delete y[i.id]; return y; }))}><CheckCircle2 size={14} /> Selesaikan</button></div>
                </div> : <small className="muted">Menunggu keputusan apoteker/dokter</small>}
            </div></div>; })}
      </div>
      {r.status !== 'signed' && can.clin && <footer className="im-foot"><small className="muted">{open ? `${open} perbedaan belum diputuskan` : 'Semua perbedaan sudah diputuskan.'}</small>
        <button className="btn primary sm" disabled={busy || open > 0} onClick={() => act('recon.sign', { id: r.id }, 'Rekonsiliasi ditandatangani.')}><FileSignature size={14} /> Tandatangani</button></footer>}
    </section>; })}
  </div>;
}

/* ---------- Pemberian / eMAR & custody (D04, Mockup E) ---------- */
function Emar({ d, can, act, busy, setM }) {
  const pending = d.custody.filter(c => c.status === 'pending');
  const held = d.custody.filter(c => c.status !== 'pending' && Number(c.accepted_qty) > 0);
  const [acc, setAcc] = useState({});
  const groups = useMemo(() => { const g = new Map(); for (const c of pending) { if (!g.has(c.handover_id)) g.set(c.handover_id, { rx: c.rx_number, at: c.handover_at, by: c.handover_by_name, items: [] }); g.get(c.handover_id).items.push(c); } return [...g.entries()]; }, [pending]);
  const L = d.labels;
  return <div className="im-col">
    {groups.map(([hid, g]) => <section key={hid} className="im-card warn">
      <header><h4><HandHelping size={16} /> Serah-terima dari farmasi · {g.rx}</h4><small className="muted">diserahkan {g.by || '-'} · {when(g.at)}</small></header>
      <p className="muted small">Hitung fisik obat. Jumlah yang diterima menjadi tanggung jawab (custody) ruangan; sisa yang tidak diterima wajib diberi alasan.</p>
      <ul className="im-list">{g.items.map(c => { const v = acc[c.id] || { accepted_qty: String(Number(c.handover_qty)), reason: '' }; const short = Number(String(v.accepted_qty).replace(',', '.')) < Number(c.handover_qty);
        return <li key={c.id} className="im-row">
          <div className="im-row-m"><b>{c.name}</b>{c.high_alert && <span className="ha">HA</span>}<small>order {n2(c.order_qty)} · diserahkan <b>{n2(c.handover_qty)} {c.unit}</b></small></div>
          {can.nurse && <div className="im-acc"><label>Diterima<input inputMode="decimal" value={v.accepted_qty} onChange={e => setAcc(x => ({ ...x, [c.id]: { ...v, accepted_qty: e.target.value } }))} /></label>
            {short && <input className="im-acc-r" placeholder="Alasan tidak diterima" value={v.reason} onChange={e => setAcc(x => ({ ...x, [c.id]: { ...v, reason: e.target.value } }))} />}</div>}
        </li>; })}</ul>
      {can.nurse && <footer className="im-foot"><button className="btn primary sm" disabled={busy} onClick={() => act('handover.accept', { items: g.items.map(c => ({ id: c.id, ...(acc[c.id] || { accepted_qty: Number(c.handover_qty) }) })) }, 'Penerimaan obat tercatat.')}><PackageCheck size={14} /> Konfirmasi penerimaan</button></footer>}
    </section>)}
    <section className="im-card">
      <header><h4><PackageCheck size={16} /> Obat di ruangan</h4><small className="muted">Saldo = diterima − diberikan − retur diterima farmasi</small></header>
      {!held.length && <Empty I={PackageX} t="Belum ada obat diterima ruangan" s="Obat IGD/rawat inap muncul setelah farmasi menyerahkan dan perawat mengonfirmasi penerimaan." />}
      <ul className="im-list">{held.map(c => <li key={c.id} className={`im-row ${c.custody > 0 ? '' : 'off'}`}>
        <div className="im-row-m"><b>{c.name}</b>{c.high_alert && <span className="ha">HA</span>}{c.narcotic && <span className="ha nk">N</span>}<small>{c.signa || '-'}{c.route ? ` · ${c.route}` : ''} · {c.rx_number}</small>
          <div className="im-qty"><span>Diterima <b>{n2(c.accepted_qty)}</b></span><span>Diberikan <b>{n2(c.given_qty)}</b></span><span>Retur <b>{n2(c.returned_qty)}</b>{Number(c.return_pending_qty) > 0 && <em> (+{n2(c.return_pending_qty)} diajukan)</em>}</span><span className="sal">Saldo <b>{n2(c.custody)} {c.unit}</b></span></div>
          {c.status !== 'accepted' && <small className="muted">{HO_ST[c.status][0]}: {n2(c.rejected_qty)} ditolak — {c.reject_reason}</small>}
          {c.last_admin_at && <small className="muted">pemberian terakhir {when(c.last_admin_at)}</small>}</div>
        {can.nurse && <div className="im-row-a"><button className="btn sm primary" disabled={c.custody <= 0} onClick={() => setM({ k: 'admin', c })}><Syringe size={14} /> Beri</button>
          <button className="btn sm" onClick={() => setM({ k: 'notGiven', c })}>Tidak diberikan</button>
          <button className="btn sm" disabled={c.returnable <= 0} onClick={() => setM({ k: 'return', c })}><Undo2 size={14} /> Retur</button></div>}
      </li>)}</ul>
    </section>
    <section className="im-card">
      <header><h4><History size={16} /> Catatan pemberian</h4></header>
      {!d.administrations.length && <Empty I={Syringe} t="Belum ada catatan pemberian" />}
      <ul className="im-list">{d.administrations.map(a => <li key={a.id} className={`im-row ${a.voided ? 'void' : ''}`}>
        <div className="im-row-m"><b>{a.name}</b> <span className={`wl-st ${ADM_ST[a.status]}`}>{L.admin[a.status]}</span>{a.voided && <span className="wl-st st-cancel">Dikoreksi</span>}
          <small>{a.status === 'given' ? `${n2(a.dose_qty)} ${a.unit}${a.route ? ` · ${a.route}` : ''}` : a.reason} · {when(a.actual_at)}</small>
          <small className="muted">{a.performer_name}{a.double_check_name ? ` · double-check ${a.double_check_name}` : ''}</small></div>
        {can.nurse && !a.voided && <div className="im-row-a"><button className="btn sm" onClick={() => setM({ k: 'void', a })}><RotateCcw size={14} /> Koreksi</button></div>}</li>)}</ul>
    </section>
    {d.returns.length > 0 && <section className="im-card">
      <header><h4><Undo2 size={16} /> Retur obat</h4><small className="muted">Pengajuan tidak mengurangi saldo; saldo berkurang setelah farmasi menerima fisik.</small></header>
      <ul className="im-list">{d.returns.map(r => <li key={r.id} className="im-row">
        <div className="im-row-m"><b>{r.name}</b> <St m={RET_ST} s={r.status} /><small>diajukan {n2(r.requested_qty)} {r.unit} · {r.reason} · {r.requested_by_name} {when(r.requested_at)}</small>
          {r.received_at && <small className="muted">diterima fisik {n2(r.received_qty)} · {r.condition} · {r.received_by_name}</small>}
          {r.disposition && <small className="muted">disposition: {L.disposition[r.disposition]}{r.stock_txn_ref ? ` · ref. stok ${r.stock_txn_ref}` : ''}</small>}</div>
        {can.nurse && r.status === 'requested' && <div className="im-row-a"><button className="btn sm" disabled={busy} onClick={() => act('return.cancel', { id: r.id }, 'Pengajuan retur dibatalkan.')}>Batalkan</button></div>}</li>)}</ul>
    </section>}
  </div>;
}

/* ---------- Farmasi klinik: intervensi, PIO/KIE, PTO, dugaan ESO (D03, D06) ---------- */
function Klinik({ d, can, act, busy, setM }) {
  const L = d.labels;
  return <div className="im-grid">
    <section className="im-card">
      <header><h4><MessageSquareText size={16} /> Intervensi farmasi</h4>{can.pharm && <button className="btn sm primary" onClick={() => setM({ k: 'interv' })}><Plus size={14} /> Catat</button>}</header>
      {!d.interventions.length && <Empty t="Belum ada intervensi" s="Masalah terkait obat, rekomendasi, respons dokter dan outcome tercatat di sini." />}
      <ul className="im-list">{d.interventions.map(i => <li key={i.id} className={`im-row col ${i.status}`}>
        <div className="im-row-h"><b>{L.intervention[i.category] || i.category}</b><St m={RESP} s={i.response} />{i.status === 'closed' && <span className="wl-st st-done">Ditutup</span>}{i.rx_number && <code>{i.rx_number}</code>}</div>
        <p>{i.problem}</p>{i.recommendation && <p className="muted small">Rekomendasi: {i.recommendation}</p>}
        <small className="muted">{i.created_by_name} → {i.communicated_to_name || 'dokter'} · {when(i.created_at)}</small>
        {i.response_note && <small>Respons: {i.response_note} ({i.responded_by_name})</small>}{i.outcome && <small>Outcome: {i.outcome}</small>}
        <div className="im-row-a">{can.doc && i.status === 'open' && i.response === 'pending' && <button className="btn sm primary" onClick={() => setM({ k: 'respond', i })}>Tanggapi</button>}
          {can.pharm && i.status === 'open' && i.response !== 'pending' && <button className="btn sm" onClick={() => setM({ k: 'intervClose', i })}>Tutup + outcome</button>}</div></li>)}</ul>
    </section>
    <section className="im-card">
      <header><h4><MessageSquareText size={16} /> PIO / KIE</h4>{can.ttk && <button className="btn sm primary" onClick={() => setM({ k: 'couns' })}><Plus size={14} /> Catat</button>}</header>
      {!d.counseling.length && <Empty t="Belum ada edukasi obat" s="Termasuk PIO saat penyerahan obat oleh farmasi." />}
      <ul className="im-list">{d.counseling.map(c => <li key={c.id} className="im-row col">
        <div className="im-row-h"><b>{c.medications || 'Edukasi obat'}</b>{c.status === 'planned' ? <span className="wl-st st-wait">Terjadwal</span> : <span className={`wl-st ${c.teach_back === 'berhasil' ? 'st-done' : c.teach_back === 'gagal' ? 'st-cancel' : 'st-mon'}`}>teach-back: {c.teach_back.replace('_', ' ')}</span>}</div>
        {c.topics.length > 0 && <small>{c.topics.join(' · ')}</small>}
        <small className="muted">{c.trigger.replace('_', ' ')} · {c.method} · ke {c.recipient} · {c.created_by_name} {when(c.created_at)}</small>
        {c.follow_up && <small>Tindak lanjut: {c.follow_up}{c.follow_up_at ? ` (${when(c.follow_up_at)})` : ''}</small>}
        {can.ttk && c.status === 'planned' && <div className="im-row-a"><button className="btn sm primary" onClick={() => setM({ k: 'counsDone', c })}>Laksanakan</button></div>}</li>)}</ul>
    </section>
    <section className="im-card">
      <header><h4><Activity size={16} /> Pemantauan terapi obat (PTO)</h4>{can.clin && <button className="btn sm primary" onClick={() => setM({ k: 'pto' })}><Plus size={14} /> Kasus</button>}</header>
      {!d.pto.length && <Empty t="Belum ada kasus PTO" s="Masalah, target, parameter, baseline dan jadwal evaluasi." />}
      <ul className="im-list">{d.pto.map(c => <li key={c.id} className={`im-row col ${c.overdue ? 'due' : ''}`}>
        <div className="im-row-h"><b>{c.parameter}</b>{c.target && <small>target {c.target}</small>}{c.status === 'closed' ? <span className="wl-st st-done">Selesai</span> : c.overdue ? <span className="wl-st st-cancel">Jatuh tempo</span> : <span className="wl-st st-serve">Aktif</span>}</div>
        <p>{c.problem}</p>
        <small className="muted">baseline {c.baseline || '-'} · tiap {c.interval_hours} jam · evaluasi berikut {when(c.due_at)} · PJ {c.owner_name}</small>
        {c.observations.slice(0, 3).map(o => <small key={o.id}>• {when(o.observed_at)}: <b>{o.value}</b> ({o.evaluation}){o.recommendation ? ` — ${o.recommendation}` : ''}</small>)}
        {c.status === 'closed' && <small>Kesimpulan: {c.close_note}</small>}
        {c.status === 'active' && <div className="im-row-a">{(can.clin || can.nurse) && <button className="btn sm primary" onClick={() => setM({ k: 'ptoObs', c })}>Catat hasil</button>}
          {can.clin && <button className="btn sm" onClick={() => setM({ k: 'ptoClose', c })}>Tutup</button>}</div>}</li>)}</ul>
    </section>
    <section className="im-card">
      <header><h4><TriangleAlert size={16} /> Dugaan efek samping obat (MESO)</h4>{can.any && <button className="btn sm primary" onClick={() => setM({ k: 'meso' })}><Plus size={14} /> Laporkan</button>}</header>
      <p className="muted small">Laporan bersifat <b>dugaan</b> — sistem tidak menyimpulkan kausalitas. Medication error/near miss dilaporkan lewat alur insiden RS.</p>
      {!d.meso.length && <Empty t="Belum ada laporan dugaan ESO" />}
      <ul className="im-list">{d.meso.map(x => <li key={x.id} className="im-row col">
        <div className="im-row-h"><b>{x.suspect}</b>{x.seriousness === 'serius' && <span className="wl-st st-cancel">Serius</span>}<span className={`wl-st ${x.status === 'open' ? 'st-wait' : 'st-done'}`}>{x.status === 'open' ? 'Tindak lanjut' : 'Ditutup'}</span><small className="muted">lapor: {x.report_status}</small></div>
        <p>{x.description}</p><small className="muted">onset {x.onset || '-'} · tindakan {x.action.replace('_', ' ')} · hasil {x.outcome.replace('_', ' ')} · {x.created_by_name} {when(x.created_at)}</small>
        {can.pharm && x.status === 'open' && <div className="im-row-a"><button className="btn sm" onClick={() => setM({ k: 'mesoUpd', x })}>Tindak lanjut</button></div>}</li>)}</ul>
    </section>
  </div>;
}

/* ---------- Jejak perjalanan obat (Medication Journey) ---------- */
function Jejak({ d }) {
  const [sel, setSel] = useState('');
  const items = useMemo(() => {
    const m = new Map();
    for (const o of d.orders) m.set(o.id, { id: o.id, name: o.name, unit: o.unit, order: Number(o.qty), t: {} });
    for (const e of d.events) { if (!e.order_item_id || !m.has(e.order_item_id)) continue; const x = m.get(e.order_item_id); x.t[e.event_type] = (x.t[e.event_type] || 0) + Number(e.quantity || 0); }
    return [...m.values()];
  }, [d]);
  const evs = d.events.filter(e => !sel || e.order_item_id === sel);
  const cols = [['Order', x => x.order], ['Dilayani', x => x.t['dispensing.completed']], ['Diserahkan', x => x.t['handover.created']], ['Diterima', x => x.t['handover.accepted']],
    ['Diberikan', x => (x.t['administration.given'] || 0) + (x.t['administration.corrected'] || 0) || undefined], ['Retur diajukan', x => x.t['return.requested']], ['Retur diterima', x => x.t['return.received']], ['Layak stok', x => x.t['return.reusable']]];
  return <div className="im-col">
    <section className="im-card">
      <header><h4><ArrowRightLeft size={16} /> Kuantitas per tahap</h4><small className="muted">Setiap tahap adalah kejadian berbeda — order ≠ dilayani ≠ diterima ≠ diberikan</small></header>
      {!items.length ? <Empty t="Belum ada item obat" /> : <div className="im-tbl-w"><table className="im-tbl"><thead><tr><th>Obat</th>{cols.map(([l]) => <th key={l}>{l}</th>)}</tr></thead>
        <tbody>{items.map(x => <tr key={x.id} className={sel === x.id ? 'on' : ''} onClick={() => setSel(s => (s === x.id ? '' : x.id))}><td><b>{x.name}</b></td>{cols.map(([l, f]) => { const v = f(x); return <td key={l} data-l={l}>{v == null ? <span className="muted">–</span> : n2(v)}</td>; })}</tr>)}</tbody></table></div>}
    </section>
    <section className="im-card">
      <header><h4><History size={16} /> Linimasa kejadian{sel ? ` · ${items.find(i => i.id === sel)?.name}` : ''}</h4>{sel && <button className="btn sm" onClick={() => setSel('')}>Semua obat</button>}</header>
      {!evs.length && <Empty I={History} t="Belum ada kejadian" />}
      <ol className="im-tl">{evs.map(e => <li key={e.id} className={e.correction_of || e.event_type.endsWith('corrected') ? 'cor' : ''}><i /><div><b>{EV_LABEL[e.event_type] || e.event_type}</b>{e.quantity != null && Number(e.quantity) !== 0 && <span> · {n2(e.quantity)} {e.unit_code}</span>}
        <small className="muted">{when(e.occurred_at)} · {e.actor_name || 'sistem'}{e.source_ref ? ` · ref ${e.source_ref.slice(0, 18)}` : ''}</small>{e.reason && <small>{e.reason}</small>}</div></li>)}</ol>
    </section>
  </div>;
}

/* ---------- Formulir (modal) ---------- */
function Forms({ m, setM, act, busy, d }) {
  const L = d.labels;
  const [f, setF] = useState(() => init(m));
  const s = (k, v) => setF(x => ({ ...x, [k]: v }));
  const close = () => setM(null);
  const T = (k, l, p = {}) => <label className="fx-lbl">{l}<input value={f[k] ?? ''} onChange={e => s(k, e.target.value)} {...p} /></label>;
  const A = (k, l, p = {}) => <label className="fx-lbl">{l}<textarea rows={3} value={f[k] ?? ''} onChange={e => s(k, e.target.value)} {...p} /></label>;
  const S = (k, l, opts) => <label className="fx-lbl">{l}<select value={f[k] ?? ''} onChange={e => s(k, e.target.value)}>{Object.entries(opts).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>;
  const Ok = (label, action, body, msg) => <button className="btn primary" disabled={busy} onClick={() => act(action, body, msg)}>{label}</button>;
  const toggleTopic = t => s('topics', f.topics.includes(t) ? f.topics.filter(x => x !== t) : [...f.topics, t]);
  const Topics = () => <div className="im-topics">{TOPICS.map(t => <button type="button" key={t} className={`fx-chip btnish ${f.topics.includes(t) ? 'on' : ''}`} onClick={() => toggleTopic(t)}>{t}</button>)}</div>;
  switch (m.k) {
    case 'home': return <Modal title="Tambah obat sebelum masuk (BPMH)" onClose={close} footer={Ok('Simpan', 'home.add', f, 'Riwayat obat tercatat.')}>
      <div className="im-form">{T('name', 'Nama obat *', { autoFocus: true, placeholder: 'mis. Amlodipin' })}{T('strength', 'Kekuatan', { placeholder: '5 mg' })}{T('dose', 'Dosis', { placeholder: '1 tablet' })}
        {T('frequency', 'Frekuensi', { placeholder: '1×/hari pagi' })}{T('route', 'Rute', { placeholder: 'oral' })}{T('indication', 'Indikasi')}{T('last_taken', 'Terakhir diminum', { placeholder: 'tadi pagi 07.00' })}
        {S('kind', 'Jenis', L.kind)}{S('source', 'Sumber informasi *', L.source)}{T('source_note', 'Keterangan sumber', { placeholder: 'mis. kemasan dibawa keluarga' })}
        {S('adherence', 'Kepatuhan', { tidak_diketahui: 'Tidak diketahui', patuh: 'Patuh', tidak_patuh: 'Tidak patuh' })}</div></Modal>;
    case 'homeEnd': return <Modal title={`Ubah status: ${m.h.name}`} onClose={close} footer={Ok('Simpan', 'home.end', { id: m.h.id, status: f.status, reason: f.reason }, 'Status obat diperbarui.')}>
      {S('status', 'Status', { stopped: 'Dihentikan / tidak diminum lagi', 'entered-in-error': 'Salah input' })}{A('reason', 'Alasan *')}</Modal>;
    case 'recon': return <Modal title={`Mulai rekonsiliasi ${L.transition[m.t].toLowerCase()}`} onClose={close} footer={Ok('Mulai & bandingkan', 'recon.create', { transition: m.t, note: f.note }, 'Rekonsiliasi dibuat.')}>
      <p className="muted">Sistem membandingkan {d.home_meds.filter(h => h.status === 'active').length} obat BPMH aktif dengan {m.t === 'pulang' ? 'resep pulang' : 'order aktif episode ini'}. Item yang sama otomatis ditandai "sesuai — lanjut".</p>{A('note', 'Catatan (opsional)')}</Modal>;
    case 'admin': { const c = m.c, ha = c.high_alert || c.narcotic; const ck = f.checks;
      return <Modal title={`Beri obat: ${c.name}`} onClose={close} footer={Ok('Catat pemberian', 'admin.record', { handover_item_id: c.id, status: 'given', dose_qty: f.dose_qty, route: f.route, actual_at: f.actual_at, checks: ck, double_check: f.double_check }, 'Pemberian obat tercatat.')}>
        <p className="muted">{c.signa || '-'} · saldo di ruangan <b>{n2(c.custody)} {c.unit}</b></p>
        <div className="im-form">{T('dose_qty', `Dosis diberikan (${c.unit}) *`, { inputMode: 'decimal', autoFocus: true })}{T('route', 'Rute')}{T('actual_at', 'Waktu aktual', { type: 'datetime-local' })}</div>
        <div className="im-5r">{[['pasien', 'Benar pasien (2 identitas)'], ['obat', 'Benar obat'], ['dosis', 'Benar dosis'], ['rute', 'Benar rute'], ['waktu', 'Benar waktu']].map(([k, l]) =>
          <label key={k} className={`fx-ck ${ck[k] ? 'on' : ''}`}><input type="checkbox" checked={!!ck[k]} onChange={e => s('checks', { ...ck, [k]: e.target.checked })} /><span><b>{l}</b></span>{ck[k] && <CheckCircle2 size={16} />}</label>)}</div>
        {ha && <div className="nc-callout warn"><AlertTriangle size={15} /> High-alert/narkotika: double-check oleh petugas kedua. {T('double_check', 'Username/NIP petugas kedua *')}</div>}
      </Modal>; }
    case 'notGiven': return <Modal title={`Tidak diberikan: ${m.c.name}`} onClose={close} footer={Ok('Simpan', 'admin.record', { handover_item_id: m.c.id, status: f.status, reason: f.reason, actual_at: f.actual_at }, 'Tercatat.')}>
      {S('status', 'Status', Object.fromEntries(Object.entries(L.admin).filter(([k]) => k !== 'given')))}{A('reason', 'Alasan *')}{T('actual_at', 'Waktu', { type: 'datetime-local' })}</Modal>;
    case 'void': return <Modal title="Koreksi catatan pemberian" onClose={close} footer={Ok('Koreksi', 'admin.void', { id: m.a.id, reason: f.reason }, 'Catatan dikoreksi.')}>
      <p className="muted">Catatan asli tidak dihapus; ditandai dikoreksi dan jejaknya tersimpan.</p>{A('reason', 'Alasan koreksi *')}</Modal>;
    case 'return': return <Modal title={`Ajukan retur: ${m.c.name}`} onClose={close} footer={Ok('Ajukan retur', 'return.request', { handover_item_id: m.c.id, qty: f.qty, reason: f.reason }, 'Retur diajukan ke farmasi.')}>
      <p className="muted">Maksimal {n2(m.c.returnable)} {m.c.unit}. Saldo ruangan baru berkurang setelah farmasi menerima fisik obat.</p>
      {T('qty', `Jumlah (${m.c.unit}) *`, { inputMode: 'decimal', autoFocus: true })}
      <div className="fx-reasons">{RET_REASONS.map(t => <button type="button" key={t} className={`fx-chip btnish ${f.reason === t ? 'on' : ''}`} onClick={() => s('reason', t)}>{t}</button>)}</div>{T('reason', 'Alasan *')}</Modal>;
    case 'interv': return <Modal title="Catat intervensi farmasi" onClose={close} footer={Ok('Kirim ke dokter', 'intervention.add', f, 'Intervensi dikirim.')}>
      <div className="im-form">{S('category', 'Kategori masalah', L.intervention)}
        <label className="fx-lbl">Resep terkait<select value={f.prescription_id} onChange={e => s('prescription_id', e.target.value)}><option value="">— tanpa resep —</option>{[...new Map(d.orders.map(o => [o.prescription_id, o])).values()].map(o => <option key={o.prescription_id} value={o.prescription_id}>{o.number} · {o.prescriber_name}</option>)}</select></label>
        {S('channel', 'Komunikasi via', { rme: 'RME (notifikasi)', telepon: 'Telepon', langsung: 'Langsung', lainnya: 'Lainnya' })}</div>
      {A('problem', 'Masalah terkait obat *')}{A('recommendation', 'Rekomendasi')}</Modal>;
    case 'respond': return <Modal title="Tanggapi rekomendasi farmasi" onClose={close} footer={Ok('Kirim respons', 'intervention.respond', { id: m.i.id, response: f.response, note: f.note }, 'Respons terkirim.')}>
      <p>{m.i.problem}</p>{m.i.recommendation && <p className="muted">Rekomendasi: {m.i.recommendation}</p>}
      {S('response', 'Respons', { accepted: 'Diterima', modified: 'Diterima dengan modifikasi', rejected: 'Tidak diterima' })}{A('note', 'Catatan / alasan')}
      <p className="muted small">Perubahan resep tetap dilakukan di menu Resep.</p></Modal>;
    case 'intervClose': return <Modal title="Tutup intervensi" onClose={close} footer={Ok('Tutup', 'intervention.close', { id: m.i.id, outcome: f.outcome }, 'Intervensi ditutup.')}>{A('outcome', 'Outcome / hasil *')}</Modal>;
    case 'couns': return <Modal wide title="Catat PIO / KIE" onClose={close} footer={<><button className="btn" disabled={busy} onClick={() => act('counseling.add', { ...f, status: 'planned' }, 'PIO/KIE dijadwalkan.')}>Jadwalkan saja</button>{Ok('Simpan', 'counseling.add', f, 'PIO/KIE tercatat.')}</>}>
      <div className="im-form">{T('medications', 'Obat yang diedukasi *', { placeholder: 'mis. Insulin glargine, Metformin' })}
        {S('trigger', 'Pemicu', { obat_baru: 'Obat baru', perubahan: 'Perubahan regimen', high_alert: 'Obat high-alert', cara_khusus: 'Cara pakai khusus', pulang: 'Rencana pulang', permintaan: 'Permintaan pasien', lainnya: 'Lainnya' })}
        {S('method', 'Metode', { lisan: 'Lisan', tertulis: 'Tertulis/leaflet', demonstrasi: 'Demonstrasi', video: 'Video', lainnya: 'Lainnya' })}{S('recipient', 'Penerima', { pasien: 'Pasien', keluarga: 'Keluarga', pendamping: 'Pendamping' })}
        {S('teach_back', 'Hasil teach-back', { berhasil: 'Berhasil', sebagian: 'Sebagian', gagal: 'Belum paham', tidak_dilakukan: 'Tidak dilakukan' })}{T('follow_up_at', 'Jadwal tindak lanjut', { type: 'datetime-local' })}</div>
      <b className="im-lbl">Topik edukasi</b><Topics />{A('note', 'Catatan')}{T('follow_up', 'Rencana tindak lanjut')}</Modal>;
    case 'counsDone': return <Modal title="Laksanakan PIO/KIE" onClose={close} footer={Ok('Simpan', 'counseling.done', { id: m.c.id, topics: f.topics, teach_back: f.teach_back, note: f.note, method: f.method }, 'PIO/KIE tercatat.')}>
      <p className="muted">{m.c.medications}</p><b className="im-lbl">Topik edukasi</b><Topics />
      <div className="im-form">{S('method', 'Metode', { lisan: 'Lisan', tertulis: 'Tertulis/leaflet', demonstrasi: 'Demonstrasi', video: 'Video', lainnya: 'Lainnya' })}{S('teach_back', 'Hasil teach-back', { berhasil: 'Berhasil', sebagian: 'Sebagian', gagal: 'Belum paham', tidak_dilakukan: 'Tidak dilakukan' })}</div>{A('note', 'Catatan')}</Modal>;
    case 'pto': return <Modal wide title="Kasus pemantauan terapi obat" onClose={close} footer={Ok('Simpan', 'pto.add', f, 'Kasus PTO dibuat.')}>
      {A('problem', 'Masalah terkait obat *')}<div className="im-form">{T('medications', 'Obat dipantau')}{T('parameter', 'Parameter *', { placeholder: 'mis. Kalium serum / INR / GDS' })}{T('target', 'Target', { placeholder: '3,5–5,0 mmol/L' })}
        {T('baseline', 'Baseline')}{T('data_source', 'Sumber data', { placeholder: 'Lab / TTV / observasi' })}{T('interval_hours', 'Evaluasi tiap (jam)', { inputMode: 'numeric' })}</div>{A('goal', 'Tujuan terapi')}</Modal>;
    case 'ptoObs': return <Modal title={`Hasil pemantauan: ${m.c.parameter}`} onClose={close} footer={Ok('Simpan', 'pto.obs', { id: m.c.id, value: f.value, evaluation: f.evaluation, recommendation: f.recommendation }, 'Hasil tercatat.')}>
      {T('value', 'Nilai / hasil *', { autoFocus: true })}{S('evaluation', 'Evaluasi', { tercapai: 'Target tercapai', belum: 'Belum tercapai', memburuk: 'Memburuk' })}{A('recommendation', 'Rekomendasi')}</Modal>;
    case 'ptoClose': return <Modal title="Tutup kasus PTO" onClose={close} footer={Ok('Tutup', 'pto.close', { id: m.c.id, note: f.note }, 'Kasus PTO ditutup.')}>{A('note', 'Kesimpulan & tindak lanjut *')}</Modal>;
    case 'meso': return <Modal wide title="Laporan dugaan efek samping obat" onClose={close} footer={Ok('Simpan laporan', 'meso.add', f, 'Dugaan ESO dilaporkan.')}>
      <div className="im-form">{T('suspect', 'Obat tersangka *')}{T('concomitant', 'Obat penyerta')}{T('drug_started', 'Mulai obat', { placeholder: 'tgl/jam' })}{T('onset', 'Onset reaksi', { placeholder: 'tgl/jam' })}
        {S('seriousness', 'Keseriusan', { tidak_serius: 'Tidak serius', serius: 'Serius' })}{f.seriousness === 'serius' && S('serious_criteria', 'Kriteria serius *', { '': '—', 'Mengancam jiwa': 'Mengancam jiwa', 'Rawat inap/perpanjangan': 'Rawat inap/perpanjangan', 'Cacat menetap': 'Cacat menetap', 'Kematian': 'Kematian', 'Kelainan kongenital': 'Kelainan kongenital', 'Kondisi medis penting': 'Kondisi medis penting' })}
        {S('act', 'Tindakan terhadap obat', { lanjut: 'Dilanjutkan', kurangi_dosis: 'Dosis dikurangi', hentikan: 'Dihentikan', ganti: 'Diganti', lainnya: 'Lainnya' })}
        {S('outcome', 'Hasil', { belum_sembuh: 'Belum sembuh', membaik: 'Membaik', sembuh: 'Sembuh', gejala_sisa: 'Sembuh dengan gejala sisa', meninggal: 'Meninggal', tidak_diketahui: 'Tidak diketahui' })}</div>
      {A('description', 'Deskripsi reaksi *')}</Modal>;
    case 'mesoUpd': return <Modal title="Tindak lanjut laporan ESO" onClose={close} footer={<>{Ok('Simpan', 'meso.update', { id: m.x.id, outcome: f.outcome, report_status: f.report_status }, 'Laporan diperbarui.')}<button className="btn" disabled={busy} onClick={() => act('meso.update', { id: m.x.id, outcome: f.outcome, report_status: f.report_status, close: true }, 'Laporan ditutup.')}>Simpan & tutup</button></>}>
      {S('outcome', 'Hasil', { belum_sembuh: 'Belum sembuh', membaik: 'Membaik', sembuh: 'Sembuh', gejala_sisa: 'Sembuh dengan gejala sisa', meninggal: 'Meninggal', tidak_diketahui: 'Tidak diketahui' })}
      {S('report_status', 'Status pelaporan', { draft: 'Draf', internal: 'Dilaporkan ke Komite/PFT', bpom: 'Dilaporkan ke BPOM (e-MESO)' })}</Modal>;
    default: return null;
  }
}
const local = () => { const t = new Date(Date.now() - new Date().getTimezoneOffset() * 60000); return t.toISOString().slice(0, 16); };
function init(m) {
  switch (m.k) {
    case 'home': return { kind: 'resep', source: 'wawancara', adherence: 'tidak_diketahui' };
    case 'homeEnd': return { status: 'stopped' };
    case 'admin': return { dose_qty: '', route: m.c.route || '', actual_at: local(), checks: {} };
    case 'notGiven': return { status: 'hold', actual_at: local() };
    case 'interv': return { category: 'dosis', channel: 'rme', prescription_id: '' };
    case 'respond': return { response: 'accepted' };
    case 'couns': return { trigger: 'obat_baru', method: 'lisan', recipient: 'pasien', teach_back: 'berhasil', topics: [] };
    case 'counsDone': return { topics: [], teach_back: 'berhasil', method: m.c.method };
    case 'pto': return { interval_hours: '24' };
    case 'ptoObs': return { evaluation: 'belum' };
    case 'meso': return { seriousness: 'tidak_serius', act: 'lanjut', outcome: 'belum_sembuh' };
    case 'mesoUpd': return { outcome: m.x.outcome, report_status: m.x.report_status };
    default: return {};
  }
}
