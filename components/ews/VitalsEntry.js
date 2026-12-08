'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Activity, AlertTriangle, Brain, Check, CheckCircle2, ChevronDown, Clock, Gauge, HeartPulse, Info, Loader2, NotebookPen, Ruler, ShieldCheck, Siren, Thermometer, Wind } from 'lucide-react';
import { api } from '@/lib/client';
import { evaluate, STATUS } from '@/lib/ews';
import { ScoreDial, freqTxt, ago } from './common';

/* Input Tanda Vital (v0.66.3) — dipakai di tab TTV & EWS dan dialog cepat dari Snapshot Klinis.
   Tile per parameter dengan warna skor langsung, nilai terakhir & selisih, ACVPU/GCS berupa tombol, Enter pindah kolom,
   bilah skor lengket di ponsel. Logika skor tetap memakai evaluate() rule EWS aktif. Prefix CSS: vx- */
const CORE = ['sbp', 'dbp', 'hr', 'rr', 'temp', 'spo2', 'o2', 'avpu'];
const COL = { o2: 'o2_supplement', avpu: 'consciousness' };
const nowLocal = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
export const blankVitals = () => ({ sbp: '', dbp: '', hr: '', rr: '', temp: '', spo2: '', o2_supplement: false, consciousness: '', pain: '', gcs_e: '', gcs_v: '', gcs_m: '', weight: '', height: '', note: '', measured_at: nowLocal(), late_reason: '', obs: {} });
const TILES = [['hr', HeartPulse], ['rr', Wind], ['spo2', Activity], ['temp', Thermometer]];
const AVPU_HINT = { A: 'Sadar penuh', C: 'Bingung baru', V: 'Respons suara', P: 'Respons nyeri', U: 'Tidak respons' };
const GCS = [['gcs_e', 'Mata (E)', 4], ['gcs_v', 'Verbal (V)', 5], ['gcs_m', 'Motorik (M)', 6]];
const toneOf = s => (s == null ? '' : s >= 3 ? 'bad' : s > 0 ? 'warn' : 'ok');

export default function VitalsEntry({ id, last, cx: cxIn, onSaved, toast, inModal, onCancel }) {
  const [cxOwn, setCx] = useState(null);
  const cx = cxIn || cxOwn;
  const [f, setF] = useState(blankVitals);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [editTime, setEditTime] = useState(false);
  const [done, setDone] = useState(null);
  const [showDet, setShowDet] = useState(false);
  const formRef = useRef(null);
  useEffect(() => { if (!cxIn) api(`/api/cws/encounters/${id}/vitals`, 'GET', null, { background: true }).then(setCx).catch(() => setCx({ error: true })); }, [id, cxIn]);
  useEffect(() => { if (inModal) setTimeout(() => formRef.current?.querySelector('input[data-k]')?.focus(), 80); }, [inModal]);

  const rs = cx?.eligibility?.ruleset || null;
  const M = cx?.master || {};
  const el = cx?.eligibility;
  const used = useMemo(() => new Set((rs?.config?.params || []).map(p => p.code)), [rs]);
  const extras = useMemo(() => [...new Set([...(rs?.config?.params || []).map(p => p.code), ...(rs?.config?.extras || [])])].filter(c => !CORE.includes(c) && M[c]), [rs, M]);
  const colOf = code => COL[code] || M[code]?.col || null;
  const val = code => { const c = colOf(code); return c ? f[c] : f.obs[code]; };
  const setK = (k, v) => { setF(x => ({ ...x, [k]: v })); setDone(null); };
  const setObs = (k, v) => { setF(x => { const obs = { ...x.obs }; if (v === '' || v == null || v === false) delete obs[k]; else obs[k] = v; return { ...x, obs }; }); setDone(null); };
  const setV = (code, v) => { const c = colOf(code); if (c) setK(c, v); else setObs(code, v); };
  const input = useMemo(() => { const o = {}; for (const c of Object.keys(M)) { const v = val(c); if (v !== undefined) o[c] = c === 'o2' ? !!v : v; } return o; }, [f, M]); // eslint-disable-line react-hooks/exhaustive-deps
  const touched = ['sbp', 'hr', 'rr', 'temp', 'spo2', 'consciousness'].some(k => f[k] !== '') || Object.keys(f.obs).length > 0;
  const pv = useMemo(() => (rs && touched ? evaluate(rs, input, { master: M, spo2Scale: cx?.context?.spo2_scale || 1 }) : null), [rs, input, touched, M, cx]);
  const lv = pv?.level ? rs.config.levels.find(l => l.code === pv.level) : null;
  const sc = code => pv?.contributions.find(c => c.code === code)?.score;
  // rentang teknis dari master: nilai di luar rentang ditandai & menahan simpan
  const outOf = code => { const m = M[code]; const v = val(code); if (!m || m.kind !== 'num' || v === '' || v == null) return false; const n = Number(v); return Number.isNaN(n) || (m.lo != null && n < m.lo) || (m.hi != null && n > m.hi); };
  const bad = [...Object.keys(M).filter(outOf), ...(pv?.invalid || [])];
  const lateMin = cx?.policy?.late_entry_min || 60;
  const late = f.measured_at && Date.now() - new Date(f.measured_at).getTime() > lateMin * 60000;
  const future = f.measured_at && new Date(f.measured_at).getTime() - Date.now() > 5 * 60000;
  const gcsPart = ['gcs_e', 'gcs_v', 'gcs_m'].filter(k => f[k] !== '').length;
  const block = !touched ? 'Isi minimal satu tanda vital.' : gcsPart && gcsPart < 3 ? 'Lengkapi GCS: mata (E), verbal (V) dan motorik (M).' : bad.length ? `Periksa nilai: ${[...new Set(bad)].map(c => M[c]?.label || c).join(', ')}.` : late && !f.late_reason.trim() ? 'Isi alasan input terlambat.' : future ? 'Waktu pengukuran tidak boleh di masa depan.' : '';
  const filled = ['sbp', 'hr', 'rr', 'spo2', 'temp', 'consciousness'].filter(k => f[k] !== '').length;
  const bmi = f.weight && f.height ? (Number(f.weight) / (Number(f.height) / 100) ** 2) : null;
  const gcsT = f.gcs_e && f.gcs_v && f.gcs_m ? Number(f.gcs_e) + Number(f.gcs_v) + Number(f.gcs_m) : null;

  const save = useCallback(async e => {
    e?.preventDefault();
    if (block || busy) return;
    setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/vitals`, 'POST', { ...f, measured_at: f.measured_at ? new Date(f.measured_at).toISOString() : undefined });
      const s = r.ews;
      toast('TTV tersimpan', s?.score != null ? `${s.instrument} ${s.score} · ${s.level_info?.label || ''}` : s?.status ? `${s.instrument || 'EWS'}: ${STATUS[s.status]}` : '', s?.level_info?.alert ? 'warn' : 'ok');
      if (r.alert?.alert_id && !r.alert.deduplicated) toast('Alert EWS dikirim', `${r.alert.recipients || 0} PPA aktif menerima notifikasi.`, 'warn');
      setF(blankVitals()); setEditTime(false); setMore(false); setDone(s || {});
      onSaved?.(r);
    } catch (err) { toast('Gagal menyimpan', err.message, 'danger'); } finally { setBusy(false); }
  }, [block, busy, f, id, onSaved, toast]);

  // Enter = pindah ke kolom berikut; Ctrl/⌘+Enter = simpan
  const onKey = e => {
    if (e.key !== 'Enter' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'BUTTON') return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) return save();
    const ins = [...formRef.current.querySelectorAll('input[data-k]')].filter(x => x.offsetParent);
    const i = ins.indexOf(e.target); if (i >= 0 && ins[i + 1]) { ins[i + 1].focus(); ins[i + 1].select?.(); } else e.target.blur();
  };

  const Hint = ({ code }) => {
    const m = M[code]; const lv0 = last?.[m?.col || code];
    if (outOf(code)) return <small className="vx-msg bad">Rentang {m.lo}–{m.hi}</small>;
    if (lv0 == null || lv0 === '') return <small className="vx-msg">{used.has(code) ? 'dipakai skor' : ' '}</small>;
    const v = val(code); const dv = v !== '' && v != null ? Math.round((Number(v) - Number(lv0)) * 10) / 10 : null;
    return <small className="vx-msg">Terakhir {code === 'temp' ? Number(lv0).toFixed(1) : lv0}{dv ? <b className={dv > 0 ? 'up' : 'dn'}> {dv > 0 ? '▲' : '▼'}{Math.abs(dv)}</b> : null}</small>;
  };
  const Chip = ({ code }) => { const s = sc(code); return s > 0 ? <em className={`vx-sc ${toneOf(s)}`}>+{s}</em> : s === 0 ? <em className="vx-sc ok"><Check size={11} /></em> : used.has(code) ? <i className="vx-dot" title="Dipakai skor" /> : null; };
  const numBox = (code, I, opt = {}) => { const m = M[code] || {}; const v = val(code) ?? '';
    return (
      <label key={code} className={`vx-t ${outOf(code) ? 'bad' : toneOf(sc(code))}${v !== '' ? ' has' : ''}${opt.small ? ' sm' : ''}`}>
        <span className="vx-t-h">{I && <I size={15} aria-hidden="true" />}<span>{opt.label || m.label || code}</span><Chip code={code} /></span>
        <span className="vx-t-v"><input data-k={code} type="number" inputMode="decimal" step={m.step || 1} value={v} placeholder="–" aria-label={m.label || code}
          onChange={e => setV(code, e.target.value)} />{m.unit && <small>{m.unit}</small>}</span>
        <Hint code={code} />
      </label>); };
  const catSeg = code => { const m = M[code]; if (!m) return null; const v = val(code) ?? '';
    return (
      <div key={code} className={`vx-cat ${toneOf(sc(code))}`} role="group" aria-label={m.label}>
        <span className="vx-t-h"><span>{m.label}</span><Chip code={code} /></span>
        <div className="vx-seg">{m.options.map(o => <button type="button" key={o.v} aria-pressed={v === o.v} className={v === o.v ? 'on' : ''} onClick={() => setV(code, v === o.v ? '' : o.v)} title={o.label}>{o.label}</button>)}</div>
      </div>); };
  const boolSw = code => { const m = M[code]; if (!m) return null; const v = !!val(code);
    return <label key={code} className={`vx-sw${v ? ' on' : ''} ${toneOf(sc(code))}`}><input type="checkbox" checked={v} onChange={e => setV(code, e.target.checked)} /><i className="vx-knob" aria-hidden="true" /><span>{m.label}</span><Chip code={code} /></label>; };
  const anyIn = code => (M[code]?.kind === 'cat' ? catSeg(code) : M[code]?.kind === 'bool' ? boolSw(code) : numBox(code, null, { small: true }));

  if (!cx) return <div className="vx-load"><Loader2 size={18} className="spin" /> Memuat konteks EWS…</div>;
  const avpu = M.avpu; const tSbp = outOf('sbp') || outOf('dbp') ? 'bad' : toneOf(sc('sbp'));
  const lastAgo = last?.measured_at ? ago(last.measured_at) : null;
  return (
    <form ref={formRef} className={`vx${inModal ? ' in-modal' : ''}`} onSubmit={save} onKeyDown={onKey} noValidate>
      <div className="vx-main">
        <div className="vx-bar">
          <div className="vx-when">
            <Clock size={15} aria-hidden="true" />
            {editTime ? <input type="datetime-local" value={f.measured_at} max={nowLocal()} onChange={e => setK('measured_at', e.target.value)} aria-label="Waktu pengukuran" />
              : <span>Diukur <b>sekarang</b></span>}
            <button type="button" className="vx-link" onClick={() => { if (editTime) setK('measured_at', nowLocal()); setEditTime(!editTime); }}>{editTime ? 'Pakai waktu sekarang' : 'Ubah waktu'}</button>
          </div>
          <span className="vx-prog" title="Parameter inti terisi"><i style={{ '--p': `${(filled / 6) * 100}%` }} />{filled}/6 inti</span>
        </div>
        {late && <label className="vx-late"><span><AlertTriangle size={14} aria-hidden="true" /> Input terlambat &gt; {lateMin} menit — alasan wajib</span>
          <input value={f.late_reason} onChange={e => setK('late_reason', e.target.value)} placeholder="mis. downtime sistem, kondisi gawat" maxLength={300} /></label>}
        {lastAgo && <p className="vx-last"><Info size={13} aria-hidden="true" /> Observasi terakhir {lastAgo}{last.ews_score != null ? ` · ${last.ews_instrument || 'EWS'} ${last.ews_score}` : ''} — nilai terakhir tampil di bawah tiap kolom.</p>}

        <div className="vx-tiles">
          <div className={`vx-t vx-bp ${tSbp}${f.sbp !== '' ? ' has' : ''}`}>
            <span className="vx-t-h"><Gauge size={15} aria-hidden="true" /><span>Tekanan darah</span><Chip code="sbp" /></span>
            <span className="vx-t-v"><input data-k="sbp" type="number" inputMode="numeric" value={f.sbp} placeholder="Sis" aria-label="TD sistolik" onChange={e => setK('sbp', e.target.value)} />
              <span className="vx-slash">/</span><input data-k="dbp" type="number" inputMode="numeric" value={f.dbp} placeholder="Dia" aria-label="TD diastolik" onChange={e => setK('dbp', e.target.value)} /><small>mmHg</small></span>
            {outOf('sbp') || outOf('dbp') ? <small className="vx-msg bad">Sistolik {M.sbp?.lo}–{M.sbp?.hi}, diastolik {M.dbp?.lo}–{M.dbp?.hi}</small>
              : last?.sbp != null ? <small className="vx-msg">Terakhir {last.sbp}/{last.dbp ?? '–'}</small> : <small className="vx-msg"> </small>}
          </div>
          {TILES.map(([k, I]) => numBox(k, I, { label: k === 'rr' ? 'Laju napas' : undefined }))}
          {boolSw('o2')}
        </div>

        {avpu && <div className={`vx-cat vx-avpu ${toneOf(sc('avpu'))}`} role="group" aria-label={avpu.label}>
          <span className="vx-t-h"><Brain size={15} aria-hidden="true" /><span>{avpu.label}</span><Chip code="avpu" /></span>
          <div className="vx-seg big">{avpu.options.map(o => <button type="button" key={o.v} aria-pressed={f.consciousness === o.v} className={f.consciousness === o.v ? 'on' : ''}
            onClick={() => setK('consciousness', f.consciousness === o.v ? '' : o.v)}><b>{o.v}</b><small>{AVPU_HINT[o.v] || o.label}</small></button>)}</div>
        </div>}

        {!!extras.length && <section className="vx-grp">
          <h4>Parameter {el?.instrument || 'tambahan'} <small>sesuai instrumen aktif</small></h4>
          <div className="vx-tiles sm">{extras.filter(c => M[c].kind === 'num').map(anyIn)}{extras.filter(c => M[c].kind === 'bool').map(anyIn)}</div>
          {extras.filter(c => M[c].kind === 'cat').map(anyIn)}
        </section>}

        <button type="button" className="vx-more" aria-expanded={more} onClick={() => setMore(!more)}><ChevronDown size={15} aria-hidden="true" /> GCS, nyeri, BB/TB & catatan
          {(gcsT || f.weight || f.note || (!extras.includes('pain') && f.pain !== '')) && <span className="vx-badge">terisi</span>}</button>
        {more && <section className="vx-grp vx-adv">
          <div className="vx-gcs"><span className="vx-t-h"><Brain size={15} aria-hidden="true" /><span>GCS</span>{gcsT && <em className={`vx-sc ${gcsT <= 8 ? 'bad' : gcsT <= 12 ? 'warn' : 'ok'}`}>{gcsT}</em>}</span>
            {GCS.map(([k, l, n]) => <div key={k} className="vx-gcs-r"><small>{l}</small><div className="vx-seg">{Array.from({ length: n }, (_, i) => String(i + 1)).map(x =>
              <button type="button" key={x} aria-pressed={String(f[k]) === x} className={String(f[k]) === x ? 'on' : ''} onClick={() => setK(k, String(f[k]) === x ? '' : x)}>{x}</button>)}</div></div>)}
            <small className="vx-msg">Disimpan sebagai penilaian neurologis; skor EWS memakai ACVPU.</small></div>
          {!extras.includes('pain') && M.pain && <div className="vx-cat"><span className="vx-t-h"><span>Skala nyeri</span>{f.pain !== '' && <em className={`vx-sc ${f.pain >= 7 ? 'bad' : f.pain >= 4 ? 'warn' : 'ok'}`}>{f.pain}</em>}</span>
            <div className="vx-seg pain">{Array.from({ length: 11 }, (_, i) => String(i)).map(x => <button type="button" key={x} aria-pressed={String(f.pain) === x} className={`p${x}${String(f.pain) === x ? ' on' : ''}`} onClick={() => setK('pain', String(f.pain) === x ? '' : x)}>{x}</button>)}</div></div>}
          <div className="vx-tiles sm">
            <label className={`vx-t sm${f.weight ? ' has' : ''}`}><span className="vx-t-h"><Ruler size={15} aria-hidden="true" /><span>Berat badan</span></span><span className="vx-t-v"><input data-k="weight" type="number" step="0.1" inputMode="decimal" value={f.weight} placeholder="–" onChange={e => setK('weight', e.target.value)} /><small>kg</small></span><small className="vx-msg">{last?.weight ? `Terakhir ${last.weight}` : ' '}</small></label>
            <label className={`vx-t sm${f.height ? ' has' : ''}`}><span className="vx-t-h"><Ruler size={15} aria-hidden="true" /><span>Tinggi badan</span></span><span className="vx-t-v"><input data-k="height" type="number" step="0.1" inputMode="decimal" value={f.height} placeholder="–" onChange={e => setK('height', e.target.value)} /><small>cm</small></span><small className="vx-msg">{bmi && Number.isFinite(bmi) ? <>IMT <b>{bmi.toFixed(1)}</b></> : ' '}</small></label>
          </div>
          <label className="vx-note"><span className="vx-t-h"><NotebookPen size={15} aria-hidden="true" /><span>Catatan</span></span><textarea rows={2} value={f.note} onChange={e => setK('note', e.target.value)} maxLength={500} placeholder="Opsional — kondisi saat pengukuran, posisi, alat" /></label>
        </section>}
      </div>

      {/* Panel skor langsung — di ponsel menjadi bilah lengket bersama tombol Simpan */}
      <aside className={`vx-side t-${lv?.tone || (pv?.singles?.length ? 'high' : 'none')}`} aria-live="polite">
        <div className="vx-side-h"><b>Pratinjau skor</b>{rs && <small>{rs.instrument} {rs.version_label}</small>}</div>
        {done && !touched ? <div className="vx-done"><CheckCircle2 size={28} aria-hidden="true" /><b>TTV tersimpan</b>
          <span>{done.score != null ? `${done.instrument} ${done.score} · ${done.level_info?.label || ''}` : 'Observasi tercatat'}</span></div>
          : !rs ? <div className="vx-none"><Info size={20} aria-hidden="true" /><b>{STATUS[el?.status] || 'Skor tidak dihitung'}</b><span>{el?.note || el?.reason || 'Observasi tetap tersimpan dan tampil di tren.'}</span></div>
            : !pv ? <div className="vx-none"><HeartPulse size={20} aria-hidden="true" /><b>Mulai isi tanda vital</b><span>Skor {rs.instrument} dihitung otomatis saat Anda mengetik.</span></div>
              : <div className="vx-live">
                <div className="vx-dial"><ScoreDial score={pv.score} partial={pv.partial} tone={lv?.tone} size={150} label={lv?.label || (pv.status === 'INCOMPLETE' ? 'Belum lengkap' : STATUS[pv.status])}
                  sub={pv.status === 'COMPLETE' && lv ? `Observasi ${freqTxt(lv.freq_min).toLowerCase()}` : ''} /></div>
                <div className="vx-live-t">
                  <span className="vx-mini"><b>{pv.score ?? pv.partial ?? '–'}</b><span>{lv?.label || (pv.status === 'INCOMPLETE' ? 'Belum lengkap' : STATUS[pv.status])}</span></span>
                  {pv.status === 'INCOMPLETE' && <p className="vx-w"><AlertTriangle size={13} aria-hidden="true" /><span>Belum diukur: {pv.missing.map(c => M[c]?.label || c).join(', ')} — <b>bukan berarti normal</b>.</span></p>}
                  {!!pv.singles.length && <p className="vx-w bad"><Siren size={13} aria-hidden="true" /><span>Parameter merah: {pv.singles.map(c => M[c]?.label || c).join(', ')}</span></p>}
                  {lv && <p className={`vx-resp t-${lv.tone}`}><ShieldCheck size={14} aria-hidden="true" /><span>{lv.response}</span></p>}
                  {lv?.alert && <p className="vx-w bad"><Siren size={13} aria-hidden="true" /><span>Saat disimpan, alert <b>{lv.alert.toLowerCase()}</b> dikirim ke PPA aktif.</span></p>}
                  <button type="button" className="vx-det-t" aria-expanded={showDet} onClick={() => setShowDet(!showDet)}>Rincian skor <ChevronDown size={13} aria-hidden="true" /></button>
                  <ul className={`vx-contrib${showDet ? ' open' : ''}`}>{pv.contributions.map(c => <li key={c.code} className={toneOf(c.score)}><span>{c.label}</span><b>{c.value === true ? 'Ya' : c.value === false ? 'Tidak' : c.value}</b><em>+{c.score}</em></li>)}</ul>
                </div>
              </div>}
        <div className="vx-act">
          {block && touched && <small className="vx-block">{block}</small>}
          {inModal && <button type="button" className="btn" onClick={onCancel} disabled={busy}>Batal</button>}
          <button className="btn primary vx-save" disabled={!!block || busy} aria-busy={busy} title="Ctrl+Enter">{busy ? <><Loader2 size={15} className="spin" aria-hidden="true" /> Menyimpan…</> : <><Check size={15} aria-hidden="true" /> Simpan TTV</>}</button>
        </div>
      </aside>
    </form>
  );
}
