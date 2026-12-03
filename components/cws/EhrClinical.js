'use client';
import { AsmSummary } from './EhrAssessment';
import { useMemo, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, FilePen, Plus, Search, ShieldCheck, Trash2 } from 'lucide-react';
import { api, fmtTime } from '@/lib/client';
import { news2, NEWS2_LEVEL } from '@/lib/ews';
import { Modal } from '../ui';
import { LineChart } from './Charts';

export const EwsBadge = ({ v }) => v?.ews_score != null
  ? <span className={`ews ${NEWS2_LEVEL[v.ews_level]?.cls || ''}`} title={NEWS2_LEVEL[v.ews_level]?.response}>NEWS2 {v.ews_score} · {NEWS2_LEVEL[v.ews_level]?.label}</span>
  : <span className="ews">NEWS2 –</span>;
const ago = s => { const m = Math.round((Date.now() - new Date(s)) / 60000); return m < 60 ? `${m} mnt lalu` : m < 1440 ? `${Math.floor(m / 60)} jam lalu` : `${Math.floor(m / 1440)} hari lalu`; };
const vitalTiles = v => [
  ['TD', v?.sbp != null ? `${v.sbp}/${v.dbp ?? '-'}` : '–', 'mmHg', v?.ews_detail?.detail?.sbp], ['Nadi', v?.hr ?? '–', 'x/mnt', v?.ews_detail?.detail?.hr],
  ['Suhu', v?.temp ?? '–', '°C', v?.ews_detail?.detail?.temp], ['RR', v?.rr ?? '–', 'x/mnt', v?.ews_detail?.detail?.rr],
  ['SpO2', v?.spo2 ?? '–', `%${v?.o2_supplement ? ' +O2' : ''}`, v?.ews_detail?.detail?.spo2], ['GCS', v?.gcs_e ? `${v.gcs_e + v.gcs_v + v.gcs_m}` : (v?.consciousness || '–'), v?.gcs_e ? `E${v.gcs_e}V${v.gcs_v}M${v.gcs_m}` : 'ACVPU', v?.ews_detail?.detail?.acvpu],
];

/* ---------- Snapshot Klinis ---------- */
export function Summary({ d, go }) {
  const v = d.vitals[0];
  const primary = d.diagnoses.find(x => x.rank === 'primary');
  const lastNote = d.notes.find(n => n.status !== 'draft');
  const results = d.orders.flatMap(o => o.items.filter(i => i.result && i.result.status !== 'preliminary').map(i => ({ ...i, number: o.number }))).slice(0, 8);
  const active = d.prescriptions.filter(p => ['ordered', 'verified', 'dispensed'].includes(p.status));
  return (
    <div className="ehr-grid">
      <section className="ehr-card snap">
        <header><h3>Snapshot Klinis</h3>{v && <small>Pengukuran {ago(v.measured_at)} · {v.recorded_by_name}</small>}</header>
        <div className="ttv-tiles">{vitalTiles(v).map(([k, val, u, sc]) => <div key={k} className={`ttv-tile${sc >= 3 ? ' bad' : sc >= 1 ? ' warn' : ''}`}><span>{k}</span><b>{val}</b><small>{u}</small></div>)}</div>
        <div className="snap-ews"><EwsBadge v={v} />{v?.ews_level && <span className="muted small">{NEWS2_LEVEL[v.ews_level].response}</span>}
          <button className="btn sm" onClick={() => go('ttv')}>Input TTV</button></div>
      </section>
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

/* ---------- TTV & EWS ---------- */
const BLANK = { sbp: '', dbp: '', hr: '', rr: '', temp: '', spo2: '', o2_supplement: false, consciousness: 'A', gcs_e: '', gcs_v: '', gcs_m: '', pain: '', weight: '', height: '', note: '', instrument: 'NEWS2' };
export function Vitals({ d, id, reload, toast, can }) {
  const [f, setF] = useState(BLANK);
  const [busy, setBusy] = useState(false);
  const adult = (d.patient.age ?? 99) >= 16;
  const preview = useMemo(() => news2(f), [f]);
  const set = k => e => setF(x => ({ ...x, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));
  async function save(ev) {
    ev.preventDefault(); setBusy(true);
    try { const r = await api(`/api/cws/encounters/${id}/vitals`, 'POST', { ...f, instrument: adult ? 'NEWS2' : 'none' }); toast('TTV tersimpan', r.ews ? `NEWS2 ${r.ews.score} (${NEWS2_LEVEL[r.ews.level].label})` : ''); setF(BLANK); reload(); }
    catch (e) { toast('Gagal', e.message, 'danger'); } finally { setBusy(false); }
  }
  async function voidV(v) {
    const reason = prompt('Alasan menandai salah input:'); if (!reason) return;
    try { await api(`/api/cws/vitals/${v.id}`, 'DELETE', { reason }); reload(); } catch (e) { toast('Gagal', e.message, 'danger'); }
  }
  const series = k => [...d.vitals].reverse().map(v => ({ t: v.measured_at, v: v[k] }));
  const num = (k, label, step = '1', ph = '') => <label>{label}<input inputMode="decimal" type="number" step={step} value={f[k]} onChange={set(k)} placeholder={ph} /></label>;
  return (
    <div className="ehr-stack">
      {can.cppt && <form className="ehr-card" onSubmit={save}>
        <header><h3>Input Tanda Vital</h3>{adult ? <span className={`ews ${NEWS2_LEVEL[preview.level].cls}`}>Pratinjau NEWS2 {preview.score} · {NEWS2_LEVEL[preview.level].label}{!preview.complete && ' (belum lengkap)'}</span> : <span className="muted small">Pasien &lt;16 th: gunakan instrumen PEWS RS (belum dikonfigurasi) — skor tidak dihitung</span>}</header>
        <div className="form-grid g6">
          {num('sbp', 'TD sistolik', '1', 'mmHg')}{num('dbp', 'TD diastolik', '1', 'mmHg')}{num('hr', 'Nadi', '1', 'x/mnt')}{num('rr', 'Laju napas', '1', 'x/mnt')}{num('temp', 'Suhu', '0.1', '°C')}{num('spo2', 'SpO2', '1', '%')}
          <label>Kesadaran (ACVPU)<select value={f.consciousness} onChange={set('consciousness')}><option value="A">A – Alert</option><option value="C">C – Confusion baru</option><option value="V">V – Voice</option><option value="P">P – Pain</option><option value="U">U – Unresponsive</option></select></label>
          {num('gcs_e', 'GCS E (1–4)')}{num('gcs_v', 'GCS V (1–5)')}{num('gcs_m', 'GCS M (1–6)')}{num('pain', 'Nyeri (0–10)')}
          <label className="check"><input type="checkbox" checked={f.o2_supplement} onChange={set('o2_supplement')} /> Oksigen tambahan</label>
          {num('weight', 'BB (kg)', '0.1')}{num('height', 'TB (cm)', '0.1')}
          <label className="span3">Catatan<input value={f.note} onChange={set('note')} maxLength={500} /></label>
        </div>
        {adult && preview.level !== 'low' && <p className={`nc-callout ${preview.level === 'high' ? 'danger' : 'warn'}`}><AlertTriangle size={16} /> {NEWS2_LEVEL[preview.level].response}</p>}
        <div className="row end"><button className="btn primary" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan TTV'}</button></div>
        <p className="muted small">NEWS2 (RCP 2017) memakai SpO2 Skala 1. Untuk target SpO2 88–92% (gagal napas hiperkapnik) keputusan Skala 2 oleh dokter.</p>
      </form>}
      <section className="ehr-card">
        <header><h3>Tren Tanda Vital</h3><small className="muted">{d.vitals.length} pengukuran · satu grafik per parameter</small></header>
        <div className="ch-grid">
          <LineChart label="NEWS2" points={series('ews_score')} band={[0, 4]} flagOf={p => p.v >= 5} />
          <LineChart label="TD sistolik" unit="mmHg" points={series('sbp')} band={[111, 219]} flagOf={p => p.v <= 90 || p.v >= 220} />
          <LineChart label="Nadi" unit="x/mnt" points={series('hr')} band={[51, 90]} flagOf={p => p.v <= 40 || p.v >= 131} />
          <LineChart label="Suhu" unit="°C" points={series('temp')} band={[36.1, 38]} flagOf={p => p.v <= 35 || p.v >= 39.1} />
          <LineChart label="Laju napas" unit="x/mnt" points={series('rr')} band={[12, 20]} flagOf={p => p.v <= 8 || p.v >= 25} />
          <LineChart label="SpO2" unit="%" points={series('spo2')} band={[96, 100]} flagOf={p => p.v <= 91} />
        </div>
        <p className="muted small">Pita abu-abu = rentang skor 0 NEWS2. Titik merah = parameter bernilai 3.</p>
      </section>
      <section className="ehr-card">
        <header><h3>Riwayat Pengukuran</h3></header>
        <div className="tbl-wrap"><table className="tbl"><thead><tr><th>Waktu</th><th>TD</th><th>N</th><th>RR</th><th>S</th><th>SpO2</th><th>ACVPU</th><th>GCS</th><th>EWS</th><th>Petugas</th><th /></tr></thead>
          <tbody>{d.vitals.map(v => <tr key={v.id}><td>{fmtTime(v.measured_at)}</td><td>{v.sbp ?? '-'}/{v.dbp ?? '-'}</td><td>{v.hr ?? '-'}</td><td>{v.rr ?? '-'}</td><td>{v.temp ?? '-'}</td><td>{v.spo2 ?? '-'}{v.o2_supplement ? ' (O2)' : ''}</td>
            <td>{v.consciousness ?? '-'}</td><td>{v.gcs_e ? v.gcs_e + v.gcs_v + v.gcs_m : '-'}</td><td><EwsBadge v={v} /></td><td className="small">{v.recorded_by_name}</td>
            <td>{can.cppt && <button className="icon-btn" title="Tandai salah input" onClick={() => voidV(v)}><Trash2 size={14} /></button>}</td></tr>)}
          {!d.vitals.length && <tr><td colSpan={11} className="muted">Belum ada data.</td></tr>}</tbody></table></div>
      </section>
    </div>
  );
}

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
  async function search(e) { e?.preventDefault(); if (term.trim().length < 2) return; try { setList(await api(`/api/cws/icd?q=${encodeURIComponent(term)}`)); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  async function add(x) { try { await api(`/api/cws/encounters/${id}/diagnoses`, 'POST', { code: x.code, display: x.display, rank }); toast('Diagnosa ditambahkan', `${x.code} ${x.display}`); setList([]); setTerm(''); setRank('secondary'); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  async function del(x) { const reason = prompt(`Hapus ${x.code}? Tuliskan alasan:`); if (!reason) return; try { await api(`/api/cws/diagnoses/${x.id}`, 'DELETE', { reason }); reload(); } catch (er) { toast('Gagal', er.message, 'danger'); } }
  return (
    <div className="ehr-stack">
      {can.cppt && <section className="ehr-card">
        <header><h3>Tambah Diagnosa (ICD-10)</h3></header>
        <form className="row" onSubmit={search}><div className="search-box grow"><Search size={16} /><input value={term} onChange={e => setTerm(e.target.value)} placeholder="Ketik kode (A91) atau nama penyakit…" /></div>
          <select value={rank} onChange={e => setRank(e.target.value)} aria-label="Jenis"><option value="primary">Diagnosa utama</option><option value="secondary">Diagnosa sekunder</option></select>
          <button className="btn primary">Cari</button></form>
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
