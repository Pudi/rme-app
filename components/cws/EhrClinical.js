'use client';
import { AsmSummary } from './EhrAssessment';
import { useEffect, useMemo, useState } from 'react';
import { Activity, AlertTriangle, Bot, Brain, CheckCircle2, ChevronDown, Clock, FilePen, Gauge, HeartPulse, Plus, Search, ShieldCheck, Thermometer, Trash2, TrendingDown, TrendingUp, Wind } from 'lucide-react';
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
function SnapVitals({ list, go, id, toast, reload, can }) {
  const [more, setMore] = useState(false);
  const [entry, setEntry] = useState(false);
  const v = list[0];
  const openEntry = () => (can?.cppt ? setEntry(true) : go('ttv'));
  const dlg = entry && <Modal title={<span className="vx-title"><HeartPulse size={18} aria-hidden="true" /> Input Tanda Vital</span>} onClose={() => setEntry(false)} wide footer={false}>
    <VitalsEntry id={id} last={v} toast={toast} inModal onCancel={() => setEntry(false)} onSaved={() => { setEntry(false); reload(); }} /></Modal>;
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

/* ---------- Snapshot Klinis ---------- */
export function Summary({ d, go, id, toast, reload, can }) {
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  const lastNote = d.notes.find(n => n.status !== 'draft');
  const results = d.orders.flatMap(o => o.items.filter(i => i.result && i.result.status !== 'preliminary').map(i => ({ ...i, number: o.number }))).slice(0, 8);
  const active = d.prescriptions.filter(p => ['ordered', 'verified', 'dispensed'].includes(p.status));
  return (
    <div className="ehr-grid">
      <SnapVitals list={d.vitals} go={go} id={id} toast={toast} reload={reload} can={can} />
      <AsmSummary d={d} go={go} />
      <section className="ehr-card">
        <header><h3>Diagnosa</h3><button className="link" onClick={() => go('dx')}>Kelola</button></header>
        {primary ? <p><span className="code">{primary.code}</span> <b>{primary.display}</b> <span className="pill-mini">utama</span></p> : <p className="muted">Diagnosa utama belum ditetapkan.</p>}
        {d.diagnoses.filter(x => x.rank !== 'primary').map(x => <p key={x.id} className="small"><span className="code">{x.code}</span> {x.display}</p>)}
      </section>
      <section className="ehr-card">
        <header><h3>CPPT terakhir</h3><button className="link" onClick={() => go('cppt')}>Semua CPPT</button></header>
        {lastNote ? <div className="soap mini"><small className="muted">{lastNote.author_name} · {lastNote.profession} · {fmtTime(lastNote.signed_at || lastNote.created_at)}</small>
          <p><b>A:</b> {lastNote.a || '-'}</p><p><b>P:</b> {lastNote.p || '-'}</p></div> : <p className="muted">Belum ada CPPT.</p>}
      </section>
      <section className="ehr-card">
        <header><h3>Hasil penunjang</h3><button className="link" onClick={() => go('pen')}>Penunjang</button></header>
        {results.length ? <table className="tbl compact"><tbody>{results.map(r => <tr key={r.id}><td>{r.name}</td>
          <td className={`res ${r.result.flag || ''}`}>{r.result.value_num ?? r.result.value_text ?? (r.result.report_text ? 'Lihat ekspertise' : '-')} {r.result.unit}</td><td>{r.result.flag && r.result.flag !== 'N' && <span className={`flag ${r.result.flag}`}>{r.result.flag}</span>}</td></tr>)}</tbody></table>
          : <p className="muted">Belum ada hasil tervalidasi.</p>}
      </section>
      <section className="ehr-card">
        <header><h3>Terapi aktif</h3><button className="link" onClick={() => go('rx')}>Resep</button></header>
        {active.length ? <ul className="plain">{active.flatMap(p => p.items.map(i => <li key={i.id}>{i.high_alert && <span className="ha" title="High alert">HA</span>} {i.name} <span className="muted">· {i.signa}</span></li>))}</ul> : <p className="muted">Belum ada resep.</p>}
      </section>
      <section className="ehr-card">
        <header><h3>Clinical pathway</h3><button className="link" onClick={() => go('cp')}>Buka</button></header>
        {d.pathways.filter(x => x.status === 'active').map(x => { const done = x.activities.filter(a => a.done).length; return <div key={x.id}><b>{x.name}</b><div className="prog"><i style={{ width: `${(done / Math.max(1, x.activities.length)) * 100}%` }} /></div><small className="muted">{done}/{x.activities.length} aktivitas · target LOS {x.target_los} hari</small></div>; })}
        {!d.pathways.some(x => x.status === 'active') && (d.pathway_suggestions.length ? <p className="nc-callout">Pathway sesuai diagnosa tersedia: <b>{d.pathway_suggestions.map(s => s.name).join(', ')}</b></p> : <p className="muted">Tidak ada pathway berjalan.</p>)}
      </section>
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
  async function add(x) { try { await api(`/api/cws/encounters/${id}/diagnoses`, 'POST', { code: x.code, display: x.display, rank }); toast('Diagnosa ditambahkan', `${x.code} ${x.display}`); setList([]); setTerm(''); setRank('secondary'); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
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
