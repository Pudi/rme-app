'use client';
import { Check, FlaskConical, Package, Pill, Scissors } from 'lucide-react';
import { KIT_CATS, KIT_GEAR, rxStage } from '@/lib/orms-const';
import { RACIK_FORMS, fmtDose, groupItems } from '@/lib/rx-racik';
import { fmt } from './common';

/* Paket operasi dari Resep dokter di ORMS (v0.104.0) — prefix CSS: ok-.
   Obat mengikuti status Farmasi; instrumen/alkes ditandai tim IBS per item (hak periop) pada case yang sudah dijadwalkan. */

const PILL = { ok: 'ok', info: 'info', warn: 'warn' };
export const kitChip = k => (k?.rx ? `Paket ${k.gear_total ? `${k.gear_done}/${k.gear_total}` : `${k.rx} resep`}` : '');

function Drugs({ items }) {
  const bl = groupItems(items || []);
  return <ul className="ok-drugs">{bl.map(b => b.type === 'single'
    ? <li key={b.item.id}><Pill size={12} aria-hidden="true" /><span>{b.item.name} — <b>{Number(b.item.qty)} {b.item.unit}</b></span><small>{b.item.signa}</small></li>
    : <li key={`r${b.no}`} className="rk"><FlaskConical size={12} aria-hidden="true" /><span>Racik {b.no} · {RACIK_FORMS[b.form]?.label.toLowerCase()} {Number(b.qty)} {RACIK_FORMS[b.form]?.unit}{b.note ? ` · ${b.note}` : ''}: {b.items.map(i => `${i.name} ${fmtDose(i.racik_dose)}`).join(' + ')}</span><small>{b.signa}</small></li>)}</ul>;
}

export function KitPanel({ kit, kase, req, can, canOrder, act, go }) {
  if (!kit) return null;
  const rid = kase?.request_id || req?.request_id || null;
  const tickable = !!(kase && can && ['CONFIRMED', 'PREPARATION'].includes(kase.status));
  const setTick = (key, v) => act({ action: 'kit', case_id: kase.case_id, ticks: { [key]: v } });
  const setAll = v => act({ action: 'kit', case_id: kase.case_id, all_gear: v }, v ? 'Instrumen & alkes ditandai siap' : 'Tanda kesiapan dibatalkan');
  const toRx = () => { try { if (rid) sessionStorage.setItem('rx.opFor', rid); } catch { /* abaikan */ } go?.('rx'); };
  if (!kit.rx) return <div className="ok-kit empty"><b><Package size={15} aria-hidden="true" /> Paket operasi</b>
    <p className="or-hint">Belum ada resep/paket dari dokter untuk permintaan ini (obat profilaksis, instrumen, alkes, persiapan).</p>
    {canOrder && go && rid && <button type="button" className="btn sm" onClick={toRx}><Scissors size={14} aria-hidden="true" /> Siapkan di Resep</button>}</div>;
  const gearLeft = kit.items.filter(x => KIT_GEAR.includes(x.cat) && !x.done).length;
  return <div className="ok-kit">
    <header><b><Package size={15} aria-hidden="true" /> Paket operasi</b>
      {kit.gear_total > 0 && <span className={`ok-sum${kit.gear_done === kit.gear_total ? ' ok' : ''}`}>Alat {kit.gear_done}/{kit.gear_total}</span>}
      <span className={`ok-sum${kit.drug_state === 'dispensed' ? ' ok' : ''}`}>Obat {kit.drug_done}/{kit.rx} diserahkan</span>
      {canOrder && go && rid && <button type="button" className="btn sm ghost" onClick={toRx}>Tambah di Resep</button>}</header>
    {!kase && kit.gear_total > 0 && <p className="or-hint">Kesiapan instrumen & alat ditandai tim IBS setelah permintaan dijadwalkan.</p>}
    {kit.list.map(rx => { const [lbl, tone] = rxStage(rx); const mine = kit.items.filter(x => x.rx === rx.number);
      return <section key={rx.id} className="ok-rx">
        <div className="ok-rx-h"><code>{rx.number}</code><span className={`dc-pill ${PILL[tone] || 'mute'}`}>{lbl}</span>{rx.cito && <span className="dc-pill bad">CITO</span>}<small>{rx.prescriber_name} · {fmt(rx.created_at)}</small></div>
        <Drugs items={rx.items} />
        {mine.length > 0 && Object.entries(KIT_CATS).map(([cat, label]) => { const rows = mine.filter(x => x.cat === cat); if (!rows.length) return null;
          return <div key={cat} className="ok-g"><small>{label}</small>
            <ul>{rows.map(x => <li key={x.key} className={x.done ? 'done' : ''} title={x.done && x.by_name ? `Ditandai siap oleh ${x.by_name}${x.at ? ` · ${fmt(x.at)}` : ''}` : undefined}>
              {tickable ? <label className="or-cb"><input type="checkbox" checked={x.done} onChange={e => setTick(x.key, e.target.checked)} /><span>{x.name}{x.qty != null ? ` · ${x.qty} ${x.unit}` : ''}</span></label>
                : <span className="ok-ro">{x.done ? <Check size={13} strokeWidth={3} aria-hidden="true" /> : <i aria-hidden="true" />}<span>{x.name}{x.qty != null ? ` · ${x.qty} ${x.unit}` : ''}</span></span>}
              {x.note && <small className="muted">{x.note}</small>}</li>)}</ul></div>; })}
      </section>; })}
    {tickable && kit.gear_total > 0 && <div className="or-acts">{gearLeft > 0 ? <button type="button" className="btn sm primary" onClick={() => setAll(true)}><Check size={14} aria-hidden="true" /> Tandai semua instrumen & alkes siap</button>
      : <button type="button" className="btn sm" onClick={() => setAll(false)}>Batalkan semua tanda</button>}</div>}
  </div>;
}
