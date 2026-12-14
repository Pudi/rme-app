'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ExternalLink, Link2, PlugZap, Radio, Send, ShieldCheck, Square, X, Zap } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal } from '../ui';
import { DOMAINS, VITAL_TARGETS } from '@/lib/mdc-parse';
import { DOMAIN_ICON, LinkPill, MSG, ago } from './DeviceConnect';

/* Alat medis di EHR pasien (MDC v0.88.0): petugas memilih alat → alat terikat ke episode ini → hasil alat masuk otomatis.
   domains: batasi fungsi alat (mis. ['VITAL'] di tab TTV & EWS); kosong = semua. Polling ringan tiap 4 dtk selama ada alat terpilih. */
export default function DeviceLink({ id, domains: domainsProp = null, toast: toastProp, onApplied: onAppliedProp, canWrite = true, compact = false }) {
  const [d, setD] = useState(null); const [pick, setPick] = useState(null); const [review, setReview] = useState(null); const [busy, setBusy] = useState(null);
  const seen = useRef(null);
  // prop array/fungsi inline berubah tiap render → distabilkan agar polling tidak berulang tanpa henti
  const dk = domainsProp ? domainsProp.join(',') : '';
  const domains = useMemo(() => (dk ? dk.split(',') : null), [dk]);
  const cb = useRef({}); cb.current = { toast: toastProp, onApplied: onAppliedProp };
  const toast = useCallback((...a) => cb.current.toast?.(...a), []);
  const onApplied = useCallback(() => cb.current.onApplied?.(), []);
  const load = useCallback(bg => api(`/api/cws/encounters/${id}/devices`, 'GET', undefined, { background: !!bg }).then(x => {
    // pesan baru yang tersimpan otomatis → muat ulang EHR (TTV/hasil) + beri tahu petugas
    const applied = x.messages.filter(m => m.status === 'applied' && (!domains || domains.includes(domainOf(m, x))));
    if (seen.current) {
      const fresh = applied.filter(m => !seen.current.has(m.id));
      if (fresh.length) { onApplied?.(); toast('Data alat masuk', fresh.map(describe).join(' · '), 'ok'); }
      const newReview = x.messages.filter(m => m.status === 'review' && !seen.current.has(m.id));
      if (newReview.length) toast('Data alat perlu ditinjau', newReview[0].note || 'Periksa identitas pasien.', 'warn');
    }
    seen.current = new Set(x.messages.map(m => m.id));
    setD(x);
  }).catch(e => { if (!bg) toast('Gagal memuat alat', e.message, 'danger'); }), [id, domains, toast, onApplied]);
  useEffect(() => { load(); }, [load]);
  const mine = (d?.devices || []).filter(x => x.session?.mine && (!domains || domains.includes(x.domain)));
  useEffect(() => {
    if (!mine.length) return;
    const t = setInterval(() => !document.hidden && load(true), 4000);
    return () => clearInterval(t);
  }, [mine.length, load]);
  const act = async (action, payload, label) => {
    setBusy(action);
    try { const r = await api(`/api/cws/encounters/${id}/devices`, 'POST', { action, ...payload }); await load(true); return r; }
    catch (e) { if (e.data?.code === 'MDC-BUSY' || /pasien lain/.test(e.message)) throw e; toast(label || 'Gagal', e.message, 'danger'); return null; }
    finally { setBusy(null); }
  };
  async function simulate(s, abnormal) {
    const r = await act('simulate', { session_id: s.id, abnormal }, 'Simulasi gagal');
    if (r?.status === 'applied') { onApplied?.(); toast('Data simulasi tersimpan', describe({ target: r.target }), 'ok'); }
    else if (r?.status === 'review') toast('Data ditahan untuk ditinjau', r.note, 'warn');
  }
  const pending = (d?.messages || []).filter(m => m.status === 'review' && (!domains || domains.includes(domainOf(m, d))));
  const recent = (d?.messages || []).filter(m => m.status !== 'review' && (!domains || domains.includes(domainOf(m, d)))).slice(0, compact ? 3 : 10);
  const available = (d?.devices || []).filter(x => !domains || domains.includes(x.domain));
  const studies = !domains || domains.includes('RAD') ? d?.studies || [] : [];

  return <section className={`ehr-card dvl${compact ? ' compact' : ''}`} aria-label="Alat medis terhubung">
    <header><h3><PlugZap size={17} /> {compact ? 'Ambil dari alat' : 'Alat medis terhubung'}</h3>
      <small className="muted">{compact ? 'Pilih monitor/tensimeter/oksimeter di samping pasien — TTV & skor EWS terisi otomatis' : 'Pilih alat di samping pasien; hasil TTV, laboratorium, EKG, dan studi radiologi masuk otomatis ke rekam medis episode ini'}</small>
      {canWrite && <button type="button" className="btn primary dvl-add" onClick={() => setPick({ domain: domains?.length === 1 ? domains[0] : '' })} disabled={!d}><Link2 size={15} /> Pilih alat</button>}</header>

    {!d ? <div className="ew-skl" /> : <>
      {!!mine.length && <div className="dvl-active">{mine.map(x => { const I = DOMAIN_ICON[x.domain]; return <div key={x.unit_id} className="dvl-sess">
        <span className={`dvc-ic d-${x.domain}`}><I size={18} /></span>
        <div className="dvl-sess-b"><b>{x.name} <small className="muted">{x.asset_code}</small></b>
          <span className="dvl-wait"><Radio size={13} className="dvl-pulse" /> {x.simulator ? 'Mode simulator — tekan "Kirim data" untuk meniru pengukuran' : x.link === 'online' ? 'Menunggu data dari alat… hasil tersimpan otomatis' : 'Gateway alat tidak terhubung — data akan masuk saat koneksi pulih'}</span>
          {x.domain === 'VITAL' && canWrite && <VitalContext s={x.session} busy={busy} onSet={v => act('context', { session_id: x.session.id, ...v }, 'Gagal menyimpan')} />}
          <small className="muted">Dipilih {x.session.started_by} {ago(x.session.started_at)} · terlepas otomatis {fmtTime(x.session.expires_at)}{x.session.order_number ? ` · order ${x.session.order_number}` : ''}{x.mode === 'REVIEW' ? ' · mode tinjau' : ''}</small></div>
        <div className="dvl-sess-a"><LinkPill link={x.link} />
          {x.simulator && canWrite && <><button className="btn sm" onClick={() => simulate(x.session, false)} disabled={!!busy}><Send size={14} /> Kirim data</button>
            {x.domain !== 'RAD' && <button className="btn sm" onClick={() => simulate(x.session, true)} disabled={!!busy} title="Simulasi nilai abnormal (uji alert EWS / flag lab)"><Zap size={14} /> Abnormal</button>}</>}
          {canWrite && <button className="btn sm" onClick={() => act('end', { session_id: x.session.id })} disabled={!!busy}><Square size={13} /> Selesai</button>}</div>
      </div>; })}</div>}

      {!!pending.length && <div className="dvl-review">{pending.map(m => <div key={m.id} className="dvl-rv"><AlertTriangle size={16} />
        <div><b>Data {m.device_name || 'alat'} ditahan</b><small>{m.note}</small><small className="muted">{fmtTime(m.received_at)}{m.patient ? ` · tercatat untuk ${m.patient} (${m.mrn})` : ''}</small></div>
        {canWrite && <button className="btn sm" onClick={() => setReview(m)}>Tinjau</button>}</div>)}</div>}

      {!mine.length && !pending.length && <p className="dvl-empty muted">{available.length ? 'Belum ada alat dipilih untuk pasien ini.' : 'Belum ada alat terhubung untuk fungsi ini. Hubungkan alat di Master › Alat Kesehatan › Konektivitas Alat.'}</p>}

      {!!studies.length && <div className="dvl-studies">{studies.map(s => <div key={s.id} className="dvl-study"><b>{s.modality || 'Studi'} · {s.description || s.accession}</b>
        <small className="muted">{s.accession} · {s.series_count ?? '?'} seri · {s.instance_count ?? '?'} citra · {fmtTime(s.received_at)}</small>
        {s.viewer_url ? <a className="btn sm" href={s.viewer_url} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Buka citra</a> : <small className="muted">Citra tersimpan di PACS</small>}</div>)}</div>}

      {!!recent.length && <details className="dvl-log" open={!compact}><summary>Riwayat data alat ({recent.length})</summary>
        <ul>{recent.map(m => { const [l, tone] = MSG[m.status] || MSG.received; return <li key={m.id}><span className={`dvc-pill dvc-${tone}`}><i aria-hidden="true" />{l}</span>
          <span><b>{describe(m)}</b><small className="muted">{m.device_name} · {fmtTime(m.received_at)}{m.applied_by_name ? ` · ${m.applied_by_name}` : ''}{m.simulated ? ' · SIMULASI' : ''}</small></span></li>; })}</ul></details>}
    </>}

    {pick && <PickModal d={d} init={pick} domains={domains} busy={busy} onClose={() => setPick(null)} toast={toast}
      onPick={async b => { try { const r = await act('start', b); if (r) { setPick(null); toast('Alat dipilih', 'Data dari alat akan tersimpan ke pasien ini.', 'ok'); } } catch (e) { setPick(x => ({ ...x, busyErr: e.message, takeover: b })); } }} />}
    {review && <ReviewModal m={review} onClose={() => setReview(null)} busy={busy}
      onApply={async confirm => { const r = await act('apply', { message_id: review.id, confirm_identity: confirm }, 'Gagal menyimpan'); if (r) { setReview(null); onApplied?.(); toast('Tersimpan', describe({ target: r.target }), 'ok'); } }}
      onReject={async reason => { const r = await act('reject', { message_id: review.id, reason }, 'Gagal menolak'); if (r) setReview(null); }} />}
  </section>;
}

/* ACVPU & O₂ tambahan: diamati petugas (tidak diukur monitor), ikut ke setiap pembacaan selama 60 menit agar NEWS2 lengkap */
function VitalContext({ s, onSet, busy }) {
  const cx = s.context || {}; const fresh = cx.at && Date.now() - new Date(cx.at).getTime() <= 60 * 60000;
  const cur = { avpu: fresh ? cx.avpu || null : null, o2: fresh && typeof cx.o2 === 'boolean' ? cx.o2 : null };
  const set = patch => onSet({ ...cur, ...patch });
  return <div className="dvl-cx">
    <span className="dvl-cx-l">Kesadaran</span>
    <div className="seg sm" role="group" aria-label="Kesadaran ACVPU">{['A', 'C', 'V', 'P', 'U'].map(k => <button type="button" key={k} className={cur.avpu === k ? 'on' : ''} disabled={!!busy} onClick={() => set({ avpu: k })} title={{ A: 'Alert', C: 'Confusion baru', V: 'Voice', P: 'Pain', U: 'Unresponsive' }[k]}>{k}</button>)}</div>
    <span className="dvl-cx-l">O₂ tambahan</span>
    <div className="seg sm" role="group" aria-label="Oksigen tambahan">{[[false, 'Tidak'], [true, 'Ya']].map(([v, l]) => <button type="button" key={l} className={cur.o2 === v ? 'on' : ''} disabled={!!busy} onClick={() => set({ o2: v })}>{l}</button>)}</div>
    <small className={fresh && cur.avpu && cur.o2 !== null ? 'muted' : 'dvc-why'}>{fresh && cur.avpu && cur.o2 !== null ? `Diisi ${cx.by || ''} ${ago(cx.at)} · berlaku 60 mnt` : 'Isi kesadaran & O₂ agar skor EWS dari alat lengkap'}</small>
  </div>;
}

const domainOf = (m, d) => (m.target?.type === 'vital_sign' ? 'VITAL' : m.target?.type === 'imaging_study' ? 'RAD' : d?.devices?.find(x => x.unit_id === m.unit_id)?.domain || (m.protocol === 'DICOM' ? 'RAD' : 'LAB'));
function describe(m) {
  const t = m.target;
  if (t?.type === 'vital_sign') return (t.values || []).map(v => `${(VITAL_TARGETS[v.target] || v.target).replace(/ \(.*/, '')} ${v.value}`).join(', ') + (t.ews?.score != null ? ` · EWS ${t.ews.score}` : '');
  if (t?.type === 'result') return `${t.count} hasil → order ${t.number} (menunggu validasi)`;
  if (t?.type === 'imaging_study') return `Studi ${t.modality || ''} tersedia → order ${t.number}`;
  return m.note || 'Pesan alat';
}

function PickModal({ d, init, domains, busy, onClose, onPick }) {
  const [dom, setDom] = useState(init.domain || ''); const [sel, setSel] = useState(null); const [order, setOrder] = useState('');
  const list = d.devices.filter(x => (!domains || domains.includes(x.domain)) && (!dom || x.domain === dom));
  const orders = sel ? d.orders.filter(o => o.domain === sel.domain) : [];
  useEffect(() => { setOrder(orders.length === 1 ? orders[0].id : ''); }, [sel?.unit_id]); // eslint-disable-line react-hooks/exhaustive-deps
  const calBad = x => x.cal_days_left != null && x.cal_days_left < 0;
  const needOrder = sel && sel.domain !== 'VITAL';
  return <Modal title="Pilih alat untuk pasien ini" onClose={onClose} footer={<>
    <button className="btn" onClick={onClose}>Batal</button>
    {init.busyErr ? <button className="btn danger" disabled={!!busy} onClick={() => onPick({ ...init.takeover, takeover: true })}>Pindahkan ke pasien ini</button>
      : <button className="btn primary" disabled={!sel || calBad(sel) || (needOrder && !order && sel.domain !== 'RAD' && orders.length > 1) || !!busy} onClick={() => onPick({ unit_id: sel.unit_id, order_id: order || null })}><CheckCircle2 size={15} /> Pilih alat</button>}</>}>
    {init.busyErr ? <div className="dvl-warn"><AlertTriangle size={18} /><p>{init.busyErr}</p></div> : <>
      {(!domains || domains.length > 1) && <div className="seg dvc-seg" role="group" aria-label="Fungsi alat"><button type="button" className={!dom ? 'on' : ''} onClick={() => setDom('')}>Semua</button>
        {Object.entries(DOMAINS).filter(([k]) => !domains || domains.includes(k)).map(([k, v]) => { const I = DOMAIN_ICON[k]; return <button type="button" key={k} className={dom === k ? 'on' : ''} onClick={() => setDom(k)}><I size={14} /> {v.label.split(' ')[0]}</button>; })}</div>}
      <div className="dvl-pick" role="radiogroup">{list.length ? list.map(x => { const I = DOMAIN_ICON[x.domain]; const on = sel?.unit_id === x.unit_id; return (
        <button type="button" role="radio" aria-checked={on} key={x.unit_id} className={`dvl-opt${on ? ' on' : ''}${calBad(x) ? ' bad' : ''}`} onClick={() => setSel(x)}>
          <span className={`dvc-ic d-${x.domain}`}><I size={18} /></span>
          <span className="dvc-main"><b>{x.name}</b><small>{x.asset_code}{x.location ? ` · ${x.location}` : ''}{x.unit_name ? ` · ${x.unit_name}` : ''}</small>
            {x.session?.other && <small className="dvc-why">Sedang dipakai pasien lain ({x.session.started_by})</small>}
            {x.session?.mine && <small className="dvc-sess">Sudah dipilih untuk pasien ini</small>}
            {calBad(x) && <small className="dvc-why">Kalibrasi lewat {-x.cal_days_left} hari — tidak boleh dipakai</small>}</span>
          <LinkPill link={x.link} /></button>); }) : <p className="muted">Tidak ada alat terhubung{dom ? ` untuk ${DOMAINS[dom].label}` : ''}.</p>}</div>
      {needOrder && <label className="dvl-order">Order {DOMAINS[sel.domain].label}
        {orders.length ? <select value={order} onChange={e => setOrder(e.target.value)}><option value="">{sel.domain === 'RAD' ? 'Dicocokkan otomatis dari nomor order di alat' : 'Pilih order…'}</option>
          {orders.map(o => <option key={o.id} value={o.id}>{o.number} · {o.items}</option>)}</select> : <small className="dvc-why">Belum ada order {DOMAINS[sel.domain].label} yang terbuka. Buat permintaan di tab Penunjang terlebih dahulu.</small>}
        <small className="muted">Hasil dari alat masuk sebagai hasil <b>sementara</b> dan tetap divalidasi petugas berwenang.</small></label>}
      <p className="dvl-safe"><ShieldCheck size={14} /> Pastikan alat terpasang pada pasien yang benar (cocokkan 2 identitas: nama & tanggal lahir/No. RM). Bila ID pasien di alat berbeda, data ditahan untuk ditinjau.</p>
    </>}
  </Modal>;
}

function ReviewModal({ m, onClose, onApply, onReject, busy }) {
  const [ok, setOk] = useState(false); const [why, setWhy] = useState('');
  const items = Array.isArray(m.items) ? m.items : [];
  return <Modal title="Tinjau data dari alat" onClose={onClose} footer={<>
    <button className="btn" onClick={onClose}>Tutup</button>
    <button className="btn danger" disabled={!why.trim() || !!busy} onClick={() => onReject(why)}><X size={15} /> Tolak</button>
    <button className="btn primary" disabled={!ok || !!busy} onClick={() => onApply(ok)}><CheckCircle2 size={15} /> Simpan ke pasien ini</button></>}>
    <div className="dvl-warn"><AlertTriangle size={18} /><p>{m.note}</p></div>
    <p className="muted">{m.device_name} {m.asset_code} · {fmtTime(m.received_at)} · {m.protocol}{m.accession ? ` · order/sampel ${m.accession}` : ''}</p>
    {!!items.length && <div className="dvc-chips">{items.slice(0, 30).map((i, k) => <span key={k} className="pill-mini">{i.text || i.code}: {i.value} {i.unit}</span>)}</div>}
    {m.study && <p>Studi {m.study.modality} · {m.study.description}</p>}
    <label className="check dvl-confirm"><input type="checkbox" checked={ok} onChange={e => setOk(e.target.checked)} /> Saya sudah mencocokkan identitas pasien di alat dengan pasien ini (2 identitas) dan data ini memang milik pasien ini.</label>
    <label>Alasan bila ditolak<input value={why} onChange={e => setWhy(e.target.value)} placeholder="mis. alat masih terpasang pada pasien sebelumnya" /></label>
  </Modal>;
}
