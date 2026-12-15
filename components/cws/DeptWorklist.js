'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, CheckCircle2, FlaskConical, RefreshCw, Search, Siren, TestTube } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { Modal, useToast } from '../ui';
import { useRealtime, fallbackPoll } from '@/lib/realtime-client';

/* Worklist unit penunjang (Lab / Radiologi / Penunjang lain): terima order → sampel/pasien diterima → input hasil → validasi → (koreksi) */
const OR_ST = { ordered: ['Order baru', 'st-wait'], accepted: ['Diterima', 'st-mon'], in_progress: ['Diproses', 'st-serve'], completed: ['Selesai', 'st-done'], cancelled: ['Batal', 'st-cancel'] };
const IT_ST = { pending: 'Menunggu', collected: 'Sampel diambil', received: 'Diterima', in_progress: 'Diproses', resulted: 'Hasil sementara', validated: 'Tervalidasi', cancelled: 'Batal' };
const PRIO = { routine: 'Rutin', urgent: 'Urgent', stat: 'CITO' };
const sexAge = o => `${o.gender_code === 'female' ? 'P' : o.gender_code === 'male' ? 'L' : '-'} · ${o.birth_date ? Math.floor((Date.now() - new Date(o.birth_date)) / 31557600000) : '?'} th`;
const STEPS = [['ordered', 'Order'], ['accepted', 'Diterima'], ['in_progress', 'Diproses'], ['completed', 'Selesai']];
const stepIdx = o => (o.status === 'completed' ? 4 : o.status === 'in_progress' || o.items.some(i => ['resulted', 'validated'].includes(i.status)) ? 2 : o.status === 'accepted' ? 1 : 0);
const FLAG = { H: 'Tinggi', L: 'Rendah', HH: 'Sangat tinggi', LL: 'Sangat rendah', A: 'Abnormal' };
function previewCrit(v, i) {
  if (v === '' || v == null || Number.isNaN(Number(v)) || i.result_type !== 'numeric') return false;
  const n = Number(v);
  return (i.crit_low != null && n <= Number(i.crit_low)) || (i.crit_high != null && n >= Number(i.crit_high));
}
function previewFlag(v, i) {
  if (v === '' || v == null || Number.isNaN(Number(v)) || i.result_type !== 'numeric') return null;
  const n = Number(v);
  if (i.ref_low != null && n < Number(i.ref_low)) return 'L';
  if (i.ref_high != null && n > Number(i.ref_high)) return 'H';
  return 'N';
}
export default function DeptWorklist({ dept, depts, embedded = false, openId = null, onOpenConsumed }) {
  const toast = useToast();
  const [d, setD] = useState(null);
  const [status, setStatus] = useState('open');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(openId);
  useEffect(() => { if (openId) { setOpen(openId); onOpenConsumed?.(); } }, [openId]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(() => api(`/api/cws/penunjang/${dept}?status=${status}&q=${encodeURIComponent(term)}`, 'GET', undefined, { background: true }).then(setD).catch(e => setD({ error: e.message })), [dept, status, term]);
  useEffect(() => { load(); const t = setInterval(fallbackPoll(load), 30000); return () => clearInterval(t); }, [load]);
  useRealtime(['orders'], () => load(), { wait: 800 });
  const row = open && d?.rows?.find(r => r.id === open);
  return (
    <div className="wl">
      {!embedded && <div className="rg-head"><div><h2><FlaskConical size={22} /> {d?.label || 'Penunjang Medis'}</h2><p className="muted">Order masuk dari EHR secara real-time. Hasil tervalidasi langsung tampil di EHR peminta; nilai kritis dikirim sebagai notifikasi.</p></div>
        <div className="row">{depts.length > 1 && <div className="seg">{depts.map(([k, l]) => <Link key={k} href={`/penunjang?dept=${k}`} className={k === dept ? 'on' : ''}>{l}</Link>)}</div>}
          <button className="btn" onClick={load}><RefreshCw size={15} /> Perbarui</button></div></div>}
      {d?.error && <p className="nc-callout warn">{d.error}</p>}
      <div className="wl-stats">{Object.entries(OR_ST).slice(0, 4).map(([k, [l, c]]) => <div key={k} className={`wl-stat ${c}`}><span>{l}</span><b>{d?.counts?.[k] || 0}</b></div>)}</div>
      <div className="row wl-filters">
        <div className="seg">{[['open', 'Belum selesai'], ['done', 'Selesai'], ['cancelled', 'Batal'], ['all', 'Semua (14 hari)']].map(([k, l]) => <button key={k} className={status === k ? 'on' : ''} onClick={() => setStatus(k)}>{l}</button>)}</div>
        <div className="search-box grow"><Search size={15} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Cari nama, No. RM, No. order…" /></div>
      </div>
      <div className="tbl-wrap"><table className="tbl wl-tbl"><thead><tr><th>Prioritas</th><th>No. Order</th><th>Pasien</th><th>Pemeriksaan</th><th>Peminta</th><th>Waktu order</th><th>Status</th></tr></thead>
        <tbody>{d?.rows?.map(o => <tr key={o.id} className="click" onClick={() => setOpen(o.id)} tabIndex={0} onKeyDown={e => e.key === 'Enter' && setOpen(o.id)}>
          <td><span className={`pill-mini ${o.priority === 'stat' ? 'bad' : o.priority === 'urgent' ? 'warn' : ''}`}>{PRIO[o.priority]}</span></td>
          <td><b>{o.number}</b><small className="muted block">{o.category}</small></td>
          <td><b>{o.full_name}</b><small className="muted block">{o.mrn || '-'} · {sexAge(o)} · {o.encounter_class === 'EMER' ? 'IGD' : o.encounter_class === 'AMB' ? 'RJ' : 'RI'}</small></td>
          <td className="small">{o.items.map(i => i.name).join(', ')}</td><td className="small">{o.requester_name}</td><td className="small">{fmtTime(o.ordered_at)}</td>
          <td><span className={`wl-st ${OR_ST[o.status][1]}`}>{OR_ST[o.status][0]}</span>{o.items.some(i => i.result?.critical) && <AlertTriangle size={14} className="bad-txt" aria-label="Nilai kritis" />}</td></tr>)}
          {d?.rows && !d.rows.length && <tr><td colSpan={7} className="muted">Tidak ada order.</td></tr>}
          {!d && <tr><td colSpan={7} className="muted">Memuat…</td></tr>}</tbody></table></div>
      {row && <OrderPanel o={row} dept={dept} canWrite={d.can_write} onClose={() => setOpen(null)} onDone={load} toast={toast} />}
    </div>
  );
}

function OrderPanel({ o, dept, canWrite, onClose, onDone, toast }) {
  const [vals, setVals] = useState(() => Object.fromEntries(o.items.map(i => [i.id, { value: i.result?.value_num ?? i.result?.value_text ?? '', report_text: i.result?.report_text || '', abnormal: i.result?.flag === 'A', critical: !!i.result?.critical }])));
  const [amend, setAmend] = useState(null);
  const [busy, setBusy] = useState(false);
  const act = async (action, extra = {}) => {
    setBusy(true);
    try { const res = await api(`/api/cws/penunjang/${dept}/${o.id}`, 'POST', { action, ...extra }); if (res?.consent_warnings?.length) toast('Consent Gate', res.consent_warnings.join(' • '), 'warn'); if (res?.pending_second) toast('Koreksi menunggu validasi', 'Hasil koreksi bernilai kritis: disimpan sebagai hasil sementara dan wajib divalidasi petugas kedua.', 'warn'); else toast('Tersimpan', { accept: 'Order diterima', collect: 'Sampel/pasien diterima', result: 'Hasil sementara disimpan', validate: 'Hasil divalidasi & dikirim ke EHR', amend: 'Koreksi hasil tersimpan', cancel: 'Order dibatalkan' }[action]); setAmend(null); onDone(); if (['validate', 'cancel'].includes(action)) onClose(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  };
  const results = () => o.items.filter(i => !['cancelled', 'validated'].includes(i.status)).map(i => ({ item_id: i.id, ...vals[i.id] }));
  const set = (id, k, v) => setVals(x => ({ ...x, [id]: { ...x[id], [k]: v } }));
  const closed = ['completed', 'cancelled'].includes(o.status);
  const todo = o.items.filter(i => canWrite && !['cancelled', 'validated'].includes(i.status));
  const editableAny = todo.length > 0;
  const filled = todo.filter(i => { const v = vals[i.id]; return (i.result_type === 'report' || i.result_type === 'text') ? v.report_text.trim() : String(v.value).trim(); }).length;
  return (
    <Modal wide title={<span className="pj-title"><span>{o.number}</span>{o.full_name}</span>} onClose={onClose} footer={canWrite && !closed && <>
      {['ordered', 'accepted'].includes(o.status) && <button className="btn danger" disabled={busy} onClick={() => { const reason = prompt('Alasan pembatalan (akan dikirim ke peminta):'); if (reason) act('cancel', { reason }); }}>Batalkan</button>}
      {o.status === 'ordered' && <button className="btn" disabled={busy} onClick={() => act('accept')}>Terima order</button>}
      {o.items.some(i => i.status === 'pending') && <button className="btn" disabled={busy} onClick={() => act('collect')}><TestTube size={14} /> Sampel/pasien diterima</button>}
      <button className="btn" disabled={busy} onClick={() => act('result', { results: results() })}>Simpan hasil sementara</button>
      <button className="btn primary" disabled={busy} onClick={() => confirm('Validasi hasil? Hasil final akan tampil di EHR dan tidak dapat diubah kecuali lewat koreksi.') && act('validate', { results: results() })}><CheckCircle2 size={15} /> Validasi</button></>}>
      <div className="pj-hd">
        <div className="pj-pt"><span>{o.mrn || 'Tanpa RM'} · {sexAge(o)} · {o.encounter_number}</span><span>Peminta {o.requester_name} · {fmtTime(o.ordered_at)}</span></div>
        <span className={`pj-prio p-${o.priority}`}>{PRIO[o.priority]}</span>
      </div>
      <ol className="pj-steps" aria-label="Tahap order">{STEPS.map(([k, l], n) => { const at = stepIdx(o); return <li key={k} className={n < at ? 'done' : n === at ? 'on' : ''}><i>{n < at ? <CheckCircle2 size={13} /> : n + 1}</i><span>{l}</span></li>; })}</ol>
      <p className="pj-ind"><b>Indikasi klinis</b>{o.clinical_indication || '—'}</p>
      {editableAny && <div className="pj-prog" aria-label={`${filled} dari ${todo.length} hasil terisi`}><div><span style={{ width: `${todo.length ? (filled / todo.length) * 100 : 0}%` }} /></div><small><b>{filled}</b>/{todo.length} hasil terisi</small></div>}
      <div className="pj-items">{o.items.map((i, n) => { const v = vals[i.id]; const editable = canWrite && !['cancelled', 'validated'].includes(i.status);
        const pf = editable ? previewFlag(v.value, i) || i.result?.flag : i.result?.flag; const crit = editable ? previewCrit(v.value, i) || v.critical : i.result?.critical;
        const isReport = i.result_type === 'report' || i.result_type === 'text'; const ref = i.ref_text || (i.ref_low != null ? `${i.ref_low}–${i.ref_high}` : null);
        return (
          <article key={i.id} className={`pj-item${crit ? ' crit' : pf && pf !== 'N' ? ' abn' : ''}${!editable ? ' ro' : ''}`} style={{ '--i': Math.min(n, 12) }}>
            <header>
              <div className="pj-nm"><b>{i.name}</b><small>{[i.group_name, i.specimen_name || i.specimen, i.loinc && `LOINC ${i.loinc}`].filter(Boolean).join(' · ')}</small></div>
              <span className={`pj-st s-${i.status}`}>{IT_ST[i.status]}{i.result?.status === 'amended' ? ` · v${i.result.version}` : ''}</span>
            </header>
            {!isReport && <div className="pj-val">
              {editable ? <label className={`pj-in${v.value !== '' ? ' has' : ''}`}><input value={v.value} onChange={e => set(i.id, 'value', e.target.value)} inputMode={i.result_type === 'numeric' ? 'decimal' : 'text'} placeholder="Hasil" aria-label={`Hasil ${i.name}`} />{i.unit && <em>{i.unit}</em>}</label>
                : <span className={`pj-res ${i.result?.flag || ''}`}>{i.result?.value_num ?? i.result?.value_text ?? '–'} {i.unit && <em>{i.unit}</em>}</span>}
              {ref && <span className="pj-ref"><small>Rujukan</small>{ref}</span>}
              <span className="pj-flags">{pf && pf !== 'N' && <span key={pf} className={`pj-flag f-${pf}`}>{FLAG[pf] || pf}</span>}{pf === 'N' && <span key="n" className="pj-flag f-N">Normal</span>}{crit && <span key="c" className="pj-flag f-crit"><AlertTriangle size={12} /> KRITIS</span>}</span>
            </div>}
            {isReport && editable && <div className="pj-rep">
              <label className="pj-ta"><span>Ekspertise / laporan</span><textarea rows={5} value={v.report_text} onChange={e => set(i.id, 'report_text', e.target.value)} placeholder="Tuliskan temuan dan kesan…" /></label>
              <div className="pj-tog" role="group" aria-label="Penanda hasil">
                <button type="button" className={v.abnormal ? 'on warn' : ''} aria-pressed={v.abnormal} onClick={() => set(i.id, 'abnormal', !v.abnormal)}><AlertTriangle size={14} /> Abnormal</button>
                <button type="button" className={v.critical ? 'on bad' : ''} aria-pressed={v.critical} onClick={() => set(i.id, 'critical', !v.critical)}><Siren size={14} /> Temuan kritis</button>
              </div>
            </div>}
            {!editable && i.result?.report_text && <pre className="report">{i.result.report_text}</pre>}
            {!editable && i.result && ['final', 'amended'].includes(i.result.status) && canWrite && <button className="link pj-amend" onClick={() => setAmend({ item_id: i.id, name: i.name, value: i.result.value_num ?? i.result.value_text ?? '', report_text: i.result.report_text || '', reason: '' })}>Koreksi hasil</button>}
          </article>);
      })}</div>
      <p className="pj-note"><Siren size={14} aria-hidden="true" /> Nilai di luar batas kritis otomatis ditandai KRITIS dan dikirim ke peminta & DPJP setelah validasi (wajib konfirmasi read-back di EHR).</p>
      {amend && <Modal title={`Koreksi hasil ${amend.name}`} onClose={() => setAmend(null)} footer={<><button className="btn" onClick={() => setAmend(null)}>Batal</button><button className="btn primary" onClick={() => act('amend', amend)}>Simpan koreksi</button></>}>
        <label>Nilai baru<input value={amend.value} onChange={e => setAmend(a => ({ ...a, value: e.target.value }))} /></label>
        <label>Laporan<textarea rows={3} value={amend.report_text} onChange={e => setAmend(a => ({ ...a, report_text: e.target.value }))} /></label>
        <label>Alasan koreksi (wajib, dikirim ke peminta)<input value={amend.reason} onChange={e => setAmend(a => ({ ...a, reason: e.target.value }))} /></label></Modal>}
    </Modal>
  );
}
