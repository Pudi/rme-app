'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowUpRight, BadgeCheck, CheckCircle2, ClipboardList, FlaskConical, HandHelping, Plus, Printer, RotateCcw, Save, Settings2, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';
import { PatientAvatar, ageFull, rm7, dmy, hm } from '../rme/common';
import CytoSheet from '../farmasi/CytoSheet';

/* Farmasi › Sitostatika (v0.76.0) — Form Order Dispensing (racik aseptik), master regimen KFT & aturan keselamatan kemoterapi.
   Resep sesi kemoterapi ditelaah di tab Telaah & Penyerahan (alur existing); penyerahan memakai dispensing → serah-terima IMMS. */
const when = s => (s ? `${dmy(s)} ${hm(s)}` : '-');
const n2 = v => (v == null || v === '' ? '–' : String(Math.round(Number(v) * 100) / 100).replace('.', ','));
const sexOf = g => (g === 'male' ? 'L' : g === 'female' ? 'P' : '');
const dLong = d => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('id-ID', { weekday: 'short', day: '2-digit', month: 'short', timeZone: 'UTC' });
const localDT = dt => { const t = new Date(dt.getTime() - dt.getTimezoneOffset() * 60000); return t.toISOString().slice(0, 16); };
const LANES = [
  ['telaah', 'Menunggu telaah resep', r => r.status === 'ordered' && r.rx_status === 'ordered'],
  ['racik', 'Siap racik', r => r.status === 'ordered' && r.rx_status === 'verified' && (!r.comp_status || r.comp_status === 'draft')],
  ['verif', 'Menunggu verifikasi apoteker', r => r.status === 'ordered' && r.comp_status === 'prepared'],
  ['serah', 'Siap diserahkan', r => r.status === 'ordered' && r.comp_status === 'verified'],
  ['selesai', 'Diserahkan (3 hari)', r => ['dispensed', 'given'].includes(r.status)],
];
const COMP = { draft: ['Draf', 'st-wait'], prepared: ['Disiapkan', 'st-serve'], verified: ['Terverifikasi', 'st-mon'], handed: ['Diserahkan', 'st-done'] };

export default function Sitostatika({ canWrite }) {
  const [v, setV] = useState('antrean');
  return <div className="ok-w ok-farm">
    <div className="seg ok-seg" role="tablist">{[['antrean', 'Order dispensing', ClipboardList], ['regimen', 'Master regimen', FlaskConical], ['aturan', 'Aturan keselamatan', Settings2]].map(([k, l, I]) =>
      <button key={k} role="tab" aria-selected={v === k} className={v === k ? 'on' : ''} onClick={() => setV(k)}><I size={14} /> {l}</button>)}</div>
    {v === 'antrean' && <Queue canWrite={canWrite} />}
    {v === 'regimen' && <Regimens canWrite={canWrite} />}
    {v === 'aturan' && <Rules canWrite={canWrite} />}
  </div>;
}

function Queue({ canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [open, setOpen] = useState(null);
  const load = useCallback(() => api('/api/onko/pharmacy', 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 60000); return () => clearInterval(t); }, [load]);
  useRealtime(['pharmacy'], () => load(), { wait: 1000 });
  if (!d) return <div className="ok-skl tall" />;
  return <>
    <div className="um-kpi ok-kpi">{LANES.slice(0, 4).map(([k, l, f]) => <div key={k} className="um-k"><small>{l}</small><b>{d.rows.filter(f).length}</b></div>)}
      <div className="um-k"><small>Sesi terjadwal 7 hari</small><b>{d.planned_7d}</b></div></div>
    {LANES.map(([k, l, f]) => { const rows = d.rows.filter(f); if (!rows.length && k === 'selesai') return null;
      return <section key={k} className={`ok-card ok-lane l-${k}`}><header><h4>{l}</h4><b className="im-lane-n">{rows.length}</b></header>
        {!rows.length ? <p className="muted">Tidak ada.</p> : rows.map(r => <div key={r.id} className="ok-q">
          <Link href={`/rme/ehr/${r.encounter_id}#kemo`} className="im-pt" title="Buka tab Kemoterapi pasien"><PatientAvatar sex={sexOf(r.gender_code)} size={15} />
            <span className="im-pt-t"><b>{r.full_name}</b><small>{r.mrn ? rm7(r.mrn) : '-'} · {[sexOf(r.gender_code), ageFull(r.birth_date)].filter(Boolean).join(' · ')}</small></span><ArrowUpRight size={14} /></Link>
          <div className="ok-q-m"><b>{r.regimen_name} · siklus {r.cycle_no} hari {r.day_no}</b><small className="muted">{dLong(r.planned_date)} · {r.rx_number} · DPJP {r.dpjp_name || '-'}</small>
            <small>{r.chemo || '-'}{r.bsa ? ` · BSA ${n2(r.bsa)} m²` : ''}</small>{r.bud && r.status === 'ordered' && <small className={new Date(r.bud) < new Date() ? 'ok-warn' : 'muted'}>BUD {when(r.bud)}</small>}</div>
          <div className="ok-q-a">{r.comp_status && <span className={`wl-st ${COMP[r.comp_status][1]}`}>{COMP[r.comp_status][0]}</span>}
            {k === 'telaah' ? <a className="btn sm" href="/farmasi">Telaah resep</a> : <button className={`btn sm ${k === 'selesai' ? '' : 'primary'}`} onClick={() => setOpen(r.id)}>{k === 'selesai' ? 'Lihat' : 'Buka order dispensing'}</button>}</div>
        </div>)}</section>; })}
    {open && <Dispensing sid={open} canWrite={canWrite} onClose={() => setOpen(null)} onChange={load} />}
  </>;
}

/* ---------- Form Order Dispensing (Farmasi) ---------- */
const VCHECK = [['identitas', 'Identitas pasien & label racikan sesuai'], ['dosis', 'Perhitungan BSA & dosis sesuai protokol'], ['pelarut', 'Jenis & volume pelarut/cairan sesuai'], ['fisik', 'Fisik larutan jernih, tanpa partikel, kemasan utuh'], ['bud', 'BUD & suhu simpan tercantum']];
function Dispensing({ sid, canWrite, onClose, onChange }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  const [ck, setCk] = useState({});
  const [extra, setExtra] = useState({ handed_to: '', reason: '' });
  const load = useCallback(() => api(`/api/onko/pharmacy?session=${sid}`).then(x => { setD(x); const c = x.compounding;
    setF({ items: x.items.map(i => ({ ...i, volume_ml: i.volume_ml ?? '', batch: i.batch || '' })), bud: c?.bud ? localDT(new Date(c.bud)) : localDT(new Date(Date.now() + 24 * 3600e3)), storage: c?.storage || '', light_protect: !!c?.light_protect, final_volume: c?.final_volume ?? '', note: c?.note || '' }); })
    .catch(e => { toast('Gagal', e.message, 'danger'); onClose(); }), [sid, toast, onClose]);
  useEffect(() => { load(); }, [load]);
  if (!d || !f) return <Modal title="Order dispensing sitostatika" onClose={onClose}><div className="ok-skl tall" /></Modal>;
  const s = d.session, c = d.compounding, st = c?.status || 'new', role = d.role;
  const isPh = ['pharmacist', 'admin'].includes(role), isTtk = ['pharmacist', 'ttk', 'admin'].includes(role);
  const editable = canWrite && isTtk && s.status === 'ordered' && (!c || c.status === 'draft');
  const act = async (action, body = {}, ok) => { setBusy(true); try { await api('/api/onko/pharmacy', 'POST', { action, session_id: sid, ...body }); toast('Berhasil', ok); onChange(); await load(); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return false; } finally { setBusy(false); } };
  const save = () => act('compounding.save', { ...f, bud: f.bud ? new Date(f.bud).toISOString() : null }, 'Order dispensing tersimpan.');
  const setI = (k, key, val) => setF(x => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, [key]: val } : it)) }));
  const add = kind => setF(x => ({ ...x, items: [...x.items, { kind, name: kind === 'pelarut' ? 'NaCl 0,9%' : kind === 'infus' ? 'Dekstrosa 5%' : '', dose: '', method: '', volume_ml: '', batch: '' }] }));
  const totalVol = f.items.reduce((a, i) => a + (Number(i.volume_ml) || 0), 0);
  const footer = <>
    {editable && <button className="btn" disabled={busy} onClick={save}><Save size={15} /> Simpan draf</button>}
    {editable && c && <button className="btn primary" disabled={busy || s.rx_status !== 'verified'} title={s.rx_status !== 'verified' ? 'Resep belum ditelaah' : ''} onClick={async () => { if (await act('compounding.save', { ...f, bud: f.bud ? new Date(f.bud).toISOString() : null }, 'Tersimpan.')) act('compounding.prepare', {}, 'Racikan disiapkan — menunggu verifikasi apoteker.'); }}><FlaskConical size={15} /> Selesai racik</button>}
    {canWrite && isPh && st === 'prepared' && <button className="btn primary" disabled={busy || !VCHECK.every(([k]) => ck[k])} onClick={() => act('compounding.verify', { checks: ck }, 'Racikan terverifikasi.')}><ShieldCheck size={15} /> Verifikasi</button>}
    {canWrite && isPh && ['prepared', 'verified'].includes(st) && <button className="btn" disabled={busy || extra.reason.trim().length < 5} onClick={() => act('compounding.reopen', { reason: extra.reason }, 'Dikembalikan ke draf.')}><RotateCcw size={15} /> Kembalikan</button>}
    {canWrite && isTtk && st === 'verified' && <button className="btn primary" disabled={busy} onClick={() => act('compounding.handover', { handed_to: extra.handed_to }, 'Diserahkan — menunggu diterima perawat ruangan.').then(ok => ok && onClose())}><HandHelping size={15} /> Serahkan ke perawat</button>}
    {c && <button className="btn" onClick={() => { document.body.classList.add('ok-printing-od'); setTimeout(() => { window.print(); document.body.classList.remove('ok-printing-od'); }, 50); }}><Printer size={15} /> Cetak</button>}
  </>;
  return (
    <Modal wide title={`Order dispensing · ${s.regimen_name} S${s.cycle_no}·H${s.day_no}`} onClose={onClose} footer={footer}>
      <div className="ok-form ok-od">
        <div className="ok-idbar"><b>{s.full_name}</b><span>RM {s.mrn ? rm7(s.mrn) : '-'}</span><span>{[sexOf(s.gender_code), ageFull(s.birth_date)].filter(Boolean).join(' · ')}</span><span>{s.rx_number}</span>
          {c && <span className={`wl-st ${COMP[c.status][1]}`}>{COMP[c.status][0]}</span>}</div>
        <div className="ok-kv wrap">
          <span><small>Diagnosa</small><b>{s.diagnosis}</b></span><span><small>BB / TB</small><b>{n2(s.weight)} kg · {n2(s.height)} cm</b></span><span><small>BSA</small><b>{n2(s.bsa)} m²</b></span>
          <span><small>Regimen</small><b>{s.regimen_name}</b></span><span><small>Siklus / hari ke</small><b>{s.cycle_no} / {s.day_no}</b></span><span><small>Jadwal</small><b>{dLong(s.planned_date)}</b></span>
        </div>
        {s.rx_status !== 'verified' && s.status === 'ordered' && <p className="nc-callout warn"><AlertTriangle size={15} /> Resep {s.rx_number} belum ditelaah — selesaikan telaah di tab Telaah & Penyerahan sebelum racik.</p>}
        {s.override_reason && <p className="nc-callout warn"><AlertTriangle size={15} /> DPJP melanjutkan dengan justifikasi: {s.override_reason}</p>}
        <fieldset><legend>Order DPJP (dosis final)</legend>
          <div className="ok-tbl-w"><table className="ok-tbl"><thead><tr><th>Jenis</th><th>Obat</th><th>Dosis</th><th>Rute · durasi</th><th>Kemasan</th></tr></thead>
            <tbody>{d.doses.map(x => <tr key={x.id} className={`ph-${x.phase}`}><td>{x.phase === 'kemo' ? 'Kemo' : x.phase === 'pre' ? 'Pre' : 'Post'}</td><td><b>{x.name}</b>{x.pct !== 100 && <small className="ok-warn"> · {x.pct}%{x.reason ? ` (${x.reason})` : ''}</small>}</td>
              <td>{n2(x.final_dose)} {x.unit}</td><td>{[x.route, x.duration].filter(Boolean).join(' · ')}</td><td>{x.strength ? `${x.strength} / ${x.pack_unit}` : '–'}</td></tr>)}</tbody></table></div>
        </fieldset>
        <CytoSheet ws={d.worksheet} f={f} setF={setF} editable={editable} />
        <fieldset disabled={!editable}><legend>Rincian racikan</legend>
          <div className="ok-items">{f.items.map((it, k) => <div key={k} className={`ok-it k-${it.kind}`}>
            <div className="ok-it-h"><b>{k + 1}</b><select value={it.kind} onChange={e => setI(k, 'kind', e.target.value)} aria-label="Tipe">{Object.entries(d.labels.kind).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
              <input className="ok-it-n" value={it.name} onChange={e => setI(k, 'name', e.target.value)} placeholder="Nama" aria-label="Nama" />
              {editable && <button type="button" className="btn sm ghost" aria-label="Hapus baris" onClick={() => setF(x => ({ ...x, items: x.items.filter((_, j) => j !== k) }))}><Trash2 size={14} /></button>}</div>
            <div className="ok-it-g">
              <label>Dosis<input value={it.dose || ''} onChange={e => setI(k, 'dose', e.target.value)} /></label>
              <label className="w2">Cara pemberian / detail<input value={it.method || ''} onChange={e => setI(k, 'method', e.target.value)} placeholder="mis. IV drip 2 jam, line terpisah" /></label>
              <label>Volume (mL)<input inputMode="decimal" value={it.volume_ml} onChange={e => setI(k, 'volume_ml', e.target.value)} /></label>
              <label>No. batch<input value={it.batch} onChange={e => setI(k, 'batch', e.target.value)} /></label>
            </div></div>)}
            {editable && <div className="ok-it-add">{Object.entries(d.labels.kind).map(([k, l]) => <button key={k} type="button" className="btn sm" onClick={() => add(k)}><Plus size={14} /> {l}</button>)}</div>}
          </div>
          <div className="ok-f4">
            <label className="fx-lbl">BUD (beyond use date) *<input type="datetime-local" value={f.bud} onChange={e => setF(x => ({ ...x, bud: e.target.value }))} /></label>
            <label className="fx-lbl">Suhu penyimpanan *<select value={f.storage} onChange={e => setF(x => ({ ...x, storage: e.target.value }))}><option value="">Pilih…</option>{Object.entries(d.labels.storage).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
            <label className="fx-lbl">Volume akhir (mL)<input inputMode="decimal" value={f.final_volume} placeholder={totalVol ? `≈ ${n2(totalVol)}` : ''} onChange={e => setF(x => ({ ...x, final_volume: e.target.value }))} /></label>
            <label className={`fx-ck ${f.light_protect ? 'on' : ''}`}><input type="checkbox" checked={f.light_protect} onChange={e => setF(x => ({ ...x, light_protect: e.target.checked }))} /><span><b>Lindungi dari cahaya</b></span></label>
          </div>
          <label className="fx-lbl">Catatan<textarea rows={2} value={f.note} onChange={e => setF(x => ({ ...x, note: e.target.value }))} /></label>
        </fieldset>
        <fieldset><legend>Petugas</legend>
          <div className="ok-kv wrap">
            <span><small>DPJP</small><b>{s.dpjp_name || '-'}</b></span>
            <span><small>Peracik (apoteker/asisten)</small><b>{c?.prepared_by_name ? `${c.prepared_by_name} · ${when(c.prepared_at)}` : '–'}</b></span>
            <span><small>Verifikasi apoteker</small><b>{c?.verified_by_name ? `${c.verified_by_name} · ${when(c.verified_at)}` : '–'}</b></span>
            <span><small>Serah terima ke perawat</small><b>{c?.handed_by_name ? `${c.handed_by_name} → ${c.handed_to || 'perawat ruangan'} · ${when(c.handed_at)}` : '–'}</b></span>
          </div>
          {canWrite && isPh && st === 'prepared' && <div className="im-5r">{VCHECK.map(([k, l]) => <label key={k} className={`fx-ck ${ck[k] ? 'on' : ''}`}><input type="checkbox" checked={!!ck[k]} onChange={e => setCk(x => ({ ...x, [k]: e.target.checked }))} /><span><b>{l}</b></span>{ck[k] && <CheckCircle2 size={16} />}</label>)}
            <small className="muted">Verifikasi independen oleh apoteker selain peracik.</small></div>}
          {canWrite && isPh && ['prepared', 'verified'].includes(st) && <label className="fx-lbl">Alasan bila dikembalikan ke draf<input value={extra.reason} onChange={e => setExtra(x => ({ ...x, reason: e.target.value }))} placeholder="mis. volume pelarut tidak sesuai" /></label>}
          {canWrite && isTtk && st === 'verified' && <label className="fx-lbl">Diserahkan kepada (perawat penerima)<input value={extra.handed_to} onChange={e => setExtra(x => ({ ...x, handed_to: e.target.value }))} placeholder="nama perawat / ruangan ODC" /><small className="muted">Perawat menerima & memeriksa di tab Obat & Farmasi pasien (serah-terima IMMS).</small></label>}
        </fieldset>
      </div>
    </Modal>);
}

/* ---------- Master regimen (KFT / Tim Onkologi) ---------- */
const R_ST = { draft: ['Draf — perlu persetujuan KFT', 'st-wait'], approved: ['Disetujui', 'st-done'], retired: ['Nonaktif', 'st-cancel'] };
const blankItem = () => ({ phase: 'kemo', drug_id: '', name: '', basis: 'm2', dose: '', unit: 'mg', route: 'IV', days: '1', duration: '', timing: '', diluent: '', max_dose: '', cum_limit: '', compound: true, note: '' });
function Regimens({ canWrite }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [ed, setEd] = useState(null);
  const [ap, setAp] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api('/api/onko/pharmacy?view=regimen', 'GET', undefined, { background: true }).then(setD).catch(e => toast('Gagal memuat', e.message, 'danger')), [toast]);
  useEffect(() => { load(); }, [load]);
  const act = async (action, body, ok) => { setBusy(true); try { await api('/api/onko/pharmacy', 'POST', { action, ...body }); toast('Berhasil', ok); await load(); return true; } catch (e) { toast('Gagal', e.message, 'danger'); return false; } finally { setBusy(false); } };
  if (!d) return <div className="ok-skl tall" />;
  const ph = { pre: 'Pre', kemo: 'Kemo', post: 'Post' };
  return <>
    <div className="ok-head"><p className="muted">Regimen hanya dapat dipakai DPJP tanpa justifikasi setelah disetujui Komite Farmasi & Terapi (KFT)/Tim Onkologi. Setiap perubahan mengembalikan status ke draf.</p>
      {canWrite && <button className="btn primary sm" onClick={() => setEd({ code: '', name: '', indication: '', cycle_days: '21', default_cycles: '6', emetogenic: 'sedang', note: '', items: [blankItem()] })}><Plus size={14} /> Regimen baru</button>}</div>
    <div className="ok-regs">{d.regimens.map(r => <section key={r.id} className={`ok-card ok-reg r-${r.status}`}>
      <header><div><h4>{r.name} <small className="muted">{r.code}</small></h4><small className="muted">{r.indication} · siklus {r.cycle_days} hari × {r.default_cycles} · emetogenik {r.emetogenic}{r.used ? ` · dipakai ${r.used} protokol` : ''}</small></div>
        <span className={`wl-st ${R_ST[r.status][1]}`}>{R_ST[r.status][0]}</span></header>
      <ul className="ok-reg-it">{r.items.map(i => <li key={i.id} className={`ph-${i.phase}`}><span>{ph[i.phase]}</span><b>{i.name}</b><small>{i.basis === 'm2' ? `${n2(i.dose)} ${i.unit}/m²` : i.basis === 'kg' ? `${n2(i.dose)} ${i.unit}/kg` : i.basis === 'auc' ? `AUC ${n2(i.dose)}` : `${n2(i.dose)} ${i.unit}`} · {i.route} · H{i.days}{i.duration ? ` · ${i.duration}` : ''}</small></li>)}</ul>
      {r.status === 'approved' && <small className="muted"><BadgeCheck size={13} /> {r.approval_ref} · {r.approved_by_name} · {dmy(r.approved_at)}</small>}
      {r.source && <small className="muted">Sumber: {r.source}</small>}
      {canWrite && <div className="ok-sum-a">
        {r.status !== 'retired' && <button className="btn sm" onClick={() => setEd({ ...r, cycle_days: String(r.cycle_days), default_cycles: String(r.default_cycles), items: r.items.map(i => ({ ...blankItem(), ...i, drug_id: i.drug_id || '', dose: String(Number(i.dose)), max_dose: i.max_dose ? String(Number(i.max_dose)) : '', cum_limit: i.cum_limit ? String(Number(i.cum_limit)) : '' })) })}>Ubah</button>}
        {r.status === 'draft' && <button className="btn sm primary" onClick={() => setAp(r)}><BadgeCheck size={14} /> Setujui</button>}
        {r.status !== 'retired' ? <button className="btn sm" disabled={busy} onClick={() => act('regimen.retire', { id: r.id }, 'Regimen dinonaktifkan.')}>Nonaktifkan</button>
          : <button className="btn sm" disabled={busy} onClick={() => act('regimen.restore', { id: r.id }, 'Regimen dipulihkan (draf).')}>Pulihkan</button>}
      </div>}
    </section>)}</div>
    {ap && <ApproveModal r={ap} busy={busy} onClose={() => setAp(null)} onOk={ref => act('regimen.approve', { id: ap.id, approval_ref: ref }, 'Regimen disetujui.').then(ok => ok && setAp(null))} />}
    {ed && <RegimenForm r={ed} d={d} busy={busy} onClose={() => setEd(null)} onOk={body => act('regimen.save', body, 'Regimen tersimpan (draf).').then(ok => ok && setEd(null))} />}
  </>;
}
function ApproveModal({ r, busy, onClose, onOk }) {
  const [ref, setRef] = useState('');
  return <Modal title={`Setujui regimen ${r.name}`} onClose={onClose} footer={<button className="btn primary" disabled={busy || ref.trim().length < 3} onClick={() => onOk(ref)}><BadgeCheck size={15} /> Setujui</button>}>
    <p className="muted">Pastikan dosis, hari pemberian, premedikasi antiemetik dan batas dosis sudah ditelaah sesuai PPK/panduan onkologi RS.</p>
    <label className="fx-lbl">Rujukan persetujuan *<input value={ref} onChange={e => setRef(e.target.value)} placeholder="mis. BA KFT No. …/2026" /></label>
  </Modal>;
}
function RegimenForm({ r, d, busy, onClose, onOk }) {
  const [f, setF] = useState(r);
  const s = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setI = (k, key, v) => setF(x => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, [key]: v } : it)) }));
  const pickDrug = (k, name) => { const dr = d.drugs.find(x => x.name.toLowerCase() === name.toLowerCase()); setF(x => ({ ...x, items: x.items.map((it, j) => (j === k ? { ...it, name, drug_id: dr?.id || '' } : it)) })); };
  return <Modal wide title={r.id ? `Ubah regimen ${r.code}` : 'Regimen baru'} onClose={onClose} footer={<button className="btn primary" disabled={busy} onClick={() => onOk({ ...f, items: f.items.map(i => ({ ...i, drug_id: i.drug_id || null })) })}><Save size={15} /> Simpan (draf)</button>}>
    <div className="ok-form">
      {r.status === 'approved' && <p className="nc-callout warn"><AlertTriangle size={15} /> Perubahan mengembalikan regimen ke draf dan wajib disetujui ulang.</p>}
      <div className="ok-f4">
        <label className="fx-lbl">Kode *<input value={f.code} onChange={e => s('code', e.target.value.toUpperCase())} /></label>
        <label className="fx-lbl ok-span3">Nama *<input value={f.name} onChange={e => s('name', e.target.value)} /></label>
        <label className="fx-lbl ok-span2">Indikasi<input value={f.indication || ''} onChange={e => s('indication', e.target.value)} /></label>
        <label className="fx-lbl">Panjang siklus (hari)<input inputMode="numeric" value={f.cycle_days} onChange={e => s('cycle_days', e.target.value)} /></label>
        <label className="fx-lbl">Jumlah siklus<input inputMode="numeric" value={f.default_cycles} onChange={e => s('default_cycles', e.target.value)} /></label>
        <label className="fx-lbl">Risiko emetogenik<select value={f.emetogenic} onChange={e => s('emetogenic', e.target.value)}>{['tinggi', 'sedang', 'rendah', 'minimal'].map(x => <option key={x}>{x}</option>)}</select></label>
      </div>
      <div className="ok-items">{f.items.map((it, k) => <div key={k} className={`ok-it ph-${it.phase}`}>
        <div className="ok-it-h"><b>{k + 1}</b><select value={it.phase} onChange={e => setI(k, 'phase', e.target.value)} aria-label="Jenis">{Object.entries(d.labels.phase).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select>
          <input className="ok-it-n" list="ok-rdrugs" value={it.name} onChange={e => pickDrug(k, e.target.value)} placeholder="Nama obat" aria-label="Nama obat" />
          {it.drug_id ? <span className="fx-chip info">formularium</span> : it.name && <span className="fx-chip">di luar formularium</span>}
          <button type="button" className="btn sm ghost" aria-label="Hapus baris" onClick={() => setF(x => ({ ...x, items: x.items.filter((_, j) => j !== k) }))}><Trash2 size={14} /></button></div>
        <div className="ok-it-g">
          <label>Dasar<select value={it.basis} onChange={e => setI(k, 'basis', e.target.value)}>{Object.entries(d.labels.basis).map(([a, b]) => <option key={a} value={a}>{b}</option>)}</select></label>
          <label>Dosis<input inputMode="decimal" value={it.dose} onChange={e => setI(k, 'dose', e.target.value)} /></label>
          <label>Satuan<input value={it.unit} onChange={e => setI(k, 'unit', e.target.value)} /></label>
          <label>Rute<input value={it.route} onChange={e => setI(k, 'route', e.target.value)} /></label>
          <label>Hari ke<input value={it.days} onChange={e => setI(k, 'days', e.target.value)} placeholder="1 · 1,8 · 1-5" /></label>
          <label>Durasi<input value={it.duration || ''} onChange={e => setI(k, 'duration', e.target.value)} /></label>
          <label>Waktu<input value={it.timing || ''} onChange={e => setI(k, 'timing', e.target.value)} /></label>
          <label className="w2">Pelarut<input value={it.diluent || ''} onChange={e => setI(k, 'diluent', e.target.value)} /></label>
          <label>Dosis maks<input inputMode="decimal" value={it.max_dose} onChange={e => setI(k, 'max_dose', e.target.value)} /></label>
          <label>Kumulatif ≤ mg/m²<input inputMode="decimal" value={it.cum_limit} onChange={e => setI(k, 'cum_limit', e.target.value)} /></label>
          <label className="ok-ckl"><input type="checkbox" checked={!!it.compound} onChange={e => setI(k, 'compound', e.target.checked)} /> Racik aseptik</label>
        </div></div>)}
        <datalist id="ok-rdrugs">{d.drugs.map(x => <option key={x.id} value={x.name} />)}</datalist>
        <div className="ok-it-add"><button type="button" className="btn sm" onClick={() => setF(x => ({ ...x, items: [...x.items, blankItem()] }))}><Plus size={14} /> Tambah obat</button></div>
      </div>
      <label className="fx-lbl">Catatan / rujukan literatur<textarea rows={2} value={f.note || ''} onChange={e => s('note', e.target.value)} /></label>
    </div>
  </Modal>;
}

/* ---------- Aturan keselamatan (dapat dikonfigurasi) ---------- */
function Rules({ canWrite }) {
  const toast = useToast();
  const [c, setC] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api('/api/onko/pharmacy?view=regimen').then(x => setC(x.settings)).catch(e => toast('Gagal memuat', e.message, 'danger')); }, [toast]);
  if (!c) return <div className="ok-skl tall" />;
  const s = (k, v) => setC(x => ({ ...x, [k]: v }));
  const sl = (k, v) => setC(x => ({ ...x, lab: { ...x.lab, [k]: v } }));
  const save = async () => { setBusy(true); try { const r = await api('/api/onko/pharmacy', 'POST', { action: 'settings.save', config: c }); setC(r.settings); toast('Berhasil', 'Aturan kemoterapi tersimpan.'); } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); } };
  const N = ({ k, l, lab, hint }) => <label className="fx-lbl">{l}<input inputMode="decimal" disabled={!canWrite} value={lab ? c.lab[k] : c[k] ?? ''} onChange={e => (lab ? sl : s)(k, e.target.value)} />{hint && <small className="muted">{hint}</small>}</label>;
  return <section className="ok-card"><header><h4><Settings2 size={16} /> Aturan keselamatan kemoterapi</h4><small className="muted">Dipakai saat DPJP meng-order sesi; sesuaikan dengan PPK/kebijakan Tim Onkologi RS.</small></header>
    <div className="ok-form">
      <fieldset><legend>Perhitungan dosis</legend><div className="ok-f4">
        <label className="fx-lbl">Rumus BSA<select disabled={!canWrite} value={c.bsa_formula} onChange={e => s('bsa_formula', e.target.value)}><option value="mosteller">Mosteller</option><option value="dubois">DuBois</option></select></label>
        {N({ k: 'bsa_cap', l: 'Batas BSA (m²)', hint: 'kosongkan = tanpa batas' })}{N({ k: 'crcl_cap', l: 'Batas CrCl (mL/mnt)', hint: 'untuk Calvert (AUC)' })}{N({ k: 'dose_tolerance_pct', l: 'Toleransi dosis (%)', hint: 'selisih > toleransi wajib alasan' })}
        {N({ k: 'weight_change_pct', l: 'Perubahan BB (%)', hint: 'peringatan hitung ulang BSA' })}{N({ k: 'lab_max_age_h', l: 'Usia lab maks (jam)' })}{N({ k: 'order_ahead_days', l: 'Order paling cepat (hari sebelum jadwal)' })}
      </div></fieldset>
      <fieldset><legend>Ambang laboratorium (blokir bila tidak terpenuhi)</legend><div className="ok-f4">
        {N({ k: 'anc_min', l: 'ANC ≥ (10³/µL)', lab: true })}{N({ k: 'wbc_min', l: 'Leukosit ≥ (10³/µL)', lab: true })}{N({ k: 'plt_min', l: 'Trombosit ≥ (10³/µL)', lab: true })}
        {N({ k: 'hb_min', l: 'Hb ≥ (g/dL)', lab: true })}{N({ k: 'crea_max', l: 'Kreatinin ≤ (mg/dL)', lab: true })}{N({ k: 'sgpt_max', l: 'SGPT ≤ (U/L)', lab: true })}
      </div></fieldset>
      <fieldset><legend>Kebijakan</legend>
        <label className={`fx-ck ${c.require_consent ? 'on' : ''}`}><input type="checkbox" disabled={!canWrite} checked={!!c.require_consent} onChange={e => s('require_consent', e.target.checked)} /><span><b>Wajib persetujuan tindakan kemoterapi</b><small>sebelum order sesi</small></span></label>
        <label className={`fx-ck ${c.distinct_compounder ? 'on' : ''}`}><input type="checkbox" disabled={!canWrite} checked={!!c.distinct_compounder} onChange={e => s('distinct_compounder', e.target.checked)} /><span><b>Verifikasi independen</b><small>apoteker verifikator ≠ peracik</small></span></label>
      </fieldset>
      {canWrite && <div className="ok-sum-a"><button className="btn primary" disabled={busy} onClick={save}><Save size={15} /> Simpan aturan</button></div>}
    </div></section>;
}
