'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { HeartPulse, Siren, Settings2, AlertTriangle, CheckCircle2, Info, Trash2, ChevronDown, Clock, ShieldCheck, Smartphone, History, Baby, Activity } from 'lucide-react';
import { api } from '@/lib/client';
import { Modal } from '@/components/ui';
import { LineChart } from '@/components/cws/Charts';
import VitalsEntry from './VitalsEntry';
import DeviceLink from '../mdc/DeviceLink';
import { evaluate, STATUS, toneClass } from '@/lib/ews';
import { EwsBadge, ScoreDial, EwsTrend, AlertModal, ConcernModal, PriorityPill, AlertStatus, zeroBand, freqTxt, fmtT, ago, toneOfVital } from './common';

const ELIG = { OK: ['ok', CheckCircle2], VERIFY: ['warn', AlertTriangle], NOT_CONFIGURED: ['warn', AlertTriangle], NOT_ELIGIBLE: ['muted', Info] };
const PHASE = { ANTENATAL: 'Antenatal', INTRAPARTUM: 'Intrapartum', POSTPARTUM: 'Postpartum' };

/* TTV & EWS di EHR (UVS-EWS FR-001..011): satu form TTV terpusat, instrumen dipilih otomatis, skor langsung & dapat dijelaskan */
export default function VitalsPanel({ d, id, reload, toast, can }) {
  const [cx, setCx] = useState(null);
  const [modal, setModal] = useState(null);
  const loadCx = useCallback(() => api(`/api/cws/encounters/${id}/vitals`, 'GET', null, { background: true }).then(setCx).catch(() => setCx({ error: true })), [id]);
  useEffect(() => { loadCx(); }, [loadCx]);
  const rs = cx?.eligibility?.ruleset || null;
  const M = cx?.master || {};
  async function voidV(v) {
    const reason = prompt('Alasan menandai salah input (entered-in-error):'); if (!reason) return;
    try { await api(`/api/cws/vitals/${v.id}`, 'DELETE', { reason }); reload(); } catch (err) { toast('Gagal', err.message, 'danger'); }
  }

  const el = cx?.eligibility; const [eTone, EI] = ELIG[el?.status] || ['muted', Info];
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
            {el.status === 'NOT_CONFIGURED' && <span className="ew-ib-note"><b>Skor EWS tidak dihitung untuk pasien ini.</b> Nilai kondisi klinis secara langsung dan gunakan Clinical concern bila khawatir; minta Komite mengesahkan rule {el.instrument}.</span>}
            {cx.derived_maternal && <span className="ew-ib-note">Diagnosa kehamilan {cx.derived_maternal.code} tercatat, tetapi status maternal belum diatur. Atur di Konteks klinis agar instrumen maternal dipakai. Hipertensi berat (≥ 160/110) tetap memicu alert.</span>}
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

      {can.cppt && <DeviceLink id={id} domains={['VITAL']} toast={toast} onApplied={() => { reload(); loadCx(); }} compact />}
      {can.cppt && <VitalsEntry id={id} d={d} cx={cx} reload={reload} last={d.vitals[0]} toast={toast} onSaved={() => { reload(); loadCx(); }} />}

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
            <td className="small" title={v.device_id ? `Alat ${v.device_id}` : undefined}>{v.source_type === 'DEVICE' ? <><Smartphone size={12} /> Alat{v.device_id ? <small className="muted block">{v.device_id}</small> : null}</> : 'Manual'}</td><td className="small">{v.recorded_by_name}</td>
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
