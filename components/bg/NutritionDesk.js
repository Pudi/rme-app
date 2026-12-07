'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, Apple, CheckCheck, CheckCircle2, ExternalLink, Printer, RefreshCw, Salad, Search, Truck, Utensils } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime } from '@/lib/realtime-client';
import { DIET_FORMS, DIET_TYPE, DIET_STATUS, ROUTES, MEALS, MEAL, INTAKE, REGULATIONS, nextMeal } from '@/lib/bg-const';
import { Pill, Field, Empty, fmt, fmtD, ageSex, loc, useBusy } from './common';

/* Meja kerja Instalasi Gizi: verifikasi order diet, rekap dapur per waktu makan, distribusi & asupan, etiket, pasien berisiko malnutrisi.
   Asesmen/intervensi gizi (ADIME) tetap ditulis di SOAP/CPPT EHR — tidak ada formulir ganda. */
const dietLine = r => `${DIET_FORMS[r.form][0]}${r.diets.length ? ` · ${r.diets.map(x => DIET_TYPE[x]).join(', ')}` : ''}`;
export default function NutritionDesk() {
  const toast = useToast();
  const [tab, setTab] = useState('list');
  const [date, setDate] = useState('');
  const [meal, setMeal] = useState('');
  const [ward, setWard] = useState('');
  const [term, setTerm] = useState('');
  const [d, setD] = useState(null);
  const [verify, setVerify] = useState(null);
  const [print, setPrint] = useState(false);
  const [busy, run] = useBusy();
  useEffect(() => { const n = nextMeal(); setDate(n.date); setMeal(n.meal); }, []);
  const load = useCallback(() => { if (!date) return; api(`/api/bg/diet?date=${date}&meal=${meal}&ward=${encodeURIComponent(ward)}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setD).catch(e => setD({ rows: [], summary: {}, wards: [], risk: [], error: e.message })); }, [date, meal, ward, term]);
  useEffect(() => { const t = setTimeout(load, term ? 300 : 0); return () => clearTimeout(t); }, [load, term]);
  useRealtime(['orders'], () => { if (!document.hidden) load(); }, { wait: 900 });
  const groups = useMemo(() => { const g = new Map(); for (const r of d?.rows || []) { const k = r.ward || (r.encounter_class === 'EMER' ? 'IGD' : 'Tanpa bed'); if (!g.has(k)) g.set(k, []); g.get(k).push(r); } return [...g]; }, [d]);
  const s = d?.summary || {};
  const cw = d?.can_write;
  const mealAct = (r, body) => run(async () => { try { await api(`/api/bg/diet/${r.id}`, 'POST', { action: 'meal', meal, date, from: 'gizi', ...body }); load(); } catch (e) { toast('Gagal', e.message, 'warn'); } });
  const deliverAll = () => run(async () => { try { const x = await api('/api/bg/diet', 'POST', { action: 'deliver_all', date, meal, ward }); toast('Distribusi tercatat', `${x.n} pasien — ${MEAL[meal]?.label}`, 'ok'); load(); } catch (e) { toast('Gagal', e.message, 'warn'); } });
  const unverifiedRisk = (d?.risk || []).filter(x => !x.assessed).length;
  return (
    <div className="wl bg-desk">
      <div className="rg-head"><div><h2><Utensils size={22} /> Instalasi Gizi</h2><p className="muted">Order diet dari DPJP masuk real-time. Verifikasi, rekap dapur & distribusi per waktu makan; asupan dicatat perawat di EHR. Asesmen gizi ditulis di SOAP EHR pasien.</p></div>
        <div className="row"><button className="btn" onClick={() => setPrint(true)} disabled={!d?.rows?.length}><Printer size={15} /> Etiket</button><button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui</button></div></div>
      {d?.error && <p className="bg-note warn">{d.error}</p>}
      <div className="um-kpi bg-kpi">
        <div className="um-k"><span>Pasien diet aktif</span><b>{s.total ?? '—'}</b></div>
        <div className={`um-k${s.ordered ? ' warn' : ''}`}><span>Perlu verifikasi</span><b>{s.ordered ?? 0}</b></div>
        <div className="um-k"><span>Puasa</span><b>{s.puasa ?? 0}</b></div>
        {meal && <div className="um-k ok"><span>Diantar · {MEAL[meal]?.label}</span><b>{s.delivered ?? 0}/{(s.total ?? 0) - (s.puasa ?? 0)}</b></div>}
        <div className={`um-k${unverifiedRisk ? ' bad' : ''}`}><span>Berisiko belum diasesmen</span><b>{unverifiedRisk}</b></div>
      </div>
      <div className="row wl-filters bg-filters">
        <div className="seg">{[['list', 'Daftar pasien'], ['recap', 'Rekap dapur'], ['risk', `Risiko malnutrisi${d?.risk?.length ? ` (${d.risk.length})` : ''}`]].map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
        <input type="date" className="bg-date" value={date} onChange={e => setDate(e.target.value)} aria-label="Tanggal layanan" />
        <select value={ward} onChange={e => setWard(e.target.value)} aria-label="Ruangan"><option value="">Semua ruangan</option>{(d?.wards || []).map(w => <option key={w}>{w}</option>)}</select>
      </div>
      {tab !== 'risk' && <div className="row wl-filters">
        <div className="seg bg-meal-seg">{[['', 'Sehari'], ...MEALS.map(m => [m[0], m[1]])].map(([k, l]) => <button key={k} className={meal === k ? 'on' : ''} onClick={() => setMeal(k)}>{l}</button>)}</div>
        {tab === 'list' && <div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, No. RM, No. order…" /></div>}
        {cw && meal && tab === 'list' && <button className="btn primary" disabled={busy || !d?.rows?.length} onClick={deliverAll}><Truck size={15} /> Tandai semua diantar</button>}
      </div>}
      {!d ? <div className="bg-skel"><span /><span /><span /></div>
        : tab === 'recap' ? <Recap d={d} meal={meal} />
        : tab === 'risk' ? (!d.risk.length ? <Empty icon={Apple} title="Tidak ada pasien berisiko">Pasien dengan skor MST ≥ 2 (Pengkajian › Skrining Gizi) muncul di sini.</Empty>
          : <ul className="bg-wl">{d.risk.map(x => <li key={x.encounter_id}><div className={`bg-wl-c static${x.assessed ? '' : ' p-cito'}`}>
            <div className="bg-wl-h"><span className="bg-wl-pt"><b>{x.full_name}</b><small>{x.mrn || '-'} · {ageSex(x)} · {loc(x)}</small></span>
              <span className={`bg-pill ${x.assessed ? 'ok' : 'warn'}`}>{x.assessed ? 'Sudah asesmen gizi' : 'Belum asesmen gizi'}</span></div>
            <div className="bg-wl-m"><b>MST skor {x.score}</b><small>Skrining {fmt(x.finalized_at)}</small>
              <Link className="btn sm" href={`/rme/ehr/${x.encounter_id}#soap`} target="_blank"><ExternalLink size={14} /> Tulis asesmen di SOAP</Link></div></div></li>)}</ul>)
        : !d.rows.length ? <Empty icon={Salad} title="Belum ada order diet">Order diet dari EHR untuk tanggal ini akan muncul otomatis.</Empty>
        : groups.map(([w, rows]) => <section key={w} className="bg-ward"><h4>{w} <small>{rows.length} pasien</small></h4>
          <ul className="bg-wl">{rows.map(r => { const m = meal ? r.meals?.[meal] : null; return <li key={r.id}><div className={`bg-wl-c static${r.form === 'puasa' ? ' npo' : ''}${r.status === 'ordered' ? ' s-requested' : ''}`}>
            <div className="bg-wl-h"><span className="bg-wl-pt"><b>{r.full_name}</b><small>{r.room ? `${r.room}/${r.bed} · ` : ''}{r.mrn || '-'} · {ageSex(r)}</small></span><Pill map={DIET_STATUS} v={r.status} /></div>
            <div className="bg-wl-m"><b>{dietLine(r)}</b>
              <small>{r.form === 'puasa' ? `Puasa: ${r.npo_reason}${r.npo_until ? ` s.d. ${fmt(r.npo_until)}` : ''}` : [r.energy_kcal && `${r.energy_kcal} kkal`, r.protein_g && `P ${r.protein_g} g`, r.fluid_ml && `cairan ≤ ${r.fluid_ml} ml`, r.route !== 'oral' && ROUTES[r.route]].filter(Boolean).join(' · ') || r.frequency}</small>
              {r.allergies?.length > 0 && <small className="bad"><AlertTriangle size={12} /> Alergi: {r.allergies.join(', ')}</small>}
              {(r.preferences || r.notes) && <small className="muted">{[r.preferences, r.notes].filter(Boolean).join(' · ')}</small>}
              {r.start_day === date && <small className="muted">Mulai {MEAL[r.start_meal]?.label.toLowerCase()} hari ini · {r.requester_name}</small>}</div>
            <div className="bg-req-a">
              {cw && r.status === 'ordered' && <button className="btn sm primary" onClick={() => setVerify(r)}><CheckCircle2 size={14} /> Verifikasi</button>}
              {meal && r.form !== 'puasa' && (m?.delivered_at ? <span className="bg-ok-t"><CheckCheck size={14} /> Diantar {fmt(m.delivered_at).split(', ').pop()}</span>
                : cw && <button className="btn sm" disabled={busy} onClick={() => mealAct(r, { status: 'delivered' })}><Truck size={14} /> Antar</button>)}
              {meal && r.form !== 'puasa' && cw && <select value={m?.intake ?? ''} disabled={busy} onChange={e => mealAct(r, { intake: e.target.value === '' ? null : Number(e.target.value) })} aria-label="Asupan"><option value="">Asupan…</option>{INTAKE.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>}
              {!meal && <span className="bg-meal-dots">{MEALS.map(([k, l]) => <i key={k} title={`${l}: ${r.meals?.[k]?.intake != null ? `${r.meals[k].intake}%` : r.meals?.[k]?.delivered_at ? 'diantar' : '—'}`} className={r.meals?.[k]?.intake != null ? `in-${r.meals[k].intake}` : r.meals?.[k]?.delivered_at ? 'dl' : ''} />)}</span>}
              <Link className="btn sm" href={`/rme/ehr/${r.encounter_id}#bg`} target="_blank" aria-label="Buka EHR"><ExternalLink size={14} /></Link>
            </div></div></li>; })}</ul></section>)}
      <p className="bg-reg"><Apple size={13} /> {REGULATIONS.diet.join(' · ')}</p>
      {verify && <Verify o={verify} toast={toast} onClose={() => setVerify(null)} onDone={() => { setVerify(null); load(); }} />}
      {print && <Labels rows={d.rows.filter(r => r.form !== 'puasa')} date={date} meal={meal} onClose={() => setPrint(false)} />}
    </div>
  );
}

function Recap({ d, meal }) {
  const s = d.summary; const n = Math.max(1, s.total || 0);
  const forms = Object.entries(s.forms || {}).sort((a, b) => b[1] - a[1]); const diets = Object.entries(s.diets || {}).sort((a, b) => b[1] - a[1]);
  return <div className="bg-recap">
    <section className="bg-card"><h5>Bentuk makanan <small>{fmtD(d.date)}{meal ? ` · ${MEAL[meal]?.label}` : ''}</small></h5>
      {forms.length ? forms.map(([k, v]) => <div key={k} className="bg-bar"><span>{DIET_FORMS[k][0]}</span><i style={{ '--w': `${(v / n) * 100}%` }} /><b>{v}</b></div>) : <p className="small muted">—</p>}</section>
    <section className="bg-card"><h5>Jenis diet</h5>
      {diets.length ? diets.map(([k, v]) => <div key={k} className="bg-bar"><span>{DIET_TYPE[k]}</span><i style={{ '--w': `${(v / n) * 100}%` }} /><b>{v}</b></div>) : <p className="small muted">Semua diet biasa.</p>}</section>
    <section className="bg-card"><h5>Alergi & pantangan</h5>
      {d.rows.filter(r => r.allergies?.length || r.preferences).length ? <ul className="bg-mini">{d.rows.filter(r => r.allergies?.length || r.preferences).map(r => <li key={r.id}><b>{r.full_name}</b> <small>{loc(r)}</small><span>{[r.allergies?.length ? `Alergi: ${r.allergies.join(', ')}` : null, r.preferences].filter(Boolean).join(' · ')}</span></li>)}</ul> : <p className="small muted">Tidak ada.</p>}</section>
  </div>;
}

function Verify({ o, toast, onClose, onDone }) {
  const [n, setN] = useState({ energy: o.energy_kcal || '', protein: o.protein_g || '', fat: '', carb: '', fluid: o.fluid_ml || '' });
  const [note, setNote] = useState(''); const [busy, run] = useBusy();
  const save = () => run(async () => { try { await api(`/api/bg/diet/${o.id}`, 'POST', { action: 'verify', from: 'gizi', nutrition_need: n, note }); toast('Order diet diverifikasi', o.number, 'ok'); onDone(); } catch (e) { toast('Gagal', e.message, 'warn'); } });
  return <Modal title={`Verifikasi ${o.number}`} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}><CheckCircle2 size={15} /> Verifikasi</button></>}>
    <div className="bg-form">
      <div className="bg-pt"><div><b>{o.full_name}</b><small>{loc(o)} · {ageSex(o)}</small></div></div>
      <p className="bg-note info small">{dietLine(o)}{o.allergies?.length ? ` · Alergi: ${o.allergies.join(', ')}` : ''}{o.notes ? ` · ${o.notes}` : ''}</p>
      {o.screening && <p className="small muted">Skrining MST: skor {o.screening.score}</p>}
      <h5 className="bg-sub">Kebutuhan gizi <small>opsional — energi & protein memperbarui order</small></h5>
      <div className="bg-grid3">{[['energy', 'Energi', 'kkal'], ['protein', 'Protein', 'g'], ['fat', 'Lemak', 'g'], ['carb', 'Karbohidrat', 'g'], ['fluid', 'Cairan', 'ml']].map(([k, l, u]) =>
        <Field key={k} label={`${l} (${u})`}><input inputMode="numeric" value={n[k]} onChange={e => setN({ ...n, [k]: e.target.value.replace(/\D/g, '') })} /></Field>)}</div>
      <Field label="Catatan untuk DPJP/ruangan"><input value={note} onChange={e => setNote(e.target.value)} placeholder="Mis. diet diubah menjadi DM 1700 kkal; edukasi keluarga" /></Field>
      <p className="small muted">Asesmen gizi lengkap (ADIME) ditulis di SOAP EHR pasien agar tercatat di CPPT terintegrasi.</p>
    </div></Modal>;
}

function Labels({ rows, date, meal, onClose }) {
  return <Modal wide title="Etiket makanan" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Tutup</button><button className="btn primary" onClick={() => window.print()}><Printer size={15} /> Cetak</button></>}>
    <div className="bg-print">{rows.map(r => <div key={r.id} className="bg-label">
      <b>{r.full_name}</b><small>{r.mrn || '-'} · {fmtD(r.birth_date)}</small><small>{loc(r)}</small>
      <strong>{dietLine(r)}</strong>{r.energy_kcal && <small>{r.energy_kcal} kkal{r.protein_g ? ` · P ${r.protein_g} g` : ''}</small>}
      {r.allergies?.length > 0 && <em>ALERGI: {r.allergies.join(', ')}</em>}
      <small>{fmtD(date)}{meal ? ` · ${MEAL[meal]?.label}` : ''}</small></div>)}</div>
  </Modal>;
}
