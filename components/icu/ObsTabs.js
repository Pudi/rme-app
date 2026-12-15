'use client';
import { useMemo, useState } from 'react';
import { Activity, AlertTriangle, Ban, ChevronLeft, ChevronRight, Droplet, Droplets, HeartPulse, Info, PillBottle, PlugZap, Plus, Scale } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '../ui';
import VitalsEntry from '../ews/VitalsEntry';
import { OBS_FIELDS, RAMSAY, ramsayAlert, PUPIL_REFLEX, BLOOD, FLUID_IN, FLUID_OUT, FLUID_LABEL, BAL_STATUS } from '@/lib/icu-const';
import { fmtDT, fmtH, fmtD, nowLocal, Pupil } from './common';
import { VoidModal } from './RespTab';

const post = (id, body) => api(`/api/icu/encounters/${id}`, 'POST', body);

/* ---------- Tab 2 — TTV: TTV inti lewat input TTV & EWS (tanpa input ganda) + parameter intensif ---------- */
export function TtvTab({ j, id, ctx, toast, reload }) {
  const [vit, setVit] = useState(false);
  const [obs, setObs] = useState(false);
  const [voidRow, setVoidRow] = useState(null);
  const W = j.can.write;
  const rows = useMemo(() => {
    const ev = [...j.vitals.map(v => ({ t: new Date(v.measured_at).getTime(), v })), ...j.obs.map(o => ({ t: new Date(o.measured_at).getTime(), o }))].sort((a, b) => b.t - a.t);
    const out = [];
    for (const x of ev) { const g = out.find(r => Math.abs(r.t - x.t) <= 10 * 60e3 && !(x.v && r.v) && !(x.o && r.o)); if (g) Object.assign(g, x.v ? { v: x.v } : { o: x.o }); else out.push({ ...x }); }
    return out;
  }, [j.vitals, j.obs]);
  const lastObs = j.obs[0];
  const ra = ramsayAlert(lastObs?.ramsay);
  return (
    <div className="ic-stack">
      <div className="ic-actions">
        {W && <button className="btn primary" onClick={() => setVit(true)}><HeartPulse size={16} /> Tambah TTV & EWS</button>}
        {W && <button className="btn" onClick={() => setObs(true)}><Activity size={16} /> Tambah observasi intensif</button>}
        <button className="btn" onClick={() => ctx.go?.('alat')}><PlugZap size={16} /> Ambil dari monitor/alat</button>
      </div>
      <p className="ic-note"><Info size={14} /> TD, nadi, suhu, RR, SpO₂ & kesadaran tersimpan di <b>TTV & EWS</b> (skor EWS & alert otomatis). Observasi intensif hanya menambah GDA, VTE, MV, P.Peak, skala sedasi Ramsay & pupil.</p>
      {ra && <p className={`ic-note ${ra.tone}`}><AlertTriangle size={14} /> {ra.text}</p>}
      <div className="card ic-flow">
        <div className="ic-flow-h"><b>Lembar observasi 72 jam terakhir</b><small className="muted">{rows.length} catatan</small></div>
        {rows.length === 0 ? <p className="muted ic-pad">Belum ada observasi.</p> :
          <div className="ic-scroll" tabIndex={0} role="region" aria-label="Tabel observasi intensif">
            <table className="ic-table">
              <thead><tr><th>Waktu</th><th>TD</th><th>Nadi</th><th>Suhu</th><th>RR</th><th>SpO₂</th><th>EWS</th><th>GDA</th><th>VTE</th><th>MV</th><th>P.Peak</th><th>Ramsay</th><th>Pupil Ka/Ki</th><th></th></tr></thead>
              <tbody>{rows.map((r, i) => { const v = r.v || {}, o = r.o || {}; return (
                <tr key={i}>
                  <td className="ic-t">{fmtDT(r.v?.measured_at || r.o?.measured_at)}{r.v?.source_type === 'DEVICE' && <small className="ic-src">alat</small>}</td>
                  <td>{v.sbp ? `${v.sbp}/${v.dbp ?? '–'}` : ''}</td><td>{v.hr ?? ''}</td><td>{v.temp ?? ''}</td><td>{v.rr ?? ''}</td><td>{v.spo2 != null ? `${v.spo2}${v.o2_supplement ? '*' : ''}` : ''}</td>
                  <td>{v.ews_score != null ? <span className={`ic-ews lv-${String(v.ews_level || '').toLowerCase()}`}>{v.ews_score}</span> : ''}</td>
                  <td>{o.gda ?? v.obs?.bg ?? ''}</td><td>{o.vte ?? ''}</td><td>{o.mv ?? ''}</td><td>{o.ppeak ?? ''}</td>
                  <td>{o.ramsay ? <span className={`ic-ram r${o.ramsay}`} title={RAMSAY.find(x => x[0] === o.ramsay)?.[1]}>{o.ramsay}</span> : ''}</td>
                  <td>{o.pupil_r != null || o.pupil_l != null ? `${o.pupil_r ?? '–'}${o.reflex_r || ''} / ${o.pupil_l ?? '–'}${o.reflex_l || ''}` : ''}</td>
                  <td>{W && r.o && <button className="ic-x" title="Salah input (observasi intensif)" aria-label="Tandai salah input" onClick={() => setVoidRow(r.o)}><Ban size={13} /></button>}</td>
                </tr>); })}</tbody>
            </table>
          </div>}
        <p className="muted small ic-pad">* SpO₂ dengan oksigen tambahan. Pupil: ukuran mm + refleks (+ reaktif, L lambat, − tidak).</p>
      </div>
      {vit && <Modal title="Tanda vital & EWS" onClose={() => setVit(false)} footer={false} wide>
        <VitalsEntry id={id} d={ctx.d} last={ctx.d?.vitals?.[0]} toast={toast} inModal reload={ctx.reload} onCancel={() => setVit(false)} onSaved={() => { setVit(false); reload(); ctx.reload?.(true); }} /></Modal>}
      {obs && <ObsModal id={id} toast={toast} onClose={() => setObs(false)} onDone={() => { setObs(false); reload(); }} />}
      {voidRow && <VoidModal title="Observasi intensif salah input" resource="obs" row={voidRow} id={id} toast={toast} onClose={() => setVoidRow(null)} onDone={() => { setVoidRow(null); reload(); }} />}
    </div>
  );
}

function ObsModal({ id, toast, onClose, onDone }) {
  const [f, setF] = useState({ measured_at: nowLocal(), gda: '', vte: '', mv: '', ppeak: '', ramsay: '', pupil_r: '', pupil_l: '', reflex_r: '', reflex_l: '', note: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const set = (k, v) => setF(x => ({ ...x, [k]: v }));
  const ra = ramsayAlert(f.ramsay);
  const save = async () => { setBusy(true); setErr(null); try { await post(id, { action: 'obs', ...f }); toast('Observasi intensif tersimpan', '', 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title="Observasi intensif" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>} wide>
      <div className="ic-form">
        <div className="ic-params">
          <label className="ic-param"><span>Waktu</span><input type="datetime-local" value={f.measured_at} onChange={e => set('measured_at', e.target.value)} /></label>
          {Object.entries(OBS_FIELDS).map(([k, [l, u, lo, hi, st]]) => <label key={k} className="ic-param"><span>{l} <small>{u}</small></span>
            <input type="number" inputMode="decimal" step={st} min={lo} max={hi} value={f[k]} onChange={e => set(k, e.target.value)} /></label>)}
        </div>
        <label>Skala sedasi (Ramsay)</label>
        <div className="ic-ramsay" role="radiogroup">{RAMSAY.map(([n, l]) => <button key={n} type="button" role="radio" aria-checked={String(f.ramsay) === String(n)} className={`r${n}${String(f.ramsay) === String(n) ? ' on' : ''}`} onClick={() => set('ramsay', String(f.ramsay) === String(n) ? '' : n)}><b>{n}</b><small>{l}</small></button>)}</div>
        {ra && <p className={`ic-note ${ra.tone}`}><AlertTriangle size={14} /> {ra.text}</p>}
        <label>Pupil</label>
        <div className="ic-grid2">
          <Pupil label="Kanan" value={f.pupil_r} onChange={v => set('pupil_r', v)} reflex={f.reflex_r} onReflex={v => set('reflex_r', v)} />
          <Pupil label="Kiri" value={f.pupil_l} onChange={v => set('pupil_l', v)} reflex={f.reflex_l} onReflex={v => set('reflex_l', v)} />
        </div>
        {f.pupil_l !== '' && f.pupil_r !== '' && Math.abs(Number(f.pupil_l) - Number(f.pupil_r)) >= 1 && <p className="ic-note bad"><AlertTriangle size={14} /> Anisokor ≥ 1 mm — laporkan ke dokter.</p>}
        <label>Catatan</label><input value={f.note} onChange={e => set('note', e.target.value)} />
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}

/* ---------- Tab 3 — Obat & transfusi darah ---------- */
export function MedTab({ j, id, ctx, toast, reload }) {
  const W = j.can.write;
  const [noteFor, setNoteFor] = useState(null);
  const [trf, setTrf] = useState(false);
  const [voidRow, setVoidRow] = useState(null);
  const items = j.meds.items;
  const notesOf = itemId => j.meds.notes.filter(n => n.rx_item_id === itemId);
  return (
    <div className="ic-stack">
      <section className="card">
        <div className="ic-sec-h"><h3><PillBottle size={16} aria-hidden="true" /> Obat dari resep aktif</h3>
          <button className="btn sm" onClick={() => ctx.go?.('med')}>Catat pemberian di Obat & Farmasi</button></div>
        <p className="muted small">Pemberian obat (MAR) tetap dicatat di <b>Obat & Farmasi</b>. Di sini tambahkan keterangan titrasi/rute per item; isi volume bila obat masuk sebagai cairan IV (otomatis ke balance cairan).</p>
        {items.length === 0 ? <p className="muted">Belum ada resep rawat inap.</p> : <ul className="ic-rx">{items.map(it => (
          <li key={it.id}>
            <div className="ic-rx-h"><div><b>{it.name}</b><small>{[it.signa, it.route, `${Number(it.qty)} ${it.unit}`].filter(Boolean).join(' · ')} · {it.number}{it.status !== 'ordered' ? ` · ${it.status}` : ''}</small></div>
              {W && <button className="btn sm" onClick={() => setNoteFor(it)}><Plus size={13} /> Keterangan</button>}</div>
            {notesOf(it.id).map(n => <div key={n.id} className="ic-rx-n"><span>{fmtDT(n.noted_at)}</span><span>{[n.dose_route, n.note, n.volume_ml != null ? `${Number(n.volume_ml)} mL` : null].filter(Boolean).join(' · ')}</span><small className="muted">{n.recorded_by_name}</small>
              {W && <button className="ic-x" aria-label="Tandai salah input" onClick={() => setVoidRow({ r: 'med_note', row: n })}><Ban size={13} /></button>}</div>)}
          </li>))}</ul>}
        {j.meds.administrations.length > 0 && <details className="ic-adm"><summary>Pemberian obat 48 jam terakhir ({j.meds.administrations.length}) — dari Obat & Farmasi</summary>
          <ul>{j.meds.administrations.map(a => <li key={a.id}><span>{fmtDT(a.actual_at)}</span><b>{a.name}</b><span>{Number(a.dose_qty)} {a.unit} {a.route}</span><em className={`ic-adm-s ${a.status}`}>{a.status === 'given' ? 'diberikan' : a.status}</em></li>)}</ul></details>}
      </section>
      <section className="card">
        <div className="ic-sec-h"><h3><Droplet size={16} aria-hidden="true" /> Transfusi darah</h3>{W && <button className="btn sm primary" onClick={() => setTrf(true)}><Plus size={13} /> Tambah transfusi</button>}</div>
        {j.transfusions.bdrs.length > 0 && <><small className="muted">Otomatis dari Bank Darah (BDRS)</small>
          <ul className="ic-trf">{j.transfusions.bdrs.map(u => <li key={u.id}><b>{u.component}</b><span>{u.bag_no}</span><span>{Number(u.volume_given_ml ?? u.volume_ml ?? 0)} cc</span><span>{fmtDT(u.ended_at || u.started_at)}</span><em>{u.status === 'transfusing' ? 'berjalan' : 'selesai'}</em></li>)}</ul></>}
        {j.transfusions.manual.length > 0 && <><small className="muted">Dicatat manual (di luar BDRS)</small>
          <ul className="ic-trf">{j.transfusions.manual.map(t => <li key={t.id}><b>{BLOOD[t.component] || t.component}</b><span>{t.bag_no || '—'}</span><span>{Number(t.volume_ml)} cc</span><span>{fmtDT(t.given_at)}</span>
            {W && <button className="ic-x" aria-label="Tandai salah input" onClick={() => setVoidRow({ r: 'transfusion', row: t })}><Ban size={13} /></button>}</li>)}</ul></>}
        {!j.transfusions.bdrs.length && !j.transfusions.manual.length && <p className="muted">Belum ada transfusi.</p>}
        <p className="muted small">Transfusi lewat BDRS tercatat otomatis — jangan dicatat ulang agar balance cairan tidak ganda.</p>
      </section>
      {noteFor && <MedNoteModal it={noteFor} id={id} toast={toast} onClose={() => setNoteFor(null)} onDone={() => { setNoteFor(null); reload(); }} />}
      {trf && <TrfModal id={id} toast={toast} onClose={() => setTrf(false)} onDone={() => { setTrf(false); reload(); }} />}
      {voidRow && <VoidModal title="Tandai salah input" resource={voidRow.r} row={voidRow.row} id={id} toast={toast} onClose={() => setVoidRow(null)} onDone={() => { setVoidRow(null); reload(); }} />}
    </div>
  );
}
function MedNoteModal({ it, id, toast, onClose, onDone }) {
  const [f, setF] = useState({ dose_route: [it.signa, it.route].filter(Boolean).join(' · '), note: '', volume_ml: '', noted_at: nowLocal() });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const save = async () => { setBusy(true); try { await post(id, { action: 'med_note', rx_item_id: it.id, ...f }); toast('Keterangan tersimpan', '', 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title={it.name} onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      <div className="ic-form">
        <label>Dosis / rute / interval</label><input value={f.dose_route} onChange={e => setF({ ...f, dose_route: e.target.value })} />
        <label>Keterangan</label><input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder="mis. titrasi 0,1 mcg/kg/mnt via syringe pump" />
        <div className="ic-grid2"><div><label>Volume masuk (mL)</label><input type="number" inputMode="decimal" min={0} value={f.volume_ml} onChange={e => setF({ ...f, volume_ml: e.target.value })} /></div>
          <div><label>Waktu</label><input type="datetime-local" value={f.noted_at} onChange={e => setF({ ...f, noted_at: e.target.value })} /></div></div>
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}
function TrfModal({ id, toast, onClose, onDone }) {
  const [f, setF] = useState({ component: '', volume_ml: '', given_at: nowLocal(), bag_no: '', note: '' });
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(null);
  const save = async () => { setBusy(true); try { await post(id, { action: 'transfusion', ...f }); toast('Transfusi tercatat', '', 'ok'); onDone(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  return (
    <Modal title="Transfusi darah (di luar BDRS)" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy || !f.component || !f.volume_ml} onClick={save}>Simpan</button></>}>
      <div className="ic-form">
        <label>Jenis darah</label><div className="ic-pills">{Object.entries(BLOOD).map(([k, l]) => <button key={k} type="button" className={`ic-pill${f.component === k ? ' on' : ''}`} onClick={() => setF({ ...f, component: k })}>{l}</button>)}</div>
        <div className="ic-grid2"><div><label>Volume (cc)</label><input type="number" inputMode="numeric" min={1} value={f.volume_ml} onChange={e => setF({ ...f, volume_ml: e.target.value })} /></div>
          <div><label>Waktu</label><input type="datetime-local" value={f.given_at} onChange={e => setF({ ...f, given_at: e.target.value })} /></div></div>
        <div className="ic-grid2"><div><label>No. kantong</label><input value={f.bag_no} onChange={e => setF({ ...f, bag_no: e.target.value })} /></div>
          <div><label>Keterangan</label><input value={f.note} onChange={e => setF({ ...f, note: e.target.value })} /></div></div>
        {err && <p className="field-err">{err}</p>}
      </div>
    </Modal>
  );
}

/* ---------- Tab 4 — Balance cairan per hari (grid input/output + perhitungan otomatis) ---------- */
export function FluidTab({ j, id, toast, reload, setDate }) {
  const W = j.can.write;
  const F = j.fluid, B = F.balance;
  const [f, setF] = useState({ category: 'urine', volume_ml: '', recorded_at: nowLocal(), note: '' });
  const [w, setW] = useState(F.weight ?? '');
  const [busy, setBusy] = useState(false);
  const [voidRow, setVoidRow] = useState(null);
  const sumBy = (dir, cat) => F.entries.filter(e => e.direction === dir && e.category === cat).reduce((a, e) => a + Number(e.volume_ml), 0);
  const add = async () => { setBusy(true); try { const x = await post(id, { action: 'fluid', ...f }); toast('Cairan tercatat', `${FLUID_LABEL[f.category]} ${f.volume_ml} mL`, 'ok'); setF(v => ({ ...v, volume_ml: '', note: '', recorded_at: nowLocal() })); if (x.date && x.date !== F.date) setDate(x.date); else reload(); } catch (e) { toast('Gagal', e.message, 'warn'); } finally { setBusy(false); } };
  const saveW = async () => { try { await post(id, { action: 'weight', date: F.date, weight_kg: w }); toast('Berat badan tersimpan', '', 'ok'); reload(); } catch (e) { toast('Gagal', e.message, 'warn'); } };
  const [stLabel, stTone] = BAL_STATUS[B.status];
  const ws = new Date(F.window.from), we = new Date(F.window.to);
  const Col = ({ dir, list }) => (
    <table className="ic-bal">
      <thead><tr><th>{dir === 'IN' ? 'Input (masukan)' : 'Output (keluaran)'}</th><th>mL</th></tr></thead>
      <tbody>
        {list.map(([k, l]) => { const man = sumBy(dir, k), auto = dir === 'IN' ? F.auto[k] || 0 : 0; return (
          <tr key={k} className={man + auto ? '' : 'z'}><td>{l}{auto ? <small className="ic-auto"> +{auto} otomatis</small> : null}</td><td>{man + auto || '—'}</td></tr>); })}
        <tr className="calc"><td>{dir === 'IN' ? 'AM (air metabolisme)' : 'IWL (insensible water loss)'} <small>{dir === 'IN' ? `${F.coef.am} × BB` : `${F.coef.iwl} × BB`}</small></td><td>{dir === 'IN' ? B.am ?? '—' : B.iwl ?? '—'}</td></tr>
        <tr className="tot"><td>Total {dir === 'IN' ? 'input' : 'output'}</td><td>{dir === 'IN' ? B.total_in : B.total_out}</td></tr>
      </tbody>
    </table>
  );
  return (
    <div className="ic-stack">
      <div className="card ic-daybar">
        <button className="icon-btn" aria-label="Hari sebelumnya" onClick={() => setDate(prevDay(F.date))}><ChevronLeft size={18} /></button>
        <div><b>{fmtD(F.date)}</b><small>{fmtH(ws)} – {fmtH(we)} {F.date === F.today ? `· berjalan ${F.hours} jam` : ''}</small></div>
        <button className="icon-btn" aria-label="Hari berikutnya" disabled={F.date >= F.today} onClick={() => setDate(nextDay(F.date))}><ChevronRight size={18} /></button>
        {F.date !== F.today && <button className="btn sm" onClick={() => setDate(F.today)}>Hari ini</button>}
        <div className="ic-bb"><Scale size={15} aria-hidden="true" /><input type="number" inputMode="decimal" min={0.3} step={0.1} value={w} onChange={e => setW(e.target.value)} aria-label="Berat badan (kg)" /><span>kg</span>
          {W && String(w) !== String(F.weight ?? '') && <button className="btn sm" onClick={saveW}>Simpan BB</button>}
          <small className="muted">{F.weight_source === 'ttv' ? 'dari TTV' : F.weight_source === 'manual' ? 'diisi' : 'belum ada'}</small></div>
      </div>
      <div className="ic-bal-wrap">
        <div className="card"><Col dir="IN" list={FLUID_IN} /></div>
        <div className="card"><Col dir="OUT" list={FLUID_OUT} /></div>
      </div>
      <div className={`card ic-balres ${stTone}`}>
        <div><small>Balance cairan dasar</small><b>{B.basic > 0 ? '+' : ''}{B.basic} mL</b><small>Input − Output</small></div>
        <div><small>Netto cairan {B.partial ? `(${F.hours} jam)` : '(24 jam)'}</small><b>{B.net == null ? '—' : `${B.net > 0 ? '+' : ''}${B.net} mL`}</b><small>(Input + AM) − (Output + IWL)</small></div>
        <div className="st"><Droplets size={20} aria-hidden="true" /><b>{stLabel}</b>{B.net == null && <small>Isi berat badan untuk AM & IWL</small>}</div>
      </div>
      {W && <div className="card ic-fadd">
        <h3><Plus size={15} aria-hidden="true" /> Tambah baris cairan</h3>
        <div className="ic-fadd-g">
          <select value={f.category} onChange={e => setF({ ...f, category: e.target.value })} aria-label="Jenis cairan">
            <optgroup label="Input">{FLUID_IN.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
            <optgroup label="Output">{FLUID_OUT.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</optgroup>
          </select>
          <input type="number" inputMode="numeric" min={0} placeholder="mL" value={f.volume_ml} onChange={e => setF({ ...f, volume_ml: e.target.value })} aria-label="Volume (mL)" onKeyDown={e => e.key === 'Enter' && f.volume_ml !== '' && add()} />
          <input type="datetime-local" value={f.recorded_at} onChange={e => setF({ ...f, recorded_at: e.target.value })} aria-label="Waktu" />
          <input value={f.note} placeholder="Keterangan (warna, jenis cairan…)" onChange={e => setF({ ...f, note: e.target.value })} aria-label="Keterangan" />
          <button className="btn primary" disabled={busy || f.volume_ml === ''} onClick={add}>Tambah</button>
        </div>
        {['obat_iv', 'transfusi'].includes(f.category) && <p className="ic-note"><Info size={14} /> {FLUID_LABEL[f.category]} dari tab Obat & Transfusi sudah dihitung otomatis — tambahkan di sini hanya yang belum tercatat di sana.</p>}
      </div>}
      {F.entries.length > 0 && <details className="card ic-fent" open={F.entries.length <= 8}><summary>Rincian entri ({F.entries.length})</summary>
        <ul>{F.entries.slice().reverse().map(e => <li key={e.id}><span>{fmtH(e.recorded_at)}</span><b className={e.direction === 'IN' ? 'in' : 'out'}>{e.direction === 'IN' ? '+' : '−'}{Number(e.volume_ml)}</b><span>{FLUID_LABEL[e.category]}{e.note ? ` · ${e.note}` : ''}</span><small className="muted">{e.recorded_by_name}</small>
          {W && <button className="ic-x" aria-label="Tandai salah input" onClick={() => setVoidRow(e)}><Ban size={13} /></button>}</li>)}</ul></details>}
      <p className="muted small">Rumus form RS: AM = {F.coef.am} × BB, IWL = {F.coef.iwl} × BB per 24 jam (hari berjalan dihitung proporsional). {j.stay && ['PICU', 'NICU'].includes(j.stay.unit_kind) ? 'Untuk anak/neonatus koefisien perlu disesuaikan Komite — saat ini memakai angka dewasa.' : ''}</p>
      {voidRow && <VoidModal title="Entri cairan salah input" resource="fluid" row={voidRow} id={id} toast={toast} onClose={() => setVoidRow(null)} onDone={() => { setVoidRow(null); reload(); }} />}
    </div>
  );
}
const shift = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const prevDay = d => shift(d, -1), nextDay = d => shift(d, 1);
