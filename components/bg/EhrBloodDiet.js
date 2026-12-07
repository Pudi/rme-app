'use client';
import { useCallback, useEffect, useState } from 'react';
import { Activity, AlertOctagon, CheckCircle2, ClipboardCheck, Droplet, FileSignature, Play, Plus, Salad, Square, Timer, Trash2, UserCheck, Utensils, XCircle } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { COMPONENT, BLOOD_PRIORITY, BLOOD_STATUS, UNIT_STATUS, REACTION_SIGNS, TOBS_PHASE, DIET_FORMS, DIET_TYPE, DIET_STATUS, ROUTES, MEALS, MEAL, INTAKE } from '@/lib/bg-const';
import { Pill, Steps, VitalsInput, vitalsText, Field, bloodType, fmt, fmtD, ago, useBusy, Empty } from './common';
import BloodOrder from './BloodOrder';
import DietOrder from './DietOrder';

/* Data darah & diet episode (dipakai panel EHR & browser Planning SOAP) */
export function useBg(id) {
  const [d, setD] = useState(null);
  const load = useCallback(() => api(`/api/bg/encounters/${id}`, 'GET', undefined, { background: true }).then(setD).catch(() => setD(x => x || { blood: [], diets: [], meals: [], me: {} })), [id]);
  useEffect(() => { load(); }, [load]);
  useRealtime(['orders'], () => { if (!document.hidden) load(); }, { ref: id, wait: 700 });
  return [d, load];
}
const STEP = ['Permintaan', 'Sampel', 'Uji silang', 'Siap', 'Di ruangan', 'Transfusi', 'Selesai'];
const stepOf = r => ({ requested: r.sample_taken_at ? 1 : 0, received: 2, processing: 2, ready: 3, issued: 4, transfusing: 5, completed: 7, rejected: 1, cancelled: 0 }[r.status] ?? 0);

/* ======================= Darah ======================= */
export function BloodPanel({ id, toast, can, go, onInsert, embedded }) {
  const [d, load] = useBg(id);
  const [order, setOrder] = useState(false);
  const [act, setAct] = useState(null); // {kind, r, u}
  const canOrder = can?.order;
  if (!d) return <div className="bg-skel"><span /><span /></div>;
  const list = d.blood || [];
  return (
    <div className={`bg-panel${embedded ? ' embedded' : ''}`}>
      <div className="bg-ph"><span className="bg-mt-ic blood"><Droplet size={17} /></span><div><b>Permintaan Darah</b><small>Order dokter → Bank Darah (uji silang) → serah terima → transfusi & monitoring di ruangan</small></div>
        {canOrder && d.me?.doctor && <button className="btn primary sm" onClick={() => setOrder(true)}><Plus size={15} /> Permintaan darah</button>}</div>
      {canOrder && !d.me?.doctor && <p className="bg-note info small">Permintaan darah dibuat oleh dokter. Perawat mencatat pengambilan sampel & monitoring transfusi di sini.</p>}
      {!list.length ? <Empty icon={Droplet} title="Belum ada permintaan darah">Permintaan dari dokter akan muncul di sini beserta status Bank Darah secara real-time.</Empty>
        : <ul className="bg-list">{list.map((r, i) => <li key={r.id} className={`bg-req p-${r.priority} s-${r.status}`} style={{ '--i': i }}>
          <div className="bg-req-h">
            <div><b>{r.components.map(c => `${COMPONENT[c.code]?.short} ${c.units}`).join(' + ')} kantong</b><small>{r.number} · {fmt(r.created_at)} · {r.requester_name}</small></div>
            <span className="bg-req-p"><Pill map={Object.fromEntries(Object.entries(BLOOD_PRIORITY).map(([k, v]) => [k, [v[0], v[2]]]))} v={r.priority} /><Pill map={BLOOD_STATUS} v={r.status} /></span>
          </div>
          {!['cancelled'].includes(r.status) && <Steps steps={STEP} at={stepOf(r)} bad={r.status === 'rejected'} />}
          <div className="bg-req-m">
            <span>Golongan <b>{bloodType(r.lab_abo || r.abo, r.lab_rh || r.rh)}</b>{r.lab_abo ? ' (lab)' : ''}</span>
            {r.pre_lab?.hb && <span>Hb <b>{r.pre_lab.hb.v}</b></span>}{r.pre_lab?.plt && <span>Trombosit <b>{r.pre_lab.plt.v}</b></span>}
            <span className={r.consent_ref?.ok ? 'ok' : 'warn'}><FileSignature size={13} /> {r.consent_ref?.ok ? 'Persetujuan valid' : 'Persetujuan belum valid'}</span>
          </div>
          <p className="bg-req-i">{r.indication}</p>
          {r.status === 'rejected' && <p className="bg-note bad small"><XCircle size={14} /> Sampel ditolak: {r.reject_reason}</p>}
          {r.lab_note && <p className="bg-note warn small">{r.lab_note}</p>}
          {r.status === 'requested' && <div className="bg-req-a">
            {r.sample_taken_at ? <span className="bg-ok-t"><CheckCircle2 size={14} /> Sampel diambil {fmt(r.sample_taken_at)} oleh {r.sample_taken_by_name}</span>
              : can?.cppt && <button className="btn sm primary" onClick={() => setAct({ kind: 'sample', r })}><ClipboardCheck size={14} /> Catat sampel diambil</button>}
            {(can?.order || can?.cppt) && <button className="btn sm dc-ghost-d" onClick={() => setAct({ kind: 'cancel', r })}><Trash2 size={14} /> Batalkan</button>}</div>}
          {r.units.length > 0 && <ul className="bg-units">{r.units.map(u => <li key={u.id} className={`u-${u.status}${u.reaction && u.reaction !== 'none' ? ' rx' : ''}`}>
            <div className="bg-unit-h"><span className="bg-bag" aria-hidden="true"><Droplet size={15} /></span>
              <div><b>{COMPONENT[u.component]?.short} · {u.bag_no}</b><small>{bloodType(u.abo, u.rh)} · {u.volume_ml || '-'} ml · ED {fmtD(u.expiry_date)}{u.crossmatch === 'not_done' ? ' · tanpa uji silang' : ''}</small></div>
              <Pill map={UNIT_STATUS} v={u.status} /></div>
            {u.obs.length > 0 && <ol className="bg-obs">{u.obs.map((o, k) => <li key={k} className={o.phase === 'reaction' ? 'rx' : ''}><b>{TOBS_PHASE[o.phase]}</b><span>{vitalsText(o)}{o.note ? ` · ${o.note}` : ''}</span><small>{fmt(o.at)} · {o.by}</small></li>)}</ol>}
            {u.reaction && u.reaction !== 'none' && <p className="bg-note bad small"><AlertOctagon size={14} /> Reaksi {u.reaction === 'severe' ? 'BERAT' : 'ringan'}: {u.reaction_signs.join(', ')} — {u.reaction_action}</p>}
            {can?.cppt && <div className="bg-req-a">
              {u.status === 'issued' && <button className="btn sm primary" onClick={() => setAct({ kind: 'start', r, u })}><Play size={14} /> Mulai transfusi</button>}
              {u.status === 'issued' && <small className="muted"><Timer size={13} /> Diserahkan {ago(u.issued_at)} ke {u.ward_receiver} — mulai ≤ 30 menit</small>}
              {u.status === 'transfusing' && <><button className="btn sm" onClick={() => setAct({ kind: 'obs', r, u, phase: u.obs.some(o => o.phase === '15m') ? 'mid' : '15m' })}><Activity size={14} /> {u.obs.some(o => o.phase === '15m') ? 'Monitoring' : 'Monitoring 15 menit'}</button>
                <button className="btn sm primary" onClick={() => setAct({ kind: 'end', r, u })}><Square size={14} /> Selesai</button></>}
              {['transfusing', 'transfused'].includes(u.status) && (!u.reaction || u.reaction === 'none') && <button className="btn sm danger" onClick={() => setAct({ kind: 'reaction', r, u })}><AlertOctagon size={14} /> Reaksi transfusi</button>}
            </div>}
          </li>)}</ul>}
        </li>)}</ul>}
      {order && <BloodOrder id={id} toast={toast} onClose={() => setOrder(false)} goConsent={go ? () => { setOrder(false); go('consent'); } : null}
        onDone={(r, line) => { setOrder(false); load(); onInsert?.(line); }} />}
      {act && <WardAction act={act} toast={toast} onClose={() => setAct(null)} onDone={() => { setAct(null); load(); }} go={go} />}
    </div>
  );
}

function WardAction({ act, toast, onClose, onDone, go }) {
  const { kind, r, u } = act;
  const [f, setF] = useState({ vitals: {}, identity_ok: false, bedside_ok: false, second_checker: '', checker: '', reason: '', note: '', volume_given_ml: u?.volume_ml || '', signs: [], severity: 'mild', reaction_action: '', consent_ack: false });
  const [busy, run] = useBusy(); const [needAck, setNeedAck] = useState(false);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const label = u ? `${COMPONENT[u.component]?.short} ${u.bag_no}` : r.number;
  const T = { sample: 'Catat pengambilan sampel', cancel: 'Batalkan permintaan', start: `Mulai transfusi — ${label}`, obs: `${TOBS_PHASE[act.phase]} — ${label}`, end: `Selesai transfusi — ${label}`, reaction: `Reaksi transfusi — ${label}` }[kind];
  const save = () => run(async () => {
    try {
      await api(`/api/bg/blood/${r.id}`, 'POST', { action: kind, unit_id: u?.id, phase: act.phase, ...f });
      toast(kind === 'reaction' ? 'Reaksi dilaporkan' : 'Tersimpan', kind === 'reaction' ? 'DPJP, dokter peminta & Bank Darah telah diberi notifikasi.' : ['start', 'obs', 'end', 'reaction'].includes(kind) ? 'TTV tersimpan ke grafik TTV & EWS pasien.' : '', kind === 'reaction' ? 'warn' : 'ok');
      onDone();
    } catch (e) { if (e.data?.code === 'BG-CONSENT') setNeedAck(true); toast('Belum tersimpan', e.message, 'warn'); }
  });
  const vit = ['start', 'obs', 'end', 'reaction'].includes(kind);
  const ok = kind === 'sample' ? f.identity_ok : kind === 'cancel' ? f.reason.trim() : kind === 'start' ? f.bedside_ok && f.second_checker.trim() : kind === 'reaction' ? f.signs.length && f.reaction_action.trim() : true;
  return (
    <Modal title={T} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button>
      <button className={`btn ${kind === 'reaction' || kind === 'cancel' ? 'danger' : 'primary'}`} disabled={!ok || busy} onClick={save}>{kind === 'reaction' ? 'Laporkan reaksi' : kind === 'cancel' ? 'Batalkan permintaan' : 'Simpan'}</button></>}>
      <div className="bg-form">
        {kind === 'sample' && <><p className="small muted">Sampel darah pasien untuk uji silang. Label tabung dengan minimal 2 identitas & tanda tangan pengambil.</p>
          <label className="bg-chk big"><input type="checkbox" checked={f.identity_ok} onChange={e => set('identity_ok', e.target.checked)} /> <span><b>Identitas terverifikasi</b><small>Nama & tanggal lahir/No. RM pada gelang = label tabung = formulir</small></span></label>
          <Field label="Petugas kedua (opsional)"><input value={f.checker} onChange={e => set('checker', e.target.value)} /></Field></>}
        {kind === 'cancel' && <Field label="Alasan pembatalan" req><input value={f.reason} onChange={e => set('reason', e.target.value)} /></Field>}
        {kind === 'start' && <>
          <label className="bg-chk big"><input type="checkbox" checked={f.bedside_ok} onChange={e => set('bedside_ok', e.target.checked)} /> <span><b>Cek ganda di samping pasien</b><small>Identitas pasien (gelang) • nomor & label kantong • golongan darah • tanggal kedaluwarsa • kondisi kantong</small></span></label>
          <Field label="Petugas kedua (cek ganda)" req><input value={f.second_checker} onChange={e => set('second_checker', e.target.value)} placeholder="Nama perawat/bidan/dokter" /></Field>
          {needAck && <div className="bg-note warn"><FileSignature size={15} /><span>Persetujuan transfusi belum valid di RME.</span>
            {go && <button className="btn sm" onClick={() => { onClose(); go('consent'); }}>Buka Persetujuan</button>}
            <label className="bg-chk"><input type="checkbox" checked={f.consent_ack} onChange={e => set('consent_ack', e.target.checked)} /> Persetujuan tertulis sudah ada (downtime) — saya bertanggung jawab</label></div>}</>}
        {kind === 'reaction' && <>
          <p className="bg-note bad small"><AlertOctagon size={15} /> Hentikan transfusi, pertahankan akses IV dengan NaCl 0,9%, periksa ulang identitas & label, lapor DPJP. Kantong & sampel dikirim ke Bank Darah.</p>
          <div className="bg-chips">{REACTION_SIGNS.map(s => <button key={s} type="button" className={`bg-chip${f.signs.includes(s) ? ' on bad' : ''}`} onClick={() => set('signs', f.signs.includes(s) ? f.signs.filter(x => x !== s) : [...f.signs, s])}>{s}</button>)}</div>
          <div className="seg bg-seg">{[['mild', 'Ringan'], ['severe', 'Berat (hentikan)']].map(([k, l]) => <button key={k} type="button" className={f.severity === k ? 'on' : ''} onClick={() => set('severity', k)}>{l}</button>)}</div>
          <Field label="Tindakan yang dilakukan" req><textarea rows={2} value={f.reaction_action} onChange={e => set('reaction_action', e.target.value)} placeholder="Mis. transfusi dihentikan, NaCl 0,9%, lapor DPJP, sampel dikirim ke Bank Darah" /></Field></>}
        {vit && <><h5 className="bg-sub">Tanda vital {kind === 'start' ? 'pra-transfusi' : ''} <small>tersimpan juga di TTV & EWS</small></h5><VitalsInput value={f.vitals} onChange={v => set('vitals', v)} /></>}
        {kind === 'end' && <Field label="Volume masuk (ml)"><input inputMode="numeric" value={f.volume_given_ml} onChange={e => set('volume_given_ml', e.target.value.replace(/\D/g, ''))} /></Field>}
        {['start', 'obs', 'end'].includes(kind) && <Field label="Catatan"><input value={f.note} onChange={e => set('note', e.target.value)} placeholder="Mis. tetesan 20 tpm, tidak ada keluhan" /></Field>}
      </div>
    </Modal>
  );
}

/* ======================= Diet ======================= */
export function DietPanel({ id, toast, can, onInsert, embedded }) {
  const [d, load] = useBg(id);
  const [order, setOrder] = useState(false);
  const [stop, setStop] = useState(null);
  const [busy, run] = useBusy();
  if (!d) return <div className="bg-skel"><span /><span /></div>;
  const active = d.diets.find(x => ['ordered', 'verified'].includes(x.status));
  const hist = d.diets.filter(x => x !== active);
  const canOrder = can?.order && (d.me?.doctor || d.me?.gizi);
  const meals = Object.fromEntries((d.meals || []).filter(m => String(m.service_date).slice(0, 10) === d.today && active && m.order_id === active.id).map(m => [m.meal, m]));
  const intake = (meal, v) => run(async () => { try { await api(`/api/bg/diet/${active.id}`, 'POST', { action: 'meal', meal, date: d.today, intake: v }); load(); } catch (e) { toast('Gagal', e.message, 'warn'); } });
  return (
    <div className={`bg-panel${embedded ? ' embedded' : ''}`}>
      <div className="bg-ph"><span className="bg-mt-ic diet"><Salad size={17} /></span><div><b>Order Diet</b><small>Order DPJP/ahli gizi → verifikasi Instalasi Gizi → distribusi & asupan per waktu makan</small></div>
        {canOrder && <button className="btn primary sm" onClick={() => setOrder(true)}><Plus size={15} /> {active ? 'Ubah diet' : 'Order diet'}</button>}</div>
      {!active ? <Empty icon={Utensils} title="Belum ada diet aktif">{canOrder ? 'Buat order diet — alergi makanan & skrining gizi terisi otomatis.' : 'Order diet dibuat oleh DPJP atau ahli gizi.'}</Empty>
        : <article className={`bg-diet ${active.form === 'puasa' ? 'npo' : ''}`}>
          <div className="bg-diet-h"><div><small>{active.number} · mulai {MEAL[active.start_meal]?.label.toLowerCase()} {fmtD(active.start_day || active.start_date)}</small>
            <b>{DIET_FORMS[active.form][0]}{active.diets.length ? ` · ${active.diets.map(x => DIET_TYPE[x]).join(', ')}` : ''}</b></div><Pill map={DIET_STATUS} v={active.status} /></div>
          <div className="bg-req-m">
            {active.form === 'puasa' ? <span className="warn">Puasa: {active.npo_reason}{active.npo_until ? ` s.d. ${fmt(active.npo_until)}` : ''}</span> : <>
              {active.energy_kcal && <span>Energi <b>{active.energy_kcal}</b> kkal</span>}{active.protein_g && <span>Protein <b>{active.protein_g}</b> g</span>}
              {active.fluid_ml && <span>Cairan maks <b>{active.fluid_ml}</b> ml</span>}<span>{ROUTES[active.route]} · {active.frequency}</span></>}
            {active.allergies?.length > 0 && <span className="bad">Alergi: {active.allergies.join(', ')}</span>}
          </div>
          {active.verified_by_name ? <p className="bg-ok-t"><CheckCircle2 size={14} /> Diverifikasi {active.verified_by_name} {fmt(active.verified_at)}{active.verify_note ? ` — ${active.verify_note}` : ''}</p> : <p className="bg-note warn small">Menunggu verifikasi ahli gizi.</p>}
          {active.nutrition_need && <p className="small muted">Kebutuhan gizi (ahli gizi): {Object.entries(active.nutrition_need).map(([k, v]) => `${{ energy: 'Energi', protein: 'Protein', fat: 'Lemak', carb: 'KH', fluid: 'Cairan' }[k]} ${v}${k === 'energy' ? ' kkal' : k === 'fluid' ? ' ml' : ' g'}`).join(' · ')}</p>}
          {active.form !== 'puasa' && <div className="bg-meals"><small>Asupan hari ini ({fmtD(d.today)}) — ketuk untuk mencatat sisa makan</small>
            <div className="bg-meal-row">{MEALS.map(([k, l, t]) => { const m = meals[k]; return <div key={k} className={`bg-meal${m?.delivered_at ? ' dl' : ''}${m?.intake != null ? ` in-${m.intake}` : ''}`}>
              <b>{l}</b><small>{t}{m?.delivered_at ? ' · diantar' : ''}</small>
              {can?.cppt ? <select value={m?.intake ?? ''} disabled={busy} onChange={e => intake(k, e.target.value === '' ? null : Number(e.target.value))} aria-label={`Asupan ${l}`}><option value="">— asupan —</option>{INTAKE.map(([v, lb]) => <option key={v} value={v}>{lb}</option>)}</select>
                : <span>{m?.intake != null ? INTAKE.find(x => x[0] === m.intake)?.[1] : '—'}</span>}</div>; })}</div></div>}
          {canOrder && <div className="bg-req-a"><button className="btn sm dc-ghost-d" onClick={() => setStop(active)}><Square size={14} /> Hentikan diet</button>
            {onInsert && <button className="btn sm" onClick={() => onInsert(`Diet ${active.number}: ${DIET_FORMS[active.form][0]}${active.diets.length ? ` · ${active.diets.map(x => DIET_TYPE[x]).join(', ')}` : ''}${active.energy_kcal ? ` · ${active.energy_kcal} kkal` : ''}`)}><UserCheck size={14} /> Sisipkan ke P</button>}</div>}
        </article>}
      {hist.length > 0 && <details className="bg-hist-l"><summary>Riwayat diet ({hist.length})</summary><ul>{hist.map(h => <li key={h.id}><b>{DIET_FORMS[h.form][0]}{h.diets.length ? ` · ${h.diets.map(x => DIET_TYPE[x]).join(', ')}` : ''}</b>
        <small>{h.number} · {fmt(h.created_at)} · {h.requester_name}{h.stop_reason ? ` · dihentikan: ${h.stop_reason}` : ''}</small></li>)}</ul></details>}
      {order && <DietOrder id={id} toast={toast} onClose={() => setOrder(false)} onDone={(r, line) => { setOrder(false); load(); onInsert?.(line); }} />}
      {stop && <StopDiet o={stop} toast={toast} onClose={() => setStop(null)} onDone={() => { setStop(null); load(); }} />}
    </div>
  );
}
function StopDiet({ o, toast, onClose, onDone }) {
  const [reason, setReason] = useState(''); const [busy, run] = useBusy();
  const save = () => run(async () => { try { await api(`/api/bg/diet/${o.id}`, 'POST', { action: 'stop', reason }); toast('Diet dihentikan', o.number, 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'warn'); } });
  return <Modal title={`Hentikan diet ${o.number}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn danger" disabled={!reason.trim() || busy} onClick={save}>Hentikan</button></>}>
    <Field label="Alasan" req><input value={reason} onChange={e => setReason(e.target.value)} placeholder="Mis. pasien pulang, diganti nutrisi parenteral" /></Field></Modal>;
}

/* Ringkasan di bagian P SOAP: diet & darah aktif tanpa membuka modul lain */
export function BgSummary({ id, onOpen }) {
  const [d] = useBg(id);
  if (!d) return null;
  const diet = d.diets.find(x => ['ordered', 'verified'].includes(x.status));
  const blood = d.blood.filter(r => !['completed', 'cancelled', 'rejected'].includes(r.status));
  if (!diet && !blood.length) return null;
  return (
    <div className="bg-sum">
      {diet && <button type="button" className="bg-sum-i diet" onClick={() => onOpen('diet')}><Salad size={14} /><span>Diet: <b>{DIET_FORMS[diet.form][0]}{diet.diets.length ? ` · ${diet.diets.map(x => DIET_TYPE[x]).join(', ')}` : ''}</b></span>{diet.status === 'ordered' && <em>verifikasi</em>}</button>}
      {blood.map(r => <button key={r.id} type="button" className="bg-sum-i blood" onClick={() => onOpen('darah')}><Droplet size={14} /><span>{r.components.map(c => `${COMPONENT[c.code]?.short} ${c.units}`).join(' + ')}: <b>{BLOOD_STATUS[r.status][0]}</b></span></button>)}
    </div>
  );
}
