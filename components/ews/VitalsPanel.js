'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HeartPulse, Siren, Settings2, AlertTriangle, CheckCircle2, Info, Trash2, ChevronDown, Clock, ShieldCheck, Smartphone, History, Baby, Activity } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '@/components/ui';
import { LineChart } from '@/components/cws/Charts';
import { evaluate, STATUS, toneClass } from '@/lib/ews';
import { EwsBadge, ScoreDial, EwsTrend, AlertModal, ConcernModal, PriorityPill, AlertStatus, zeroBand, freqTxt, fmtT, ago, toneOfVital } from './common';

const CORE = ['sbp', 'dbp', 'hr', 'rr', 'temp', 'spo2', 'o2', 'avpu'];
const COL = { o2: 'o2_supplement', avpu: 'consciousness' };
const nowLocal = () => { const x = new Date(); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
const blank = () => ({ sbp: '', dbp: '', hr: '', rr: '', temp: '', spo2: '', o2_supplement: false, consciousness: '', pain: '', gcs_e: '', gcs_v: '', gcs_m: '', weight: '', height: '', note: '', measured_at: nowLocal(), late_reason: '', obs: {} });
const ELIG = { OK: ['ok', CheckCircle2], VERIFY: ['warn', AlertTriangle], NOT_CONFIGURED: ['muted', Info], NOT_ELIGIBLE: ['muted', Info] };
const PHASE = { ANTENATAL: 'Antenatal', INTRAPARTUM: 'Intrapartum', POSTPARTUM: 'Postpartum' };

/* TTV & EWS di EHR (UVS-EWS FR-001..011): satu form TTV terpusat, instrumen dipilih otomatis, skor langsung & dapat dijelaskan */
export default function VitalsPanel({ d, id, reload, toast, can }) {
  const [cx, setCx] = useState(null);
  const [f, setF] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const [modal, setModal] = useState(null);
  const loadCx = useCallback(() => api(`/api/cws/encounters/${id}/vitals`, 'GET', null, { background: true }).then(setCx).catch(() => setCx({ error: true })), [id]);
  useEffect(() => { loadCx(); }, [loadCx]);
  const rs = cx?.eligibility?.ruleset || null;
  const M = cx?.master || {};
  const used = useMemo(() => new Set((rs?.config?.params || []).map(p => p.code)), [rs]);
  const extras = useMemo(() => [...new Set([...(rs?.config?.params || []).map(p => p.code), ...(rs?.config?.extras || [])])].filter(c => !CORE.includes(c) && M[c]), [rs, M]);
  const val = code => (COL[code] ? f[COL[code]] : M[code]?.col ? f[M[code].col] : f.obs[code]);
  const input = useMemo(() => { const o = {}; for (const c of Object.keys(M)) { const v = val(c); if (v !== undefined) o[c] = c === 'o2' ? !!v : v; } return o; }, [f, M]); // eslint-disable-line react-hooks/exhaustive-deps
  const touched = ['sbp', 'hr', 'rr', 'temp', 'spo2'].some(k => f[k] !== '') || Object.keys(f.obs).length > 0;
  const pv = useMemo(() => (rs && touched ? evaluate(rs, input, { master: M, spo2Scale: cx?.context?.spo2_scale || 1 }) : null), [rs, input, touched, M, cx]);
  const lv = pv?.level ? rs.config.levels.find(l => l.code === pv.level) : null;
  const sc = code => pv?.contributions.find(c => c.code === code);
  const setK = (k, v) => setF(x => ({ ...x, [k]: v }));
  const setObs = (k, v) => setF(x => { const obs = { ...x.obs }; if (v === '' || v == null || v === false) delete obs[k]; else obs[k] = v; return { ...x, obs }; });
  const lateMin = cx?.policy?.late_entry_min || 60;
  const late = f.measured_at && Date.now() - new Date(f.measured_at).getTime() > lateMin * 60000;

  async function save(e) {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api(`/api/cws/encounters/${id}/vitals`, 'POST', { ...f, measured_at: f.measured_at ? new Date(f.measured_at).toISOString() : undefined });
      const s = r.ews;
      toast('TTV tersimpan', s?.score != null ? `${s.instrument} ${s.score} · ${s.level_info?.label || ''}` : s?.status ? `${s.instrument || 'EWS'}: ${STATUS[s.status]}` : '', s?.level_info?.alert ? 'warn' : 'ok');
      if (r.alert?.alert_id && !r.alert.deduplicated) toast('Alert EWS dikirim', `${r.alert.recipients || 0} PPA aktif menerima notifikasi.`, 'warn');
      setF(blank()); reload(); loadCx();
    } catch (err) { toast('Gagal menyimpan', err.message, 'danger'); } finally { setBusy(false); }
  }
  async function voidV(v) {
    const reason = prompt('Alasan menandai salah input (entered-in-error):'); if (!reason) return;
    try { await api(`/api/cws/vitals/${v.id}`, 'DELETE', { reason }); reload(); } catch (err) { toast('Gagal', err.message, 'danger'); }
  }

  const el = cx?.eligibility; const [eTone, EI] = ELIG[el?.status] || ['muted', Info];
  const scoreChip = code => { const c = sc(code); if (!used.has(code) || !pv) return used.has(code) ? <i className="ew-use" title="Dipakai skor" /> : null; return c ? <em className={`ew-sc s${Math.min(3, c.score)}`}>+{c.score}</em> : pv.missing.includes(code) ? <em className="ew-sc miss">?</em> : pv.invalid.includes(code) ? <em className="ew-sc s3">!</em> : null; };
  const numIn = (k, code = k) => { const m = M[code] || {}; return (
    <label key={k} className={`ew-in${used.has(code) ? ' used' : ''}${pv?.invalid.includes(code) ? ' bad' : ''}`}><span>{m.label || k}{scoreChip(code)}</span>
      <span className="ew-u"><input inputMode="decimal" type="number" step={m.step || 1} min={m.lo ?? undefined} max={m.hi ?? undefined} value={COL[code] || m.col ? f[m.col || k] : f.obs[code] ?? ''}
        onChange={e => (m.col || COL[code] ? setK(m.col || k, e.target.value) : setObs(code, e.target.value))} />{m.unit && <small>{m.unit}</small>}</span></label>); };
  const catIn = code => { const m = M[code]; if (!m) return null; const v = m.col ? f[m.col] : f.obs[code] ?? '';
    return <label key={code} className={`ew-in${used.has(code) ? ' used' : ''}`}><span>{m.label}{scoreChip(code)}</span><select value={v} onChange={e => (m.col ? setK(m.col, e.target.value) : setObs(code, e.target.value))}><option value="">— belum dinilai —</option>{m.options.map(o => <option key={o.v} value={o.v}>{o.v.length <= 2 ? `${o.v} – ` : ''}{o.label}</option>)}</select></label>; };
  const boolIn = code => { const m = M[code]; if (!m) return null; const v = m.col ? f[m.col] : !!f.obs[code];
    return <label key={code} className={`ew-chk${used.has(code) ? ' used' : ''}${v ? ' on' : ''}`}><input type="checkbox" checked={!!v} onChange={e => (m.col ? setK(m.col, e.target.checked) : setObs(code, e.target.checked))} /><span>{m.label}{scoreChip(code)}</span></label>; };
  const anyIn = code => (M[code]?.kind === 'cat' ? catIn(code) : M[code]?.kind === 'bool' ? boolIn(code) : numIn(code));
  const series = k => [...d.vitals].reverse().map(v => ({ t: v.measured_at, v: k === 'ews' ? v.ews_score : v[k], tone: toneOfVital(v), label: v.ews_detail?.level_info?.label, instrument: v.ews_instrument }));

  return (
    <div className="ehr-stack ew-vp">
      {/* Banner instrumen & konteks (bab 5, 9.5 Instrument badge) */}
      <section className={`ew-ib ew-ib-${eTone}`}>
        <span className="ew-ib-ic" aria-hidden="true">{el?.instrument === 'NEWTT2' ? <Baby size={22} /> : <Activity size={22} />}</span>
        <div className="ew-ib-t">
          {!cx ? <span className="ew-skl" /> : cx.error ? <b>Konteks EWS tidak dapat dimuat</b> : <>
            <b>{el.instrument || 'Instrumen belum ditentukan'}{rs ? <small> · {rs.band_label} · rule {rs.version_label}</small> : el.band ? <small> · {el.band}</small> : null}
              <span className={`ew-es ew-es-${el.status}`}><EI size={12} /> {el.status === 'OK' ? 'Eligible' : STATUS[el.status] || el.status}</span></b>
            <span>{el.reason}</span>{el.note && <span className="ew-ib-note">{el.note}</span>}
            <span className="ew-ib-meta">Umur saat ini {cx.age?.years ?? '?'} th{cx.age?.days != null && cx.age.days < 60 ? ` (${cx.age.days} hari)` : ''}{cx.context?.maternal_phase ? ` · Maternal: ${PHASE[cx.context.maternal_phase]}${cx.context.gestation_weeks ? ` ${cx.context.gestation_weeks} mgg` : ''}` : ''}
              {rs?.config?.spo2_scale && ` · SpO₂ Skala ${cx.context?.spo2_scale || 1}${cx.context?.spo2_scale === 2 ? ` (${cx.context.spo2_scale_by_name || 'dokter'})` : ''}`}{cx.care_type ? ` · ${cx.care_type.toUpperCase()}` : ''}</span></>}
        </div>
        <div className="ew-ib-act">
          {can.cppt && <button type="button" className="btn" onClick={() => setModal({ t: 'ctx' })}><Settings2 size={15} /> <span className="hide-sm">Konteks klinis</span></button>}
          {can.cppt && <button type="button" className="btn danger" onClick={() => setModal({ t: 'concern' })}><Siren size={15} /> <span className="hide-sm">Clinical concern</span></button>}
        </div>
      </section>
      {el?.status === 'VERIFY' && can.cppt && <VerifyBar cx={cx} id={id} toast={toast} onDone={loadCx} />}

      {!!cx?.alerts?.length && <section className="ew-alerts" aria-label="Alert EWS aktif">
        {cx.alerts.map(a => <button type="button" key={a.alert_id} className={`ew-alc pr-${a.priority}`} onClick={() => setModal({ t: 'alert', id: a.alert_id })}>
          <PriorityPill p={a.priority} /><span className="ew-alc-t"><b>{a.title}</b><small>{ago(a.created_at)} · tier {a.tier} · {a.recipients.filter(r => r.ack_at).length}/{a.recipients.length} ack</small></span><AlertStatus s={a.status} /></button>)}
      </section>}

      {can.cppt && <form className="ew-entry" onSubmit={save}>
        <div className="ehr-card ew-form-card">
          <header><h3><HeartPulse size={17} /> Input Tanda Vital</h3><small className="muted">Satu kali input — dipakai EHR, SOAP, MPP & skor EWS</small></header>
          <div className="ew-time">
            <label className="ew-in"><span>Waktu pengukuran</span><input type="datetime-local" value={f.measured_at} max={nowLocal()} onChange={e => setK('measured_at', e.target.value)} /></label>
            {late && <label className="ew-in ew-late"><span><Clock size={13} /> Alasan late entry (wajib)</span><input value={f.late_reason} onChange={e => setK('late_reason', e.target.value)} placeholder="mis. downtime sistem, kondisi gawat" maxLength={300} /></label>}
          </div>
          <div className="ew-grid">
            {numIn('sbp')}{numIn('dbp')}{numIn('hr')}{numIn('rr')}{numIn('temp')}{numIn('spo2')}
            {catIn('avpu')}{boolIn('o2')}
          </div>
          {!!extras.length && <><h4 className="ew-h4">Parameter {el?.instrument || 'tambahan'}<small> · sesuai instrumen aktif</small></h4><div className="ew-grid">{extras.map(anyIn)}</div></>}
          <button type="button" className="ew-more" aria-expanded={more} onClick={() => setMore(!more)}><ChevronDown size={15} /> Parameter lanjutan (GCS, nyeri, BB/TB, catatan)</button>
          {more && <div className="ew-grid ew-adv">
            <label className="ew-in"><span>GCS E (1–4)</span><input type="number" inputMode="numeric" min={1} max={4} value={f.gcs_e} onChange={e => setK('gcs_e', e.target.value)} /></label>
            <label className="ew-in"><span>GCS V (1–5)</span><input type="number" inputMode="numeric" min={1} max={5} value={f.gcs_v} onChange={e => setK('gcs_v', e.target.value)} /></label>
            <label className="ew-in"><span>GCS M (1–6)</span><input type="number" inputMode="numeric" min={1} max={6} value={f.gcs_m} onChange={e => setK('gcs_m', e.target.value)} /></label>
            {!extras.includes('pain') && numIn('pain')}
            <label className="ew-in"><span>Berat badan</span><span className="ew-u"><input type="number" step="0.1" inputMode="decimal" value={f.weight} onChange={e => setK('weight', e.target.value)} /><small>kg</small></span></label>
            <label className="ew-in"><span>Tinggi badan</span><span className="ew-u"><input type="number" step="0.1" inputMode="decimal" value={f.height} onChange={e => setK('height', e.target.value)} /><small>cm</small></span></label>
            <label className="ew-in ew-wide"><span>Catatan</span><input value={f.note} onChange={e => setK('note', e.target.value)} maxLength={500} /></label>
          </div>}
          <div className="ew-save"><span className="muted small">GCS disimpan sebagai penilaian neurologis terpisah; skor memakai ACVPU sesuai instrumen.</span><button className="btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan TTV'}</button></div>
        </div>

        {/* Panel skor langsung (explainable, bab 8.5 & 9.5 Score panel) */}
        <aside className={`ehr-card ew-score ew-t-${lv?.tone || 'none'}`} aria-live="polite">
          <header><h3>Pratinjau skor</h3>{rs && <small className="muted">{rs.instrument} {rs.version_label}</small>}</header>
          {!rs ? <div className="ew-noscore"><Info size={22} /><b>{STATUS[el?.status] || 'Skor tidak dihitung'}</b><p>{el?.note || el?.reason || 'Menunggu konteks.'}</p><small>Observasi tetap tersimpan dan tampil di tren.</small></div>
            : !pv ? <div className="ew-noscore"><HeartPulse size={22} /><b>Isi tanda vital</b><p>Skor dihitung otomatis dengan rule {rs.instrument} {rs.version_label}.</p></div>
              : <>
                <ScoreDial score={pv.score} partial={pv.partial} tone={lv?.tone} label={lv?.label || (pv.status === 'INCOMPLETE' ? 'Belum lengkap' : STATUS[pv.status])} sub={pv.status === 'COMPLETE' && lv ? `Observasi: ${freqTxt(lv.freq_min).toLowerCase()}` : pv.status === 'INCOMPLETE' && lv ? `Level dari parameter merah` : ''} />
                {pv.status === 'INCOMPLETE' && <p className="ew-miss"><AlertTriangle size={14} /><span>Belum diukur: {pv.missing.map(c => M[c]?.label || c).join(', ')} — <b>bukan berarti normal</b>.</span></p>}
                {pv.status === 'INVALID' && <p className="ew-miss bad"><AlertTriangle size={14} /> Nilai tidak valid: {pv.invalid.map(c => M[c]?.label || c).join(', ')}.</p>}
                {!!pv.singles.length && <p className="ew-miss bad"><Siren size={14} /> Parameter merah: {pv.singles.map(c => M[c]?.label || c).join(', ')}.</p>}
                {lv && <p className={`ew-resp t-${lv.tone}`}><ShieldCheck size={15} /> {lv.response}</p>}
                {lv?.alert && <p className="ew-will"><Siren size={14} /> Saat disimpan, alert <b>{lv.alert.toLowerCase()}</b> dikirim ke PPA aktif.</p>}
                <ul className="ew-contrib sm">{pv.contributions.map(c => <li key={c.code} className={c.score >= 3 ? 'red' : c.score > 0 ? 'amb' : ''}><span>{c.label}</span><b>{c.value === true ? 'Ya' : c.value === false ? 'Tidak' : c.value}</b><small>{c.rule}</small><i style={{ '--w': `${Math.min(100, c.score * 33)}%` }} /><em>+{c.score}</em></li>)}</ul>
              </>}
        </aside>
      </form>}

      <section className="ehr-card">
        <header><h3>Tren skor EWS</h3><small className="muted">{d.vitals.length} observasi · zona warna = level respons rule {rs ? `${rs.instrument} ${rs.version_label}` : 'berlaku'}</small></header>
        <EwsTrend points={series('ews')} levels={rs?.config?.levels || []} alerts={cx?.alerts || []} />
      </section>
      <section className="ehr-card">
        <header><h3>Tren parameter</h3><small className="muted">Pita abu-abu = rentang skor 0 · titik merah = parameter bernilai merah</small></header>
        <div className="ch-grid">
          {[['sbp', 'TD sistolik', 'mmHg'], ['hr', 'Nadi', 'x/mnt'], ['rr', 'Laju napas', 'x/mnt'], ['spo2', 'SpO₂', '%'], ['temp', 'Suhu', '°C']].map(([k, l, u]) => {
            const band = zeroBand(rs, k); const step = M[k]?.step || 1;
            return <LineChart key={k} label={l} unit={u} points={series(k)} band={band && band[0] != null && band[1] != null ? [band[0] + step, band[1]] : band && band[1] != null ? [M[k]?.lo ?? 0, band[1]] : band && band[0] != null ? [band[0] + step, M[k]?.hi ?? band[0] + 10] : null}
              flagOf={p => { const v = d.vitals.find(x => x.measured_at === p.t); return v?.ews_detail?.contributions?.some(c => c.code === k && c.single); }} />;
          })}
        </div>
      </section>
      <section className="ehr-card">
        <header><h3>Riwayat observasi</h3><small className="muted">Waktu ukur asli & waktu input disimpan terpisah</small></header>
        <div className="tbl-wrap"><table className="tbl ew-hist"><thead><tr><th>Waktu ukur</th><th>TD</th><th>N</th><th>RR</th><th>S</th><th>SpO₂</th><th>ACVPU</th><th>GCS</th><th>EWS</th><th>Sumber</th><th>Petugas</th><th /></tr></thead>
          <tbody>{d.vitals.map(v => <tr key={v.id} className={toneOfVital(v) ? `tr-${toneOfVital(v)}` : ''}><td>{fmtT(v.measured_at)}{v.late_entry && <span className="ew-tag" title={`${v.late_reason || ''} · input ${fmtT(v.created_at)}`}><History size={11} /> late</span>}</td>
            <td>{v.sbp ?? '-'}/{v.dbp ?? '-'}</td><td>{v.hr ?? '-'}</td><td>{v.rr ?? '-'}</td><td>{v.temp ?? '-'}</td><td>{v.spo2 ?? '-'}{v.o2_supplement ? ' (O₂)' : ''}</td>
            <td>{v.consciousness ?? '-'}</td><td>{v.gcs_e ? v.gcs_e + v.gcs_v + v.gcs_m : '-'}</td><td><EwsBadge v={v} /></td>
            <td className="small">{v.source_type === 'DEVICE' ? <><Smartphone size={12} /> Alat</> : 'Manual'}</td><td className="small">{v.recorded_by_name}</td>
            <td>{can.cppt && <button className="icon-btn" title="Tandai salah input" onClick={() => voidV(v)}><Trash2 size={14} /></button>}</td></tr>)}
            {!d.vitals.length && <tr><td colSpan={12} className="muted">Belum ada data.</td></tr>}</tbody></table></div>
      </section>

      {modal?.t === 'alert' && <AlertModal id={modal.id} onClose={() => setModal(null)} onDone={loadCx} />}
      {modal?.t === 'concern' && <ConcernModal encounterId={id} onClose={() => setModal(null)} onDone={loadCx} />}
      {modal?.t === 'ctx' && <ContextModal cx={cx} id={id} toast={toast} onClose={() => setModal(null)} onDone={() => { setModal(null); loadCx(); }} />}
    </div>
  );
}

/* Konfirmasi transisi / konflik instrumen (bab 5.2) */
function VerifyBar({ cx, id, toast, onDone }) {
  const [busy, setBusy] = useState(false);
  const opts = cx.eligibility.suggested ? [cx.eligibility.suggested, cx.last_instrument].filter(Boolean) : cx.context?.maternal_phase ? ['MEOWS', 'PEWS'] : ['NEWS2', 'PEWS'];
  async function pick(ins) {
    setBusy(true);
    try { await api(`/api/ews/encounters/${id}`, 'POST', { action: 'context', instrument_confirmed: ins, reason: `Konfirmasi instrumen ${ins}` }); toast('Instrumen dikonfirmasi', ins, 'ok'); onDone(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return <div className="ew-verify"><AlertTriangle size={16} /><span>Pilih instrumen yang berlaku untuk pasien ini (tercatat di audit):</span>{[...new Set(opts)].map(o => <button key={o} type="button" className="btn sm" disabled={busy} onClick={() => pick(o)}>Pakai {o}</button>)}</div>;
}

/* Konteks klinis eksplisit: fase maternal, SpO2 skala (dokter), konfirmasi instrumen */
function ContextModal({ cx, id, toast, onClose, onDone }) {
  const c = cx?.context || {};
  const [f, setF] = useState({ maternal_phase: c.maternal_phase || '', gestation_weeks: c.gestation_weeks || '', spo2_scale: c.spo2_scale || 1, instrument_confirmed: c.instrument_confirmed || '', reason: '' });
  const [busy, setBusy] = useState(false);
  const showMat = cx?.sex !== 'male' && (cx?.age?.years ?? 0) >= 10;
  async function save() {
    setBusy(true);
    try {
      const b = { action: 'context', reason: f.reason, instrument_confirmed: f.instrument_confirmed || null };
      if (showMat) Object.assign(b, { maternal_phase: f.maternal_phase || null, gestation_weeks: f.gestation_weeks });
      if (Number(f.spo2_scale) !== (c.spo2_scale || 1)) b.spo2_scale = Number(f.spo2_scale);
      await api(`/api/ews/encounters/${id}`, 'POST', b); toast('Konteks klinis disimpan', 'Instrumen & skor berikutnya mengikuti konteks baru.', 'ok'); onDone();
    } catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  return (
    <Modal title="Konteks klinis EWS" onClose={onClose} footer={<><button className="btn" onClick={onClose}>Batal</button><button className="btn primary" disabled={busy} onClick={save}>Simpan</button></>}>
      <div className="ew-form">
        {showMat ? <div className="ew-frow">
          <label>Status maternal<select className="field" value={f.maternal_phase} onChange={e => setF({ ...f, maternal_phase: e.target.value })}><option value="">Tidak maternal</option>{Object.entries(PHASE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Usia kehamilan (minggu)<input className="field" type="number" min={4} max={45} value={f.gestation_weeks} onChange={e => setF({ ...f, gestation_weeks: e.target.value })} disabled={!f.maternal_phase} /></label>
        </div> : <p className="muted small">Status maternal tidak berlaku untuk pasien ini.</p>}
        <p className="muted small">Status kehamilan wajib eksplisit — tidak disimpulkan dari jenis kelamin atau unit (bab 2.2).</p>
        <label>Skala SpO₂ (NEWS2)<div className="seg ew-seg">{[1, 2].map(s => <button key={s} type="button" className={Number(f.spo2_scale) === s ? 'on' : ''} onClick={() => setF({ ...f, spo2_scale: s })}>Skala {s}</button>)}</div></label>
        <p className="muted small">Skala 2 hanya untuk target SpO₂ 88–92% (mis. gagal napas hiperkapnik) dan ditetapkan dokter berwenang.{c.spo2_scale === 2 && c.spo2_scale_reason ? ` Saat ini: ${c.spo2_scale_reason}` : ''}</p>
        <label>Konfirmasi instrumen<select className="field" value={f.instrument_confirmed} onChange={e => setF({ ...f, instrument_confirmed: e.target.value })}><option value="">Otomatis (eligibility)</option>{['NEWS2', 'PEWS', 'MEOWS', 'NEWTT2'].map(i => <option key={i}>{i}</option>)}</select></label>
        <label>Alasan perubahan<input className="field" value={f.reason} onChange={e => setF({ ...f, reason: e.target.value })} placeholder="Wajib untuk Skala 2" /></label>
        {!!c.history?.length && <><h4 className="ew-h4">Riwayat konteks</h4><ul className="ew-ctxh">{c.history.slice().reverse().slice(0, 6).map((h, i) => <li key={i}><b>{fmtT(h.at)}</b> · {h.by}: {Object.entries(h.changes).map(([k, [a, b]]) => `${k} ${a ?? '–'} → ${b ?? '–'}`).join('; ')}{h.reason ? ` (${h.reason})` : ''}</li>)}</ul></>}
      </div>
    </Modal>
  );
}
