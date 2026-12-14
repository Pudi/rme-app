'use client';
import { postDiagnosis } from './dx-post';
import { allergyState, latestBy, LEVEL_CLS } from './EhrAssessment';
import { FORM, levelLabel } from '@/lib/assessment-forms';
import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ClipboardList, FlaskConical, NotebookPen, Pill, Route, Stethoscope, TestTube, Activity, AlertTriangle, Bot, Brain, CheckCircle2, ChevronDown, Clock, FilePen, Gauge, HeartPulse, Plus, Search, ShieldCheck, Thermometer, Trash2, TrendingDown, TrendingUp, Wind } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { NEWS2_LEVEL } from '@/lib/ews';
import VitalsPanel from '../ews/VitalsPanel';
import VitalsEntry from '../ews/VitalsEntry';
import { EwsBadge, toneOfVital } from '../ews/common';
import { Modal } from '../ui';
import { LineChart } from './Charts';

export { EwsBadge };
// skor per parameter: format baru (contributions) atau lama (detail)
const psc = (v, k) => v?.ews_detail?.contributions ? v.ews_detail.contributions.find(c => c.code === (k === 'acvpu' ? 'avpu' : k))?.score : v?.ews_detail?.detail?.[k];
const ago = s => { const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`; };

/* ---------- Snapshot TTV: level EWS, tile per parameter dengan skor, tren & selisih (v0.60.4) ---------- */
const FREQ = { zero: 720, low: 240, low_medium: 60, medium: 60, high: 15 };
const VDEF = [
  ['sbp', 'Tensi', Gauge, 'mmHg', v => (v.sbp != null ? `${v.sbp}/${v.dbp ?? '–'}` : null), v => v.sbp],
  ['hr', 'Nadi', HeartPulse, 'x/mnt', v => v.hr, v => v.hr],
  ['rr', 'Napas', Wind, 'x/mnt', v => v.rr, v => v.rr],
  ['spo2', 'SpO₂', Activity, '%', v => v.spo2, v => v.spo2],
  ['temp', 'Suhu', Thermometer, '°C', v => (v.temp != null ? Number(v.temp).toFixed(1) : null), v => (v.temp != null ? Number(v.temp) : null)],
  ['acvpu', 'Kesadaran', Brain, '', v => (v.gcs_e ? v.gcs_e + v.gcs_v + v.gcs_m : v.consciousness), v => (v.gcs_e ? v.gcs_e + v.gcs_v + v.gcs_m : null)],
];
const AVPU = { A: 'Alert', C: 'Confusion', V: 'Voice', P: 'Pain', U: 'Unresponsive' };
function Spark({ pts }) {
  if (pts.length < 2) return <span className="sn-spark none" aria-hidden="true" />;
  const min = Math.min(...pts), max = Math.max(...pts), r = max - min || 1;
  const xy = pts.map((y, i) => `${(i / (pts.length - 1)) * 100},${22 - ((y - min) / r) * 18}`);
  return <svg className="sn-spark" viewBox="0 0 100 26" preserveAspectRatio="none" aria-hidden="true"><polyline points={xy.join(' ')} /><circle cx="100" cy={xy.at(-1).split(',')[1]} r="2.6" /></svg>;
}
function SnapVitals({ d, list, go, id, toast, reload, can }) {
  const [more, setMore] = useState(false);
  const [entry, setEntry] = useState(false);
  const v = list[0];
  const openEntry = () => (can?.cppt ? setEntry(true) : go('ttv'));
  const dlg = entry && <Modal title={<span className="vx-title"><HeartPulse size={18} aria-hidden="true" /> Input Tanda Vital</span>} onClose={() => setEntry(false)} wide footer={false}>
    <VitalsEntry id={id} d={d} last={v} toast={toast} inModal reload={reload} onCancel={() => setEntry(false)} onSaved={() => { setEntry(false); reload(); }} /></Modal>;
  if (!v) return (
    <section className="ehr-card sn sn-empty"><span className="sn-empty-ic"><HeartPulse size={26} /></span>
      <div><h3>Belum ada tanda vital</h3><p className="muted small">Catat TTV pertama untuk menghitung skor EWS dan jadwal observasi.</p></div>
      <button className="btn primary" onClick={openEntry}><Plus size={15} /> Input TTV</button>{dlg}</section>);
  const tone = toneOfVital(v) || 'none';
  const li = v.ews_detail?.level_info || NEWS2_LEVEL[v.ews_level] || null;
  const freq = li?.freq_min || FREQ[v.ews_level];
  const ageMin = (Date.now() - new Date(v.measured_at)) / 60000;
  const late = freq ? ageMin - freq : null;
  const hist = list.slice(0, 8).reverse();
  const prev = list[1];
  return (
    <section className={`ehr-card sn t-${tone}`}>
      <header className="sn-h">
        <div className="sn-ht"><h3>Tanda Vital & EWS</h3>
          <small><Clock size={13} aria-hidden="true" /> {ago(v.measured_at)} · {v.recorded_by_name || '—'}</small></div>
        <span className="sn-hact"><button className="btn sm" onClick={() => go('ttv')}>Tren</button><button className="btn primary sm" onClick={openEntry}><Plus size={15} /> Input TTV</button></span>
      </header>{dlg}
      <div className="sn-ews">
        <div className="sn-score" aria-label={`Skor ${v.ews_instrument || 'EWS'} ${v.ews_score ?? 'tidak dihitung'}`}><b>{v.ews_score ?? '–'}</b><small>{v.ews_instrument || 'EWS'}</small></div>
        <div className="sn-ews-t">
          <b>{li?.label ? `Risiko ${li.label.toLowerCase()}` : 'Skor belum lengkap'}</b>
          {li?.response && <p className={more ? 'open' : ''}>{li.response}</p>}
          {!li && <p>Lengkapi {VDEF.filter(([, , , , show]) => show(v) == null).map(x => x[1]).join(', ') || 'parameter'} untuk menghitung skor.</p>}
          {li?.response && li.response.length > 70 && <button type="button" className="sn-more" onClick={() => setMore(x => !x)} aria-expanded={more}>{more ? 'Ringkas' : 'Selengkapnya'} <ChevronDown size={13} /></button>}
        </div>
        {freq && <div className={`sn-due${late > 0 ? ' late' : ''}`}><Clock size={14} aria-hidden="true" />
          <span>{late > 0 ? <>Observasi <b>terlambat {late >= 1440 ? `${Math.floor(late / 1440)} hari` : late >= 60 ? `${Math.floor(late / 60)} jam` : `${Math.round(late)} mnt`}</b></> : <>Observasi berikut <b>{Math.max(0, Math.round(-late)) >= 60 ? `${Math.floor(-late / 60)} jam lagi` : `${Math.max(0, Math.round(-late))} mnt lagi`}</b></>}</span></div>}
      </div>
      <div className="sn-grid">{VDEF.map(([k, label, I, unit, show, num]) => {
        const val = show(v); const sc = psc(v, k); const cls = sc >= 3 ? 'bad' : sc >= 1 ? 'warn' : val != null ? 'ok' : 'na';
        const pts = hist.map(num).filter(x => x != null && !Number.isNaN(Number(x))).map(Number);
        const dv = prev && num(v) != null && num(prev) != null ? Number(num(v)) - Number(num(prev)) : null;
        const u = k === 'spo2' && v.o2_supplement ? '% · O₂' : k === 'acvpu' ? (v.gcs_e ? `GCS E${v.gcs_e}V${v.gcs_v}M${v.gcs_m}` : AVPU[v.consciousness] || 'ACVPU') : unit;
        return (
          <div key={k} className={`sn-v ${cls}`}>
            <div className="sn-v-h"><span className="sn-v-ic"><I size={14} aria-hidden="true" /></span><span className="sn-v-l">{label}</span>{sc > 0 && <span className="sn-sc" title="Skor parameter">+{sc}</span>}</div>
            <div className="sn-v-b"><b>{val ?? '–'}</b><small>{u}</small></div>
            <div className="sn-v-f">{val != null ? <Spark pts={pts} /> : <span className="sn-na">tidak diukur</span>}{dv ? <span className={`sn-d ${dv > 0 ? 'up' : 'dn'}`}>{dv > 0 ? <TrendingUp size={12} /> : <TrendingDown size={12} />}{Math.abs(Math.round(dv * 10) / 10)}</span> : null}</div>
          </div>);
      })}</div>
    </section>
  );
}

/* ---------- Snapshot Klinis (v0.68: perhatian, ringkasan angka, kartu seragam) ---------- */
const RX_LBL = { ordered: ['Menunggu farmasi', 'wait'], verified: ['Terverifikasi', 'serve'], dispensed: ['Diserahkan', 'done'] };
const OR_LBL = { ordered: ['Dikirim', 'wait'], accepted: ['Diterima', 'serve'], in_progress: ['Diproses', 'serve'] };
const initials = n => String(n || '?').replace(/^(dr|drg|ns)\.?\s+/i, '').replace(/[^\p{L}\s]/gu, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase() || '?';
function Card({ icon: I, title, count, tone, action, onAction, children, className = '' }) {
  return <section className={`ehr-card ks-card ${tone ? `ks-t-${tone}` : ''} ${className}`}>
    <header className="ks-ch"><span className="ks-ic"><I size={16} aria-hidden="true" /></span><h3>{title}</h3>{count > 0 && <em className="ks-n">{count}</em>}
      {onAction && <button type="button" className="ks-go" onClick={onAction}>{action}<ChevronRight size={14} aria-hidden="true" /></button>}</header>
    {children}</section>;
}
function Empty({ icon: I, text, cta, onCta }) {
  return <div className="ks-empty"><I size={22} aria-hidden="true" /><p>{text}</p>{onCta && <button type="button" className="btn sm" onClick={onCta}><Plus size={14} /> {cta}</button>}</div>;
}
export function Summary({ d, go, id, toast, reload, can }) {
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  const dxOther = d.diagnoses.filter(x => x.rank !== 'primary' && x.code_system !== 'ICD-9-CM');
  const procs = d.diagnoses.filter(x => x.code_system === 'ICD-9-CM');
  const signed = d.notes.filter(n => n.status !== 'draft');
  const lastNote = signed[0];
  const drafts = d.notes.filter(n => n.status === 'draft').length;
  const results = d.orders.flatMap(o => o.items.filter(i => i.result && i.result.status !== 'preliminary').map(i => ({ ...i, number: o.number, at: i.result.validated_at || o.ordered_at })))
    .sort((a, b) => (b.result.critical - a.result.critical) || (new Date(b.at) - new Date(a.at)));
  const abn = results.filter(r => r.result.flag && r.result.flag !== 'N').length;
  const activeRx = d.prescriptions.filter(p => ['ordered', 'verified', 'dispensed'].includes(p.status));
  const rxItems = activeRx.flatMap(p => p.items.map(i => ({ ...i, st: p.status, cito: p.cito, kind: p.kind })));
  const openOrders = d.orders.filter(o => ['ordered', 'accepted', 'in_progress'].includes(o.status));
  const al = allergyState(d);
  const asm = Object.values(latestBy((d.assessments || []).filter(a => a.status === 'final')));
  const v = d.vitals[0];
  const li = v ? v.ews_detail?.level_info || NEWS2_LEVEL[v.ews_level] : null;
  const freq = v ? li?.freq_min || FREQ[v.ews_level] : null;
  const late = v && freq ? (Date.now() - new Date(v.measured_at)) / 60000 - freq : null;
  const pw = d.pathways.filter(x => x.status === 'active');
  const [showAllRes, setShowAllRes] = useState(false);
  // Hal yang perlu perhatian — dinamis dari data episode
  const flags = [
    d.critical.length > 0 && ['bad', AlertTriangle, `${d.critical.length} nilai kritis belum dikonfirmasi`, 'pen'],
    !v && ['warn', HeartPulse, 'TTV belum dicatat', 'ttv'],
    v && late > 0 && [late > 60 ? 'bad' : 'warn', Clock, `Observasi TTV terlambat ${late >= 1440 ? `${Math.floor(late / 1440)} hari` : late >= 60 ? `${Math.floor(late / 60)} jam` : `${Math.round(late)} mnt`}`, 'ttv'],
    v && ['high', 'medium'].includes(v.ews_level) && ['bad', Activity, `${v.ews_instrument || 'EWS'} ${v.ews_score} — risiko ${li?.label?.toLowerCase() || 'tinggi'}`, 'ttv'],
    al.kind === 'unknown' && ['warn', ShieldCheck, 'Alergi belum dikaji', 'asm'],
    al.kind === 'yes' && ['bad', AlertTriangle, al.text, 'asm'],
    !primary && ['warn', Stethoscope, 'Diagnosa utama belum ditetapkan', 'dx'],
    drafts > 0 && ['info', FilePen, `${drafts} draft CPPT belum ditandatangani`, 'soap'],
    !pw.length && d.pathway_suggestions.length > 0 && ['info', Route, `Pathway tersedia: ${d.pathway_suggestions.map(s => s.name).join(', ')}`, 'cp'],
  ].filter(Boolean);
  const kpis = [['dx', Stethoscope, d.diagnoses.length, 'Diagnosa'], ['cppt', NotebookPen, signed.length, 'CPPT'], ['pen', FlaskConical, openOrders.length, 'Order aktif'],
    ['pen', TestTube, results.length, `Hasil${abn ? ` · ${abn} abnormal` : ''}`, abn ? 'warn' : ''], ['rx', Pill, rxItems.length, 'Obat aktif']];
  return (
    <div className="ks">
      <div className={`ks-att${flags.length ? '' : ' ok'}`} role="status">
        {flags.length ? <><span className="ks-att-h"><AlertTriangle size={15} aria-hidden="true" /> Perlu perhatian <em>{flags.length}</em></span>
          <div className="ks-flags">{flags.map(([t, I, txt, tab], i) => <button key={i} type="button" className={`ks-flag ${t}`} onClick={() => go(tab)}><I size={14} aria-hidden="true" /><span>{txt}</span><ChevronRight size={13} aria-hidden="true" /></button>)}</div></>
          : <span className="ks-att-h"><CheckCircle2 size={15} aria-hidden="true" /> Tidak ada hal mendesak — data klinis episode ini lengkap.</span>}
      </div>
      <div className="ks-kpis">{kpis.map(([tab, I, n, l, t], i) => <button key={i} type="button" className={`ks-kpi ${t || ''}`} onClick={() => go(tab)}><span className="ks-ic"><I size={15} aria-hidden="true" /></span><b>{n}</b><small>{l}</small></button>)}</div>
      <SnapVitals d={d} list={d.vitals} go={go} id={id} toast={toast} reload={reload} can={can} />
      <div className="ks-grid">
        <Card icon={Stethoscope} title="Diagnosa" count={d.diagnoses.length} action="Kelola" onAction={() => go('dx')}>
          {primary ? <div className="ks-dx main"><span className="code">{primary.code}</span><span><b>{primary.display}</b><small>Diagnosa utama</small></span></div>
            : <Empty icon={Stethoscope} text="Diagnosa utama belum ditetapkan." cta="Tetapkan diagnosa" onCta={can?.cppt ? () => go('dx') : null} />}
          {dxOther.map(x => <div key={x.id} className="ks-dx"><span className="code">{x.code}</span><span>{x.display}</span></div>)}
          {procs.length > 0 && <><small className="ks-lbl">Tindakan (ICD-9-CM)</small>{procs.map(x => <div key={x.id} className="ks-dx"><span className="code alt">{x.code}</span><span>{x.display}</span></div>)}</>}
        </Card>
        <Card icon={ShieldCheck} title="Alergi & pengkajian" count={asm.length} tone={al.kind === 'yes' ? 'bad' : al.kind === 'unknown' ? 'warn' : ''} action="Pengkajian" onAction={() => go('asm')}>
          <p className={`as-al ${al.kind}`}>{al.kind === 'yes' ? <AlertTriangle size={15} /> : <ShieldCheck size={15} />} {al.text}</p>
          {asm.length ? <ul className="ks-asm">{asm.map(a => <li key={a.id}><span>{FORM[a.form_code]?.title || a.form_code}</span>
            {a.level ? <span className={`as-lv ${LEVEL_CLS[a.level] || ''}`}>{a.score != null && `${Number(a.score)} · `}{levelLabel(a)}</span> : <small className="muted">{a.summary || 'Selesai'}</small>}</li>)}</ul>
            : <Empty icon={ClipboardList} text="Belum ada pengkajian final." cta="Isi pengkajian" onCta={can?.cppt ? () => go('asm') : null} />}
        </Card>
        <Card icon={NotebookPen} title="CPPT terakhir" count={signed.length} action="Semua CPPT" onAction={() => go('cppt')} className="ks-wide">
          {lastNote ? <div className="ks-note">
            <div className="ks-au"><span className="ks-av" aria-hidden="true">{initials(lastNote.author_name)}</span><span><b>{lastNote.author_name}</b><small>{lastNote.profession} · {ago(lastNote.signed_at || lastNote.created_at)}{lastNote.note_format && lastNote.note_format !== 'SOAP' ? ` · ${lastNote.note_format}` : ''}</small></span>
              {lastNote.dpjp_verified_at ? <span className="ks-pill ok"><CheckCircle2 size={12} /> Diverifikasi DPJP</span> : null}</div>
            <dl className="ks-soap">{[['S', lastNote.s], ['O', lastNote.o], ['A', lastNote.a], ['P', lastNote.p]].filter(([, t]) => t).map(([k, t]) => <div key={k}><dt>{k}</dt><dd>{t}</dd></div>)}
              {lastNote.instruction && <div className="adv"><dt>Adv</dt><dd>{lastNote.instruction}</dd></div>}</dl></div>
            : <Empty icon={NotebookPen} text="Belum ada CPPT bertanda tangan." cta="Tulis SOAP" onCta={can?.cppt ? () => go('soap') : null} />}
        </Card>
        <Card icon={TestTube} title="Hasil penunjang" count={results.length} tone={d.critical.length ? 'bad' : ''} action="Penunjang" onAction={() => go('pen')}>
          {results.length ? <><ul className="ks-res">{(showAllRes ? results : results.slice(0, 6)).map(r => { const f = r.result.flag && r.result.flag !== 'N' ? r.result.flag : null;
            return <li key={r.id} className={`${r.result.critical ? 'crit' : f ? 'abn' : ''}`}><span className="ks-res-n"><b>{r.name}</b><small>{fmtTime(r.at)}</small></span>
              <span className={`ks-res-v res ${f || ''}`}>{r.result.value_num ?? r.result.value_text ?? (r.result.report_text ? <button type="button" className="link" onClick={() => go('pen')}>Ekspertise</button> : '–')} {r.result.unit && <small>{r.result.unit}</small>}</span>
              {f ? <span className={`flag ${f}`}>{f}</span> : <span className="ks-ref">{r.result.ref_text || (r.result.ref_low != null ? `${r.result.ref_low}–${r.result.ref_high}` : '')}</span>}</li>; })}</ul>
            {results.length > 6 && <button type="button" className="link small ks-more" onClick={() => setShowAllRes(x => !x)}>{showAllRes ? 'Ringkas' : `Tampilkan ${results.length - 6} hasil lain`}</button>}</>
            : <Empty icon={TestTube} text="Belum ada hasil tervalidasi." cta="Order penunjang" onCta={can?.order ? () => go('pen') : null} />}
          {openOrders.length > 0 && <div className="ks-orders"><small className="ks-lbl">Order berjalan</small>{openOrders.map(o => <div key={o.id} className="ks-ord"><span><b>{o.number}</b><small>{o.items.map(i => i.name).join(', ')}</small></span>
            {o.priority !== 'routine' && <span className={`ks-pill ${o.priority === 'stat' ? 'bad' : 'warn'}`}>{o.priority === 'stat' ? 'CITO' : 'Urgent'}</span>}<span className={`ks-pill ${OR_LBL[o.status]?.[1]}`}>{OR_LBL[o.status]?.[0] || o.status}</span></div>)}</div>}
        </Card>
        <Card icon={Pill} title="Terapi aktif" count={rxItems.length} action="Resep" onAction={() => go('rx')}>
          {rxItems.length ? <ul className="ks-rx">{rxItems.map(i => <li key={i.id}><span className="ks-rx-ic"><Pill size={13} /></span><span className="ks-rx-t"><b>{i.high_alert && <i className="ha" title="High alert">HA</i>}{i.name}</b><small>{Number(i.qty)} {i.unit} · {i.signa}{i.kind === 'pulang' ? ' · obat pulang' : ''}</small></span>
            <span className={`ks-pill ${RX_LBL[i.st]?.[1]}`}>{RX_LBL[i.st]?.[0]}</span></li>)}</ul>
            : <Empty icon={Pill} text="Belum ada resep aktif." cta="Buat resep" onCta={can?.order ? () => go('rx') : null} />}
        </Card>
        <Card icon={Route} title="Clinical pathway" count={pw.length} action="Buka" onAction={() => go('cp')}>
          {pw.map(x => { const done = x.activities.filter(a => a.done).length; const pct = Math.round((done / Math.max(1, x.activities.length)) * 100);
            return <div key={x.id} className="ks-cp"><div className="ks-cp-h"><b>{x.name}</b><span>{pct}%</span></div><div className="ks-bar"><i style={{ width: `${pct}%` }} /></div><small>{done}/{x.activities.length} aktivitas · target LOS {x.target_los} hari</small></div>; })}
          {!pw.length && (d.pathway_suggestions.length ? <div className="ks-sug"><Route size={16} /><span>Pathway sesuai diagnosa tersedia: <b>{d.pathway_suggestions.map(s => s.name).join(', ')}</b></span><button type="button" className="btn sm" onClick={() => go('cp')}>Mulai</button></div>
            : <Empty icon={Route} text="Tidak ada pathway berjalan." />)}
        </Card>
      </div>
    </div>
  );
}

/* ---------- TTV & EWS (UVS-EWS v0.54) ---------- */
export function Vitals(props) { return <VitalsPanel {...props} />; }

/* ---------- CPPT ---------- */
const NOTE_TYPE = { CPPT: 'CPPT', ASSESSMENT: 'Pengkajian awal', RESUME: 'Resume', HANDOVER: 'Serah terima' };
export function Cppt({ d, id, reload, toast, can, openAi, listOnly }) {
  const draft = d.notes.find(n => n.status === 'draft');
  const [f, setF] = useState(draft || { s: '', o: '', a: '', p: '', instruction: '', note_type: 'CPPT' });
  const [amend, setAmend] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.value }));
  const fillO = () => { const v = d.vitals[0]; if (!v) return toast('Belum ada TTV', '', 'warn'); setF(x => ({ ...x, o: `${x.o ? x.o + '\n' : ''}TD ${v.sbp ?? '-'}/${v.dbp ?? '-'} mmHg, N ${v.hr ?? '-'} x/m, RR ${v.rr ?? '-'} x/m, S ${v.temp ?? '-'} °C, SpO2 ${v.spo2 ?? '-'}%, ${v.consciousness ?? ''}${v.ews_score != null ? `, NEWS2 ${v.ews_score}` : ''}` })); };
  async function save(sign) {
    setBusy(true);
    try { await api(`/api/cws/encounters/${id}/notes`, 'POST', { ...f, sign }); toast(sign ? 'CPPT ditandatangani' : 'Draft tersimpan'); if (sign) setF({ s: '', o: '', a: '', p: '', instruction: '', note_type: 'CPPT' }); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  const act = async (n, action, extra = {}) => { try { await api(`/api/cws/notes/${n.id}`, 'POST', { action, ...extra }); toast('Berhasil'); setAmend(null); reload(); if (action === 'delete') setF({ s: '', o: '', a: '', p: '', instruction: '', note_type: 'CPPT' }); } catch (e) { toast('Gagal', e.message, 'danger'); } };
  return (
    <div className="ehr-stack">
      {can.cppt && !listOnly && <section className="ehr-card">
        <header><h3>{f.id ? 'Lanjutkan draft CPPT' : 'Tulis CPPT'}</h3>
          <div className="row"><select value={f.note_type} onChange={set('note_type')} aria-label="Jenis catatan">{Object.entries(NOTE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <button className="btn sm" onClick={openAi}><Bot size={14} /> Draf AI</button></div></header>
        <div className="soap-form">
          <label><b>S</b> Subjektif<textarea rows={3} value={f.s} onChange={set('s')} /></label>
          <label><b>O</b> Objektif <button type="button" className="link" onClick={fillO}>+ salin TTV terakhir</button><textarea rows={3} value={f.o} onChange={set('o')} /></label>
          <label><b>A</b> Asesmen<textarea rows={2} value={f.a} onChange={set('a')} /></label>
          <label><b>P</b> Plan<textarea rows={3} value={f.p} onChange={set('p')} /></label>
          <label className="span2">Instruksi PPA / tindak lanjut<textarea rows={2} value={f.instruction} onChange={set('instruction')} /></label>
        </div>
        <div className="row end">{f.id && <button className="btn danger" onClick={() => act(f, 'delete')}>Hapus draft</button>}
          <button className="btn" disabled={busy} onClick={() => save(false)}>Simpan draft</button>
          <button className="btn primary" disabled={busy} onClick={() => save(true)}><FilePen size={15} /> Tanda tangani</button></div>
        <p className="muted small">Catatan yang telah ditandatangani bersifat final; koreksi melalui Addendum dengan alasan (jejak versi tersimpan).</p>
      </section>}
      <section className="ehr-card">
        <header><h3>Catatan Perkembangan Pasien Terintegrasi</h3><small className="muted">{d.notes.filter(n => n.status !== 'draft').length} catatan</small></header>
        <div className="cppt-list">{d.notes.filter(n => n.status !== 'draft').map(n => (
          <article key={n.id} className={`cppt ${n.status}`}>
            <header><b>{n.author_name}</b><span className="pill-mini">{n.profession || n.author_group}</span><span className="pill-mini">{NOTE_TYPE[n.note_type]}</span>
              {n.version > 1 && <span className="pill-mini warn">Addendum v{n.version}</span>}{n.status === 'amended' && <span className="pill-mini">Digantikan</span>}
              {n.ai_assisted && <span className="pill-mini" title="Dibantu AI, ditinjau penulis">AI</span>}
              <time>{fmtTime(n.signed_at || n.created_at)}</time></header>
            <div className="soap">{['s', 'o', 'a', 'p'].map(k => n[k] && <p key={k}><b>{k.toUpperCase()}:</b> {n[k]}</p>)}{n.instruction && <p><b>Instruksi:</b> {n.instruction}</p>}
              {n.amend_reason && <p className="muted small">Alasan addendum: {n.amend_reason}</p>}</div>
            <footer>{n.dpjp_verified_at ? <span className="ok-txt"><ShieldCheck size={14} /> Diverifikasi {n.verified_by_name} · {fmtTime(n.dpjp_verified_at)}</span>
              : (/PPDS|DOKTER$/.test(n.author_group || '') && can.discharge && n.status === 'signed' && <button className="btn sm" onClick={() => act(n, 'verify')}><CheckCircle2 size={14} /> Verifikasi DPJP</button>)}
              {n.status === 'signed' && can.cppt && <button className="btn sm" onClick={() => setAmend({ ...n })}>Addendum</button>}</footer>
          </article>))}
          {!d.notes.some(n => n.status !== 'draft') && <p className="muted">Belum ada CPPT bertanda tangan.</p>}</div>
      </section>
      {amend && <Modal title="Addendum CPPT" onClose={() => setAmend(null)} wide footer={<><button className="btn" onClick={() => setAmend(null)}>Batal</button><button className="btn primary" onClick={() => act(amend, 'amend', amend)}>Simpan addendum</button></>}>
        <div className="soap-form">{['s', 'o', 'a', 'p'].map(k => <label key={k}><b>{k.toUpperCase()}</b><textarea rows={2} value={amend[k]} onChange={e => setAmend(x => ({ ...x, [k]: e.target.value }))} /></label>)}
          <label className="span2">Alasan addendum (wajib)<input value={amend.reason || ''} onChange={e => setAmend(x => ({ ...x, reason: e.target.value }))} /></label></div>
      </Modal>}
    </div>
  );
}

/* ---------- Diagnosa ICD-10 ---------- */
export function Diagnoses({ d, id, reload, toast, can }) {
  const [term, setTerm] = useState('');
  const [list, setList] = useState([]);
  const [rank, setRank] = useState(d.diagnoses.some(x => x.rank === 'primary') ? 'secondary' : 'primary');
  // pencarian otomatis saat mengetik (debounce) — tanpa harus menekan tombol Cari
  useEffect(() => {
    const t = term.trim(); if (t.length < 2) { setList([]); return; }
    const h = setTimeout(() => api(`/api/cws/icd?q=${encodeURIComponent(t)}`, 'GET', undefined, { background: true }).then(r => setList(Array.isArray(r) ? r : [])).catch(() => setList([])), 250);
    return () => clearTimeout(h);
  }, [term]);
  const search = e => e?.preventDefault();
  async function add(x) { try { await postDiagnosis(id, { code: x.code, display: x.display, rank }); toast('Diagnosa ditambahkan', `${x.code} ${x.display}`); setList([]); setTerm(''); setRank('secondary'); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  async function del(x) { const reason = prompt(`Hapus ${x.code}? Tuliskan alasan:`); if (!reason) return; try { await api(`/api/cws/diagnoses/${x.id}`, 'DELETE', { reason }); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  return (
    <div className="ehr-stack">
      {can.cppt && <section className="ehr-card">
        <header><h3>Tambah Diagnosa (ICD-10)</h3></header>
        <form className="row" onSubmit={search}><div className="search-box grow"><Search size={16} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Ketik kode (A91) atau nama penyakit…" /></div>
          <select value={rank} onChange={e => setRank(e.target.value)} aria-label="Jenis"><option value="primary">Diagnosa utama</option><option value="secondary">Diagnosa sekunder</option></select>
</form>
        {list.length > 0 && <ul className="pick-list">{list.map((x, i) => <li key={x.code + i}><button onClick={() => add(x)}><span className="code">{x.code}</span> {x.display} <small className="muted">{x.src}</small><Plus size={14} /></button></li>)}</ul>}
      </section>}
      <section className="ehr-card">
        <header><h3>Diagnosa Episode</h3><small className="muted">Diagnosa utama wajib sebelum status pulang (resume & klaim)</small></header>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Kode</th><th>Diagnosa</th><th>Jenis</th><th>Dicatat</th><th /></tr></thead>
          <tbody>{d.diagnoses.map(x => <tr key={x.id}><td><span className="code">{x.code}</span></td><td>{x.display}</td><td>{x.rank === 'primary' ? <b>Utama</b> : 'Sekunder'}</td><td className="small">{x.recorded_by_name} · {fmtTime(x.created_at)}</td>
            <td>{can.cppt && <button className="icon-btn" onClick={() => del(x)} title="Hapus"><Trash2 size={14} /></button>}</td></tr>)}
            {!d.diagnoses.length && <tr><td colSpan={5} className="muted">Belum ada diagnosa.</td></tr>}</tbody></table></div>
      </section>
    </div>
  );
}

/* ---------- Timeline ---------- */
const ACT = { CREATE: 'membuat', CREATE_SIGNED: 'menandatangani', CREATE_DRAFT: 'menyimpan draft', SIGN: 'menandatangani', AMEND: 'addendum', ORDER: 'order', CANCEL: 'membatalkan', DPJP_VERIFY: 'verifikasi DPJP',
  SET_DISPOSITION: 'menetapkan status', REVOKE_DISPOSITION: 'membatalkan status', ENTERED_IN_ERROR: 'menandai salah input', CRITICAL_ACK: 'konfirmasi nilai kritis', START: 'memulai', DONE: 'menyelesaikan', VARIANCE: 'variance', STOP: 'menghentikan', COMPLETE: 'menuntaskan' };
const RES = { vital_sign: 'TTV', clinical_note: 'CPPT', diagnosis: 'diagnosa', prescription: 'resep', service_order: 'order penunjang', discharge: 'status pasien', result: 'hasil', encounter_pathway: 'clinical pathway', pathway_check: 'aktivitas pathway' };
export function Timeline({ d }) {
  return <section className="ehr-card"><header><h3>Timeline Klinis & Log Aktivitas</h3><small className="muted">Akses & perubahan juga tercatat di audit worklist</small></header>
    <ol className="timeline">{d.events.map(e => <li key={e.id}><time>{fmtTime(e.occurred_at)}</time><div><b>{e.actor_name || 'Sistem'}</b> {ACT[e.action] || e.action.toLowerCase().replace(/_/g, ' ')} {RES[e.resource] || e.resource}
      {e.detail && <small className="muted"> {Object.entries(e.detail).filter(([, v]) => v != null && typeof v !== 'object').map(([k, v]) => `${k}: ${v}`).join(' · ')}</small>}</div></li>)}
      {!d.events.length && <li className="muted">Belum ada aktivitas.</li>}</ol></section>;
}
